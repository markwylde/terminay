import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const relay = new URL('./fixtures/bot-relay-host.py', import.meta.url);
const adapter = new URL(
	'../../../docker/terminay-bot/bin/terminay-bot-mcp',
	import.meta.url,
);
const maxFrameBytes = 131_072;
const token = 'a'.repeat(64);
const unicode = `${'éЖ─🧪'.repeat(5_500)}\ud800🧪\udfff`;
const encode = (value) => `${JSON.stringify(value)}\n`;
const request = (id, text = '') => ({
	jsonrpc: '2.0',
	id,
	method: 'tools/call',
	params: { name: 'example', arguments: { text } },
});
const reply = (id, text = '') => ({
	jsonrpc: '2.0',
	id,
	result: { content: [{ type: 'text', text }] },
});

function sizedText(bytes, envelope) {
	const prefix = 'é';
	const text =
		prefix + 'a'.repeat(bytes - Buffer.byteLength(encode(envelope(prefix))));
	assert.equal(Buffer.byteLength(encode(envelope(text))), bytes);
	return text;
}

function sizeError(id, kind) {
	return {
		jsonrpc: '2.0',
		id,
		error: {
			code: kind === 'request' ? -32600 : -32603,
			message: `MCP ${kind} exceeds relay limit`,
		},
	};
}

function processFrames(t, script, args, env) {
	const child = spawn('python3', [fileURLToPath(script), ...args], { env });
	const closed = once(child, 'close');
	const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
	const frames = lines[Symbol.asyncIterator]();
	let stderr = '';
	child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr += chunk));
	t.after(async () => {
		lines.close();
		child.kill();
		await closed;
	});
	return {
		send: (frame) => child.stdin.write(encode(frame)),
		async read() {
			const frame = await frames.next();
			if (frame.done) {
				const [code] = await closed;
				assert.fail(
					`Expected a frame, but ${script.pathname.split('/').at(-1)} exited (${code}): ${stderr.trim()}`,
				);
			}
			const bytes = Buffer.byteLength(frame.value) + 1;
			assert.ok(
				bytes <= maxFrameBytes,
				`Forwarded ${bytes} bytes (limit ${maxFrameBytes})`,
			);
			return JSON.parse(frame.value);
		},
	};
}

async function harness(t, mode = 'MCP') {
	const sid = randomBytes(12).toString('hex');
	const path = `/tmp/terminay-mcp-${sid}.sock`;
	const host = processFrames(t, relay, [sid], { PATH: process.env.PATH });
	t.after(() => rmSync(path, { force: true }));
	assert.deepEqual(await host.read(), { ready: true });
	const client = processFrames(
		t,
		adapter,
		mode === 'MCP' ? ['--terminay-mcp'] : [],
		{
			PATH: process.env.PATH,
			[`TERMINAY_${mode}_SOCKET`]: path,
			[`TERMINAY_${mode}_TOKEN`]: token,
		},
	);
	return { host, client };
}

async function expectRequest(host, message) {
	const frame = await host.read();
	assert.notEqual(
		frame.closed,
		true,
		'Relay closed the connection before forwarding the request',
	);
	assert.equal(frame.token, token);
	assert.deepEqual(frame.message, message);
	return frame.connection;
}

async function expectNextCall(host, client, previousConnection) {
	const next = request('next');
	client.send(next);
	const connection = await expectRequest(host, next);
	assert.equal(connection, previousConnection);
	host.send({ connection, message: reply(next.id) });
	assert.deepEqual(await client.read(), reply(next.id));
}

// @covers mcp-server: Bot relay UTF-8 frames
test('a large Unicode MCP reply keeps its contents and the adapter stays connected', {
	timeout: 5000,
}, async (t) => {
	const { host, client } = await harness(t);
	const first = request(1);
	client.send(first);
	const connection = await expectRequest(host, first);
	const message = reply(first.id, unicode);
	const frame = { connection, message };
	assert.ok(Buffer.byteLength(encode(frame)) < maxFrameBytes);
	host.send(frame);
	assert.deepEqual(await client.read(), message);
	await expectNextCall(host, client, connection);
});

// @covers mcp-server: Bot relay UTF-8 frames
test('a large Unicode MCP request reaches the host within the UTF-8 byte limit', {
	timeout: 5000,
}, async (t) => {
	const { host, client } = await harness(t, 'RUNTIME');
	const first = request(1, unicode);
	assert.ok(
		Buffer.byteLength(encode({ connection: 1, token, message: first })) <
			maxFrameBytes,
	);
	client.send(first);
	const connection = await expectRequest(host, first);
	host.send({ connection, message: reply(first.id) });
	assert.deepEqual(await client.read(), reply(first.id));
	await expectNextCall(host, client, connection);
});

// @covers mcp-server: Bot relay UTF-8 frames
test('an MCP request that exceeds a relay envelope limit fails only that call', {
	timeout: 5000,
}, async (t) => {
	const { host, client } = await harness(t);
	const first = request(1);
	client.send(first);
	const connection = await expectRequest(host, first);
	host.send({ connection, message: reply(first.id) });
	assert.deepEqual(await client.read(), reply(first.id));

	const relayFrame = (message) => ({ connection, token, message });
	const socketFrame = (message) => ({ token, message });
	const exact = request(
		'exact',
		sizedText(maxFrameBytes, (text) => relayFrame(request('exact', text))),
	);
	client.send(exact);
	assert.equal(await expectRequest(host, exact), connection);
	host.send({ connection, message: reply(exact.id) });
	assert.deepEqual(await client.read(), reply(exact.id));

	// One byte too large for the final envelope, then for the socket envelope.
	for (const [id, envelope] of [
		[2, relayFrame],
		[3, socketFrame],
	]) {
		const text = sizedText(maxFrameBytes + 1, (text) =>
			envelope(request(id, text)),
		);
		client.send(request(id, text));
		assert.deepEqual(await client.read(), sizeError(id, 'request'));
	}
	await expectNextCall(host, client, connection);
});

// @covers mcp-server: Bot relay UTF-8 frames
test('oversized uncorrelatable messages are discarded without disturbing the next call', {
	timeout: 5000,
}, async (t) => {
	const { host, client } = await harness(t);
	const first = request(1);
	client.send(first);
	const connection = await expectRequest(host, first);
	host.send({ connection, message: reply(first.id) });
	assert.deepEqual(await client.read(), reply(first.id));

	const notification = (text) => ({
		jsonrpc: '2.0',
		method: 'notifications/message',
		params: { text },
	});
	for (const wrap of [
		(message) => ({ connection, token, message }),
		(message) => ({ token, message }),
	]) {
		const text = sizedText(maxFrameBytes + 1, (text) =>
			wrap(notification(text)),
		);
		client.send(notification(text));
	}
	const response = (text) => reply('server-call', text);
	client.send(response(sizedText(maxFrameBytes, response)));

	const ping = (id) => ({ jsonrpc: '2.0', id, method: 'ping' });
	const longId = sizedText(maxFrameBytes, ping);
	assert.ok(
		Buffer.byteLength(encode(sizeError(longId, 'request'))) > maxFrameBytes,
	);
	client.send(ping(longId));
	await expectNextCall(host, client, connection);
});

// @covers mcp-server: Bot relay UTF-8 frames
test('a reply that grows when re-encoded gets a correlated size error', {
	timeout: 5000,
}, async (t) => {
	const { host, client } = await harness(t);
	const first = request(1);
	client.send(first);
	const connection = await expectRequest(host, first);
	// Python emits these exponents with one more digit than JSON.stringify.
	const result = (text) => ({ text, data: Array(64).fill(1e-7) });
	const envelope = (message) => ({ connection, message });
	const notification = (text) => ({
		jsonrpc: '2.0',
		method: 'notifications/message',
		params: result(text),
	});
	const response = (text) => ({
		jsonrpc: '2.0',
		id: first.id,
		result: result(text),
	});
	host.send(
		envelope(
			notification(
				sizedText(maxFrameBytes, (text) => envelope(notification(text))),
			),
		),
	);
	host.send(
		envelope(
			response(sizedText(maxFrameBytes, (text) => envelope(response(text)))),
		),
	);
	assert.deepEqual(await client.read(), sizeError(first.id, 'response'));
	await expectNextCall(host, client, connection);
});
