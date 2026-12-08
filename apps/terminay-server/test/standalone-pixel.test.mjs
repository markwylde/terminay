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
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

test('standalone clients can discover Pixel, enable it, and read its state without an agent', {
	timeout: 30000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-standalone-pixel-'));
	removeRootAfter(t, root);
	let client;
	await withoutServerDesktop(join(root, 'data'));
	const { ready } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'pixel-test', root }),
	});
	try {
		assert.equal(ready.ready, true);
		const token = new URLSearchParams(
			new URL(ready.pairing.pairingUrl).hash.slice(1),
		).get('pairingToken');
		assert.ok(token);
		client = new TerminayClient({
			transport: new WebSocketByteTransport({
				origin: ready.protocolEndpoint,
				authToken: token,
				WebSocket,
			}),
			clientId: 'pixel-test',
			reconnect: false,
		});
		const hello = await client.connect();
		assert.ok(hello.capabilities.includes('agent-chat.v1'));
		const facade = new TerminayClientFacade(client);
		assert.deepEqual(await facade.query('pixel.state'), {
			enabled: false,
			provider: 'unset',
		});
		await facade.command('settings.update', {
			settings: { pixel: { enabled: true, provider: 'unset' } },
		});
		assert.deepEqual(await facade.query('pixel.state'), {
			enabled: true,
			provider: 'unset',
		});
		assert.ok(
			Array.isArray((await facade.query('agent-chat.providers')).providers),
		);
	} finally {
		await client?.close();
	}
});
