import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	INVITE_LIFETIME_MS,
	inviteEnrolmentPayload,
	inviteJoinPayload,
	inviteRefusalPayload,
	parseInvitedEnrolmentResponse,
	parseServerInvite,
	parseServerInviteSuccessor,
	signWithInvite,
	verifyInviteSignature,
} from '../dist/index.js';

const vectors = JSON.parse(await readFile(new URL('./fixtures/account-sync-vectors.json', import.meta.url), 'utf8'));
const { invite } = vectors.record;
const text = (bytes) => new TextDecoder().decode(bytes);

test('invite payloads and signatures match the fixed vectors', async () => {
	assert.equal(text(inviteJoinPayload(vectors.join)), vectors.joinPayload);
	assert.equal(text(await inviteEnrolmentPayload(vectors.enrol)), vectors.enrolPayload);
	assert.equal(await signWithInvite(invite.privateKey, inviteJoinPayload(vectors.join)), vectors.joinSignature);
	assert.equal(
		await signWithInvite(invite.privateKey, await inviteEnrolmentPayload(vectors.enrol)),
		vectors.enrolSignature,
	);
});

test('Node verifies what WebCrypto signs, and the reverse', async () => {
	const seed = Buffer.from(invite.privateKey, 'base64url');
	const priv = createPrivateKey({
		key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
		format: 'der',
		type: 'pkcs8',
	});
	const pub = createPublicKey(priv);
	const payload = inviteJoinPayload(vectors.join);
	assert.equal(verify(null, payload, pub, Buffer.from(vectors.joinSignature, 'base64url')), true);
	const raw = pub.export({ format: 'jwk' }).x;
	assert.equal(await verifyInviteSignature(raw, payload, vectors.joinSignature), true);
	assert.equal(await verifyInviteSignature(raw, inviteRefusalPayload(vectors.join), vectors.joinSignature), false);
	assert.equal(await verifyInviteSignature(Buffer.alloc(32, 1).toString('base64url'), payload, vectors.joinSignature), false);
	for (const bad of [undefined, '', 'x', `${vectors.joinSignature}A`])
		assert.equal(await verifyInviteSignature(raw, payload, bad), false);
});

test('an enrolment payload binds every input', async () => {
	const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ type: 'spki', format: 'pem' });
	const b = Buffer.alloc(32, 200).toString('base64url');
	for (const change of [
		{ inviteId: 'invite-CCCCCCCCCCCCCCCCCCCCCC' },
		{ clientNonce: b },
		{ serverId: 'server-b' },
		{ hostPublicKey: b },
		{ devicePublicKeyPem: other },
	])
		assert.notEqual(text(await inviteEnrolmentPayload({ ...vectors.enrol, ...change })), vectors.enrolPayload);
});

test('invites are closed and bounded', () => {
	assert.deepEqual(parseServerInvite(invite, vectors.now), invite);
	const { chainId: _chain, ...successor } = invite;
	assert.deepEqual(parseServerInviteSuccessor(successor, vectors.now), successor);
	for (const bad of [
		null,
		[],
		{ ...invite, serverId: 'server-b' },
		{ ...invite, inviteId: 'device-1' },
		{ ...invite, chainId: 'x' },
		{ ...invite, privateKey: 'AAAA' },
		{ ...invite, expiresAt: vectors.now + INVITE_LIFETIME_MS * 2 },
		{ ...invite, expiresAt: '1' },
	])
		assert.throws(() => parseServerInvite(bad, vectors.now), TypeError);
	// A session frame may never name a server, origin or host key.
	for (const extra of ['serverId', 'sessionOrigin', 'hostPublicKey', 'chainId'])
		assert.throws(() => parseServerInviteSuccessor({ ...successor, [extra]: 'x' }, vectors.now), TypeError);
	const response = { deviceId: 'device-1', deviceName: 'Phone', ticket: 'a'.repeat(43), successor };
	assert.deepEqual(parseInvitedEnrolmentResponse(response, vectors.now), response);
	assert.throws(() => parseInvitedEnrolmentResponse({ ...response, ticket: '' }, vectors.now), TypeError);
	assert.throws(() => parseInvitedEnrolmentResponse({ ...response, extra: 1 }, vectors.now), TypeError);
});
