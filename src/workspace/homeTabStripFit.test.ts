import assert from 'node:assert/strict';
import test from 'node:test';
import { fitHomeTabStrip, type HomeTabSpan } from './homeTabStripFit.ts';

/** Tabs laid out from the row's start, each `width` wide with a 4px gap. */
function laidOut(widths: readonly number[], start = 0): HomeTabSpan[] {
	const spans: HomeTabSpan[] = [];
	let left = start;
	for (const width of widths) {
		spans.push({ left, right: left + width });
		left += width + 4;
	}
	return spans;
}

const row = { left: 0, right: 500 };

// @covers workspace-dashboard: Home tab strip never scrolls
test('a row shows only the tabs that fit whole; a cut tab waits in the menu', () => {
	// 0–120, 124–244, 248–368, 372–492, 496–616: the last is cut by the edge.
	const fit = fitHomeTabStrip(row, laidOut([120, 120, 120, 120, 120]), 0);
	assert.deepEqual(fit.shown, [true, true, true, true, false]);
	assert.equal(fit.moveActiveTo, undefined);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('everything fits: every tab is shown and nothing moves', () => {
	const fit = fitHomeTabStrip(row, laidOut([100, 100, 100]), 2);
	assert.deepEqual(fit.shown, [true, true, true]);
	assert.equal(fit.moveActiveTo, undefined);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('a tab in front that does not fit takes the slot of the last tab shown', () => {
	const fit = fitHomeTabStrip(row, laidOut([120, 120, 120, 120, 120, 120]), 5);
	assert.deepEqual(fit.shown, [true, true, true, true, false, false]);
	assert.equal(fit.moveActiveTo, 3);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('half a pixel of rounding at the edge still fits', () => {
	const fit = fitHomeTabStrip(row, [{ left: -0.4, right: 500.4 }], 0);
	assert.deepEqual(fit.shown, [true]);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('a tab in front wider than the row stays first and drawn', () => {
	const fit = fitHomeTabStrip(row, laidOut([600, 100]), 0);
	assert.deepEqual(fit.shown, [true, false]);
	assert.equal(fit.moveActiveTo, undefined);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('when nothing else fits, the tab in front moves to the first slot', () => {
	const fit = fitHomeTabStrip(row, laidOut([600, 600]), 1);
	assert.equal(fit.moveActiveTo, 0);
});

// @covers workspace-dashboard: Home tab strip never scrolls
test('no tab in front: nothing moves', () => {
	const fit = fitHomeTabStrip(row, laidOut([300, 300]), -1);
	assert.deepEqual(fit.shown, [true, false]);
	assert.equal(fit.moveActiveTo, undefined);
});
