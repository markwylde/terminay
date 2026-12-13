import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { processesUnder } from './fixtures/leftover-processes.mjs';

const fixture = fileURLToPath(
	new URL('./fixtures/force-exited-standalone.mjs', import.meta.url),
);
const onLinux = process.platform === 'linux';

/**
 * Run the fixture — a standalone test that starts a server and then hangs —
 * under its own test runner, end it with `end`, and return what is still
 * running under the fixture's root once everything has had time to stop.
 */
async function runAndEnd(t, end, mode = 'hang') {
	const scratch = await mkdtemp(join(tmpdir(), 'terminay-force-exit-run-'));
	const stateFile = join(scratch, 'state.json');
	let root;
	let run;
	t.after(async () => {
		// Whatever the outcome, this test leaves nothing behind itself: the
		// inner runner's whole group first, then anything under the fixture's
		// root, found from the state file even if the runner never ended.
		if (run?.exitCode === null && run.signalCode === null)
			try {
				process.kill(-run.pid, 'SIGKILL');
			} catch {
				/* already gone */
			}
		root ??= await readFile(stateFile, 'utf8')
			.then((text) => JSON.parse(text).root)
			.catch(() => undefined);
		if (root)
			for (const leftover of await processesUnder(root))
				try {
					process.kill(leftover.pid, 'SIGKILL');
				} catch {
					/* already gone */
				}
		if (root) await rm(root, { recursive: true, force: true });
		await rm(scratch, { recursive: true, force: true });
	});
	run = spawn(
		process.execPath,
		['--test', '--test-force-exit', '--test-timeout=40000', fixture],
		{
			cwd: new URL('../', import.meta.url),
			env: {
				...Object.fromEntries(
					// Run as a test runner of its own, not as this one's child.
					Object.entries(process.env).filter(
						([name]) => name !== 'NODE_TEST_CONTEXT',
					),
				),
				TERMINAY_FORCE_EXITED_STATE: stateFile,
				TERMINAY_FORCE_EXITED_MODE: mode,
			},
			// A group of its own, so a case can kill the whole runner the way
			// `timeout -k` or a cancelled CI job does.
			detached: true,
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	);
	let output = '';
	run.stdout.on('data', (bytes) => (output += bytes));
	run.stderr.on('data', (bytes) => (output += bytes));
	const exited = once(run, 'exit');
	// Whether the fixture has started its server; a runner that ended first
	// never will.
	const started = async () => {
		while (
			!existsSync(stateFile) &&
			run.exitCode === null &&
			run.signalCode === null
		)
			await new Promise((resolve) => setTimeout(resolve, 200));
		return existsSync(stateFile);
	};
	run.stateFile = stateFile;
	await end(run, started);
	const [code, signal] = await exited;
	const state = JSON.parse(
		await readFile(stateFile, 'utf8').catch(() => {
			throw new Error(`the fixture never started its server:\n${output}`);
		}),
	);
	root = state.root;
	assert.ok(
		code !== 0 || signal !== null,
		'the fixture run should not succeed',
	);
	assert.ok(
		state.processes.some((p) => p.command.includes('dist/cli.js')),
		'the fixture started a server',
	);
	t.diagnostic(
		`processes under the fixture's root before it ended: ${state.processes.length}` +
			(state.hasDisplayServer
				? `, display server ${state.processes.some((p) => /Xtigervnc|Xvnc/u.test(p.command)) ? 'running' : 'not started'}`
				: ', no display server on this host'),
	);
	// The desktop holder notices its directory has gone within a few seconds;
	// give everything a moment to end.
	let leftovers = [];
	const deadline = Date.now() + 20_000;
	do {
		await new Promise((resolve) => setTimeout(resolve, 500));
		leftovers = await processesUnder(root);
	} while (leftovers.length > 0 && Date.now() < deadline);
	return { output, leftovers };
}

// Issue #786: a standalone test that timed out and was ended by
// --test-force-exit left its server, and the server's desktop, running for
// good. Every later run on the machine then failed for want of inotify.
// @covers pull-request-ci: Standalone-server tests leave nothing running
test('a standalone test ended by --test-force-exit leaves no server or desktop behind', {
	skip: !onLinux && 'reads /proc',
	timeout: 110_000,
}, async (t) => {
	const { output, leftovers } = await runAndEnd(t, async () => {});
	assert.match(output, /timed out/u);
	assert.deepEqual(
		leftovers.map((p) => `${p.pid} ${p.command}`),
		[],
		'processes started by the force-exited test are still running',
	);
});

test('a standalone test whose process exits before its cleanup leaves no server or desktop behind', {
	skip: !onLinux && 'reads /proc',
	timeout: 110_000,
}, async (t) => {
	const { leftovers } = await runAndEnd(t, async () => {}, 'exit');
	assert.deepEqual(
		leftovers.map((p) => `${p.pid} ${p.command}`),
		[],
		'processes started by the exited test are still running',
	);
});

test('a standalone test whose runner is stopped with SIGTERM leaves no server or desktop behind', {
	skip: !onLinux && 'reads /proc',
	timeout: 110_000,
}, async (t) => {
	const { leftovers } = await runAndEnd(t, async (run, started) => {
		if (await started()) run.kill('SIGTERM');
	});
	assert.deepEqual(
		leftovers.map((p) => `${p.pid} ${p.command}`),
		[],
		'processes started by the stopped test are still running',
	);
});

for (const signal of ['SIGINT', 'SIGHUP'])
	test(`a standalone test whose process receives ${signal} leaves no server or desktop behind`, {
		skip: !onLinux && 'reads /proc',
		timeout: 110_000,
	}, async (t) => {
		const { leftovers } = await runAndEnd(t, async (run, started) => {
			if (!(await started())) return;
			const { testPid } = JSON.parse(await readFile(run.stateFile, 'utf8'));
			process.kill(testPid, signal);
		});
		assert.deepEqual(
			leftovers.map((p) => `${p.pid} ${p.command}`),
			[],
			`processes started by the test interrupted with ${signal} are still running`,
		);
	});

test("a standalone test whose runner's whole process group is killed leaves no server or desktop behind", {
	skip: !onLinux && 'reads /proc',
	timeout: 110_000,
}, async (t) => {
	// What `timeout -k` or a cancelled CI job does: SIGKILL to every process
	// in the runner's group, so nothing in the test process runs at all.
	const { leftovers } = await runAndEnd(t, async (run, started) => {
		if (await started()) process.kill(-run.pid, 'SIGKILL');
	});
	assert.deepEqual(
		leftovers.map((p) => `${p.pid} ${p.command}`),
		[],
		'processes started by the killed test are still running',
	);
});
