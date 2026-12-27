import assert from 'node:assert/strict';
import test from 'node:test';
import { droppedPanelOrder } from '../src/workspace/droppedPanelOrder.ts';

// @covers workspace-and-project-tabs: Panel order is canonical
test('a dropped terminal commits the canonical panels without the device-local tabs', () => {
	assert.deepEqual(droppedPanelOrder(['b', 'file-1', 'a'], 'b', ['a', 'b']), [
		'b',
		'a',
	]);
});

// @covers workspace-and-project-tabs: Panel order is canonical
test('a dropped device-local tab commits nothing, even beside a newer server order', () => {
	assert.equal(
		droppedPanelOrder(['file-1', 'a', 'b'], 'file-1', ['b', 'a']),
		undefined,
	);
});

test('an unchanged order, or a layout missing a canonical panel, commits nothing', () => {
	assert.equal(droppedPanelOrder(['a', 'b'], 'a', ['a', 'b']), undefined);
	assert.equal(droppedPanelOrder(['b', 'a'], 'b', ['a', 'b', 'c']), undefined);
});
