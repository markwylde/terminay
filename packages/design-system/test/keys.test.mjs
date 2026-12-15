import assert from 'node:assert/strict';
import test from 'node:test';
import { isImeComposing } from '../dist/index.js';

test('a keydown marked as composing belongs to the IME, whatever its key code', () => {
	assert.equal(isImeComposing({ isComposing: true, keyCode: 13 }), true);
	assert.equal(isImeComposing({ isComposing: true, keyCode: 27 }), true);
});

test('the 229 key code alone marks a composing keydown', () => {
	assert.equal(isImeComposing({ isComposing: false, keyCode: 229 }), true);
	assert.equal(isImeComposing({ keyCode: 229 }), true);
});

test('an ordinary keydown does not belong to the IME', () => {
	assert.equal(isImeComposing({ isComposing: false, keyCode: 13 }), false);
	assert.equal(isImeComposing({}), false);
});

test('a React keyboard event is read through its native event', () => {
	// React's synthetic event has no isComposing of its own.
	assert.equal(
		isImeComposing({
			keyCode: 13,
			nativeEvent: { isComposing: true, keyCode: 13 },
		}),
		true,
	);
	assert.equal(
		isImeComposing({
			keyCode: 229,
			nativeEvent: { isComposing: false, keyCode: 229 },
		}),
		true,
	);
	assert.equal(
		isImeComposing({
			keyCode: 13,
			nativeEvent: { isComposing: false, keyCode: 13 },
		}),
		false,
	);
});
