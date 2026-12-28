import type { Page } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import {
	advanceRendererClock,
	holdRendererClock,
	installRendererClock,
	releaseRendererClock,
} from './support/renderer-clock';
import {
	fileExplorerItem,
	openDocumentationSidebar,
	openFileExplorer,
	selectFileView,
	setProjectRoot,
} from './support/ui';

/**
 * Opening a Markdown file in the Document view may respell it for display —
 * soft line breaks joined, `*` bullets drawn as `-`, a table re-padded — but it
 * writes nothing. These documents are spelled the way people keep raw
 * Markdown, so the editor's serialised form differs from every one of them.
 */
const documents: Readonly<Record<string, string>> = {
	'wrapped.md': [
		'# Wrapped notes',
		'',
		'This paragraph is hard wrapped',
		'at a narrow column so the raw',
		'Markdown stays readable.',
		'',
		'* A bullet that',
		'  wraps too.',
		'* Another bullet.',
		'',
		'1) Ordered',
		'2) Items',
		'',
		'Some *emphasis* and __strong__ text.',
		'',
	].join('\n'),
	// The editor links a URL it finds in the text a moment after it has
	// parsed the document, inline code included: a respelling it reports as
	// though it were typed.
	'links.md': [
		'# Remotes',
		'',
		'- **`origin`** is canonical.',
		'- **`github` is a mirror.** `https://github.com/example/project.git`',
		'  carries a ruleset.',
		'',
	].join('\n'),
	'table.md': [
		'# Table',
		'',
		'| Name | Value |',
		'|---|---|',
		'| a | 1 |',
		'| longer name | 22 |',
		'',
		'Closing',
		'paragraph.',
		'',
	].join('\n'),
	'code-last.md': [
		'---',
		'title: Code last',
		'---',
		'',
		'Intro text that',
		'wraps.',
		'',
		'```ts',
		'export const answer = 42',
		'```',
		'',
	].join('\n'),
};

async function settleAutosave(page: Page): Promise<void> {
	// Well past the one-second autosave delay: a save it set off would be under
	// way, the panel dirty, or done, the file rewritten.
	await holdRendererClock(page);
	await advanceRendererClock(page, 2_500);
	await releaseRendererClock(page);
}

/** Text each document shows once it has opened, so a test waits for it. */
const shown: Readonly<Record<string, string>> = {
	'wrapped.md': 'Wrapped notes',
	'links.md': 'Remotes',
	'table.md': 'Closing paragraph.',
	'code-last.md': 'Intro text that wraps.',
};

async function expectOpened(page: Page, name: string): Promise<void> {
	const editor = page.locator('.documentation-editor:visible');
	await expect(
		editor
			.locator('.documentation-editor__content')
			.getByText(shown[name] ?? '', { exact: true }),
	).toBeVisible();
	// The code block's editor loads its language after it mounts.
	if (name === 'code-last.md')
		await expect(editor.locator('.cm-editor').first()).toBeVisible();
}

async function expectClean(page: Page): Promise<void> {
	expect(
		await page.locator('.file-panel:visible').getAttribute('data-dirty'),
	).toBe('false');
}

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('opening Markdown from Explorer writes nothing until it is edited', async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-open-does-not-save-explorer',
		seed: { files: documents },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await installRendererClock(mainWindow);
	const editor = mainWindow.locator('.documentation-editor:visible');
	for (const name of Object.keys(documents)) {
		await fileExplorerItem(mainWindow, name).dblclick();
		await expectOpened(mainWindow, name);
		await settleAutosave(mainWindow);
		await expectClean(mainWindow);
		expect(await workspace.readText(name), name).toBe(documents[name]);
	}

	// Leaving Document for Text and coming back, without an edit, saves nothing.
	await selectFileView(mainWindow, 'Text');
	await selectFileView(mainWindow, 'Document');
	await expect(editor.locator('.documentation-editor__content')).toBeVisible();
	await settleAutosave(mainWindow);
	await expectClean(mainWindow);
	for (const name of Object.keys(documents))
		expect(await workspace.readText(name), name).toBe(documents[name]);
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('opening Markdown from Documentation writes nothing until it is edited', async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-open-does-not-save-sidebar',
		seed: { files: documents },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openDocumentationSidebar(mainWindow);
	await installRendererClock(mainWindow);
	const editor = mainWindow.locator('.documentation-editor:visible');
	for (const [title, name] of [
		['Wrapped', 'wrapped.md'],
		['Links', 'links.md'],
		['Table', 'table.md'],
		['Code last', 'code-last.md'],
	]) {
		await mainWindow
			.getByRole('treeitem', { name: new RegExp(`^${title}\\b`, 'i') })
			.click();
		await expectOpened(mainWindow, name);
		await settleAutosave(mainWindow);
		await expectClean(mainWindow);
	}
	for (const name of Object.keys(documents))
		expect(await workspace.readText(name), name).toBe(documents[name]);

	// The first edit saves, and accepts the editor's spelling of the document.
	await editor
		.locator('.documentation-editor__content')
		.getByText('Intro text that wraps.', { exact: true })
		.click();
	await mainWindow.keyboard.press('End');
	await mainWindow.keyboard.type(' Edited');
	await settleAutosave(mainWindow);
	await expect
		.poll(() => workspace.readText('code-last.md'))
		.toContain('Intro text that wraps. Edited');
});

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('placing the caret saves nothing, and a menu option chosen first is saved', async ({
	createWorkspace,
	mainWindow,
}) => {
	const name = 'links.md';
	const workspace = await createWorkspace({
		name: 'documentation-open-does-not-save-first-gesture',
		seed: { files: { [name]: documents[name] } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await installRendererClock(mainWindow);
	await fileExplorerItem(mainWindow, name).dblclick();
	const editor = mainWindow.locator('.documentation-editor:visible');
	const content = editor.locator('.documentation-editor__content');
	await expect(content).toBeVisible();

	// Clicking into the text and moving the caret is reading, not editing.
	await content.getByText('Remotes', { exact: true }).click();
	await mainWindow.keyboard.press('End');
	await mainWindow.keyboard.press('ArrowDown');
	await mainWindow.keyboard.press('ArrowUp');
	await settleAutosave(mainWindow);
	await expectClean(mainWindow);
	expect(await workspace.readText(name)).toBe(documents[name]);

	// The block type menu renders outside the editor; choosing an option there
	// as the first edit is saved, with the editor's respelling.
	// A shard's first tests share the runner with every other worker starting
	// up, so the menu can take longer than one action timeout to answer.
	await editor.getByRole('combobox').first().click({ timeout: 15_000 });
	await mainWindow
		.getByRole('option', { name: 'Heading 2' })
		.click({ timeout: 15_000 });
	await settleAutosave(mainWindow);
	await expect
		.poll(() => workspace.readText(name))
		.toMatch(/^## Remotes\n/u);
	expect(await workspace.readText(name)).toContain(
		'[`https://github.com/example/project.git`]',
	);
});
