import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
	DEFAULT_GRACE_SECONDS,
	graceSeconds,
	watchEnvironment,
	withoutWatchdog,
} from './test-exit-watchdog.mjs';

const WATCHDOG = fileURLToPath(
	new URL('./test-exit-watchdog.mjs', import.meta.url),
);
const SERVER_CORE_MANIFEST = fileURLToPath(
	new URL('../packages/server-core/package.json', import.meta.url),
);
const linuxOnly = { skip: process.platform !== 'linux' && 'Linux only' };

const FIXTURES = {
	'hang.test.mjs': `import test from 'node:test';
test('passes', () => {});
// Block the main thread in a futex while exiting, as Node's platform-shutdown
// deadlock does (#1297).
process.on('exit', () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0));
`,
	'clean.test.mjs': `import test from 'node:test';
test('passes', () => {});
`,
	'failing.test.mjs': `import test from 'node:test';
test('fails on purpose', () => { throw new Error('expected failure'); });
`,
	'fork.test.mjs': `import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import test from 'node:test';
test('a forked child from another directory starts without the watchdog', async () => {
	const child = fork(new URL('./child.mjs', import.meta.url), { cwd: '/' });
	const argv = await new Promise((resolve, reject) => {
		child.once('message', resolve);
		child.once('error', reject);
	});
	await new Promise((resolve) => child.once('exit', resolve));
	assert.ok(!argv.some((a) => a.includes('test-exit-watchdog')), JSON.stringify(argv));
});
`,
	'child.mjs': `process.send(process.execArgv, () => process.disconnect());
`,
};

/**
 * Runs `node --test` on one fixture with the watchdog preloaded. The nested
 * runner gets its own process group, which is killed at 45 s or when the test
 * ends, so a failure never leaves a blocked fixture behind.
 */
async function runFixture(t, name, { path = process.env.PATH } = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'test-exit-watchdog-'));
	for (const [file, body] of Object.entries(FIXTURES))
		writeFileSync(join(dir, file), body);
	const env = {
		...process.env,
		PATH: path,
		TERMINAY_TEST_EXIT_GRACE_SECONDS: '2',
	};
	// The outer runner's marker would make the nested runner act as a test file.
	delete env.NODE_TEST_CONTEXT;
	const started = Date.now();
	const child = spawn(
		process.execPath,
		[
			'--import',
			WATCHDOG,
			'--test',
			'--test-force-exit',
			'--test-timeout=60000',
			name,
		],
		{ cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
	);
	const killGroup = () => {
		try {
			process.kill(-child.pid, 'SIGKILL');
		} catch {}
	};
	t.after(() => {
		killGroup();
		rmSync(dir, { recursive: true, force: true });
	});
	let output = '';
	child.stdout.on('data', (chunk) => (output += chunk));
	child.stderr.on('data', (chunk) => (output += chunk));
	const bound = setTimeout(killGroup, 45_000);
	const code = await new Promise((resolve) => child.once('close', resolve));
	clearTimeout(bound);
	return { code, output, ms: Date.now() - started };
}

/** A PATH holding only what the watchdog shell needs, and no gdb. */
function pathWithoutGdb(t) {
	const bin = mkdtempSync(join(tmpdir(), 'test-exit-watchdog-bin-'));
	t.after(() => rmSync(bin, { recursive: true, force: true }));
	for (const tool of ['timeout', 'cat', 'tr', 'sed']) {
		const target = ['/usr/bin', '/bin']
			.map((dir) => join(dir, tool))
			.find((file) => existsSync(file));
		if (target) symlinkSync(target, join(bin, tool));
	}
	return bin;
}

// @covers pull-request-ci: A server-core test file that hangs while exiting fails fast
test(
	'a test file that hangs while exiting is killed with its threads listed, and fails',
	linuxOnly,
	async (t) => {
		const { code, output, ms } = await runFixture(t, 'hang.test.mjs');
		assert.notEqual(code, 0, output);
		// 2 s grace, plus up to 25 s for a gdb attach.
		assert.ok(ms < 40_000, `took ${ms} ms`);
		assert.match(
			output,
			/test-exit-watchdog: pid \d+ did not finish exiting within 2 s/,
		);
		assert.match(output, /thread MainThread state=[A-Z] wchan=\S+/);
		assert.match(output, /command: .*hang\.test\.mjs/);
		assert.match(output, /native stack \(gdb\):|no gdb on this runner/);
		assert.match(output, /✖ hang\.test\.mjs/);
	},
);

// @covers pull-request-ci: A server-core test file that hangs while exiting fails fast
test(
	'without a debugger the threads are still listed and the file is still killed',
	linuxOnly,
	async (t) => {
		const { code, output, ms } = await runFixture(t, 'hang.test.mjs', {
			path: pathWithoutGdb(t),
		});
		assert.notEqual(code, 0, output);
		assert.ok(ms < 20_000, `took ${ms} ms`);
		assert.match(output, /thread MainThread state=[A-Z] wchan=\S+/);
		assert.match(output, /no gdb on this runner/);
		assert.match(output, /✖ hang\.test\.mjs/);
	},
);

test(
	'a file that exits normally keeps its result with no watchdog output',
	linuxOnly,
	async (t) => {
		const clean = await runFixture(t, 'clean.test.mjs');
		assert.equal(clean.code, 0, clean.output);
		assert.doesNotMatch(clean.output, /test-exit-watchdog: pid/);

		const failing = await runFixture(t, 'failing.test.mjs');
		assert.equal(failing.code, 1, failing.output);
		assert.match(failing.output, /expected failure/);
		assert.doesNotMatch(failing.output, /test-exit-watchdog: pid/);
	},
);

test('processes a test forks never load the watchdog', linuxOnly, async (t) => {
	const { code, output } = await runFixture(t, 'fork.test.mjs');
	assert.equal(code, 0, output);
	assert.doesNotMatch(output, /test-exit-watchdog: pid/);
});

// @covers pull-request-ci: A server-core test file that hangs while exiting fails fast
test('server-core test scripts preload the watchdog', () => {
	const { scripts } = JSON.parse(readFileSync(SERVER_CORE_MANIFEST, 'utf8'));
	for (const name of ['test', 'test:ci']) {
		assert.match(
			scripts[name],
			/node --import \.\.\/\.\.\/scripts\/test-exit-watchdog\.mjs --test --test-force-exit /,
			name,
		);
	}
});

test('the preload flag is removed in every spelling, and nothing else', () => {
	assert.deepEqual(
		withoutWatchdog(
			[
				'--import',
				WATCHDOG,
				`--import=${WATCHDOG}`,
				'--require',
				'../../scripts/test-exit-watchdog.mjs',
				'--import',
				`file://${WATCHDOG}`,
				'--import',
				'./other.mjs',
				'--test-force-exit',
			],
			WATCHDOG,
		),
		['--import', './other.mjs', '--test-force-exit'],
	);
});

test('the grace period accepts only a positive integer', () => {
	assert.equal(graceSeconds({}), DEFAULT_GRACE_SECONDS);
	assert.equal(graceSeconds({ TERMINAY_TEST_EXIT_GRACE_SECONDS: '2' }), 2);
	for (const bad of ['0', '-1', '1.5', '100000', '2; reboot', ' 2'])
		assert.equal(
			graceSeconds({ TERMINAY_TEST_EXIT_GRACE_SECONDS: bad }),
			DEFAULT_GRACE_SECONDS,
			bad,
		);
});

test('the watching shell gets a fixed, minimal environment', () => {
	assert.deepEqual(
		watchEnvironment({ PATH: '/x', SHELLOPTS: 'errexit', SECRET: 'y' }),
		{ PATH: '/x', LC_ALL: 'C' },
	);
});
