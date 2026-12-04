import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { inflateFrame, TerminayClient } from '@terminay/client-core';
import {
	DEFLATE_FRAMES_CAPABILITY,
	isCompressedFrame,
	wrapCompressedFrame,
} from '@terminay/protocol';
import {
	createDeflateFrameEncoder,
	HeadlessChannelTransport,
	ServerConnection,
} from '../dist/index.js';

class FakeChannel {
	constructor(peer = null) {
		this.label = 'application';
		this.peer = peer;
		this.readyState = 'open';
		this.bufferedAmount = 0;
		this.messages = new Set();
		this.states = new Set();
		this.closed = false;
		this.sent = [];
	}

	send(frame) {
		if (this.readyState !== 'open') throw new Error('channel is not open');
		const copy = new Uint8Array(frame);
		this.sent.push(copy);
		this.peer?.emit(copy);
	}

	close() {
		if (this.closed) return;
		this.closed = true;
		this.readyState = 'closed';
		for (const listener of [...this.states]) listener('closed');
		if (this.peer !== null && !this.peer.closed) this.peer.close();
	}

	onMessage(listener) {
		this.messages.add(listener);
		return () => this.messages.delete(listener);
	}

	onStateChange(listener) {
		this.states.add(listener);
		return () => this.states.delete(listener);
	}

	emit(frame) {
		for (const listener of [...this.messages]) listener(new Uint8Array(frame));
	}
}

// What a redrawing TUI prints: cursor moves, SGR and the same text again.
const REDRAW = Array.from(
	{ length: 500 },
	(_, index) => `\u001b[${(index % 40) + 1};1H\u001b[38;5;${index % 7}m● Working… ${index % 13}\u001b[0m\u001b[K`,
).join('');

async function withConnection(connectionOptions, callback) {
	const clientChannel = new FakeChannel();
	const serverChannel = new FakeChannel(clientChannel);
	clientChannel.peer = serverChannel;
	const summaries = [];
	const server = new ServerConnection(
		new HeadlessChannelTransport(serverChannel),
		{
			serverId: 'server-compression',
			serverVersion: 'test',
			capabilities: [],
			authenticate: ({ hello }) => ({
				clientId: hello.clientId,
				authScope: 'write',
			}),
			queries: {
				'compression.redraw': () => ({ text: REDRAW }),
				'compression.small': () => ({ ok: true }),
			},
		},
		{
			...connectionOptions,
			onTrafficSummary: (summary) => summaries.push(summary),
		},
	);
	const serverTask = server.start();
	const client = new TerminayClient({
		transport: new HeadlessChannelTransport(clientChannel),
		clientId: 'client-compression',
	});
	try {
		const hello = await client.connect();
		return await callback({ client, hello, wire: serverChannel.sent, summaries });
	} finally {
		await client.close().catch(() => undefined);
		await serverTask.catch(() => undefined);
	}
}

test('a client that can inflate asks for compressed frames in its hello', async () => {
	await withConnection({ compressFrames: true }, async ({ wire }) => {
		// The hello is the first frame the server sends and is never compressed.
		assert.equal(isCompressedFrame(wire[0]), false);
	});
	// Node has DecompressionStream, so the client advertised the capability.
	const helloCapabilities = [];
	const clientChannel = new FakeChannel();
	const serverChannel = new FakeChannel(clientChannel);
	clientChannel.peer = serverChannel;
	const server = new ServerConnection(new HeadlessChannelTransport(serverChannel), {
		serverId: 'server-compression',
		serverVersion: 'test',
		capabilities: [],
		authenticate: ({ hello }) => {
			helloCapabilities.push(...hello.capabilities);
			return { clientId: hello.clientId, authScope: 'write' };
		},
	});
	const serverTask = server.start();
	const client = new TerminayClient({
		transport: new HeadlessChannelTransport(clientChannel),
		clientId: 'client-capability',
	});
	await client.connect();
	await client.close();
	await serverTask.catch(() => undefined);
	assert.ok(helloCapabilities.includes(DEFLATE_FRAMES_CAPABILITY));
});

test('a large result crosses a compressing route compressed and arrives identical', async () => {
	await withConnection({ compressFrames: true }, async ({ client, wire }) => {
		const before = wire.length;
		const result = await client.query('compression.redraw', {});
		assert.equal(result.result.text, REDRAW);
		const sent = wire.slice(before);
		assert.ok(sent.some(isCompressedFrame), 'the result frame is compressed');
		const wireBytes = sent.reduce((sum, frame) => sum + frame.byteLength, 0);
		assert.ok(wireBytes * 5 < REDRAW.length, `${wireBytes} wire bytes for ${REDRAW.length}`);
		// A small result is not worth compressing.
		const small = wire.length;
		assert.deepEqual((await client.query('compression.small', {})).result, { ok: true });
		assert.equal(wire.slice(small).some(isCompressedFrame), false);
	});
});

test('a route that does not compress sends plain frames to the same client', async () => {
	await withConnection({}, async ({ client, wire }) => {
		const result = await client.query('compression.redraw', {});
		assert.equal(result.result.text, REDRAW);
		assert.equal(wire.some(isCompressedFrame), false);
	});
});

test('the traffic summary counts original and wire bytes per kind', async () => {
	const summaries = await withConnection(
		{ compressFrames: true },
		async ({ client, summaries }) => {
			await client.query('compression.redraw', {});
			return summaries;
		},
	);
	// The connection closes inside withConnection, which reports once more.
	await new Promise((resolve) => setTimeout(resolve, 10));
	const final = summaries.find((summary) => summary.final);
	assert.ok(final !== undefined, 'a final summary is reported on close');
	assert.equal(final.compressed, true);
	const redraw = final.kinds.find((kind) => kind.kind === 'result:compression.redraw');
	assert.ok(redraw !== undefined);
	assert.equal(redraw.frames, 1);
	assert.ok(redraw.bytes > REDRAW.length);
	assert.ok(redraw.wireBytes * 5 < redraw.bytes);
	assert.ok(final.kinds.some((kind) => kind.kind === 'server_hello'));
});

test('the encoder leaves small and incompressible frames alone', () => {
	const encode = createDeflateFrameEncoder();
	const small = new Uint8Array(100).fill(65);
	assert.equal(encode(small), small);
	const noise = new Uint8Array(randomBytes(4096));
	assert.equal(isCompressedFrame(encode(noise)), false);
});

test('a compressed frame that lies about its length is refused', async () => {
	const original = new TextEncoder().encode('x'.repeat(10_000));
	const deflated = new Uint8Array(deflateRawSync(original));
	await assert.rejects(
		inflateFrame(wrapCompressedFrame(100, deflated), 1024 * 1024),
		/past its declared length/,
	);
	await assert.rejects(
		inflateFrame(wrapCompressedFrame(20_000, deflated), 1024 * 1024),
		/short of its declared length/,
	);
	await assert.rejects(
		inflateFrame(wrapCompressedFrame(original.byteLength, deflated), 1024),
		/frame limit/,
	);
	assert.deepEqual(
		await inflateFrame(wrapCompressedFrame(original.byteLength, deflated), 1024 * 1024),
		original,
	);
});
