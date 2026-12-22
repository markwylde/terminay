import type { Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { expect, test } from './fixtures';
import { sendAppCommand } from './support/app';
import { setDeviceAppearance } from './support/settings';
import {
	confirmDelete,
	createPlainFolder,
	openFolderMenu,
	selectFolder,
} from './support/folders';
import {
	contextMenuItem,
	fileExplorerItem,
	openFileExplorer,
	selectFileView,
	setMonacoValue,
	setProjectRoot,
} from './support/ui';

// Edits made in the Text view reach disk only on save, so closing what holds
// them asks first.

const ON_DISK = 'first on disk\n';
const UNSAVED = 'typed but never saved';

async function editWithoutSaving(page: Page, rootDir: string): Promise<void> {
	await setProjectRoot(page, rootDir);
	await openFileExplorer(page);
	await fileExplorerItem(page, 'first.txt').dblclick();
	await selectFileView(page, 'Text');
	await expect(page.locator('.monaco-editor')).toContainText('first on disk');
	await setMonacoValue(page, UNSAVED);
	await expect(page.locator('.file-tab__dirty--visible')).toHaveCount(1);
}

// @covers file-viewer: Unsaved edits are confirmed before close
test('closing a tab with unsaved Text edits asks first, and Cancel keeps them', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-cancel',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await editWithoutSaving(mainWindow, workspace.rootDir);

	await mainWindow.getByLabel('Close file tab').click();

	const question = mainWindow.getByRole('alertdialog');
	await expect(question).toContainText('first.txt');
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(question).toHaveCount(0);
	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);
	await expect(mainWindow.locator('.monaco-editor')).toContainText(UNSAVED);
	expect(await workspace.readText('first.txt')).toBe(ON_DISK);
});

// @covers file-viewer: Unsaved edits are confirmed before close
test('Save writes the edits and then closes the tab', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-save',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await editWithoutSaving(mainWindow, workspace.rootDir);

	await mainWindow.getByLabel('Close file tab').click();
	await mainWindow
		.getByRole('alertdialog')
		.getByRole('button', { name: 'Save', exact: true })
		.click();

	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0);
	expect(await workspace.readText('first.txt')).toBe(UNSAVED);
});

// @covers file-viewer: Unsaved edits are confirmed before close
test('the close command asks too, and Discard leaves the file as it was', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}, testInfo) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-discard',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await editWithoutSaving(mainWindow, workspace.rootDir);

	const question = mainWindow.getByRole('alertdialog');
	for (const scheme of ['light', 'dark'] as const) {
		await setDeviceAppearance(mainWindow, scheme);
		await expect(mainWindow.locator('html')).toHaveAttribute(
			'data-tds-theme',
			scheme,
		);
		await sendAppCommand(mainWindow, 'close-active');
		await expect(
			question.getByRole('button', { name: 'Cancel' }),
		).toBeFocused();
		await mainWindow.screenshot({
			animations: 'disabled',
			path: testInfo.outputPath(`unsaved-question-${scheme}.png`),
		});
		if (scheme === 'light') await mainWindow.keyboard.press('Escape');
	}
	await question.getByRole('button', { name: 'Discard' }).click();

	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0);
	expect(await workspace.readText('first.txt')).toBe(ON_DISK);
});

// @covers file-viewer: Unsaved edits are confirmed before close
test('a save that fails keeps the tab and the edits', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-conflict',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await editWithoutSaving(mainWindow, workspace.rootDir);
	await writeFile(workspace.path('first.txt'), 'changed by someone else\n');

	await mainWindow.getByLabel('Close file tab').click();
	const question = mainWindow.getByRole('alertdialog');
	await question.getByRole('button', { name: 'Save', exact: true }).click();

	await expect(question).toHaveCount(0);
	await expect(
		mainWindow.getByRole('button', { name: 'Keep local edits' }),
	).toBeVisible();
	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);
	await expect(mainWindow.locator('.monaco-editor')).toContainText(UNSAVED);
	expect(await workspace.readText('first.txt')).toBe(
		'changed by someone else\n',
	);
});

// @covers workspace-and-project-tabs: Project close protection
test('closing a project with unsaved edits asks first', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-project',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await editWithoutSaving(mainWindow, workspace.rootDir);
	const close = mainWindow.locator('.project-tab--active .project-tab-close');
	const question = mainWindow.getByRole('alertdialog');

	await close.click();
	await expect(question).toContainText('first.txt');
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(mainWindow.locator('.monaco-editor')).toContainText(UNSAVED);

	await close.click();
	await question.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(mainWindow.locator('.project-tab')).toHaveCount(0);
	expect(await workspace.readText('first.txt')).toBe(UNSAVED);
});

// @covers project-folders: Unsaved files are settled before a folder delete
test('deleting a folder with an unsaved file asks before closing it', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const workspace = await createWorkspace({
		name: 'close-unsaved-folder',
		seed: { files: { 'first.txt': ON_DISK } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await createPlainFolder(mainWindow, 'Scratch');
	await selectFolder(mainWindow, 'Scratch');
	await openFileExplorer(mainWindow);
	await fileExplorerItem(
		mainWindow.locator('.project-workspace--active'),
		'first.txt',
	).dblclick();
	await selectFileView(mainWindow, 'Text');
	await setMonacoValue(mainWindow, UNSAVED);
	await expect(mainWindow.locator('.file-tab__dirty--visible')).toHaveCount(1);
	const question = mainWindow.getByRole('alertdialog', {
		name: 'Save changes to first.txt?',
	});

	await openFolderMenu(mainWindow, 'Scratch');
	await contextMenuItem(mainWindow, 'Delete folder…').click();
	await confirmDelete(mainWindow);
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
	expect(await workspace.readText('first.txt')).toBe(ON_DISK);

	await openFolderMenu(mainWindow, 'Scratch');
	await contextMenuItem(mainWindow, 'Delete folder…').click();
	await confirmDelete(mainWindow);
	await question.getByRole('button', { name: 'Discard' }).click();
	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0);
	expect(await workspace.readText('first.txt')).toBe(ON_DISK);
});
