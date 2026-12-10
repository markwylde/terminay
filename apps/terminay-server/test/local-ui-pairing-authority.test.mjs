import assert from 'node:assert/strict';
import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createLocalUiServer } from '../dist/index.js';

/**
 * Issue #1009: pairing authority on the authenticated listener is for this
 * machine only. Bound off loopback, the listener refuses HTTP enrolment and the
 * pairing token as a bearer to any peer whose kernel-reported address is not
 * loopback, whatever headers it sends. Device tickets still work from anywhere.
 * Runs against LocalUiServer alone, so it needs no WebRTC runtime.
 */

const PAIRING_TOKEN = 'pairing-token-0123456789abcdef';
const DEVICE_TICKET = 'device-ticket-0123456789abcdef';

function nonLoopbackAddress() {
	for (const entries of Object.values(networkInterfaces()))
		for (const entry of entries ?? [])
			if (entry.family === 'IPv4' && !entry.internal) return entry.address;
	return undefined;
}

const NETWORK_ADDRESS = nonLoopbackAddress();

async function startListener(t) {
	const enrolments = [];
	const server = createLocalUiServer({
		serverId: 'pairing-authority-server',
		serverVersion: '1.0.0',
		host: '0.0.0.0',
		port: 0,
		authToken: PAIRING_TOKEN,
		acceptCredential: (token) => token === DEVICE_TICKET,
		deviceAuthentication: {
			enroll: (input) => {
				enrolments.push(input);
				return {
					deviceId: 'device-1',
					deviceName: input.deviceName,
					ticket: 'A'.repeat(43),
				};
			},
			challenge: () => {
				throw new Error('unused');
			},
			verify: () => {
				throw new Error('unused');
			},
		},
		protocolCore: {
			accept: (transport) => ({
				state: 'new',
				connectionId: 'pairing-authority-connection',
				client: undefined,
				start: async () => {
					await transport.open();
				},
				process: async () => {},
				subscribe: async () => ({
					kind: 'events',
					fromRevision: 0,
					events: [],
					currentRevision: 0,
				}),
				close: async () => transport.close(),
			}),
		},
	});
	const address = await server.start();
	t.after(() => server.stop());
	return { port: address.port, enrolments };
}

function send(host, port, path, { method = 'GET', headers = {}, body } = {}) {
	return new Promise((resolveResponse, reject) => {
		const payload = body === undefined ? undefined : Buffer.from(body, 'utf8');
		const req = request(
			{
				host,
				port,
				path,
				method,
				headers: {
					...(payload === undefined
						? {}
						: {
								'content-type': 'application/json',
								'content-length': String(payload.byteLength),
							}),
					...headers,
				},
			},
			(response) => {
				let text = '';
				response.setEncoding('utf8');
				response.on('data', (chunk) => {
					text += chunk;
				});
				response.on('end', () =>
					resolveResponse({ status: response.statusCode, text }),
				);
			},
		);
		req.once('error', reject);
		req.end(payload);
	});
}

function enrolment() {
	return JSON.stringify({
		pairingSessionId: 'room-1',
		pairingToken: 'secret-from-a-captured-qr',
		pairingExpiresAt: new Date(Date.now() + 60_000).toISOString(),
		deviceName: 'Phone',
		publicKeyPem: '-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----',
	});
}

function openStream(host, port, credential) {
	return new Promise((resolveOpen) => {
		const socket = new WebSocket(`ws://${host}:${port}/protocol/stream`, [
			'terminay.v1',
			`terminay.auth.${Buffer.from(credential, 'utf8').toString('base64url')}`,
		]);
		socket.once('open', () => {
			socket.close();
			resolveOpen({ opened: true });
		});
		socket.once('unexpected-response', (_request, response) => {
			response.resume();
			resolveOpen({ opened: false, status: response.statusCode });
		});
		socket.once('error', () => resolveOpen({ opened: false }));
	});
}

const skipWithoutNetwork =
	NETWORK_ADDRESS === undefined
		? 'this machine has no non-loopback IPv4 address to connect from'
		: false;

test('a network peer is refused HTTP enrolment whatever headers it sends', {
	skip: skipWithoutNetwork,
}, async (t) => {
	const { port, enrolments } = await startListener(t);
	const variants = [
		{},
		{ origin: 'null' },
		{ origin: 'file://' },
		{ origin: `http://${NETWORK_ADDRESS}:${port}` },
		{ 'x-forwarded-for': '127.0.0.1' },
		{ host: `127.0.0.1:${port}` },
	];
	for (const headers of variants) {
		const response = await send(NETWORK_ADDRESS, port, '/api/devices/enroll', {
			method: 'POST',
			headers,
			body: enrolment(),
		});
		assert.equal(response.status, 403, JSON.stringify(headers));
		assert.doesNotMatch(response.text, /ticket/u);
	}
	// Refused before the body is read: a malformed body is still 403, not 400.
	const malformed = await send(NETWORK_ADDRESS, port, '/api/devices/enroll', {
		method: 'POST',
		body: '{not json',
	});
	assert.equal(malformed.status, 403);
	assert.equal(enrolments.length, 0, 'the enrolment authority is never asked');
});

test('a loopback peer still enrols with pairing material', async (t) => {
	const { port, enrolments } = await startListener(t);
	const response = await send('127.0.0.1', port, '/api/devices/enroll', {
		method: 'POST',
		body: enrolment(),
	});
	assert.equal(response.status, 200, response.text);
	assert.equal(JSON.parse(response.text).deviceId, 'device-1');
	assert.equal(enrolments.length, 1);
});

test('the pairing token is a bearer only from loopback', {
	skip: skipWithoutNetwork,
}, async (t) => {
	const { port } = await startListener(t);
	const network = await openStream(NETWORK_ADDRESS, port, PAIRING_TOKEN);
	assert.deepEqual(network, { opened: false, status: 401 });
	const http = await send(NETWORK_ADDRESS, port, '/api/devices/session', {
		headers: { authorization: `Bearer ${PAIRING_TOKEN}` },
	});
	assert.equal(http.status, 401);

	const local = await openStream('127.0.0.1', port, PAIRING_TOKEN);
	assert.equal(local.opened, true);
});

test('an approved device ticket is accepted from a network peer', {
	skip: skipWithoutNetwork,
}, async (t) => {
	const { port } = await startListener(t);
	const network = await openStream(NETWORK_ADDRESS, port, DEVICE_TICKET);
	assert.equal(network.opened, true);
});
