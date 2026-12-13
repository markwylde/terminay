import assert from 'node:assert/strict';
import test from 'node:test';
import {
	canLoadWholeFileContent,
	detectFileCapabilities,
	LARGE_FILE_THRESHOLD_BYTES,
	resolveFileViewerEngine,
	resolveFileViewerMode,
} from '../src/services/fileViewer/capabilities.ts';
import { formatSize } from '@terminay/design-system';

/**
 * A file as the server describes it. The capability snapshot is what decides
 * the views; the extension only names the fixture.
 */
function file(name, capabilities = {}) {
	const extension = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
	const viewerCapabilities = {
		relativePath: name,
		size: 1024,
		previewKind: 'text',
		preferredMode: 'text',
		isBinary: false,
		isLargeFile: false,
		safePreview: true,
		canEditText: true,
		canEditHex: true,
		inspectedBytes: 1024,
		inspectionTruncated: false,
		...capabilities,
	};
	return {
		exists: true,
		extension,
		ino: null,
		isBinary: viewerCapabilities.isBinary,
		isDirectory: false,
		isFile: true,
		isLargeFile: false,
		isSymbolicLink: false,
		mimeType: null,
		mtimeMs: null,
		name,
		path: `/project/${name}`,
		size: viewerCapabilities.size,
		viewerCapabilities,
	};
}

// @covers file-viewer: View modes
test('a source file opens in Text and keeps HEX behind the overflow', () => {
	const capabilities = detectFileCapabilities(file('prompt.ts'));
	assert.equal(capabilities.defaultMode, 'text');
	assert.deepEqual(capabilities.primaryModes, ['text', 'preview', 'diff']);
	assert.deepEqual(capabilities.secondaryModes, ['hex']);
});

// @covers file-viewer: Default view by file type
test('text recognised only by its content opens in Text, without a Preview tab', () => {
	const capabilities = detectFileCapabilities(
		file('Dockerfile', { previewKind: 'unsupported', safePreview: false }),
	);
	assert.equal(capabilities.defaultMode, 'text');
	assert.deepEqual(capabilities.primaryModes, ['text', 'diff']);
	assert.deepEqual(capabilities.secondaryModes, ['hex']);
});

// @covers file-viewer: Presentation selection for Markdown and MDX
test('Markdown opens in Document, then offers Preview and Tasks', () => {
	const capabilities = detectFileCapabilities(
		file('README.md', { previewKind: 'markdown', preferredMode: 'preview' }),
	);
	assert.equal(capabilities.defaultMode, 'document');
	assert.deepEqual(capabilities.primaryModes, ['document', 'preview', 'tasks', 'text', 'diff']);
	assert.deepEqual(capabilities.secondaryModes, ['hex']);
});

// @covers file-viewer: Default view by file type
test('MDX opens in Document too', () => {
	const capabilities = detectFileCapabilities(
		file('guide.MDX', { previewKind: 'markdown', preferredMode: 'preview' }),
	);
	assert.equal(capabilities.defaultMode, 'document');
	assert.equal(capabilities.primaryModes[0], 'document');
});

test('other Markdown spellings lead with Preview and have no Document view', () => {
	const capabilities = detectFileCapabilities(
		file('notes.markdown', { previewKind: 'markdown', preferredMode: 'preview' }),
	);
	assert.equal(capabilities.defaultMode, 'preview');
	assert.deepEqual(capabilities.primaryModes, ['preview', 'tasks', 'text', 'diff']);
	assert.equal(resolveFileViewerMode(capabilities, 'document'), 'preview');
});

test('a Markdown file too large to edit richly has no Document view', () => {
	const capabilities = detectFileCapabilities(
		file('huge.md', {
			previewKind: 'markdown',
			preferredMode: 'preview',
			size: LARGE_FILE_THRESHOLD_BYTES + 1,
		}),
	);
	assert.equal(capabilities.canDocument, false);
	assert.notEqual(capabilities.defaultMode, 'document');
});

// @covers file-viewer: View switcher follows file type
test('Document is not offered for a source file', () => {
	const source = detectFileCapabilities(file('prompt.ts'));
	assert.equal(source.canDocument, false);
	assert.equal(resolveFileViewerMode(source, 'document'), 'text');
});

// @covers file-viewer: View switcher follows file type
test('an image offers Preview and HEX only', () => {
	const capabilities = detectFileCapabilities(
		file('logo.png', {
			previewKind: 'image',
			preferredMode: 'preview',
			isBinary: true,
			canEditText: false,
		}),
	);
	assert.equal(capabilities.defaultMode, 'preview');
	assert.deepEqual(capabilities.primaryModes, ['preview', 'hex']);
	assert.deepEqual(capabilities.secondaryModes, []);
});

// @covers file-viewer: View switcher follows file type
test('unrecognised binary data offers HEX alone', () => {
	const capabilities = detectFileCapabilities(
		file('blob.bin', {
			previewKind: 'hex',
			preferredMode: 'hex',
			isBinary: true,
			safePreview: false,
			canEditText: false,
		}),
	);
	assert.equal(capabilities.defaultMode, 'hex');
	assert.deepEqual(capabilities.primaryModes, ['hex']);
	assert.deepEqual(capabilities.secondaryModes, []);
});

test('an unavailable view gives way to the default view, not to HEX', () => {
	const source = detectFileCapabilities(file('prompt.ts'));
	assert.equal(source.fallbackMode, 'text');
	assert.equal(resolveFileViewerMode(source, 'tasks'), 'text');

	const image = detectFileCapabilities(
		file('logo.png', {
			previewKind: 'image',
			preferredMode: 'preview',
			isBinary: true,
			canEditText: false,
		}),
	);
	assert.equal(resolveFileViewerMode(image, 'diff'), 'preview');
	assert.equal(resolveFileViewerMode(image, 'text'), 'preview');
});

test('a text file too large to preview still opens in Text', () => {
	const capabilities = detectFileCapabilities(
		file('huge.log', { safePreview: false, size: 200 * 1024 * 1024 }),
	);
	assert.equal(capabilities.defaultMode, 'text');
	assert.deepEqual(capabilities.primaryModes, ['text', 'diff']);
});

// @covers file-viewer: Large-file engine choice
test('a large file is not read whole until Monaco is chosen for it', () => {
	const large = file('large.txt', { size: LARGE_FILE_THRESHOLD_BYTES + 1 });
	const capabilities = detectFileCapabilities(large);
	assert.equal(capabilities.shouldPromptForEngineChoice, true);
	// Opening it leaves the engine undecided while the chooser is shown.
	const pending = resolveFileViewerEngine(large, capabilities, 'auto');
	assert.equal(pending, 'auto');
	assert.equal(canLoadWholeFileContent(large, pending), false);
	assert.equal(canLoadWholeFileContent(large, 'performant'), false);
	assert.equal(canLoadWholeFileContent(large, 'monaco'), true);

	const boundary = file('boundary.txt', { size: LARGE_FILE_THRESHOLD_BYTES });
	assert.equal(canLoadWholeFileContent(boundary, 'auto'), true);
	assert.equal(canLoadWholeFileContent(boundary, 'performant'), true);
});

test('status bar file sizes stay short', () => {
	assert.equal(formatSize(0), '0 B');
	assert.equal(formatSize(1023), '1023 B');
	assert.equal(formatSize(7844), '7.7 KB');
	assert.equal(formatSize(1024 * 1024), '1 MB');
	assert.equal(formatSize(150 * 1024 * 1024), '150 MB');
	assert.equal(formatSize(Number.NaN), '');
});

// @covers file-viewer: HTML files open in Preview
test('an HTML file opens in Preview with Text beside it', () => {
	for (const name of ['index.html', 'page.htm', 'doc.xhtml']) {
		const capabilities = detectFileCapabilities(
			file(name, { previewKind: 'html', preferredMode: 'preview' }),
		);
		assert.equal(capabilities.previewKind, 'html', name);
		assert.deepEqual(capabilities.primaryModes.slice(0, 2), ['preview', 'text'], name);
		assert.equal(capabilities.defaultMode, 'preview', name);
		assert.deepEqual(capabilities.secondaryModes, ['hex'], name);
	}
});

// @covers file-viewer: HTML preview kind
test('an HTML extension does not make a page preview the server did not publish', () => {
	const capabilities = detectFileCapabilities(file('index.html'));
	assert.equal(capabilities.previewKind, 'text');
	assert.equal(capabilities.defaultMode, 'text');
	assert.deepEqual(capabilities.primaryModes.slice(0, 2), ['text', 'preview']);
});

test('an HTML file with no server snapshot is recognised by its extension', () => {
	for (const name of ['index.html', 'page.htm', 'doc.xhtml']) {
		const { viewerCapabilities: _dropped, ...local } = file(name);
		const capabilities = detectFileCapabilities(local);
		assert.equal(capabilities.previewKind, 'html', name);
		assert.equal(capabilities.defaultMode, 'preview', name);
	}
});

test('a host without the sandbox has no page preview and opens the file in Text', () => {
	const page = file('index.html', { previewKind: 'html', preferredMode: 'preview' });
	const capabilities = detectFileCapabilities(page, { pagePreview: false });
	assert.equal(capabilities.canPreview, false);
	assert.equal(capabilities.defaultMode, 'text');
	assert.equal(resolveFileViewerMode(capabilities, 'preview'), 'text');
	assert.equal(capabilities.primaryModes.includes('preview'), false);
	// Only a page needs the sandbox: Markdown is unaffected.
	const markdown = detectFileCapabilities(
		file('README.md', { previewKind: 'markdown', preferredMode: 'preview' }),
		{ pagePreview: false },
	);
	assert.equal(markdown.canPreview, true);
});

test('a custom extension default still overrides Document for Markdown', () => {
	const markdown = detectFileCapabilities(
		file('README.md', { previewKind: 'markdown', preferredMode: 'preview' }),
	);
	assert.equal(resolveFileViewerMode(markdown, 'text'), 'text');
	assert.equal(resolveFileViewerMode(markdown, 'hex'), 'hex');
});
