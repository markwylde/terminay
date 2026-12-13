import assert from 'node:assert/strict';
import test from 'node:test';
import {
	DEFAULT_STATUS_BAR_ARRANGEMENT,
	isDefaultStatusBarArrangement,
	normalizeStatusBarArrangement,
	placeStatusBarItem,
	shiftStatusBarItem,
	statusBarPlaceOf,
	unusedStatusBarItems,
} from './statusBarArrangement.ts';

// @covers workspace-status-bar: The status bar is made of items
test('nothing saved is the bar as it has always been', () => {
	assert.deepEqual(normalizeStatusBarArrangement(undefined), DEFAULT_STATUS_BAR_ARRANGEMENT);
	assert.deepEqual(normalizeStatusBarArrangement({ bar: 'x' }), DEFAULT_STATUS_BAR_ARRANGEMENT);
	assert.deepEqual(DEFAULT_STATUS_BAR_ARRANGEMENT.bar, ['focused', 'host', 'pixel', 'remote']);
	assert.deepEqual(unusedStatusBarItems(DEFAULT_STATUS_BAR_ARRANGEMENT), ['space', 'separator']);
	assert.equal(isDefaultStatusBarArrangement(DEFAULT_STATUS_BAR_ARRANGEMENT), true);
});

// @covers workspace-status-bar: The arrangement is kept per device
test('a stored arrangement drops unknown, repeated and misplaced items', () => {
	assert.deepEqual(
		normalizeStatusBarArrangement({
			bar: ['remote', 'nope', 'remote', 'focused', 7],
			popup: ['focused', 'host', 'pixel', 'space'],
		}),
		{ bar: ['remote', 'focused'], popup: ['host'] },
	);
	// An empty bar is a choice, not a missing value.
	assert.deepEqual(normalizeStatusBarArrangement({ bar: [], popup: [] }), { bar: [], popup: [] });
});

test('an item moves between the bar, the popup and not used', () => {
	const inPopup = placeStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'host', 'popup');
	assert.deepEqual(inPopup, { bar: ['focused', 'pixel', 'remote'], popup: ['host'] });
	assert.equal(statusBarPlaceOf(inPopup, 'host'), 'popup');
	const away = placeStatusBarItem(inPopup, 'host', 'away');
	assert.equal(statusBarPlaceOf(away, 'host'), 'away');
	assert.deepEqual(placeStatusBarItem(away, 'host', 'bar', 'focused').bar, [
		'host',
		'focused',
		'pixel',
		'remote',
	]);
	assert.deepEqual(placeStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'space', 'bar', 'host').bar, [
		'focused',
		'space',
		'host',
		'pixel',
		'remote',
	]);
});

// @covers workspace-status-bar: The popup opens from the end of the bar
test('Space and Pixel never go to the popup', () => {
	assert.equal(
		placeStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'pixel', 'popup'),
		DEFAULT_STATUS_BAR_ARRANGEMENT,
	);
	assert.equal(
		placeStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'space', 'popup'),
		DEFAULT_STATUS_BAR_ARRANGEMENT,
	);
});

test('an item steps earlier and later within its place, and stops at the ends', () => {
	const later = shiftStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'focused', 1);
	assert.deepEqual(later.bar, ['host', 'focused', 'pixel', 'remote']);
	assert.equal(isDefaultStatusBarArrangement(later), false);
	assert.deepEqual(shiftStatusBarItem(later, 'focused', -1).bar, DEFAULT_STATUS_BAR_ARRANGEMENT.bar);
	assert.equal(
		shiftStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'focused', -1),
		DEFAULT_STATUS_BAR_ARRANGEMENT,
	);
	assert.equal(
		shiftStatusBarItem(DEFAULT_STATUS_BAR_ARRANGEMENT, 'separator', 1),
		DEFAULT_STATUS_BAR_ARRANGEMENT,
	);
});
