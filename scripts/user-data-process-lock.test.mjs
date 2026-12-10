import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = await mkdtemp(join(tmpdir(), 'terminay-user-data-lock-'));
const output = join(directory, 'userDataProcessLock.mjs');
await build({
	bundle: true,
	entryPoints: ['electron/userDataProcessLock.ts'],
	format: 'esm',
	logLevel: 'silent',
	outfile: output,
	platform: 'node',
	target: 'node24',
});
const lockModule = await import(pathToFileURL(output).href);
const { acquireUserDataProcessLock } = lockModule;
test.after(async () => rm(directory, { recursive: true, force: true }));

// For a test about a holder rather than contention: refuse without waiting.
const PROMPT = { contentionWaitMs: 0 };

// The file a pid-recording lock left in a root: `{ pid, startedAt }`.
const LEFTOVER_PID_LOCK = '.terminay-process.lock';

// A starter in its own process. It reports `ready`, waits for `go` on stdin so
// that every starter tries the lock at the same moment, tries it once, reports
// the outcome, and then holds whatever it got until it is killed.
const starterScript = join(directory, 'starter.mjs');
writeFileSync(
	starterScript,
	`import { acquireUserDataProcessLock } from ${JSON.stringify(pathToFileURL(output).href)};
const [root] = process.argv.slice(2);
process.stdin.once('data', () => {
	let outcome;
	try {
		globalThis.held = acquireUserDataProcessLock(root);
		outcome = globalThis.held ? 'acquired' : 'refused';
	} catch (error) {
		outcome = 'error ' + (error && error.message);
	}
	process.stdout.write(outcome + '\\n');
});
process.stdout.write('ready\\n');
setInterval(() => {}, 60_000);
`,
);

function startStarter(root) {
	const child = spawn(process.execPath, [starterScript, root], {
		stdio: ['pipe', 'pipe', 'inherit'],
	});
	const lines = [];
	const waiters = [];
	let buffered = '';
	child.stdout.setEncoding('utf8');
	child.stdout.on('data', (chunk) => {
		buffered += chunk;
		let newline = buffered.indexOf('\n');
		while (newline >= 0) {
			lines.push(buffered.slice(0, newline));
			buffered = buffered.slice(newline + 1);
			newline = buffered.indexOf('\n');
		}
		while (waiters.length > 0 && lines.length > 0)
			waiters.shift().resolve(lines.shift());
	});
	child.once('exit', (code, signal) => {
		for (const waiter of waiters.splice(0)) {
			waiter.reject(
				new Error(`starter exited (${code ?? signal}) before reporting`),
			);
		}
	});
	const nextLine = () =>
		lines.length > 0
			? Promise.resolve(lines.shift())
			: new Promise((resolve, reject) => waiters.push({ resolve, reject }));
	return {
		child,
		ready: nextLine(),
		async go() {
			child.stdin.write('go\n');
			return nextLine();
		},
	};
}

async function startAll(root, count) {
	const starters = Array.from({ length: count }, () => startStarter(root));
	try {
		for (const starter of starters) assert.equal(await starter.ready, 'ready');
	} catch (error) {
		await Promise.all(starters.map((starter) => stopped(starter.child)));
		throw error;
	}
	return starters;
}

async function holdInChild(root) {
	const [holder] = await startAll(root, 1);
	try {
		assert.equal(await holder.go(), 'acquired');
	} catch (error) {
		await stopped(holder.child);
		throw error;
	}
	return holder;
}

async function stopped(child) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once('exit', resolve));
	child.kill('SIGKILL');
	await exited;
}

async function stoppedState(pid) {
	for (let attempt = 0; attempt < 200; attempt += 1) {
		const state = execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], {
			encoding: 'utf8',
		}).trim();
		if (state.startsWith('T')) return;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	throw new Error(`process ${pid} did not stop`);
}

async function deadPid() {
	const child = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
	await new Promise((resolve) => child.once('exit', resolve));
	return child.pid;
}

function writeLeftoverPidLock(root, pid) {
	writeFileSync(
		join(root, LEFTOVER_PID_LOCK),
		`${JSON.stringify({ pid, startedAt: '2020-01-01T00:00:00.000Z' })}\n`,
	);
}

async function raceStarters(root, starters) {
	const running = await startAll(root, starters);
	try {
		const outcomes = await Promise.all(running.map((starter) => starter.go()));
		const others = outcomes.filter((outcome) => outcome !== 'acquired');
		assert.deepEqual(
			[...new Set(others)].filter((outcome) => outcome !== 'refused'),
			[],
			'every starter that does not acquire is refused, never an error',
		);
		return outcomes.length - others.length;
	} finally {
		await Promise.all(running.map((starter) => stopped(starter.child)));
	}
}

test('a live process keeps exclusive ownership of one user-data root', () => {
	const root = join(directory, 'profile');
	const first = acquireUserDataProcessLock(root);
	assert.ok(first);
	const started = performance.now();
	assert.equal(acquireUserDataProcessLock(root), undefined);
	assert.equal(
		acquireUserDataProcessLock(join(root, '..', 'profile', '.')),
		undefined,
		'another spelling of the same root is the same root',
	);
	assert.ok(
		performance.now() - started < 500,
		'a root this process holds is refused without waiting',
	);
	first.release();
	const second = acquireUserDataProcessLock(root);
	assert.ok(second);
	second.release();
});

test('separate user-data roots are held independently', () => {
	const one = acquireUserDataProcessLock(join(directory, 'separate-one'));
	const two = acquireUserDataProcessLock(join(directory, 'separate-two'));
	assert.ok(one);
	assert.ok(two);
	one.release();
	two.release();
});

test('a rebuild can take over after the previous owner exits during the retry window', () => {
	const root = join(directory, 'rebuild');
	const first = acquireUserDataProcessLock(root);
	assert.ok(first);
	const sleeps = [];
	const replacement = acquireUserDataProcessLock(root, {
		retryAttempts: 3,
		retryDelayMs: 10,
		sleep() {
			sleeps.push(1);
			first.release();
		},
	});
	assert.ok(replacement);
	assert.equal(sleeps.length, 1);
	replacement.release();
});

test('a refused second acquire in the holding process leaves the root held against other processes', async () => {
	const root = join(directory, 'in-process-refusal');
	const held = acquireUserDataProcessLock(root);
	assert.ok(held);
	assert.equal(acquireUserDataProcessLock(root), undefined);
	const [other] = await startAll(root, 1);
	try {
		assert.equal(await other.go(), 'refused');
	} finally {
		await stopped(other.child);
		held.release();
	}
});

test('release frees the root, keeps the lock file and is harmless twice', async () => {
	const root = join(directory, 'release');
	const held = acquireUserDataProcessLock(root);
	assert.ok(held);
	const inode = statSync(held.lockPath).ino;
	assert.equal(lockModule.readUserDataLockOwner(root).pid, process.pid);
	held.release();
	held.release();
	assert.ok(existsSync(held.lockPath), 'the lock file is never removed');
	assert.equal(statSync(held.lockPath).ino, inode);
	assert.deepEqual(lockModule.readUserDataLockOwner(root), {});
	const holder = await holdInChild(root);
	try {
		held.release();
		assert.equal(
			acquireUserDataProcessLock(root, PROMPT),
			undefined,
			'a stale release frees nothing',
		);
	} finally {
		await stopped(holder.child);
	}
});

test('a second process on a held root is refused, and the root frees when the holder is killed', async () => {
	const root = join(directory, 'crash');
	await mkdir(root, { recursive: true });
	const holder = await holdInChild(root);
	try {
		assert.equal(acquireUserDataProcessLock(root, PROMPT), undefined);
	} finally {
		await stopped(holder.child);
	}
	const replacement = acquireUserDataProcessLock(root);
	assert.ok(
		replacement,
		'a killed holder leaves nothing that blocks the next start',
	);
	replacement.release();
});

test('a lease outlives a caller that drops its handle', async () => {
	const root = join(directory, 'dropped-handle');
	const script = `import { acquireUserDataProcessLock } from ${JSON.stringify(pathToFileURL(output).href)};
if (!acquireUserDataProcessLock(process.argv[1])) process.exit(2);
for (let round = 0; round < 5; round += 1) {
	globalThis.gc();
	await new Promise((resolve) => setTimeout(resolve, 10));
}
process.stdout.write('collected\\n');
setInterval(() => {}, 60_000);
`;
	const child = spawn(
		process.execPath,
		['--expose-gc', '--input-type=module', '-e', script, root],
		{ stdio: ['ignore', 'pipe', 'inherit'] },
	);
	try {
		await new Promise((resolve, reject) => {
			child.stdout.on('data', (chunk) => {
				if (String(chunk).includes('collected')) resolve();
			});
			child.once('exit', (code) =>
				reject(new Error(`holder exited with ${code}`)),
			);
		});
		assert.equal(acquireUserDataProcessLock(root, PROMPT), undefined);
	} finally {
		await stopped(child);
	}
});

test('a paused holder still holds its root', {
	skip: process.platform === 'win32',
}, async () => {
	const root = join(directory, 'paused');
	const holder = await holdInChild(root);
	try {
		holder.child.kill('SIGSTOP');
		await stoppedState(holder.child.pid);
		assert.equal(acquireUserDataProcessLock(root, PROMPT), undefined);
		holder.child.kill('SIGCONT');
	} finally {
		await stopped(holder.child);
	}
});

test('a lock that cannot be taken for a reason other than being held is an error', async () => {
	const root = join(directory, 'unavailable');
	await mkdir(join(root, lockModule.USER_DATA_PROCESS_LOCK_FILE), {
		recursive: true,
	});
	assert.throws(() => acquireUserDataProcessLock(root), {
		name: 'UserDataLockUnavailableError',
	});
});

test("another starter's transient lock does not refuse a start", async () => {
	// A racing starter holds SQLite's shared lock for a moment on its way to
	// the exclusive one. That is contention, not a holder: a start must wait it
	// out instead of being refused, or racing starters can refuse each other
	// until none of them holds the root (#1089).
	const root = join(directory, 'transient-shared');
	acquireUserDataProcessLock(root).release();
	const lockPath = join(root, lockModule.USER_DATA_PROCESS_LOCK_FILE);
	// The reader takes the shared lock, and lets it go 300 ms after the parent
	// says so, which is while the parent's start is waiting.
	const script = `import { DatabaseSync } from 'node:sqlite';
const database = new DatabaseSync(process.argv[1]);
database.exec('BEGIN');
database.prepare('SELECT count(*) FROM sqlite_master').get();
process.stdin.once('data', () => {
	setTimeout(() => database.exec('ROLLBACK'), 300);
});
process.stdout.write('shared\\n');
setInterval(() => {}, 60_000);
`;
	const reader = spawn(
		process.execPath,
		['--input-type=module', '-e', script, lockPath],
		{ stdio: ['pipe', 'pipe', 'inherit'] },
	);
	try {
		await new Promise((resolve, reject) => {
			reader.stdout.on('data', (chunk) => {
				if (String(chunk).includes('shared')) resolve();
			});
			reader.once('exit', (code, signal) =>
				reject(new Error(`reader exited with ${code ?? signal}`)),
			);
		});
		const unwaited = acquireUserDataProcessLock(root, { contentionWaitMs: 0 });
		unwaited?.release();
		assert.equal(
			unwaited,
			undefined,
			'without a wait, a transient shared lock refuses the start',
		);
		reader.stdin.write('release\n');
		const started = performance.now();
		const lock = acquireUserDataProcessLock(root);
		const waited = performance.now() - started;
		assert.ok(lock, 'a start waits out a transient lock and acquires');
		lock.release();
		assert.ok(waited >= 200, `the start waited for the lock (${waited} ms)`);
	} finally {
		await stopped(reader);
	}
});

test('a held root is refused once the contention wait expires', async () => {
	const root = join(directory, 'contention-wait');
	const holder = await holdInChild(root);
	try {
		const started = performance.now();
		assert.equal(
			acquireUserDataProcessLock(root, { contentionWaitMs: 100 }),
			undefined,
		);
		assert.ok(performance.now() - started >= 90, 'the attempt waited');
	} finally {
		await stopped(holder.child);
	}
});

test('any contention wait is usable: whole, capped and non-negative', async () => {
	const root = join(directory, 'contention-values');
	const values = [
		Number.NaN,
		Number.POSITIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		-5,
		-0,
		-0.5,
		0.5,
		2 ** 40,
	];
	for (const contentionWaitMs of values) {
		const lock = acquireUserDataProcessLock(root, { contentionWaitMs });
		assert.ok(lock, `a free root is acquired with ${contentionWaitMs}`);
		lock.release();
	}
	const holder = await holdInChild(root);
	try {
		for (const contentionWaitMs of [-5, -0, -0.5, 0.5]) {
			const started = performance.now();
			assert.equal(
				acquireUserDataProcessLock(root, { contentionWaitMs }),
				undefined,
				`a held root is refused, not an error, with ${contentionWaitMs}`,
			);
			assert.ok(
				performance.now() - started < 500,
				`${contentionWaitMs} is a wait of at most 1 ms, not the default`,
			);
		}
		const started = performance.now();
		assert.equal(
			acquireUserDataProcessLock(root, { contentionWaitMs: Number.NaN }),
			undefined,
			'a held root is refused, not an error, with NaN',
		);
		assert.ok(
			performance.now() - started >= 900,
			'a non-finite wait falls back to the default',
		);
	} finally {
		await stopped(holder.child);
	}
});

test('concurrent starters on a fresh root never both acquire it', async () => {
	for (let round = 0; round < 5; round += 1) {
		const root = join(directory, `fresh-race-${round}`);
		await mkdir(root, { recursive: true });
		const acquired = await raceStarters(root, 12);
		assert.equal(
			acquired,
			1,
			`round ${round}: ${acquired} of 12 starters acquired one root`,
		);
	}
});

test('starters racing over a leftover lock never both acquire it', async () => {
	for (let round = 0; round < 10; round += 1) {
		const root = join(directory, `race-${round}`);
		await mkdir(root, { recursive: true });
		writeLeftoverPidLock(root, await deadPid());
		const acquired = await raceStarters(root, 12);
		assert.equal(
			acquired,
			1,
			`round ${round}: ${acquired} of 12 starters acquired one root`,
		);
	}
});

test('a leftover lock whose pid now belongs to another live process does not block startup', async (t) => {
	const root = join(directory, 'pid-reuse');
	await mkdir(root, { recursive: true });
	// A live process that is not Terminay now holds the recorded pid.
	const unrelated = spawn(
		process.execPath,
		['-e', 'setInterval(() => {}, 60_000)'],
		{
			stdio: 'ignore',
		},
	);
	t.after(() => stopped(unrelated));
	await new Promise((resolve, reject) => {
		unrelated.once('spawn', resolve);
		unrelated.once('error', reject);
	});
	writeLeftoverPidLock(root, unrelated.pid);
	const lock = acquireUserDataProcessLock(root);
	assert.ok(lock, 'a reused pid must not keep the root locked');
	assert.equal(
		lockModule.readUserDataLockOwner(root).pid,
		process.pid,
		'the stale record is overwritten by the new holder',
	);
	lock.release();
});

test('starters racing after a holder is killed never both acquire the root', async () => {
	for (let round = 0; round < 5; round += 1) {
		const root = join(directory, `killed-race-${round}`);
		const holder = await holdInChild(root);
		await stopped(holder.child);
		const acquired = await raceStarters(root, 12);
		assert.equal(
			acquired,
			1,
			`round ${round}: ${acquired} of 12 starters acquired one root`,
		);
	}
});

test('a refused start leaves the holder named in the owner record', async () => {
	const root = join(directory, 'owner-kept');
	const holder = await holdInChild(root);
	try {
		const owner = lockModule.readUserDataLockOwner(root);
		assert.equal(owner.pid, holder.child.pid);
		assert.match(owner.startedAt, /^\d{4}-\d{2}-\d{2}T/);
		assert.equal(acquireUserDataProcessLock(root, PROMPT), undefined);
		assert.equal(lockModule.readUserDataLockOwner(root).pid, holder.child.pid);
	} finally {
		await stopped(holder.child);
	}
});

test('an unreadable owner record names nobody', async () => {
	const root = join(directory, 'owner-junk');
	await mkdir(root, { recursive: true });
	const record = join(root, lockModule.USER_DATA_PROCESS_OWNER_FILE);
	for (const junk of [
		'not json',
		'{"pid":-1}',
		'{"pid":1.5}',
		'{"startedAt":""}',
		`{"startedAt":"${'9'.repeat(65)}"}`,
	]) {
		writeFileSync(record, junk);
		assert.deepEqual(lockModule.readUserDataLockOwner(root), {}, junk);
	}
});

test('a root that cannot be created or locked is an error, and a bad path is rejected', async () => {
	const file = join(directory, 'root-is-a-file');
	writeFileSync(file, '');
	assert.throws(
		() => acquireUserDataProcessLock(join(file, 'profile')),
		(error) => {
			assert.equal(error.name, 'UserDataLockUnavailableError');
			assert.ok(error.cause);
			assert.ok(
				error.lockPath.endsWith(lockModule.USER_DATA_PROCESS_LOCK_FILE),
			);
			return true;
		},
	);
	const corrupt = join(directory, 'corrupt');
	mkdirSync(corrupt, { recursive: true });
	writeFileSync(
		join(corrupt, lockModule.USER_DATA_PROCESS_LOCK_FILE),
		'not a database at all, padded '.repeat(40),
	);
	assert.throws(() => acquireUserDataProcessLock(corrupt), {
		name: 'UserDataLockUnavailableError',
	});
	assert.throws(() => acquireUserDataProcessLock(''), TypeError);
	assert.throws(() => acquireUserDataProcessLock('   '), TypeError);
});

test('non-finite retry options fall back to one prompt attempt', () => {
	const root = join(directory, 'non-finite');
	const held = acquireUserDataProcessLock(root);
	assert.ok(held);
	const sleeps = [];
	assert.equal(
		acquireUserDataProcessLock(root, {
			retryAttempts: Number.NaN,
			retryDelayMs: Number.POSITIVE_INFINITY,
			sleep: (ms) => sleeps.push(ms),
		}),
		undefined,
	);
	assert.deepEqual(sleeps, []);
	held.release();
	const fresh = acquireUserDataProcessLock(root, { retryAttempts: Number.NaN });
	assert.ok(fresh, 'a NaN attempt count still tries the lock');
	fresh.release();
});

test('the lock and owner files are private to the user', {
	skip: process.platform === 'win32',
}, () => {
	const root = join(directory, 'modes', 'profile');
	const held = acquireUserDataProcessLock(root);
	assert.ok(held);
	try {
		assert.equal(statSync(root).mode & 0o777, 0o700);
		assert.equal(statSync(held.lockPath).mode & 0o777, 0o600);
		assert.equal(
			statSync(join(root, lockModule.USER_DATA_PROCESS_OWNER_FILE)).mode &
				0o777,
			0o600,
		);
	} finally {
		held.release();
	}
});
