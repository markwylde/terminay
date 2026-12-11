import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';

// A text save writes back exactly the bytes the file had, apart from the
// characters the user changed (#1033): a UTF-8 BOM survives, and a file that
// is not valid UTF-8 is never rewritten with U+FFFD in place of its bytes.

const require = createRequire(import.meta.url);
const bundleDirectory = await mkdtemp(
	path.join(os.tmpdir(), 'terminay-file-viewer-save-encoding-'),
);

await build({
	bundle: true,
	entryPoints: {
		serverFileGateway: 'src/services/fileViewer/serverFileGateway.ts',
		textEncoding: 'src/services/fileViewer/textEncoding.ts',
	},
	format: 'cjs',
	logLevel: 'silent',
	outdir: bundleDirectory,
	platform: 'node',
});

const { createServerFileGateway } = require(
	path.join(bundleDirectory, 'serverFileGateway.js'),
);
const {
	asUndecodableTextInfo,
	decodeFileText,
	presentFileInfo,
	sameFileTextContent,
	undecodableTextRecord,
	withByteOrderMark,
} = require(path.join(bundleDirectory, 'textEncoding.js'));

test.after(async () => {
	await rm(bundleDirectory, { force: true, recursive: true });
});

const PROJECT_ROOT = '/workspace/project-a';

/** A server whose one file lives in memory: reads come from `disk`, and a
 * saved session writes the UTF-8 encoding of its draft, as the server does. */
function inMemoryServer(initial) {
	const server = { disk: Uint8Array.from(initial) };
	let draft;
	server.client = {
		async getCapabilities(relativePath) {
			return {
				relativePath,
				size: server.disk.byteLength,
				mtimeMs: 1,
				previewKind: 'text',
				preferredMode: 'text',
				// The server sniffs only the first 8 KiB, so a late invalid byte
				// still reports a text file.
				isBinary: false,
				isLargeFile: false,
				safePreview: true,
				canEditText: true,
				canEditHex: true,
				inspectedBytes: Math.min(server.disk.byteLength, 8192),
				inspectionTruncated: server.disk.byteLength > 8192,
			};
		},
		async readContentRange(_path, offset, length) {
			const bytes = server.disk.slice(offset, offset + length);
			return { bytes, truncated: false };
		},
		async openFile(relativePath) {
			return { sessionId: `session:${relativePath}`, metadata: {} };
		},
		async editSession(_sessionId, text) {
			draft = new TextEncoder().encode(text);
			return { ok: true, value: {} };
		},
		async saveSession() {
			server.disk = draft;
			return { ok: true, value: {} };
		},
		async reloadSession() {
			return { ok: true, value: {} };
		},
	};
	server.gateway = createServerFileGateway({
		client: server.client,
		projectId: 'project-a',
		projectRoot: PROJECT_ROOT,
	});
	return server;
}

const ascii = (text) => [...new TextEncoder().encode(text)];
const hex = (bytes) => Buffer.from(bytes).toString('hex');

test('saving a BOM-prefixed file keeps its BOM', async () => {
	const file = `${PROJECT_ROOT}/table.csv`;
	const original = [0xef, 0xbb, 0xbf, ...ascii('name,count\nalpha,1\n')];
	const server = inMemoryServer(original);

	const read = await server.gateway.readFileText(file);
	const edited = read.text.replace('alpha', 'alphb');
	const payload = { kind: 'text', text: edited, byteOrderMark: read.byteOrderMark };
	await server.gateway.saveFile(file, payload);

	const expected = [0xef, 0xbb, 0xbf, ...ascii('name,count\nalphb,1\n')];
	assert.equal(
		hex(server.disk.slice(0, 3)),
		'efbbbf',
		`the saved file lost its BOM: it starts ${hex(server.disk.slice(0, 3))}`,
	);
	assert.equal(hex(server.disk), hex(expected));
	// The editor never shows the BOM as a character, and the post-save check
	// reads back exactly the text that was saved.
	assert.equal(read.text.startsWith('\uFEFF'), false);
	assert.equal(read.byteOrderMark, true);
	assert.equal(
		sameFileTextContent(await server.gateway.readFileText(file), payload),
		true,
	);
});

test('a file with an invalid UTF-8 byte past 8 KiB is never rewritten with U+FFFD', async () => {
	const file = `${PROJECT_ROOT}/latin1.txt`;
	// Mostly ASCII; the first non-ASCII byte is Latin-1 "é" (0xE9) past 8 KiB.
	const original = [...ascii(`${'a'.repeat(9000)}caf`), 0xe9, ...ascii('\nend\n')];
	const server = inMemoryServer(original);

	let read;
	try {
		read = await server.gateway.readFileText(file);
	} catch (error) {
		// Refusing to decode is the safe outcome: the panel falls back to HEX
		// and nothing is written.
		assert.equal(error.name, 'FileTextDecodeError');
		assert.equal(hex(server.disk), hex(original));
		return;
	}
	await server.gateway.saveFile(file, {
		kind: 'text',
		text: read.text.replace('end', 'enD'),
		byteOrderMark: read.byteOrderMark,
	});
	assert.equal(
		hex(server.disk).includes('efbfbd'),
		false,
		'the save replaced the invalid byte 0xE9 with EF BF BD (U+FFFD)',
	);
	assert.fail('an invalid UTF-8 file must not decode as editable text');
});

test('a well-formed UTF-8 file without a BOM saves without one', async () => {
	const file = `${PROJECT_ROOT}/plain.txt`;
	const original = ascii('héllo\n');
	const server = inMemoryServer(original);

	const read = await server.gateway.readFileText(file);
	assert.equal(read.byteOrderMark, false);
	await server.gateway.saveFile(file, {
		kind: 'text',
		text: read.text.replace('llo', 'lp!'),
		byteOrderMark: read.byteOrderMark,
	});

	assert.equal(hex(server.disk), hex(ascii('hélp!\n')));
});

test('a text that itself begins with U+FEFF keeps both marks', async () => {
	const file = `${PROJECT_ROOT}/double.txt`;
	const original = [0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, ...ascii('x')];
	const server = inMemoryServer(original);

	const read = await server.gateway.readFileText(file);
	assert.deepEqual(read, { text: '\uFEFFx', byteOrderMark: true });
	await server.gateway.saveFile(file, { kind: 'text', ...read });

	assert.equal(hex(server.disk), hex(original));
});

test('clearing a BOM-prefixed file leaves only the BOM', async () => {
	const file = `${PROJECT_ROOT}/empty.csv`;
	const server = inMemoryServer([0xef, 0xbb, 0xbf, ...ascii('a,b\n')]);

	const read = await server.gateway.readFileText(file);
	await server.gateway.saveFile(file, { kind: 'text', text: '', byteOrderMark: read.byteOrderMark });

	assert.equal(hex(server.disk), 'efbbbf');
});

test('the post-save comparison catches a dropped or added BOM', () => {
	const saved = { text: 'a', byteOrderMark: true };
	assert.equal(sameFileTextContent({ text: 'a', byteOrderMark: true }, saved), true);
	assert.equal(sameFileTextContent({ text: 'a', byteOrderMark: false }, saved), false);
	assert.equal(sameFileTextContent({ text: 'b', byteOrderMark: true }, saved), false);
	assert.equal(withByteOrderMark('a', true), '\uFEFFa');
	assert.equal(withByteOrderMark('a', false), 'a');
	assert.equal(withByteOrderMark('a', undefined), 'a');
});

test('strict decoding refuses malformed UTF-8 and truncated sequences', () => {
	assert.throws(() => decodeFileText(Uint8Array.of(0x61, 0xe9, 0x62)), { name: 'FileTextDecodeError' });
	assert.throws(() => decodeFileText(Uint8Array.of(0xc3)), { name: 'FileTextDecodeError' });
	assert.deepEqual(decodeFileText(Uint8Array.of(0xc3, 0xa9)), { text: 'é', byteOrderMark: false });
	assert.deepEqual(decodeFileText(new Uint8Array()), { text: '', byteOrderMark: false });
});

function textFileInfo(overrides = {}) {
	return {
		exists: true,
		extension: 'txt',
		ino: null,
		isBinary: false,
		isDirectory: false,
		isFile: true,
		isLargeFile: false,
		isSymbolicLink: false,
		mimeType: 'text/plain',
		mtimeMs: 10,
		name: 'latin1.txt',
		path: `${PROJECT_ROOT}/latin1.txt`,
		size: 9006,
		viewerCapabilities: {
			relativePath: 'latin1.txt',
			size: 9006,
			mtimeMs: 10,
			previewKind: 'text',
			preferredMode: 'text',
			isBinary: false,
			isLargeFile: false,
			safePreview: true,
			canEditText: true,
			canEditHex: true,
			canDiff: true,
			inspectedBytes: 8192,
			inspectionTruncated: true,
		},
		...overrides,
	};
}

test('an undecodable text file is presented as HEX-only binary data', () => {
	const shown = asUndecodableTextInfo(textFileInfo());
	assert.equal(shown.isBinary, true);
	assert.equal(shown.viewerCapabilities.isBinary, true);
	assert.equal(shown.viewerCapabilities.canEditText, false);
	assert.equal(shown.viewerCapabilities.canDiff, false);
	assert.equal(shown.viewerCapabilities.previewKind, 'hex');
	assert.equal(shown.viewerCapabilities.preferredMode, 'hex');
	assert.equal(shown.viewerCapabilities.safePreview, false);
	assert.equal(shown.viewerCapabilities.canEditHex, true);
});

test('the HEX presentation holds while the file is unchanged and drops when it changes', () => {
	const record = undecodableTextRecord(textFileInfo());
	assert.equal(presentFileInfo(textFileInfo(), record).isBinary, true);
	assert.equal(presentFileInfo(textFileInfo({ mtimeMs: 11 }), record).isBinary, false);
	assert.equal(presentFileInfo(textFileInfo({ size: 9007 }), record).isBinary, false);
	assert.equal(presentFileInfo(textFileInfo({ path: `${PROJECT_ROOT}/other.txt` }), record).isBinary, false);
	assert.equal(presentFileInfo(textFileInfo(), null).isBinary, false);
});

test('the panel carries the draft BOM on every text save and falls back to HEX on every whole-file read', async () => {
	const panel = await readFile('src/components/file-viewer/FilePanel.tsx', 'utf8');
	// Text and Documentation saves alike: no draft text reaches a session
	// without the BOM the file was read with.
	const edits = [...panel.matchAll(/fileViewerClient\.editSession\(([\s\S]{0,200})/g)].map((match) => match[1]);
	assert.ok(edits.length >= 2, 'expected the Documentation save and autosave edits');
	for (const args of edits) {
		assert.match(args, /^\s*session\.sessionId,\s*withByteOrderMark\(text,\s*textByteOrderMarkRef\.current\)/);
	}
	assert.match(panel, /byteOrderMark: textByteOrderMarkRef\.current/);
	assert.match(panel, /sameFileTextContent\(await fileGateway\.readFileText\(nextInfo\.path\)/);
	// Every whole-file text read records the BOM or shows the file in HEX.
	const reads = panel.match(/await fileGateway\.readFileText\(/g) ?? [];
	const fallbacks = panel.match(/showUndecodableTextAsHex\(/g) ?? [];
	assert.equal(reads.length, 3, 'load, Reload from disk, and the post-save check');
	assert.equal(fallbacks.length, 2, 'load and Reload from disk fall back to HEX');
	assert.equal((panel.match(/textByteOrderMarkRef\.current = content\.byteOrderMark/g) ?? []).length, 2);
	// Server classifications pass through the HEX record wherever they are applied.
	assert.equal((panel.match(/presentFileInfo\(/g) ?? []).length, 3, 'load, watch refresh, Reload from disk');
});
