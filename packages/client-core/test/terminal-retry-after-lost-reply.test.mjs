import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
	TERMINAL_ACKNOWLEDGEMENT_INTERVAL_MS,
	TerminayTerminalClient,
} from '../dist/index.js';

// Issue #879: a terminal stops streaming, its Retry does nothing, and only a
// window reload brings it back.
//
// The server grants a terminal's stream more room only when the client
// acknowledges what it rendered. If one terminal.ack reply never arrives, that
// terminal stops streaming while the connection stays healthy. Every later
// re-attach on the same client (the panel's own recovery, then Retry) used to
// wait on that unanswered ack before it would even ask the server, so it never
// completed. A reload builds a fresh client with nothing to wait on, which is
// why it worked.

const identity = {
	serverId: 'server-a',
	projectId: 'project-a',
	sessionId: 'session-a',
};
const request = { ...identity, clientId: 'client-a' };
const fresh = { ...request, fromPosition: 0, freshPresentation: true };

// Small deadlines so the suite stays fast. The client's defaults are seconds.
const timings = {
	acknowledgementDeadlineMs: 100,
	priorOperationWaitMs: 50,
};

function output(position, text) {
	const bytes = new TextEncoder().encode(text);
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return {
		...identity,
		type: 'output',
		position,
		nextPosition: position + bytes.length,
		bytes: btoa(binary),
		replay: false,
	};
}

/**
 * A transport that loses the replies to some operations: the request is sent
 * and never answered, exactly as a dropped reply looks to the client.
 * `lose` maps an operation to how many of its replies to lose (Infinity for
 * all of them).
 */
function transportThatLosesReplies(lose) {
	const remaining = new Map(Object.entries(lose));
	const calls = [];
	const listeners = new Set();
	const held = [];
	let attachment = 0;
	let current;
	const lost = (operation) => {
		const count = remaining.get(operation) ?? 0;
		if (count <= 0) return false;
		remaining.set(operation, count - 1);
		return true;
	};
	const hold = (value) => new Promise((resolve) => held.push(() => resolve(value)));
	return {
		calls,
		/** Deliver every reply held so far, late. */
		releaseHeld() {
			for (const release of held.splice(0)) release();
		},
		emit(payload) {
			for (const listener of listeners)
				listener({
					subscriptionId: 'sub',
					revision: 1,
					cursor: '1',
					event: 'terminal',
					payload: { ...payload, ...current },
				});
		},
		command(operation, payload) {
			calls.push(operation);
			if (lost(operation)) return hold(null);
			if (operation === 'terminal.attach' || operation === 'terminal.resume') {
				attachment += 1;
				current = {
					attachmentId: `attachment-${attachment}`,
					clientId: payload.clientId,
				};
				return Promise.resolve({
					attachmentId: current.attachmentId,
					presentation: { ...payload.identity, revision: 0, role: 'read_only' },
					fromPosition: payload.fromPosition,
					position: payload.fromPosition,
					events: [],
				});
			}
			return Promise.resolve(null);
		},
		async subscribe() {
			return {
				id: 'sub',
				fromRevision: 0,
				unsubscribe: () => {
					calls.push('events.unsubscribe');
					return lost('events.unsubscribe') ? hold(undefined) : Promise.resolve();
				},
				onEvent(listener) {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			};
		},
	};
}

const SETTLE_MS = 1_000;

async function settles(promise) {
	let timer;
	const outcome = await Promise.race([
		promise.then(
			(value) => ({ settled: true, value }),
			(error) => ({ settled: true, error }),
		),
		new Promise((resolve) => {
			timer = setTimeout(() => resolve({ settled: false }), SETTLE_MS);
		}),
	]);
	clearTimeout(timer);
	return outcome;
}

async function until(predicate) {
	for (let i = 0; i < 100 && !predicate(); i += 1)
		await new Promise((resolve) => setTimeout(resolve, 5));
	assert.ok(predicate());
}

async function attachAndRender(client, transport) {
	const first = await client.attach({ ...request, fromPosition: 0 });
	first.onEvent(() => {});
	transport.emit(output(0, 'abc'));
	assert.equal(first.position, 3);
	return first;
}

/** Attach, render "abc" and acknowledge it, as the panel does. */
async function attachAndAcknowledge(client, transport) {
	const first = await attachAndRender(client, transport);
	const ack = first.ack(3);
	ack.catch(() => {});
	await until(() => transport.calls.includes('terminal.ack'));
	return { first, ack };
}

test('a terminal whose ack reply was lost can still be re-attached and retried on the same client', async () => {
	const transport = transportThatLosesReplies({ 'terminal.ack': Infinity });
	const client = new TerminayTerminalClient(transport, timings);
	await attachAndAcknowledge(client, transport);

	// The server has stopped streaming this terminal. The panel recovers by
	// re-attaching from a fresh presentation on the same client.
	const recovery = await settles(client.resume(fresh));
	// The user presses Retry: another re-attach on the same client.
	const retry = await settles(client.resume(fresh));
	assert.deepEqual(
		{ recoveryCompleted: recovery.settled, retryCompleted: retry.settled },
		{ recoveryCompleted: true, retryCompleted: true },
		'the stream stays stuck and Retry does nothing',
	);
	assert.equal(retry.error, undefined);
	const events = [];
	retry.value.onEvent((event) => events.push(event));
	transport.emit(output(0, 'live'));
	assert.deepEqual(
		events.map((event) => new TextDecoder().decode(event.bytes)),
		['live'],
		'the retried terminal streams again',
	);
});

test('a reload (a fresh client) attaches the same terminal even while the old ack reply is lost', async () => {
	const transport = transportThatLosesReplies({ 'terminal.ack': Infinity });
	const stale = new TerminayTerminalClient(transport, timings);
	await attachAndAcknowledge(stale, transport);

	const reloaded = new TerminayTerminalClient(transport, timings);
	const attach = await settles(reloaded.resume(fresh));
	assert.equal(attach.settled, true);
	assert.equal(attach.error, undefined);
});

test('an acknowledgement with no reply fails within its deadline so the panel can show Retry', async () => {
	const transport = transportThatLosesReplies({ 'terminal.ack': Infinity });
	const client = new TerminayTerminalClient(transport, timings);
	const { ack } = await attachAndAcknowledge(client, transport);
	const outcome = await settles(ack);
	assert.equal(outcome.settled, true, 'the acknowledgement never failed');
	assert.equal(outcome.error?.name, 'TerminalAcknowledgementTimeoutError');
});

test('an acknowledgement deadline found late after a suspension re-arms instead of failing', async (t) => {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
	const transport = transportThatLosesReplies({ 'terminal.ack': Infinity });
	const client = new TerminayTerminalClient(transport, timings);
	const first = await attachAndRender(client, transport);
	const ack = first.ack(3);
	let failure;
	ack.catch((error) => {
		failure = error;
	});
	t.mock.timers.tick(TERMINAL_ACKNOWLEDGEMENT_INTERVAL_MS);
	assert.ok(transport.calls.includes('terminal.ack'));

	// The first deadline fires on wake, sixty seconds after the send.
	t.mock.timers.tick(60_000);
	t.mock.timers.tick(timings.acknowledgementDeadlineMs - 1);
	await setImmediate(); // Drain any rejection through the client's promise chain.
	assert.equal(failure, undefined, 'a suspension was blamed on the server');
	t.mock.timers.tick(1);
	await setImmediate();
	assert.equal(failure?.name, 'TerminalAcknowledgementTimeoutError');
});

for (const operation of ['terminal.detach', 'events.unsubscribe']) {
	test(`a lost ${operation} reply neither blocks nor, arriving late, removes the replacement`, async () => {
		const transport = transportThatLosesReplies({ [operation]: 1 });
		const client = new TerminayTerminalClient(transport, timings);
		await client.attach({ ...request, fromPosition: 0 });
		const replaced = await settles(client.resume(fresh));
		assert.equal(replaced.settled, true, 'the replacement waited on the lost cleanup');
		assert.equal(replaced.error, undefined);
		// The replaced attachment's cleanup finishes late, after the replacement.
		transport.releaseHeld();
		await new Promise((resolve) => setTimeout(resolve, 10));
		// Detaching the replacement must still reach the server: the late
		// cleanup has not removed it from the client.
		const detaches = () => transport.calls.filter((c) => c === 'terminal.detach').length;
		const before = detaches();
		const detach = await settles(replaced.value.detach());
		assert.equal(detach.settled, true);
		assert.equal(detaches(), before + 1, 'the replacement was dropped by the late cleanup');
	});
}

test('a slow but answered attach is never overlapped by the next one', async () => {
	const transport = transportThatLosesReplies({});
	const client = new TerminayTerminalClient(transport, timings);
	await client.attach({ ...request, fromPosition: 0 });
	// Hold the next resume's reply well past the cleanup wait.
	const command = transport.command.bind(transport);
	let releaseSlow;
	transport.command = (operation, payload) => {
		const reply = command(operation, payload);
		if (operation !== 'terminal.resume' || releaseSlow !== undefined) return reply;
		return new Promise((resolve) => {
			releaseSlow = () => resolve(reply);
		});
	};
	const slow = client.resume(fresh);
	await until(() => releaseSlow !== undefined);
	const next = client.resume(fresh);
	await new Promise((resolve) => setTimeout(resolve, timings.priorOperationWaitMs * 4));
	assert.equal(
		transport.calls.filter((c) => c === 'terminal.resume').length,
		1,
		'the next attach was sent while the slow one was still in flight',
	);
	releaseSlow();
	assert.equal((await settles(slow)).error, undefined);
	assert.equal((await settles(next)).error, undefined);
});
