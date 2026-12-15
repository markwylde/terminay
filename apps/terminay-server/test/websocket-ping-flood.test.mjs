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
// The cap counts a pong until its write completes, so a machine where
// completions lag the reads lets batches pile into a burst and trips it after
// only a few batches (issue #1101). Deferring every completion by this many
// event-loop turns reproduces that machine deterministically: the test then
// fails whenever it paces on reads, and proves the write pacing instead.
const LOADED_RUNNER_WRITE_TURNS = 16;

/**
 * Opens a client of the direct signaling relay, which upgrades before any
 * authentication.
 *
 * `writeTurns` defers each server-side write completion by that many
 * event-loop turns, simulating a loaded runner whose write completions lag the
 * reads. A connection that reads its pongs and pings in sub-cap batches does
 * not need it and runs with the delay off.
 */
async function connectToRelay(t, { writeTurns = 0 } = {}) {
	const relay = createDirectSignalingRelay({
		sessionOrigin: `https://${SESSION_HOST}`,
		managerOrigin: 'https://app.example.test',
	});
	const http = createServer((_request, response) => {
		response.writeHead(404).end();
	});
	// The completed writes and raw server socket of each connection, in
	// connection order. The `write` wrapper is installed before the relay's own
	// socket handling, so it only observes.
	const writesCompleted = [];
	const serverSockets = [];
	http.on('upgrade', (request, socket, head) => {
		const at = writesCompleted.push(0) - 1;
		serverSockets.push(socket);
		const write = socket.write.bind(socket);
		socket.write = (chunk, encodingOrCallback, callback) => {
			let encoding = encodingOrCallback;
			let cb = callback;
			if (typeof encoding === 'function') {
				cb = encoding;
				encoding = undefined;
			}
			// The relay writes each pong as one corked frame whose callback
			// completes the write; the 101 handshake response carries none. Only
			// a completion callback counts, so this is one per answered ping.
			if (typeof cb !== 'function') return write(chunk, encoding);
			if (writeTurns === 0) {
				writesCompleted[at] += 1;
				return write(chunk, encoding, cb);
			}
			let turns = writeTurns;
			const complete = (error) => {
				writesCompleted[at] += 1;
				cb(error);
			};
			const defer = () => {
				if (turns-- > 0) setImmediate(defer);
				else complete();
			};
			return write(chunk, encoding, defer);
		};
		relay.handleUpgrade(request, socket, head);
	});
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
	return {
		relay,
		socket: await connect(),
		connect,
		writesCompleted,
		serverSocket: serverSockets[0],
	};
}

// @covers server-runtime-and-protocol: WebSocket pings cannot exhaust server memory
test('a peer that floods pings without reading the pongs is disconnected', async (t) => {
	const { relay, socket, connect, writesCompleted, serverSocket } =
		await connectToRelay(t, { writeTurns: LOADED_RUNNER_WRITE_TURNS });
	const bystander = await connect();

	// Stop reading: once the kernel buffers fill, every pong the server answers
	// with stays queued on its side.
	socket.pause();
	let closed = false;
	const closes = once(socket, 'close').then(() => {
		closed = true;
	});

	// Send the next batch only once the server has completed writing the
	// previous batch's pongs. The pending-pong cap counts pongs whose write has
	// not completed, so pacing on completed writes - not on the pings the server
	// has read - is what keeps a slow machine from piling batches into a burst.
	// Once the kernel buffers are full the server cannot complete a write at
	// all; the wait ends on that signal - queued bytes the socket cannot hand to
	// the OS - and the remaining pings burst past the cap. No wall-clock bound
	// decides the verdict; the deadline below only stops a stuck server hanging
	// the test, and reports the count instead.
	let sent = 0;
	while (!closed && sent < MAX_PINGS) {
		for (let i = 0; i < BATCH && !closed; i += 1, sent += 1) {
			socket.ping(PING_PAYLOAD);
		}
		const deadline = Date.now() + 10_000;
		// Leave this wait when the server has dropped the peer: it will complete
		// no further writes, and the paused client only notices the drop once
		// the loop keeps pinging.
		while (
			!closed &&
			!serverSocket.destroyed &&
			writesCompleted[0] < sent &&
			serverSocket.writableLength === 0 &&
			serverSocket.writableNeedDrain !== true
		) {
			assert.ok(
				Date.now() < deadline,
				`the server wrote ${writesCompleted[0]} of ${sent} pongs in 10 s`,
			);
			await new Promise((resolveTurn) => setImmediate(resolveTurn));
		}
		await new Promise((resolveTurn) => setImmediate(resolveTurn));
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

// @covers server-runtime-and-protocol: WebSocket pings cannot exhaust server memory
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
