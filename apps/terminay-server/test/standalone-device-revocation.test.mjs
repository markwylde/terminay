import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// The real CLI: its LocalUiServer, remote exposure, remote access controller and
// server core, on a loopback HTTP listener.
async function startServer(t) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-device-revocation-'));
	removeRootAfter(t, root);
	await withoutServerDesktop(join(root, 'data'));
	const { ready } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({ serverId: 'revocation-test', root }),
	});
	return ready;
}

async function connect(t, origin, authToken, clientId) {
	let socket;
	class RecordedWebSocket extends WebSocket {
		constructor(...args) {
			super(...args);
			socket = this;
		}
	}
	const client = new TerminayClient({
		transport: new WebSocketByteTransport({
			origin,
			authToken,
			WebSocket: RecordedWebSocket,
		}),
		clientId,
		reconnect: false,
	});
	t.after(() => client.close().catch(() => undefined));
	await client.connect();
	return { facade: new TerminayClientFacade(client), socket };
}

async function post(origin, path, body) {
	const response = await fetch(`${origin}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	});
	assert.equal(response.status, 200, `${path} ${response.status}`);
	return response.json();
}

/** An administrator on the server's machine, and a device enrolled over HTTP. */
async function pairDevice(t) {
	const ready = await startServer(t);
	const origin = ready.protocolEndpoint;
	const pairing = new URLSearchParams(
		new URL(ready.pairing.pairingUrl).hash.slice(1),
	);
	// Before enrolling: enrollment consumes the pairing room, which retires its
	// token as a credential.
	const admin = await connect(
		t,
		origin,
		pairing.get('pairingToken'),
		'administrator',
	);
	const key = generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
	const enrolled = await post(origin, '/api/devices/enroll', {
		pairingSessionId: pairing.get('pairingSessionId'),
		pairingToken: pairing.get('pairingToken'),
		pairingExpiresAt: pairing.get('pairingExpiresAt'),
		deviceName: 'Studio laptop',
		publicKeyPem: key.publicKey,
	});
	/** A ticket from a signed challenge, as a returning device gets one. */
	const signIn = async () => {
		const { challenge, signingInput } = await post(
			origin,
			'/api/devices/challenge',
			{ deviceId: enrolled.deviceId },
		);
		const { ticket } = await post(origin, '/api/devices/verify', {
			deviceId: enrolled.deviceId,
			challengeId: challenge.challengeId,
			deviceSignature: sign('sha256', Buffer.from(signingInput), {
				key: key.privateKey,
				padding: 6,
				saltLength: 32,
			}).toString('base64url'),
		});
		return ticket;
	};
	return { origin, admin, enrolled, signIn };
}

async function closedWithin(socket, ms) {
	if (socket.readyState === WebSocket.CLOSED) return true;
	const timeout = new AbortController();
	const closed = await Promise.race([
		once(socket, 'close').then(() => true),
		delay(ms, false, { signal: timeout.signal }),
	]);
	timeout.abort();
	return closed;
}

async function eventually(read, matches) {
	const deadline = Date.now() + 5_000;
	let value = await read();
	while (!matches(value) && Date.now() < deadline) {
		await delay(25);
		value = await read();
	}
	return value;
}

// @covers server-runtime-and-protocol: Pairing roles and device revocation
// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('revoking a device closes every direct connection it has open', {
	timeout: 60_000,
}, async (t) => {
	const { origin, admin, enrolled, signIn } = await pairDevice(t);
	const first = await connect(t, origin, enrolled.ticket, 'device-first');
	const second = await connect(t, origin, await signIn(), 'device-second');
	await first.facade.query('remote-access.status');
	await second.facade.query('remote-access.status');
	// A ticket issued before revocation and not yet used.
	const unused = await signIn();

	const status = await admin.facade.command('remote-access.revoke-device', {
		deviceId: enrolled.deviceId,
	});
	assert.equal(status.pairedDeviceCount, 0);

	for (const { socket, facade } of [first, second]) {
		if (!(await closedWithin(socket, 5_000))) {
			const query = await facade.query('remote-access.status').then(
				() => 'still succeeds',
				(error) => `fails: ${error.message}`,
			);
			assert.fail(
				`the revoked device's socket is still open and its admin query ${query}`,
			);
		}
		await assert.rejects(facade.query('remote-access.status'));
	}
	await assert.rejects(connect(t, origin, unused, 'device-after'));
	assert.equal(admin.socket.readyState, WebSocket.OPEN);
	assert.deepEqual(
		(await admin.facade.query('remote-access.status')).connections,
		[],
	);
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('direct device connections are listed and can be closed from the list', {
	timeout: 60_000,
}, async (t) => {
	const { origin, admin, enrolled, signIn } = await pairDevice(t);
	const status = () => admin.facade.query('remote-access.status');
	assert.deepEqual((await status()).connections, []);

	const first = await connect(t, origin, enrolled.ticket, 'device-first');
	const second = await connect(t, origin, await signIn(), 'device-second');
	const listed = (await status()).connections;
	assert.equal(listed.length, 2);
	assert.equal(new Set(listed.map((entry) => entry.connectionId)).size, 2);
	for (const entry of listed) {
		assert.equal(entry.deviceId, enrolled.deviceId);
		assert.equal(entry.deviceName, 'Studio laptop');
	}

	// A connection that ends by itself leaves the list.
	const third = await connect(t, origin, await signIn(), 'device-third');
	third.socket.close();
	const remaining = await eventually(
		async () => (await status()).connections,
		(connections) => connections.length === 2,
	);
	assert.equal(remaining.length, 2);

	// Closing one listed connection closes all of the device's.
	const closed = await admin.facade.command('remote-access.close-connection', {
		connectionId: remaining[0].connectionId,
	});
	assert.deepEqual(closed.connections, []);
	assert.equal(closed.pairedDeviceCount, 1, 'the device stays trusted');
	assert.equal(await closedWithin(first.socket, 5_000), true);
	assert.equal(await closedWithin(second.socket, 5_000), true);
	await connect(t, origin, await signIn(), 'device-returning');
});

// @covers account-sync: Revoking a device ends sync for the server
// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('resetting the server identity closes every direct device connection', {
	timeout: 60_000,
}, async (t) => {
	const { origin, admin, enrolled, signIn } = await pairDevice(t);
	const first = await connect(t, origin, enrolled.ticket, 'device-first');
	const second = await connect(t, origin, await signIn(), 'device-second');

	const status = await admin.facade.command('remote-access.reset-identity', {});
	assert.equal(status.pairedDeviceCount, 0);
	assert.equal(await closedWithin(first.socket, 5_000), true);
	assert.equal(await closedWithin(second.socket, 5_000), true);
	assert.deepEqual(
		(await admin.facade.query('remote-access.status')).connections,
		[],
	);
});
