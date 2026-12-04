import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DesktopHolder, pathAppears } from '../dist/serverDesktop/holder.js';
import { readXauthorityCookie, xauthorityEntry } from '../dist/serverDesktop/x11.js';

async function scratch(t) {
	const root = await mkdtemp(join(tmpdir(), 'tdh-unit-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

test('a path is still seen to appear when the host has no directory watch left', async (t) => {
	const root = await scratch(t);
	const target = join(root, 'rfb.sock');
	let watches = 0;
	const noWatchLeft = () => {
		watches += 1;
		throw Object.assign(new Error('EMFILE: too many open files, watch'), { code: 'EMFILE' });
	};
	const appeared = pathAppears(target, new AbortController().signal, noWatchLeft);
	setTimeout(() => void writeFile(target, ''), 150);
	await appeared;
	assert.equal(watches, 1);
});

test('waiting for a path ends when it is given up', async (t) => {
	const root = await scratch(t);
	const abort = new AbortController();
	const waiting = pathAppears(join(root, 'never'), abort.signal, () => {
		throw new Error('no watch');
	});
	abort.abort();
	await assert.rejects(waiting, /gave up waiting/);
});

test('a holder whose data directory is gone fails to start and recreates nothing', async (t) => {
	const root = await scratch(t);
	const dataRoot = join(root, 'data');
	const directory = join(dataRoot, 'desktop');
	await assert.rejects(
		DesktopHolder.start({
			directory,
			dataRoot,
			home: root,
			programs: {
				displayServer: '/nonexistent',
				passwordTool: '/nonexistent',
				python: '/nonexistent',
				shell: '/nonexistent',
			},
			launcher: '/nonexistent',
			sessionScript: '/nonexistent',
			env: {},
		}),
		{ code: 'ENOENT' },
	);
	assert.equal(existsSync(dataRoot), false);
});

test('a cookie is found for its own display, or for any display when none is named', () => {
	const cookie = randomBytes(16);
	const file = xauthorityEntry(765, cookie);
	assert.deepEqual(readXauthorityCookie(file, 765), cookie);
	assert.equal(readXauthorityCookie(file, 786), undefined);
	assert.deepEqual(readXauthorityCookie(file), cookie);
	assert.equal(readXauthorityCookie(Buffer.from([0, 1, 0])), undefined);
});
