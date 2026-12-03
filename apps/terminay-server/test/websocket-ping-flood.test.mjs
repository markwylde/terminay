import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { WebSocket } from 'ws';
import { createDirectSignalingRelay } from '../dist/remote/directSignalingRelay.js';

const SESSION_HOST = 'box.example.test:8443';

// A peer that floods pings and never reads the pongs makes the server queue one
// pong per ping in memory. The server must drop that peer instead of buffering
// without bound (GHSA-37g9-w4hg-h9qr).
// A paused peer on loopback is dropped after roughly 20,000 pings, once the
// kernel buffers are full; a reading peer survives all of these.
const MAX_PINGS = 200_000;
const PING_PAYLOAD = Buffer.alloc(125, 0x61);
// Under ws's cap of 60 pending automatic pongs, so a batch alone never trips it:
// only pongs the server cannot write, because the peer stopped reading, do.
const BATCH = 30;

/** Opens a client of the direct signaling relay, which upgrades before any authentication. */
async function connectToRelay(t) {
	const relay = createDirectSignalingRelay({
		sessionOrigin: `https://${SESSION_HOST}`,
		managerOrigin: 'https://app.example.test',
	});
	const http = createServer((_request, response) => {
		response.writeHead(404).end();
	});
	http.on('upgrade', (request, socket, head) =>
		relay.handleUpgrade(request, socket, head),
	);
	await new Promise((resolveListen) =>
		http.listen(0, '127.0.0.1', resolveListen),
	);
	const sockets = [];
	t.after(async () => {
		for (const socket of sockets) socket.terminate();
		await relay.close();
		await new Promise((resolveClose) => http.close(resolveClose));
	});
	const connect = async () => {
		const socket = new WebSocket(
			`ws://127.0.0.1:${http.address().port}/signal`,
			{ headers: { host: SESSION_HOST } },
		);
		sockets.push(socket);
		socket.on('error', () => {});
		await once(socket, 'open');
		return socket;
	};
	return { relay, socket: await connect(), connect };
}

test('a peer that floods pings without reading the pongs is disconnected', async (t) => {
	const { relay, socket, connect } = await connectToRelay(t);
	const bystander = await connect();

	// Stop reading: once the kernel buffers fill, every pong the server answers
	// with stays queued on its side.
	socket.pause();
	let closed = false;
	const closes = once(socket, 'close').then(() => {
		closed = true;
	});

	let sent = 0;
	while (!closed && sent < MAX_PINGS) {
		for (let i = 0; i < BATCH && !closed; i += 1, sent += 1) {
			socket.ping(PING_PAYLOAD);
		}
		// Give the server a turn to read the batch and write its pongs, so batches
		// never pile up into a burst past the cap.
		await new Promise((resolveTick) => setTimeout(resolveTick, 1));
	}
	if (!closed) {
		await Promise.race([
			closes,
			new Promise((resolveWait) => setTimeout(resolveWait, 3_000)),
		]);
	}

	assert.equal(
		closed,
		true,
		`the server kept the connection open and queued pongs for ${sent} unread pings`,
	);
	// Dropped for the backlog a paused reader leaves, not for one burst of pings:
	// a burst trips the cap within a few batches.
	assert.ok(
		sent > 1_000,
		`dropped after only ${sent} pings, before the kernel buffers could fill`,
	);
	// Only the flooding peer is dropped; another connection keeps working.
	assert.equal(relay.status().connections, 1);
	assert.equal(bystander.readyState, WebSocket.OPEN);
	bystander.ping();
	await once(bystander, 'pong');
});

test('a peer that reads its pongs and pings in batches under the cap stays connected', async (t) => {
	const { relay, socket } = await connectToRelay(t);
	const closes = once(socket, 'close');
	let pongs = 0;
	socket.on('pong', () => {
		pongs += 1;
	});

	let sent = 0;
	while (sent < 5_000) {
		for (let i = 0; i < BATCH; i += 1, sent += 1) {
			socket.ping(PING_PAYLOAD);
		}
		while (pongs < sent && socket.readyState === WebSocket.OPEN) {
			// Fail at the assertion, not the test timeout, if the server drops us.
			await Promise.race([once(socket, 'pong'), closes]);
		}
	}

	assert.equal(socket.readyState, WebSocket.OPEN);
	assert.equal(pongs, sent);
	assert.equal(relay.status().connections, 1);
});
