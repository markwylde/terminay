import assert from 'node:assert/strict';
import test from 'node:test';
import { isFileSessionGone } from './fileSessionGone.ts';

const notFound = Object.assign(new Error('requested file resource is unavailable'), { code: 'not_found' });

// @covers file-viewer: Idle file sessions do not limit saves
test('a session the server no longer has is recognised bare or wrapped', () => {
	assert.equal(isFileSessionGone(notFound), true);
	const wrapped = Object.assign(new Error('requested file resource is unavailable', { cause: notFound }), { name: 'ClientOperationError' });
	assert.equal(isFileSessionGone(wrapped), true);
});

test('other failures are not a missing session', () => {
	assert.equal(isFileSessionGone(Object.assign(new Error('file state changed'), { code: 'conflict' })), false);
	assert.equal(isFileSessionGone(new Error('boom')), false);
	assert.equal(isFileSessionGone(undefined), false);
	assert.equal(isFileSessionGone('not_found'), false);
});

// @covers file-viewer: Idle file sessions do not limit saves
test('the Documentation view reopens a gone session but never edits over another draft', async () => {
	const { readFile } = await import('node:fs/promises');
	const panel = await readFile(new URL('./FilePanel.tsx', import.meta.url), 'utf8');
	const reopens = panel.match(/if \(!isFileSessionGone\(error\)\) throw error;[\s\S]{0,400}?openFile\([\s\S]{0,200}?\);\s*(?:\/\/[^\n]*\n\s*)*if \(reopened\.metadata\.dirty\) throw new Error\(REOPENED_SESSION_HAS_DRAFT\);/g) ?? [];
	assert.equal(reopens.length, 2, 'the Documentation save and autosave each reopen once and refuse a dirty session');
	assert.equal((panel.match(/\.then\(mutationState, \(error: unknown\) => \{\s*if \(!isFileSessionGone\(error\)\) throw error;/g) ?? []).length, 2, 'Keep local edits and Reload from disk tolerate a gone session');
});
