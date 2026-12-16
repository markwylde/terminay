import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	SERVER_PERFORMANCE_CAPABILITY,
	SERVER_PERFORMANCE_OPERATIONS,
} from '@terminay/protocol';
import {
	ServerPerformanceService,
	TerminalResourceSampler,
	createServerCoreComposition,
	measureThisProcess,
} from '../dist/index.js';

const PROCESS = Object.freeze({
	cpuPercent: 3.5,
	rssBytes: 50_000_000,
	heapUsedBytes: 20_000_000,
	eventLoop: { meanMs: 10.1, p99Ms: 12.4 },
});

/** pid 100 is shell s1's; 101 is its child; 300 belongs to nobody. */
function reader(overrides = {}) {
	return {
		diskAvailable: true,
		reads: 0,
		async read() {
			this.reads += 1;
			if (overrides.fail) throw new Error('ps failed');
			return new Map([
				[100, { pid: 100, ppid: 1, cpuPercent: 2, rssBytes: 1_000, diskReadBytes: 10, diskWriteBytes: 5 }],
				[101, { pid: 101, ppid: 100, cpuPercent: 8, rssBytes: 3_000, diskReadBytes: 20, diskWriteBytes: 5 }],
				[300, { pid: 300, ppid: 1, cpuPercent: 90, rssBytes: 9_000 }],
			]);
		},
	};
}

function service({ sessions, table = reader(), measures = [], ...rest } = {}) {
	return new ServerPerformanceService({
		listSessions: () => sessions ?? [
			{ sessionId: 's1', projectId: 'p1', status: 'running', pid: 100 },
			{ sessionId: 's2', projectId: 'p1', status: 'exited' },
			{ sessionId: 's3', projectId: 'p2', status: 'running', pid: 999 },
		],
		terminals: new TerminalResourceSampler({ reader: table, now: () => 1_000 }),
		measureProcess: async (windowMs) => {
			measures.push(windowMs);
			return PROCESS;
		},
		now: () => 1_234,
		...rest,
	});
}

// @covers server-runtime-and-protocol: Server performance snapshot
test('a snapshot reports the server process and each terminal tree, and nothing identifying', async () => {
	const measures = [];
	const snapshot = await service({ measures }).snapshot();
	assert.deepEqual(measures, [500]);
	assert.equal(snapshot.at, 1_234);
	assert.deepEqual(snapshot.process, PROCESS);
	assert.equal(snapshot.terminals.diskAvailable, true);
	assert.equal(snapshot.terminals.omitted, 0);
	assert.deepEqual(
		snapshot.terminals.sessions.map(({ sessionId, projectId }) => [sessionId, projectId]),
		[['s1', 'p1'], ['s2', 'p1'], ['s3', 'p2']],
	);
	const [s1, s2, s3] = snapshot.terminals.sessions;
	// The shell and its child are counted; the unrelated pid is not.
	assert.equal(s1.usage.available, true);
	assert.equal(s1.usage.cpuPercent, 10);
	assert.equal(s1.usage.rssBytes, 4_000);
	assert.equal(s1.usage.processCount, 2);
	assert.deepEqual(s2.usage, { available: false, reason: 'not-running' });
	assert.deepEqual(s3.usage, { available: false, reason: 'unreadable' });
	// Values only: the answer carries no title, command, cwd, env or path.
	const text = JSON.stringify(snapshot);
	for (const forbidden of ['title', 'command', 'cwd', 'env', 'path', 'args'])
		assert.equal(text.toLowerCase().includes(`"${forbidden}`), false, forbidden);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('terminal CPU and disk describe the measurement window, even on the first request', async () => {
	const events = [];
	let reads = 0;
	const linuxLike = {
		diskAvailable: true,
		async read() {
			reads += 1;
			events.push(`read${reads}`);
			// Like the Linux reader: a pid it has not seen before reads 0% CPU.
			const cpu = reads === 1 ? 0 : 75;
			return new Map([[100, { pid: 100, ppid: 1, cpuPercent: cpu, rssBytes: 1_000, diskReadBytes: reads * 1_000, diskWriteBytes: 0 }]]);
		},
	};
	let clock = 0;
	const performance = new ServerPerformanceService({
		listSessions: () => [{ sessionId: 's1', projectId: 'p1', status: 'running', pid: 100 }],
		terminals: new TerminalResourceSampler({ reader: linuxLike, now: () => clock }),
		measureProcess: async () => {
			events.push('measure');
			clock += 500;
			return PROCESS;
		},
	});
	const snapshot = await performance.snapshot();
	assert.deepEqual(events, ['read1', 'measure', 'read2']);
	const usage = snapshot.terminals.sessions[0].usage;
	assert.equal(usage.cpuPercent, 75);
	assert.equal(usage.diskReadBytesPerSecond, 2_000);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('an unreadable process table reports every running session unavailable, not zero', async () => {
	const snapshot = await service({ table: reader({ fail: true }) }).snapshot();
	for (const row of snapshot.terminals.sessions)
		assert.equal(row.usage.available, false);
	assert.equal(snapshot.terminals.sessions[0].usage.reason, 'unreadable');
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('concurrent requests share one measurement, and a later request measures again', async () => {
	const measures = [];
	const table = reader();
	const performance = service({ measures, table });
	const [first, second] = await Promise.all([performance.snapshot(), performance.snapshot()]);
	assert.deepEqual(first, second);
	assert.equal(measures.length, 1);
	assert.equal(table.reads, 2);
	await performance.snapshot();
	assert.equal(measures.length, 2);
	assert.equal(table.reads, 4);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('nothing is measured until a client asks', async () => {
	const measures = [];
	const table = reader();
	let listed = 0;
	new ServerPerformanceService({
		listSessions: () => {
			listed += 1;
			return [];
		},
		terminals: new TerminalResourceSampler({ reader: table }),
		measureProcess: async (windowMs) => {
			measures.push(windowMs);
			return PROCESS;
		},
	});
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(listed, 0);
	assert.equal(measures.length, 0);
	assert.equal(table.reads, 0);
	// The source holds no interval timer.
	const source = await readFile(
		new URL('../src/serverPerformance/service.ts', import.meta.url),
		'utf8',
	);
	assert.equal(/setInterval\s*\(/.test(source), false);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('the session list is bounded and says how many were left out', async () => {
	const sessions = Array.from({ length: 5 }, (_, index) => ({
		sessionId: `s${index}`,
		projectId: 'p',
		status: 'exited',
	}));
	const snapshot = await service({ sessions, maxSessions: 3 }).snapshot();
	assert.equal(snapshot.terminals.sessions.length, 3);
	assert.equal(snapshot.terminals.omitted, 2);
});

function request(claims, clientCapabilities = []) {
	return { context: { authScope: 'read', claims, clientCapabilities }, envelope: { payload: {} } };
}

const query = (performance, req) =>
	performance.operations().queries[SERVER_PERFORMANCE_OPERATIONS.snapshot](req);

// @covers server-runtime-and-protocol: Server performance snapshot
test('a credential bound to one project or one session sees only that project or session', async () => {
	const performance = service();
	const ids = (snapshot) => snapshot.terminals.sessions.map((row) => row.sessionId);
	assert.deepEqual(ids(await query(performance, request(undefined))), ['s1', 's2', 's3']);
	const project = await query(performance, request({ projectId: 'p2' }));
	assert.deepEqual(ids(project), ['s3']);
	assert.equal(project.terminals.omitted, 0);
	assert.deepEqual(ids(await query(performance, request({ sessionId: 's2' }))), ['s2']);
	assert.deepEqual(ids(await query(performance, request({ projectId: 'p1', sessionId: 's3' }))), []);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('hidden terminals are left out before the row cap and are not counted as omitted', async () => {
	const sessions = [
		...Array.from({ length: 4 }, (_, index) => ({ sessionId: `auto${index}`, projectId: 'automations', status: 'exited' })),
		...Array.from({ length: 3 }, (_, index) => ({ sessionId: `u${index}`, projectId: 'p', status: 'exited' })),
	];
	const performance = service({
		sessions,
		maxSessions: 2,
		hiddenFor: (req) =>
			req.context.clientCapabilities.includes('automations.v1')
				? undefined
				: { projectIds: new Set(['automations']), sessionIds: new Set() },
	});
	const withheld = await query(performance, request(undefined));
	assert.deepEqual(withheld.terminals.sessions.map((row) => row.sessionId), ['u0', 'u1']);
	assert.equal(withheld.terminals.omitted, 1);
	const full = await query(performance, request(undefined, ['automations.v1']));
	assert.equal(full.terminals.sessions.length, 2);
	assert.equal(full.terminals.omitted, 5);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('a terminal that ends during the window is reported not running, not unreadable', async () => {
	let ended = false;
	const performance = service({
		listSessions: () => [
			ended
				? { sessionId: 's1', projectId: 'p1', status: 'exited' }
				: { sessionId: 's1', projectId: 'p1', status: 'running', pid: 100 },
		],
		measureProcess: async () => {
			ended = true;
			return PROCESS;
		},
	});
	const snapshot = await performance.snapshot();
	assert.deepEqual(snapshot.terminals.sessions[0].usage, { available: false, reason: 'not-running' });
});

test('the process measurement reads this process over the window it was given', async () => {
	const started = Date.now();
	const usage = await measureThisProcess(50);
	assert.ok(Date.now() - started >= 45);
	assert.ok(usage.cpuPercent >= 0);
	assert.ok(usage.rssBytes > 0);
	assert.ok(usage.heapUsedBytes > 0);
	if (usage.eventLoop !== undefined) assert.ok(usage.eventLoop.p99Ms >= 0);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('a composed server advertises the capability and answers the read-scoped query', async (t) => {
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: 'server-performance-server',
		serverVersion: '1.0.0',
		capabilities: ['desktop'],
		ptyFactory: { spawn() { throw new Error('no terminals in this test'); } },
		authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: 'read' }),
	});
	t.after(() => composition.shutdown());
	assert.equal(composition.coreOptions.capabilities.includes(SERVER_PERFORMANCE_CAPABILITY), true);
	assert.equal(
		composition.operations.policies.get(SERVER_PERFORMANCE_OPERATIONS.snapshot).scope,
		'read',
	);
	const query = composition.operations.queries.get(SERVER_PERFORMANCE_OPERATIONS.snapshot);
	const snapshot = await query({
		envelope: { operation: SERVER_PERFORMANCE_OPERATIONS.snapshot, payload: {} },
		body: new Uint8Array(),
		context: { connectionId: 'conn-1', clientId: 'client', authScope: 'read', signal: new AbortController().signal },
	});
	assert.equal(typeof snapshot.at, 'number');
	assert.ok(snapshot.process.rssBytes > 0);
	assert.deepEqual(snapshot.terminals.sessions, []);
});
