import { expect, test } from './fixtures';

// One worker, in order: the second test is handed the first one's app.
test.describe.configure({ mode: 'serial' });

let firstProcess: number | undefined;

// @covers pull-request-ci: End-to-end tests share a running app
test('a test may leave projects, storage, settings, dialogs and windows changed', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	firstProcess = electronApp.process().pid;
	await createWorkspace({ name: 'shared-app-left-behind' });
	await mainWindow.evaluate(() => {
		localStorage.setItem('shared-app-left-behind', '1');
		sessionStorage.setItem('shared-app-left-behind', '1');
	});
	await electronApp.evaluate(async ({ BrowserWindow, clipboard, dialog }) => {
		await clipboard.writeText('shared-app-left-behind');
		dialog.showErrorBox = function leftBehind() {};
		new BrowserWindow({ show: false });
		BrowserWindow.getAllWindows()
			.find((window) => window.isVisible())
			?.webContents.setZoomLevel(2);
	});
});

// @covers pull-request-ci: End-to-end tests share a running app
test('the next test meets the same app as a first launch leaves it', async ({
	electronApp,
	mainWindow,
}) => {
	expect(electronApp.process().pid).toBe(firstProcess);
	await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1);
	await expect(mainWindow.getByText('shared-app-left-behind')).toHaveCount(0);
	expect(
		await mainWindow.evaluate(() => [
			localStorage.getItem('shared-app-left-behind'),
			sessionStorage.getItem('shared-app-left-behind'),
		]),
	).toEqual([null, null]);
	expect(
		await electronApp.evaluate(async ({ BrowserWindow, clipboard, dialog }) => ({
			clipboard: await clipboard.readText(),
			dialog: dialog.showErrorBox.name === 'leftBehind',
			windows: BrowserWindow.getAllWindows().length,
			zoom: BrowserWindow.getAllWindows()[0]?.webContents.getZoomLevel(),
		})),
	).toEqual({ clipboard: '', dialog: false, windows: 1, zoom: 0 });
});
