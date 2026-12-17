import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

/** Programs that stand in for the desktop's own: a password tool that writes 16
 * bytes, and a display server that creates the sockets the holder waits for,
 * records its process id, and runs until it is told to stop. */
async function standIns(root) {
	const program = async (name, body) => {
		const path = join(root, name);
		await writeFile(path, `#!${process.execPath}\n${body}`);
		await chmod(path, 0o700);
		return path;
	};
	return {
		passwordTool: await program(
			'password-tool',
			"process.stdin.resume().on('end', () => process.stdout.write(Buffer.alloc(16, 1)));",
		),
		// Run as `python -I <launcher> <display server> :<display> ...`.
		python: await program(
			'display-server',
			`const fs = require('node:fs');
const args = process.argv;
const rfb = args[args.indexOf('-rfbunixpath') + 1];
const socket = '/tmp/.X11-unix/X' + args[5].slice(1);
fs.writeFileSync(${JSON.stringify(join(root, 'display.pid'))}, String(process.pid));
fs.mkdirSync('/tmp/.X11-unix', { recursive: true, mode: 0o1777 });
fs.writeFileSync(socket, '');
fs.writeFileSync(rfb, '');
process.on('SIGTERM', () => { fs.rmSync(socket, { force: true }); process.exit(0); });
setInterval(() => {}, 1000);
`,
		),
	};
}

function isRunning(pid) {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

for (const { what, missing, reason } of [
	{ what: 'the home directory is missing', missing: 'home', reason: /home directory .*no-home does not exist/u },
	{ what: 'the shell is missing', missing: 'shell', reason: /no-shell could not be run/u },
])
	test(`a session that cannot be started because ${what} fails the desktop and keeps the holder, which still ends its display server`, {
		skip: process.platform === 'win32' ? 'the desktop runs on Linux' : undefined,
	}, async (t) => {
		const root = await scratch(t);
		const dataRoot = join(root, 'data');
		await mkdir(dataRoot);
		const programs = await standIns(root);
		const holder = await DesktopHolder.start({
			directory: join(dataRoot, 'desktop'),
			dataRoot,
			home: missing === 'home' ? join(root, 'no-home') : root,
			programs: {
				...programs,
				displayServer: '/nonexistent',
				shell: missing === 'shell' ? join(root, 'no-shell') : '/bin/sh',
			},
			launcher: '/nonexistent',
			sessionScript: '/nonexistent',
			env: {},
			// Far from the numbers a real desktop on this host would use.
			preferredDisplay: 40_000 + (process.pid % 10_000),
		});
		t.after(() => holder.close());
		const deadline = Date.now() + 20_000;
		while (holder.current.phase !== 'failed' && Date.now() < deadline)
			await new Promise((resolve) => setTimeout(resolve, 20));
		assert.equal(holder.current.phase, 'failed');
		assert.match(holder.current.reason, reason);

		const display = Number(await readFile(join(root, 'display.pid'), 'utf8'));
		assert.equal(isRunning(display), true);
		await holder.close();
		assert.equal(isRunning(display), false, 'the display server outlived its holder');
	});

test('a cookie is found for its own display, or for any display when none is named', () => {
	const cookie = randomBytes(16);
	const file = xauthorityEntry(765, cookie);
	assert.deepEqual(readXauthorityCookie(file, 765), cookie);
	assert.equal(readXauthorityCookie(file, 786), undefined);
	assert.deepEqual(readXauthorityCookie(file), cookie);
	assert.equal(readXauthorityCookie(Buffer.from([0, 1, 0])), undefined);
});
