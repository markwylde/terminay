import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import {
	createDirectSignalingRelay,
	isLoopbackPeerAddress,
} from '../dist/remote/directSignalingRelay.js';

const SESSION_HOST = 'box.example.test:8443';
const SESSION_ORIGIN = `https://${SESSION_HOST}`;
const MANAGER_ORIGIN = 'https://app.example.test';
/** A test-only header the harness turns into the peer address the relay sees,
 * so a connection can arrive "from the LAN" while the test runs on loopback. */
const PEER_ADDRESS_HEADER = 'x-test-peer-address';
const LAN_PEER = '192.168.1.66';

async function startRelay(overrides = {}) {
	const relay = createDirectSignalingRelay({
		sessionOrigin: SESSION_ORIGIN,
		managerOrigin: MANAGER_ORIGIN,
		...overrides,
	});
	const http = createServer((_request, response) => {
		response.writeHead(404).end();
	});
	http.on('upgrade', (request, socket, head) => {
		const peerAddress = request.headers[PEER_ADDRESS_HEADER];
		if (typeof peerAddress === 'string') {
			Object.defineProperty(socket, 'remoteAddress', {
				configurable: true,
				value: peerAddress,
			});
		}
		relay.handleUpgrade(request, socket, head);
	});
	await new Promise((resolveListen) =>
		http.listen(0, '127.0.0.1', resolveListen),
	);
	const port = http.address().port;
	const open = [];
	return {
		relay,
		port,
		// The listener terminates TLS in production; the routing boundary is the
		// Host header, which is what this drives directly.
		async connect(host = SESSION_HOST, path = '/signal', { peerAddress } = {}) {
			const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, {
				headers: {
					host,
					...(peerAddress === undefined
						? {}
						: { [PEER_ADDRESS_HEADER]: peerAddress }),
				},
			});
			open.push(socket);
			const frames = [];
			const waiters = new Set();
			socket.on('message', (raw) => {
				frames.push(JSON.parse(String(raw)));
				for (const waiter of [...waiters]) waiter();
			});
			await Promise.race([
				once(socket, 'open'),
				once(socket, 'error').then(([error]) => {
					throw error;
				}),
			]);
			return {
				socket,
				frames,
				/** Resolves once `count` frames have arrived on this socket. */
				framesReach: (count) =>
					new Promise((resolveFrames) => {
						const check = () => {
							if (frames.length < count) return;
							waiters.delete(check);
							resolveFrames();
						};
						waiters.add(check);
						check();
					}),
				send: (frame) => socket.send(JSON.stringify(frame)),
				closes: new Promise((resolveClose) =>
					socket.once('close', (code, reason) =>
						resolveClose({ code, reason: String(reason) }),
					),
				),
			};
		},
		async close() {
			for (const socket of open) socket.terminate();
			await relay.close();
			await new Promise((resolveClose) => http.close(resolveClose));
		},
	};
}

// @covers remote-access: Direct self-hosted signaling exposure
test('the relay routes the hosted frame vocabulary between one host and its joining client', async (t) => {
	const harness = await startRelay();
	t.after(() => harness.close());

	const host = await harness.connect();
	host.send({ type: 'host-ready', roomId: 'pair-room' });
	host.send({ type: 'device-host-ready', sessionId: 'session-1' });
	await host.framesReach(2);
	assert.deepEqual(host.frames, [
		{ type: 'host-registered', roomId: 'pair-room' },
		{ type: 'device-host-registered', sessionId: 'session-1' },
	]);
	assert.equal(harness.relay.status().pairingHostRegistered, true);
	assert.equal(harness.relay.status().deviceHostRegistered, true);

	const client = await harness.connect();
	client.send({
		type: 'client-join',
		roomId: 'pair-room',
		clientNonce: 'nonce',
		opaque: { transcript: 'x' },
	});
	await host.framesReach(3);
	// The frame is forwarded exactly as it arrived: nothing in it is parsed
	// beyond the type and the room.
	assert.deepEqual(host.frames[2], {
		type: 'client-join',
		roomId: 'pair-room',
		clientNonce: 'nonce',
		opaque: { transcript: 'x' },
	});

	host.send({ type: 'offer', sdp: 'opaque-offer' });
	await client.framesReach(1);
	assert.deepEqual(client.frames[0], { type: 'offer', sdp: 'opaque-offer' });

	client.send({ type: 'answer', sdp: 'opaque-answer' });
	client.send({ type: 'ice', candidate: 'opaque-candidate' });
	await host.framesReach(5);
	assert.deepEqual(host.frames.slice(3), [
		{ type: 'answer', sdp: 'opaque-answer' },
		{ type: 'ice', candidate: 'opaque-candidate' },
	]);

	// The device plane routes independently of the pairing plane.
	const deviceClient = await harness.connect();
	deviceClient.send({
		type: 'device-join',
		sessionId: 'session-1',
		deviceId: 'device-1',
	});
	await host.framesReach(6);
	host.send({ type: 'device-offer', sdp: 'opaque-device-offer' });
	await deviceClient.framesReach(1);
	// The host's next pairing frame reaches the client straight after its
	// first: the device offer before it went only to the device.
	host.send({ type: 'offer', sdp: 'opaque-offer-2' });
	await client.framesReach(2);
	assert.deepEqual(
		client.frames,
		[
			{ type: 'offer', sdp: 'opaque-offer' },
			{ type: 'offer', sdp: 'opaque-offer-2' },
		],
		'the pairing client must not see device-plane frames',
	);
});

test('a second host registration is refused rather than taking the room over', async (t) => {
	const harness = await startRelay();
	t.after(() => harness.close());

	const host = await harness.connect();
	host.send({ type: 'host-ready', roomId: 'pair-room' });
	await host.framesReach(1);

	const impostor = await harness.connect();
	impostor.send({ type: 'host-ready', roomId: 'other-room' });
	const closed = await impostor.closes;
	assert.equal(closed.code, 1008);
	assert.equal(closed.reason, 'host-already-registered');
	assert.equal(harness.relay.status().pairingRoomId, 'pair-room');

	// The original host keeps the room and keeps routing.
	const client = await harness.connect();
	client.send({ type: 'client-join', roomId: 'pair-room' });
	await host.framesReach(2);
});

test('joins are capped per room and per window, and unknown rooms are refused', async (t) => {
	const harness = await startRelay({
		roomHandshakes: 2,
		handshakeWindowMs: 60_000,
	});
	t.after(() => harness.close());

	const host = await harness.connect();
	host.send({ type: 'host-ready', roomId: 'pair-room' });
	await host.framesReach(1);

	for (let index = 0; index < 2; index += 1) {
		const client = await harness.connect();
		client.send({ type: 'client-join', roomId: 'pair-room' });
		await host.framesReach(index + 2);
	}

	const excess = await harness.connect();
	excess.send({ type: 'client-join', roomId: 'pair-room' });
	const refused = await excess.closes;
	assert.equal(refused.reason, 'handshake-limit');
	// The relay answers the host's next frame on the host's own connection,
	// after anything it would have forwarded from the refused join.
	host.send({ type: 'device-host-ready', sessionId: 'session-1' });
	await host.framesReach(4);
	assert.deepEqual(
		host.frames[3],
		{ type: 'device-host-registered', sessionId: 'session-1' },
		'a capped join never reaches the host',
	);

	const wrongRoom = await harness.connect();
	wrongRoom.send({ type: 'client-join', roomId: 'someone-elses-room' });
	assert.equal((await wrongRoom.closes).reason, 'unknown-room');
});

test('a join with no registered host is refused', async (t) => {
	const harness = await startRelay();
	t.after(() => harness.close());

	const client = await harness.connect();
	client.send({ type: 'client-join', roomId: 'pair-room' });
	assert.equal((await client.closes).reason, 'no-registered-host');
});

// @covers remote-access: Direct self-hosted signaling exposure
test('oversized and unroutable frames never reach a peer', async (t) => {
	const harness = await startRelay({ maxFrameBytes: 1_024 });
	t.after(() => harness.close());

	const host = await harness.connect();
	host.send({ type: 'host-ready', roomId: 'pair-room' });
	await host.framesReach(1);

	const client = await harness.connect();
	client.send({ type: 'client-join', roomId: 'pair-room' });
	await host.framesReach(2);

	client.socket.send(
		JSON.stringify({ type: 'answer', sdp: 'x'.repeat(4_096) }),
	);
	const closed = await client.closes;
	assert.equal(closed.code, 1009, 'an oversized frame closes the connection');

	const noisy = await harness.connect();
	noisy.socket.send('not json');
	assert.equal((await noisy.closes).reason, 'unroutable-frame');
	// The relay answers the host's next frame on the host's own connection,
	// after anything it would have forwarded from either.
	host.send({ type: 'device-host-ready', sessionId: 'session-1' });
	await host.framesReach(3);
	assert.deepEqual(
		host.frames[2],
		{ type: 'device-host-registered', sessionId: 'session-1' },
		'an oversized or unroutable frame is never forwarded',
	);
});

test('the upgrade boundary refuses the manager host, a foreign host, and a foreign path', async (t) => {
	const harness = await startRelay();
	t.after(() => harness.close());

	for (const [host, path] of [
		['app.example.test', '/signal'],
		['attacker.example', '/signal'],
		[SESSION_HOST, '/signal/../admin'],
	]) {
		await assert.rejects(
			() => harness.connect(host, path),
			/socket hang up|Unexpected server response|ECONNRESET/u,
			`${host}${path} must not become a signaling endpoint`,
		);
	}
});

/** The relay's first answer to a peer: the frame it sent, or how it closed. */
function firstAnswer(peer) {
	return Promise.race([
		peer.framesReach(1).then(() => ({ frame: peer.frames[0] })),
		peer.closes.then((closed) => ({ closed })),
	]);
}

// #756: the endpoint is reachable from the LAN, and the real host reopens its
// socket on every pairing refresh. A peer that is not this server must never
// be able to claim either host slot in that window.
// @covers remote-access: Only the server's own host registers on the direct signaling endpoint
test('a peer that is not on loopback cannot take either host slot', async (t) => {
	const harness = await startRelay();
	t.after(() => harness.close());

	const lanPairingHost = await harness.connect(SESSION_HOST, '/signal', {
		peerAddress: LAN_PEER,
	});
	lanPairingHost.send({ type: 'host-ready', roomId: 'attacker-room' });
	assert.deepEqual(
		await firstAnswer(lanPairingHost),
		{ closed: { code: 1008, reason: 'host-registration-needs-loopback' } },
		'a LAN peer must not be acknowledged as the pairing host',
	);

	const lanDeviceHost = await harness.connect(SESSION_HOST, '/signal', {
		peerAddress: LAN_PEER,
	});
	lanDeviceHost.send({ type: 'device-host-ready', sessionId: 'attacker' });
	assert.deepEqual(
		await firstAnswer(lanDeviceHost),
		{ closed: { code: 1008, reason: 'host-registration-needs-loopback' } },
		'a LAN peer must not be acknowledged as the device host',
	);

	assert.equal(harness.relay.status().pairingHostRegistered, false);
	assert.equal(harness.relay.status().deviceHostRegistered, false);

	// The server's own host, which reaches the relay over loopback, still
	// registers both planes.
	const host = await harness.connect();
	host.send({ type: 'host-ready', roomId: 'pair-room' });
	host.send({ type: 'device-host-ready', sessionId: 'session-1' });
	await host.framesReach(2);
	assert.deepEqual(host.frames, [
		{ type: 'host-registered', roomId: 'pair-room' },
		{ type: 'device-host-registered', sessionId: 'session-1' },
	]);

	// A LAN peer remains a client: it can still join the room it was given.
	const client = await harness.connect(SESSION_HOST, '/signal', {
		peerAddress: LAN_PEER,
	});
	client.send({ type: 'client-join', roomId: 'pair-room' });
	await host.framesReach(3);
	assert.equal(host.frames[2].type, 'client-join');
});

// @covers remote-access: Only the server's own host registers on the direct signaling endpoint
test('only kernel-reported loopback addresses count as the server itself', () => {
	for (const address of [
		'127.0.0.1',
		'127.8.9.10',
		'::1',
		'::ffff:127.0.0.1',
		'::FFFF:127.0.0.1',
	]) {
		assert.equal(isLoopbackPeerAddress(address), true, address);
	}
	for (const address of [
		undefined,
		'',
		LAN_PEER,
		'::ffff:192.168.1.66',
		'10.0.0.1',
		'0.0.0.0',
		'::',
		'fe80::1',
		'128.0.0.1',
		'127.0.0',
		'127.0.0.256',
		'127.0.0.1.evil',
		'localhost',
	]) {
		assert.equal(isLoopbackPeerAddress(address), false, String(address));
	}
});
