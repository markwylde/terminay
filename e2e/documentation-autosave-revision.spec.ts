import { expect, test } from './fixtures';
import {
	holdNextServerCommand,
	installHeldServerCommands,
	stopHoldingServerCommands,
} from './support/held-server-command';
import {
	activateDockTab,
	openDocumentationSidebar,
	selectFileView,
	setMonacoValue,
	setProjectRoot,
} from './support/ui';

// Issue #1032: the server keeps a document's file session, and its draft
// revision, for as long as the project is open. A Document editor that opens
// on that session again, or one whose session another save moved on, must
// autosave at the session's current revision rather than at the revision it
// started with.

type Page = Parameters<typeof setProjectRoot>[0];

async function openAgents(page: Page) {
	await openDocumentationSidebar(page);
	await page.getByRole('treeitem', { name: /^Agents$/i }).click();
	const editor = page.locator('.documentation-editor');
	await expect(
		editor.locator('[data-lexical-text="true"]').filter({ hasText: /^Heading/ }),
	).toBeVisible();
	return editor;
}

async function typeAtHeading(page: Page, editor: ReturnType<Page['locator']>, text: string) {
	await editor
		.locator('[data-lexical-text="true"]')
		.filter({ hasText: /^Heading/ })
		.click();
	await page.keyboard.press('End');
	await page.keyboard.type(text);
}

function saveStatus(page: Page) {
	return page.locator('.documentation-editor__status');
}

/** Waits for `expected` to reach disk, reporting the editor's save status
 * (a conflict, say) instead if it never does. */
async function expectSaved(
	page: Page,
	readText: () => Promise<string>,
	expected: string,
) {
	await expect
		.poll(
			async () =>
				(await readText()).includes(expected)
					? 'saved'
					: `not saved; status=${(await saveStatus(page).allTextContents()).join(' ')}; dirty=${await page.locator('.file-panel').getAttribute('data-dirty').catch(() => null)}`,
			{ timeout: 10_000 },
		)
		.toBe('saved');
}

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('a document closed after an autosave and opened again autosaves the next edit', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-autosave-reopen',
		seed: { files: { 'AGENTS.md': '# AGENTS\n\n## Heading\n\nBody.\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	let editor = await openAgents(mainWindow);
	await typeAtHeading(mainWindow, editor, ' first');
	await expect
		.poll(() => workspace.readText('AGENTS.md'), { timeout: 10_000 })
		.toContain('## Heading first\n');
	await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false');

	await activateDockTab(mainWindow, 'Agents');
	await appHarness.sendAppCommand('close-active');
	await expect(mainWindow.locator('.documentation-editor')).toHaveCount(0);

	// The reopened panel's file session is the one the server kept, at the
	// revision the first autosave left it. Any open of that session made while
	// the editor mounts is held until the editor is up, so the editor starts
	// before the panel could know that revision.
	await installHeldServerCommands(electronApp);
	await holdNextServerCommand(electronApp, 'files.open');
	editor = await openAgents(mainWindow);
	await stopHoldingServerCommands(electronApp);
	await typeAtHeading(mainWindow, editor, ' second');
	await expectSaved(
		mainWindow,
		() => workspace.readText('AGENTS.md'),
		'## Heading first second\n',
	);
	await expect(saveStatus(mainWindow)).toHaveCount(0);
	await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false');
});

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('a document saved with the save shortcut autosaves the next edit', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-autosave-shortcut',
		seed: { files: { 'AGENTS.md': '# AGENTS\n\n## Heading\n\nBody.\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	const editor = await openAgents(mainWindow);
	await typeAtHeading(mainWindow, editor, ' first');
	await activateDockTab(mainWindow, 'Agents');
	await appHarness.sendAppCommand('save-active');
	await expect
		.poll(() => workspace.readText('AGENTS.md'), { timeout: 10_000 })
		.toContain('## Heading first\n');

	await typeAtHeading(mainWindow, editor, ' second');
	await expectSaved(
		mainWindow,
		() => workspace.readText('AGENTS.md'),
		'## Heading first second\n',
	);
	await expect(saveStatus(mainWindow)).toHaveCount(0);
	await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false');
});

// @covers documentation-sidebar-and-editor: Autosave follows the file session's revision
test('a document saved from Text view autosaves the next Document edit', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-autosave-text-save',
		seed: { files: { 'AGENTS.md': '# AGENTS\n\n## Heading\n\nBody.\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	let editor = await openAgents(mainWindow);
	await typeAtHeading(mainWindow, editor, ' first');
	await expect
		.poll(() => workspace.readText('AGENTS.md'), { timeout: 10_000 })
		.toContain('## Heading first\n');

	await selectFileView(mainWindow, 'Text');
	await expect(mainWindow.locator('.monaco-editor')).toBeVisible();
	await setMonacoValue(mainWindow, '# AGENTS\n\n## Heading first text\n\nBody.\n');
	await activateDockTab(mainWindow, 'Agents');
	await appHarness.sendAppCommand('save-active');
	await expect
		.poll(() => workspace.readText('AGENTS.md'), { timeout: 10_000 })
		.toContain('## Heading first text\n');

	await selectFileView(mainWindow, 'Document');
	editor = mainWindow.locator('.documentation-editor');
	await expect(editor.getByText('Heading first text', { exact: true })).toBeVisible();
	await typeAtHeading(mainWindow, editor, ' second');
	await expectSaved(
		mainWindow,
		() => workspace.readText('AGENTS.md'),
		'## Heading first text second\n',
	);
	await expect(saveStatus(mainWindow)).toHaveCount(0);
	await expect(mainWindow.locator('.file-panel')).toHaveAttribute('data-dirty', 'false');
});
