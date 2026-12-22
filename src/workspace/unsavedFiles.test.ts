import assert from 'node:assert/strict';
import test from 'node:test';
import { settleUnsavedFiles, type UnsavedFile } from './unsavedFiles.ts';

function file(
	name: string,
	outcome: 'saves' | 'fails' | 'typed-meanwhile',
	log: string[],
): UnsavedFile {
	let dirty = true;
	return {
		name,
		save: async () => {
			log.push(`save ${name}`);
			if (outcome === 'fails') throw new Error(`${name} changed on disk`);
			dirty = outcome === 'typed-meanwhile';
			return true;
		},
		isDirty: () => dirty,
		show: () => log.push(`show ${name}`),
		reportError: (message) => log.push(message),
	};
}

// @covers file-viewer: Unsaved edits are confirmed before close
test('saving several files stops at the first failure and shows it', async () => {
	const log: string[] = [];
	const closes = await settleUnsavedFiles(
		[file('a', 'saves', log), file('b', 'fails', log), file('c', 'saves', log)],
		async (question) => {
			assert.equal(question.title, 'Save changes to 3 files?');
			assert.equal(question.verb, 'Save all');
			return 'verb';
		},
	);
	assert.equal(closes, false);
	assert.deepEqual(log, ['save a', 'save b', 'b changed on disk', 'show b']);
});

// @covers file-viewer: Unsaved edits are confirmed before close
test('edits typed while a save is in flight keep the panel open', async () => {
	const log: string[] = [];
	const closes = await settleUnsavedFiles(
		[file('a', 'typed-meanwhile', log)],
		async () => 'verb',
	);
	assert.equal(closes, false);
	assert.deepEqual(log, ['save a', 'show a']);
});
