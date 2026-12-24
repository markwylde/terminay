import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';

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

type SharedApp = Launched & {
	readonly directory: string;
	readonly window: Page;
	readonly windowId: number;
	readonly baseline: ReadonlyMap<string, string>;
	readonly bounds: Electron.Rectangle;
	readonly minimumSize: readonly number[];
	/** Set once a test emulates a viewport, media or input on the page. */
	readonly emulated: { by?: string };
};

const RENEW_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 15_000;
const RESET_MARK = '__terminayE2EReset';

/** Rewritten while the app runs, or put back by the workspace reset, which says
 * so itself when it cannot. */
const UNSTABLE_STATE =
	/^(?:[A-Z].*|blob_storage|declarative_performance_observer\.db.*|extensions|logs|temp|shared_proto_db|server-settings\.v1\.json|terminal-settings\.json|remote-access-settings\.json|workspace\..*|window-composition\..*|.*\.previous|.*\.pre-migration\..*|.*\.tmp)$/u;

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

async function firstTerminal(window: Page): Promise<void> {
	await window
		.locator('.project-tabbar')
		.waitFor({ timeout: READY_TIMEOUT_MS });
	await window
		.locator('.terminal-tab-content')
		.first()
		.waitFor({ timeout: READY_TIMEOUT_MS });
}

/** Emulation belongs to the page, not its document: a reload keeps it, and
 * Playwright cannot take all of it off. */
function watchEmulation(window: Page): { by?: string } {
	const emulated: { by?: string } = {};
	const watch = (target: object, method: string) => {
		const original = Reflect.get(target, method) as (...args: unknown[]) => unknown;
		Reflect.set(target, method, (...args: unknown[]) => {
			emulated.by = method;
			return original.apply(target, args);
		});
	};
	watch(window, 'setViewportSize');
	watch(window, 'emulateMedia');
	watch(window.context(), 'newCDPSession');
	return emulated;
}

async function start(launch: Launch): Promise<SharedApp> {
	const directory = await mkdtemp(path.join(os.tmpdir(), 'terminay-e2e-shared-'));
	const tempDir = path.join(directory, 'temp');
	await mkdir(tempDir, { recursive: true });
	const launched = await launch({ tempDir, userDataDir: directory });
	const { electronApp } = launched;
	const window = await electronApp.firstWindow();
	// Storage is emptied by the next document, before any of its scripts: the
	// one being left may still write while it unloads.
	await window.addInitScript((mark) => {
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
	await electronApp.evaluate(({ dialog, shell }) => {
		const { showErrorBox, showMessageBox, showMessageBoxSync, showOpenDialog, showSaveDialog } = dialog;
		const { beep, openExternal, openPath, showItemInFolder } = shell;
		(globalThis as { __terminayE2ENative?: unknown }).__terminayE2ENative = {
			dialog: { showErrorBox, showMessageBox, showMessageBoxSync, showOpenDialog, showSaveDialog },
			shell: { beep, openExternal, openPath, showItemInFolder },
		};
	});
	return {
		...launched,
		directory,
		window,
		windowId,
		bounds,
		minimumSize,
		emulated: watchEmulation(window),
		baseline: await persistentState(directory),
	};
}

/** Close what the test opened. Resolves with why the app cannot be reused. */
async function clear(app: SharedApp): Promise<string | undefined> {
	if (app.window.isClosed()) return 'its first window was closed';
	if (app.emulated.by !== undefined) return `its test called ${app.emulated.by}`;
	if (app.window.listenerCount('dialog') > 0)
		return 'its test left a dialog handler';
	const refusal = await app.electronApp.evaluate(
		({ BrowserWindow, clipboard, dialog, shell }, { bounds, minimumSize, windowId }) => {
			for (const window of BrowserWindow.getAllWindows()) {
				if (window.id !== windowId) {
					window.destroy();
					continue;
				}
				if (window.isFullScreen()) window.setFullScreen(false);
				if (window.isMaximized()) window.unmaximize();
				window.setBounds(bounds);
				window.setMinimumSize(minimumSize[0] ?? 0, minimumSize[1] ?? 0);
				window.webContents.setZoomLevel(0);
			}
			const host = globalThis as typeof globalThis & {
				__terminayE2ENative?: { dialog: object; shell: object };
				__terminayTestResetWorkspace?: () => Promise<string | undefined>;
			};
			Object.assign(dialog, host.__terminayE2ENative?.dialog);
			Object.assign(shell, host.__terminayE2ENative?.shell);
			clipboard.clear();
			return host.__terminayTestResetWorkspace === undefined
				? 'the workspace reset test seam is unavailable'
				: host.__terminayTestResetWorkspace();
		},
		{
			bounds: app.bounds,
			minimumSize: app.minimumSize,
			windowId: app.windowId,
		},
	);
	if (refusal !== undefined) return refusal;
	const changed = changedState(app.baseline, await persistentState(app.directory));
	return changed.length > 0 ? `its test changed ${changed.join(', ')}` : undefined;
}

async function reload(app: SharedApp): Promise<void> {
	await app.window.evaluate((mark) => sessionStorage.setItem(mark, '1'), RESET_MARK);
	await app.window.reload();
	await firstTerminal(app.window);
	await app.electronApp.evaluate(
		({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.focus(),
		app.windowId,
	);
}

async function replace(reason: string): Promise<void> {
	// Printed so a log shows how often sharing pays, and what stops it.
	console.log(`[shared app] closed: ${reason}`);
	await closeSharedApp();
}

const reasonOf = (error: unknown) =>
	(error instanceof Error ? error.message : String(error)).split('\n')[0];

/** A running app showing a first launch's workspace. */
export async function takeSharedApp(launch: Launch): Promise<SharedApp> {
	if (current !== undefined) {
		try {
			await within(reload(current), 'loading its window again');
			return current;
		} catch (error) {
			await replace(reasonOf(error));
		}
	}
	current = await start(launch);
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

export async function closeSharedApp(): Promise<void> {
	const app = current;
	current = undefined;
	if (app === undefined) return;
	await app.close();
	await rm(app.directory, {
		recursive: true,
		force: true,
		maxRetries: 5,
		retryDelay: 200,
	});
}
