import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './fixtures';
import { activeStartChooser, createStartedProject } from './support/project-start';
import { setDeviceAppearance } from './support/settings';

// One worker, in order: the second test is handed the first one's app.
test.describe.configure({ mode: 'serial' });

let firstProcess: number | undefined;
let firstTheme: string;
let initialUrl: string;
const leftover = 'unknown-test-state.json';

const theme = (app: ElectronApplication) =>
	app.evaluate(({ nativeTheme }) => nativeTheme.themeSource);

// @covers pull-request-ci: End-to-end tests share a running app
test('a test may leave projects, storage, settings, dialogs and windows changed', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	firstProcess = electronApp.process().pid;
	initialUrl = mainWindow.url();
	firstTheme = await theme(electronApp);
	const changedTheme = firstTheme === 'light' ? 'dark' : 'light';
	const workspace = await createWorkspace({ name: 'shared-app-left-behind' });
	await createStartedProject(mainWindow, { folder: workspace.rootDir });
	await expect(mainWindow.locator('.project-tab')).toHaveCount(2);
	await expect(mainWindow.locator('.project-tab--active')).toContainText('shared-app-left-behind');
	await setDeviceAppearance(mainWindow, changedTheme);
	expect(await theme(electronApp)).toBe(changedTheme);
	await mainWindow.evaluate(async () => {
		history.replaceState(null, '', '?view=terminal#left-behind');
		localStorage.setItem('shared-app-left-behind', '1');
		sessionStorage.setItem('shared-app-left-behind', '1');
		await new Promise<void>((resolve, reject) => {
			const request = indexedDB.open('shared-app-left-behind');
			request.onerror = () => reject(request.error);
			request.onsuccess = () => {
				request.result.close();
				resolve();
			};
		});
	});
	await electronApp.evaluate(async ({ BrowserWindow, clipboard, dialog, screen }) => {
		await clipboard.writeText('shared-app-left-behind');
		dialog.showErrorBox = function leftBehind() {};
		screen.getCursorScreenPoint = () => ({ x: -99999, y: -99999 });
		BrowserWindow.getAllWindows()
			.find((window) => window.isVisible())
			?.webContents.setZoomLevel(2);
	});
	// Teardown destroys this window. Let Electron finish creating its renderer
	// and Playwright attach to it before handing the app back for reset.
	await Promise.all([
		electronApp.waitForEvent('window'),
		electronApp.evaluate(async ({ BrowserWindow }) => {
			const extra = new BrowserWindow({ show: false });
			await extra.loadURL('about:blank');
		}),
	]);
});

// @covers pull-request-ci: End-to-end tests share a running app
test('the next test meets the same app as a first launch leaves it', async ({
	electronApp,
	mainWindow,
	userDataDir,
}) => {
	expect(electronApp.process().pid).toBe(firstProcess);
	expect(mainWindow.url()).toBe(initialUrl);
	await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(1);
	await expect(mainWindow.getByText('shared-app-left-behind')).toHaveCount(0);
	expect(await theme(electronApp)).toBe(firstTheme);
	expect(
		await mainWindow.evaluate(async () => [
			localStorage.getItem('shared-app-left-behind'),
			sessionStorage.getItem('shared-app-left-behind'),
			(await indexedDB.databases()).some(({ name }) => name === 'shared-app-left-behind'),
		]),
	).toEqual([null, null, false]);
	expect(
		await electronApp.evaluate(async ({ BrowserWindow, clipboard, dialog, screen }) => ({
			clipboard: await clipboard.readText(),
			cursorStubbed: screen.getCursorScreenPoint().x === -99999,
			dialog: dialog.showErrorBox.name === 'leftBehind',
			windows: BrowserWindow.getAllWindows().length,
			zoom: BrowserWindow.getAllWindows()[0]?.webContents.getZoomLevel(),
		})),
	).toEqual({ clipboard: '', cursorStubbed: false, dialog: false, windows: 1, zoom: 0 });
	await mainWindow.getByLabel('Create project').click();
	const chooser = activeStartChooser(mainWindow);
	await expect(chooser).toBeVisible();
	await expect(chooser.getByText('No recent projects yet.')).toBeVisible();
	await writeFile(path.join(userDataDir, leftover), '{}');
});

// @covers pull-request-ci: End-to-end tests share a running app
test('changed profile data causes a fresh app and profile', async ({
	electronApp,
	mainWindow,
	userDataDir,
}) => {
	expect(electronApp.process().pid).not.toBe(firstProcess);
	await expect(access(path.join(userDataDir, leftover))).rejects.toMatchObject({
		code: 'ENOENT',
	});
	await expect(mainWindow.locator('.project-tab')).toHaveCount(1);
});
