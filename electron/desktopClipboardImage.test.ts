import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
	chmod,
	lstat,
	lutimes,
	mkdir,
	mkdtemp,
	readdir,
	rm,
	stat,
	symlink,
	utimes,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
	desktopClipboardDirectory,
	removeLegacyDesktopClipboardImages,
	sweepDesktopClipboardImages,
	writeDesktopClipboardImage,
} from './desktopClipboardImage.ts';

const DAY = 24 * 60 * 60 * 1000;

const posix = process.platform !== 'win32';
// A typical desktop umask: what the app inherits when launched from a session.
if (posix) {
	const previous = process.umask(0o022);
	test.after(() => {
		process.umask(previous);
	});
}

const PNG = Uint8Array.from([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
]);

async function base(t: test.TestContext): Promise<string> {
	const dir = await mkdtemp(path.join(tmpdir(), 'terminay-desktop-clipboard-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

// @covers terminal-workspace: Desktop clipboard images are private
test('a clipboard image is written owner-only into an owner-only directory', {
	skip: !posix,
}, async (t) => {
	const imagePath = await writeDesktopClipboardImage(PNG, await base(t));
	assert.equal((await stat(imagePath)).mode & 0o777, 0o600, 'image file mode');
	assert.equal(
		(await stat(path.dirname(imagePath))).mode & 0o777,
		0o700,
		'image directory mode',
	);
});

// @covers terminal-workspace: Desktop clipboard images are private
test('a clipboard directory another account could reach is never written into', {
	skip: !posix,
}, async (t) => {
	const root = await base(t);
	const first = await writeDesktopClipboardImage(PNG, root);
	const directory = path.dirname(first);
	// Another account got there first: the folder exists and anyone can write it.
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true });
	await chmod(directory, 0o777);
	await assert.rejects(
		writeDesktopClipboardImage(PNG, root),
		{ name: 'UnsafeScratchDirectoryError' },
		'an image was written into a clipboard directory other accounts can reach',
	);
});

// @covers terminal-workspace: Desktop clipboard images are deleted after a day
test('old clipboard images are deleted', async (t) => {
	const root = await base(t);
	const old = await writeDesktopClipboardImage(PNG, root);
	const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
	await utimes(old, twoDaysAgo, twoDaysAgo);
	const recent = await writeDesktopClipboardImage(PNG, root);
	await assert.rejects(
		stat(old),
		{ code: 'ENOENT' },
		'a two-day-old clipboard image is still on disk',
	);
	await stat(recent);
});

// @covers terminal-workspace: Desktop clipboard images are private
test('a linked clipboard directory is refused', { skip: !posix }, async (t) => {
	const root = await base(t);
	const elsewhere = await base(t);
	await chmod(elsewhere, 0o700);
	await symlink(elsewhere, desktopClipboardDirectory(root));
	await assert.rejects(writeDesktopClipboardImage(PNG, root), {
		name: 'UnsafeScratchDirectoryError',
	});
	assert.deepEqual(await readdir(elsewhere), []);
});

// @covers terminal-workspace: Desktop clipboard images are private
test('a data directory other accounts can write to is refused', {
	skip: !posix,
}, async (t) => {
	const root = await base(t);
	await chmod(root, 0o777);
	await assert.rejects(writeDesktopClipboardImage(PNG, root), {
		name: 'UnsafeScratchDirectoryError',
	});
});

// @covers terminal-workspace: Desktop clipboard images are deleted after a day
test('the sweep keeps recent images, files it did not name, and links', async (t) => {
	const root = await base(t);
	const recent = await writeDesktopClipboardImage(PNG, root);
	const directory = path.dirname(recent);
	const old = new Date(Date.now() - 2 * DAY);
	const notes = path.join(directory, 'notes.txt');
	await writeFile(notes, 'keep');
	await utimes(notes, old, old);
	const outside = path.join(await base(t), 'outside.png');
	await writeFile(outside, 'keep');
	await utimes(outside, old, old);
	const link = path.join(directory, `clipboard-${randomUUID()}.png`);
	let linked = false;
	if (posix) {
		await symlink(outside, link);
		await lutimes(link, old, old);
		linked = true;
	}
	assert.equal(await sweepDesktopClipboardImages(root), 0);
	await stat(recent);
	await stat(notes);
	await stat(outside);
	if (linked) assert.ok((await lstat(link)).isSymbolicLink());
});

// @covers terminal-workspace: Desktop clipboard images are deleted after a day
test('the sweep leaves a missing or unsafe directory alone and never throws', {
	skip: !posix,
}, async (t) => {
	const missing = await base(t);
	assert.equal(await sweepDesktopClipboardImages(missing), 0);
	await assert.rejects(stat(desktopClipboardDirectory(missing)), {
		code: 'ENOENT',
	});

	const root = await base(t);
	const image = await writeDesktopClipboardImage(PNG, root);
	const old = new Date(Date.now() - 2 * DAY);
	await utimes(image, old, old);
	await chmod(path.dirname(image), 0o777);
	assert.equal(await sweepDesktopClipboardImages(root), 0);
	await stat(image);
});

// @covers terminal-workspace: Desktop clipboard images are deleted after a day
test('a write goes ahead when the sweep cannot delete an old image', async (t) => {
	const root = await base(t);
	const image = await writeDesktopClipboardImage(PNG, root);
	const old = new Date(Date.now() - 2 * DAY);
	await utimes(image, old, old);
	const written = await writeDesktopClipboardImage(PNG, root, {
		removeFile: async () => {
			throw Object.assign(new Error('busy'), { code: 'EBUSY' });
		},
	});
	await stat(image);
	await stat(written);
});

test('images an earlier Desktop left in the shared folder are removed', async (t) => {
	const temporary = await base(t);
	const legacy = path.join(temporary, 'terminay-clipboard');
	await mkdir(legacy);
	const image = path.join(legacy, `clipboard-${randomUUID()}.png`);
	await writeFile(image, PNG);
	const other = path.join(legacy, 'notes.txt');
	await writeFile(other, 'keep');
	assert.equal(await removeLegacyDesktopClipboardImages(temporary), 1);
	await assert.rejects(stat(image), { code: 'ENOENT' });
	await stat(other);
});

test('a shared folder another account owns is not entered', {
	skip: !posix,
}, async (t) => {
	const temporary = await base(t);
	const legacy = path.join(temporary, 'terminay-clipboard');
	await mkdir(legacy);
	const image = path.join(legacy, `clipboard-${randomUUID()}.png`);
	await writeFile(image, PNG);
	const someoneElse = (process.getuid?.() ?? 0) + 1;
	assert.equal(
		await removeLegacyDesktopClipboardImages(temporary, { uid: someoneElse }),
		0,
	);
	await stat(image);
});

test('a shared folder that is a link is not followed', {
	skip: !posix,
}, async (t) => {
	const temporary = await base(t);
	const target = await base(t);
	const image = path.join(target, `clipboard-${randomUUID()}.png`);
	await writeFile(image, PNG);
	await symlink(target, path.join(temporary, 'terminay-clipboard'));
	assert.equal(await removeLegacyDesktopClipboardImages(temporary), 0);
	await stat(image);
});
