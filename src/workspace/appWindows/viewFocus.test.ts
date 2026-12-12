import assert from 'node:assert/strict';
import test from 'node:test';
import { refuseUnlessFocused } from './viewFocus.ts';

/** A frame in a document whose focus is wherever `active` says. */
function frameIn(state: { active: 'frame' | 'terminal'; windowFocused: boolean }) {
	const frame = {} as HTMLIFrameElement;
	const terminal = {};
	Object.assign(frame, {
		ownerDocument: {
			get activeElement() {
				return state.active === 'frame' ? frame : terminal;
			},
			hasFocus: () => state.windowFocused,
		},
	});
	return frame;
}

// @covers terminal-app-windows: A view acts for the user only on the user's gesture
test('a view sends only while its frame holds the focus of a focused window', () => {
	assert.doesNotThrow(() => refuseUnlessFocused(frameIn({ active: 'frame', windowFocused: true })));
	// Loaded with the person still typing in the terminal: refused.
	assert.throws(
		() => refuseUnlessFocused(frameIn({ active: 'terminal', windowFocused: true })),
		/not in use/,
	);
	// The window is in the background.
	assert.throws(
		() => refuseUnlessFocused(frameIn({ active: 'frame', windowFocused: false })),
		/not in use/,
	);
	assert.throws(() => refuseUnlessFocused(null), /not in use/);
});
