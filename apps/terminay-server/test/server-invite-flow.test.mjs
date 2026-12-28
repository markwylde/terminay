import assert from 'node:assert/strict';
import { constants, sign } from 'node:crypto';
import test from 'node:test';
import {
	deviceJoinProofPayload,
	inviteEnrolmentPayload,
	inviteJoinPayload,
	inviteRefusalPayload,
	parseInvitedEnrolmentResponse,
	parseServerInvite,
	signWithInvite,
	verifyInviteSignature,
} from '@terminay/protocol';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import { loopbackIceServers } from '../../../scripts/support/loopbackStun.mjs';
import { createHostedHostKey } from '../dist/remote/hostedHostKey.js';
import {
	INVITED_OPEN_TIMEOUT_MS,
	startHostedPairingHost,
} from '../dist/remote/hostedPairingHost.js';
import { createServerRemoteExposure } from '../dist/remote/serverExposure.js';
import {
	changed,
	connectClient,
	deviceKey,
	RUNTIME_ROOT,
	runtimeStaged,
	SESSION_ID,
	startRelay,
	waitFor,
} from './fixtures/hosted-relay-client.mjs';

const ICE_SERVERS = await loopbackIceServers();

/** Joining with a server invite over real loopback WebRTC (ADR-0230). */

const options = {
	skip: runtimeStaged
		? false
		: `selected WebRTC runtime is not staged at ${RUNTIME_ROOT}`,
	timeout: 120_000,
};

const PROOF = 'A'.repeat(43);

async function setup(t, change = {}) {
	const relay = await startRelay();
	const sessionOrigin = `http://${SESSION_ID}.localhost:${relay.port}`;
	const clock = { offset: 0 };
	const invites = new ServerInviteAuthority({
		now: () => Date.now() + clock.offset,
	});
	invites.allow(PROOF);
	const exposure = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin,
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
		invites,
	});
	const hostKey = createHostedHostKey();
	const connections = [];
	const persisted = [];
	const errors = [];
	const diagnostics = [];
	const original = console.error;
	console.error = (message) => {
		errors.push(String(message));
		changed();
	};
	const host = await startHostedPairingHost({
		acceptApplication: (_transport, client) => {
			const connection = {
				connectionId: `connection-${connections.length + 1}`,
				client,
				start: () => new Promise(() => {}),
				close: async () => undefined,
			};
			connections.push(connection);
			changed();
			return connection;
		},
		handoff: exposure.start(),
		hostKey,
		persistDevices: (devices) => persisted.push(devices.length),
		remote: exposure,
		serverId: 'server-a',
		signal: { connectHost: '127.0.0.1' },
		webrtcRuntimeRoot: RUNTIME_ROOT,
		iceServers: ICE_SERVERS,
		rotateHandoff: () => exposure.rotate(),
		...change,
		onDiagnostic: (event) => {
			diagnostics.push(event);
			changed();
		},
	});
	const clients = [];
	t.after(async () => {
		for (const client of clients) client.close();
		await host.close();
		await exposure.shutdown();
		await relay.close();
		console.error = original;
	});
	const dial = async (deviceId, deviceProof, pinnedHostKey, more = {}) => {
		const client = await connectClient(relay, {
			mode: 'device',
			deviceId,
			sessionOrigin,
			serverId: 'server-a',
			pinnedHostKey: pinnedHostKey ?? hostKey.publicKey,
			deviceProof,
			...more,
		});
		clients.push(client);
		return client;
	};
	// Proofs are signed before the nonce exists in the harness, so sign lazily.
	const join = async (invite, change = {}) => {
		const { createPrivateKey } = await import('node:crypto');
		const key = createPrivateKey({
			key: Buffer.concat([
				Buffer.from('302e020100300506032b657004220420', 'hex'),
				Buffer.from(invite.privateKey, 'base64url'),
			]),
			format: 'der',
			type: 'pkcs8',
		});
		return dial(
			change.inviteId ?? invite.inviteId,
			(clientNonce) =>
				sign(
					null,
					inviteJoinPayload({
						sessionId: SESSION_ID,
						inviteId: invite.inviteId,
						clientNonce,
					}),
					key,
				).toString('base64url'),
			change.pinnedHostKey,
			change.dial,
		);
	};
	const enrol = async (client, invite, key, change = {}) =>
		client.request('/api/devices/enroll-invited', {
			deviceName: 'Phone',
			publicKeyPem: change.publicKeyPem ?? key.publicKey,
			proof: await signWithInvite(
				invite.privateKey,
				await inviteEnrolmentPayload({
					inviteId: invite.inviteId,
					clientNonce: client.clientNonce,
					serverId: 'server-a',
					hostPublicKey: hostKey.publicKey,
					devicePublicKeyPem: key.publicKey,
				}),
			),
		});
	const refused = async (invite) => {
		const client = await join(invite);
		await waitFor(() => client.inviteRefusal !== undefined, 'invite refusal');
		const about = {
			sessionId: SESSION_ID,
			inviteId: invite.inviteId,
			clientNonce: client.clientNonce,
		};
		assert.equal(
			await verifyInviteSignature(
				hostKey.publicKey,
				inviteRefusalPayload(about),
				client.inviteRefusal,
			),
			true,
		);
		assert.equal(
			await verifyInviteSignature(
				hostKey.publicKey,
				inviteRefusalPayload({ ...about, clientNonce: 'A'.repeat(43) }),
				client.inviteRefusal,
			),
			false,
		);
		assert.equal(client.channels.size, 0, 'no transport is offered');
	};
	const ignored = async (attempt, reason) => {
		const before = errors.length;
		const client = await attempt();
		await waitFor(
			() => errors.slice(before).some((message) => reason.test(message)),
			String(reason),
		);
		assert.equal(client.inviteRefusal, undefined);
		assert.equal(client.channels.size, 0);
	};
	const reconnect = async (deviceId, key) => {
		const client = await dial(deviceId, (clientNonce) =>
			sign(
				'sha256',
				deviceJoinProofPayload({ sessionId: SESSION_ID, clientNonce }),
				{
					key: key.privateKey,
					padding: constants.RSA_PKCS1_PSS_PADDING,
					saltLength: 32,
				},
			).toString('base64url'),
		);
		await client.open();
		const ticket = async () => {
			const pending = await client.request('/api/devices/challenge', {
				deviceId,
			});
			return (
				await client.request('/api/devices/verify', {
					deviceId,
					challengeId: pending.challengeId,
					deviceSignature: sign('sha256', Buffer.from(pending.signingInput), {
						key: key.privateKey,
						padding: constants.RSA_PKCS1_PSS_PADDING,
						saltLength: 32,
					}).toString('base64url'),
				})
			).ticket;
		};
		return { client, ticket };
	};
	/** Diagnostics, the audit log and what was printed name none of these. */
	const saysNothingOf = (...minted) => {
		const written = JSON.stringify([diagnostics, exposure.audit.list(), errors]);
		assert.ok(diagnostics.length > 0);
		for (const { inviteId, privateKey, chainId } of minted)
			for (const secret of [inviteId, privateKey, chainId])
				assert.equal(
					written.includes(secret.replace(/^(?:invite|chain)-/u, '')),
					false,
				);
	};
	return {
		saysNothingOf,
		clock,
		connections,
		diagnostics,
		enrol,
		exposure,
		hostKey,
		ignored,
		invites,
		join,
		persisted,
		reconnect,
		refused,
		relay,
	};
}

// @covers account-sync: Enrolment by invite
// @covers account-sync: Joining with an invite
// @covers account-sync: An invited peer reaches enrolment only
// @covers account-sync: The account key stays where it is held
test('a live invite enrols one device with its own key and no match code', options, async (t) => {
	const s = await setup(t);
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	const key = deviceKey();
	const client = await s.join(invite);
	await client.open();
	for (const [path, body] of [
		['/api/host-context', {}],
		['/api/devices/challenge', { deviceId: 'device-1' }],
		['/api/devices/verify', {}],
		['/api/devices/enroll', {}],
		['/api/account-access/enable', { ticket: 'x', accountProof: PROOF }],
		['/api/invites/start', { ticket: 'x' }],
	])
		await assert.rejects(client.request(path, body), /must enrol first/u, path);

	// A proof made for one device key does not enrol another.
	await assert.rejects(
		s.enrol(client, invite, key, { publicKeyPem: deviceKey().publicKey }),
		/does not verify/u,
	);
	assert.equal(s.invites.lookup(invite.inviteId).state, 'live');

	// Two requests on one peer enrol exactly one device.
	const attempts = await Promise.allSettled([
		s.enrol(client, invite, key),
		s.enrol(client, invite, key),
	]);
	assert.deepEqual(
		attempts.map((entry) => entry.status).sort(),
		['fulfilled', 'rejected'],
	);
	const enrolled = parseInvitedEnrolmentResponse(
		attempts.find((entry) => entry.status === 'fulfilled').value,
	);
	assert.equal(s.exposure.devices.list().length, 1);
	assert.deepEqual(s.persisted, [1]);
	assert.equal(s.exposure.listPendingApprovals().length, 0);
	assert.equal(await client.authenticate(enrolled.ticket, 'window-1'), true);
	await waitFor(() => s.connections.length === 1, 'the application lane');
	assert.equal(s.connections[0].client.deviceId, enrolled.deviceId);
	assert.deepEqual(
		s.exposure.listJoinedDevices().map((entry) => entry.deviceName),
		['Phone'],
	);
	assert.equal(
		s.exposure.audit
			.list()
			.filter(
				(entry) =>
					entry.action === 'device-invited' &&
					entry.deviceId === enrolled.deviceId,
			).length,
		1,
	);

	// The successor admits the next device; the spent invite admits nobody.
	await s.refused(invite);
	const second = { ...enrolled.successor, chainId: invite.chainId };
	const tablet = await s.join(second);
	await tablet.open();
	await s.enrol(tablet, second, deviceKey());
	assert.equal(s.exposure.devices.list().length, 2);
	assert.equal(
		s.relay.state.log.some((type) => type.includes('invite')),
		false,
		'the relay sees only ordinary device signaling',
	);
	s.saysNothingOf(invite, second);
});

// @covers server-summaries: A summary connection can do nothing else
test('an invited peer reads no summary, before or after it enrols', options, async (t) => {
	const { enrol, exposure, join } = await setup(t, {
		readSummary: () => assert.fail('nothing is read'),
	});
	const invite = exposure.startInviteChain({ proof: PROOF });
	const client = await join(invite);
	await waitFor(() => client.channels.get('api')?.readyState === 'open', 'api lane');
	const ask = (ticket) => client.request('/api/summary', { ticket, version: 1 });
	await assert.rejects(ask('none'), /cannot read summaries/u);
	const { ticket } = await enrol(client, invite, deviceKey());
	await assert.rejects(ask(ticket), /cannot read summaries/u);
});

// @covers account-sync: A refused invite is answered
// @covers account-sync: Joining with an invite
test('an unusable invite is refused by the server and a forged one ignored', options, async (t) => {
	const s = await setup(t);
	const other = s.exposure.startInviteChain({ proof: PROOF });
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	await s.ignored(
		() => s.join({ ...invite, privateKey: other.privateKey }),
		/does not verify/u,
	);
	await s.ignored(
		() => s.join(invite, { inviteId: other.inviteId }),
		/does not verify/u,
	);
	await s.ignored(
		() => s.join({ ...invite, inviteId: `invite-${'A'.repeat(22)}` }),
		/unknown invite/u,
	);
	const wrong = await s.join(invite, {
		pinnedHostKey: createHostedHostKey().publicKey,
	});
	await waitFor(() => wrong.rejected.length > 0, 'the pinned key check');
	assert.equal(wrong.channels.size, 0, 'the device stops before answering');

	s.clock.offset = 31 * 24 * 60 * 60_000;
	await s.refused(invite);
	s.clock.offset = 0;
	s.exposure.endInviteChain(invite.chainId);
	await s.refused(invite);
	s.saysNothingOf(invite, other);
});

// @covers account-sync: Joining with an invite
test('a second holder cannot end the handshake of the first', options, async (t) => {
	const s = await setup(t);
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	const first = await s.join(invite);
	await first.open();
	await s.refused(invite);
	await s.enrol(first, invite, deviceKey());
	assert.equal(s.exposure.devices.list().length, 1);
});

/** How long after `since` a new holder of the invite is let in. */
async function letIn(s, invite, since) {
	for (;;) {
		const client = await s.join(invite);
		await waitFor(
			() =>
				client.inviteRefusal !== undefined ||
				client.rejected.length > 0 ||
				client.channels.get('api')?.readyState === 'open',
			'an answer to the join',
		);
		if (client.inviteRefusal === undefined) return { client, after: Date.now() - since };
		client.close();
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

// @covers account-sync: Joining with an invite
test('a holder that goes away gives its invite back', options, async (t) => {
	const s = await setup(t);
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	const first = await s.join(invite);
	await first.open();
	await s.refused(invite);
	first.close();
	// Losing the path is noticed by its silence, long before the time limit.
	const { client, after } = await letIn(s, invite, Date.now());
	assert.ok(after < 20_000, `the invite was held for ${after} ms`);
	await client.open();
	await s.enrol(client, invite, deviceKey());
	assert.equal(s.exposure.devices.list().length, 1);
});

// @covers account-sync: Joining with an invite
test('a holder that never connects keeps its invite only a short while', options, async (t) => {
	assert.ok(INVITED_OPEN_TIMEOUT_MS <= 20_000);
	// Gathering candidates can itself take five seconds.
	const s = await setup(t, { invitedOpenTimeoutMs: 7_000 });
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	const started = Date.now();
	const silent = await s.join(invite, { dial: { answer: false } });
	await waitFor(() => silent.transcript !== undefined, 'the offer');
	await s.refused(invite);
	const { client, after } = await letIn(s, invite, started);
	assert.ok(after >= 6_900, 'another holder cannot end it sooner');
	assert.ok(after < 25_000, `the invite was held for ${after} ms`);

	// Once its channels are open it has the usual time to enrol.
	await client.open();
	await new Promise((resolve) => setTimeout(resolve, 3_000));
	await s.refused(invite);
	await s.enrol(client, invite, deviceKey());
	assert.equal(s.exposure.devices.list().length, 1);
});

// @covers account-sync: Revoking a device ends sync for the server
// @covers account-sync: Enrolment by invite
test('removing a device ends every invite, including one part-way in', options, async (t) => {
	const s = await setup(t);
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	const phone = deviceKey();
	const client = await s.join(invite);
	await client.open();
	const enrolled = await s.enrol(client, invite, phone);
	assert.equal(await client.authenticate(enrolled.ticket, 'window-1'), true);
	const successor = { ...enrolled.successor, chainId: invite.chainId };

	const waiting = await s.join(successor);
	await waiting.open();
	await s.exposure.revokeDevice(enrolled.deviceId);
	await waitFor(
		() => s.diagnostics.some((event) => event.reasonClass === 'invite-ended'),
		'the invited handshake to close',
	);
	assert.equal(s.exposure.devices.list().filter((entry) => entry.revokedAt === null).length, 0);
	await s.refused(successor);
	assert.equal(s.exposure.listJoinedDevices().length, 0);
	assert.equal(s.invites.endedByRevocation, true);
});

// @covers account-sync: Server invites
// @covers account-sync: Invites belong to a chain
// @covers account-sync: Revoking a device ends sync for the server
test('only a trusted device mints, one ticket at a time', options, async (t) => {
	const s = await setup(t);
	const key = deviceKey();
	const { deviceId } = s.exposure.devices.enroll({
		deviceName: 'Laptop',
		publicKeyPem: key.publicKey,
	});
	const { client, ticket } = await s.reconnect(deviceId, key);
	const start = async (value) =>
		client.request('/api/invites/start', { ticket: value, accountProof: PROOF });
	await assert.rejects(start('nonsense-nonsense'), /ticket/u);
	await assert.rejects(start(undefined), /ticket/u);
	const spent = await ticket();
	const { status, invite } = await start(spent);
	assert.equal(status, 'live');
	parseServerInvite(invite);
	await assert.rejects(start(spent), /ticket/u);
	assert.equal(s.invites.lookup(invite.inviteId).state, 'live');

	const refresh = async () =>
		client.request('/api/invites/refresh', {
			ticket: await ticket(),
			chainId: invite.chainId,
			accountProof: PROOF,
		});
	assert.equal((await refresh()).invite.chainId, invite.chainId);
	assert.deepEqual(
		await client.request('/api/invites/end', {
			ticket: await ticket(),
			chainId: invite.chainId,
		}),
		{ status: 'ended', deviceRemoved: false },
	);
	assert.deepEqual(await refresh(), { status: 'ended', deviceRemoved: false });

	// After a device was removed, only a person's request starts another chain.
	s.invites.endAll();
	assert.deepEqual(await start(await ticket()), {
		status: 'ended',
		deviceRemoved: true,
	});
	assert.equal(s.invites.hasLiveChain, false);
	const allowed = await client.request('/api/invites/start', {
		ticket: await ticket(),
		again: true,
		accountProof: PROOF,
	});
	assert.equal(allowed.status, 'live');
	await client.request('/api/invites/end', {
		ticket: await ticket(),
		chainId: allowed.invite.chainId,
	});

	// A peer that did not join by invite cannot enrol by invite.
	await assert.rejects(s.enrol(client, invite, deviceKey()), /authority/u);

	// A ticket held by a device that has since been removed mints nothing.
	const held = await ticket();
	const count = s.exposure.devices.list().length;
	s.exposure.devices.revokeDevice(deviceId);
	await assert.rejects(start(held), /ticket|revoked/u);
	assert.equal(s.exposure.devices.list().length, count);
	assert.equal(s.invites.hasLiveChain, false);
});

// @covers account-sync: Clients learn eligibility before they upload
// @covers account-sync: Account access needs the server owner's consent
test('status and invite requests never grant consent', options, async (t) => {
	const s = await setup(t);
	const key = deviceKey();
	const { deviceId } = s.exposure.devices.enroll({
		deviceName: 'Laptop',
		publicKeyPem: key.publicKey,
	});
	const { client, ticket } = await s.reconnect(deviceId, key);
	const ask = async (path, body = {}) =>
		client.request(path, { ...body, ticket: await ticket() });
	const access = async (accountProof) =>
		(await ask('/api/account-access/status', accountProof ? { accountProof } : {})).access;
	const other = `${'B'.repeat(42)}A`;
	await assert.rejects(client.request('/api/account-access/status', {}), /ticket/u);
	assert.equal(await access(PROOF), 'allowed');
	assert.equal(await access(other), 'other-account');

	s.invites.withdrawAccess();
	assert.equal(await access(PROOF), 'manual-only');
	const refused = await ask('/api/invites/start', { accountProof: PROOF, again: true });
	assert.equal(refused.status, 'consent-required');
	assert.equal(s.invites.hasLiveChain, false);
	// Asking records a request and grants nothing.
	assert.deepEqual(
		s.invites.accessRequests().map((request) => [request.code, request.deviceName]),
		[[refused.code, 'Laptop']],
	);
	assert.equal(await access(PROOF), 'manual-only');
	assert.deepEqual(await ask('/api/invites/start'), { status: 'consent-required' });
});

// @covers account-sync: Turning account access off ends it everywhere
test('turning access off ends a handshake part-way in, and leaves reconnect and manual devices alone', options, async (t) => {
	const s = await setup(t);
	const key = deviceKey();
	const { deviceId } = s.exposure.devices.enroll({
		deviceName: 'Laptop',
		publicKeyPem: key.publicKey,
	});
	const invite = s.exposure.startInviteChain({ proof: PROOF });
	s.invites.withdrawAccess();
	assert.equal(s.invites.lookup(invite.inviteId).state, 'refused');
	assert.throws(() => s.invites.redeem(invite.inviteId, { deviceId: 'device-late', deviceName: 'Late' }), {
		code: 'invite-unavailable',
	});
	const { client, ticket } = await s.reconnect(deviceId, key);
	const answer = await client.request('/api/account-access/status', { ticket: await ticket(), accountProof: PROOF });
	assert.equal(answer.access, 'manual-only');
	assert.equal(s.exposure.devices.list().length, 1);
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test(
	'remote approval spends a fresh ticket of this peer and checks the current decision',
	options,
	async (t) => {
		const s = await setup(t);
		s.invites.withdrawAccess('undecided');
		const key = deviceKey();
		const { deviceId } = s.exposure.devices.enroll({
			deviceName: 'Admin',
			publicKeyPem: key.publicKey,
		});
		const { client, ticket } = await s.reconnect(deviceId, key);
		const status = async (offer) =>
			client.request('/api/account-access/status', {
				ticket: await ticket(),
				accountProof: PROOF,
				offer,
			});
		const enable = (token, accountProof = PROOF) =>
			client.request('/api/account-access/enable', {
				ticket: token,
				accountProof,
			});
		assert.deepEqual(await status(), { version: 1, access: 'manual-only' });
		assert.equal((await status(true)).canEnable, true);
		assert.equal(s.invites.accessChoice, 'undecided');
		await assert.rejects(enable(await ticket(), 'invalid'), /proof/u);
		const otherKey = deviceKey();
		const other = s.exposure.devices.enroll({
			deviceName: 'Second',
			publicKeyPem: otherKey.publicKey,
		});
		const second = await s.reconnect(other.deviceId, otherKey);
		await assert.rejects(enable(await second.ticket()), /peer/u);
		s.invites.withdrawAccess();
		await assert.rejects(enable(await ticket()), /on the server/u);
		assert.equal((await status(true)).canEnable, undefined);
		s.invites.withdrawAccess('undecided');
		const once = await ticket();
		assert.deepEqual(await enable(once), { version: 1, access: 'allowed' });
		await assert.rejects(enable(once), /ticket/u);
		await assert.rejects(
			enable(await ticket(), `${'B'.repeat(42)}A`),
			/on the server/u,
		);
		assert.equal(s.invites.accessFor(PROOF), 'allowed');
		assert.equal(s.invites.hasLiveChain, false);
		s.invites.withdrawAccess('undecided');
		const stale = await ticket();
		s.exposure.devices.revokeDevice(deviceId);
		await assert.rejects(enable(stale), /ticket|revoked/u);
		assert.equal(s.invites.accessChoice, 'undecided');
	},
);
