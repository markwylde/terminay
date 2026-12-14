import assert from 'node:assert/strict';
import {
	chmod,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { saveSparseFile } from '../dist/index.js';

// #1034: flushing the directory after the rename is best-effort. A directory
// that refuses to be opened for its flush (here: no read bit) must not turn a
// sparse save that already replaced the file into a reported failure.
// @covers file-viewer: Atomic save on disk
test('sparse save succeeds when the directory refuses its flush after the rename', async (t) => {
	if (process.platform === 'win32' || process.getuid?.() === 0) {
		t.skip('needs POSIX permission checks as a non-root user');
		return;
	}
	const root = await mkdtemp(join(tmpdir(), 'terminay-sparse-dirflush-'));
	const dir = join(root, 'locked');
	await mkdir(dir);
	const file = join(dir, 'a.txt');
	await writeFile(file, 'hello world');
	const before = await stat(file);
	// Write and search but no read: the rename works, opening the directory fails.
	await chmod(dir, 0o300);
	try {
		const result = await saveSparseFile({
			edits: [
				{
					start: 0,
					end: 5,
					dataBase64: Buffer.from('HOWDY').toString('base64'),
				},
			],
			expectedIno: before.ino,
			expectedMtimeMs: before.mtimeMs,
			expectedSize: before.size,
			path: file,
			projectRoot: root,
		});
		assert.equal(result.size, 11);
		assert.equal(await readFile(file, 'utf8'), 'HOWDY world');
	} finally {
		await chmod(dir, 0o700);
		await rm(root, { recursive: true, force: true });
	}
});
