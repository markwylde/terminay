import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { PRODUCTION_HOSTED_ENDPOINTS } from '@terminay/protocol';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import { createServerRemoteExposure } from '../dist/index.js';
import { StandaloneRemoteAccess } from '../dist/remote/standaloneRemoteAccess.js';
import {
	createRemoteAccessOperations,
	publishRemoteAccessChanges,
	REMOTE_ACCESS_CHANGED_EVENT,
} from '../dist/remote/remoteAccessOperations.js';
import { selectStandaloneSessionOrigin } from '../dist/remote/sessionOrigin.js';

const MATCH_CODE = 'K7Q2M';
const DIRECT_ORIGIN = 'https://203.0.113.5:8443';

const PROOF = 'A'.repeat(43);

/** Invites are minted only for an account the server's owner allowed. */
function startChain(remote, options = {}) {
	remote.invites.allow(PROOF);
	return remote.startInviteChain({ ...options, proof: PROOF });
}

function fixture({
	configuredModes = [],
	failModes = new Set(),
	failMint = new Set(),
	assertExposable,
	rotateHostKey,
	invites,
	onPersist,
	now,
	exposedAtStartup = true,
} = {}) {
	const remote = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin: 'https://0123456789abcdef0123456789abcdef.terminay.com',
		pairingUrlFormat: exposedAtStartup ? 'hosted-compact' : 'standalone',
		cleanupIntervalMs: 0,
		...(now === undefined ? {} : { now }),
		...(invites === undefined ? {} : { invites }),
	});
	const initialHandoff = remote.start();
	const log = [];
	const hosts = [];
	let persisted = 0;
	let keyRotations = 0;
	const controller = new StandaloneRemoteAccess({
		remote,
		configuredModes,
		initialHandoff,
		...(exposedAtStartup
			? {}
			: { prepareRuntimeExposure: () => remote.useHostedPairing() }),
		rotateHandoff: () => remote.rotate(),
		handoffForMode: (mode, handoff) =>
			mode === 'direct'
				? {
						...handoff,
						sessionOrigin: DIRECT_ORIGIN,
						pairingUrl: `${DIRECT_ORIGIN}/v1/#direct`,
					}
				: handoff,
		startPairingHost: async (mode, input) => {
			log.push(`start:${mode}`);
			if (failModes.has(mode)) throw new Error(`${mode} signaling unreachable`);
			const host = {
				mode,
				input,
				closed: false,
				closedDevices: [],
				close: async () => {
					host.closed = true;
					log.push(`close:${mode}`);
				},
				closeDevice: async (deviceId) => {
					host.closedDevices.push(deviceId);
					return 1;
				},
				mintPairing: async () => {
					log.push(`mint:${mode}`);
					if (failMint.has(mode)) throw new Error(`${mode} mint failed`);
					await input.rotateHandoff();
				},
				waitForPairingRefresh: async () => undefined,
			};
			hosts.push(host);
			return host;
		},
		persistDevices: () => {
			persisted += 1;
			onPersist?.(remote.devices.list());
		},
		rotateHostKey:
			rotateHostKey ??
			(() => {
				keyRotations += 1;
			}),
		...(assertExposable === undefined ? {} : { assertExposable }),
		responseGraceMs: 20,
	});
	let changes = 0;
	controller.onChange(() => {
		changes += 1;
	});
	return {
		remote,
		controller,
		log,
		hosts,
		initialHandoff,
		changes: () => changes,
		persisted: () => persisted,
		keyRotations: () => keyRotations,
	};
}

const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

function enrollDevice(remote, name = 'Phone') {
	const { publicKey } = generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
	const handoff = remote.pairingHandoff;
	return remote.enrollDevice({
		pairingSessionId: handoff.pairingSessionId,
		pairingToken: handoff.pairingToken,
		deviceName: name,
		publicKeyPem: publicKey,
	});
}

function requestApproval(remote) {
	const { publicKey } = generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
	const handoff = remote.pairingHandoff;
	return remote.requestEnrollment({
		pairingSessionId: handoff.pairingSessionId,
		pairingToken: handoff.pairingToken,
		deviceName: 'Tablet',
		publicKeyPem: publicKey,
		matchCode: MATCH_CODE,
		peerId: 'peer-a',
	});
}

test('a server with no configured mode exposes hosted only and reports running', async () => {
	const { controller, log, initialHandoff } = fixture();
	assert.equal(controller.status().isRunning, false);
	assert.equal(controller.status().webRtcPairingUrl, null);
	const status = await controller.toggle();
	assert.deepEqual(log, ['start:hosted']);
	assert.equal(status.isRunning, true);
	assert.equal(status.webRtcPairingUrl, initialHandoff.pairingUrl);
	assert.deepEqual(controller.activeModes, ['hosted']);
});

test('a direct-only server re-exposes direct only, with no hosted attempt', async () => {
	const { controller, log } = fixture({
		configuredModes: ['direct'],
		failModes: new Set(['hosted']),
	});
	await controller.expose();
	await controller.toggle();
	await settle();
	const status = await controller.toggle();
	assert.equal(status.isRunning, true);
	assert.deepEqual(
		log.filter((entry) => entry.includes('hosted')),
		[],
		'hosted signaling is never touched',
	);
	assert.equal(status.webRtcPairingUrl, `${DIRECT_ORIGIN}/v1/#direct`);
});

test('stop answers first, then closes every mode after the grace period', async () => {
	const { controller, hosts, remote } = fixture({
		configuredModes: ['hosted', 'direct'],
	});
	await controller.expose();
	const pending = requestApproval(remote);
	assert.equal(controller.status().pendingApprovals.length, 1);
	const status = await controller.toggle();
	assert.equal(status.isRunning, false);
	assert.deepEqual(status.pendingApprovals, [], 'approvals resolve as closed');
	assert.equal(status.webRtcPairingUrl, null);
	assert.equal(
		hosts.some((host) => host.closed),
		false,
		'hosts are still open when the answer is returned',
	);
	await settle();
	assert.equal(
		hosts.every((host) => host.closed),
		true,
	);
	assert.throws(() => remote.approveEnrollment(pending.approvalId));
});

test('repeated stop and expose starts a fresh room each generation', async () => {
	const { controller, hosts } = fixture({ configuredModes: ['hosted'] });
	await controller.expose();
	const first = controller.status().webRtcPairingUrl;
	await controller.toggle();
	await controller.toggle();
	const second = controller.status().webRtcPairingUrl;
	await controller.toggle();
	await controller.toggle();
	const third = controller.status().webRtcPairingUrl;
	assert.equal(new Set([first, second, third]).size, 3);
	await settle();
	assert.equal(hosts.length, 3);
	assert.deepEqual(
		hosts.map((host) => host.closed),
		[true, true, false],
	);
});

test('a mode that fails to register closes the ones already started and stays stopped', async () => {
	const { controller, hosts } = fixture({
		configuredModes: ['hosted', 'direct'],
		failModes: new Set(['direct']),
	});
	const status = await controller.toggle();
	assert.equal(status.isRunning, false);
	assert.equal(status.errorMessage, 'direct signaling unreachable');
	assert.equal(status.webRtcStatus, 'error');
	assert.equal(hosts.length, 1);
	assert.equal(hosts[0].closed, true);
	await assert.rejects(controller.expose(), /direct signaling unreachable/);
});

// @covers remote-access: Exposure is explicit and administrator-controlled
test('only the startup exposure tolerates unreachable signaling', async () => {
	const startup = fixture({ configuredModes: ['hosted'] });
	await startup.controller.expose({ retryInitialRegistration: true });
	assert.equal(startup.hosts[0].input.retryInitialRegistration, true);

	const runtime = fixture({ configuredModes: ['hosted'] });
	await runtime.controller.toggle();
	assert.equal(runtime.hosts[0].input.retryInitialRegistration, false);
});

test('one mode failing to register a new room does not skip the others', async () => {
	const failMint = new Set(['hosted']);
	const run = fixture({ configuredModes: ['hosted', 'direct'], failMint });
	await run.controller.expose();
	await assert.rejects(run.controller.createPairingLink(), /hosted mint failed/u);
	assert.deepEqual(
		run.log.filter((entry) => entry.startsWith('mint:')),
		['mint:hosted', 'mint:direct'],
	);
});

test('resetting the identity re-exposes even while signaling is unreachable', async () => {
	const run = fixture({ configuredModes: ['hosted'] });
	await run.controller.expose();
	await run.controller.resetIdentity();
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(run.hosts.at(-1).input.retryInitialRegistration, true);
});

test('create-pairing-link rotates once and registers the room on every mode', async () => {
	const { controller, log } = fixture({
		configuredModes: ['hosted', 'direct'],
	});
	await controller.expose();
	const before = controller.status().webRtcRoomId;
	const status = await controller.createPairingLink();
	assert.deepEqual(
		log.filter((entry) => entry.startsWith('mint:')),
		['mint:hosted', 'mint:direct'],
	);
	assert.notEqual(status.webRtcRoomId, before);
	const handoffs = controller.handoffs();
	assert.equal(
		handoffs[0].handoff.pairingSessionId,
		handoffs[1].handoff.pairingSessionId,
		'both modes advertise one room',
	);
});

test('create-pairing-link fails when a mode fails to register the room', async () => {
	const { controller } = fixture({
		configuredModes: ['hosted', 'direct'],
		failMint: new Set(['direct']),
	});
	await controller.expose();
	await assert.rejects(controller.createPairingLink(), /direct mint failed/);
	await controller.toggle();
	await assert.rejects(controller.createPairingLink(), /not exposed/);
});

test('status stays running across a room rotation', async () => {
	const { controller, hosts } = fixture({ configuredModes: ['hosted'] });
	await controller.expose();
	await hosts[0].input.rotateHandoff();
	hosts[0].input.hooks.onHandoff(controller.handoffs()[0].handoff);
	assert.equal(controller.status().isRunning, true);
});

test('unsolicited changes fire onChange and are reflected in status', async () => {
	const { controller, hosts, remote, changes } = fixture({
		configuredModes: ['hosted'],
	});
	await controller.expose();
	const counted = changes();
	requestApproval(remote);
	assert.equal(changes(), counted + 1, 'approval requested');
	const hooks = hosts[0].input.hooks;
	hooks.onPeerConnected({
		connectionId: 'conn-1',
		deviceId: 'device-1',
		deviceName: 'Phone',
		windowId: '',
		firstWindowOfDevice: true,
	});
	assert.equal(changes(), counted + 2, 'peer connected');
	assert.equal(controller.status().activeConnectionCount, 1);
	hooks.onPeerDisconnected('conn-1');
	assert.equal(changes(), counted + 3, 'peer disconnected');
	assert.equal(controller.status().activeConnectionCount, 0);
	hooks.onDevicesPersisted();
	hooks.onHandoff(controller.handoffs()[0].handoff);
	assert.equal(changes(), counted + 5, 'device persistence and handoff');
	await controller.denyDevice(
		controller.status().pendingApprovals[0].approvalId,
	);
	assert.ok(changes() >= counted + 6, 'approval resolved');
	assert.deepEqual(controller.status().pendingApprovals, []);
});

test('closing a connection closes that device on every mode and keeps it trusted', async () => {
	const { controller, hosts, remote } = fixture({
		configuredModes: ['hosted', 'direct'],
	});
	await controller.expose();
	const device = enrollDevice(remote);
	hosts[0].input.hooks.onPeerConnected({
		connectionId: 'conn-1',
		deviceId: device.deviceId,
		deviceName: 'Phone',
		windowId: '',
		firstWindowOfDevice: true,
	});
	const status = await controller.closeConnection('conn-1');
	assert.deepEqual(
		hosts.map((host) => host.closedDevices),
		[[device.deviceId], [device.deviceId]],
	);
	assert.equal(status.activeConnectionCount, 0);
	assert.equal(status.pairedDeviceCount, 1);
});

// @covers remote-access: Server identity reset
test('reset while exposed revokes every device and re-registers under the new key', async () => {
	const { controller, remote, hosts, keyRotations, persisted } = fixture({
		configuredModes: ['hosted'],
	});
	await controller.expose();
	enrollDevice(remote);
	assert.equal(controller.status().pairedDeviceCount, 1);
	const answer = await controller.resetIdentity();
	assert.equal(keyRotations(), 1);
	assert.equal(answer.pairedDeviceCount, 0);
	assert.equal(answer.isRunning, true);
	assert.equal(hosts[0].closed, false, 'nothing closes before the answer');
	await settle();
	assert.equal(persisted() >= 1, true);
	assert.equal(controller.status().pairedDeviceCount, 0);
	assert.equal(hosts[0].closed, true);
	assert.equal(hosts.length, 2, 'the mode registered again');
	assert.equal(controller.status().isRunning, true);
	assert.notEqual(controller.status().webRtcPairingUrl, null);
});

test('reset while stopped revokes and stays stopped', async () => {
	const { controller, remote, hosts } = fixture();
	enrollDevice(remote);
	await controller.resetIdentity();
	await settle();
	assert.equal(controller.status().pairedDeviceCount, 0);
	assert.equal(controller.status().isRunning, false);
	assert.equal(hosts.length, 0);
});

/** An invite authority and device list whose writes land in one ordered log. */
function saves() {
	const writes = [];
	const state = { fail: false };
	return {
		writes,
		state,
		invites: new ServerInviteAuthority({
			persist: (next) => {
				if (state.fail) throw new Error('invites could not be saved');
				writes.push(`chains:${next.chains.length}`);
			},
		}),
		onPersist: (devices) =>
			writes.push(
				`trusted:${devices.filter((device) => device.revokedAt === null).length}`,
			),
	};
}

// @covers account-sync: Revoking a device ends sync for the server
test('removing a device saves the ended invites before the device', async () => {
	const { writes, state, ...options } = saves();
	const { controller, remote } = fixture(options);
	const phone = enrollDevice(remote);
	startChain(remote);
	writes.length = 0;
	await controller.revokeDevice(phone.deviceId);
	assert.deepEqual(writes, ['chains:0', 'trusted:0']);

	// When the first write fails the device still loses trust, is still saved,
	// and the removal is not reported as done.
	remote.rotate();
	const tablet = enrollDevice(remote, 'Tablet');
	const invite = startChain(remote, { again: true });
	writes.length = 0;
	state.fail = true;
	await assert.rejects(
		controller.revokeDevice(tablet.deviceId),
		/could not be saved/u,
	);
	assert.deepEqual(writes, ['trusted:0']);
	assert.equal(remote.invites.lookup(invite.inviteId).state, 'refused');
});

// @covers account-sync: Revoking a device ends sync for the server
// @covers remote-access: Server identity reset
test('a reset has ended invites and saved trust before it answers', async () => {
	const { writes, state, ...options } = saves();
	const { controller, remote } = fixture(options);
	enrollDevice(remote);
	startChain(remote);
	writes.length = 0;
	const answer = await controller.resetIdentity();
	// The invites end, then the consent is withdrawn, both before trust is saved.
	assert.deepEqual(writes, ['chains:0', 'chains:0', 'trusted:0']);
	assert.equal(answer.errorMessage, null);
	await settle();

	remote.rotate();
	enrollDevice(remote);
	startChain(remote, { again: true });
	state.fail = true;
	assert.match(
		(await controller.resetIdentity()).errorMessage,
		/could not be saved/u,
	);
	assert.equal(remote.invites.hasLiveChain, false);
	await settle();
});

// @covers remote-access: Server identity reset
test('a reset that cannot be saved still closes and re-registers every mode', async () => {
	const { writes, state, ...options } = saves();
	const { changes, controller, hosts, remote } = fixture({
		...options,
		configuredModes: ['hosted'],
	});
	await controller.expose();
	enrollDevice(remote);
	startChain(remote);
	state.fail = true;
	const answer = await controller.resetIdentity();
	assert.match(answer.errorMessage, /could not be saved/u);
	const before = changes();
	await settle();
	assert.equal(hosts[0].closed, true, 'the old key no longer serves anyone');
	assert.equal(hosts.length, 2, 'the mode registered again');
	assert.equal(controller.status().isRunning, true);
	assert.equal(changes() > before, true, 'clients are told');
	assert.match(controller.status().errorMessage, /could not be saved/u);
	assert.equal(remote.invites.hasLiveChain, false);

	// The next reset saves it all, so the error goes.
	state.fail = false;
	assert.equal((await controller.resetIdentity()).errorMessage, null);
	await settle();
	assert.equal(controller.status().errorMessage, null);
	assert.equal(writes.at(-1).startsWith('trusted:0'), true);
	await controller.shutdown();
});

// @covers account-sync: Joining through sync is announced
test('everyone but the device that joined is told and may answer', async () => {
	const { controller, remote, changes } = fixture();
	const operations = createRemoteAccessOperations(() => controller);
	const as = (deviceId, payload = {}) => ({
		context: { authScope: 'admin', clientId: 'client-1', deviceId },
		envelope: { payload },
	});
	const names = async (deviceId) =>
		(
			await operations.queries['remote-access.status'](as(deviceId))
		).joinedDevices.map((device) => device.name);
	const laptop = enrollDevice(remote, 'Laptop');
	const key = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const before = changes();
	const phone = remote.enrollInvitedDevice({
		inviteId: startChain(remote).inviteId,
		deviceName: 'Phone',
		publicKeyPem: key.publicKey.export({ type: 'spki', format: 'pem' }),
		peerId: 'peer-a',
	});
	assert.equal(changes() > before, true, 'connected clients are told');
	assert.deepEqual(await names(laptop.deviceId), ['Phone']);
	assert.deepEqual(await names(undefined), ['Phone']);
	assert.deepEqual(await names(phone.deviceId), []);
	const keep = operations.commands['remote-access.keep-device'];
	await assert.rejects(
		keep(as(phone.deviceId, { deviceId: phone.deviceId })),
		/Another of your devices/u,
	);
	assert.deepEqual(await names(laptop.deviceId), ['Phone']);
	const answered = await keep(
		as(laptop.deviceId, { deviceId: phone.deviceId }),
	);
	assert.deepEqual(answered.joinedDevices, []);
	assert.equal(answered.pairedDeviceCount, 2);
});

test('a key rotation failure changes nothing', async () => {
	const { controller, remote, hosts } = fixture({
		configuredModes: ['hosted'],
		rotateHostKey: () => {
			throw new Error('host key is not writable');
		},
	});
	await controller.expose();
	enrollDevice(remote);
	await assert.rejects(controller.resetIdentity(), /not writable/);
	await settle();
	assert.equal(controller.status().pairedDeviceCount, 1);
	assert.equal(controller.status().isRunning, true);
	assert.equal(hosts[0].closed, false);
});

test('a reset whose re-registration fails leaves exposure stopped with the error', async () => {
	const failModes = new Set();
	const { controller, remote } = fixture({
		configuredModes: ['hosted'],
		failModes,
	});
	await controller.expose();
	enrollDevice(remote);
	failModes.add('hosted');
	await controller.resetIdentity();
	await settle();
	const status = controller.status();
	assert.equal(status.isRunning, false);
	assert.equal(status.errorMessage, 'hosted signaling unreachable');
	assert.equal(status.pairedDeviceCount, 0, 'revocations stand');
});

test('expose refuses a server with no workspace UI', async () => {
	const { controller, hosts } = fixture({
		assertExposable: () => {
			throw new Error('no workspace UI configured');
		},
	});
	const status = await controller.toggle();
	assert.equal(status.isRunning, false);
	assert.equal(status.errorMessage, 'no workspace UI configured');
	assert.equal(hosts.length, 0);
});

test('operations require admin scope, validate payloads, and publish changes', async () => {
	const { controller, remote } = fixture({ configuredModes: ['hosted'] });
	const events = [];
	publishRemoteAccessChanges(controller, {
		append: (type, payload) => events.push({ type, payload }),
	});
	const operations = createRemoteAccessOperations(() => controller);
	const request = (authScope, payload = {}) => ({
		context: { authScope, clientId: 'client-1' },
		envelope: { payload },
	});
	const expected = [
		'remote-access.toggle-server',
		'remote-access.create-pairing-link',
		'remote-access.revoke-device',
		'remote-access.close-connection',
		'remote-access.approve-device',
		'remote-access.deny-device',
		'remote-access.keep-device',
		'remote-access.reset-identity',
	];
	assert.deepEqual(
		Object.keys(operations.commands).sort(),
		[...expected].sort(),
	);
	assert.deepEqual(Object.keys(operations.queries), ['remote-access.status']);
	for (const name of expected) {
		await assert.rejects(
			operations.commands[name](
				request('write', { deviceId: 'x', connectionId: 'x', approvalId: 'x' }),
			),
			(error) => error.code === 'forbidden',
			name,
		);
	}
	await assert.rejects(
		operations.queries['remote-access.status'](request('read')),
		(error) => error.code === 'forbidden',
	);
	assert.equal(
		controller.status().isRunning,
		false,
		'a refused call changes nothing',
	);
	assert.deepEqual(events, []);

	const exposed = await operations.commands['remote-access.toggle-server'](
		request('admin'),
	);
	assert.equal(exposed.isRunning, true);
	assert.equal(events.at(-1).type, REMOTE_ACCESS_CHANGED_EVENT);
	await assert.rejects(
		operations.commands['remote-access.revoke-device'](request('admin', {})),
		(error) => error.code === 'validation',
	);
	const device = enrollDevice(remote);
	const revoked = await operations.commands['remote-access.revoke-device'](
		request('admin', { deviceId: device.deviceId }),
	);
	assert.equal(revoked.pairedDeviceCount, 0);
	const status = await operations.queries['remote-access.status'](
		request('admin'),
	);
	assert.equal(status.isRunning, true);
});

test('operations before the controller exists are unavailable, not unknown', async () => {
	const operations = createRemoteAccessOperations(() => undefined);
	await assert.rejects(
		operations.queries['remote-access.status']({
			context: { authScope: 'admin' },
			envelope: { payload: {} },
		}),
		(error) => error.code === 'unavailable',
	);
});

test('session origin: provisioned for hosted or no mode, kept for direct-only and explicit origins', () => {
	const base = {
		command: 'start',
		dataRoot: '/data',
		hostedEndpoints: PRODUCTION_HOSTED_ENDPOINTS,
		remoteOrigin: 'https://server-a.remote.terminay.local',
		remoteOriginExplicit: false,
	};
	const provision = () => 'https://stable.terminay.com';
	assert.equal(
		selectStandaloneSessionOrigin({ ...base, exposeModes: [] }, provision),
		'https://stable.terminay.com',
	);
	assert.equal(
		selectStandaloneSessionOrigin(
			{ ...base, exposeModes: ['hosted'] },
			provision,
		),
		'https://stable.terminay.com',
	);
	assert.equal(
		selectStandaloneSessionOrigin(
			{ ...base, exposeModes: ['direct'] },
			provision,
		),
		base.remoteOrigin,
	);
	assert.equal(
		selectStandaloneSessionOrigin(
			{
				...base,
				exposeModes: [],
				remoteOrigin: 'https://explicit.example',
				remoteOriginExplicit: true,
			},
			provision,
		),
		'https://explicit.example',
	);
	assert.equal(
		selectStandaloneSessionOrigin(
			{ ...base, command: 'status', exposeModes: [] },
			provision,
		),
		base.remoteOrigin,
	);
});

test('a server not exposed at startup keeps its local fragment until a client exposes it', async () => {
	const remote = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin: 'https://0123456789abcdef0123456789abcdef.terminay.com',
		pairingUrlFormat: 'standalone',
		cleanupIntervalMs: 0,
	});
	const initialHandoff = remote.start();
	assert.match(new URL(initialHandoff.pairingUrl).hash, /pairingSessionId=/u);
	const started = [];
	const controller = new StandaloneRemoteAccess({
		remote,
		configuredModes: [],
		initialHandoff,
		prepareRuntimeExposure: () => remote.useHostedPairing(),
		rotateHandoff: () => remote.rotate(),
		handoffForMode: (_mode, handoff) => handoff,
		startPairingHost: async (_mode, input) => {
			started.push(input.handoff);
			return {
				close: async () => undefined,
				closeDevice: async () => 0,
				mintPairing: async () => undefined,
				waitForPairingRefresh: async () => undefined,
			};
		},
		persistDevices: () => undefined,
		rotateHostKey: () => undefined,
		responseGraceMs: 0,
	});
	const status = await controller.toggle();
	assert.equal(status.isRunning, true);
	assert.notEqual(started[0].pairingSessionId, initialHandoff.pairingSessionId);
	assert.ok(
		started[0].compactQrSecret,
		'the exposed room is a compact hosted room',
	);
	assert.equal(status.webRtcPairingUrl, started[0].pairingUrl);
});

test('a direct-only server with no hosted session origin still mints a compact room', () => {
	// `--expose direct` keeps the configured non-hosted origin while minting
	// compact rooms; the direct link replaces the hosted one, so the room must
	// not fail on an origin no Session Server template produced.
	const remote = createServerRemoteExposure({
		serverId: 'server-direct',
		sessionOrigin: 'https://smokealias:8443',
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
	});
	const handoff = remote.start();
	assert.equal(
		new URL(handoff.pairingUrl).origin,
		PRODUCTION_HOSTED_ENDPOINTS.appServer,
	);
});

function directConnection(connectionId, deviceId, closed) {
	return { connectionId, deviceId, close: () => closed.push(connectionId) };
}

const listedIds = (status) =>
	status.connections.map((entry) => entry.connectionId).sort();

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('direct connections stay listed while exposure is stopped and close with their device', async () => {
	const { controller, remote, changes } = fixture({
		configuredModes: ['hosted'],
	});
	await controller.expose();
	const phone = enrollDevice(remote);
	await controller.createPairingLink();
	const tablet = enrollDevice(remote, 'Tablet');
	const closed = [];
	controller.admitDirectConnection(
		directConnection('direct-phone', phone.deviceId, closed),
	);
	controller.admitDirectConnection(
		directConnection('direct-tablet', tablet.deviceId, closed),
	);
	await controller.stop();
	assert.deepEqual(listedIds(controller.status()), [
		'direct-phone',
		'direct-tablet',
	]);
	const counted = changes();
	const status = await controller.revokeDevice(phone.deviceId);
	assert.deepEqual(closed, ['direct-phone']);
	assert.deepEqual(listedIds(status), ['direct-tablet']);
	assert.ok(changes() > counted);
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('closing either kind of connection closes the device over both routes', async () => {
	for (const target of ['direct-1', 'hosted-1']) {
		const { controller, remote, hosts } = fixture({
			configuredModes: ['hosted'],
		});
		await controller.expose();
		const device = enrollDevice(remote);
		const closed = [];
		for (const id of ['direct-1', 'direct-2'])
			controller.admitDirectConnection(
				directConnection(id, device.deviceId, closed),
			);
		hosts[0].input.hooks.onPeerConnected({
			connectionId: 'hosted-1',
			deviceId: device.deviceId,
			deviceName: 'Phone',
			windowId: '',
			firstWindowOfDevice: true,
		});
		const status = await controller.closeConnection(target);
		assert.deepEqual(closed, ['direct-1', 'direct-2'], target);
		assert.deepEqual(hosts[0].closedDevices, [device.deviceId], target);
		assert.deepEqual(status.connections, []);
		assert.equal(status.pairedDeviceCount, 1);
	}
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('a device that is no longer trusted is refused a direct connection', async () => {
	const { controller, remote } = fixture();
	const device = enrollDevice(remote);
	await controller.revokeDevice(device.deviceId);
	const closed = [];
	for (const deviceId of [device.deviceId, 'never-enrolled'])
		assert.equal(
			controller.admitDirectConnection(
				directConnection(`direct-${deviceId}`, deviceId, closed),
			),
			undefined,
		);
	assert.deepEqual(controller.status().connections, []);
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('an identity reset closes direct connections after its answer', async () => {
	const { controller, remote } = fixture();
	const device = enrollDevice(remote);
	const closed = [];
	const release = controller.admitDirectConnection(
		directConnection('direct-1', device.deviceId, closed),
	);
	await controller.resetIdentity();
	assert.deepEqual(closed, [], 'nothing closes before the answer');
	await settle();
	assert.deepEqual(closed, ['direct-1']);
	release();
	assert.deepEqual(controller.status().connections, []);
});

// @covers server-runtime-and-protocol: Device connections on the server's own listener
test('shutdown closes direct connections and admits no more', async () => {
	const { controller, remote } = fixture();
	const device = enrollDevice(remote);
	const closed = [];
	controller.admitDirectConnection(
		directConnection('direct-1', device.deviceId, closed),
	);
	await controller.shutdown();
	assert.deepEqual(closed, ['direct-1']);
	assert.equal(
		controller.admitDirectConnection(
			directConnection('direct-2', device.deviceId, closed),
		),
		undefined,
	);
});

const MINUTE = 60 * 1000;

/** A server on a clock the test moves, started without `--expose` by default. */
function clockedFixture(options = {}) {
	let time = Date.now();
	return {
		...fixture({ now: () => time, exposedAtStartup: false, ...options }),
		advance: (minutes) => {
			time += minutes * MINUTE;
		},
	};
}

// @covers remote-access: Pairing room lifecycle and QR rotation
test('a server left unexposed past its startup window can still be exposed', async () => {
	const { controller, advance } = clockedFixture();
	advance(6);
	const status = await controller.toggle();
	assert.equal(status.errorMessage, null);
	assert.equal(status.isRunning, true);
	assert.notEqual(status.webRtcPairingUrl, null);
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('an exposed server that slept past its window mints a new pairing link', async () => {
	const { controller, remote, advance } = clockedFixture();
	const first = await controller.toggle();
	advance(26);
	const status = await controller.createPairingLink();
	assert.equal(status.isRunning, true);
	assert.notEqual(status.webRtcPairingUrl, first.webRtcPairingUrl);
	assert.equal(remote.status.exposure.state, 'exposed');
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('exposure can be turned off and on again after the server slept', async () => {
	const { controller, advance } = clockedFixture();
	const first = await controller.toggle();
	advance(26);
	await controller.toggle();
	await settle();
	const status = await controller.toggle();
	assert.equal(status.errorMessage, null);
	assert.equal(status.isRunning, true);
	assert.notEqual(status.webRtcPairingUrl, null);
	assert.notEqual(status.webRtcPairingUrl, first.webRtcPairingUrl);
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('an exposure the administrator stopped is not renewed by a new room', () => {
	const { remote, advance } = clockedFixture();
	remote.useHostedPairing();
	remote.stopExposure();
	assert.throws(() => remote.rotate(), /remote exposure is not active/u);
	advance(26);
	assert.throws(() => remote.rotate(), /remote exposure is not active/u);
	assert.equal(remote.status.exposure.state, 'disabled');
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('a shut down exposure is not renewed by a new room', async () => {
	const { remote } = clockedFixture();
	remote.useHostedPairing();
	await remote.shutdown();
	assert.throws(() => remote.rotate(), /remote exposure is not active/u);
	assert.equal(remote.status.exposure.state, 'disabled');
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('the stop command keeps a lapsed exposure from minting a room', async () => {
	const { controller, log, remote, advance } = clockedFixture();
	await controller.toggle();
	await controller.toggle();
	await settle();
	advance(26);
	await assert.rejects(controller.createPairingLink(), /not exposed/u);
	assert.deepEqual(await controller.pairingHandoffs(true), []);
	assert.equal(log.includes('mint:hosted'), false);
	assert.equal(remote.status.exposure.state, 'disabled');
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('a server started with --expose mints a new pairing link after sleeping', async () => {
	const { controller, advance } = clockedFixture({
		configuredModes: ['hosted'],
		exposedAtStartup: true,
	});
	const first = await controller.expose();
	advance(26);
	const status = await controller.createPairingLink();
	assert.notEqual(status.webRtcPairingUrl, first.webRtcPairingUrl);
});

// @covers remote-access: Pairing room lifecycle and QR rotation
test('stopping an exposure whose window already lapsed keeps it stopped', () => {
	const { remote, advance } = clockedFixture();
	remote.useHostedPairing();
	advance(26);
	remote.stopExposure();
	assert.throws(() => remote.rotate(), /remote exposure is not active/u);
	assert.equal(remote.status.exposure.state, 'disabled');
});

test('a server that never started mints no replacement room', () => {
	const remote = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin: 'https://0123456789abcdef0123456789abcdef.terminay.com',
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
	});
	assert.throws(() => remote.rotate(), /remote exposure is not active/u);
	assert.equal(remote.status.exposure.state, 'disabled');
});
