import assert from 'node:assert/strict';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { saveSparseFile } from '../dist/index.js';

// #1034: the directory flush after the rename is best-effort. The file is
// already replaced by then, so a directory that cannot be opened or flushed
// (Windows, some network and FUSE mounts) must not turn the save into a
// reported failure: the client would keep its draft dirty and the retry would
// fail as "File changed on disk".

const fsp = createRequire(import.meta.url)('node:fs/promises');

/** Run `body` while opening `directory` behaves as `onDirectoryOpen` says. */
async function withDirectoryOpen(directory, onDirectoryOpen, body) {
	const original = fsp.open;
	fsp.open = async function (path, ...rest) {
		if (String(path) === directory)
			return onDirectoryOpen(() => original.call(this, path, ...rest));
		return original.call(this, path, ...rest);
	};
	syncBuiltinESMExports();
	try {
		return await body();
	} finally {
		fsp.open = original;
		syncBuiltinESMExports();
	}
}

function fsError(code) {
	const error = new Error(`${code}: simulated directory flush failure`);
	error.code = code;
	return error;
}

/** A project with one file; returns what a sparse save of it needs. */
async function project(t) {
	const root = await fsp.realpath(
		await fsp.mkdtemp(join(tmpdir(), 'terminay-sparse-dirflush-')),
	);
	t.after(async () => {
		await fsp.chmod(join(root, 'dir'), 0o700).catch(() => undefined);
		await fsp.rm(root, { recursive: true, force: true });
	});
	await fsp.mkdir(join(root, 'dir'));
	const file = join(root, 'dir', 'a.txt');
	await fsp.writeFile(file, 'hello world');
	const before = await fsp.stat(file);
	return {
		file,
		request: {
			edits: [
				{ start: 0, end: 5, dataBase64: Buffer.from('hi!').toString('base64') },
			],
			expectedIno: before.ino,
			expectedMtimeMs: before.mtimeMs,
			expectedSize: before.size,
			path: file,
			projectRoot: root,
		},
	};
}

async function assertSaved(file) {
	assert.equal(await fsp.readFile(file, 'utf8'), 'hi! world');
	assert.deepEqual(
		await fsp.readdir(dirname(file)),
		['a.txt'],
		'no temporary file is left beside the target',
	);
}

// @covers file-viewer: Atomic save on disk
test('sparse save succeeds when the directory cannot be opened for its flush', async (t) => {
	const { file, request } = await project(t);
	let attempted = false;
	const result = await withDirectoryOpen(
		dirname(file),
		() => {
			attempted = true;
			throw fsError('EPERM');
		},
		() => saveSparseFile(request),
	);
	assert.ok(attempted, 'the save tried to flush the directory');
	assert.equal(result.size, 9);
	await assertSaved(file);
});

// @covers file-viewer: Atomic save on disk
test('sparse save succeeds and closes the directory when its flush fails', async (t) => {
	const { file, request } = await project(t);
	let synced = false;
	let closed = false;
	const result = await withDirectoryOpen(
		dirname(file),
		async (openReal) => {
			const handle = await openReal();
			return {
				sync: async () => {
					synced = true;
					throw fsError('EINVAL');
				},
				close: async () => {
					closed = true;
					await handle.close();
				},
			};
		},
		() => saveSparseFile(request),
	);
	assert.ok(synced, 'the save tried to flush the directory');
	assert.ok(closed, 'the directory handle is closed after a failed flush');
	assert.equal(result.size, 9);
	await assertSaved(file);
});

// @covers file-viewer: Atomic save on disk
test('sparse save succeeds in a real directory that refuses to be opened', async (t) => {
	if (process.platform === 'win32' || process.geteuid?.() === 0) {
		t.skip('needs POSIX directory permissions enforced for a non-root user');
		return;
	}
	const { file, request } = await project(t);
	// Write and search but no read: the rename works, opening the directory fails.
	await fsp.chmod(dirname(file), 0o300);
	await assert.rejects(fsp.open(dirname(file), 'r'), { code: 'EACCES' });
	const result = await saveSparseFile(request);
	await fsp.chmod(dirname(file), 0o700);
	assert.equal(result.size, 9);
	await assertSaved(file);
});
