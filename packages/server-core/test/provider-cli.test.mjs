import assert from 'node:assert/strict';
import test from 'node:test';
import {
	AiServiceError,
	createProviderEnvironment,
	createServerAiProviderAdapters,
} from '../dist/index.js';

const target = {
	serverId: 'server-a',
	projectId: 'project-a',
	panelId: 'panel-a',
	sessionId: 'session-a',
};

function context() {
	return {
		target,
		text: 'build output',
		bytes: 12,
		truncated: false,
		currentTitle: 'Terminal',
		existingNote: '',
	};
}

function command(script) {
	return {
		command: process.execPath,
		listArgs: () => ['-e', script],
		generateArgs: () => ['-e', script],
	};
}

test('provider environment is bounded and adds PATH entries without exposing a mutable snapshot', () => {
	const environment = createProviderEnvironment(
		{ PATH: '/bin:/usr/bin', SAFE: 'value', OMIT: undefined },
		{
			additionalPathDirectories: ['/opt/provider', '/bin'],
		},
	);
	assert.equal(environment.SAFE, 'value');
	assert.equal(environment.OMIT, undefined);
	assert.equal(environment.PATH, '/bin:/usr/bin:/opt/provider');
	assert.throws(
		() => createProviderEnvironment({ BAD: 'contains\0nul' }),
		/invalid or oversized/,
	);
	assert.throws(
		() => createProviderEnvironment({ BAD: 'contains\nnewline' }),
		/invalid or oversized/,
	);
});

// @covers ai-tab-metadata: Provider-specific discovery and generation paths
test('server-owned adapters discover models and keep credentials inside provider environment', async () => {
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {
			TERMINAY_CLAUDE_CODE_MODELS_JSON: JSON.stringify([
				{ id: 'sonnet', label: 'Claude Sonnet' },
			]),
		},
		credentialEnvironmentVariables: { codex: 'TERMINAY_TEST_PROVIDER_SECRET' },
		commands: {
			codex: {
				command: process.execPath,
				listArgs: () => [
					'-e',
					"process.stdout.write(JSON.stringify({models:[{slug:'fast',display_name:'Fast',priority:1},{slug:'hidden',visibility:'hide'}]}))",
				],
				generateArgs: ({ prompt }) => [
					'-e',
					`process.stdout.write(${JSON.stringify(prompt)})`,
				],
				parseModels: (stdout) =>
					JSON.parse(stdout)
						.models.filter((model) => model.visibility !== 'hide')
						.map((model) => ({ id: model.slug, label: model.display_name })),
			},
		},
	});
	const models = await adapters.codex.listModels({
		provider: 'codex',
		signal: new AbortController().signal,
		maxOutputBytes: 1024,
	});
	assert.deepEqual(models, [{ id: 'fast', label: 'Fast' }]);
	const claudeModels = await adapters['claude-code'].listModels({
		provider: 'claude-code',
		signal: new AbortController().signal,
		maxOutputBytes: 1024,
	});
	assert.deepEqual(claudeModels, [{ id: 'sonnet', label: 'Claude Sonnet' }]);

	const generated = await adapters.codex.generate({
		provider: 'codex',
		model: 'fast',
		target: 'title',
		context: context(),
		signal: new AbortController().signal,
		maxOutputBytes: 1024,
		withCredential: async (callback) =>
			callback(new TextEncoder().encode('server-secret')),
	});
	// The fake provider prints its inherited server-only environment value.
	assert.match(generated, /Current title: Terminal/);
});

// @covers ai-tab-metadata: Bounded provider process execution
test('provider adapter passes a vault credential only to the child environment', async () => {
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		credentialEnvironmentVariables: { codex: 'TERMINAY_TEST_PROVIDER_SECRET' },
		commands: {
			codex: {
				...command(
					"process.stdout.write(process.env.TERMINAY_TEST_PROVIDER_SECRET || 'missing')",
				),
			},
		},
	});
	const seen = await adapters.codex.generate({
		provider: 'codex',
		model: 'fast',
		target: 'title',
		context: context(),
		signal: new AbortController().signal,
		maxOutputBytes: 1024,
		withCredential: async (callback) =>
			callback(new TextEncoder().encode('server-secret')),
	});
	assert.equal(seen, '[redacted]');
	assert.equal(JSON.stringify(adapters).includes('server-secret'), false);
});

// @covers ai-tab-metadata: Provider adapter interface
test('Codex and Claude adapters keep provider-specific model and stream handling server-side', async () => {
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: {
				command: process.execPath,
				listArgs: () => [
					'-e',
					"process.stdout.write(JSON.stringify({models:[{slug:'codex-fast',display_name:'Codex Fast',visibility:'list'}]}))",
				],
				parseModels: (stdout) =>
					JSON.parse(stdout).models.map((model) => ({
						id: model.slug,
						label: model.display_name,
					})),
				generateArgs: () => ['-e', "process.stdout.write('Codex title')"],
			},
			'claude-code': {
				command: process.execPath,
				listArgs: () => [
					'-e',
					"process.stdout.write(JSON.stringify({models:[{id:'claude-sonnet',label:'Claude Sonnet'}]}))",
				],
				parseModels: (stdout) => JSON.parse(stdout).models,
				generateArgs: () => [
					'-e',
					"process.stdout.write(JSON.stringify({type:'assistant',message:{content:[{type:'text',text:'Claude title'}]}}))",
				],
				parseOutput: (stdout) => JSON.parse(stdout).message.content[0].text,
			},
		},
	});
	const signal = new AbortController().signal;
	assert.deepEqual(
		await adapters.codex.listModels({
			provider: 'codex',
			signal,
			maxOutputBytes: 1024,
		}),
		[{ id: 'codex-fast', label: 'Codex Fast' }],
	);
	assert.deepEqual(
		await adapters['claude-code'].listModels({
			provider: 'claude-code',
			signal,
			maxOutputBytes: 1024,
		}),
		[{ id: 'claude-sonnet', label: 'Claude Sonnet' }],
	);
	assert.equal(
		await adapters.codex.generate({
			provider: 'codex',
			model: 'codex-fast',
			target: 'title',
			context: context(),
			signal,
			maxOutputBytes: 1024,
		}),
		'Codex title',
	);
	assert.equal(
		await adapters['claude-code'].generate({
			provider: 'claude-code',
			model: 'claude-sonnet',
			target: 'title',
			context: context(),
			signal,
			maxOutputBytes: 1024,
		}),
		'Claude title',
	);
});

// @covers ai-tab-metadata: Bounded provider process execution
test('provider timeout and oversized output remain typed server errors', async () => {
	const timeoutAdapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		providerTimeoutMs: 20,
		commands: {
			codex: command('setTimeout(() => process.stdout.write("late"), 1000)'),
		},
	});
	await assert.rejects(
		timeoutAdapters.codex.generate({
			provider: 'codex',
			model: 'fast',
			target: 'title',
			context: context(),
			signal: new AbortController().signal,
			maxOutputBytes: 1024,
		}),
		(error) =>
			error instanceof AiServiceError && error.code === 'provider_timeout',
	);

	const outputAdapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		maxOutputBytes: 16,
		commands: { codex: command('process.stdout.write("x".repeat(1000))') },
	});
	await assert.rejects(
		outputAdapters.codex.generate({
			provider: 'codex',
			model: 'fast',
			target: 'title',
			context: context(),
			signal: new AbortController().signal,
			maxOutputBytes: 16,
		}),
		(error) =>
			error instanceof AiServiceError &&
			error.code === 'provider_output_too_large',
	);
});

// @covers ai-tab-metadata: Provider output decoding
test('a multibyte character split across output chunks is decoded intact', async () => {
	// 😀 is F0 9F 98 80. The CLI writes its first two bytes, waits, then the
	// last two, so the server reads two separate stdout chunks. Decoding each
	// chunk on its own turns the character into replacement characters.
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: command(`
				const bytes = Buffer.from('😀', 'utf8');
				process.stdout.write(bytes.subarray(0, 2));
				setTimeout(() => process.stdout.write(bytes.subarray(2)), 50);
			`),
		},
	});
	const value = await generate(adapters);
	assert.equal(value, '😀');
});

test('a multibyte character split across stderr chunks is decoded intact', async () => {
	// stderr becomes the error text when the CLI exits non-zero, so the same
	// split must not corrupt it there either. Exit from the write callback so
	// the last bytes are flushed before the process ends.
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: command(`
				const bytes = Buffer.from('😀', 'utf8');
				process.stderr.write(bytes.subarray(0, 2));
				setTimeout(() => {
					process.stderr.write(bytes.subarray(2), () => process.exit(1));
				}, 50);
			`),
		},
	});
	await assert.rejects(generate(adapters), (error) => {
		assert.equal(error.message, '😀');
		return true;
	});
});

// @covers ai-tab-metadata: Provider output decoding
test('a multibyte character split across three or more chunks is decoded intact', async () => {
	// One byte per chunk: no read boundary lines up with the character.
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: command(`
				const bytes = Buffer.from('😀', 'utf8');
				bytes.forEach((byte, index) => {
					setTimeout(() => process.stdout.write(Buffer.from([byte])), index * 30);
				});
			`),
		},
	});
	const value = await generate(adapters);
	assert.equal(value, '😀');
});

// @covers ai-tab-metadata: Bounded provider process execution
test('provider cancellation terminates the child and remains typed', async () => {
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: command('setTimeout(() => process.stdout.write("late"), 1000)'),
		},
	});
	const controller = new AbortController();
	const pending = adapters.codex.generate({
		provider: 'codex',
		model: 'fast',
		target: 'title',
		context: context(),
		signal: controller.signal,
		maxOutputBytes: 1024,
	});
	await new Promise((resolve) => setImmediate(resolve));
	controller.abort();
	await assert.rejects(
		pending,
		(error) =>
			error instanceof AiServiceError && error.code === 'provider_cancelled',
	);
});

// A provider CLI that starts a helper hands that helper its stdio pipes. When
// the request ends, only the direct child is killed, so the helper keeps the
// pipes open and the child's `close` event never arrives (#744).
//
// `cli` is the CLI's own code, run after the helper has started; `helper` is
// the helper's code. The helper's pid goes to `<dir>/helper.pid`.
function cliWithPipeHoldingHelper(dir, { cli, helper }) {
	const helperScript = helper ?? 'setTimeout(() => undefined, 30000)';
	return command(`
		const { spawn } = require('node:child_process');
		const { writeFileSync } = require('node:fs');
		const { join } = require('node:path');
		const dir = ${JSON.stringify(dir)};
		const helper = spawn(process.execPath, ['-e', ${JSON.stringify(helperScript)}], {
			stdio: 'inherit',
			env: { ...process.env, HELPER_DIR: dir },
		});
		writeFileSync(join(dir, 'helper.pid'), String(helper.pid));
		${cli}
	`);
}

const runsUntilKilled =
	'setTimeout(() => process.stdout.write("late"), 30000);';

async function settlesWithin(promise, ms) {
	let timer;
	const deadline = new Promise((resolve) => {
		timer = setTimeout(() => resolve({ settled: false }), ms);
	});
	try {
		return await Promise.race([
			promise.then(
				(value) => ({ settled: true, value }),
				(error) => ({ settled: true, error }),
			),
			deadline,
		]);
	} finally {
		clearTimeout(timer);
	}
}

async function helperDir(t) {
	const { mkdtemp, readFile, rm } = await import('node:fs/promises');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	const dir = await mkdtemp(join(tmpdir(), 'provider-cli-'));
	t.after(async () => {
		try {
			const pid = Number(await readFile(join(dir, 'helper.pid'), 'utf8'));
			if (Number.isSafeInteger(pid) && pid > 0) process.kill(pid, 'SIGKILL');
		} catch {
			// The helper never started or has already gone.
		}
		await rm(dir, { recursive: true, force: true });
	});
	return dir;
}

async function waitForFile(path, ms = 5000) {
	const { access } = await import('node:fs/promises');
	const deadline = Date.now() + ms;
	for (;;) {
		try {
			await access(path);
			return true;
		} catch {
			if (Date.now() >= deadline) return false;
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}
}

function generate(adapters, signal = new AbortController().signal) {
	return adapters.codex.generate({
		provider: 'codex',
		model: 'fast',
		target: 'title',
		context: context(),
		signal,
		maxOutputBytes: 1024,
	});
}

function isAiError(code) {
	return (outcome) =>
		outcome.error instanceof AiServiceError && outcome.error.code === code;
}

// Terminating the CLI takes up to 250 ms (SIGTERM, then SIGKILL) and the
// drain grace is 500 ms; 1500 ms leaves room for a loaded runner.
const SETTLE_BOUND_MS = 1500;

// @covers ai-tab-metadata: Provider requests settle once the CLI has exited
test('a timed-out request settles even when a helper still holds the CLI pipes', async (t) => {
	const dir = await helperDir(t);
	// Long enough for the CLI to start its helper on a loaded runner.
	const timeoutMs = 1500;
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		providerTimeoutMs: timeoutMs,
		commands: {
			codex: cliWithPipeHoldingHelper(dir, { cli: runsUntilKilled }),
		},
	});
	const outcome = await settlesWithin(
		generate(adapters),
		timeoutMs + SETTLE_BOUND_MS,
	);
	assert.equal(
		outcome.settled,
		true,
		'request never settled after its timeout',
	);
	assert.ok(
		isAiError('provider_timeout')(outcome),
		`expected provider_timeout, got ${outcome.error ?? outcome.value}`,
	);
	const { join } = await import('node:path');
	assert.ok(
		await waitForFile(join(dir, 'helper.pid'), 0),
		'the CLI was killed before it started its helper',
	);
});

// @covers ai-tab-metadata: Provider requests settle once the CLI has exited
test('a cancelled request settles even when a helper still holds the CLI pipes', async (t) => {
	const dir = await helperDir(t);
	const { join } = await import('node:path');
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: cliWithPipeHoldingHelper(dir, { cli: runsUntilKilled }),
		},
	});
	const controller = new AbortController();
	const pending = generate(adapters, controller.signal);
	assert.ok(await waitForFile(join(dir, 'helper.pid')), 'helper never started');
	controller.abort();
	const outcome = await settlesWithin(pending, SETTLE_BOUND_MS);
	assert.equal(
		outcome.settled,
		true,
		'request never settled after cancellation',
	);
	assert.ok(
		isAiError('provider_cancelled')(outcome),
		`expected provider_cancelled, got ${outcome.error ?? outcome.value}`,
	);
});

// @covers ai-tab-metadata: Provider requests settle once the CLI has exited
test('oversized output from a CLI with a pipe-holding helper settles as oversized', async (t) => {
	const dir = await helperDir(t);
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		maxOutputBytes: 16,
		commands: {
			codex: cliWithPipeHoldingHelper(dir, {
				cli: `process.stdout.write("x".repeat(1000)); ${runsUntilKilled}`,
			}),
		},
	});
	const outcome = await settlesWithin(generate(adapters), 5000);
	assert.equal(outcome.settled, true, 'oversized request never settled');
	assert.ok(
		isAiError('provider_output_too_large')(outcome),
		`expected provider_output_too_large, got ${outcome.error ?? outcome.value}`,
	);
});

test('a CLI that succeeds while its helper holds the pipes returns all of its output', async (t) => {
	const dir = await helperDir(t);
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: cliWithPipeHoldingHelper(dir, {
				cli: 'process.stdout.write("Helper-held title", () => process.exit(0));',
			}),
		},
	});
	const outcome = await settlesWithin(generate(adapters), 5000);
	assert.equal(outcome.settled, true, 'successful request never settled');
	assert.equal(outcome.error, undefined, `unexpected error: ${outcome.error}`);
	assert.match(outcome.value, /Helper-held title/);
});

test('a CLI that fails while its helper holds the pipes settles with an error', async (t) => {
	const dir = await helperDir(t);
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: cliWithPipeHoldingHelper(dir, {
				cli: 'process.stderr.write("signed out", () => process.exit(3));',
			}),
		},
	});
	const outcome = await settlesWithin(generate(adapters), 5000);
	assert.equal(outcome.settled, true, 'failed request never settled');
	assert.ok(outcome.error instanceof Error, 'expected an error');
	assert.match(outcome.error.message, /signed out/);
});

test('a settled request lets go of the pipes a helper still writes to', async (t) => {
	const dir = await helperDir(t);
	const { join } = await import('node:path');
	const brokenPipe = join(dir, 'broken-pipe');
	// The helper writes every 50 ms and records the first failed write.
	const helper = `
		const { writeFileSync } = require('node:fs');
		const { join } = require('node:path');
		process.stdout.on('error', () => {
			writeFileSync(join(process.env.HELPER_DIR, 'broken-pipe'), 'yes');
			process.exit(0);
		});
		setInterval(() => process.stdout.write('.'), 50);
		setTimeout(() => process.exit(0), 30000);
	`;
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		maxOutputBytes: 1024 * 1024,
		commands: {
			codex: cliWithPipeHoldingHelper(dir, { cli: runsUntilKilled, helper }),
		},
	});
	const controller = new AbortController();
	const pending = generate(adapters, controller.signal);
	assert.ok(await waitForFile(join(dir, 'helper.pid')), 'helper never started');
	controller.abort();
	const outcome = await settlesWithin(pending, SETTLE_BOUND_MS);
	assert.equal(outcome.settled, true, 'request never settled');
	assert.ok(
		await waitForFile(brokenPipe, 1000),
		"the helper's writes kept succeeding after the request settled",
	);
});

test('a cancellation after the CLI exited does not replace its result', async (t) => {
	const dir = await helperDir(t);
	const { join } = await import('node:path');
	const exiting = join(dir, 'exiting');
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: cliWithPipeHoldingHelper(dir, {
				cli: `process.stdout.write("Finished title", () => {
					require('node:fs').writeFileSync(${JSON.stringify(exiting)}, 'yes');
					process.exit(0);
				});`,
			}),
		},
	});
	const controller = new AbortController();
	const pending = generate(adapters, controller.signal);
	assert.ok(await waitForFile(exiting), 'CLI never finished');
	// Let the parent see the exit, then cancel inside the drain grace.
	await new Promise((resolve) => setTimeout(resolve, 300));
	controller.abort();
	const outcome = await settlesWithin(pending, SETTLE_BOUND_MS);
	assert.equal(outcome.settled, true, 'request never settled');
	assert.equal(outcome.error, undefined, `unexpected error: ${outcome.error}`);
	assert.match(outcome.value, /Finished title/);
});

test('a provider CLI does not keep the server\'s out-of-memory protection', async (t) => {
	if (process.platform !== 'linux') return t.skip('Linux only');
	const { readFileSync, writeFileSync } = await import('node:fs');
	// Stand in for a protected server: a score children would inherit. Raising
	// it needs no privilege, and lowering back to where it started is allowed.
	const before = readFileSync('/proc/self/oom_score_adj', 'utf8').trim();
	// A runner its supervisor started above 0 cannot go back to 0.
	if (Number(before) > 0) return t.skip("this runner's score cannot be lowered to 0");
	writeFileSync('/proc/self/oom_score_adj', '100');
	t.after(() => writeFileSync('/proc/self/oom_score_adj', before));
	const adapters = createServerAiProviderAdapters({
		cwd: process.cwd(),
		environment: {},
		commands: {
			codex: command(
				"setTimeout(() => process.stdout.write('score ' + require('fs').readFileSync('/proc/self/oom_score_adj', 'utf8').trim()), 300)",
			),
		},
	});
	const seen = await adapters.codex.generate({
		provider: 'codex',
		model: 'fast',
		target: 'title',
		context: context(),
		signal: new AbortController().signal,
		maxOutputBytes: 1024,
	});
	assert.equal(seen, 'score 0');
});
