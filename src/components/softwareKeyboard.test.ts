import assert from 'node:assert/strict';
import test from 'node:test';

import {
	EMPTY_SOFTWARE_KEYBOARD_BASELINE,
	measureSoftwareKeyboard,
	type SoftwareKeyboardBaseline,
} from './softwareKeyboard.ts';

function run(
	sizes: ReadonlyArray<readonly [width: number, height: number]>,
	hasEditableFocus = true,
): boolean[] {
	let baseline: SoftwareKeyboardBaseline = EMPTY_SOFTWARE_KEYBOARD_BASELINE;
	return sizes.map(([width, height]) => {
		const next = measureSoftwareKeyboard(
			baseline,
			{ width, height },
			hasEditableFocus,
		);
		baseline = next.baseline;
		return next.isVisible;
	});
}

// @covers workspace-and-project-tabs: Bottom compact chrome row gives way to the software keyboard
test('a viewport more than 150px shorter than its tallest is a keyboard', () => {
	assert.deepEqual(
		run([
			[390, 740],
			[390, 600],
			[390, 440],
			[390, 740],
		]),
		[false, false, true, false],
	);
});

test('a rotation starts the tallest height again', () => {
	assert.deepEqual(
		run([
			[390, 740],
			[740, 390],
			[740, 200],
		]),
		[false, false, true],
	);
});

test('a small width change keeps the baseline', () => {
	assert.deepEqual(
		run([
			[390, 740],
			[400, 440],
		]),
		[false, true],
	);
});

// @covers workspace-and-project-tabs: Bottom compact chrome row gives way to the software keyboard
test('a shorter viewport with nothing editable focused is not a keyboard', () => {
	// A split-screen or a window made shorter leaves the chrome alone.
	assert.deepEqual(
		run(
			[
				[390, 740],
				[390, 360],
			],
			false,
		),
		[false, false],
	);
});
