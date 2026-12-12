import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DesktopHolder, DesktopHolderLockedError } from '../dist/serverDesktop/holder.js';

// #1106: `BEGIN EXCLUSIVE` climbs through SQLite's shared, reserved and pending
// locks. A holder that gives up on the first busy answer can be refused by
// another starting holder's transient lock, while that one is refused in turn,
// so racing holders can all be refused a free desktop directory.

const holderModule = new URL('../dist/serverDesktop/holder.js', import.meta.url).href;
const STEP_MS = 20_000;

/** A wait that fails with `what` instead of hanging. */
async function within(promise, what, ms = STEP_MS) {
	let timer;
	try {
		return await Promise.race([
			promise,
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(`${what} did not happen within ${ms} ms`)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

async function scratch(t) {
	const root = await mkdtemp(join(tmpdir(), 'tdh-lock-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

/** Options for a holder whose desktop never starts: only its lock matters. */
function holderOptions(dataRoot, contentionWaitMs) {
	return {
		directory: join(dataRoot, 'desktop'),
		dataRoot,
		home: dataRoot,
		programs: {
			displayServer: '/nonexistent',
			passwordTool: '/nonexistent',
			python: '/nonexistent',
			shell: '/nonexistent',
		},
		launcher: '/nonexistent',
		sessionScript: '/nonexistent',
		env: {},
		...(contentionWaitMs === undefined ? {} : { contentionWaitMs }),
	};
}

const children = new Set();
test.after(() => {
	for (const child of children) child.kill('SIGKILL');
});

/** A Node child running `script`, whose output is read line by line. */
function child(script, args) {
	const spawned = spawn(process.execPath, ['--input-type=module', '-e', script, ...args], {
		stdio: ['pipe', 'pipe', 'inherit'],
	});
	children.add(spawned);
	const exited = new Promise((resolve) => spawned.once('exit', resolve));
	exited.then(() => children.delete(spawned));
	const lines = [];
	const waiters = [];
	let buffered = '';
	spawned.stdout.setEncoding('utf8');
	spawned.stdout.on('data', (chunk) => {
		buffered += chunk;
		for (let newline = buffered.indexOf('\n'); newline >= 0; newline = buffered.indexOf('\n')) {
			lines.push(buffered.slice(0, newline));
			buffered = buffered.slice(newline + 1);
		}
		while (waiters.length > 0 && lines.length > 0) waiters.shift().resolve(lines.shift());
	});
	spawned.once('exit', (code, signal) => {
		for (const waiter of waiters.splice(0)) waiter.reject(new Error(`child exited (${code ?? signal}) before answering`));
	});
	return {
		process: spawned,
		line: (what) =>
			within(
				lines.length > 0 ? Promise.resolve(lines.shift()) : new Promise((resolve, reject) => waiters.push({ resolve, reject })),
				what,
			),
		async stop() {
			if (spawned.exitCode === null && spawned.signalCode === null) spawned.kill('SIGKILL');
			await within(exited, 'a child exiting once killed');
		},
	};
}

// Reports `ready`, waits for a line so that every starter tries at once, tries
// once, reports the outcome and holds whatever it got until it is killed.
const STARTER = `import { DesktopHolder, DesktopHolderLockedError } from ${JSON.stringify(holderModule)};
const options = JSON.parse(process.argv[1]);
process.stdin.once('data', async () => {
	try {
		globalThis.holder = await DesktopHolder.start(options);
		process.stdout.write('acquired\\n');
	} catch (error) {
		process.stdout.write(error instanceof DesktopHolderLockedError ? 'refused\\n' : 'error ' + error.message + '\\n');
	}
});
process.stdout.write('ready\\n');
setInterval(() => undefined, 1 << 30);
`;

async function raceStarters(options, count) {
	const starters = Array.from({ length: count }, () => child(STARTER, [JSON.stringify(options)]));
	try {
		for (const starter of starters) assert.equal(await starter.line('a starter getting ready'), 'ready');
		for (const starter of starters) starter.process.stdin.write('go\n');
		const outcomes = await Promise.all(starters.map((starter) => starter.line("a starter's outcome")));
		assert.deepEqual(
			outcomes.filter((outcome) => outcome !== 'acquired' && outcome !== 'refused'),
			[],
			'every starter that does not acquire is refused, never an error',
		);
		return outcomes.filter((outcome) => outcome === 'acquired').length;
	} finally {
		await Promise.all(starters.map((starter) => starter.stop()));
	}
}

/** The lock file a killed holder leaves: the lock is never removed. */
async function leftoverLock(dataRoot) {
	const directory = join(dataRoot, 'desktop');
	await mkdir(directory, { recursive: true, mode: 0o700 });
	await writeFile(join(directory, 'lock.sqlite'), '', { mode: 0o600 });
	return join(directory, 'lock.sqlite');
}

test('holders racing over a leftover lock: exactly one takes it', async (t) => {
	const root = await scratch(t);
	for (let round = 0; round < 10; round += 1) {
		const dataRoot = join(root, `race-${round}`);
		await leftoverLock(dataRoot);
		const acquired = await raceStarters(holderOptions(dataRoot), 12);
		assert.equal(acquired, 1, `round ${round}: ${acquired} of 12 holders took one lock`);
	}
});

test("another holder's transient lock does not refuse a start", async (t) => {
	const dataRoot = await scratch(t);
	const lockPath = await leftoverLock(dataRoot);
	// The reader holds SQLite's shared lock, as a holder on its way to the
	// exclusive one does, and lets it go 300 ms after it is told to.
	const reader = child(
		`import { DatabaseSync } from 'node:sqlite';
const database = new DatabaseSync(process.argv[1]);
database.exec('BEGIN');
database.prepare('SELECT count(*) FROM sqlite_master').get();
process.stdin.once('data', () => setTimeout(() => database.exec('ROLLBACK'), 300));
process.stdout.write('shared\\n');
setInterval(() => undefined, 1 << 30);
`,
		[lockPath],
	);
	t.after(() => reader.stop());
	assert.equal(await reader.line('the reader taking the shared lock'), 'shared');
	await assert.rejects(
		DesktopHolder.start(holderOptions(dataRoot, 0)),
		DesktopHolderLockedError,
		'without a wait, a transient shared lock refuses the start',
	);
	reader.process.stdin.write('release\n');
	const started = performance.now();
	const holder = await DesktopHolder.start(holderOptions(dataRoot));
	const waited = performance.now() - started;
	await within(holder.close(), 'the holder closing');
	assert.ok(waited >= 200, `the start waited the transient lock out (${Math.round(waited)} ms)`);
});

test('a lock a live holder holds is still refused, once the wait expires', async (t) => {
	const dataRoot = await scratch(t);
	const holder = child(STARTER, [JSON.stringify(holderOptions(dataRoot))]);
	t.after(() => holder.stop());
	assert.equal(await holder.line('the holder getting ready'), 'ready');
	holder.process.stdin.write('go\n');
	assert.equal(await holder.line('the holder taking its lock'), 'acquired');
	const started = performance.now();
	await assert.rejects(DesktopHolder.start(holderOptions(dataRoot, 100)), DesktopHolderLockedError);
	const waited = performance.now() - started;
	assert.ok(waited >= 90, `the start waited before refusing (${Math.round(waited)} ms)`);
	assert.ok(waited < 5_000, `and then refused (${Math.round(waited)} ms)`);
});
