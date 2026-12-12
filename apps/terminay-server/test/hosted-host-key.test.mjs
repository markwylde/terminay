import assert from 'node:assert/strict';
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	createDeviceHostReadyMessage,
	createFileHostKeyStore,
	createHostedHostKey,
	createProtectedHostKeyStore,
	DEVICE_HOST_PROOF_LABEL,
	deviceHostProofPayload,
	loadOrCreateHostedHostKey,
	parseHostedHostKey,
	serializeHostedHostKey,
} from '../dist/remote/hostedHostKey.js';

test('a hosted host key signs device-host-ready for the same public key', () => {
	const hostKey = createHostedHostKey();
	const expiresAt = new Date(Date.now() + 60_000).toISOString();
	const message = createDeviceHostReadyMessage({
		expiresAt,
		hostKey,
		sessionId: 'session123',
	});

	assert.equal(message.type, 'device-host-ready');
	assert.equal(message.hostKeyAlgorithm, 'ed25519');
	assert.equal(message.hostPublicKey, hostKey.publicKey);
	assert.equal(message.sessionId, 'session123');
	assert.equal(message.expiresAt, expiresAt);
	assert.equal(
		verify(
			null,
			deviceHostProofPayload({
				expiresAt,
				hostPublicKey: hostKey.publicKey,
				sessionId: 'session123',
			}),
			createPublicKey(hostKey.privateKeyPem),
			Buffer.from(message.hostProof, 'base64url'),
		),
		true,
	);
	assert.match(DEVICE_HOST_PROOF_LABEL, /^terminay remote v1 device host$/u);
});

test('a different host key cannot produce a valid proof for the original public key', () => {
	const original = createHostedHostKey();
	const attacker = createHostedHostKey();
	const expiresAt = new Date(Date.now() + 60_000).toISOString();
	const forged = createDeviceHostReadyMessage({
		expiresAt,
		hostKey: attacker,
		sessionId: 'session123',
	});

	assert.equal(
		verify(
			null,
			deviceHostProofPayload({
				expiresAt,
				hostPublicKey: original.publicKey,
				sessionId: 'session123',
			}),
			createPublicKey(original.privateKeyPem),
			Buffer.from(forged.hostProof, 'base64url'),
		),
		false,
	);
	assert.notEqual(attacker.publicKey, original.publicKey);
});

test('hosted host keys persist across load, and a corrupt file is kept aside and replaced', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-host-key-'));
	const file = join(directory, 'remote-host-key.v1.json');
	try {
		const created = loadOrCreateHostedHostKey(file);
		const loaded = loadOrCreateHostedHostKey(file);
		assert.equal(loaded.publicKey, created.publicKey);
		assert.equal(loaded.privateKeyPem, created.privateKeyPem);
		assert.match(await readFile(file, 'utf8'), /BEGIN PRIVATE KEY/);

		const roundTrip = parseHostedHostKey(JSON.parse(serializeHostedHostKey(created)));
		assert.equal(roundTrip.publicKey, created.publicKey);

		// A corrupt key is a credential store failing closed (ADR-0088): it is
		// kept aside, never rolled back, and a new key means devices pair again.
		const good = await readFile(file, 'utf8');
		for (const bytes of [
			'{"schemaVersion":1,"algorithm":"ed25519"}\n',
			Buffer.alloc(good.length),
			good.slice(0, good.length >> 1),
			'{not json',
		]) {
			await writeFile(file, bytes);
			await writeFile(`${file}.previous`, good);
			const replaced = loadOrCreateHostedHostKey(file);
			assert.notEqual(replaced.publicKey, created.publicKey);
			assert.equal(loadOrCreateHostedHostKey(file).publicKey, replaced.publicKey);
		}
		const names = await readdir(directory);
		assert.equal(
			names.filter((name) => name.startsWith('remote-host-key.v1.json.corrupt-')).length,
			4,
		);
		assert.equal(names.some((name) => name.endsWith('.tmp')), false);

		const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
		assert.throws(
			() =>
				parseHostedHostKey({
					algorithm: 'ed25519',
					privateKeyPem: rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
					schemaVersion: 1,
				}),
			/Hosted host key is invalid/,
		);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

/** A reversible stand-in for OS-protected storage that never stores plaintext. */
function fakeCodec(available) {
	return {
		isAvailable: () => available,
		encrypt: (plainText) => Buffer.from(plainText, 'utf8').map((byte) => byte ^ 0x5a),
		decrypt: (encrypted) => Buffer.from(encrypted).map((byte) => byte ^ 0x5a).toString('utf8'),
	};
}

// @covers remote-access: Protected host key storage
test('without OS-protected storage the host key is refused, and no plaintext key is written', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-protected-host-key-'));
	try {
		const file = join(directory, 'remote-host-key.v2.json');
		const unavailable = createProtectedHostKeyStore({ file, codec: fakeCodec(false) });
		assert.throws(() => unavailable.loadOrCreate(), /OS-protected storage is unavailable/u);
		assert.throws(() => unavailable.rotate(), /OS-protected storage is unavailable/u);
		assert.deepEqual(await readdir(directory), [], 'nothing is written in place of the key');

		// With protected storage the key on disk is only the encrypted envelope.
		const store = createProtectedHostKeyStore({ file, codec: fakeCodec(true) });
		const key = store.loadOrCreate();
		const onDisk = await readFile(file, 'utf8');
		assert.doesNotMatch(onDisk, /PRIVATE KEY/u);
		assert.equal(JSON.parse(onDisk).schemaVersion, 2);
		assert.equal(store.loadOrCreate().publicKey, key.publicKey);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

// @covers remote-access: Protected host key storage
test('the standalone host key file is owner-only inside the data root', { skip: process.platform === 'win32' }, async () => {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-file-host-key-'));
	try {
		const file = join(directory, 'remote', 'remote-host-key.v1.json');
		const store = createFileHostKeyStore(file);
		store.loadOrCreate();
		assert.equal((await stat(file)).mode & 0o777, 0o600);
		store.rotate();
		assert.equal((await stat(file)).mode & 0o777, 0o600);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

// @covers remote-access: Persistence boundaries
test('the host identity signaling receives is the public key and a proof, never the private key', () => {
	const hostKey = createHostedHostKey();
	const message = createDeviceHostReadyMessage({
		expiresAt: new Date(Date.now() + 60_000).toISOString(),
		hostKey,
		sessionId: 'session123',
	});
	assert.deepEqual(Object.keys(message).sort(), [
		'authenticatedTransportVersion',
		'expiresAt',
		'hostKeyAlgorithm',
		'hostProof',
		'hostPublicKey',
		'sessionId',
		'type',
	]);
	const encoded = JSON.stringify(message);
	assert.doesNotMatch(encoded, /PRIVATE KEY/u);
	// Neither the PEM body nor the raw 32-byte Ed25519 seed travels in any form.
	const privateDer = createPrivateKey(hostKey.privateKeyPem).export({ format: 'der', type: 'pkcs8' });
	const seed = privateDer.subarray(-32);
	for (const encoding of ['base64', 'base64url', 'hex'])
		assert.equal(encoded.includes(seed.toString(encoding).replace(/=+$/u, '')), false, encoding);
	assert.equal(message.hostPublicKey, hostKey.publicKey);
});
