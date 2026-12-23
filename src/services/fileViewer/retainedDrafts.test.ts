import assert from 'node:assert/strict';
import test from 'node:test';
import {
	dropRetainedDraft,
	type RetainedDraft,
	retainDraft,
	retainedDraft,
	retainedDraftFiles,
} from './retainedDrafts.ts';

// @covers file-viewer: Unsaved edits survive a reconnect
test('a folder workspace finds only its own retained file tabs', () => {
	const scope = {
		serverId: 's',
		projectId: 'p',
		folderId: 'general',
		projectRoot: '/repo',
	};
	const location = { ...scope, filePath: '/repo/a.txt' };
	const draft = { mode: 'text' } as unknown as RetainedDraft;
	retainDraft(location, draft);
	assert.equal(retainedDraft(location), draft);
	assert.deepEqual(retainedDraftFiles(scope), [
		{ filePath: '/repo/a.txt', mode: 'text' },
	]);
	for (const other of [
		{ ...scope, serverId: 'other' },
		{ ...scope, projectId: 'other' },
		{ ...scope, folderId: 'other' },
		{ ...scope, projectRoot: '/linked' },
	])
		assert.deepEqual(retainedDraftFiles(other), []);
	dropRetainedDraft(location);
	assert.equal(retainedDraft(location), undefined);
});
