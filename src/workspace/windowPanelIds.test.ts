import assert from 'node:assert/strict';
import test from 'node:test';
import { nextWindowPanelId } from './windowPanelIds.ts';

// @covers workspace-and-project-tabs: File and folder panels
test('no two panels of a window get the same id, whatever their kind', () => {
	const ids = (['file', 'file', 'folder', 'forge-item', 'folder'] as const).map(
		(kind) => nextWindowPanelId(kind),
	);
	assert.equal(new Set(ids).size, ids.length);
	assert.match(ids[0] ?? '', /^file-\d+$/);
	assert.match(ids[2] ?? '', /^folder-\d+$/);
	assert.match(ids[3] ?? '', /^forge-item-\d+$/);
});
