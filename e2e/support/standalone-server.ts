import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { withDeadline } from './test-teardown';

const READINESS_TIMEOUT_MS = 60_000;
const STOP_GRACE_MS = 5_000;
const KILL_GRACE_MS = 5_000;
const MAX_STDERR_LENGTH = 64 * 1024;

export type StandaloneServer = Readonly<{
	dataRoot: string;
	pairingUrl: string;
	stop: () => Promise<void>;
}>;

type StandaloneServerOptions = Readonly<{
	env?: NodeJS.ProcessEnv;
	httpPort?: number;
	onStderr?: (text: string) => void;
	/** Two servers one device knows at once need identities of their own. */
	serverId?: string;
	webOrigin?: string;
}>;

/** Start the compiled standalone server and wait for its one-time pairing URL. */
export async function startStandaloneServer(
	root: string,
	options: StandaloneServerOptions = {},
): Promise<StandaloneServer> {
	const dataRoot = path.join(root, 'standalone-data');
	const projectRoot = path.join(root, 'standalone-project');
	await Promise.all([
		mkdir(dataRoot, { recursive: true }),
		mkdir(projectRoot, { recursive: true }),
	]);
	const hasProcessGroup = process.platform !== 'win32';
	const child = spawn(
		process.execPath,
		[
			path.resolve('apps/terminay-server/dist/cli.js'),
			'--server-id',
			options.serverId ?? 'build-box',
			'--data-root',
			dataRoot,
			'--project-root',
			projectRoot,
			'--http-host',
			'127.0.0.1',
			'--http-port',
			String(options.httpPort ?? 0),
			...(options.webOrigin === undefined
				? []
				: ['--web-origin', options.webOrigin]),
		],
		{
			detached: hasProcessGroup,
			env: { ...process.env, TERMINAY_SESSION_HOLDER: '0', ...options.env },
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	let stderr = '';
	child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
		stderr = (stderr + chunk).slice(-MAX_STDERR_LENGTH);
		options.onStderr?.(chunk);
	});
	child.stdout.setEncoding('utf8');

	let groupReaped = false;
	let groupError: unknown;
	const killGroup = () => {
		if (groupReaped || !hasProcessGroup || child.pid === undefined) return;
		groupReaped = true;
		try {
			process.kill(-child.pid, 'SIGKILL');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ESRCH') groupError = error;
		}
	};

	// Start observing immediately, including on spawn failure. 'close' is after
	// the pipes have drained, so a failed start reports its final stderr.
	let spawnError: Error | undefined;
	child.on('error', (error) => {
		spawnError = error;
	});
	const closed = new Promise<void>((resolve) =>
		child.once('close', () => resolve()),
	);
	child.once('exit', killGroup);

	let stopping: Promise<void> | undefined;
	async function stopProcess() {
		if (
			child.pid !== undefined &&
			child.exitCode === null &&
			child.signalCode === null
		) {
			child.kill('SIGTERM');
		}
		try {
			await withDeadline(
				closed,
				STOP_GRACE_MS,
				'Stopping the standalone server',
			);
		} catch {
			if (hasProcessGroup) killGroup();
			else child.kill('SIGKILL');
			await withDeadline(
				closed,
				KILL_GRACE_MS,
				'Reaping the standalone server',
			);
		}
		if (groupError !== undefined) throw groupError;
	}
	const stop = () => (stopping ??= stopProcess());

	const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
	try {
		const ready = new Promise<string>((resolve, reject) => {
			void closed.then(() => {
				reject(
					spawnError ??
						new Error(`CLI exited (${child.exitCode ?? child.signalCode})`),
				);
			});
			stdout.on('line', (line) => {
				try {
					const record = JSON.parse(line) as {
						ready?: unknown;
						pairing?: { pairingUrl?: unknown };
					} | null;
					if (
						record?.ready === true &&
						typeof record.pairing?.pairingUrl === 'string'
					)
						resolve(record.pairing.pairingUrl);
				} catch {
					// Only the CLI's structured readiness line can complete startup.
				}
			});
		});
		const pairingUrl = await withDeadline(
			ready,
			READINESS_TIMEOUT_MS,
			'Starting the standalone server',
		);
		return { dataRoot, pairingUrl, stop };
	} catch (error) {
		let cleanupError: unknown;
		try {
			await stop();
		} catch (failure) {
			cleanupError = failure;
		}
		const startupError = new Error(
			`Standalone server was not ready (${error instanceof Error ? error.message : String(error)}). stderr:\n${stderr || '(empty)'}`,
			{ cause: error },
		);
		if (cleanupError !== undefined)
			throw new AggregateError(
				[startupError, cleanupError],
				startupError.message,
			);
		throw startupError;
	} finally {
		stdout.close();
		child.stdout.resume();
	}
}
