import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseServerSummary } from '@terminay/protocol';
import {
	createHostUseSources,
	createServerCoreComposition,
	HOST_USE_CPU_BASELINE_MS,
	HOST_USE_CPU_SAMPLE_MS,
	HOST_USE_SHARED_MS,
	HOST_USE_TIMEOUT_MS,
	HostUseReader,
	ServerSummaryService,
} from '../dist/index.js';

const NO_HOST = { read: async () => ({ cpu: null, memory: null, disk: null }) };

function workflow(statuses, change = {}) {
	return {
		state: 'attached',
		endedAt: null,
		projectId: 'project-a',
		unfinished: statuses.some((s) => s !== 'done' && s !== 'skipped'),
		workflow: {
			title: 'Secret title',
			steps: statuses.map((status) => ({ title: 'Secret step', status })),
		},
		...change,
	};
}
const bot = (name, ...states) => ({
	name,
	work: states.map((state) => ({ state, origin: { kind: 'chat' } })),
});
const terminal = (status, projectId = 'project-a') => ({ status, projectId });
const project = (id, extra = {}) => [id, { id, name: `Secret ${id}`, ...extra }];

function read(sources) {
	return new ServerSummaryService({ host: NO_HOST, ...sources }).read();
}

// @covers server-summaries: Summary contents
test('a busy server is summed up without a title, name of a project or total of terminals', async () => {
	const summary = await read({
		host: {
			read: async () => ({
				cpu: 23,
				memory: { used: 41, total: 68 },
				disk: { used: 480, total: 1000 },
			}),
		},
		workspace: () => ({
			projects: Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => project(id))),
		}),
		activity: () => ({
			sessions: Object.fromEntries(
				['working', 'working', 'idle', 'working', 'idle'].map((status, i) => [i, terminal(status)]),
			),
		}),
		workflows: () => [
			workflow(['done', 'skipped', 'running', 'not_started']),
			workflow(['done', 'failed']),
			workflow(['done', 'not_started']),
		],
		bots: () => [bot('Terminay', 'running'), bot('Infrado', 'running', 'needs-you'), bot('Quiet')],
	});
	assert.deepEqual(summary, {
		v: 1,
		cpu: 23,
		memory: { used: 41, total: 68 },
		disk: { used: 480, total: 1000 },
		projects: 4,
		busyTerminals: 3,
		workflows: {
			active: 3,
			shown: [
				{ done: 1, total: 2, state: 'needs-you' },
				{ done: 2, total: 4, state: 'running' },
				{ done: 1, total: 2, state: 'running' },
			],
		},
		bots: {
			running: 2,
			shown: [
				{ name: 'Infrado', state: 'needs-you' },
				{ name: 'Terminay', state: 'working' },
			],
		},
	});
	assert.doesNotMatch(JSON.stringify(summary), /Secret/u);
	assert.deepEqual(parseServerSummary(summary), summary);
});

// @covers server-summaries: Summary contents
test('twelve are shown, those that need the user first, within the size limit', async () => {
	const summary = await read({
		workflows: () => [
			...Array.from({ length: 19 }, () => workflow(Array(100).fill('running'))),
			workflow(['needs_input']),
		],
		bots: () => [
			...Array.from({ length: 13 }, () => bot('\u{1F600}'.repeat(90), 'running')),
			bot('A\u202e\u0000da', 'needs-you'),
			bot('\u200b', 'needs-you'),
		],
	});
	assert.equal(summary.workflows.active, 20);
	assert.equal(summary.workflows.shown.length, 12);
	assert.equal(summary.workflows.shown[0].state, 'needs-you');
	assert.equal(summary.bots.running, 15);
	assert.deepEqual(summary.bots.shown.slice(0, 3).map((b) => b.name), ['Ada', 'Bot', '\u{1F600}'.repeat(40)]);
	assert.equal(summary.bots.shown.length, 12);
	const message = JSON.stringify({ body: summary, id: 'x'.repeat(64), ok: true, type: 'api-response' });
	assert.ok(Buffer.byteLength(message) <= 4096, `${Buffer.byteLength(message)} bytes`);
	assert.deepEqual(parseServerSummary(summary), summary);
});

// @covers server-summaries: What a summary counts
test('only work that is under way counts', async () => {
	const summary = await read({
		workspace: () => ({
			projects: Object.fromEntries([project('project-a'), project('space', { kind: 'automations' })]),
		}),
		activity: () => ({ sessions: { a: terminal('idle'), b: terminal('working', 'space') } }),
		workflows: () => [
			workflow(['not_started', 'not_started']),
			workflow(['done', 'skipped']),
			workflow(['running'], { endedAt: 5 }),
			workflow(['running'], { projectId: 'space' }),
			{ state: 'unrestorable', endedAt: null, projectId: 'project-a' },
			workflow(['done', 'not_started']),
		],
		bots: () => [
			bot('Suspended', 'suspended'),
			{ name: 'Remembering', work: [{ state: 'running', origin: { kind: 'remember' } }] },
			bot('Queued', 'queued'),
		],
	});
	assert.equal(summary.projects, 1);
	assert.equal(summary.busyTerminals, 0);
	assert.deepEqual(summary.workflows, { active: 1, shown: [{ done: 1, total: 2, state: 'running' }] });
	assert.deepEqual(summary.bots, { running: 1, shown: [{ name: 'Queued', state: 'working' }] });
});

/** A host whose clock moves only when something waits on it. */
function host(change = {}) {
	const state = { now: 0, cpuReads: 0, memoryReads: 0, diskReads: 0, waits: [], busy: 0, total: 0 };
	const reader = new HostUseReader({
		now: () => state.now,
		wait: (milliseconds) => {
			state.waits.push(milliseconds);
			if (milliseconds !== HOST_USE_CPU_SAMPLE_MS)
				return new Promise((resolve) => setTimeout(resolve, 20));
			state.now += milliseconds;
			state.busy += 50;
			state.total += 200;
			return Promise.resolve();
		},
		sources: {
			cpu: () => {
				state.cpuReads += 1;
				return { busy: state.busy, total: state.total, cores: 2 };
			},
			memory: async () => {
				state.memoryReads += 1;
				return { usedBytes: 4, totalBytes: 10 };
			},
			disk: async () => {
				state.diskReads += 1;
				return { usedBytes: 7.6, totalBytes: 10 };
			},
			...change,
		},
	});
	return { reader, state };
}

// @covers server-summaries: Host figures are read only when asked for
test('the host is read when asked, and once for all who ask within five seconds', async () => {
	const { reader, state } = host();
	assert.deepEqual([state.cpuReads, state.memoryReads, state.diskReads, state.waits.length], [0, 0, 0, 0]);
	const [a, b, c] = await Promise.all([reader.read(), reader.read(), reader.read()]);
	assert.deepEqual(a, { cpu: 25, memory: { used: 4, total: 10 }, disk: { used: 8, total: 10 } });
	assert.deepEqual([b, c], [a, a]);
	assert.equal(state.diskReads, 1);
	state.now = HOST_USE_SHARED_MS - 1;
	await reader.read();
	assert.equal(state.diskReads, 1);
	state.now = HOST_USE_SHARED_MS;
	state.busy += 900;
	state.total += 1000;
	assert.equal((await reader.read()).cpu, 90, 'since the last reading, without another wait');
	assert.equal(state.diskReads, 2);
	assert.equal(state.waits.filter((ms) => ms === HOST_USE_CPU_SAMPLE_MS).length, 1);
});

// @covers server-summaries: Host figures are read only when asked for
test('after an hour CPU use is measured afresh', async () => {
	const { reader, state } = host();
	await reader.read();
	state.now += 60 * HOST_USE_CPU_BASELINE_MS;
	state.busy += 1_000_000;
	state.total += 1_000_000;
	assert.equal((await reader.read()).cpu, 25);
});

// @covers server-summaries: Host figures are read only when asked for
test('a source that fails is null and one that hangs is not read twice', async () => {
	const failing = host({ disk: async () => { throw new Error('no volume'); } });
	assert.deepEqual(await failing.reader.read(), { cpu: 25, memory: { used: 4, total: 10 }, disk: null });

	let started = 0;
	const hung = host({
		cpu: () => { throw new Error('no cpu'); },
		disk: () => { started += 1; return new Promise(() => {}); },
	});
	assert.deepEqual(await hung.reader.read(), { cpu: null, memory: { used: 4, total: 10 }, disk: null });
	assert.ok(hung.state.waits.includes(HOST_USE_TIMEOUT_MS));
	hung.state.now += HOST_USE_SHARED_MS;
	assert.equal((await hung.reader.read()).disk, null);
	assert.equal(started, 1);
});

// @covers server-summaries: Host figures are read only when asked for
test('a composed server reads the volume that holds its data', async (t) => {
	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-summary-'));
	t.after(() => rm(dataRoot, { recursive: true, force: true }));
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		dataRoot,
		serverId: 'summary-server',
		serverVersion: 'test',
		capabilities: [],
		ptyFactory: { spawn: () => assert.fail('no terminal starts') },
	});
	t.after(() => composition.shutdown());
	const summary = await composition.serverSummary.read();
	assert.deepEqual(parseServerSummary(summary), summary);
	assert.ok(summary.disk.total > 0);
	assert.ok(summary.memory.total > 0);
	assert.equal(await createHostUseSources(undefined).disk(), null);
});
