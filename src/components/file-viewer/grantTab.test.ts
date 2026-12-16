import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path: string) => readFile(new URL(path, import.meta.url), 'utf8');

// @covers file-viewer: Operations that refuse a grant
test('a grant gateway reads through the grant and refuses writes, diffs, tasks and watches', async () => {
	const gateway = await read('../../services/fileViewer/serverFileGateway.ts');
	assert.match(gateway, /if \(options\.grantId !== undefined\) return createGrantFileGateway/);
	assert.match(gateway, /client: options\.client\.forGrant\(options\.grantId\)/);
	for (const refused of ['aggregateFolderMarkdownTasks', 'getFileDiff', 'getMutationRevision', 'saveFile', 'watchFile']) {
		assert.match(gateway, new RegExp(`${refused}: refuse,`), refused);
	}
	assert.match(gateway, /canDiff: false, gitAvailable: false/);
});

// @covers file-viewer: Read-only file tabs
// @covers file-viewer: Grant tab presentation
test('a grant tab is read-only in every view and offers no save, diff, watch or language', async () => {
	const panel = await read('./FilePanel.tsx');
	assert.match(panel, /const readOnly = grantId !== undefined;/);
	assert.match(panel, /rootServices = readOnly\s*\? \{ mdxPreview: false, languageIntelligence: false \}/);
	assert.match(panel, /if \(!isMountedRef\.current \|\| readOnly\) \{/);
	assert.match(panel, /if \(!watchedFilePath \|\| readOnly\) \{/);
	assert.match(panel, /readOnly\s*\? saveNothing/);
	assert.match(panel, /onSave: readOnly \? undefined : saveCurrentFile/);
	assert.match(panel, /READ_ONLY_MODES: readonly FileViewerMode\[\] = \['preview', 'text', 'hex'\]/);
	assert.equal(panel.match(/readOnly=\{readOnly\}/g)?.length, 4);
	assert.match(panel, /title="Read-only"/);
	assert.match(panel, /setLoadError\(error instanceof Error \? error\.message : String\(error\)\)/);
	for (const viewer of ['./modes/TextViewer.tsx', './modes/HexViewer.tsx', './modes/PerformantTextViewer.tsx']) {
		assert.match(await read(viewer), /readOnly=\{readOnly\}/, viewer);
	}
	assert.match(await read('./modes/TextViewer.tsx'), /readOnly: readOnly === true/);
});

// @covers file-viewer: Grant tab presentation
test('a grant preview never falls back to a client file URL or opens neighbouring files', async () => {
	const preview = await read('./modes/PreviewViewer.tsx');
	assert.match(preview, /previewSourceUrl \?\? \(readOnly \? null : `file:\/\/\$\{file\.path\}`\)/);
	assert.match(preview, /localLinks=\{!readOnly\}/);
	assert.match(preview, /resources=\{readOnly \? undefined : htmlResources\}/);
	const markdown = await read('./preview/MarkdownPreview.tsx');
	assert.match(markdown, /return normalizePreviewUrls\(rendered, basePath, projectRoot, localLinks\)/);
	assert.match(markdown, /handleContentLinkClick\(event, \{ localLinks \}\)/);
	// The click handling the preview shares with a task label lives in this
	// module, so a grant tab still opens no neighbouring file.
	const links = await read('./linkNavigation.ts');
	assert.match(links, /event\.preventDefault\(\)/);
	assert.match(links, /if \(!localLinks \|\| !href\.startsWith\('file:\/\/'\)\) \{\s*return\s*\}/);
});

// @covers file-viewer: Read-only file tabs
test('a grant tab path loses its start so the file name stays', async () => {
	const css = await read('./fileViewer.css');
	assert.match(css, /\.file-panel__grant-path \{[^}]*direction: rtl;[^}]*text-overflow: ellipsis;/);
});

// @covers terminal-workspace: Offering Open in tab for a selected path
test('the terminal offers Open in tab only for a path, on a server that resolves one', async () => {
	const terminal = await read('../TerminalPanel.tsx');
	assert.match(terminal, /selectedPathCandidate\(terminal\.getSelection\(\)\)/);
	assert.match(terminal, /serverCapabilities\?\.includes\(\s*TERMINAL_OPEN_PATH_CAPABILITY,?\s*\) === true/);
	assert.match(terminal, /canOpenSelectedPath && terminalContextMenu\.selectedPath !== null/);
	assert.match(terminal, /label: 'Open in tab'/);
	assert.match(terminal, /data-terminal-open-path-notice/);
	assert.match(terminal, /folderId: context\.linkedFolderId/);
});

// @covers terminal-workspace: Opening the resolved file
test('a grant tab is opened once per path and gives its grant back when it closes', async () => {
	const app = await read('../../App.tsx');
	assert.match(app, /return `grant:\$\{filePath\}`;/);
	assert.match(app, /grantId === undefined \? folderRootPath : parentDirectory\(filePath\)/);
	assert.match(app, /\.releasePath\(\{ projectId: project\.id, grantId \}\)/);
});
