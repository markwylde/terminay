import { expect, test } from './fixtures';
import {
	heldServerCommandCount,
	holdNextServerCommand,
	installHeldServerCommands,
	releaseHeldServerCommands,
} from './support/held-server-command';
import {
	activateDockTab,
	fileExplorerItem,
	openDocumentationSidebar,
	openFileExplorer,
	selectFileView,
	setMonacoValue,
	setProjectRoot,
} from './support/ui';

// Issue #1026: a save that resolves after the user has typed more must not
// put the editor back to the saved text, nor mark the newer text clean. The
// save request is held in the renderer, so the typing provably lands while
// the save is in flight.

test('text typed while a Text-view save is in flight is kept and stays unsaved', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'file-viewer-save-typing',
		seed: { files: { 'notes.txt': 'original text\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await fileExplorerItem(mainWindow, 'notes.txt').dblclick();
	await selectFileView(mainWindow, 'Text');
	await expect(mainWindow.locator('.monaco-editor')).toBeVisible();
	await setMonacoValue(mainWindow, 'saved line\n');
	const panel = mainWindow.locator('.file-panel');
	await expect(panel).toHaveAttribute('data-dirty', 'true');

	await installHeldServerCommands(electronApp);
	await holdNextServerCommand(electronApp, 'files.save');
	await activateDockTab(mainWindow, 'notes.txt');
	await appHarness.sendAppCommand('save-active');
	await expect.poll(() => heldServerCommandCount(electronApp)).toBe(1);

	// The save is in flight: type more.
	await mainWindow.locator('.monaco-editor').click();
	await mainWindow.keyboard.press('Control+End');
	await mainWindow.keyboard.type('typed during save');
	await expect.poll(() => activeMonacoText(mainWindow)).toBe(
		'saved line\ntyped during save',
	);

	await releaseHeldServerCommands(electronApp);
	await expect.poll(() => workspace.readText('notes.txt')).toBe('saved line\n');
	// The saved file's new size reaching the status bar means the panel has
	// taken in the save's result; a reload of the content would follow it.
	await expect(
		mainWindow.locator('.workspace-status-bar__file-size'),
	).toHaveText('11 B');
	await mainWindow.waitForTimeout(1_500);

	expect(await activeMonacoText(mainWindow)).toBe(
		'saved line\ntyped during save',
	);
	await expect(panel).toHaveAttribute('data-dirty', 'true');
	// The panel's own write is not an external change, though it is dirty.
	await expect(conflictNotice(mainWindow)).toHaveCount(0);

	// The newer text then saves normally.
	await activateDockTab(mainWindow, 'notes.txt');
	await appHarness.sendAppCommand('save-active');
	await expect
		.poll(() => workspace.readText('notes.txt'))
		.toBe('saved line\ntyped during save');
	await expect(panel).toHaveAttribute('data-dirty', 'false');
	expect(await activeMonacoText(mainWindow)).toBe(
		'saved line\ntyped during save',
	);
});

test('text typed while a Document autosave is in flight is kept', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-autosave-typing',
		seed: { files: { 'AGENTS.md': '# AGENTS\n\n## Heading\n\nBody.\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openDocumentationSidebar(mainWindow);
	await mainWindow.getByRole('treeitem', { name: /^Agents$/i }).click();
	const editor = mainWindow.locator('.documentation-editor');
	const panel = mainWindow.locator('.file-panel');
	await editor.getByText('Heading', { exact: true }).click();
	await mainWindow.keyboard.press('End');

	await installHeldServerCommands(electronApp);
	await holdNextServerCommand(electronApp, 'files.save');
	await mainWindow.keyboard.type(' first');
	// The one-second autosave writes " first" and is held at its save.
	await expect
		.poll(() => heldServerCommandCount(electronApp), { timeout: 10_000 })
		.toBe(1);

	await mainWindow.keyboard.type(' second');
	await expect(editor).toContainText('Heading first second');
	// Hold the next autosave too, so the only write to land is the first.
	await holdNextServerCommand(electronApp, 'files.save');
	await releaseHeldServerCommands(electronApp);
	await expect
		.poll(() => workspace.readText('AGENTS.md'))
		.toContain('## Heading first\n');
	await mainWindow.waitForTimeout(1_500);

	await expect(editor).toContainText('Heading first second');
	await expect(panel).toHaveAttribute('data-dirty', 'true');
	await expect(conflictNotice(mainWindow)).toHaveCount(0);

	await releaseHeldServerCommands(electronApp);
	await expect
		.poll(() => workspace.readText('AGENTS.md'), { timeout: 10_000 })
		.toContain('## Heading first second\n');
	await expect(panel).toHaveAttribute('data-dirty', 'false');
	await expect(editor).toContainText('Heading first second');
	await expect(conflictNotice(mainWindow)).toHaveCount(0);
});

function conflictNotice(page: Parameters<typeof setProjectRoot>[0]) {
	return page.getByText('This file changed on disk while you had unsaved edits.', {
		exact: true,
	});
}

async function activeMonacoText(
	page: Parameters<typeof setProjectRoot>[0],
): Promise<string> {
	return page.evaluate(() => {
		const monacoApi = (
			window as Window & {
				monaco?: {
					editor?: { getModels: () => Array<{ getValue: () => string }> };
				};
			}
		).monaco;
		return monacoApi?.editor?.getModels()?.at(-1)?.getValue() ?? '';
	});
}
