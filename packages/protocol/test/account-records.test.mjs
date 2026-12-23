import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	accountRecordId,
	deriveAccountKeys,
	isDeletedServerRecord,
	openAccountRecord,
	PRODUCTION_HOSTED_ENDPOINTS,
	sealAccountRecord,
} from '../dist/index.js';

const vectors = JSON.parse(await readFile(new URL('./fixtures/account-sync-vectors.json', import.meta.url), 'utf8'));
const { record, sealed, now, subject } = vectors;
const accountKey = Buffer.from(vectors.accountKey, 'base64url');
const keys = await deriveAccountKeys(accountKey, subject);
const open = (stored, using = keys, endpoints = PRODUCTION_HOSTED_ENDPOINTS) =>
	openAccountRecord(using, stored, endpoints, now);

// @covers account-sync: Synced records are encrypted on the device
test('a stored record opens to the fixed vector and hides its server', async () => {
	assert.equal(keys.checkValue, vectors.checkValue);
	assert.equal(await accountRecordId(keys, record.serverId), sealed.id);
	assert.deepEqual(await open(sealed), record);
	const again = await sealAccountRecord(keys, record);
	assert.equal(again.id, sealed.id);
	assert.notEqual(again.ciphertext, sealed.ciphertext);
	const other = await sealAccountRecord(keys, {
		...record,
		serverId: 'another-server-with-a-long-id',
		sessionOrigin: 'https://zz9server77.terminay.com',
		displayName: 'x'.repeat(400),
	});
	assert.equal(other.ciphertext.length, sealed.ciphertext.length);
	assert.notEqual(other.id, sealed.id);
	assert.equal(Buffer.from(other.ciphertext, 'base64url').includes('terminay'), false);
	assert.equal((await open(other)).displayName.length, 80);
});

// @covers account-sync: Records are checked before use
test('an altered, moved or foreign record is refused', async () => {
	const bytes = Buffer.from(sealed.ciphertext, 'base64url');
	for (const index of [0, 1, 13, bytes.length - 1]) {
		const changed = Buffer.from(bytes);
		changed[index] ^= 1;
		await assert.rejects(open({ id: sealed.id, ciphertext: changed.toString('base64url') }));
	}
	const second = await sealAccountRecord(keys, { ...record, serverId: 'server-b' });
	await assert.rejects(open({ id: second.id, ciphertext: sealed.ciphertext }));
	await assert.rejects(open(sealed, await deriveAccountKeys(accountKey, 'subject-2')));
	await assert.rejects(open(sealed, await deriveAccountKeys(Buffer.alloc(32, 8), subject)));
	for (const sessionOrigin of [
		'http://server123.localhost:4000',
		'https://server123.preview.example.com',
		'https://app.terminay.com',
		'https://server123.terminay.com/path',
		'https://server123.terminay.com:444',
		'https://server123.terminay.com.example.com',
	]) {
		const foreign = await sealAccountRecord(keys, { ...record, sessionOrigin });
		await assert.rejects(open(foreign), TypeError, sessionOrigin);
	}
	await assert.rejects(open({ id: sealed.id, ciphertext: 'AAAA' }), TypeError);
});

// @covers account-sync: Records are checked before use
test('a server without an invite and a deletion open to their vectors, at the same length', async () => {
	for (const { record: plain, sealed: stored } of [vectors.withoutInvite, vectors.deleted]) {
		assert.deepEqual(await open(stored), plain);
		const again = await sealAccountRecord(keys, plain);
		assert.equal(again.id, stored.id);
		assert.equal(again.ciphertext.length, sealed.ciphertext.length);
	}
	assert.equal(isDeletedServerRecord(vectors.deleted.record), true);
	assert.equal(isDeletedServerRecord(record), false);
});

// @covers account-sync: Records are checked before use
test('an expired invite leaves the server listed, and mixed shapes are refused', async () => {
	const { invite, ...server } = record;
	assert.deepEqual(await openAccountRecord(keys, sealed, PRODUCTION_HOSTED_ENDPOINTS, invite.expiresAt + 1), server);
	for (const deletedAt of [-1, 1.5, 'now', null])
		await assert.rejects(open(await sealAccountRecord(keys, { serverId: 'server-a', deletedAt })), TypeError);
	const partial = await sealAccountRecord(keys, { ...server, invite: { ...invite, chainId: undefined } });
	await assert.rejects(open(partial), TypeError);
});
