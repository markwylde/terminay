import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPresentationPasses } from './presentationPasses.ts';

/** A window whose clock and frames move only when the test says so. */
function windowWith(run: () => number) {
	let now = 0;
	let handles = 0;
	let passes = 0;
	const pending = new Map<number, { at: number; callback: () => void }>();
	const queue = (callback: () => void, delayMs: number): number => {
		handles += 1;
		pending.set(handles, { at: now + delayMs, callback });
		return handles;
	};
	const drop = (handle: number): void => {
		pending.delete(handle);
	};
	const scheduler = createPresentationPasses({
		run: () => {
			passes += 1;
			return run();
		},
		requestFrame: (callback) => queue(callback, 16),
		cancelFrame: drop,
		setTimer: queue,
		clearTimer: drop,
		now: () => now,
	});
	return {
		scheduler,
		passes: () => passes,
		pending: () => pending.size,
		advance(ms: number) {
			const end = now + ms;
			for (;;) {
				const next = [...pending].sort((a, b) => a[1].at - b[1].at)[0];
				if (next === undefined || next[1].at > end) break;
				pending.delete(next[0]);
				now = next[1].at;
				next[1].callback();
			}
			now = end;
		},
	};
}

test('a workspace that is ready long after the projection still shows its terminal', () => {
	let ready = false;
	let shown = false;
	const window = windowWith(() => {
		shown = ready;
		return shown ? 0 : 1;
	});
	window.scheduler.projectionChanged(1);
	window.advance(30_000);
	assert.equal(shown, false);
	assert.equal(window.pending(), 0, 'nothing repeats for ever');

	ready = true;
	window.scheduler.workspaceReady();
	window.advance(16);
	assert.equal(shown, true);
	assert.equal(window.pending(), 0);
});

test('a terminal that this window never shows does not keep it busy', () => {
	const window = windowWith(() => 1);
	window.scheduler.projectionChanged(1);
	window.advance(3_000);
	const settled = window.passes();
	window.advance(60_000);
	assert.equal(window.passes(), settled);
});

test('the same revision published again does not extend the repeats', () => {
	const window = windowWith(() => 1);
	window.scheduler.projectionChanged(1);
	window.advance(3_000);
	const settled = window.passes();
	window.scheduler.projectionChanged(1);
	window.advance(3_000);
	assert.equal(window.passes(), settled + 1);
});

test('one pass is pending at a time, and none before a projection or after disposal', () => {
	const window = windowWith(() => 0);
	window.scheduler.workspaceReady();
	assert.equal(window.pending(), 0);
	window.scheduler.projectionChanged(1);
	window.scheduler.workspaceReady();
	window.scheduler.projectionChanged(2);
	assert.equal(window.pending(), 1);
	window.advance(100);
	assert.equal(window.passes(), 1);
	window.scheduler.projectionChanged(3);
	window.scheduler.dispose();
	window.scheduler.workspaceReady();
	window.advance(100);
	assert.equal(window.passes(), 1);
	assert.equal(window.pending(), 0);
});
