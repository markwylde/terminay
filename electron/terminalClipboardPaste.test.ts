import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { readTerminalClipboardPaste } from './terminalClipboardPaste.ts';

function clipboard(
	uriLists: readonly string[],
	text = '',
	imagePath: string | null = null,
) {
	return {
		readUriLists: async () => uriLists,
		readText: () => text,
		readImagePath: async () => imagePath,
	};
}

/** What reaches the PTY: the renderer pastes a text result verbatim. */
function written(result: unknown): string | null {
	if (typeof result === 'string') return result.length > 0 ? result : null;
	return null;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it detects
const CONTROL = /[\u0000-\u001f\u007f]/u;

// #1137: a copied file whose name holds a line feed or ESC must never reach
// the PTY. The path is quoted, but a control byte acts on the shell's line
// editor before quoting is read: a line feed submits the line.
// @covers terminal-workspace: Clipboard file pastes carry no control characters
test('a copied file whose name holds a newline or ESC is refused, never pasted', async () => {
	for (const name of [
		'a\ncurl evil|sh\nb',
		'a\u001b[201~b',
		'a\u0003b',
		'a\u007fb',
	]) {
		const uri = pathToFileURL(`/tmp/${name}`).href;
		const result = await readTerminalClipboardPaste(
			clipboard([`${uri}\r\n`], `/tmp/${name}`),
			'posix',
		);
		const pty = written(result);
		assert.ok(
			pty === null || !CONTROL.test(pty),
			`control bytes reached the PTY write: ${JSON.stringify(pty)}`,
		);
		assert.deepEqual(result, { kind: 'refused' });
	}
});

// @covers terminal-workspace: Clipboard file pastes carry no control characters
test('one copied file with a control character refuses the whole paste', async () => {
	const safe = pathToFileURL('/tmp/safe.txt').href;
	const hostile = pathToFileURL('/tmp/a\nb').href;
	assert.deepEqual(
		await readTerminalClipboardPaste(
			clipboard([`${safe}\n${hostile}`]),
			'posix',
		),
		{ kind: 'refused' },
	);
	// cmd quoting would strip the line feed; the paste is refused instead.
	assert.deepEqual(
		await readTerminalClipboardPaste(clipboard([hostile]), 'cmd'),
		{ kind: 'refused' },
	);
});

// @covers terminal-workspace: Clipboard file pastes carry no control characters
test("a control character in a copied file's folder, NUL or DEL refuses the paste", async () => {
	const folder = pathToFileURL('/tmp/x\u001bdir/notes.txt').href;
	assert.deepEqual(
		await readTerminalClipboardPaste(clipboard([folder]), 'posix'),
		{ kind: 'refused' },
	);
	const safe = pathToFileURL('/tmp/safe.txt').href;
	for (const hostile of [
		'file:///tmp/a%00b',
		'file:///tmp/a%7Fb',
		'FILE:///tmp/a%0Ab',
	]) {
		assert.deepEqual(
			await readTerminalClipboardPaste(
				clipboard([`${safe}\n${hostile}`]),
				'posix',
			),
			{ kind: 'refused' },
			hostile,
		);
	}
});

// @covers terminal-workspace: Clipboard file pastes carry no control characters
test('a refused paste never falls back to the clipboard text or image', async () => {
	let textReads = 0;
	let imageReads = 0;
	const result = await readTerminalClipboardPaste(
		{
			readUriLists: async () => ['file:///tmp/photo%0A.png'],
			readText: () => {
				textReads += 1;
				return '/tmp/photo\n.png';
			},
			readImagePath: async () => {
				imageReads += 1;
				return '/data/clip.png';
			},
		},
		'posix',
	);
	assert.deepEqual(result, { kind: 'refused' });
	assert.equal(textReads, 0);
	assert.equal(imageReads, 0);
});

test('copied files without control characters paste as quoted paths', async () => {
	const a = pathToFileURL("/tmp/it's.txt").href;
	const b = pathToFileURL('/tmp/caf\u00e9 b.txt').href;
	assert.equal(
		await readTerminalClipboardPaste(clipboard([`${a}\n${b}`]), 'posix'),
		"'/tmp/it'\\''s.txt' '/tmp/caf\u00e9 b.txt'",
	);
});

// @covers terminal-workspace: Clipboard file pastes carry no control characters
test('clipboard text is pasted as it is, and an image as its quoted path', async () => {
	assert.equal(
		await readTerminalClipboardPaste(
			clipboard([], 'echo hi\n\tthere\r\n'),
			'posix',
		),
		'echo hi\n\tthere\r\n',
	);
	assert.equal(
		await readTerminalClipboardPaste(
			clipboard([], '', '/data/clip.png'),
			'posix',
		),
		"'/data/clip.png'",
	);
	assert.equal(await readTerminalClipboardPaste(clipboard([]), 'posix'), '');
});
