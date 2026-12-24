import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CDPSession, ElectronApplication, Page } from '@playwright/test';

/**
 * One running app per worker, handed from test to test.
 *
 * Starting Terminay costs a test more than most tests' own work. After a test
 * passes, its app closes every project, opens the first launch's workspace
 * again, and loads its window afresh, so the next test meets a new document,
 * empty browser storage and one terminal. What cannot be put back is not
 * guessed at: an app whose test failed, or whose data directory differs from
 * the one it started with, is closed, and the next test starts another.
 */

type Launched = {
	readonly electronApp: ElectronApplication;
	readonly close: () => Promise<void>;
};
type Launch = (directories: {
	readonly tempDir: string;
	readonly userDataDir: string;
}) => Promise<Launched>;

/** A bots app also has a fake container engine, whose image a test expects. */
export type SharedAppKind = 'workspace' | 'bots';

type SharedApp = Launched & {
	readonly kind: SharedAppKind;
	readonly directory: string;
	readonly window: Page;
	readonly initialUrl: string;
	readonly windowId: number;
	readonly baseline: ReadonlyMap<string, string>;
	readonly bounds: Electron.Rectangle;
	readonly minimumSize: readonly number[];
	/** What a test emulated on the page. */
	readonly emulated: Emulation;
	/** The main process's globals before any test ran. */
	readonly globals: readonly string[];
	/** The page as it is with nothing emulated. */
	readonly look: Record<string, unknown>;
};

const RENEW_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 15_000;
const RESET_MARK = '__terminayE2EReset';
type SharedAppHost = typeof globalThis & {
	__terminayE2ENative?: { dialog: object; shell: object; screen: object };
	__terminayE2ESharedApp?: {
		recordBaseline: () => Promise<void>;
		resetWorkspace: () => Promise<string | undefined>;
	};
};

/** What the fake engine keeps between tests: that it is ready to use. */
const KEPT_BY_ENGINE = /^(?:image-|volume-terminay-engine-identity)/u;

/** Rewritten while the app runs, or put back by the workspace reset, which says
 * so itself when it cannot. */
const UNSTABLE_STATE =
	/^(?:[A-Z].*|\..*|automations\.v1\.json|automation-runs\.v1\.json|blob_storage|bots|vault|declarative_performance_observer\.db.*|extensions|logs|temp|shared_proto_db|server-macros\.v1\.json|server-settings\.v1\.json|terminal-settings\.json|remote-access-settings\.json|workflow-templates\.v1\.json|workspace\..*|window-composition\..*|.*\.previous|.*\.pre-migration\..*|.*\.tmp)$/u;

let current: SharedApp | undefined;

async function persistentState(directory: string): Promise<Map<string, string>> {
	const state = new Map<string, string>();
	const visit = async (relative: string): Promise<void> => {
		const entries = await readdir(path.join(directory, relative), {
			withFileTypes: true,
		}).catch(() => []);
		for (const entry of entries) {
			if (UNSTABLE_STATE.test(entry.name)) continue;
			const name = path.join(relative, entry.name);
			if (entry.isDirectory()) await visit(name);
			else if (entry.isFile()) {
				const content = await readFile(path.join(directory, name)).catch(() => '');
				state.set(name, createHash('sha256').update(content).digest('hex'));
			}
		}
	};
	await visit('');
	return state;
}

function changedState(
	before: ReadonlyMap<string, string>,
	after: ReadonlyMap<string, string>,
): string[] {
	return [...new Set([...before.keys(), ...after.keys()])].filter(
		(name) => before.get(name) !== after.get(name),
	);
}

async function within<T>(work: Promise<T>, what: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`${what} took over ${RENEW_TIMEOUT_MS}ms`)),
					RENEW_TIMEOUT_MS,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

/** A probe or patch a test puts in the main process is kept on a global. */
const mainGlobals = (app: ElectronApplication) =>
	app.evaluate(() => Object.getOwnPropertyNames(globalThis));

async function firstTerminal(window: Page): Promise<void> {
	// Watch both parts of the first workspace in the renderer on each frame.
	// Two sequential locator waits back off separately on every app reload.
	await window.waitForFunction(
		() => {
			const visible = (element: Element | null) => {
				if (!element?.checkVisibility({ visibilityProperty: true })) return false;
				const { width, height } = element.getBoundingClientRect();
				return width > 0 && height > 0;
			};
			const bars = document.querySelectorAll('.project-tabbar');
			return bars.length === 1 && visible(bars.item(0)) &&
				visible(document.querySelector('.terminal-tab-content'));
		},
		undefined,
		{ timeout: READY_TIMEOUT_MS },
	);
}

/** What a test may emulate, as the page sees it. */
const look = (window: Page) =>
	window.evaluate(
		(): Record<string, unknown> => ({
			...Object.fromEntries(
				[
					'(prefers-color-scheme: dark)',
					'(prefers-reduced-motion: reduce)',
					'(prefers-contrast: more)',
					'(forced-colors: active)',
					'(pointer: coarse)',
					'(hover: none)',
					'print',
				].map((query) => [query, matchMedia(query).matches]),
			),
			maxTouchPoints: navigator.maxTouchPoints,
			PointerEvent: typeof PointerEvent,
			devicePixelRatio,
			innerWidth,
			innerHeight,
		}),
	);

type Emulation = {
	/** The call that cannot be undone, if a test made one. */
	by?: string;
	undo(): Promise<void>;
};

/** Emulation belongs to the page, not its document: a reload keeps it. Undo
 * what can be undone; `look` tells whether that was all of it. */
function watchEmulation(app: ElectronApplication, window: Page): Emulation {
	let media = false;
	const sessions = new Set<CDPSession>();
	const emulateMedia = window.emulateMedia.bind(window);
	const setViewportSize = window.setViewportSize.bind(window);
	const context = window.context();
	const newCDPSession = context.newCDPSession.bind(context);
	const emulation: Emulation = {
		async undo() {
			// A session's own emulation ends with it.
			for (const session of sessions) await session.detach().catch(() => {});
			sessions.clear();
			if (!media) return;
			await emulateMedia({
				media: null,
				// Playwright's own values for a page nothing was emulated on.
				colorScheme: 'light',
				reducedMotion: 'no-preference',
				forcedColors: 'none',
				contrast: 'no-preference',
			});
			media = false;
		},
	};
	window.emulateMedia = async (options) => {
		media = true;
		await emulateMedia(options);
	};
	context.newCDPSession = async (target) => {
		const session = await newCDPSession(target);
		sessions.add(session);
		const send = session.send.bind(session) as (...args: unknown[]) => unknown;
		Reflect.set(session, 'send', (method: string, ...rest: unknown[]) => {
			// Playwright's own session holds the focus this takes away.
			if (method === 'Emulation.setFocusEmulationEnabled') emulation.by = method;
			return send(method, ...rest);
		});
		return session;
	};
	// A clock is the application's, not the page's: it outlasts a reload, and
	// a test that ends holding it would stop the next one's animations. There
	// is no taking it off again.
	const { clock } = context;
	const installClock = clock.install.bind(clock);
	clock.install = async (options) => {
		emulation.by = 'clock.install';
		await installClock(options);
	};
	// Playwright cannot take a viewport off again, so the window itself is
	// resized: a page of that size either way.
	window.setViewportSize = async (size) => {
		const native = await app.browserWindow(window);
		await native.evaluate((target, { width, height }) => {
			target.setMinimumSize(0, 0);
			target.setContentSize(width, height);
		}, size);
		const resized = await window
			.waitForFunction(
				({ width, height }) => innerWidth === width && innerHeight === height,
				size,
				{ timeout: 2_000 },
			)
			.then(
				() => true,
				() => false,
			);
		if (resized) return;
		emulation.by = 'setViewportSize';
		await setViewportSize(size);
	};
	return emulation;
}

/** Where the next shared app will keep its data, before it has started. */
let prepared: string | undefined;

async function start(kind: SharedAppKind, launch: Launch): Promise<SharedApp> {
	const directory = await sharedAppDirectory(kind);
	prepared = undefined;
	const tempDir = path.join(directory, 'temp');
	let launched: Launched | undefined;
	try {
		launched = await launch({ tempDir, userDataDir: directory });
		const { electronApp } = launched;
		const window = await electronApp.firstWindow();
		// Storage is emptied by the next document, before any of its scripts: the
		// one being left may still write while it unloads.
		await window.addInitScript((mark) => {
			// Frames get this too, and a sandboxed one may not touch storage.
			if (window !== window.top) return;
			if (sessionStorage.getItem(mark) === null) return;
			sessionStorage.clear();
			localStorage.clear();
		}, RESET_MARK);
		await firstTerminal(window);
		const nativeWindow = await electronApp.browserWindow(window);
		const { bounds, minimumSize, windowId } = await nativeWindow.evaluate((native) => ({
			bounds: native.getBounds(),
			minimumSize: native.getMinimumSize(),
			windowId: native.id,
		}));
		// Tests answer native dialogs by replacing these; keep the real ones.
		await electronApp.evaluate(async ({ dialog, screen, shell }) => {
			const host = globalThis as SharedAppHost;
			if (host.__terminayE2ESharedApp === undefined)
				throw new Error('The shared-app fixture entry point is unavailable.');
			await host.__terminayE2ESharedApp.recordBaseline();
			const { showErrorBox, showMessageBox, showMessageBoxSync, showOpenDialog, showSaveDialog } = dialog;
			const { beep, openExternal, openPath, showItemInFolder } = shell;
			host.__terminayE2ENative = {
				dialog: { showErrorBox, showMessageBox, showMessageBoxSync, showOpenDialog, showSaveDialog },
				screen: { getCursorScreenPoint: screen.getCursorScreenPoint },
				shell: { beep, openExternal, openPath, showItemInFolder },
			};
		});
		return {
			...launched,
			kind,
			directory,
			window,
			initialUrl: window.url(),
			windowId,
			bounds,
			minimumSize,
			emulated: watchEmulation(electronApp, window),
			look: await look(window),
			globals: await mainGlobals(electronApp),
			baseline: await persistentState(directory),
		};
	} catch (error) {
		try {
			await launched?.close();
		} finally {
			await removeProfile(directory);
		}
		throw error;
	}
}

/** Close what the test opened. Resolves with why the app cannot be reused. */
async function clear(app: SharedApp): Promise<string | undefined> {
	if (app.window.isClosed()) return 'its first window was closed';
	if (app.emulated.by !== undefined) return `its test called ${app.emulated.by}`;
	await app.emulated.undo();
	if (app.window.listenerCount('dialog') > 0)
		return 'its test left a dialog handler';
	const added = (await mainGlobals(app.electronApp)).filter(
		(name) => !app.globals.includes(name),
	);
	if (added.length > 0) return `its test left ${added.join(', ')} in the app`;
	const refusal = await app.electronApp.evaluate(
		async ({ BrowserWindow, clipboard, dialog, screen, shell }, { bounds, minimumSize, windowId }) => {
			for (const window of BrowserWindow.getAllWindows()) {
				if (window.id !== windowId) {
					window.destroy();
					continue;
				}
				if (window.isFullScreen()) window.setFullScreen(false);
				if (window.isMaximized()) window.unmaximize();
				window.setMinimumSize(minimumSize[0] ?? 0, minimumSize[1] ?? 0);
				window.setBounds(bounds);
				window.webContents.setZoomLevel(0);
			}
			const host = globalThis as SharedAppHost;
			Object.assign(dialog, host.__terminayE2ENative?.dialog);
			Object.assign(screen, host.__terminayE2ENative?.screen);
			Object.assign(shell, host.__terminayE2ENative?.shell);
			clipboard.clear();
			if (host.__terminayE2ESharedApp === undefined)
				return 'the shared-app fixture entry point is unavailable';
			const refusal = await host.__terminayE2ESharedApp.resetWorkspace();
			if (refusal !== undefined) return refusal;
			const primary = BrowserWindow.fromId(windowId);
			if (!primary) return 'its first window was closed';
			await primary.webContents.session.clearStorageData({
				storages: ['cookies', 'filesystem', 'indexdb', 'serviceworkers', 'cachestorage'],
			});
			return undefined;
		},
		{
			bounds: app.bounds,
			minimumSize: app.minimumSize,
			windowId: app.windowId,
		},
	);
	if (refusal !== undefined) return refusal;
	if (app.kind === 'bots') await clearEngine(app.directory);
	const changed = changedState(app.baseline, await persistentState(app.directory));
	return changed.length > 0 ? `its test changed ${changed.join(', ')}` : undefined;
}

/** Forget what a test told the fake engine, and what the engine recorded. */
async function clearEngine(directory: string): Promise<void> {
	const root = path.join(directory, 'temp', 'fake-bots');
	for (const name of await readdir(root).catch(() => []))
		if (!KEPT_BY_ENGINE.test(name))
			await rm(path.join(root, name), { recursive: true, force: true });
}

async function reload(app: SharedApp): Promise<void> {
	// A route test can finish on an auxiliary page without a terminal.
	// Restore even a hash-only change before the full document reload.
	await app.window.evaluate(({ mark, initialUrl }) => {
		if (location.href !== initialUrl) history.replaceState(null, '', initialUrl);
		sessionStorage.setItem(mark, '1');
	}, { mark: RESET_MARK, initialUrl: app.initialUrl });
	await app.window.reload();
	await firstTerminal(app.window);
	const now = await look(app.window);
	const left = Object.keys(app.look).filter((key) => now[key] !== app.look[key]);
	if (left.length > 0)
		throw new Error(
			`its test left ${left.map((key) => `${key} ${now[key]}, not ${app.look[key]}`).join('; ')}`,
		);
	await app.electronApp.evaluate(
		({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.focus(),
		app.windowId,
	);
}

async function replace(reason: string): Promise<void> {
	// Printed so a log shows how often sharing pays, and what stops it.
	console.log(`[shared app] closed: ${reason}`);
	await closeCurrentApp();
}

const reasonOf = (error: unknown) =>
	(error instanceof Error ? error.message : String(error)).split('\n')[0];

/** The data directory of the app a test is about to be handed. */
export async function sharedAppDirectory(kind: SharedAppKind): Promise<string> {
	if (current?.kind === kind) return current.directory;
	if (prepared === undefined) {
		prepared = await mkdtemp(path.join(os.tmpdir(), 'terminay-e2e-shared-'));
		await mkdir(path.join(prepared, 'temp'), { recursive: true });
	}
	return prepared;
}

/** A running app showing a first launch's workspace. */
export async function takeSharedApp(
	kind: SharedAppKind,
	launch: Launch,
): Promise<SharedApp> {
	if (current !== undefined && current.kind !== kind)
		await replace('the next test needs another kind');
	if (current !== undefined) {
		try {
			await within(reload(current), 'loading its window again');
			return current;
		} catch (error) {
			// The test already holds this app's directory: start again in it.
			const { directory } = current;
			console.log(`[shared app] closed: ${reasonOf(error)}`);
			await closeCurrentApp();
			await mkdir(path.join(directory, 'temp'), { recursive: true });
			prepared = directory;
		}
	}
	current = await start(kind, launch);
	return current;
}

/** Give the app back once its test is over, before the test's files go. */
export async function returnSharedApp(passed: boolean): Promise<void> {
	if (current === undefined) return;
	if (!passed) return await replace('its test did not pass');
	const refusal = await within(clear(current), 'clearing its workspace').catch(
		reasonOf,
	);
	if (refusal !== undefined) await replace(refusal);
}

async function removeProfile(directory: string): Promise<void> {
	await rm(directory, {
		recursive: true,
		force: true,
		maxRetries: 5,
		retryDelay: 200,
	});
}

async function closeCurrentApp(): Promise<void> {
	const app = current;
	current = undefined;
	if (app === undefined) return;
	try {
		await app.close();
	} finally {
		await removeProfile(app.directory);
	}
}

export async function closeSharedApp(): Promise<void> {
	const pendingDirectory = prepared;
	prepared = undefined;
	try {
		await closeCurrentApp();
	} finally {
		if (pendingDirectory !== undefined) await removeProfile(pendingDirectory);
	}
}
