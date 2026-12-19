import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrangeContextMenuItems } from './contextMenuItems.ts';

const line = { label: '', separator: true };
const item = (label: string) => ({ label });
const danger = (label: string) => ({ label, danger: true });
const drawn = (items: Parameters<typeof arrangeContextMenuItems>[0]) =>
	arrangeContextMenuItems(items).map((each) =>
		each.separator ? '---' : each.label,
	);

// @covers design-system: Context menus are built one way
test('a destructive item in the middle goes last, and the line beside it stays', () => {
	assert.deepEqual(
		drawn([item('Rename'), danger('Delete'), line, item('Copy path')]),
		['Rename', '---', 'Copy path', '---', 'Delete'],
	);
});

// @covers design-system: Context menus are built one way
test('several destructive items keep their order under one line', () => {
	assert.deepEqual(
		drawn([danger('Clear'), item('Open'), line, danger('Delete')]),
		['Open', '---', 'Clear', 'Delete'],
	);
});

// @covers design-system: Context menus are built one way
test('only destructive items draw no line', () => {
	assert.deepEqual(drawn([danger('Clear'), line, danger('Delete')]), [
		'Clear',
		'Delete',
	]);
	assert.deepEqual(
		drawn([danger('Clear'), { ...line, danger: true }, danger('Delete')]),
		['Clear', 'Delete'],
	);
});

// @covers design-system: Context menus are built one way
test('a line is never first, last or beside another', () => {
	assert.deepEqual(
		drawn([line, line, item('Open'), line, line, item('Copy'), line, line]),
		['Open', '---', 'Copy'],
	);
	assert.deepEqual(drawn([item('Open'), line, danger('Delete')]), [
		'Open',
		'---',
		'Delete',
	]);
	assert.deepEqual(drawn([line]), []);
});

// @covers design-system: Context menus are built one way
test('items already in order are left as they are', () => {
	const items = [item('Open'), line, item('Copy')];
	assert.deepEqual(arrangeContextMenuItems(items), items);
});
