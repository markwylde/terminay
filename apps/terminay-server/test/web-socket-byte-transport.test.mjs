import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { ServerWebSocketByteTransport } from '../dist/webSocketByteTransport.js';

// @covers server-runtime-and-protocol: Bounded inbound queue on the server WebSocket transport
test('server WebSocket transport fails closed when its inbound queue exceeds its limit', async () => {
	const socket = new FakeSocket();
	const transport = new ServerWebSocketByteTransport(socket, 1024, 4096);
	let failed;
	transport.onStateChange((state, reason) => {
		if (state === 'failed') failed = reason;
	});
	await transport.open();
	assert.equal(transport.state, 'open');

	// Six 1 KiB frames and no consumer reading: the queue would reach 6144
	// bytes, above the 4096-byte limit. An unbounded transport keeps them all.
	for (let index = 0; index < 6; index += 1)
		socket.emit('message', Buffer.alloc(1024, index));

	assert.equal(
		transport.state,
		'failed',
		'the transport fails instead of buffering inbound frames without bound',
	);
	assert.equal(failed?.code, 'resource');
	assert.equal(
		transport.bufferedBytes,
		0,
		'no queued frames are retained after the failure',
	);
	assert.equal(socket.closed, true, 'the failure closes the underlying socket');
});

// @covers server-runtime-and-protocol: Bounded inbound queue on the server WebSocket transport
test('server WebSocket transport retains a frame that exactly fills the queue', async () => {
	const socket = new FakeSocket();
	const transport = new ServerWebSocketByteTransport(socket, 1024, 4096);
	await transport.open();

	for (let index = 0; index < 4; index += 1)
		socket.emit('message', Buffer.alloc(1024, index));

	assert.equal(transport.state, 'open');
	assert.equal(
		transport.bufferedBytes,
		4096,
		'the frame that brings the queue exactly to the limit is retained',
	);

	socket.emit('message', Buffer.alloc(1024, 4));
	assert.equal(transport.state, 'failed', 'the next frame exceeds the limit');
	assert.equal(socket.closed, true);
});

test('server WebSocket transport accepts a later frame once a consumer drains budget', async () => {
	const socket = new FakeSocket();
	const transport = new ServerWebSocketByteTransport(socket, 1024, 4096);
	await transport.open();

	for (let index = 0; index < 4; index += 1)
		socket.emit('message', Buffer.alloc(1024, index));
	assert.equal(transport.bufferedBytes, 4096);

	const iterator = transport.incoming[Symbol.asyncIterator]();
	const first = await iterator.next();
	assert.equal(first.value.byteLength, 1024);
	assert.equal(transport.bufferedBytes, 3072);

	socket.emit('message', Buffer.alloc(1024, 9));
	assert.equal(
		transport.state,
		'open',
		'the freed budget admits the later frame',
	);
	assert.equal(transport.bufferedBytes, 4096);
});

test('server WebSocket transport discards a frame that arrives after it failed', async () => {
	const socket = new FakeSocket();
	const transport = new ServerWebSocketByteTransport(socket, 1024, 4096);
	await transport.open();

	for (let index = 0; index < 5; index += 1)
		socket.emit('message', Buffer.alloc(1024, index));
	assert.equal(transport.state, 'failed');

	// A message already queued below the socket close must not be retained.
	socket.emit('message', Buffer.alloc(1024, 6));
	assert.equal(transport.state, 'failed');
	assert.equal(transport.bufferedBytes, 0);
});

// @covers server-runtime-and-protocol: Bounded inbound queue on the server WebSocket transport
test('server WebSocket transport hands a frame to a waiting consumer without queuing', async () => {
	const socket = new FakeSocket();
	const transport = new ServerWebSocketByteTransport(socket, 1024, 4096);
	await transport.open();

	const iterator = transport.incoming[Symbol.asyncIterator]();
	const pending = iterator.next();
	socket.emit('message', Buffer.alloc(1024, 7));

	const result = await pending;
	assert.equal(result.done, false);
	assert.equal(result.value.byteLength, 1024);
	assert.equal(transport.bufferedBytes, 0);
	assert.equal(transport.state, 'open');
});

class FakeSocket extends EventEmitter {
	readyState = WebSocket.OPEN;
	bufferedAmount = 0;
	closed = false;

	send(_frame, _options, callback) {
		callback?.(null);
	}

	close() {
		if (this.closed) return;
		this.closed = true;
		this.readyState = WebSocket.CLOSED;
		this.emit('close', 1000, Buffer.alloc(0));
	}
}
