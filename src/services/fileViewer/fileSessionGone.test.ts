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
test('the Documentation view opens every session through the check that refuses another draft', async () => {
	const { readFile } = await import('node:fs/promises');
	const panel = await readFile(new URL('../../components/file-viewer/FilePanel.tsx', import.meta.url), 'utf8');
	// Every save path opens through the helper. Only the conflict choice opens
	// without it, because the draft the helper refuses is what that choice acts on.
	const helper = panel.match(/async function openDocumentationSession\([\s\S]*?\n\}/)?.[0] ?? '';
	assert.match(helper, /if \(opened\.metadata\.dirty\) throw new Error\(REOPENED_SESSION_HAS_DRAFT\);/);
	assert.equal((panel.match(/fileViewerClient\.openFile\(/g) ?? []).length, 1, 'only the conflict choice opens without the helper');
	const conflictSession = panel.match(/const documentConflictSession = useCallback\([\s\S]*?\n\t\}, \[/)?.[0] ?? '';
	assert.match(conflictSession, /fileViewerClient\.openFile\(/);
	// A refused open offers the conflict choice instead of leaving autosave stuck.
	assert.equal((panel.match(/await openDocumentationSession\([^;]*\.catch\(offerChoiceOverUnrecordedDraft\)/g) ?? []).length, 2);
	assert.equal((panel.match(/await openDocumentationSession\(/g) ?? []).length, 2, 'the Documentation save and autosave open through the helper');
	assert.equal((panel.match(/if \(!isFileSessionGone\(error\)\) throw error;\s*documentationSessionRef\.current = undefined;\s*session = await openSession\(\);/g) ?? []).length, 2, 'each edit reopens a gone session once');
	// The autosave edits at the panel's session revision, opening one if it has none.
	assert.match(panel, /let session = documentationSessionRef\.current \?\? \(await openSession\(\)\);/);
	// Keep local edits and Reload from disk treat a gone session as having no draft.
	assert.equal((panel.match(/\.then\(mutationState, \(error: unknown\) => \{\s*if \(!isFileSessionGone\(error\)\) throw error;\s*documentationSessionRef\.current = undefined;\s*return ENDED_SESSION_STATE;/g) ?? []).length, 2);
});
