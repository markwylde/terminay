import assert from 'node:assert/strict';
import test from 'node:test';
import {
	ACTIVATING_EVENTS,
	PREVIEW_GESTURE_WINDOW_MS,
	previewFocusWasInvited,
	previewGestureInFrame,
	watchHostInput,
} from './previewGesture.ts';

const inFrame = { hostActive: true, frameFocused: true, now: 20_000, lastHostInputAt: 0 };

test('a gesture in the focused preview frame counts', () => {
	assert.equal(previewGestureInFrame(inFrame), true);
});

test('no live activation means no gesture', () => {
	assert.equal(previewGestureInFrame({ ...inFrame, hostActive: false }), false);
});

test('a gesture elsewhere in Terminay does not count for the preview', () => {
	assert.equal(previewGestureInFrame({ ...inFrame, lastHostInputAt: 19_000 }), false);
	assert.equal(
		previewGestureInFrame({ ...inFrame, lastHostInputAt: 20_000 - PREVIEW_GESTURE_WINDOW_MS + 1 }),
		false,
	);
	assert.equal(
		previewGestureInFrame({ ...inFrame, lastHostInputAt: 20_000 - PREVIEW_GESTURE_WINDOW_MS }),
		true,
	);
});

test('a frame without focus did not receive the gesture', () => {
	assert.equal(previewGestureInFrame({ ...inFrame, frameFocused: false }), false);
});

test('the watcher records trusted workspace input and stops cleanly', () => {
	const listeners = new Map<string, (event: { isTrusted: boolean }) => void>();
	const target = {
		addEventListener(type: string, listener: (event: { isTrusted: boolean }) => void) {
			listeners.set(type, listener);
		},
		removeEventListener(type: string) {
			listeners.delete(type);
		},
	};
	let now = 1_000;
	const watch = watchHostInput(target, () => now);
	assert.deepEqual([...listeners.keys()], [...ACTIVATING_EVENTS]);
	assert.equal(watch.lastInputAt(), 1_000);
	now = 9_000;
	listeners.get('pointerdown')?.({ isTrusted: false });
	assert.equal(watch.lastInputAt(), 1_000);
	listeners.get('keydown')?.({ isTrusted: true });
	assert.equal(watch.lastInputAt(), 9_000);
	watch.stop();
	assert.equal(listeners.size, 0);
});

test('focus entering the frame is invited by a pointer over it or a recent workspace key', () => {
	assert.equal(previewFocusWasInvited({ pointerOverFrame: true, now: 50_000, lastHostKeyAt: 0 }), true);
	assert.equal(previewFocusWasInvited({ pointerOverFrame: false, now: 50_000, lastHostKeyAt: 49_500 }), true);
	assert.equal(previewFocusWasInvited({ pointerOverFrame: false, now: 50_000, lastHostKeyAt: 40_000 }), false);
});

test('the watcher remembers the last workspace key separately', () => {
	const listeners = new Map<string, (event: { isTrusted: boolean; type?: string }) => void>();
	const target = {
		addEventListener(type: string, listener: (event: { isTrusted: boolean; type?: string }) => void) {
			listeners.set(type, listener);
		},
		removeEventListener() {},
	};
	let now = 100;
	const watch = watchHostInput(target, () => now);
	assert.equal(watch.lastKeyAt(), Number.NEGATIVE_INFINITY);
	now = 200;
	listeners.get('pointerdown')?.({ isTrusted: true, type: 'pointerdown' });
	assert.equal(watch.lastKeyAt(), Number.NEGATIVE_INFINITY);
	now = 300;
	listeners.get('keydown')?.({ isTrusted: true, type: 'keydown' });
	assert.equal(watch.lastKeyAt(), 300);
	assert.equal(watch.lastInputAt(), 300);
});
