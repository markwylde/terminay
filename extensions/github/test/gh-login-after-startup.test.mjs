import assert from 'node:assert/strict';
import { watch } from 'node:fs';
import {
	mkdtemp,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createCliTokenStore } from '../dist/index.js';

// The store runs against the real file system with the same watch the
// extension passes it in src/index.ts, so atomic replaces behave as they do
// when `gh auth login` rewrites hosts.yml.
const hostsYml = (token) =>
	`github.com:\n    oauth_token: ${token}\n    user: octocat\n`;

async function realStore(t) {
	const dir = await mkdtemp(join(tmpdir(), 'terminay-gh-'));
	const path = join(dir, 'hosts.yml');
	const store = createCliTokenStore({
		env: {},
		path,
		readFile: (file) => readFile(file, 'utf8'),
		version: async (file) => {
			const { mtimeMs, size, ino } = await stat(file);
			return `${mtimeMs}:${size}:${ino}`;
		},
		watch: (file, onChange) => {
			const watcher = watch(file, { persistent: false }, onChange);
			watcher.on('error', onChange);
			return watcher;
		},
		ghToken: async () => undefined,
	});
	t.after(async () => {
		store.dispose();
		await rm(dir, { recursive: true, force: true });
	});
	return { store, dir, path };
}

/** Replace hosts.yml the way gh does: write a sibling, then rename over it. */
async function atomicWrite(dir, path, text) {
	const temporary = join(
		dir,
		`hosts.yml.${Math.random().toString(36).slice(2)}`,
	);
	await writeFile(temporary, text);
	await rename(temporary, path);
}

/** Poll until the store answers `expected`, or give up with its last answer. */
async function tokenEventually(store, expected, timeoutMs = 3000) {
	const deadline = Date.now() + timeoutMs;
	let last;
	while (Date.now() < deadline) {
		last = await store.token('https://github.com');
		if (last === expected) return last;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	return last;
}

test('a gh login made after startup is used without a restart', async (t) => {
	const { store, dir, path } = await realStore(t);
	// Terminay starts before `gh auth login`: hosts.yml does not exist yet.
	assert.equal(await store.token('https://github.com'), undefined);
	assert.deepEqual(await store.origins(), []);

	await atomicWrite(dir, path, hostsYml('gho_after_startup'));

	assert.equal(
		await tokenEventually(store, 'gho_after_startup'),
		'gho_after_startup',
	);
	assert.deepEqual(await store.origins(), ['https://github.com']);
});

test('hosts.yml replaced atomically more than once is followed every time', async (t) => {
	const { store, dir, path } = await realStore(t);
	await writeFile(path, hostsYml('gho_first'));
	assert.equal(await store.token('https://github.com'), 'gho_first');

	await atomicWrite(dir, path, hostsYml('gho_second'));
	assert.equal(await tokenEventually(store, 'gho_second'), 'gho_second');

	await atomicWrite(dir, path, hostsYml('gho_third'));
	assert.equal(await tokenEventually(store, 'gho_third'), 'gho_third');
});

test('hosts.yml deleted and written again is followed, and later edits too', async (t) => {
	const { store, dir, path } = await realStore(t);
	await writeFile(path, hostsYml('gho_before_logout'));
	assert.equal(await store.token('https://github.com'), 'gho_before_logout');

	await rm(path);
	assert.equal(await tokenEventually(store, undefined), undefined);

	await atomicWrite(dir, path, hostsYml('gho_relogin'));
	assert.equal(await tokenEventually(store, 'gho_relogin'), 'gho_relogin');

	await atomicWrite(dir, path, hostsYml('gho_edit'));
	assert.equal(await tokenEventually(store, 'gho_edit'), 'gho_edit');
});
