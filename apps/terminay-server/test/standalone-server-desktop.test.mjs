import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { standaloneStartArgs, startStandaloneServer } from './fixtures/standalone-server.mjs';

test('a standalone server advertises the server desktop and answers its status, on any host', {
	timeout: 60000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-standalone-desktop-'));
	let client, facade, status;
	// The helper ends the server, and the desktop it starts, however this test
	// ends (issue #786).
	const { ready } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'desktop-test', root }),
	});
	try {
		const token = new URLSearchParams(
			new URL(ready.pairing.pairingUrl).hash.slice(1),
		).get('pairingToken');
		client = new TerminayClient({
			transport: new WebSocketByteTransport({
				origin: ready.protocolEndpoint,
				authToken: token,
				WebSocket,
			}),
			clientId: 'desktop-test',
			reconnect: false,
		});
		const hello = await client.connect();
		assert.ok(hello.capabilities.includes('server-desktop.v1'));
		facade = new TerminayClientFacade(client);
		status = (await facade.query('server.desktop.status', {})).status;
		// What the state is depends on the machine running the test; that the
		// server answers with one, and says why where it cannot offer a
		// desktop, does not.
		assert.ok(
			['unsupported', 'needs-setup', 'setting-up', 'ready', 'off', 'failed'].includes(
				status.state,
			),
			JSON.stringify(status),
		);
		if (status.state === 'unsupported') {
			assert.equal(typeof status.reason, 'string');
			assert.ok(status.message.length > 0);
		}
		if (status.state === 'needs-setup') {
			// This server has no way to install packages itself.
			assert.equal(status.setup, 'command');
			assert.equal(status.command, 'sudo terminay daemon desktop install');
			await assert.rejects(facade.command('server.desktop.setup', {}));
		}
		// Clients cannot steer the desktop with fields of their own.
		await assert.rejects(facade.command('server.desktop.enable', { display: 1 }));
	} finally {
		// On a machine that has the desktop programs, the server started a
		// desktop: end it rather than leave it behind this test.
		if (facade && status && ['ready', 'setting-up', 'failed'].includes(status.state))
			await facade
				.command('server.desktop.disable', { confirmed: true })
				.catch(() => undefined);
		await client?.close();
	}
});
