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
	entryPoints: ['electron/remote/serverOwnedExposure.ts'],
	format: 'esm',
	logLevel: 'silent',
	outfile,
	platform: 'node',
	target: 'node20',
});
const { DesktopServerOwnedExposure } = await import(pathToFileURL(outfile).href);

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

function createDesktop() {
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
	});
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
	assert.throws(() => desktop.createSyncInvite(invite.chainId), { code: 'chain-ended' });
	assert.equal(desktop.createSyncInvite().hostPublicKey, 'key-1');
	await desktop.shutdown();
});
