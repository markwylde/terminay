import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Starting a standalone server for a test, so that nothing it starts outlives
 * the test.
 *
 * Issue #786: a test whose cleanup never ran — a `finally` after an `await`
 * that --test-timeout abandoned, then --test-force-exit — left its server
 * running for good, reparented to init. The server desktop's holder is built
 * to outlive its server and ends its desktop only once its directory is gone,
 * so the display server and a whole XFCE session stayed too. Enough of them
 * exhausted the account's inotify instances and broke every later run.
 *
 * Every server started here leads its own process group. After the test, and
 * when this process exits or is signalled, every group still running is
 * killed and every root is removed; removing a root is what ends a desktop
 * holder started under it.
 */

const serverRoot = new URL('../../', import.meta.url);
const STOP_GRACE_MS = 10_000;
const ENTRY = 'dist/cli.js';

/** Servers started and not yet stopped. */
const running = new Set();
/** Temporary roots to remove when this process ends. */
const roots = new Set();

function killGroup(child, signal) {
	try {
		// Windows has no process groups: end the server itself.
		if (process.platform === 'win32') child.kill(signal);
		else process.kill(-child.pid, signal);
	} catch {
		/* the group is already empty */
	}
}

/** Make every directory under `path` writable again, so a test that made one
 * read-only and never restored it cannot keep its root from being removed. */
function makeWritable(path) {
	let stat;
	try {
		stat = lstatSync(path);
	} catch {
		return;
	}
	if (!stat.isDirectory()) return;
	try {
		chmodSync(path, 0o700);
	} catch {
		/* not ours to change */
	}
	let entries = [];
	try {
		entries = readdirSync(path);
	} catch {
		return;
	}
	for (const entry of entries) makeWritable(join(path, entry));
}

/** Remove a test root, synchronously, whatever a test did to it. */
export function removeRoot(root) {
	try {
		rmSync(root, {
			recursive: true,
			force: true,
			maxRetries: 3,
			retryDelay: 100,
		});
		return;
	} catch {
		/* a read-only directory, most likely */
	}
	makeWritable(root);
	rmSync(root, {
		recursive: true,
		force: true,
		maxRetries: 3,
		retryDelay: 100,
	});
}

/** End everything, synchronously: the process is about to end. */
function endAll() {
	for (const server of running) killGroup(server.child, 'SIGKILL');
	running.clear();
	for (const root of roots) {
		try {
			removeRoot(root);
		} catch {
			/* nothing more can be done as the process ends */
		}
	}
	roots.clear();
}

let hooked = false;
function hookProcessEnd() {
	if (hooked) return;
	hooked = true;
	// --test-force-exit ends the process with process.exit(), which runs this
	// even when a timed-out test's own cleanup never will.
	process.once('exit', endAll);
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
		process.once(signal, () => {
			endAll();
			// Then end as the signal would have.
			process.kill(process.pid, signal);
		});
}

/** The environment a test server inherits: this process's, without the
 * settings of any Terminay Server the tests themselves run under, which would
 * point the test server at that server's ports, sockets and data. */
function inheritedEnv() {
	return Object.fromEntries(
		Object.entries(process.env).filter(
			([name]) => !name.startsWith('TERMINAY_'),
		),
	);
}

/** The arguments most tests start a server with: `start`, loopback HTTP on a
 * free port, nothing exposed, the vault unlocked from descriptor 3. */
export function standaloneStartArgs({
	serverId,
	root,
	dataRoot = join(root, 'data'),
	projectRoot = root,
}) {
	return [
		'start',
		'--server-id',
		serverId,
		'--data-root',
		dataRoot,
		'--project-root',
		projectRoot,
		'--http-host',
		'127.0.0.1',
		'--http-port',
		'0',
		'--remote-origin',
		'http://127.0.0.1:9123',
		'--expose',
		'off',
		'--vault-unlock-fd',
		'3',
	];
}

/**
 * Spawn `node dist/cli.js ...args` (or `entry`) for a test. `root` is the test's temporary
 * directory: it is removed after test `t` (when given) and, whatever happens,
 * when this process ends. `passphrase` is written to descriptor 3; pass
 * `null` for a server started without `--vault-unlock-fd`.
 *
 * The server inherits no `TERMINAY_*` variable, its HOME is `root`, and its
 * terminals do not outlive it (TERMINAY_SESSION_HOLDER=0); `env` overrides
 * any of that.
 *
 * Returns the child, its stderr so far, and `stop()`, which ends the server
 * (SIGTERM, then SIGKILL to its group after `stopGraceMs`) but keeps `root`,
 * so a test can start another server on it.
 */
export function spawnStandaloneServer(
	t,
	{
		root,
		args,
		env = {},
		passphrase = 'test-vault-passphrase',
		stopGraceMs = STOP_GRACE_MS,
		entry = ENTRY,
	},
) {
	hookProcessEnd();
	roots.add(root);
	const child = spawn(process.execPath, [entry, ...args], {
		cwd: serverRoot,
		// Its own process group, so it and everything it starts that stays in
		// the group can be ended together.
		detached: true,
		env: {
			...inheritedEnv(),
			HOME: root,
			TERMINAY_SERVER_VERSION: 'test',
			TERMINAY_SESSION_HOLDER: '0',
			...env,
		},
		stdio:
			passphrase === null
				? ['ignore', 'pipe', 'pipe']
				: ['ignore', 'pipe', 'pipe', 'pipe'],
	});
	const server = { child };
	running.add(server);
	child.once('exit', () => {
		// The server is gone; anything it left in its group is not.
		killGroup(child, 'SIGKILL');
		running.delete(server);
	});
	if (passphrase !== null) {
		// The server reads its passphrase and may close its end at once.
		child.stdio[3].on('error', () => undefined);
		child.stdio[3].end(`${passphrase}\n`);
	}
	let stderr = '';
	child.stderr.on('data', (bytes) => (stderr += bytes));
	const stop = async () => {
		if (child.exitCode === null && child.signalCode === null) {
			const exited = once(child, 'exit');
			child.kill('SIGTERM');
			const timer = setTimeout(() => killGroup(child, 'SIGKILL'), stopGraceMs);
			await exited;
			clearTimeout(timer);
		}
		killGroup(child, 'SIGKILL');
		running.delete(server);
	};
	t?.after(async () => {
		await stop();
		removeRoot(root);
		roots.delete(root);
	});
	return { child, stderr: () => stderr, stop };
}

/** The first line the server prints on stdout, parsed: its readiness. Rejects
 * if the server exits first. */
export function readiness(server) {
	const { child } = server;
	return new Promise((resolve, reject) => {
		let output = '';
		child.stdout.on('data', (bytes) => {
			output += bytes;
			const end = output.indexOf('\n');
			if (end >= 0) {
				try {
					resolve(JSON.parse(output.slice(0, end)));
				} catch (error) {
					reject(error);
				}
			}
		});
		child.once('error', reject);
		child.once('exit', (code, signal) =>
			reject(
				new Error(
					`CLI exited before readiness (${code ?? signal}): ${server.stderr()}`,
				),
			),
		);
	});
}

/** Spawn a server as `spawnStandaloneServer` does and wait for readiness. */
export async function startStandaloneServer(t, options) {
	const server = spawnStandaloneServer(t, options);
	return { ...server, ready: await readiness(server) };
}
