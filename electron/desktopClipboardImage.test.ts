import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeDesktopClipboardImage } from './desktopClipboardImage.ts';

const posix = process.platform !== 'win32';
// A typical desktop umask: what the app inherits when launched from a session.
if (posix) {
	const previous = process.umask(0o022);
	test.after(() => {
		process.umask(previous);
	});
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

async function base(t: test.TestContext): Promise<string> {
	const dir = await mkdtemp(path.join(tmpdir(), 'terminay-desktop-clipboard-'));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

test('a clipboard image is written owner-only into an owner-only directory', { skip: !posix }, async (t) => {
	const imagePath = await writeDesktopClipboardImage(PNG, await base(t));
	assert.equal((await stat(imagePath)).mode & 0o777, 0o600, 'image file mode');
	assert.equal((await stat(path.dirname(imagePath))).mode & 0o777, 0o700, 'image directory mode');
});

test('a clipboard directory another account could reach is never written into', { skip: !posix }, async (t) => {
	const root = await base(t);
	const first = await writeDesktopClipboardImage(PNG, root);
	const directory = path.dirname(first);
	// Another account got there first: the folder exists and anyone can write it.
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true });
	await chmod(directory, 0o777);
	let written: string | undefined;
	try {
		written = await writeDesktopClipboardImage(PNG, root);
	} catch {
		return; // refused: fine
	}
	assert.equal(
		(await stat(path.dirname(written)).then((s) => s.mode & 0o777)),
		0o700,
		`image was written into a shared directory: ${written}`,
	);
});

test('old clipboard images are deleted', async (t) => {
	const root = await base(t);
	const old = await writeDesktopClipboardImage(PNG, root);
	const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
	await utimes(old, twoDaysAgo, twoDaysAgo);
	const recent = await writeDesktopClipboardImage(PNG, root);
	await assert.rejects(stat(old), { code: 'ENOENT' }, 'a two-day-old clipboard image is still on disk');
	await stat(recent);
});
