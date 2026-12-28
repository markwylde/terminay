import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
	chmodSync,
	closeSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	unlinkSync,
	writeFileSync,
	writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The file source runs inside the Linux bot image and watches with inotify.
const linuxOnly =
	process.platform === 'linux'
		? {}
		: { skip: 'the file source watches with Linux inotify' };
const worker = fileURLToPath(
	new URL('../../../docker/terminay-bot/bin/terminay-source', import.meta.url),
);

async function watchFiles(t, path, options = {}) {
	const child = spawn('python3', [worker], {
		stdio: ['pipe', 'pipe', 'inherit'],
	});
	t.after(() => child.kill('SIGKILL'));
	const lines = createInterface({ input: child.stdout })[
		Symbol.asyncIterator
	]();
	child.stdin.write(
		`${JSON.stringify({ source: { kind: 'files', path, debounceMs: 100, ...options } })}\n`,
	);
	let pending;
	/** The next frame, or undefined when none arrives in time. */
	const next = async (ms = 5000) => {
		pending ??= lines.next();
		let timer;
		const result = await Promise.race([
			pending,
			new Promise((resolve) => {
				timer = setTimeout(resolve, ms);
			}),
		]);
		clearTimeout(timer);
		if (!result) return undefined;
		pending = undefined;
		const frame = JSON.parse(result.value);
		child.stdin.write('ack\n');
		return frame;
	};
	/** Reads frames until one reports the change. */
	const changed = async (name, what) => {
		for (;;) {
			const frame = await next();
			assert.ok(frame, `${what}: no change reported for ${name}`);
			assert.equal(frame.error, undefined);
			if (frame.changes?.includes(name)) return frame;
		}
	};
	const first = await next();
	assert.ok(first?.snapshot, 'the watch starts with a snapshot');
	return { next, changed };
}

function workspace(t) {
	const base = realpathSync(mkdtempSync(join(tmpdir(), 'terminay-swap-')));
	t.after(() => rmSync(base, { recursive: true, force: true }));
	return base;
}

function write(path, content = 'x') {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

// @covers bot-triggers: A file watch follows its path
test(
	'a folder swapped into the watched path is watched',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'site');
		write(join(site, 'nested', 'a.txt'));
		write(join(base, 'site.new', 'nested', 'a.txt'));
		const watch = await watchFiles(t, site);

		renameSync(site, join(base, 'site.old'));
		renameSync(join(base, 'site.new'), site);
		await watch.changed('nested/a.txt', 'the swap');

		for (const round of [1, 2, 3]) {
			write(join(site, `added-${round}.txt`));
			await watch.changed(`added-${round}.txt`, 'a file added after the swap');
			write(join(site, 'nested', 'a.txt'), 'y'.repeat(round + 1));
			await watch.changed('nested/a.txt', 'a nested edit after the swap');
		}
		write(join(base, 'site.old', 'stale.txt'));
		assert.equal(await watch.next(1000), undefined, 'the old folder is let go');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a folder swapped into a path below the watched folder is watched',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'site');
		write(join(site, 'assets', 'img', 'a.txt'));
		write(join(base, 'next', 'img', 'a.txt'));
		const watch = await watchFiles(t, site);

		renameSync(join(site, 'assets'), join(base, 'old'));
		renameSync(join(base, 'next'), join(site, 'assets'));
		await watch.changed('assets/img/a.txt', 'the swap');

		write(join(site, 'assets', 'img', 'b.txt'));
		await watch.changed('assets/img/b.txt', 'a file added after the swap');
		write(join(base, 'old', 'img', 'stale.txt'));
		assert.equal(await watch.next(1000), undefined, 'the old folder is let go');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a watched folder renamed away and created again is watched',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'project', 'site');
		write(join(site, 'a.txt'));
		const watch = await watchFiles(t, site);

		// The folder above the watched one is swapped.
		write(join(base, 'project.new', 'site', 'b.txt'));
		renameSync(join(base, 'project'), join(base, 'project.old'));
		renameSync(join(base, 'project.new'), join(base, 'project'));
		await watch.changed('b.txt', 'the swap');

		write(join(site, 'c.txt'));
		await watch.changed('c.txt', 'a file added after the swap');

		rmSync(site, { recursive: true, force: true });
		await watch.changed('c.txt', 'the deletion');
		write(join(site, 'd.txt'));
		await watch.changed('d.txt', 'the folder created again');
		write(join(site, 'e.txt'));
		await watch.changed('e.txt', 'a file added after that');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a watched file replaced while still open is watched',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const file = join(base, 'config');
		write(file);
		const watch = await watchFiles(t, file);

		// Holding the old file open keeps its inode, and so its watch, alive.
		const held = openSync(file, 'r');
		t.after(() => closeSync(held));
		write(join(base, 'config.new'), 'new');
		renameSync(join(base, 'config.new'), file);
		await watch.changed('.', 'the replacement');

		write(file, 'edited');
		await watch.changed('.', 'an edit of the new file');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a swap reports only the files an include pattern selects',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'site');
		write(join(site, 'a.txt'));
		write(join(base, 'site.new', 'b.txt'));
		write(join(base, 'site.new', 'c.log'));
		const watch = await watchFiles(t, site, {
			include: '*.txt',
			exclude: 'a*',
		});

		renameSync(site, join(base, 'site.old'));
		renameSync(join(base, 'site.new'), site);
		const frame = await watch.changed('b.txt', 'the swap');
		assert.deepEqual(frame.changes, ['b.txt']);

		write(join(site, 'b.txt'), 'edited');
		await watch.changed('b.txt', 'an edit after the swap');
	},
);

// @covers bot-triggers: A file watch follows its path
test('a path with a trailing slash follows a swap', linuxOnly, async (t) => {
	const base = workspace(t);
	const site = join(base, 'site');
	write(join(site, 'a.txt'));
	write(join(base, 'site.new', 'b.txt'));
	const watch = await watchFiles(t, `${site}/`);

	renameSync(site, join(base, 'site.old'));
	renameSync(join(base, 'site.new'), site);
	await watch.changed('b.txt', 'the swap');
	write(join(site, 'c.txt'));
	await watch.changed('c.txt', 'a file added after the swap');
});

// @covers bot-triggers: A file watch follows its path
test(
	'a watched file deleted while still open is let go',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const file = join(base, 'config');
		write(file);
		const watch = await watchFiles(t, file);

		const held = openSync(file, 'r+');
		t.after(() => closeSync(held));
		unlinkSync(file);
		await watch.changed('.', 'the deletion');

		writeSync(held, 'late');
		assert.equal(await watch.next(1000), undefined, 'the old file is let go');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a removal that leaves only excluded files reports waiting',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'site');
		write(join(site, 'c.log'));
		const watch = await watchFiles(t, site, { include: '*.txt' });

		renameSync(site, join(base, 'site.old'));
		assert.deepEqual(await watch.next(), { status: 'waiting' });
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'a watched file made unreadable does not end the source',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const file = join(base, 'config');
		write(file);
		const watch = await watchFiles(t, file);

		chmodSync(file, 0o000);
		await watch.changed('.', 'the permission change');
		chmodSync(file, 0o600);
		await watch.changed('.', 'the permission restored');
		write(file, 'edited');
		await watch.changed('.', 'an edit afterwards');
	},
);

// @covers bot-triggers: A file watch follows its path
test(
	'swapping a tree larger than the event queue is reported',
	linuxOnly,
	async (t) => {
		const base = workspace(t);
		const site = join(base, 'site');
		const queued = Number(
			readFileSync('/proc/sys/fs/inotify/max_queued_events', 'utf8'),
		);
		for (let i = 0; i <= queued; i++)
			mkdirSync(join(site, `d${i}`), { recursive: true });
		write(join(base, 'site.new', 'a.txt'));
		const watch = await watchFiles(t, site);

		renameSync(site, join(base, 'site.old'));
		renameSync(join(base, 'site.new'), site);
		await watch.changed('a.txt', 'the swap');
		write(join(site, 'b.txt'));
		await watch.changed('b.txt', 'a file added after the swap');
	},
);
