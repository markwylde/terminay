import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
	dropSocketWhenSilent,
	signalingRetryDelayMs,
} from '../dist/remote/hostedSignalingRecovery.js';

function watched(silenceMs, relay = { pings: false }) {
	const socket = new EventEmitter();
	socket.terminated = 0;
	socket.terminate = () => {
		socket.terminated += 1;
	};
	const clock = {
		time: 0,
		pending: undefined,
		now: () => clock.time,
		setTimeout: (callback, ms) => {
			clock.pending = { callback, at: clock.time + ms };
			return clock.pending;
		},
		clearTimeout: (timer) => {
			if (clock.pending === timer) clock.pending = undefined;
		},
		/** Fire the deadline `late` ms after it came due. */
		fire: (late = 0) => {
			const { callback, at } = clock.pending;
			clock.pending = undefined;
			clock.time = at + late;
			callback();
		},
	};
	dropSocketWhenSilent(socket, silenceMs, relay, clock);
	return { clock, socket };
}

test('only a relay that has pinged is judged silent', () => {
	const { clock, socket } = watched(75_000);
	assert.equal(clock.pending, undefined);
	socket.emit('ping');
	clock.fire();
	assert.equal(socket.terminated, 1);
});

test('a later socket to a relay that pings is watched from when it opens', () => {
	const relay = { pings: false };
	watched(75_000, relay).socket.emit('ping');
	const { clock, socket } = watched(75_000, relay);
	socket.emit('open');
	clock.fire();
	assert.equal(socket.terminated, 1);
});

test('time the server slept does not count as silence', () => {
	const { clock, socket } = watched(75_000);
	socket.emit('ping');
	clock.fire(600_000);
	assert.equal(socket.terminated, 0);
	clock.fire();
	assert.equal(socket.terminated, 1);
});

test('a closed socket leaves no deadline behind', () => {
	const { clock, socket } = watched(75_000);
	socket.emit('ping');
	socket.emit('close');
	assert.equal(clock.pending, undefined);
});

test('the retry delay grows from 2 s to 30 s', () => {
	assert.deepEqual(
		[1, 2, 3, 4, 5, 20].map((n) => signalingRetryDelayMs(n, 2_000)),
		[2_000, 4_000, 8_000, 16_000, 30_000, 30_000],
	);
});
