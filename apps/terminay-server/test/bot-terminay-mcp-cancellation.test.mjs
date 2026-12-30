import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';

const abortedRequests = [];

// Use the SDK's actual cancellation handling with no control socket or tools.
export async function createTerminayMcpSession({ transport }) {
	const server = new Server({ name: 'reservation-test', version: '1' });
	server.fallbackRequestHandler = (request, { signal }) =>
		new Promise((resolve) => {
			const settleOnAbort = () => {
				abortedRequests.push(request.id);
				resolve({});
			};
			if (signal.aborted) settleOnAbort();
			else signal.addEventListener('abort', settleOnAbort, { once: true });
		});
	await server.connect(transport);
	return server;
}

// @covers mcp-server: Bot relay cancellation releases its request slot
test('a cancellation releases only the reservation for its request', async (t) => {
	const relayUrl = new URL('../dist/mcp/botTerminayMcp.js', import.meta.url);
	const hook = registerHooks({
		resolve(specifier, context, nextResolve) {
			if (specifier === './stdio.js' && context.parentURL === relayUrl.href)
				return { url: import.meta.url, shortCircuit: true };
			return nextResolve(specifier, context);
		},
	});
	const { createBotTerminayMcpRelay } = await import(relayUrl.href).finally(
		() => hook.deregister(),
	);
	const relay = createBotTerminayMcpRelay({ socketPath: '', token: '' });
	t.after(() => relay.close());
	const replies = [];
	const reply = (message) => replies.push(message);
	const handle = (message, connection = 1) =>
		relay.handle(connection, { jsonrpc: '2.0', ...message }, reply);
	const hold = (id, connection) =>
		handle({ id, method: 'test/hold' }, connection);
	const cancel = (params) =>
		handle({ method: 'notifications/cancelled', params });

	hold(1);
	hold(2);
	hold('1');
	hold(0);
	hold('');
	hold(1, 2);
	await setImmediate();

	cancel({ requestId: 2, reason: 123 });
	cancel({ requestId: 'unknown' });
	cancel({ requestId: 0 });
	cancel({ requestId: '' });
	await setImmediate();
	assert.deepEqual(
		abortedRequests,
		[],
		'invalid or ignored cancellations leave calls live',
	);
	assert.deepEqual(replies, []);

	cancel({ requestId: 1 });
	hold(1);
	assert.equal(
		replies.shift()?.error.message,
		'Duplicate request id',
		'the slot is held until SDK dispatch',
	);
	await setImmediate();
	assert.deepEqual(abortedRequests, [1], 'only the target call is aborted');
	assert.deepEqual(
		replies,
		[],
		'the SDK does not reply to a cancelled request',
	);

	// Probe for the reservation using the relay's existing duplicate-ID check.
	hold(1);
	assert.deepEqual(
		replies,
		[],
		'the cancelled request releases one reservation',
	);

	for (const id of [1, 2, '1', 0, '']) {
		hold(id);
		assert.equal(replies.shift()?.error.message, 'Duplicate request id');
	}
	hold(1, 2);
	assert.equal(replies.shift()?.error.message, 'Duplicate request id');
});
