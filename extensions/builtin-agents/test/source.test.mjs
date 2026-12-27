import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import * as library from '@markwylde/all-your-agents';
import AllYourAgents, { claudeCode } from '@markwylde/all-your-agents';
import {
	createClaudeFixtureDriver,
	createCodexFixtureDriver,
	createMemoryHarness,
} from '@markwylde/all-your-agents/testing';
import {
	validateAgentSessionReset,
	validateAgentSessionSnapshot,
} from '@terminay/extension-api';
import { createAgentExtensionHarness } from '@terminay/extension-api/testing';
import { createBuiltInAgentsExtension, HARNESSES } from '../dist/index.js';

const manifest = JSON.parse(
	await readFile(new URL('../package.json', import.meta.url), 'utf8'),
).terminay;
const SOURCE = 'com.terminay.builtin-agents/agents';
const REAL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** Every pid is alive; nothing watches process exit, so only the fixture closes sessions. */
const processes = {
	async info() {
		return { alive: true };
	},
	watch() {
		return 'unsupported';
	},
};

/** The declared harnesses, with Claude Code backed by the library's memory provider. */
function memoryHarnesses() {
	const memory = createMemoryHarness();
	const harnesses = HARNESSES.map((harness) =>
		harness.id === 'claude-code'
			? { ...harness, createProvider: () => memory.provider }
			: harness,
	);
	return { driver: memory.driver, harnesses };
}

async function start(
	t,
	{
		harnesses,
		enabledHarnesses = ['claude-code'],
		processWatchAvailable = () => true,
		caughtUp = true,
		createInstance,
	} = {},
) {
	const extension = createBuiltInAgentsExtension({
		source: {
			harnesses,
			instanceOptions: { processes, sqlite: false },
			processWatchAvailable,
			...(createInstance ? { createInstance } : {}),
		},
	});
	const harness = await createAgentExtensionHarness(extension, { manifest });
	t.after(() => harness.dispose());
	await harness.start(SOURCE, { enabledHarnesses });
	if (caughtUp)
		await harness.waitFor((h) => h.readiness()?.pending.length === 0);
	return harness;
}

// @covers built-in-extensions: Agent extension composition with the server host
test('registers one session source and six MCP install targets', async (t) => {
	const harness = await createAgentExtensionHarness(
		createBuiltInAgentsExtension(),
		{ manifest },
	);
	t.after(() => harness.dispose());
	assert.deepEqual(harness.registeredSourceIds(), [SOURCE]);
	assert.deepEqual(
		harness.registeredTargetIds(),
		['claude-code', 'codex', 'cursor', 'antigravity', 'grok', 'opencode'].map(
			(id) => `com.terminay.builtin-agents/${id}`,
		),
	);
});

// @covers built-in-extensions: Agent extension composition with the server host
test('the manifest declares exactly the runtime harnesses, and the MCP targets match the manifest', async (t) => {
	const declared = manifest.contributes.agentSessionSources[0].harnesses;
	assert.deepEqual(
		declared.map(({ id, displayName }) => ({ id, displayName })),
		HARNESSES.map(({ id, displayName }) => ({ id, displayName })),
	);
	const harness = await createAgentExtensionHarness(
		createBuiltInAgentsExtension(),
		{ manifest },
	);
	t.after(() => harness.dispose());
	assert.deepEqual(
		harness.registeredTargetIds(),
		manifest.contributes.mcpInstallTargets.map(({ id }) => id),
	);
});

test('the server passes OPENCODE_DB through to the extension', () => {
	assert.ok(
		manifest.contributes.agentSessionSources[0].environmentVariables.includes(
			'OPENCODE_DB',
		),
	);
});

// @covers builtin-agents-extension: Supported harnesses
test('each harness is backed by its own library provider', () => {
	assert.deepEqual(
		HARNESSES.map(({ id }) => id),
		['claude-code', 'codex', 'grok', 'oh-my-pi', 'antigravity', 'opencode'],
	);
	assert.deepEqual(
		Object.fromEntries(
			HARNESSES.filter(({ id }) => id !== 'opencode').map((harness) => [
				harness.id,
				harness.createProvider().id,
			]),
		),
		{
			'claude-code': 'claude-code',
			codex: 'codex-cli',
			grok: 'grok-build',
			'oh-my-pi': 'oh-my-pi',
			antigravity: 'antigravity-cli',
		},
	);
});

test('the OpenCode harness is backed by the library opencode provider', () => {
	const opencode = HARNESSES.find(({ id }) => id === 'opencode');
	assert.equal(opencode.displayName, 'OpenCode');
	assert.equal(opencode.createProvider().id, 'opencode');
});

/** Claude Code on the memory provider; every other harness on an idle fake. */
function quietHarnesses() {
	const { harnesses } = memoryHarnesses();
	return harnesses.map((harness) =>
		harness.id === 'claude-code'
			? harness
			: {
					...harness,
					createProvider: () => ({
						id: `fake-${harness.id}`,
						harness: harness.displayName,
						watch: () => () => {},
						async *list() {},
						async *inspect() {},
					}),
				},
	);
}

/**
 * A library whose instances carry fake terminal hints that record every call,
 * tagged with the instance's provider.
 */
function recordingTerminals({ failAttach = () => false } = {}) {
	const calls = [];
	const createInstance = (options) => {
		const instance = AllYourAgents(options);
		const provider = options.providers[0].id;
		instance.terminals = {
			attach(terminal) {
				if (failAttach(terminal)) throw new Error('attach failed');
				calls.push(['attach', provider, terminal]);
				return {
					osc(code, payload) {
						calls.push(['osc', provider, terminal.id, code, payload]);
					},
					close() {
						calls.push(['close', provider, terminal.id]);
					},
				};
			},
		};
		return instance;
	};
	return { calls, createInstance };
}

// @covers builtin-agents-extension: Terminal program status reaches the library
test('terminal program status reaches each library instance through its terminal handles', async (t) => {
	const harnesses = quietHarnesses();
	const { calls, createInstance } = recordingTerminals();
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'grok'],
		createInstance,
	});
	assert.equal(
		harness.terminalProgramStatusSubscriptions(SOURCE),
		2,
		'one subscription per library instance',
	);
	harness.terminalProgramStatus(
		{ terminal: 't-1', shellPid: 4242, payload: 'state=working:app=opencode' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{ terminal: 't-1', shellPid: 4242, payload: 'state=working:id=ses_1' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{ terminal: 't-2', payload: 'state=idle' },
		SOURCE,
	);
	harness.terminalProgramStatus({ terminal: 't-1', closed: true }, SOURCE);
	harness.terminalProgramStatus({ terminal: 't-9', closed: true }, SOURCE);
	harness.terminalProgramStatus(
		{ terminal: 't-1', shellPid: 5151, payload: 'state=idle' },
		SOURCE,
	);
	const memoryId = harnesses[0].createProvider().id;
	for (const provider of [memoryId, 'fake-grok'])
		assert.deepEqual(
			calls.filter((call) => call[1] === provider),
			[
				['attach', provider, { id: 't-1', pid: 4242 }],
				['osc', provider, 't-1', 7501, 'state=working:app=opencode'],
				['osc', provider, 't-1', 7501, 'state=working:id=ses_1'],
				['attach', provider, { id: 't-2' }],
				['osc', provider, 't-2', 7501, 'state=idle'],
				['close', provider, 't-1'],
				['attach', provider, { id: 't-1', pid: 5151 }],
				['osc', provider, 't-1', 7501, 'state=idle'],
			],
			provider,
		);
});

test('a library instance stops hearing terminals when its harness is switched off or the source stops', async (t) => {
	const harnesses = quietHarnesses();
	const { calls, createInstance } = recordingTerminals();
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'grok'],
		createInstance,
	});
	assert.equal(harness.terminalProgramStatusSubscriptions(SOURCE), 2);
	harness.setEnabledHarnesses(['claude-code'], SOURCE);
	await harness.waitFor(
		(h) => h.terminalProgramStatusSubscriptions(SOURCE) === 1,
	);
	harness.terminalProgramStatus(
		{ terminal: 't', payload: 'state=idle' },
		SOURCE,
	);
	assert.deepEqual(
		calls.filter((call) => call[0] === 'osc').map((call) => call[1]),
		[harnesses[0].createProvider().id],
	);
	harness.stop(SOURCE);
	assert.equal(harness.terminalProgramStatusSubscriptions(SOURCE), 0);
});

test('a terminal first seen without its shell pid is attached again once the pid is known', async (t) => {
	const harnesses = quietHarnesses();
	const { calls, createInstance } = recordingTerminals();
	const harness = await start(t, { harnesses, createInstance });
	harness.terminalProgramStatus(
		{ terminal: 't', payload: 'state=idle:app=opencode' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{ terminal: 't', shellPid: 77, payload: 'state=working:id=ses_1' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{ terminal: 't', shellPid: 77, payload: 'state=clear:id=ses_1' },
		SOURCE,
	);
	const provider = harnesses[0].createProvider().id;
	assert.deepEqual(calls, [
		['attach', provider, { id: 't' }],
		['osc', provider, 't', 7501, 'state=idle:app=opencode'],
		['attach', provider, { id: 't', pid: 77 }],
		['osc', provider, 't', 7501, 'state=working:id=ses_1'],
		['osc', provider, 't', 7501, 'state=clear:id=ses_1'],
	]);
});

// @covers built-in-extensions: Re-evaluation when an agent host becomes available
// @covers builtin-agents-extension: Terminal program status reaches the library
test('a harness switched on later receives the records terminals already reported', async (t) => {
	const harnesses = quietHarnesses();
	const { calls, createInstance } = recordingTerminals();
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code'],
		createInstance,
	});
	harness.terminalProgramStatus(
		{ terminal: 't', shellPid: 42, payload: 'state=idle:app=opencode' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{
			terminal: 't',
			shellPid: 42,
			payload: 'state=working:id=ses_1:app=opencode',
		},
		SOURCE,
	);
	harness.setEnabledHarnesses(['claude-code', 'grok'], SOURCE);
	await harness.waitFor(
		(h) => h.terminalProgramStatusSubscriptions(SOURCE) === 2,
	);
	assert.deepEqual(
		calls.filter((call) => call[1] === 'fake-grok'),
		[
			['attach', 'fake-grok', { id: 't', pid: 42 }],
			['osc', 'fake-grok', 't', 7501, 'state=idle:app=opencode'],
			['osc', 'fake-grok', 't', 7501, 'state=working:id=ses_1:app=opencode'],
		],
	);
});

test('a record the library refuses never stops the next one', async (t) => {
	const harnesses = quietHarnesses();
	const { calls, createInstance } = recordingTerminals({
		failAttach: ({ id }) => id === 'bad',
	});
	const harness = await start(t, { harnesses, createInstance });
	harness.terminalProgramStatus(
		{ terminal: 'bad', payload: 'state=idle' },
		SOURCE,
	);
	harness.terminalProgramStatus(
		{ terminal: 'good', payload: 'state=idle' },
		SOURCE,
	);
	assert.deepEqual(
		calls.map((call) => call[0]),
		['attach', 'osc'],
	);
});

test('a library without terminal hints is not subscribed', async (t) => {
	const harness = await start(t, {
		harnesses: quietHarnesses(),
		createInstance: (options) =>
			Object.defineProperty(AllYourAgents(options), 'terminals', {
				value: undefined,
			}),
	});
	assert.equal(harness.terminalProgramStatusSubscriptions(SOURCE), 0);
});

// @covers builtin-agents-extension: Supported harnesses
test('the library runs only the providers whose harness is switched on', async (t) => {
	const started = [];
	const recording = HARNESSES.map((harness) => ({
		...harness,
		createProvider: () => {
			started.push(harness.id);
			return {
				id: harness.id,
				harness: harness.displayName,
				watch: () => () => {},
				async *list() {},
				async *inspect() {},
			};
		},
	}));
	const harness = await start(t, {
		harnesses: recording,
		enabledHarnesses: ['claude-code'],
	});
	assert.deepEqual(started, ['claude-code']);

	started.length = 0;
	harness.setEnabledHarnesses(['claude-code', 'antigravity']);
	await harness.waitFor(() => started.includes('antigravity'));
	// Claude Code keeps running; only the harness switched on is launched.
	assert.deepEqual(started, ['antigravity']);
});

// @covers built-in-extensions: Re-evaluation when an agent host becomes available
// @covers builtin-agents-extension: Library sessions map to bounded snapshots
test('catch-up is published when its harness is ready, after one empty reset', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	await driver.createLiveSession({
		id: 'a',
		pid: 101,
		cwd: '/work/app',
		status: 'busy',
		title: 'Fix tests',
	});
	await driver.createLiveSession({
		id: 'b',
		pid: 102,
		cwd: '/work/app/pkg',
		status: 'waiting',
	});
	await driver.createLiveSession({ id: 'c', pid: 103, cwd: '/work/other' });
	const harness = await start(t, { harnesses });

	const resets = harness
		.publications()
		.filter((publication) => publication.kind === 'reset');
	assert.equal(resets.length, 1);
	assert.deepEqual(resets[0].sessions, []);
	assert.deepEqual(
		harness
			.sessions()
			.map((session) => [
				session.id,
				session.harness,
				session.pid,
				session.cwd,
				session.status,
			])
			.sort(),
		[
			['a', 'claude-code', 101, '/work/app', 'running'],
			['b', 'claude-code', 102, '/work/app/pkg', 'waiting'],
			['c', 'claude-code', 103, '/work/other', 'idle'],
		],
	);
	assert.equal(
		harness.sessions().find((session) => session.id === 'a').title,
		'Fix tests',
	);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Library sessions map to bounded snapshots
test('live changes are upserts and a closed session is removed', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	const harness = await start(t, { harnesses });

	await driver.createLiveSession({
		id: 'live',
		pid: 201,
		cwd: '/work/app',
		status: 'busy',
	});
	await harness.waitFor((h) =>
		h
			.sessions()
			.some((session) => session.id === 'live' && session.status === 'running'),
	);

	await driver.rewriteStatus('live', 'waiting');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'waiting');

	await driver.runTurnWithTool('live');
	await harness.waitFor((h) => h.sessions()[0]?.lastTurn === 'completed');
	assert.equal(typeof harness.sessions()[0].lastTurnEndedAt, 'number');

	await driver.failTurn('live');
	await harness.waitFor((h) => h.sessions()[0]?.lastTurn === 'failed');
	assert.equal(harness.sessions()[0].error, 'api');

	await driver.remove('live');
	await harness.waitFor((h) => h.sessions().length === 0);
	assert.deepEqual(harness.publications().at(-1), {
		kind: 'remove',
		sourceId: SOURCE,
		sessionId: 'live',
	});
	harness.assertConformant();
});

// @covers agent-status-and-sidebar: Machine-wide session sources
// @covers builtin-agents-extension: Library sessions map to bounded snapshots
test('a session without a pid or an absolute cwd is never published', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	const harness = await start(t, { harnesses });

	await driver.createLiveSession({ id: 'no-cwd', pid: 301 });
	await driver.createLiveSession({
		id: 'history',
		pid: undefined,
		cwd: '/work/app',
	});
	await driver.createLiveSession({ id: 'ok', pid: 302, cwd: '/work/app' });
	await harness.waitFor((h) =>
		h.sessions().some((session) => session.id === 'ok'),
	);
	assert.deepEqual(
		harness.sessions().map((session) => session.id),
		['ok'],
	);

	// Once its cwd is known, the session appears.
	await driver.updateMetadata('no-cwd', { cwd: '/work/app' });
	await harness.waitFor((h) =>
		h.sessions().some((session) => session.id === 'no-cwd'),
	);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Library sessions map to bounded snapshots
test('a background shell wait is reported as running, not as waiting on the user', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	const harness = await start(t, { harnesses });

	await driver.createLiveSession({
		id: 'live',
		pid: 251,
		cwd: '/work/app',
		status: 'waiting',
	});
	await harness.waitFor((h) => h.sessions()[0]?.status === 'waiting');

	await driver.startBackgroundWait('live');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'running');
	assert.equal(harness.sessions()[0].waitingFor, undefined);

	await driver.endBackgroundWait('live');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'idle');
	harness.assertConformant();
});

/**
 * The memory provider reports its background wait as `shell`; this wrapper
 * rewrites that word, as the Antigravity provider reports `task`, `subagent`
 * or a request for the user.
 */
function harnessesReportingWaitAs(waitingFor) {
	const memory = createMemoryHarness();
	const provider = {
		...memory.provider,
		watch(ctx) {
			const relay = Object.create(ctx);
			relay.emit = (event, payload) =>
				ctx.emit(
					event,
					event === 'session:status' && payload?.waitingFor === 'shell'
						? { ...payload, waitingFor }
						: payload,
				);
			return memory.provider.watch(relay);
		},
	};
	const harnesses = HARNESSES.map((harness) =>
		harness.id === 'antigravity'
			? { ...harness, createProvider: () => provider }
			: harness,
	);
	return { driver: memory.driver, harnesses };
}

for (const waitingFor of ['task', 'subagent']) {
	test(`a background ${waitingFor} wait is reported as running, not as waiting on the user`, async (t) => {
		const { driver, harnesses } = harnessesReportingWaitAs(waitingFor);
		const harness = await start(t, {
			harnesses,
			enabledHarnesses: ['antigravity'],
		});
		await driver.createLiveSession({ id: 'live', pid: 261, cwd: '/work/app' });
		await harness.waitFor((h) => h.sessions()[0]?.status === 'idle');

		await driver.startBackgroundWait('live');
		await harness.waitFor((h) => h.sessions()[0]?.status === 'running');
		assert.equal(harness.sessions()[0].harness, 'antigravity');
		assert.equal(harness.sessions()[0].waitingFor, undefined);

		await driver.endBackgroundWait('live');
		await harness.waitFor((h) => h.sessions()[0]?.status === 'idle');
		harness.assertConformant();
	});
}

test('a wait for the user to approve stays waiting with its reason', async (t) => {
	const { driver, harnesses } = harnessesReportingWaitAs('approval');
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['antigravity'],
	});
	await driver.createLiveSession({ id: 'live', pid: 271, cwd: '/work/app' });
	await harness.waitFor((h) => h.sessions()[0]?.status === 'idle');

	await driver.startBackgroundWait('live');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'waiting');
	assert.equal(harness.sessions()[0].harness, 'antigravity');
	assert.equal(harness.sessions()[0].waitingFor, 'approval');
	harness.assertConformant();
});

test('subagents are reported with their status', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	await driver.createLiveSession({
		id: 'parent',
		pid: 401,
		cwd: '/work/app',
		status: 'busy',
	});
	const harness = await start(t, { harnesses });

	const { subagentId } = await driver.launchForegroundSubagent('parent');
	await harness.waitFor(
		(h) => h.sessions()[0]?.subagents?.[0]?.status === 'running',
	);
	assert.deepEqual(harness.sessions()[0].subagents, [
		{ id: subagentId, type: 'Explore', status: 'running' },
	]);

	await driver.finishForegroundSubagent('parent', subagentId);
	await harness.waitFor(
		(h) => h.sessions()[0]?.subagents?.[0]?.status === 'completed',
	);
	harness.assertConformant();
});

// @covers built-in-extensions: Built-in extension acceptance outcomes
// @covers built-in-extensions: Disabling an agent extension is scoped to that extension
// @covers builtin-agents-extension: Supported harnesses
test('switching a harness off clears its sessions and switching it on reports them again', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	await driver.createLiveSession({ id: 'kept', pid: 501, cwd: '/work/app' });
	const harness = await start(t, { harnesses });
	assert.equal(harness.sessions().length, 1);

	harness.setEnabledHarnesses([]);
	await harness.waitFor((h) => h.sessions().length === 0);

	harness.setEnabledHarnesses(['claude-code']);
	await harness.waitFor((h) =>
		h.sessions().some((session) => session.id === 'kept'),
	);
	harness.assertConformant();
});

// @covers built-in-extensions: Disabling an agent extension is scoped to that extension
test('stopping the source stops publishing', async (t) => {
	const { driver, harnesses } = memoryHarnesses();
	const harness = await start(t, { harnesses });
	harness.stop();
	const count = harness.publications().length;
	await driver.createLiveSession({ id: 'late', pid: 601, cwd: '/work/app' });
	// Stopping aborts the source's signal before it returns, and both the source
	// and the host's publisher refuse anything once it is aborted, so there is
	// no later moment at which the count could move.
	assert.equal(harness.publications().length, count);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Process-exit detection
test('degraded process-exit detection and provider failures are typed diagnostics', async (t) => {
	const failing = {
		...HARNESSES[0],
		createProvider: () => ({
			id: 'claude-code',
			harness: 'ClaudeCode',
			watch() {
				throw new Error('/Users/someone/.claude is secret');
			},
			async *list() {},
			async *inspect() {},
		}),
	};
	const harness = await start(t, {
		harnesses: [failing],
		processWatchAvailable: () => false,
	});
	await harness.waitFor((h) =>
		h.diagnostics().some((diagnostic) => diagnostic.code === 'provider-error'),
	);
	assert.deepEqual(
		harness
			.diagnostics()
			.map((diagnostic) => diagnostic.code)
			.sort(),
		['process-watch-degraded', 'provider-error'],
	);
	assert.doesNotMatch(JSON.stringify(harness.diagnostics()), /secret|\/Users/u);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Large live Codex journals
test('Codex catches up in chunks and still publishes the next completion', async (t) => {
	const home = await mkdtemp(join(tmpdir(), 'builtin-agents-codex-'));
	t.after(() => rm(home, { recursive: true, force: true }));
	const driver = createCodexFixtureDriver(home);
	await driver.createLiveSession({ id: REAL_ID, pid: 7001, status: 'idle' });
	await driver.addJournal(REAL_ID, [
		{
			type: 'response_item',
			payload: {
				type: 'message',
				role: 'assistant',
				content: 'x'.repeat(2 * 1024 * 1024),
			},
		},
	]);
	await driver.rewriteStatus(REAL_ID, 'busy');

	// Enforce a small read ceiling instead of writing half a gigabyte in CI.
	const fs = library.createLocalFs();
	const read = fs.readRange.bind(fs);
	fs.readRange = (path, start, end) => {
		assert.ok(end - start <= 1024 * 1024, 'unbounded journal read');
		return read(path, start, end);
	};
	const harness = await start(t, {
		harnesses: [
			{
				id: 'codex',
				displayName: 'Codex',
				createProvider: () => library.codexCli({ home }),
			},
		],
		enabledHarnesses: ['codex'],
		createInstance: (options) =>
			AllYourAgents({ ...options, fs, processes: driver.processes }),
	});
	assert.equal(harness.sessions()[0]?.status, 'running');
	await driver.rewriteStatus(REAL_ID, 'idle');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'idle', 5000);
	assert.deepEqual(harness.diagnostics(), []);
	harness.assertConformant();
});

test('the real Claude Code provider reads a live session from its home', async (t) => {
	const home = await mkdtemp(join(tmpdir(), 'builtin-agents-claude-'));
	t.after(() => rm(home, { recursive: true, force: true }));
	const driver = createClaudeFixtureDriver(home);
	await driver.createLiveSession({
		id: REAL_ID,
		pid: 7001,
		cwd: '/work/app',
		status: 'busy',
		title: 'Ship it',
	});
	const harnesses = HARNESSES.map((harness) =>
		harness.id === 'claude-code'
			? { ...harness, createProvider: () => claudeCode({ home }) }
			: harness,
	);
	const harness = await start(t, { harnesses });
	await harness.waitFor((h) =>
		h.sessions().some((session) => session.id === REAL_ID),
	);
	const [session] = harness.sessions();
	assert.equal(session.harness, 'claude-code');
	assert.equal(session.status, 'running');
	assert.equal(session.cwd, '/work/app');

	await driver.rewriteStatus(REAL_ID, 'idle');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'idle');
	await driver.remove(REAL_ID);
	await harness.waitFor((h) => h.sessions().length === 0);
	harness.assertConformant();
});

/**
 * The memory provider stamps every row `provider: 'memory'`. A second one is
 * renamed on the way out so the library can tell the two apart.
 */
function renamedProvider(provider, id, onWatch = () => {}) {
	const rename = (value) =>
		value && typeof value === 'object' && value.provider === 'memory'
			? { ...value, provider: id }
			: value;
	const context = (ctx) =>
		new Proxy(ctx, {
			get(target, key) {
				if (key === 'emit')
					return (verb, payload) => target.emit(verb, rename(payload));
				const value = target[key];
				return typeof value === 'function' ? value.bind(target) : value;
			},
		});
	return {
		...provider,
		id,
		watch: (ctx) => {
			const stop = provider.watch(context(ctx));
			onWatch();
			return stop;
		},
		async *list(ctx, ...rest) {
			for await (const row of provider.list(context(ctx), ...rest))
				yield rename(row);
		},
		inspect: (ctx, ...rest) => provider.inspect(context(ctx), ...rest),
		revalidate: (ctx, ...rest) => provider.revalidate(context(ctx), ...rest),
		subagents: (ctx, ...rest) => provider.subagents(context(ctx), ...rest),
	};
}

/** Claude Code and Antigravity, each backed by its own memory provider. */
function twoMemoryHarnesses({ onAgyWatch } = {}) {
	const claude = createMemoryHarness();
	const agy = createMemoryHarness();
	const agyProvider = renamedProvider(
		agy.provider,
		'memory-antigravity',
		onAgyWatch && (() => onAgyWatch(agy.driver)),
	);
	const harnesses = HARNESSES.map((harness) => {
		if (harness.id === 'claude-code')
			return { ...harness, createProvider: () => claude.provider };
		if (harness.id === 'antigravity')
			return { ...harness, createProvider: () => agyProvider };
		return harness;
	});
	return { claude: claude.driver, agy: agy.driver, harnesses };
}

/** Run `fn` while the library's clock reads `at`. */
async function at(t, value, fn) {
	const mock = t.mock.method(Date, 'now', () => value);
	try {
		await fn();
	} finally {
		mock.mock.restore();
	}
}

// agy records turn end times with sub-millisecond precision.
const AGY_ENDED_AT = 1795772970190.7083;

// @covers builtin-agents-extension: Harnesses become live independently
test('with Claude Code and Antigravity live, every publication stays valid through a fractional turn end', async (t) => {
	const { claude, agy, harnesses } = twoMemoryHarnesses();
	await claude.createLiveSession({ id: 'claude', pid: 601, cwd: '/work/app' });
	await agy.createLiveSession({ id: 'agy', pid: 602, cwd: '/work/app' });
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'antigravity'],
	});
	assert.deepEqual(
		harness
			.sessions()
			.map((session) => [session.id, session.harness])
			.sort(),
		[
			['agy', 'antigravity'],
			['claude', 'claude-code'],
		],
	);

	// The memory fixture only reports turns while it is watched, so the
	// fractional end arrives as a live upsert beside the Claude Code session.
	await claude.runTurnWithTool('claude');
	await at(t, AGY_ENDED_AT, () => agy.runTurnWithTool('agy'));
	await harness.waitFor((h) =>
		h.sessions().every((session) => session.lastTurn === 'completed'),
	);
	const published = harness.sessions().find((session) => session.id === 'agy');
	assert.equal(published.lastTurnEndedAt, 1795772970190);
	assert.equal(validateAgentSessionReset(harness.sessions()).ok, true);
	for (const publication of harness.publications()) {
		if (publication.kind === 'reset')
			assert.equal(validateAgentSessionReset(publication.sessions).ok, true);
		if (publication.kind === 'upsert')
			assert.equal(validateAgentSessionSnapshot(publication.session).ok, true);
	}
	harness.assertConformant();
});

test('a fractional turn end time reported during catch-up is floored', async (t) => {
	// The turn ends while the library is catching up, before `ready`, so it is
	// part of what its harness publishes on becoming ready.
	const { claude, agy, harnesses } = twoMemoryHarnesses({
		onAgyWatch: (driver) => {
			const mock = t.mock.method(Date, 'now', () => AGY_ENDED_AT);
			try {
				driver.runTurnWithTool('agy');
			} finally {
				mock.mock.restore();
			}
		},
	});
	await claude.createLiveSession({ id: 'claude', pid: 611, cwd: '/work/app' });
	await agy.createLiveSession({ id: 'agy', pid: 612, cwd: '/work/app' });
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'antigravity'],
	});

	const sessions = harness.sessions();
	assert.deepEqual(
		sessions.map((session) => [session.id, session.harness]).sort(),
		[
			['agy', 'antigravity'],
			['claude', 'claude-code'],
		],
	);
	const published = sessions.find((session) => session.id === 'agy');
	assert.equal(published.lastTurn, 'completed');
	assert.equal(published.lastTurnEndedAt, 1795772970190);
	assert.equal(validateAgentSessionReset(sessions).ok, true);
	harness.assertConformant();
});

test('a fractional turn end time in a live upsert is floored', async (t) => {
	const { agy, harnesses } = twoMemoryHarnesses();
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['antigravity'],
	});
	await agy.createLiveSession({ id: 'agy', pid: 603, cwd: '/work/app' });
	await at(t, AGY_ENDED_AT, () => agy.runTurnWithTool('agy'));
	await harness.waitFor((h) => h.sessions()[0]?.lastTurn === 'completed');

	const published = harness.sessions()[0];
	assert.equal(published.lastTurnEndedAt, 1795772970190);
	assert.equal(validateAgentSessionSnapshot(published).ok, true);
	harness.assertConformant();
});

test('an unusable turn end time is omitted; a whole one is unchanged', async (t) => {
	const cases = [
		[Number.NaN, undefined],
		[Number.POSITIVE_INFINITY, undefined],
		[Number.NEGATIVE_INFINITY, undefined],
		[-1, undefined],
		[Number.MAX_SAFE_INTEGER + 2, undefined],
		[1_795_772_970_190, 1_795_772_970_190],
	];
	for (const [endedAt, expected] of cases) {
		const { driver, harnesses } = memoryHarnesses();
		const harness = await start(t, { harnesses });
		await driver.createLiveSession({ id: 's', pid: 604, cwd: '/work/app' });
		await at(t, endedAt, () => driver.runTurnWithTool('s'));
		await harness.waitFor((h) => h.sessions()[0]?.lastTurn === 'completed');
		const published = harness.sessions()[0];
		assert.equal(published.lastTurnEndedAt, expected, `end time ${endedAt}`);
		assert.equal(
			Object.hasOwn(published, 'lastTurnEndedAt'),
			expected !== undefined,
		);
		harness.assertConformant();
	}

	// A session whose turn never ended carries no end time.
	const { driver, harnesses } = memoryHarnesses();
	const harness = await start(t, { harnesses });
	await driver.createLiveSession({ id: 'fresh', pid: 605, cwd: '/work/app' });
	await harness.waitFor((h) => h.sessions().length === 1);
	assert.equal(Object.hasOwn(harness.sessions()[0], 'lastTurnEndedAt'), false);
});

/** A harness whose provider hangs until told otherwise. */
function controlled(id) {
	const launches = [];
	return {
		launches,
		definition: {
			...HARNESSES.find((harness) => harness.id === id),
			createProvider: () => {
				const memory = createMemoryHarness();
				const launch = { driver: memory.driver, stops: 0 };
				const held = new Promise((resolve, reject) => {
					launch.ready = resolve;
					launch.fail = reject;
				});
				launches.push(launch);
				return {
					...memory.provider,
					async watch(ctx) {
						launch.reportError = ctx.reportError;
						await held;
						const stop = await memory.provider.watch(ctx);
						return async () => {
							launch.stops += 1;
							await stop();
						};
					},
				};
			},
		},
	};
}

function withControlled(...ids) {
	const { driver, harnesses } = memoryHarnesses();
	const held = Object.fromEntries(ids.map((id) => [id, controlled(id)]));
	return {
		driver,
		held,
		harnesses: harnesses.map(
			(harness) => held[harness.id]?.definition ?? harness,
		),
	};
}
const turns = async () => {
	for (let turn = 0; turn < 50; turn += 1)
		await new Promise((resolve) => setImmediate(resolve));
};

// @covers builtin-agents-extension: Harnesses become live independently
test('a hung harness never holds up start or another harness', async (t) => {
	const { driver, held, harnesses } = withControlled('antigravity');
	await driver.createLiveSession({ id: 'a', pid: 801, cwd: '/work/app' });
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'antigravity'],
		caughtUp: false,
	});
	await harness.waitFor((h) => h.sessions().length === 1);
	assert.deepEqual(harness.readiness(), {
		pending: ['antigravity'],
		failed: [],
	});
	// Later changes flow too.
	await driver.rewriteStatus('a', 'busy');
	await harness.waitFor((h) => h.sessions()[0]?.status === 'running');
	held.antigravity.launches[0].ready();
	await harness.waitFor((h) => h.readiness().pending.length === 0);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Harnesses become live independently
test('a harness that fails to start is reported and relaunched alone', async (t) => {
	const { driver, held, harnesses } = withControlled('grok');
	await driver.createLiveSession({ id: 'a', pid: 811, cwd: '/work/app' });
	const enabled = ['claude-code', 'grok'];
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: enabled,
		caughtUp: false,
	});
	held.grok.launches[0].fail(new Error('/secret/path'));
	await harness.waitFor((h) => h.readiness().failed.includes('grok'));
	assert.deepEqual(harness.readiness(), { pending: [], failed: ['grok'] });
	assert.equal(harness.sessions().length, 1);
	assert.doesNotMatch(JSON.stringify(harness.diagnostics()), /secret/u);

	const before = harness.publications().length;
	harness.setEnabledHarnesses(enabled);
	await harness.waitFor((h) => h.readiness().pending.includes('grok'));
	await turns();
	assert.equal(held.grok.launches.length, 2);
	held.grok.launches[1].ready();
	await harness.waitFor((h) => h.readiness().pending.length === 0);
	assert.deepEqual(harness.readiness(), { pending: [], failed: [] });
	assert.equal(harness.publications().length, before, 'Claude Code untouched');
	harness.assertConformant();
});

// @covers builtin-agents-extension: Harnesses become live independently
test('the enabled set delivered again does not restart what is running', async (t) => {
	const { held, harnesses } = withControlled('antigravity');
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['antigravity'],
		caughtUp: false,
	});
	harness.setEnabledHarnesses(['antigravity']);
	harness.setEnabledHarnesses(['antigravity']);
	await turns();
	assert.equal(held.antigravity.launches.length, 1);
});

// @covers builtin-agents-extension: Harnesses become live independently
test('restarting during a hung start is immediate and never doubles the hung harness', async (t) => {
	const { driver, held, harnesses } = withControlled('antigravity');
	await driver.createLiveSession({ id: 'a', pid: 821, cwd: '/work/app' });
	const enabledHarnesses = ['claude-code', 'antigravity'];
	const harness = await start(t, {
		harnesses,
		enabledHarnesses,
		caughtUp: false,
	});
	await harness.waitFor((h) => h.sessions().length === 1);
	for (let restart = 0; restart < 3; restart += 1) {
		harness.stop();
		await harness.start(SOURCE, { enabledHarnesses });
		await harness.waitFor((h) => h.sessions().length === 1);
	}
	await turns();
	assert.equal(held.antigravity.launches.length, 1, 'only one in flight');
	held.antigravity.launches[0].ready();
	for (let turn = 0; held.antigravity.launches.length < 2; turn += 1) {
		assert.ok(turn < 1_000, 'the next instance starts once the first stops');
		await turns();
	}
	assert.equal(held.antigravity.launches[0].stops, 1);
	held.antigravity.launches[1].ready();
	await harness.waitFor((h) => h.readiness().pending.length === 0);
	await turns();
	assert.equal(held.antigravity.launches.length, 2);
	harness.assertConformant();
});

test('a session that closes during catch-up is never published', async (t) => {
	const { held, harnesses } = withControlled('grok');
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['grok'],
		caughtUp: false,
	});
	const [launch] = held.grok.launches;
	await launch.driver.createLiveSession({ id: 'x', pid: 831, cwd: '/work' });
	await launch.driver.remove('x');
	launch.ready();
	await harness.waitFor((h) => h.readiness().pending.length === 0);
	assert.equal(
		harness.publications().filter(({ kind }) => kind !== 'reset').length,
		0,
	);
});

// @covers builtin-agents-extension: Harnesses become live independently
test('a harness switched off while hung is not pending and publishes nothing later', async (t) => {
	const { held, harnesses } = withControlled('antigravity');
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['claude-code', 'antigravity'],
		caughtUp: false,
	});
	const [launch] = held.antigravity.launches;
	await launch.driver.createLiveSession({ id: 'x', pid: 841, cwd: '/work' });
	harness.setEnabledHarnesses(['claude-code']);
	assert.deepEqual(harness.readiness().pending.includes('antigravity'), false);
	launch.ready();
	await turns();
	assert.equal(harness.sessions().length, 0);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Harnesses become live independently
test('a provider error while live is a diagnostic and the harness stays live', async (t) => {
	const { held, harnesses } = withControlled('grok');
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['grok'],
		caughtUp: false,
	});
	const [launch] = held.grok.launches;
	await launch.driver.createLiveSession({ id: 'x', pid: 841, cwd: '/work' });
	launch.ready();
	await harness.waitFor((h) => h.sessions().length === 1);
	launch.reportError(new Error('/secret/path'));
	await harness.waitFor((h) =>
		h.diagnostics().some(({ code }) => code === 'provider-error'),
	);
	await turns();
	assert.deepEqual(harness.readiness(), { pending: [], failed: [] });
	assert.equal(harness.sessions().length, 1);
	assert.equal(held.grok.launches.length, 1);
	assert.doesNotMatch(JSON.stringify(harness.diagnostics()), /secret/u);
	harness.assertConformant();
});

// @covers builtin-agents-extension: Supported harnesses
test('an OpenCode session named in a terminal is published with its TUI pid', async (t) => {
	const { createOpenCodeFixtureDriver } = await import(
		'@markwylde/all-your-agents/testing'
	);
	const dataDir = await mkdtemp(join(tmpdir(), 'terminay-opencode-'));
	t.after(() => rm(dataDir, { recursive: true, force: true }));
	const driver = createOpenCodeFixtureDriver({ dataDir });
	await driver.init();
	const id = await driver.createSession({ cwd: '/work/app', title: 'Fix it' });
	driver.processes.tui(7001, '/dev/pts/7', 7000);
	const harnesses = HARNESSES.map((harness) =>
		harness.id === 'opencode'
			? { ...harness, createProvider: () => library.opencode({ dataDir }) }
			: harness,
	);
	const harness = await start(t, {
		harnesses,
		enabledHarnesses: ['opencode'],
		createInstance: (options) =>
			AllYourAgents({
				...options,
				sqlite: undefined,
				processes: driver.processes,
			}),
	});
	const payloads = driver.payloads(id);
	await driver.startTurn(id, 'go');
	for (const payload of [payloads.rootWorking, payloads.working])
		harness.terminalProgramStatus(
			{ terminal: 't-1', shellPid: 7000, payload },
			SOURCE,
		);
	await harness.waitFor((h) => h.sessions().some((s) => s.id === id));
	const session = harness.sessions().find((s) => s.id === id);
	assert.equal(session.harness, 'opencode');
	assert.equal(session.pid, 7001);
	assert.equal(session.cwd, '/work/app');

	await driver.reply(id, 'done');
	await driver.endTurn(id);
	harness.terminalProgramStatus(
		{ terminal: 't-1', shellPid: 7000, payload: payloads.cleared },
		SOURCE,
	);
	await harness.waitFor(
		(h) => h.sessions().find((s) => s.id === id)?.status === 'idle',
	);

	harness.terminalProgramStatus({ terminal: 't-1', closed: true }, SOURCE);
	await harness.waitFor((h) => !h.sessions().some((s) => s.id === id));
});
