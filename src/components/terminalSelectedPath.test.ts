import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectedPathCandidate } from './terminalSelectedPath.ts';

// @covers terminal-workspace: Offering Open in tab for a selected path
test('offers absolute, relative, home and quoted paths', () => {
	for (const text of [
		'/tmp/terminay-drops/abc/shot.png',
		"'/tmp/terminay-drops/abc/Bob'\\''s shot.png'",
		'"./src/App.tsx"',
		'src/App.tsx:120:5:',
		'~/Downloads/report.pdf',
		'~',
		'App.tsx',
		'/tmp/a\\ b/shot.png',
		'  ../notes.md  ',
		'C:\\Users\\me\\notes.txt',
	]) {
		assert.notEqual(selectedPathCandidate(text), null, text);
	}
});

// @covers terminal-workspace: Offering Open in tab for a selected path
test('keeps the selection as the server will read it, trimmed', () => {
	assert.equal(selectedPathCandidate('  /tmp/a.png\t'), '/tmp/a.png');
});

// @covers terminal-workspace: Offering Open in tab for a selected path
test('does not offer URLs, prose, several lines or empty text', () => {
	for (const text of [
		'https://example.com/a/b.png',
		"'https://example.com/a.png'",
		'file:///tmp/a.png',
		'hello',
		'Dockerfile',
		'/tmp/a.png\n/tmp/b.png',
		'',
		'   ',
		'x'.repeat(4097),
		'`hello`',
	]) {
		assert.equal(selectedPathCandidate(text), null, text);
	}
});
