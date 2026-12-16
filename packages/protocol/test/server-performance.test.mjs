import assert from 'node:assert/strict';
import test from 'node:test';
import {
	FEATURE_CAPABILITIES,
	SERVER_PERFORMANCE_CAPABILITY,
	SERVER_PERFORMANCE_MAX_SESSIONS,
	parseServerPerformanceSnapshot,
} from '../dist/index.js';

const valid = {
	at: 1_000,
	process: { cpuPercent: 4.2, rssBytes: 10, heapUsedBytes: 5, eventLoop: { meanMs: 1, p99Ms: 3 } },
	terminals: {
		diskAvailable: true,
		omitted: 0,
		sessions: [
			{ sessionId: 's1', projectId: 'p1', usage: { available: true, cpuPercent: 1, rssBytes: 2, processCount: 1, diskReadBytesPerSecond: 3 } },
			{ sessionId: 's2', projectId: 'p1', usage: { available: false, reason: 'not-running' } },
		],
	},
};

test('the capability is a declared feature capability', () => {
	assert.equal(FEATURE_CAPABILITIES.serverPerformance, SERVER_PERFORMANCE_CAPABILITY);
});

// @covers server-runtime-and-protocol: Server performance snapshot
test('a well-formed snapshot parses to the declared shape only', () => {
	const parsed = parseServerPerformanceSnapshot({
		...valid,
		hostname: 'leak',
		terminals: {
			...valid.terminals,
			sessions: [{ ...valid.terminals.sessions[0], title: 'vim secret.txt', cwd: '/home/me' }, valid.terminals.sessions[1]],
		},
	});
	assert.deepEqual(parsed, valid);
});

test('a malformed snapshot is refused and malformed rows are dropped', () => {
	assert.equal(parseServerPerformanceSnapshot(null), null);
	assert.equal(parseServerPerformanceSnapshot({ ...valid, at: -1 }), null);
	assert.equal(parseServerPerformanceSnapshot({ ...valid, process: { cpuPercent: 'x' } }), null);
	const parsed = parseServerPerformanceSnapshot({
		...valid,
		terminals: {
			...valid.terminals,
			sessions: [
				{ sessionId: '../x y', projectId: 'p', usage: { available: false, reason: 'unreadable' } },
				{ sessionId: 's', projectId: 'p', usage: { available: false, reason: 'because' } },
				{ sessionId: 's', projectId: 'p', usage: { available: true, cpuPercent: Number.NaN, rssBytes: 0, processCount: 0 } },
				valid.terminals.sessions[1],
			],
		},
	});
	assert.deepEqual(parsed.terminals.sessions, [valid.terminals.sessions[1]]);
});

test('the row list is cut to its bound', () => {
	const row = valid.terminals.sessions[1];
	const parsed = parseServerPerformanceSnapshot({
		...valid,
		terminals: { ...valid.terminals, sessions: Array.from({ length: SERVER_PERFORMANCE_MAX_SESSIONS + 5 }, () => row) },
	});
	assert.equal(parsed.terminals.sessions.length, SERVER_PERFORMANCE_MAX_SESSIONS);
});
