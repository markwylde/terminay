import assert from 'node:assert/strict';
import test from 'node:test';

import { abandonDesktopShutdown, runDesktopShutdown } from '../electron/desktopShutdown.ts';

function harness({ endTerminals, endFails = false, forgetFails = false, recordingsFails = false, stopFails = false, closeLastFails = false }) {
	const calls = [];
	const events = [];
	const endFailure = new Error('one session would not end');
	const services = {
		closeLast: async () => {
			calls.push('closeLast');
			if (closeLastFails) throw new Error('the performance log would not close');
		},
		diagnostics: {
			async record(event) {
				events.push(event.message === undefined ? event.event : `${event.event}: ${event.message.message}`);
			},
			async close({ clean }) {
				calls.push(`diagnostics.close(clean=${clean})`);
			},
		},
		endTerminals,
		mcpHost: {
			stopPersisting: () => calls.push('mcp.stopPersisting'),
			forgetSaved: () => {
				calls.push('mcp.forgetSaved');
				if (forgetFails) throw new Error('saved capabilities could not be removed');
			},
			stop: async () => {
				if (stopFails) throw new Error('the MCP endpoint would not stop');
				calls.push('mcp.stop');
			},
		},
		recordings: {
			shutdown: async () => {
				calls.push('recordings.shutdown');
				if (recordingsFails) throw new Error('a recording would not finalize');
			},
		},
		remoteExposure: {
			shutdown: async () => {
				// Slower than a failing MCP stop, so an early reject would leave it running.
				await new Promise((resolve) => setTimeout(resolve, 20));
				calls.push('remote.shutdown');
			},
		},
		terminalAuthority: {
			endAllTerminalSessions: async () => {
				calls.push('authority.endAllTerminalSessions');
				if (endFails) throw endFailure;
			},
			shutdown: async () => {
				calls.push('authority.shutdown');
			},
		},
	};
	return { calls, endFailure, events, services };
}

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('Quit and End Terminals ends terminals, forgets saved capabilities, then stops everything', async () => {
	const { calls, events, services } = harness({ endTerminals: true });
	await runDesktopShutdown(services);
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'authority.endAllTerminalSessions',
		'mcp.forgetSaved',
		'mcp.stop',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=true)',
	]);
	assert.deepEqual(events, ['local-server.stopping', 'local-server.stopped']);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('Quit and Keep Terminals neither ends terminals nor forgets saved capabilities', async () => {
	const { calls, services } = harness({ endTerminals: false });
	await runDesktopShutdown(services);
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'mcp.stop',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=true)',
	]);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('a terminal that fails to end still lets every stop and shutdown step run (#741)', async () => {
	const { calls, endFailure, events, services } = harness({ endTerminals: true, endFails: true });
	await assert.rejects(runDesktopShutdown(services), (error) => error === endFailure);
	// The person chose to end terminals: saved MCP capabilities are forgotten,
	// the endpoint stops, and the authority shuts down even though ending threw.
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'authority.endAllTerminalSessions',
		'mcp.forgetSaved',
		'mcp.stop',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=false)',
	]);
	// The failure is recorded, and the shutdown is not reported as clean.
	assert.ok(events.includes('local-server.failed: one session would not end'));
	assert.equal(events.includes('local-server.stopped'), false);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('saved capabilities that cannot be removed still let every stop run', async () => {
	const { calls, events, services } = harness({ endTerminals: true, forgetFails: true });
	await assert.rejects(runDesktopShutdown(services), /saved capabilities could not be removed/);
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'authority.endAllTerminalSessions',
		'mcp.forgetSaved',
		'mcp.stop',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=false)',
	]);
	assert.ok(events.includes('local-server.failed: saved capabilities could not be removed'));
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('a stop that fails lets the other stops finish before diagnostics close', async () => {
	const { calls, events, services } = harness({ endTerminals: false, stopFails: true });
	await assert.rejects(runDesktopShutdown(services), /the MCP endpoint would not stop/);
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=false)',
	]);
	assert.ok(events.includes('local-server.failed: the MCP endpoint would not stop'));
});

test('a recording that will not finalize still lets every stop run (#771)', async () => {
	const { calls, events, services } = harness({ endTerminals: false, recordingsFails: true });
	await assert.rejects(runDesktopShutdown(services), /a recording would not finalize/);
	assert.deepEqual(calls, [
		'mcp.stopPersisting',
		'mcp.stop',
		'authority.shutdown',
		'remote.shutdown',
		'recordings.shutdown',
		'closeLast',
		'diagnostics.close(clean=false)',
	]);
	assert.ok(events.includes('local-server.failed: a recording would not finalize'));
});

test('a log that will not close still lets diagnostics close, not clean', async () => {
	const { calls, services } = harness({ endTerminals: false, closeLastFails: true });
	await assert.rejects(runDesktopShutdown(services), /the performance log would not close/);
	assert.deepEqual(calls.slice(-2), ['closeLast', 'diagnostics.close(clean=false)']);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test('several failures in ending terminals are each recorded', async () => {
	const { events, services } = harness({ endTerminals: true });
	services.terminalAuthority.endAllTerminalSessions = async () => {
		throw new AggregateError(
			[new Error('the terminal service would not end'), new Error('the holder would not end')],
			'ending terminal sessions failed',
		);
	};
	await assert.rejects(runDesktopShutdown(services), AggregateError);
	assert.ok(events.includes('local-server.failed: the terminal service would not end'));
	assert.ok(events.includes('local-server.failed: the holder would not end'));
});

test('abandoning shutdown at its deadline forgets saved capabilities only when ending terminals (#740)', () => {
	const ending = harness({ endTerminals: true });
	abandonDesktopShutdown(ending.services);
	assert.deepEqual(ending.calls, ['mcp.stopPersisting', 'mcp.forgetSaved']);

	const keeping = harness({ endTerminals: false });
	abandonDesktopShutdown(keeping.services);
	assert.deepEqual(keeping.calls, []);

	assert.doesNotThrow(() => abandonDesktopShutdown({ endTerminals: true, mcpHost: null }));
});
