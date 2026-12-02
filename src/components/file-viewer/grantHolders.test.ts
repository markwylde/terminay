import assert from 'node:assert/strict';
import test from 'node:test';
import { grantHolderScope, holdGrant, letGoOfGrant } from './grantHolders.ts';

test('a grant shared by tabs in two folders is given back when the last closes', () => {
	const a = `${grantHolderScope()}:file-1`;
	const b = `${grantHolderScope()}:file-1`;
	assert.notEqual(a, b);
	holdGrant('grant-shared', a);
	holdGrant('grant-shared', b);
	assert.equal(letGoOfGrant('grant-shared', b), false);
	assert.equal(letGoOfGrant('grant-shared', a), true);
});

test('a grant no tab holds, such as one from a restored layout, is given back', () => {
	assert.equal(letGoOfGrant('grant-unknown', 'workspace-x:file-9'), true);
});
