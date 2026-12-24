import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
} from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
	type ElectronApplication,
	_electron as electron,
	expect,
	type Page,
	type TestInfo,
} from '@playwright/test';
import { test as base } from './support/isolated-test';
import { startBotSocketServer } from '../packages/server-core/test/fixtures/bot-socket-server.mjs';
import { stageImmutableRendererArtifact } from '../scripts/immutable-renderer-artifact.mjs';
import { createWorkerRendererArtifact } from './support/renderer-artifact.mjs';
import {
	openChildWindow,
	openMacroLauncher,
	openMacrosSettings,
	openRemoteAccessSettings,
	openServersSettings,
	openSettingsAt,
	openSettingsWindow,
	prepareWindow,
	sendAppCommand,
} from './support/app';
import {
	closeSharedApp,
	returnSharedApp,
	sharedAppDirectory,
	takeSharedApp,
} from './support/shared-app';
import {
	createDialogController,
	type DialogController,
} from './support/dialogs';
import { finishDesktopTest, withDeadline } from './support/test-teardown';
import {
	createFixtureWorkspace,
	type FixtureWorkspace,
	type WorkspaceOptions,
} from './support/workspace';

type RendererArtifact = {
	rootDirectory: string;
	assertUnchanged: () => Promise<void>;
};

// Worker-scoped setup populates this before tests or their beforeAll hooks.
// Relaunch helpers share application bytes, never userData or temporary state.
let workerRendererArtifact: RendererArtifact | undefined;

type ElectronFixtures = {
	appHarness: {
		dialogs: (page?: Page) => Promise<DialogController>;
		openChildWindow: (action: () => Promise<void>) => Promise<Page>;
		openMacroLauncher: (
			page?: Page,
			options?: { attempts?: number },
		) => Promise<void>;
		openMacrosSettings: (page?: Page) => Promise<Page>;
		openRemoteAccessSettings: (page?: Page) => Promise<Page>;
		openServersSettings: (page?: Page) => Promise<Page>;
		openSettingsAt: (place: 'device' | string, categoryId: string, page?: Page) => Promise<Page>;
		openSettingsWindow: (options?: {
			page?: Page;
			sectionId?: string;
			itemId?: string;
		}) => Promise<Page>;
		prepareWindow: (page: Page) => Promise<Page>;
		sendAppCommand: (
			command: import('../src/types/terminay').AppCommand,
			page?: Page,
		) => Promise<void>;
	};
	createWorkspace: (options?: WorkspaceOptions) => Promise<FixtureWorkspace>;
	electronApp: ElectronApplication;
	mainWindow: Page;
	/** Take a running app from an earlier test; set by the Playwright project. */
	sharedApp: boolean;
	tempDir: string;
	userDataDir: string;
};

// A cold app launch and the first renderer connection have their own
// deadlines. Neither should consume the time allowed for user interactions.
const desktopAppReadyTimeoutMs = 30_000;

/**
 * A test tagged with this runs the embedded server on a clock it holds; see
 * e2e/support/server-clock.ts.
 */
export const HELD_SERVER_CLOCK = '@held-server-clock';

/** A test tagged with this starts its own app in a spec that shares one. */
export const OWN_APP = '@own-app';

const isBotsTest = (testInfo: TestInfo) =>
	path.basename(testInfo.file) === 'bots.spec.ts';
const sharedKind = (testInfo: TestInfo) =>
	isBotsTest(testInfo) ? 'bots' : 'workspace';
const sharesApp = (testInfo: TestInfo) =>
	!testInfo.tags.includes(OWN_APP) && !testInfo.tags.includes(HELD_SERVER_CLOCK);

const FAILURE_DIAGNOSTIC_EVENTS = 200;
const FAILURE_DIAGNOSTIC_LINE = 600;
const FAILURE_TERMINAL_ROWS = 15;
const FAILURE_PROBE_TIMEOUT_MS = 2_000;

/** A renderer probe's answer, or why there was none within the probe time. */
async function withinProbeTime<T>(
	probe: Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; reason: string }> {
	try {
		return {
			ok: true,
			value: await withDeadline(probe, FAILURE_PROBE_TIMEOUT_MS, 'Renderer probe'),
		};
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return { ok: false, reason: message.split('\n')[0].slice(0, 200) };
	}
}

/**
 * Say what the application recorded when a test fails. A timed-out locator
 * says only that something never appeared; the error banner's own words and
 * the server's Git, folder, and failure events say why. They go to standard
 * output so a continuous-integration log carries them without its artifacts.
 */
async function collectFailureDiagnostics(
	electronApp: ElectronApplication,
	userDataDir: string,
	lines: string[],
	signal: AbortSignal,
): Promise<void> {
	await Promise.all([
		readFailureEvents(userDataDir, lines, signal),
		readHostDiagnostics(electronApp, lines, signal),
	]);
}

async function readHostDiagnostics(
	electronApp: ElectronApplication,
	lines: string[],
	signal: AbortSignal,
): Promise<void> {
	// Whether the main process is blocked, and where: each thread's state and
	// the kernel call it waits in. A main thread stuck in a system call leaves
	// the window on its startup phase and the close hanging.
	// An app that has already exited has no process to ask, and its own record
	// of why is still to be read below.
	let pid: number | undefined;
	try {
		pid = electronApp.process().pid;
	} catch {
		lines.push('the application has exited');
	}
	if (pid !== undefined && process.platform === 'linux') {
		const tasks = await readdir(`/proc/${pid}/task`).catch(() => [] as string[]);
		for (const task of tasks.slice(0, 40)) {
			if (signal.aborted) return;
			const read = (name: string) =>
				readFile(`/proc/${pid}/task/${task}/${name}`, 'utf8').then((text) => text.trim()).catch(() => '?');
			const stat = await read('stat');
			const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
			lines.push(`main thread ${task} ${await read('comm')} state=${state} wchan=${await read('wchan')}`);
		}
		// Every process the main process started and has not reaped, with its
		// command line: a thread waiting on a child (wchan do_wait) names it.
		const pending = [pid];
		for (let seen = 0; pending.length > 0 && seen < 60; seen++) {
			if (signal.aborted) return;
			const parent = pending.shift()!;
			const parentTasks = await readdir(`/proc/${parent}/task`).catch(() => [] as string[]);
			for (const task of parentTasks) {
				const children = await readFile(`/proc/${parent}/task/${task}/children`, 'utf8').catch(() => '');
				for (const child of children.split(' ').filter(Boolean)) {
					const command = (await readFile(`/proc/${child}/cmdline`, 'utf8').catch(() => '')).replaceAll('\0', ' ').trim();
					const stat = await readFile(`/proc/${child}/stat`, 'utf8').catch(() => '');
					const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
					const wchan = (await readFile(`/proc/${child}/wchan`, 'utf8').catch(() => '?')).trim();
					// Chromium's own helpers are expected; anything else is news.
					if (!/--type=(renderer|gpu-process|utility|zygote)/u.test(command))
						lines.push(`child ${child} of ${parent} state=${state} wchan=${wchan}: ${command}`.slice(0, FAILURE_DIAGNOSTIC_LINE));
					pending.push(Number(child));
				}
			}
		}
	}
	for (const page of electronApp.windows()) {
		if (signal.aborted) return;
		if (page.isClosed()) continue;
		// A renderer whose script is blocked never answers an evaluate, which
		// has no timeout of its own: one such probe used to swallow every line
		// here (run 33819). Ask first, bounded, and say so when it is silent.
		const windowState = await withinProbeTime(
			page.evaluate(() => ({
				url: location.href,
				readyState: document.readyState,
				text: (document.body?.textContent ?? '').replace(/\s+/gu, ' ').trim().slice(0, 200),
			})),
		);
		if (!windowState.ok) {
			lines.push(`window ${page.url()} did not answer: ${windowState.reason}`);
			continue;
		}
		lines.push(`window: ${JSON.stringify(windowState.value)}`);
		const banners = await page
			.locator('.error-banner__message')
			.allTextContents()
			.catch(() => []);
		for (const banner of banners) lines.push(`error banner: ${banner}`);
		// Lifecycle metadata pinpoints where a congested stream stopped without
		// collecting terminal bytes. Read every renderer frame before teardown.
		for (const frame of page.frames()) {
			if (signal.aborted) return;
			const stream = await withinProbeTime(frame.evaluate(() => {
				const diagnostics = (globalThis as typeof globalThis & {
					__terminayStream?: { snapshot(): unknown };
				}).__terminayStream;
				return diagnostics?.snapshot() ?? null;
			}));
			if (stream.ok && stream.value !== null)
				lines.push(`terminal stream: ${JSON.stringify(stream.value)}`);
			const input = await withinProbeTime(page.evaluate(() => {
				const queues = (window as Window & {
					__terminayInputQueues?: Record<string, () => unknown>;
				}).__terminayInputQueues;
				return queues === undefined
					? null
					: Object.fromEntries(Object.entries(queues).map(([id, read]) => [id, read()]));
			}));
			if (input.ok && input.value !== null)
				lines.push(`terminal input: ${JSON.stringify(input.value)}`);
		}
		// What the terminal on screen last showed: whether a typed command ran.
		const rows = await page
			.locator(
				'.project-workspace--active .terminal-panel:visible .xterm-rows > div',
			)
			.allTextContents()
			.catch(() => []);
		const shown = rows.map((row) => row.trimEnd()).filter((row) => row !== '');
		for (const row of shown.slice(-FAILURE_TERMINAL_ROWS))
			lines.push(`terminal: ${row}`.slice(0, FAILURE_DIAGNOSTIC_LINE));
		// What each sidebar pane of the folder on screen says.
		const panes = await page
			.locator('.project-workspace--active .sidebar-pane')
			.evaluateAll((elements) =>
				elements.map((element) =>
					(element as HTMLElement).innerText.replace(/\s+/gu, ' ').trim(),
				),
			)
			.catch(() => []);
		for (const pane of panes)
			lines.push(`pane: ${pane}`.slice(0, FAILURE_DIAGNOSTIC_LINE));
		const workspace = await page.evaluate(() => {
			const element = document.querySelector('.project-workspace--active');
			return element === null ? null : {
				folder: element.getAttribute('data-terminay-folder-id'),
				kind: element.getAttribute('data-terminay-folder-kind'),
				root: element.getAttribute('data-terminay-project-root'),
			};
		}).catch(() => null);
		if (workspace !== null)
			lines.push(`workspace: ${JSON.stringify(workspace)}`);
		const focused = await withinProbeTime(
			page.evaluate(() => {
				const element = document.activeElement;
				return {
					element:
						element === null
							? 'nothing'
							: `${element.tagName.toLowerCase()}.${element.className}`,
					window: document.hasFocus(),
				};
			}),
		);
		// A window that stopped drawing still answers, but no click or key acts.
		const frame = await withinProbeTime(
			page.evaluate(
				() =>
					new Promise<string>((resolve) => {
						const asked = performance.now();
						const late = setTimeout(() => resolve('none in 1000ms'), 1_000);
						requestAnimationFrame(() => {
							clearTimeout(late);
							resolve(`after ${Math.round(performance.now() - asked)}ms`);
						});
					}).then((drawn) => `${drawn}; ${document.visibilityState}`),
			),
		);
		lines.push(`next frame: ${frame.ok ? frame.value : frame.reason}`);
		lines.push(
			focused.ok
				? `focus: ${focused.value.element}; window focused: ${focused.value.window}`
				: `focus: unknown (${focused.reason})`,
		);
	}
}

async function readFailureEvents(
	userDataDir: string,
	lines: string[],
	signal: AbortSignal,
): Promise<void> {
	const directory = path.join(userDataDir, 'logs');
	const files = (await readdir(directory).catch(() => []))
		.filter((name) => name.endsWith('.jsonl'))
		.sort();
	const events: string[] = [];
	for (const file of files) {
		if (signal.aborted) return;
		const text = await readFile(path.join(directory, file), { encoding: 'utf8', signal }).catch(
			() => '',
		);
		for (const line of text.split('\n')) {
			if (line.length === 0) continue;
			try {
				const event = JSON.parse(line) as {
					event?: string;
					fields?: unknown;
					message?: string;
					severity?: string;
					stack?: string;
					timestamp?: string;
				};
				// Why the main process aborted: kept whole, with where it was thrown.
				if (event.severity === 'fatal') {
					events.push(
						`${event.timestamp ?? ''} fatal ${event.event ?? ''} ${event.message ?? ''}\n${event.stack ?? ''}`,
					);
					continue;
				}
				// Per-frame port tracing and Electron's development notice are
				// recorded as warnings and would bury everything else.
				if (
					/terminay-port-diagnostic|Electron Security Warning/u.test(
						event.message ?? '',
					)
				)
					continue;
				// The startup milestones say where a window that never left
				// "Connecting" stopped: the server, the window, or its renderer.
				if (
					event.severity !== 'warning' &&
					event.severity !== 'error' &&
					!/git|folder|worktree|watch/u.test(event.event ?? '') &&
					!/^(?:main\.(?:ready|window\.)|local-server\.(?:starting|ready|failed|connection\.|stopping|stopped)|renderer\.(?!console))/u.test(
						event.event ?? '',
					)
				)
					continue;
				events.push(
					`${event.timestamp ?? ''} ${event.severity ?? ''} ${event.event ?? ''} ${event.message ?? ''} ${JSON.stringify(event.fields ?? {})}`.slice(
						0,
						FAILURE_DIAGNOSTIC_LINE,
					),
				);
			} catch {
				// A line still being written is not an event yet.
			}
		}
	}
	lines.push(...events.slice(-FAILURE_DIAGNOSTIC_EVENTS));
}

/** Claude Code home the agent runtime spec's fixture driver writes into. */
export function agentFixtureClaudeHome(tempDir: string): string {
	return path.join(tempDir, 'agent-fixture-claude-home');
}

/**
 * Antigravity CLI home the agent runtime spec's fixture driver writes into.
 * agy has no home override, so that spec runs the app with HOME at tempDir.
 */
export function agentFixtureAntigravityHome(tempDir: string): string {
	return path.join(tempDir, '.gemini', 'antigravity-cli');
}

/** OpenCode data directory the agent runtime spec's fixture driver writes into. */
export function agentFixtureOpenCodeDataDir(tempDir: string): string {
	return path.join(tempDir, 'agent-fixture-opencode');
}

const contentTypes: Record<string, string> = {
	'.css': 'text/css',
	'.html': 'text/html',
	'.ico': 'image/x-icon',
	'.js': 'text/javascript',
	'.json': 'application/json',
	'.mjs': 'text/javascript',
	'.png': 'image/png',
	'.svg': 'image/svg+xml',
	'.webp': 'image/webp',
};

async function createStaticServer(
	distRoot: string,
): Promise<{ close: () => Promise<void>; url: string }> {
	const server: Server = createServer(async (request, response) => {
		try {
			const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
			const pathname =
				requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname;
			const relativePath = decodeURIComponent(pathname).replace(/^\/+/, '');
			let filePath: string | null = null;

			for (const root of [distRoot]) {
				const candidate = path.resolve(root, relativePath);
				if (!candidate.startsWith(root)) {
					continue;
				}

				const candidateStat = await stat(candidate).catch(() => null);
				if (candidateStat?.isFile()) {
					filePath = candidate;
					break;
				}
			}

			if (!filePath) {
				response.writeHead(404);
				response.end('Not found');
				return;
			}

			response.writeHead(200, {
				'content-type':
					contentTypes[path.extname(filePath)] ?? 'application/octet-stream',
			});
			createReadStream(filePath).pipe(response);
		} catch {
			response.writeHead(500);
			response.end('Internal server error');
		}
	});

	await new Promise<void>((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			server.off('error', reject);
			resolve();
		});
	});

	const address = server.address();
	if (!address || typeof address === 'string') {
		throw new Error('Failed to start E2E static server.');
	}

	return {
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
				server.closeAllConnections();
			}),
		url: `http://127.0.0.1:${address.port}/`,
	};
}

async function closeElectronAppGracefully(
	electronApp: ElectronApplication,
): Promise<void> {
	// Save the process before interacting with an application that may have exited.
	const child = (() => {
		try {
			return electronApp.process();
		} catch {
			return undefined;
		}
	})();
	try {
		await withDeadline(electronApp.evaluate(({ dialog }) => {
			dialog.showMessageBox = async () => ({
				checkboxChecked: false,
				response: 0,
			});
		}), 1_000, 'Preparing Electron to close');
	} catch {
		// The app may be blocked or may already have exited.
	}
	try {
		await withDeadline(electronApp.close(), 2_500, 'Closing Electron gracefully');
	} catch {
		// The session may be gone while Chromium or a shell is still running.
		child?.kill('SIGKILL');
	} finally {
		// Playwright starts a process group. Its helpers can hold the worker's
		// pipes open after Electron exits. Session holders have their own group.
		if (child?.pid !== undefined) {
			try {
				process.kill(-child.pid, 'SIGKILL');
			} catch {
				/* the group is already empty */
			}
		}
	}
}

/**
 * Launch the desktop app against a data directory. The `electronApp` fixture
 * uses this once; a spec that restarts the app calls it again with the same
 * directories, which is what a relaunch is.
 */
export async function launchDesktopApp(options: {
	readonly args?: readonly string[];
	/** Start the fake bot service the bots suite uses. On for bots.spec.ts. */
	readonly bots?: boolean;
	/** Use the fixture entry point that records and resets shared state. */
	readonly shared?: boolean;
	/**
	 * The launch's TMP, TEMP and TMPDIR, which every terminal and session
	 * holder it starts inherits. Defaults to the test's tempDir.
	 */
	readonly temporaryDirectory?: string;
	readonly tempDir: string;
	readonly userDataDir: string;
	readonly testInfo: TestInfo;
}): Promise<{
	readonly electronApp: ElectronApplication;
	/** Quit gracefully and release everything the launch staged. */
	readonly close: () => Promise<void>;
}> {
	const { tempDir, userDataDir, testInfo } = options;
	// A holder whose TMPDIR is deleted after it was started is what this spec
	// is about (ADR-0116): its first launch gets a directory of its own.
	const temporaryDirectory =
		options.temporaryDirectory ??
		(path.basename(testInfo.file) === 'holder-tmp-unusable.spec.ts'
			? path.join(tempDir, 'first-launch-tmp')
			: tempDir);
	mkdirSync(temporaryDirectory, { recursive: true });
		// The built-in agents extension watches each harness's home. Point the
		// ones the agent specs drive at isolated fixture homes so the library's
		// fixture drivers, not the host account, decide what is live.
		const agentHomes: Record<string, string> =
			path.basename(testInfo.file) === 'extension-agent-runtime.spec.ts'
				? {
						CLAUDE_CONFIG_DIR: agentFixtureClaudeHome(tempDir),
						OPENCODE_DB: path.join(
							agentFixtureOpenCodeDataDir(tempDir),
							'opencode.db',
						),
						// agy reads ~/.gemini/antigravity-cli with no override.
						HOME: tempDir,
					}
				: {};
		const rendererArtifactParent = workerRendererArtifact ? undefined : await mkdtemp(
			path.join(os.tmpdir(), 'terminay-e2e-renderer-'),
		);
		const rendererArtifact = workerRendererArtifact ?? await stageImmutableRendererArtifact({
			sourceRoot: path.resolve('dist'),
			// Standalone callers outside the worker fixture still own their copy.
			destinationParent: rendererArtifactParent!,
		});
		const staticServer = await createStaticServer(
			rendererArtifact.rootDirectory,
		);
		const withBots = options.bots ?? isBotsTest(testInfo);
		const botApi = withBots
			? await startBotSocketServer(path.join(tempDir, 'fake-bots'), { emitLifecycleEvents: true }) : undefined;
		const electronApp = await electron.launch({
			args: [
				options.shared ? path.resolve('e2e/support/shared-app-main.mjs') : '.',
				...(options.args ?? []),
			],
			env: {
				...process.env,
				CI: '1',
				TEMP: temporaryDirectory,
				TERMINAY_E2E_TEMP_DIR: tempDir,
				TERMINAY_TEST: '1',
				...agentHomes,
				...(path.basename(testInfo.file) ===
				'embedded-workspace-persistence-recovery.spec.ts'
					? {
							TERMINAY_TEST_WORKSPACE_PERSISTENCE_FAULT:
								persistenceFaultForTest(testInfo.title),
						}
					: {}),
				// Pixel's Claude Code provider runs a fake that speaks the real
				// streaming-JSON protocol, so no agent account is needed.
				// The terminal launcher spec starts the same fake bare in a terminal.
				...([
					'pixel.spec.ts',
					'mcp-app-control.spec.ts',
					'terminal-launchers.spec.ts',
					'forge-pull-requests-and-issues.spec.ts',
				].includes(
					path.basename(testInfo.file),
				)
					? {
							TERMINAY_CLAUDE_CODE_COMMAND: path.resolve(
								'e2e/fixtures/fake-claude-chat.mjs',
							),
						}
					: {}),
				// Shell integration defines `codex` with --no-daemon only when a
				// Codex that lists the option is installed; a fake one is on PATH.
				...(path.basename(testInfo.file) === 'shell-integration.spec.ts'
					? {
							PATH: [
								path.resolve('e2e/fixtures/fake-codex-bin'),
								process.env.PATH ?? '',
							].join(path.delimiter),
						}
					: {}),
				// Bots use a socket API fixture whose containers host a fake ACP
				// agent, so the suite needs no engine, image, or agent account.
				...(withBots
					? {
							TERMINAY_FAKE_BOT_ROOT: path.join(tempDir, 'fake-bots'),
							DOCKER_HOST: `unix://${botApi!.socketPath}`,
							DOCKER_CONTEXT: '',
							// Nothing in the suite may read the runner's own agent
							// logins under HOME.
							HOME: tempDir,
						}
					: {}),
				// No engine answers here, whatever the host running the suite has.
				...(path.basename(testInfo.file) === 'bots-no-engine.spec.ts'
					? {
							DOCKER_HOST: `unix://${path.join(tempDir, 'no-engine.sock')}`,
							DOCKER_CONTEXT: '',
						}
					: {}),
				// The corrupted-data suite relaunches the app itself after a
				// recovery choice, and reads the vault across launches.
				...(path.basename(testInfo.file) === 'corrupt-state.spec.ts'
					? {
							TERMINAY_TEST_EXIT_INSTEAD_OF_RELAUNCH: '1',
							TERMINAY_TEST_CREDENTIAL_KEY: createHash('sha256')
								.update(userDataDir)
								.digest('hex'),
						}
					: {}),
				...(path.basename(testInfo.file) === 'remote-access.spec.ts'
					? { TERMINAY_TEST_ALLOW_UNAVAILABLE_WEBRTC_UI: '1' }
					: {}),
				// A notification is published five seconds after it arises. The suite
				// reads the header count constantly, so it runs with a short settle
				// period. Where activity and notification timing is what is under
				// test, the server keeps the test's clock instead, and the test ends
				// each period itself: the whole of terminal-signals.spec.ts, and any
				// test tagged HELD_SERVER_CLOCK.
				...(path.basename(testInfo.file) === 'terminal-signals.spec.ts' ||
				testInfo.tags.includes(HELD_SERVER_CLOCK)
					? { TERMINAY_TEST_SERVER_CLOCK: 'manual' }
					: { TERMINAY_TEST_NOTIFICATION_SETTLE_MS: '300' }),
				// Terminals held outside the app, so they survive a relaunch
				// (ADR-0035). Off everywhere else until the rollout turns it on.
				...([
					'terminals-survive-restart.spec.ts',
					'app-windows-survive-restart.spec.ts',
					'holder-relaunch.spec.ts',
					'holder-tmp-unusable.spec.ts',
					'workflows.spec.ts',
				].includes(path.basename(testInfo.file))
					? { TERMINAY_SESSION_HOLDER: '1' }
					: {}),
				// A 16 KiB replay window so a sustained flood outruns it during the
				// sub-second gap a Local transport loss leaves. Inert in production.
				...(path.basename(testInfo.file) ===
				'terminal-recovery-beyond-replay-window.spec.ts'
					? { TERMINAY_TEST_TERMINAL_REPLAY_BYTES: '16384' }
					: {}),
				// A paired server's credential has to be readable by the next
				// launch, so every launch on one data directory shares a key.
				...([
					'desktop-loopback-standalone-pairing.spec.ts',
					'desktop-remote-large-app-windows.spec.ts',
				].includes(path.basename(testInfo.file))
					? {
							TERMINAY_TEST_CREDENTIAL_KEY: createHash('sha256')
								.update(userDataDir)
								.digest('hex'),
						}
					: {}),
				TERMINAY_USER_DATA_DIR: userDataDir,
				TMP: temporaryDirectory,
				TMPDIR: temporaryDirectory,
				VITE_DEV_SERVER_URL: staticServer.url,
			},
		});

		let closed = false;
		return {
			electronApp,
			close: async () => {
				if (closed) return;
				closed = true;
				const shutdown = await Promise.allSettled([
					closeElectronAppGracefully(electronApp),
				]);
				const resources = await Promise.allSettled([
					withDeadline(staticServer.close(), 2_500, 'Closing the renderer server'),
					withDeadline(botApi?.close() ?? Promise.resolve(), 2_500, 'Closing the fake bot engine'),
					withDeadline(rendererArtifact.assertUnchanged(), 5_000, 'Checking the renderer artifact'),
				]);
				if (rendererArtifactParent)
					await rm(rendererArtifactParent, { recursive: true, force: true });
				const failure = [...shutdown, ...resources].find((result) => result.status === 'rejected');
				if (failure) throw failure.reason;
			},
		};
}

/** Session holders recorded under a data directory that are still running. */
function liveSessionHolderPids(userDataDir: string): number[] {
	const directory = path.join(userDataDir, 'session-holder');
	if (!existsSync(directory)) return [];
	const pids: number[] = [];
	for (const name of readdirSync(directory)) {
		if (!name.endsWith('.json')) continue;
		try {
			const { pid } = JSON.parse(
				readFileSync(path.join(directory, name), 'utf8'),
			) as { pid?: unknown };
			if (typeof pid !== 'number') continue;
			process.kill(pid, 0);
			pids.push(pid);
		} catch {
			/* unreadable, or no such process */
		}
	}
	return pids;
}

export const test = base.extend<ElectronFixtures, { _rendererArtifact: RendererArtifact }>({
	// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture callbacks require an object pattern here.
	_rendererArtifact: [async ({}, use) => {
		const artifact = await createWorkerRendererArtifact(path.resolve('dist'));
		workerRendererArtifact = artifact;
		try { await use(artifact); }
		finally {
			try {
				await closeSharedApp();
			} finally {
				workerRendererArtifact = undefined;
				await artifact.close();
			}
		}
	}, { scope: 'worker', auto: true }],
	userDataDir: async ({ sharedApp }, use, testInfo) => {
		// The app's own directory, whoever started it: it goes when the app does.
		if (sharedApp && sharesApp(testInfo)) {
			await use(await sharedAppDirectory(sharedKind(testInfo)));
			return;
		}
		const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'terminay-e2e-'));

		let leaked: number[] = [];
		try {
			await use(userDataDir);
		} finally {
			// A session holder is built to outlive the application, so a test
			// that starts one must end it. One left behind would keep shells
			// running on the machine long after the suite had finished.
			leaked = liveSessionHolderPids(userDataDir);
			for (const pid of leaked) {
				try {
					process.kill(pid, 'SIGKILL');
				} catch {
					/* already gone */
				}
			}
			await rm(userDataDir, { recursive: true, force: true });
		}
		if (leaked.length > 0)
			throw new Error(
				`a session holder outlived its test (pid ${leaked.join(', ')}); the test must end its terminals`,
			);
	},

	tempDir: async ({ sharedApp, userDataDir }, use, testInfo) => {
		// A bots test talks to the fake engine through its app's own folder.
		if (sharedApp && isBotsTest(testInfo) && sharesApp(testInfo)) {
			await use(path.join(userDataDir, 'temp'));
			return;
		}
		// Any other test has files of its own, which go when it ends.
		if (sharedApp && sharesApp(testInfo)) {
			const own = await mkdtemp(path.join(os.tmpdir(), 'terminay-e2e-'));
			try {
				await use(own);
			} finally {
				await rm(own, { recursive: true, force: true });
			}
			return;
		}
		const tempDir = path.join(userDataDir, 'temp');

		await rm(tempDir, { recursive: true, force: true });
		await mkdir(tempDir, { recursive: true });
		await use(tempDir);
	},

	sharedApp: [false, { option: true }],

	electronApp: [async ({ sharedApp, tempDir, userDataDir }, use, testInfo) => {
		if (
			sharedApp &&
			sharesApp(testInfo)
		) {
			const shared = await takeSharedApp(
				sharedKind(testInfo),
				(directories) => launchDesktopApp({ ...directories, shared: true, testInfo }),
			);
			try {
				await use(shared.electronApp);
			} finally {
				await finishDesktopTest({
					status: testInfo.status,
					expectedStatus: testInfo.expectedStatus,
					diagnostics: (lines, signal) =>
						collectFailureDiagnostics(shared.electronApp, shared.directory, lines, signal),
					dispose: () => returnSharedApp(testInfo.status === 'passed'),
				});
			}
			return;
		}
		// Two apps would compete for the display's focus and clipboard.
		await closeSharedApp();
		const launched = await launchDesktopApp({ tempDir, userDataDir, testInfo });
		try {
			await use(launched.electronApp);
		} finally {
			await finishDesktopTest({
				status: testInfo.status,
				expectedStatus: testInfo.expectedStatus,
				diagnostics: (lines, signal) =>
					collectFailureDiagnostics(launched.electronApp, userDataDir, lines, signal),
				dispose: launched.close,
			});
		}
	}, { timeout: 240_000 }],

	mainWindow: [async ({ electronApp }, use) => {
		const mainWindow = await prepareWindow(await electronApp.firstWindow());
		await expect(mainWindow.locator('.project-tabbar')).toBeVisible({
			timeout: desktopAppReadyTimeoutMs,
		});
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1, {
			timeout: desktopAppReadyTimeoutMs,
		});
		await use(mainWindow);
	}, { timeout: desktopAppReadyTimeoutMs }],

	appHarness: async ({ electronApp, mainWindow }, use) => {
		await use({
			dialogs: async (page = mainWindow) => {
				await prepareWindow(page);
				return createDialogController(page);
			},
			openChildWindow: (action) => openChildWindow(electronApp, action),
			openMacroLauncher: (page = mainWindow, options) =>
				openMacroLauncher(page, options),
			openMacrosSettings: (page = mainWindow) =>
				openMacrosSettings(electronApp, page),
			openRemoteAccessSettings: (page = mainWindow) =>
				openRemoteAccessSettings(electronApp, page),
			openServersSettings: (page = mainWindow) =>
				openServersSettings(electronApp, page),
			openSettingsAt: (place, categoryId, page = mainWindow) =>
				openSettingsAt(electronApp, page, place, categoryId),
			openSettingsWindow: (options) =>
				openSettingsWindow(electronApp, options?.page ?? mainWindow, {
					sectionId: options?.sectionId,
					itemId: options?.itemId,
				}),
			prepareWindow,
			sendAppCommand: (command, page = mainWindow) =>
				sendAppCommand(page, command),
		});
	},

	createWorkspace: async ({ tempDir }, use) => {
		await use((options?: WorkspaceOptions) =>
			createFixtureWorkspace(tempDir, options),
		);
	},
});

export { expect };

function persistenceFaultForTest(
	title: string,
): 'unreadable' | 'invalid' | 'uncommittable' {
	if (title.includes('unreadable')) return 'unreadable';
	if (title.includes('invalid')) return 'invalid';
	return 'uncommittable';
}
