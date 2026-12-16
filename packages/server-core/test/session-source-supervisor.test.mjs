import assert from 'node:assert/strict';
import test from 'node:test';
import {
	AgentStatusService,
	agentHarnessSwitchesFromSettings,
	agentIntegrationEnabledFromSettings,
	ProjectAgentScope,
	SessionSourceBridge,
	SessionSourceSupervisor,
	TerminalActivityService,
	TerminalProgramStatusRelay,
} from '../dist/index.js';

const sourceId = 'com.terminay.builtin-agents/agents';
const contribution = {
	id: sourceId,
	displayName: 'Built-in Agents',
	harnesses: [
		{ id: 'claude-code', displayName: 'Claude Code' },
		{ id: 'grok', displayName: 'Grok' },
	],
};

function fakeHosts() {
	const listeners = new Set();
	const calls = [];
	let contributions = [];
	return {
		calls,
		publish(next) {
			contributions = next;
			for (const listener of listeners) listener();
		},
		onContributionsChanged(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		sessionSourceContributions: () => contributions,
		async startSessionSource(id, enabled) {
			calls.push(['start', id, [...enabled]]);
		},
		async stopSessionSource(id) {
			calls.push(['stop', id]);
		},
		async setSessionSourceHarnesses(id, enabled) {
			calls.push(['harnesses', id, [...enabled]]);
		},
	};
}

async function fixture(switches = {}) {
	const activity = new TerminalActivityService({ serverId: 's' });
	const agents = new AgentStatusService({ activity });
	await agents.start();
	const scope = new ProjectAgentScope({
		resolveWorktrees: async () => undefined,
	});
	const bridge = new SessionSourceBridge({ agents, scope });
	const supervisor = new SessionSourceSupervisor({
		bridge,
		agents,
		harnessSwitches: switches,
	});
	const hosts = fakeHosts();
	supervisor.attach(hosts);
	return { agents, bridge, supervisor, hosts };
}

test('a registered source starts with only the harnesses switched on', async () => {
	const { supervisor, hosts, bridge } = await fixture({
		[`${sourceId}/grok`]: false,
	});
	hosts.publish([{ extensionId: 'com.terminay.builtin-agents', contribution }]);
	await supervisor.reconcile();
	assert.deepEqual(hosts.calls, [['start', sourceId, ['claude-code']]]);
	assert.equal(bridge.hasSource(sourceId), true);
});

// @covers extension-platform: Harness switches for session sources
test('switching a harness re-scopes the running source without restarting it', async () => {
	const { supervisor, hosts } = await fixture();
	hosts.publish([{ extensionId: 'com.terminay.builtin-agents', contribution }]);
	await supervisor.reconcile();
	supervisor.setHarnessSwitches({ [`${sourceId}/claude-code`]: false });
	await supervisor.reconcile();
	assert.deepEqual(hosts.calls, [
		['start', sourceId, ['claude-code', 'grok']],
		['harnesses', sourceId, ['grok']],
	]);
});

// @covers agent-status-and-sidebar: Agent status setting
test('agent status off stops every source; on starts them again', async () => {
	const { supervisor, hosts, agents, bridge } = await fixture();
	hosts.publish([{ extensionId: 'com.terminay.builtin-agents', contribution }]);
	await supervisor.reconcile();
	agents.setIntegrationEnabled(false);
	await supervisor.reconcile();
	assert.equal(bridge.hasSource(sourceId), false);
	agents.setIntegrationEnabled(true);
	await supervisor.reconcile();
	assert.deepEqual(
		hosts.calls.map(([kind]) => kind),
		['start', 'stop', 'start'],
	);
});

test('a source whose extension stops is forgotten and restarts when it returns', async () => {
	const { supervisor, hosts, bridge } = await fixture();
	hosts.publish([{ extensionId: 'com.terminay.builtin-agents', contribution }]);
	await supervisor.reconcile();
	supervisor.sourceStopped({
		extensionId: 'com.terminay.builtin-agents',
		sourceId,
	});
	assert.equal(bridge.hasSource(sourceId), false);
	hosts.publish([]);
	hosts.publish([{ extensionId: 'com.terminay.builtin-agents', contribution }]);
	await supervisor.reconcile();
	assert.deepEqual(
		hosts.calls.map(([kind]) => kind),
		['start', 'start'],
	);
});

test('settings helpers read the agent switches defensively', () => {
	assert.equal(agentIntegrationEnabledFromSettings({}), true);
	assert.equal(
		agentIntegrationEnabledFromSettings({
			agentIntegration: { enabled: false },
		}),
		false,
	);
	assert.deepEqual(
		agentHarnessSwitchesFromSettings({
			agentIntegration: { harnesses: { a: false, b: 'no' } },
		}),
		{ a: false },
	);
	assert.deepEqual(agentHarnessSwitchesFromSettings(null), {});
});

/** Let every already-queued promise callback run; no wall clock involved. */
async function drain() {
	for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
}

/** Timers that fire only when a test says so. */
function fakeTimers() {
	let next = 0;
	const pending = new Map();
	const delays = [];
	return {
		pending,
		delays,
		setTimeout(handler, milliseconds) {
			next += 1;
			pending.set(next, handler);
			delays.push(milliseconds);
			return next;
		},
		clearTimeout(handle) {
			pending.delete(handle);
		},
		async fire() {
			const [handle, handler] = [...pending][0];
			pending.delete(handle);
			handler();
			await drain();
		},
	};
}

const owner = 'com.terminay.builtin-agents';
async function recovery({ start, switches } = {}) {
	const activity = new TerminalActivityService({ serverId: 's' });
	const agents = new AgentStatusService({ activity });
	await agents.start();
	const bridge = new SessionSourceBridge({
		agents,
		scope: new ProjectAgentScope({ resolveWorktrees: async () => undefined }),
	});
	const timers = fakeTimers();
	const settled = [];
	const supervisor = new SessionSourceSupervisor({
		bridge,
		agents,
		harnessSwitches: switches ?? {},
		setTimeout: timers.setTimeout,
		clearTimeout: timers.clearTimeout,
		onSettledChange: (value) => settled.push(value),
	});
	const hosts = fakeHosts();
	let attempts = 0;
	hosts.startSessionSource = async (id, enabled) => {
		hosts.calls.push(['start', id, [...enabled]]);
		attempts += 1;
		await start?.(attempts);
	};
	hosts.expected = [];
	hosts.expectedSessionSources = () => hosts.expected;
	const stateListeners = new Set();
	hosts.onHostStateChanged = (listener) => {
		stateListeners.add(listener);
		return () => stateListeners.delete(listener);
	};
	hosts.stateChanged = (status) => {
		for (const listener of stateListeners) listener(status);
	};
	supervisor.attach(hosts);
	const publish = async () => {
		hosts.expected = [{ extensionId: owner, sourceId }];
		hosts.publish([{ extensionId: owner, contribution }]);
		await drain();
	};
	const kinds = () => hosts.calls.map(([kind]) => kind);
	const ready = (report) =>
		supervisor.readiness({ extensionId: owner, sourceId, ...report });
	return { agents, bridge, supervisor, hosts, timers, settled, publish, kinds, ready };
}
const failing = (until) => (attempt) => {
	if (attempt <= until) throw new Error(`start ${attempt} timed out`);
};

// @covers extension-platform: Session source start is retried
test('a failed start is stopped, then retried until it is live', async () => {
	const f = await recovery({ start: failing(1) });
	await f.publish();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'reconnecting');
	assert.deepEqual(f.timers.delays, [1_000]);
	await f.timers.fire();
	assert.deepEqual(f.kinds(), ['start', 'stop', 'start']);
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
	assert.equal(f.bridge.hasSource(sourceId), true);
	assert.equal(f.settled.at(-1), true);
	assert.equal(f.timers.pending.size, 0);
});

// @covers extension-platform: Session source start is retried
test('a teardown that never finishes does not hold up the retry', async () => {
	const f = await recovery({ start: failing(1) });
	f.hosts.stopSessionSource = () => new Promise(() => {});
	await f.publish();
	await f.timers.fire();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
});

// @covers extension-platform: Session source start is retried
test('retry delays double to 60 seconds and end after 20 retries', async () => {
	const f = await recovery({ start: failing(Number.POSITIVE_INFINITY) });
	await f.publish();
	for (let retry = 0; retry < 20; retry += 1) await f.timers.fire();
	assert.deepEqual(
		f.timers.delays.slice(0, 8),
		[1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000],
	);
	assert.equal(f.timers.delays.length, 20);
	assert.equal(f.timers.pending.size, 0);
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'reconnecting');
	assert.equal(f.settled.at(-1), false);

	// A fresh host start tries again, from the shortest delay.
	f.hosts.publish([]);
	await drain();
	await f.publish();
	assert.equal(f.timers.delays.at(-1), 1_000);
	assert.equal(f.timers.pending.size, 1);
});

// @covers extension-platform: Session source start is retried
test('switching a harness restarts a spent budget', async () => {
	const f = await recovery({ start: failing(21) });
	await f.publish();
	for (let retry = 0; retry < 20; retry += 1) await f.timers.fire();
	f.supervisor.setHarnessSwitches({ [`${sourceId}/grok`]: false });
	await drain();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
	assert.deepEqual(f.hosts.calls.at(-1), ['start', sourceId, ['claude-code']]);
});

// @covers extension-platform: Session source start is retried
test('switching agent status off cancels a scheduled retry', async () => {
	const f = await recovery({ start: failing(1) });
	await f.publish();
	f.agents.setIntegrationEnabled(false);
	await drain();
	assert.equal(f.timers.pending.size, 0);
	assert.equal(f.supervisor.sourceStatus(sourceId), undefined);
	assert.equal(f.settled.at(-1), true);
});

// @covers extension-platform: Session source start is retried
test('disposing cancels a scheduled retry', async () => {
	const f = await recovery({ start: failing(1) });
	await f.publish();
	await f.supervisor.dispose();
	assert.equal(f.timers.pending.size, 0);
});

// @covers extension-platform: Session source retry and host crash supervision
test('the host leaving cancels a retry and stays unsettled; returning starts it', async () => {
	const f = await recovery({ start: failing(1) });
	await f.publish();
	f.hosts.publish([]);
	await drain();
	assert.equal(f.timers.pending.size, 0);
	assert.equal(f.settled.at(-1), false);
	await f.publish();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
	assert.equal(f.settled.at(-1), true);
});

// @covers extension-platform: Session source retry and host crash supervision
test('a crashed or quarantined host is unsettled; a disabled one is settled', async () => {
	const f = await recovery();
	await f.publish();
	assert.equal(f.settled.at(-1), true);
	f.supervisor.sourceStopped({ extensionId: owner, sourceId });
	f.hosts.publish([]);
	f.hosts.stateChanged({ extensionId: owner, state: 'quarantined' });
	await drain();
	assert.equal(f.settled.at(-1), false);
	assert.equal(f.kinds().filter((kind) => kind === 'start').length, 1);
	f.hosts.expected = [];
	f.hosts.stateChanged({ extensionId: owner, state: 'stopped' });
	await drain();
	assert.equal(f.settled.at(-1), true);
});

// @covers extension-platform: Session source start is retried
test('a source that ends while its host still runs is started again', async () => {
	const f = await recovery();
	await f.publish();
	f.supervisor.sourceStopped({ extensionId: owner, sourceId });
	await drain();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'reconnecting');
	await f.timers.fire();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
});

// @covers extension-platform: Session source start is retried
test('a late result from an abandoned attempt changes nothing', async () => {
	const results = [];
	const f = await recovery({
		start: () =>
			new Promise((resolve, reject) => results.push({ resolve, reject })),
	});
	await f.publish();
	f.agents.setIntegrationEnabled(false);
	await drain();
	f.agents.setIntegrationEnabled(true);
	await drain();
	assert.equal(results.length, 2);
	results[0].reject(new Error('late'));
	await drain();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'starting');
	assert.equal(f.timers.pending.size, 0);
	results[1].resolve();
	await drain();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
});

test('a hung start never delays switching agent status off', async () => {
	const f = await recovery({ start: () => new Promise(() => {}) });
	await f.publish();
	f.agents.setIntegrationEnabled(false);
	await drain();
	assert.equal(f.kinds().at(-1), 'stop');
	assert.equal(f.settled.at(-1), true);
});

// @covers extension-platform: Session source readiness
test('a pending harness is unsettled until reported ready', async () => {
	const f = await recovery();
	await f.publish();
	await f.ready({ pending: ['grok'], failed: [] });
	assert.equal(f.settled.at(-1), false);
	assert.deepEqual(f.supervisor.sourceStatus(sourceId).pending, ['grok']);
	await f.ready({ pending: [], failed: [] });
	assert.equal(f.settled.at(-1), true);
});

// @covers extension-platform: Session source readiness
test('a report made during start is applied before the start result', async () => {
	let begin;
	const f = await recovery({ start: () => new Promise((r) => { begin = r; }) });
	await f.publish();
	await f.ready({ pending: ['grok'], failed: [] });
	begin();
	await drain();
	assert.equal(f.supervisor.sourceStatus(sourceId).state, 'live');
	assert.equal(f.settled.includes(true), false);
});

// @covers extension-platform: Session source readiness
test('an invalid readiness report is rejected whole', async () => {
	const f = await recovery();
	await f.publish();
	await f.ready({ pending: ['grok'], failed: [] });
	for (const bad of [
		{ pending: ['nope'], failed: [] },
		{ pending: ['grok', 'grok'], failed: [] },
		{ pending: ['grok'], failed: ['grok'] },
		{ pending: 'grok', failed: [] },
		{ pending: [] },
	])
		assert.equal(await f.ready(bad), false);
	assert.deepEqual(f.supervisor.sourceStatus(sourceId).pending, ['grok']);
});

// @covers extension-platform: Session source readiness
test('a harness switched off is neither pending nor failed', async () => {
	const f = await recovery();
	await f.publish();
	f.supervisor.setHarnessSwitches({ [`${sourceId}/grok`]: false });
	await drain();
	await f.ready({ pending: ['grok', 'claude-code'], failed: [] });
	assert.deepEqual(f.supervisor.sourceStatus(sourceId).pending, ['claude-code']);
});

// @covers extension-platform: Failed harnesses are retried
test('a failed harness is relaunched with growing delays that flapping does not reset', async () => {
	const f = await recovery();
	await f.publish();
	for (const delay of [1_000, 2_000, 4_000]) {
		await f.ready({ pending: [], failed: ['grok'] });
		assert.equal(f.timers.delays.at(-1), delay);
		await f.timers.fire();
		assert.deepEqual(f.hosts.calls.at(-1), [
			'harnesses', sourceId, ['claude-code', 'grok'],
		]);
		await f.ready({ pending: ['grok'], failed: [] });
	}
	assert.equal(f.kinds().filter((kind) => kind === 'start').length, 1);
	assert.equal(f.settled.at(-1), false);
	await f.ready({ pending: [], failed: [] });
	await f.ready({ pending: [], failed: ['grok'] });
	assert.equal(f.timers.delays.at(-1), 1_000);
});

test('only a running source of its own extension subscribes to terminal program status', async () => {
	const { supervisor, hosts } = await fixture();
	const relay = new TerminalProgramStatusRelay();
	relay.record('t', 'state=working:id=ses_1', 42);
	supervisor.bindTerminalProgramStatus(relay);
	const extensionId = 'com.terminay.builtin-agents';
	const seen = [];
	const listener = (delivery) => seen.push(delivery);
	assert.equal(
		supervisor.subscribeTerminalProgramStatus(
			{ extensionId, sourceId },
			listener,
		),
		undefined,
		'not running yet',
	);
	hosts.publish([{ extensionId, contribution }]);
	await supervisor.reconcile();
	assert.equal(
		supervisor.subscribeTerminalProgramStatus(
			{ extensionId: 'someone.else', sourceId },
			listener,
		),
		undefined,
	);
	const unsubscribe = supervisor.subscribeTerminalProgramStatus(
		{ extensionId, sourceId },
		listener,
	);
	assert.equal(typeof unsubscribe, 'function');
	assert.deepEqual(seen, [
		{ terminal: 't', shellPid: 42, payload: 'state=working:id=ses_1' },
	]);
	unsubscribe();
	relay.record('t', 'state=idle');
	assert.equal(seen.length, 1);
	await supervisor.dispose();
	assert.equal(
		supervisor.subscribeTerminalProgramStatus(
			{ extensionId, sourceId },
			listener,
		),
		undefined,
	);
});

test('a subscription made before terminals are bound is wired up when they are', async () => {
	const { supervisor, hosts } = await fixture();
	const extensionId = 'com.terminay.builtin-agents';
	hosts.publish([{ extensionId, contribution }]);
	await supervisor.reconcile();
	const seen = [];
	const unsubscribe = supervisor.subscribeTerminalProgramStatus(
		{ extensionId, sourceId },
		(delivery) => seen.push(delivery.payload),
	);
	const dropped = supervisor.subscribeTerminalProgramStatus(
		{ extensionId, sourceId },
		() => assert.fail('an unsubscribed listener is never wired up'),
	);
	dropped();
	const relay = new TerminalProgramStatusRelay();
	relay.record('t', 'state=working:id=ses_1');
	supervisor.bindTerminalProgramStatus(relay);
	assert.deepEqual(seen, ['state=working:id=ses_1'], 'replay on binding');
	relay.record('t', 'state=idle');
	assert.deepEqual(seen, ['state=working:id=ses_1', 'state=idle']);
	unsubscribe();
	relay.record('t', 'state=clear');
	assert.equal(seen.length, 2);
	await supervisor.dispose();
});
