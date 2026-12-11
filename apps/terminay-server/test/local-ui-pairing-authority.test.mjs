import assert from 'node:assert/strict';
import { request } from 'node:http';
import { Server } from 'node:net';
import { networkInterfaces } from 'node:os';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createLocalUiServer } from '../dist/index.js';

/**
 * Issue #1009: pairing authority on the authenticated listener is for this
 * machine only. The listener refuses HTTP enrolment and the pairing token as a
 * bearer to any peer whose kernel-reported address is not loopback, whatever
 * headers it sends. Device tickets still work from anywhere. Runs against
 * LocalUiServer alone, so it needs no WebRTC runtime.
 *
 * The test connects over loopback and gives each accepted socket the peer
 * address a case names, so a "LAN" peer is exercised on any runner. One test at
 * the end uses a real non-loopback interface where the machine has one.
 */

const PAIRING_TOKEN = 'pairing-token-0123456789abcdef';
const DEVICE_TICKET = 'device-ticket-0123456789abcdef';
const ALLOWED_WEB_ORIGIN = 'https://app.example.test';
const LAN_PEER = '192.168.1.66';

/** Peer address to present for sockets accepted on a port, by port. */
const simulatedPeers = new Map();
const originalEmit = Server.prototype.emit;
Server.prototype.emit = function emit(event, socket, ...rest) {
	if (event === 'connection' && simulatedPeers.has(socket?.localPort)) {
		const address = simulatedPeers.get(socket.localPort);
		Object.defineProperty(socket, 'remoteAddress', {
			configurable: true,
			get: () => address,
		});
	}
	return originalEmit.call(this, event, socket, ...rest);
};

function asPeer(port, address) {
	simulatedPeers.set(port, address);
}

async function startListener(
	t,
	{ deviceAuthentication = true, authTokenAvailable } = {},
) {
	const enrolments = [];
	const server = createLocalUiServer({
		serverId: 'pairing-authority-server',
		serverVersion: '1.0.0',
		host: '127.0.0.1',
		port: 0,
		authToken: PAIRING_TOKEN,
		...(authTokenAvailable === undefined ? {} : { authTokenAvailable }),
		allowedWebOrigins: [ALLOWED_WEB_ORIGIN],
		acceptCredential: (token) => token === DEVICE_TICKET,
		...(deviceAuthentication
			? {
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
				}
			: {}),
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
	t.after(async () => {
		simulatedPeers.delete(address.port);
		await server.stop();
	});
	return { port: address.port, enrolments };
}

function send(port, path, { method = 'GET', headers = {}, body, host } = {}) {
	return new Promise((resolveResponse, reject) => {
		const payload = body === undefined ? undefined : Buffer.from(body, 'utf8');
		const req = request(
			{
				host: host ?? '127.0.0.1',
				port,
				path,
				method,
				agent: false,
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
		// A refused peer may be answered before its body is sent.
		req.once('error', (error) =>
			error.code === 'EPIPE' || error.code === 'ECONNRESET'
				? undefined
				: reject(error),
		);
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

function openStream(port, credential, { headers = {}, host } = {}) {
	return new Promise((resolveOpen) => {
		const socket = new WebSocket(
			`ws://${host ?? '127.0.0.1'}:${port}/protocol/stream`,
			[
				'terminay.v1',
				`terminay.auth.${Buffer.from(credential, 'utf8').toString('base64url')}`,
			],
			{ headers },
		);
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

const SPOOFED_HEADERS = [
	{},
	{ origin: 'null' },
	{ origin: 'file://' },
	{ origin: ALLOWED_WEB_ORIGIN },
	{ 'x-forwarded-for': '127.0.0.1' },
	{ 'x-real-ip': '127.0.0.1' },
];

for (const peer of [LAN_PEER, '::ffff:192.168.1.66', '10.0.0.1', undefined]) {
	test(`peer ${String(peer)} is refused HTTP enrolment whatever headers it sends`, async (t) => {
		const { port, enrolments } = await startListener(t);
		asPeer(port, peer);
		for (const headers of [...SPOOFED_HEADERS, { host: `127.0.0.1:${port}` }]) {
			const response = await send(port, '/api/devices/enroll', {
				method: 'POST',
				headers,
				body: enrolment(),
			});
			assert.equal(response.status, 403, JSON.stringify(headers));
			assert.doesNotMatch(response.text, /ticket/u);
		}
		assert.equal(
			enrolments.length,
			0,
			'the enrolment authority is never asked',
		);
	});
}

test('a refused peer is answered before its body is read', async (t) => {
	const { port, enrolments } = await startListener(t);
	asPeer(port, LAN_PEER);
	const malformed = await send(port, '/api/devices/enroll', {
		method: 'POST',
		body: '{not json',
	});
	assert.equal(malformed.status, 403, 'not 400');
	const oversized = await send(port, '/api/devices/enroll', {
		method: 'POST',
		body: JSON.stringify({ pad: 'x'.repeat(256 * 1024) }),
	});
	assert.equal(oversized.status, 403, 'not 413');
	assert.equal(enrolments.length, 0);
});

test('a listener without device authentication still answers 404', async (t) => {
	const { port } = await startListener(t, { deviceAuthentication: false });
	asPeer(port, LAN_PEER);
	const response = await send(port, '/api/devices/enroll', {
		method: 'POST',
		body: enrolment(),
	});
	assert.equal(response.status, 404);
});

for (const peer of ['127.0.0.1', '127.8.9.10', '::1', '::ffff:127.0.0.1']) {
	test(`loopback peer ${peer} enrols with pairing material`, async (t) => {
		const { port, enrolments } = await startListener(t);
		asPeer(port, peer);
		const response = await send(port, '/api/devices/enroll', {
			method: 'POST',
			body: enrolment(),
		});
		assert.equal(response.status, 200, response.text);
		assert.equal(JSON.parse(response.text).deviceId, 'device-1');
		assert.equal(enrolments.length, 1);
	});
}

test('the pairing token is a bearer only from loopback, whatever headers say', async (t) => {
	const { port } = await startListener(t);
	asPeer(port, LAN_PEER);
	for (const headers of SPOOFED_HEADERS) {
		const stream = await openStream(port, PAIRING_TOKEN, { headers });
		assert.deepEqual(
			stream,
			{ opened: false, status: 401 },
			JSON.stringify(headers),
		);
		const http = await send(port, '/api/devices/session', {
			headers: { ...headers, authorization: `Bearer ${PAIRING_TOKEN}` },
		});
		assert.equal(http.status, 401, JSON.stringify(headers));
	}

	asPeer(port, '127.0.0.1');
	assert.equal((await openStream(port, PAIRING_TOKEN)).opened, true);
	const http = await send(port, '/api/devices/session', {
		headers: { authorization: `Bearer ${PAIRING_TOKEN}` },
	});
	assert.notEqual(http.status, 401, 'a loopback HTTP bearer is accepted');
});

test('an approved device ticket is accepted from a network peer', async (t) => {
	const { port } = await startListener(t);
	asPeer(port, LAN_PEER);
	assert.equal((await openStream(port, DEVICE_TICKET)).opened, true);
	const http = await send(port, '/api/devices/session', {
		headers: { authorization: `Bearer ${DEVICE_TICKET}` },
	});
	assert.notEqual(http.status, 401);
});

/**
 * Issue #1010: the pairing token is also bounded by its room's state. When the
 * host reports the room is no longer live, or cannot say, the token is refused
 * even from loopback; device tickets are not affected.
 */
for (const [label, authTokenAvailable] of [
	['reports its room is not live', () => false],
	[
		'cannot read its room state',
		() => {
			throw new Error('pairing store unavailable');
		},
	],
]) {
	test(`the pairing token is refused from loopback when the host ${label}`, async (t) => {
		const { port } = await startListener(t, { authTokenAvailable });
		asPeer(port, '127.0.0.1');
		assert.deepEqual(await openStream(port, PAIRING_TOKEN), {
			opened: false,
			status: 401,
		});
		const http = await send(port, '/api/devices/session', {
			headers: { authorization: `Bearer ${PAIRING_TOKEN}` },
		});
		assert.equal(http.status, 401);
		assert.equal((await openStream(port, DEVICE_TICKET)).opened, true);
	});
}

test('the pairing token is accepted from loopback while the host reports its room is live', async (t) => {
	let checks = 0;
	const { port } = await startListener(t, {
		authTokenAvailable: () => {
			checks += 1;
			return true;
		},
	});
	asPeer(port, '127.0.0.1');
	assert.equal((await openStream(port, PAIRING_TOKEN)).opened, true);
	const http = await send(port, '/api/devices/session', {
		headers: { authorization: `Bearer ${PAIRING_TOKEN}` },
	});
	assert.notEqual(http.status, 401);
	assert.ok(checks >= 2, 'the room state is consulted on each request');
});

function nonLoopbackAddress() {
	for (const entries of Object.values(networkInterfaces()))
		for (const entry of entries ?? [])
			if (entry.family === 'IPv4' && !entry.internal) return entry.address;
	return undefined;
}

test('a real connection from a non-loopback interface is refused pairing authority', {
	skip:
		nonLoopbackAddress() === undefined
			? 'this machine has no non-loopback IPv4 address to connect from'
			: false,
}, async (t) => {
	const network = nonLoopbackAddress();
	const enrolments = [];
	const server = createLocalUiServer({
		serverId: 'pairing-authority-server',
		serverVersion: '1.0.0',
		host: '0.0.0.0',
		port: 0,
		authToken: PAIRING_TOKEN,
		deviceAuthentication: {
			enroll: (input) => {
				enrolments.push(input);
				throw new Error('must not be reached');
			},
			challenge: () => {
				throw new Error('unused');
			},
			verify: () => {
				throw new Error('unused');
			},
		},
	});
	const { port } = await server.start();
	t.after(() => server.stop());
	const response = await send(port, '/api/devices/enroll', {
		method: 'POST',
		host: network,
		body: enrolment(),
	});
	assert.equal(response.status, 403);
	const stream = await openStream(port, PAIRING_TOKEN, { host: network });
	assert.equal(stream.status, 401);
	assert.equal(enrolments.length, 0);
});
