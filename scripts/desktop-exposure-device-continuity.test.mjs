import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/**
 * Desktop rebuilds its server exposure when it rotates the pairing room,
 * resets identity, or is exposed again at a new session origin. Each rebuilt
 * exposure must carry the devices as they stand now, not as they were loaded
 * at startup: a revoked device stays revoked, and a device paired since
 * startup stays paired (issue #731).
 */

// Inside the repository so the bundle's remaining require() calls resolve
// against its node_modules.
const cacheDir = join(process.cwd(), 'node_modules', '.cache');
await mkdir(cacheDir, { recursive: true });
const outDir = await mkdtemp(join(cacheDir, 'terminay-exposure-devices-'));
test.after(() => rm(outDir, { recursive: true, force: true }));
const outfile = join(outDir, 'serverOwnedExposure.mjs');
await build({
	banner: {
		js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
	},
	bundle: true,
	stdin: {
		contents: `
			export { DesktopServerOwnedExposure } from './electron/remote/serverOwnedExposure.ts';
			export { ServerInviteAuthority } from '@terminay/server-core/remote';
		`,
		resolveDir: process.cwd(),
	},
	format: 'esm',
	logLevel: 'silent',
	outfile,
	platform: 'node',
	target: 'node20',
});
const { DesktopServerOwnedExposure, ServerInviteAuthority } = await import(pathToFileURL(outfile).href);

function publicKeyPem() {
	return generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({
		format: 'pem',
		type: 'spki',
	});
}

function storedDevice(deviceId, deviceName) {
	return {
		deviceId,
		deviceName,
		publicKeyPem: publicKeyPem(),
		createdAt: 1_000,
		lastSeenAt: 1_000,
		revokedAt: null,
	};
}

/** The real exposure and device registry; only the network registration with
 * hosted signaling is replaced. `whileRegistering` runs while a registration
 * is in flight, as a network round trip would let other work run. */
class TestExposure extends DesktopServerOwnedExposure {
	whileRegistering = undefined;

	/** Asked as the account this computer's user allowed. */
	createSyncInvite(chainId, holding, again, proof = PROOF) {
		return super.createSyncInvite(chainId, holding, again, proof);
	}

	async register() {
		const during = this.whileRegistering;
		this.whileRegistering = undefined;
		await during?.();
		return { close: async () => {}, closeDevice: async () => {}, mintPairing: async () => {} };
	}
}

function hostKeyStore() {
	let generation = 0;
	return {
		loadOrCreate: () => ({ generation, publicKey: `key-${generation}` }),
		rotate: () => ({ generation: ++generation, publicKey: `key-${generation}` }),
	};
}

const ORIGIN = 'https://server731.terminay.com';
const PROOF = 'A'.repeat(43);

function createDesktop(change = {}) {
	const current = { origin: ORIGIN };
	const joined = [];
	const persisted = [];
	const desktop = new TestExposure({
		serverId: 'server-731',
		hostKeyStore: hostKeyStore(),
		initialDevices: [
			storedDevice('device-revoked', 'Old phone'),
			storedDevice('device-other', 'Tablet'),
		],
		persistDevices: (devices) => persisted.push(devices),
		onDeviceJoined: (device) => joined.push(device.deviceName),
		resolveSessionOrigin: () => current.origin,
		webrtcRuntimeRoot: outDir,
		...change,
	});
	desktop.allowAccount(PROOF);
	return { current, desktop, joined, persisted };
}

function pair(exposure, deviceId) {
	const paired = exposure.devices.enroll({
		deviceId,
		deviceName: deviceId,
		publicKeyPem: publicKeyPem(),
	});
	assert.equal(paired.revokedAt, null);
}

/** Each device's trust: `trusted`, `revoked`, or `missing`. */
function trust(devices) {
	return Object.fromEntries(
		['device-revoked', 'device-other', 'device-new'].map((deviceId) => {
			const device = devices.find((entry) => entry.deviceId === deviceId);
			return [
				deviceId,
				device === undefined ? 'missing' : device.revokedAt === null ? 'trusted' : 'revoked',
			];
		}),
	);
}

async function revokeAndPair(desktop) {
	await desktop.toggle();
	assert.equal(desktop.getStatus().isRunning, true);
	await desktop.revokeDevice('device-revoked');
	pair(desktop.exposure, 'device-new');
}

/** The live exposure has the expected trust, and so does the next list Desktop
 * saves, written through a real save (revoking `device-other`). */
async function assertCarried(desktop, persisted, expected) {
	assert.deepEqual(trust(desktop.exposure.devices.list()), expected, 'live exposure');
	persisted.length = 0;
	await desktop.revokeDevice('device-other');
	assert.deepEqual(
		trust(persisted.at(-1) ?? []),
		{ ...expected, 'device-other': 'revoked' },
		'next saved device list',
	);
}

const CARRIED = { 'device-revoked': 'revoked', 'device-other': 'trusted', 'device-new': 'trusted' };

// @covers remote-access: Device trust carries across a replaced exposure
test('rotating keeps a revoked device revoked and a newly paired device paired', async () => {
	const { desktop, persisted } = createDesktop();
	await revokeAndPair(desktop);
	await desktop.rotate();
	await assertCarried(desktop, persisted, CARRIED);
	await desktop.shutdown();
});

test('a revoke and a pairing made while rotate connects are kept', async () => {
	const { desktop, persisted } = createDesktop();
	await desktop.toggle();
	desktop.whileRegistering = async () => {
		await desktop.revokeDevice('device-revoked');
		pair(desktop.exposure, 'device-new');
	};
	await desktop.rotate();
	await assertCarried(desktop, persisted, CARRIED);
	await desktop.shutdown();
});

test('exposing again at a new origin keeps the devices as they stand now', async () => {
	const { current, desktop, persisted } = createDesktop();
	await revokeAndPair(desktop);
	await desktop.toggle();
	current.origin = 'https://server732.terminay.com';
	await desktop.toggle();
	assert.equal(desktop.currentSessionOrigin, 'https://server732.terminay.com');
	await assertCarried(desktop, persisted, CARRIED);
	await desktop.shutdown();
});

// @covers remote-access: Device trust carries across a replaced exposure
test('resetting identity while exposed leaves every device revoked after the rotate', async () => {
	const { desktop, persisted } = createDesktop();
	await desktop.toggle();
	pair(desktop.exposure, 'device-new');
	await desktop.resetIdentity();
	const revoked = { 'device-revoked': 'revoked', 'device-other': 'revoked', 'device-new': 'revoked' };
	assert.deepEqual(trust(desktop.exposure.devices.list()), revoked);
	assert.deepEqual(trust(persisted.at(-1) ?? []), revoked);
	await desktop.shutdown();
});

test('a device paired while a reset connects its new exposure is revoked too', async () => {
	const { desktop, persisted } = createDesktop();
	await desktop.toggle();
	desktop.whileRegistering = async () => pair(desktop.exposure, 'device-new');
	await desktop.resetIdentity();
	const revoked = { 'device-revoked': 'revoked', 'device-other': 'revoked', 'device-new': 'revoked' };
	assert.deepEqual(trust(desktop.exposure.devices.list()), revoked, 'live exposure');
	assert.deepEqual(trust(persisted.at(-1) ?? []), revoked, 'saved device list');
	await desktop.shutdown();
});

test('resetting identity before the first exposure revokes the saved devices', async () => {
	const { desktop, persisted } = createDesktop();
	await desktop.resetIdentity();
	const revoked = { 'device-revoked': 'revoked', 'device-other': 'revoked', 'device-new': 'missing' };
	assert.deepEqual(trust(persisted.at(-1) ?? []), revoked, 'saved device list');
	await desktop.toggle();
	assert.deepEqual(trust(desktop.exposure.devices.list()), revoked, 'first exposure');
	await desktop.shutdown();
});

// @covers account-sync: Invites belong to a chain
test('an invite chain and an unanswered arrival carry across a replaced exposure', async () => {
	const { current, desktop, joined: announced } = createDesktop();
	const synced = desktop.createSyncInvite();
	assert.deepEqual(
		{ ...synced, invite: undefined },
		{ serverId: 'server-731', sessionOrigin: ORIGIN, hostPublicKey: 'key-0', invite: undefined },
	);
	await desktop.toggle();
	const joined = desktop.exposure.enrollInvitedDevice({
		inviteId: synced.invite.inviteId,
		deviceName: 'Phone',
		publicKeyPem: publicKeyPem(),
		peerId: 'peer-a',
	});
	await desktop.rotate();
	assert.deepEqual(desktop.getStatus().joinedDevices.map((device) => device.name), ['Phone']);
	assert.equal(desktop.createSyncInvite(synced.invite.chainId).invite.chainId, synced.invite.chainId);
	await desktop.toggle();
	current.origin = 'https://server732.terminay.com';
	await desktop.toggle();
	assert.throws(() => desktop.keepDevice(joined.deviceId, joined.deviceId), { code: 'forbidden' });
	assert.deepEqual(desktop.keepDevice(joined.deviceId).joinedDevices, []);
	await desktop.revokeDevice('device-other');
	assert.throws(() => desktop.createSyncInvite(synced.invite.chainId), { code: 'chain-ended' });
	assert.equal(desktop.syncEndedByRevocation, true);
	assert.deepEqual(announced, ['Phone'], 'the native notification shows once');
	await desktop.shutdown();
});

// @covers account-sync: Revoking a device ends sync for the server
test('resetting identity before the first exposure ends every invite', async () => {
	const { desktop } = createDesktop();
	const { invite } = desktop.createSyncInvite();
	await desktop.resetIdentity();
	// A new identity is a new server: nothing until its user allows it again.
	assert.equal(desktop.accountConsent, 'undecided');
	assert.throws(() => desktop.createSyncInvite(invite.chainId), { code: 'consent-required' });
	assert.throws(() => desktop.createSyncInvite(), { code: 'consent-required' });
	desktop.allowAccount(PROOF);
	assert.equal(desktop.createSyncInvite().hostPublicKey, 'key-1');
	await desktop.shutdown();
});

const trusted = (devices) =>
	Object.fromEntries(
		devices.map((device) => [device.deviceId, device.revokedAt === null ? 'trusted' : 'revoked']),
	);

/** What a Desktop finds on disk after a restart: a chain, and a phone that
 * joined with it and nobody has answered for. */
function restarted(change = {}) {
	const disk = { state: undefined, fail: false };
	const before = new ServerInviteAuthority({
		persist: (state) => {
			disk.state = state;
		},
	});
	before.allow(PROOF);
	const invite = before.start({ proof: PROOF });
	before.redeem(invite.inviteId, { deviceId: 'device-phone', deviceName: 'Phone' });
	const invites = new ServerInviteAuthority({
		initial: disk.state,
		persist: (state) => {
			if (disk.fail) throw new Error('invites could not be saved');
			disk.state = state;
		},
	});
	const changes = [];
	const made = createDesktop({
		initialDevices: [
			storedDevice('device-phone', 'Phone'),
			storedDevice('device-other', 'Tablet'),
			{ ...storedDevice('device-revoked', 'Old phone'), revokedAt: 2_000 },
		],
		invites,
		onStatusChanged: () => changes.push('changed'),
		...change,
	});
	return { ...made, changes, disk, invites };
}

// @covers account-sync: Joining through sync is announced
test('after a restart, devices and unanswered arrivals are shown before anything is exposed', async () => {
	const { desktop } = restarted();
	const status = desktop.getStatus();
	assert.equal(status.isRunning, false);
	assert.deepEqual(status.pairedDevices.map((device) => device.name), ['Phone', 'Tablet']);
	assert.equal(status.pairedDeviceCount, 2);
	assert.deepEqual(status.joinedDevices.map((device) => device.name), ['Phone']);
	assert.deepEqual(desktop.keepDevice('device-phone').joinedDevices, []);
	await desktop.shutdown();
});

// @covers account-sync: Revoking a device ends sync for the server
test('a device can be revoked before anything is exposed, and stays revoked after', async () => {
	const { changes, desktop, disk, invites, persisted } = restarted();
	const status = await desktop.revokeDevice('device-phone');
	assert.deepEqual(status.pairedDevices.map((device) => device.name), ['Tablet']);
	assert.deepEqual(status.joinedDevices, []);
	assert.equal(invites.hasLiveChain, false);
	assert.equal(invites.endedByRevocation, true);
	assert.deepEqual(disk.state.joined, []);
	assert.ok(changes.length > 0);
	const revoked = { 'device-phone': 'revoked', 'device-other': 'trusted', 'device-revoked': 'revoked' };
	assert.deepEqual(trusted(persisted.at(-1)), revoked);
	await desktop.toggle();
	assert.deepEqual(trusted(desktop.exposure.devices.list()), revoked);
	await desktop.shutdown();
});

// @covers account-sync: Revoking a device ends sync for the server
test('trust is withdrawn even when it cannot be saved, and the failure is said', async () => {
	for (const exposed of [false, true]) {
		const { desktop, disk, invites, persisted } = restarted();
		if (exposed) await desktop.toggle();
		disk.fail = true;
		await assert.rejects(desktop.revokeDevice('device-phone'), /could not be saved/u);
		assert.equal(invites.hasLiveChain, false);
		assert.deepEqual(invites.joinedDevices(), [], 'no notice outlives its device');
		assert.deepEqual(desktop.getStatus().pairedDevices.map((device) => device.name), ['Tablet']);
		assert.equal(trusted(persisted.at(-1))['device-phone'], 'revoked');
		disk.fail = false;
		await desktop.revokeDevice('device-other');
		assert.deepEqual(disk.state.chains, []);
		assert.deepEqual(disk.state.joined, []);
		await desktop.shutdown();
	}
});

// @covers remote-access: Server identity reset
test('an identity reset clears unanswered arrivals, saved or not', async () => {
	for (const exposed of [false, true])
		for (const fail of [false, true]) {
			const { desktop, disk, invites } = restarted();
			if (exposed) await desktop.toggle();
			disk.fail = fail;
			if (fail) await assert.rejects(desktop.resetIdentity(), /could not be saved/u);
			else await desktop.resetIdentity();
			assert.deepEqual(invites.joinedDevices(), []);
			assert.equal(invites.hasLiveChain, false);
			assert.deepEqual(desktop.getStatus().pairedDevices, []);
			if (!fail) assert.deepEqual(disk.state.joined, []);
			await desktop.shutdown();
		}
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('a remote first approval updates the exposed Desktop without repeating on invite changes', () => {
	const invites = new ServerInviteAuthority();
	let approvals = 0;
	const desktop = new TestExposure({
		serverId: 'server-731',
		hostKeyStore: hostKeyStore(),
		resolveSessionOrigin: () => ORIGIN,
		invites,
		onAccountAllowed: () => {
			approvals += 1;
		},
	});
	invites.allowFirstAccount(PROOF);
	assert.equal(desktop.accountConsent, 'allowed');
	invites.start({ proof: PROOF });
	assert.equal(approvals, 1);
});
