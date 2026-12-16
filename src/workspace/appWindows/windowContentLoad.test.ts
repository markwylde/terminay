import assert from 'node:assert/strict';
import test from 'node:test';
import {
	startWindowContentLoad,
	type WindowContentRead,
	type WindowLoadState,
} from './windowContentLoad.ts';

const PART = 256 * 1024;

/** A read whose parts arrive when the test says, as a slow connection's would. */
function heldRead(total: number) {
	const waiting: (() => void)[] = [];
	let options: Parameters<WindowContentRead<string>>[0] | undefined;
	const read: WindowContentRead<string> = async (given) => {
		options = given;
		for (let received = 0; received < total; ) {
			await new Promise<void>((resolve, reject) => {
				waiting.push(resolve);
				given.signal.addEventListener('abort', () => reject(new DOMException('stopped', 'AbortError')), { once: true });
			});
			received = Math.min(total, received + PART);
			given.onProgress(received, total);
		}
		return 'content';
	};
	const next = async (): Promise<void> => {
		for (let attempt = 0; attempt < 20 && waiting.length === 0; attempt += 1) await Promise.resolve();
		waiting.shift()?.();
		await new Promise((resolve) => setImmediate(resolve));
	};
	return { read, next, signal: () => options?.signal };
}

function setup(total: number) {
	let clock = 0;
	const states: (WindowLoadState | undefined)[] = [];
	const held = heldRead(total);
	const load = startWindowContentLoad(held.read, {
		onState: (state) => states.push(state),
		partBytes: PART,
		now: () => clock,
	});
	return { load, states, held, advance: (ms: number) => { clock += ms; } };
}

// @covers terminal-app-windows: A loading window shows its progress and can be stopped
test('a large load shows how much has arrived, part by part, and nothing once it is done', async () => {
	const { load, states, held, advance } = setup(3 * PART);
	advance(400);
	await held.next();
	await held.next();
	assert.deepEqual(states, [
		{ phase: 'loading', received: PART, total: 3 * PART },
		{ phase: 'loading', received: 2 * PART, total: 3 * PART },
	]);
	await held.next();
	assert.deepEqual((await load.done), { kind: 'loaded', value: 'content' });
	assert.equal(states.at(-1), undefined);
});

test('a load that is over quickly, or that fits one part, shows nothing', async () => {
	const quick = setup(3 * PART);
	await quick.held.next();
	await quick.held.next();
	await quick.held.next();
	assert.equal((await quick.load.done).kind, 'loaded');
	assert.deepEqual(quick.states, []);
	const small = setup(PART);
	small.advance(5_000);
	await small.held.next();
	assert.equal((await small.load.done).kind, 'loaded');
	assert.deepEqual(small.states, []);
});

// @covers terminal-app-windows: A loading window shows its progress and can be stopped
test('Stop ends the reads and leaves the load stopped, saying how much arrived', async () => {
	const { load, states, held, advance } = setup(4 * PART);
	advance(400);
	await held.next();
	load.stop();
	assert.equal(held.signal()?.aborted, true);
	assert.deepEqual(await load.done, { kind: 'stopped' });
	assert.deepEqual(states.at(-1), { phase: 'stopped', received: PART, total: 4 * PART });
});

test('a cancelled load reports nothing more, and a failed one clears its bar', async () => {
	const cancelled = setup(4 * PART);
	cancelled.advance(400);
	await cancelled.held.next();
	const before = cancelled.states.length;
	cancelled.load.cancel();
	cancelled.load.stop();
	assert.deepEqual(await cancelled.load.done, { kind: 'cancelled' });
	assert.equal(cancelled.states.length, before);

	const states: (WindowLoadState | undefined)[] = [];
	let clock = 0;
	const failing = startWindowContentLoad(
		async ({ onProgress }) => {
			clock = 1_000;
			onProgress(PART, 4 * PART);
			throw new Error('the window was closed');
		},
		{ onState: (state) => states.push(state), partBytes: PART, now: () => clock },
	);
	const outcome = await failing.done;
	assert.equal(outcome.kind, 'failed');
	assert.deepEqual(states, [{ phase: 'loading', received: PART, total: 4 * PART }, undefined]);
});

test('a load that stalls before its delay is over shows its progress once the delay is over', async () => {
	const states: (WindowLoadState | undefined)[] = [];
	const timers: { ms: number; run: () => void }[] = [];
	const held = heldRead(4 * PART);
	const load = startWindowContentLoad(held.read, {
		onState: (state) => states.push(state),
		partBytes: PART,
		now: () => 100,
		after: (ms, run) => {
			timers.push({ ms, run });
			return () => {};
		},
	});
	// The first part arrives at once, and then nothing more comes.
	await held.next();
	assert.deepEqual(states, []);
	assert.equal(timers.length, 1);
	timers[0].run();
	assert.deepEqual(states, [{ phase: 'loading', received: PART, total: 4 * PART }]);
	load.stop();
	assert.deepEqual(await load.done, { kind: 'stopped' });
});
