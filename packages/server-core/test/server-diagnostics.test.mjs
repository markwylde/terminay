import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeLayoutReport } from '@terminay/protocol';
import {
	MCP_REACHABLE_SETTING_PATHS,
	ServerDiagnosticsService,
	serverDiagnosticsEnabledFrom,
} from '../dist/index.js';

function setup(options = {}) {
	const records = [];
	const state = { enabled: false, now: 1_000_000, measured: 0 };
	const service = new ServerDiagnosticsService({
		log: {
			directory: '/data/diagnostics',
			write: (event, fields) => records.push({ event, ...fields }),
			prune: async () => {},
			flush: async () => {},
		},
		enabled: () => state.enabled,
		terminalCount: () => 3,
		now: () => state.now,
		measureProcess: async () => {
			state.measured += 1;
			return { cpuPercent: 4, rssBytes: 10, heapUsedBytes: 5 };
		},
		...options,
	});
	const turn = (enabled) => {
		state.enabled = enabled;
		service.settingsChanged();
	};
	return { records, service, state, turn, events: () => records.map((record) => record.event) };
}
const layout = { reason: 'viewport', session: { viewportTop: 124, innerHeight: 874 } };

// @covers server-diagnostics: One diagnostics switch per server
test('nothing is recorded or measured until the switch is on, or after it is off', async () => {
	const { records, service, state, turn, events } = setup();
	service.settingsChanged();
	service.connectionOpened('a');
	assert.equal(service.report('a', layout), false);
	await service.settled();
	assert.deepEqual(records, []);
	assert.equal(state.measured, 0);
	turn(true);
	await service.settled();
	assert.deepEqual(events(), ['diagnostics.started', 'server.performance']);
	assert.equal(service.report('a', layout), true);
	turn(false);
	const before = records.length;
	assert.equal(service.report('a', layout), false);
	service.connectionClosed('a');
	assert.equal(records.length, before);
	assert.equal(records.at(-1).event, 'diagnostics.stopped');
});

// @covers server-diagnostics: One diagnostics switch per server
test('the switch is off unless stored as true, and MCP cannot reach it', () => {
	assert.equal(serverDiagnosticsEnabledFrom({}), false);
	assert.equal(serverDiagnosticsEnabledFrom({ diagnostics: { enabled: 'true' } }), false);
	assert.equal(serverDiagnosticsEnabledFrom({ diagnostics: { enabled: true } }), true);
	assert.ok(!MCP_REACHABLE_SETTING_PATHS.includes('diagnostics'));
});

// @covers server-diagnostics: Server diagnostics log
test('the server measures itself as clients come and go, at most once a minute', async () => {
	const { records, service, state, turn } = setup();
	turn(true);
	await service.settled();
	service.connectionOpened('secret-connection-id');
	await service.settled();
	assert.equal(state.measured, 1);
	state.now += 60_000;
	service.connectionClosed('secret-connection-id');
	await service.settled();
	assert.equal(state.measured, 2);
	assert.deepEqual(records.at(-1), {
		event: 'server.performance',
		reason: 'client-disconnected',
		process: { cpuPercent: 4, rssBytes: 10, heapUsedBytes: 5 },
		terminals: 3,
	});
	assert.ok(!JSON.stringify(records).includes('secret-connection-id'));
});

// @covers server-diagnostics: The server bounds what clients report
test('a flood is cut off and the dropped count is recorded', () => {
	const { records, service, state, turn } = setup({ reportsPerMinute: 2 });
	turn(true);
	for (let index = 0; index < 5; index += 1) service.report('a', layout);
	assert.equal(records.filter((record) => record.event === 'client.layout').length, 2);
	state.now += 60_000;
	assert.equal(service.report('a', layout), true);
	assert.equal(records.find((record) => record.event === 'client.layout-dropped').count, 3);
});

// @covers server-diagnostics: The server bounds what clients report
test('a report keeps only known numbers, booleans and names', () => {
	const report = normalizeLayoutReport({
		reason: 'tap',
		note: 'typed text',
		session: { viewportTop: 124.456, innerHeight: 'typed text', title: 'typed text', scrollTop: Infinity },
		manager: { frameTop: 1e9 },
		tap: { clientX: 1, clientY: 2, onControl: true, label: 'typed text' },
	});
	assert.deepEqual(report, {
		reason: 'tap',
		session: { viewportTop: 124.46 },
		tap: { clientX: 1, clientY: 2, onControl: true },
	});
	assert.equal(normalizeLayoutReport({ reason: 'typed text', session: { innerHeight: 1 } }), undefined);
	assert.equal(normalizeLayoutReport({ reason: 'viewport' }), undefined);
	assert.equal(normalizeLayoutReport(null), undefined);
});
