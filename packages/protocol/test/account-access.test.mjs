import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	ACCOUNT_ACCESS_PROOF_LABEL,
	accountAccessCode,
	accountServerProof,
	deriveAccountKeys,
	isAccountAccessCode,
	isAccountProof,
	parseAccountAccessStatus,
} from '../dist/index.js';

const fixture = JSON.parse(await readFile(new URL('./fixtures/account-access-v1.json', import.meta.url), 'utf8'));

// @covers account-sync: Consent is bound to one account by an opaque proof
test('the proof, its digest and its code are fixed for an account, server and host key', async () => {
	assert.equal(fixture.label, ACCOUNT_ACCESS_PROOF_LABEL);
	for (const vector of fixture.vectors) {
		const keys = await deriveAccountKeys(Buffer.from(vector.accountKey, 'base64url'), vector.subject);
		const proof = await accountServerProof(keys, vector);
		assert.equal(proof, vector.proof, vector.name);
		assert.equal(isAccountProof(proof), true);
		assert.equal(createHash('sha256').update(proof).digest('base64url'), vector.proofDigest);
		assert.equal(accountAccessCode(vector.proofDigest), vector.code);
		assert.equal(isAccountAccessCode(vector.code), true);
	}
	assert.equal(new Set(fixture.vectors.map((vector) => vector.proof)).size, fixture.vectors.length);
	const keys = await deriveAccountKeys(new Uint8Array(32), 'subject-1');
	await assert.rejects(accountServerProof(keys, { serverId: 'a\nb', hostPublicKey: fixture.vectors[0].hostPublicKey }), /identity/u);
});

// @covers account-sync: Clients learn eligibility before they upload
test('only an undecided manual server can offer remote approval', () => {
	const offered = { version: 1, access: 'manual-only', canEnable: true };
	assert.deepEqual(parseAccountAccessStatus(offered), offered);
	for (const bad of [
		{ ...offered, access: 'allowed' },
		{ ...offered, canEnable: 1 },
		{ ...offered, extra: true },
	])
		assert.throws(() => parseAccountAccessStatus(bad), /invalid/u);
	for (const { response } of fixture.exchanges.filter((exchange) => exchange.path === '/api/account-access/status'))
		assert.deepEqual(parseAccountAccessStatus(response), response);
	for (const bad of [null, {}, { version: 2, access: 'allowed' }, { version: 1, access: 'yes' }, { version: 1, access: 'allowed', subject: 's' }])
		assert.throws(() => parseAccountAccessStatus(bad), /invalid/u);
});
