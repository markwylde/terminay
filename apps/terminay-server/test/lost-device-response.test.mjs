import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import {
	createRemoteDevicePersistence,
	createServerInvitePersistence,
} from '../dist/index.js';
import { createRemoteAccessOperations } from '../dist/remote/remoteAccessOperations.js';
import { projectRemoteAccessStatus } from '../dist/remote/remoteAccessStatus.js';
import { createServerRemoteExposure } from '../dist/remote/serverExposure.js';

/** What the server itself holds to after a lost device is revoked. */

const publicKeyPem = () =>
	generateKeyPairSync('rsa', { modulusLength: 2048 })
		.publicKey.export({ type: 'spki', format: 'pem' })
		.toString();

/** A server over the files a real one keeps, so a second call is a restart. */
function server(t, root) {
	const invites = createServerInvitePersistence(root);
	const devices = createRemoteDevicePersistence(root);
	const exposure = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin: 'https://session.example',
		cleanupIntervalMs: 0,
		invites: new ServerInviteAuthority({
			initial: invites.load(),
			persist: invites.save,
		}),
	});
	exposure.devices.restore(devices.load());
	t.after(() => exposure.shutdown());
	return { exposure, save: () => devices.save(exposure.devices.list()) };
}

// @covers lost-device-response: Revocation is one device on one server
test('a revoked device and its kept invite stay refused after a restart, and a hand pairing stays trusted', async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-lost-device-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const first = server(t, root);
	const enrol = () =>
		first.exposure.devices.enroll({
			deviceName: 'Laptop',
			publicKeyPem: publicKeyPem(),
		}).deviceId;
	const lost = enrol();
	const kept = enrol();
	// Invites are minted only for an account the server's owner allowed.
	const proof = 'A'.repeat(43);
	first.exposure.invites.allow(proof);
	const invite = first.exposure.startInviteChain({ proof });

	await first.exposure.revokeDevice(lost);
	first.save();
	const restarted = server(t, root);

	assert.throws(
		() => restarted.exposure.createDeviceChallenge(lost),
		/revoked/u,
	);
	assert.notEqual(
		restarted.exposure.invites.lookup(invite.inviteId)?.state,
		'live',
	);
	assert.ok(restarted.exposure.createDeviceChallenge(kept));
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('the status marks the device that is reading it, and no other', (t) => {
	const root = join(tmpdir(), `terminay-lost-device-unused-${process.pid}`);
	const exposure = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin: 'https://session.example',
		cleanupIntervalMs: 0,
	});
	t.after(async () => {
		await exposure.shutdown();
		await rm(root, { recursive: true, force: true });
	});
	const [reader, other] = [1, 2].map(
		() =>
			exposure.devices.enroll({
				deviceName: 'Laptop',
				publicKeyPem: publicKeyPem(),
			}).deviceId,
	);
	const status = projectRemoteAccessStatus({
		exposure,
		hasSessionOrigin: true,
		readerDeviceId: reader,
	});
	const marked = Object.fromEntries(
		status.pairedDevices.map((device) => [device.deviceId, device.thisDevice]),
	);
	assert.deepEqual(marked, { [reader]: true, [other]: undefined });
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('a device on the server’s own listener is told which record is its own', async () => {
	const status = () => ({
		pairedDevices: [{ deviceId: 'this' }, { deviceId: 'other' }],
		joinedDevices: [],
	});
	const operations = createRemoteAccessOperations(() => ({ status }));
	const answered = await operations.queries['remote-access.status']({
		context: { authScope: 'admin', clientId: 'this' },
	});
	assert.deepEqual(
		answered.pairedDevices.map((device) => device.thisDevice),
		[true, undefined],
	);
});
