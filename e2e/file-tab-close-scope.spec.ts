import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createStartedProject } from './support/project-start';
import {
	fileExplorerItem,
	openFileExplorer,
	selectFileView,
	setMonacoValue,
	setProjectRoot,
} from './support/ui';

// Every workspace stays mounted behind the one on screen, so closing a file tab
// in one project must leave the file tabs of the others alone.

const UNSAVED = 'typed but never saved';

async function resize(
	page: Page,
	electronApp: ElectronApplication,
	width: number,
	height: number,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate(
		(window, bounds) => window.setBounds(bounds),
		{ x: 40, y: 40, width, height },
	);
}

const fileTabCloses = (page: Page) => page.getByLabel('Close file tab');
const activeWorkspace = (page: Page) =>
	page.locator('.project-workspace--active');

async function openFile(page: Page, name: string): Promise<void> {
	await openFileExplorer(page);
	await fileExplorerItem(activeWorkspace(page), name).dblclick();
	await expect(
		activeWorkspace(page).getByLabel('Close file tab'),
	).toHaveCount(1);
}

/**
 * A file with an unsaved edit open in the first project, then another file open
 * in a second project, which is left in front.
 */
async function openOneFileInEachProject(
	page: Page,
	firstRoot: string,
	secondRoot: string,
): Promise<void> {
	await setProjectRoot(page, firstRoot);
	await openFile(page, 'first.txt');
	await selectFileView(page, 'Text');
	await expect(page.locator('.monaco-editor')).toContainText('first on disk');
	await setMonacoValue(page, UNSAVED);
	await expect(page.locator('.file-tab__dirty--visible')).toHaveCount(1);

	await createStartedProject(page, { folder: secondRoot });
	await openFile(page, 'second.txt');
	await expect(fileTabCloses(page)).toHaveCount(2);
}

async function expectFirstProjectUntouched(page: Page): Promise<void> {
	await expect(
		activeWorkspace(page).getByLabel('Close file tab'),
	).toHaveCount(0);
	await expect(fileTabCloses(page)).toHaveCount(1);
	await page.locator('.project-tab').first().click();
	await expect(
		activeWorkspace(page).getByLabel('Close file tab'),
	).toHaveCount(1);
	await expect(page.locator('.file-tab__dirty--visible')).toHaveCount(1);
	await expect(activeWorkspace(page).locator('.monaco-editor')).toContainText(
		UNSAVED,
	);
}

// @covers workspace-and-project-tabs: File and folder panels
test('a file tab close button leaves the file tabs of other projects open', async ({
	createWorkspace,
	mainWindow,
}) => {
	const first = await createWorkspace({
		name: 'close-scope-tab-first',
		seed: { files: { 'first.txt': 'first on disk\n' } },
	});
	const second = await createWorkspace({
		name: 'close-scope-tab-second',
		seed: { files: { 'second.txt': 'second on disk\n' } },
	});
	await openOneFileInEachProject(mainWindow, first.rootDir, second.rootDir);

	await activeWorkspace(mainWindow).getByLabel('Close file tab').click();

	await expectFirstProjectUntouched(mainWindow);
});

// @covers workspace-and-project-tabs: File and folder panels
test('closing a file from the phone switcher leaves the file tabs of other projects open', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const first = await createWorkspace({
		name: 'close-scope-switcher-first',
		seed: { files: { 'first.txt': 'first on disk\n' } },
	});
	const second = await createWorkspace({
		name: 'close-scope-switcher-second',
		seed: { files: { 'second.txt': 'second on disk\n' } },
	});
	await openOneFileInEachProject(mainWindow, first.rootDir, second.rootDir);

	await resize(mainWindow, electronApp, 390, 740);
	await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
	const drawer = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
	await drawer.locator('[data-compact-switcher-edit="true"]').click();
	await drawer.getByRole('button', { name: 'Close second.txt' }).click();
	await expect(
		drawer.getByRole('button', { name: 'Close second.txt' }),
	).toHaveCount(0);
	await mainWindow.keyboard.press('Escape');
	await resize(mainWindow, electronApp, 1280, 800);
	await expect(mainWindow.locator('.project-tabbar-projects')).toBeVisible();

	await expectFirstProjectUntouched(mainWindow);
});
