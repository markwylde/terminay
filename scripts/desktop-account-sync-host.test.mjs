import assert from 'node:assert/strict';
import { createHash, randomBytes, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import { createHostedHostKey } from '../apps/terminay-server/dist/remote/hostedHostKey.js';
import { startHostedPairingHost } from '../apps/terminay-server/dist/remote/hostedPairingHost.js';
import { createServerRemoteExposure } from '../apps/terminay-server/dist/remote/serverExposure.js';
import {
	deriveAccountKeys,
	inviteRefusalPayload,
	loopbackHostedEndpoints,
	openAccountRecord,
} from '../packages/protocol/dist/index.js';
import {
	createAccountService,
	importDesktopModules,
} from './support/accountService.mjs';
import { startHostedLoopbackRelay } from './support/hostedLoopbackRelay.mjs';

/** Desktop syncing a server and joining it by invite, over real loopback
 * WebRTC with the production pairing host (ADR-0230). */

const RUNTIME_ROOT = process.env.TERMINAY_WEBRTC_RUNTIME_ROOT
	? resolve(process.env.TERMINAY_WEBRTC_RUNTIME_ROOT)
	: fileURLToPath(new URL('../build/webrtc-runtime', import.meta.url));
const options = {
	skip: existsSync(resolve(RUNTIME_ROOT, 'artifact', 'lib', 'index.mjs'))
		? false
		: `selected WebRTC runtime is not staged at ${RUNTIME_ROOT}`,
	timeout: 120_000,
};
const bundled = await importDesktopModules([
	'electron/account/accountSync.ts',
	'electron/account/accountStateStore.ts',
	'electron/remote/desktopHostedConnection.ts',
	'electron/remote/deviceCredentialStore.ts',
]);
const [
	{ AccountSync },
	{ AccountStateStore },
	{
		connectDesktopHostedRemote,
		enrolDesktopByInvite,
		pairDesktopHostedDevice,
		requestDesktopInvite,
	},
	{ DesktopDeviceCredentialStore },
] = bundled.modules;
test.after(() => bundled.remove());

const codec = {
	isAvailable: () => true,
	encrypt: (value) => Buffer.from(`protected:${value}`),
	decrypt: (value) => value.toString('utf8').slice('protected:'.length),
};
const DAY = 24 * 60 * 60_000;

async function setup(t) {
	const relay = await startHostedLoopbackRelay();
	const endpoints = loopbackHostedEndpoints(`http://localhost:${relay.port}`);
	const sessionOrigin = `http://server123.localhost:${relay.port}`;
	const clock = { offset: 0 };
	const invites = new ServerInviteAuthority({ now: () => Date.now() + clock.offset });
	const exposure = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin,
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
		invites,
	});
	const handoff = exposure.start();
	const hostKey = createHostedHostKey();
	const connections = [];
	const diagnostics = [];
	const host = await startHostedPairingHost({
		acceptApplication: (transport) => {
			const connection = {
				connectionId: `connection-${connections.length + 1}`,
				start: () => transport.open(),
				close: async () => undefined,
			};
			connections.push(connection);
			return connection;
		},
		handoff,
		hostKey,
		persistDevices: () => undefined,
		onDiagnostic: (event) => diagnostics.push(event),
		remote: exposure,
		serverId: 'server-a',
		signal: { connectHost: '127.0.0.1' },
		webrtcRuntimeRoot: RUNTIME_ROOT,
		iceServers: [],
	});
	t.after(async () => {
		await host.close();
		await exposure.shutdown();
		await relay.close();
	});
	const account = createAccountService({ appServer: endpoints.appServer });
	let made = 0;
	const desktop = (name) => {
		made += 1;
		const directory = join(bundled.directory, `${relay.port}-${made}`);
		const store = new DesktopDeviceCredentialStore({ directory: join(directory, 'credentials'), codec });
		const dial = {
			store,
			webrtcRuntimeRoot: RUNTIME_ROOT,
			hostedEndpoints: endpoints,
			iceServers: [],
			signal: { connectHost: '127.0.0.1' },
		};
		const world = { servers: [], errors: [], store, dial, used: [] };
		const sync = new AccountSync({
			store: new AccountStateStore({ file: join(directory, 'account-sync.v1.json'), codec }),
			enabled: () => true,
			endpoints: () => endpoints,
			servers: () => world.servers,
			openBrowser: account.browser,
			confirmKeyChange: async () => true,
			confirmDeleteRecords: async () => true,
			invites: async (server, request) => {
				if (world.away) throw new Error('Desktop could not reach hosted signaling.');
				const { answer, serverId, hostPublicKey } = await requestDesktopInvite({
					...dial,
					origin: server.origin,
					expectedServerId: server.serverId,
					request,
				});
				return { answer, serverId, hostPublicKey, sessionOrigin: server.origin };
			},
			hasCredential: async (origin) => (await store.loadDevice(origin)) !== null,
			enrol: (record) => {
				world.used.push(record.invite.inviteId);
				return enrolDesktopByInvite({
					...dial,
					origin: record.sessionOrigin,
					serverId: record.serverId,
					hostPublicKey: world.pin ?? record.hostPublicKey,
					invite: record.invite,
					deviceName: name,
				});
			},
			remember: ({ label, origin, serverId }) => {
				world.servers.push({ profileId: `remote:${serverId}`, label, origin, serverId, embedded: false });
				return `remote:${serverId}`;
			},
			onChanged: () => undefined,
			onBackgroundError: (error) => world.errors.push(error),
			fetch: account.fetch,
			delay: async () => undefined,
		});
		return { sync, world };
	};
	/** Pair the ordinary way: a link and an approved match code. */
	const paired = async (name) => {
		const made = desktop(name);
		let shown;
		const codeShown = new Promise((done) => {
			shown = done;
		});
		const requested = new Promise((done) => {
			const stop = exposure.onApprovalRequested((summary) => {
				stop();
				done(summary);
			});
		});
		const approved = Promise.all([requested, codeShown]).then(() =>
			exposure.approveEnrollment(exposure.listPendingApprovals()[0].approvalId),
		);
		await Promise.all([
			pairDesktopHostedDevice({
				...made.world.dial,
				pairingUrl: `${sessionOrigin}/v1/#${new URL(handoff.pairingUrl).hash.slice(1)}`,
				deviceName: name,
				onMatchCode: shown,
			}),
			approved,
		]);
		made.world.servers.push({ profileId: 'remote:server-a', label: 'Studio', origin: sessionOrigin, serverId: 'server-a', embedded: false });
		return made;
	};
	const stored = async () => {
		const keys = await deriveAccountKeys(account.accountKey, account.subject);
		const [record] = account.records.values();
		return record && openAccountRecord(keys, record, endpoints, Date.now() + clock.offset);
	};
	return { relay, account, clock, connections, desktop, diagnostics, exposure, hostKey, invites, paired, sessionOrigin, stored };
}

// @covers account-sync: Opening a synced server enrols the device
// @covers account-sync: Syncing is chosen per server
test('a paired Desktop syncs its server and another one joins with the invite, then connects', options, async (t) => {
	const { connections, desktop, exposure, hostKey, invites, paired, sessionOrigin, stored } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	const record = await stored();
	assert.equal(record.hostPublicKey, hostKey.publicKey);
	assert.equal(record.sessionOrigin, sessionOrigin);
	assert.equal(connections.length, 0, 'asking for an invite opens no window');

	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	assert.equal(entry.label, 'Studio');
	const profileId = await two.sync.open(entry.id);
	assert.deepEqual(two.world.errors, []);
	const successor = await stored();
	assert.notEqual(successor.invite.inviteId, record.invite.inviteId);
	assert.equal(invites.holds(successor.invite.chainId, successor.invite.inviteId), true);
	const [notice] = exposure.listJoinedDevices();
	assert.equal(notice.deviceName, 'Second Desktop');
	const connected = await connectDesktopHostedRemote({ ...two.world.dial, origin: sessionOrigin, expectedServerId: 'server-a' });
	assert.equal(connections.length, 1);
	await connected.transport.close({ code: 'normal' });

	// Turning it off on the first Desktop stops the invite the second stored.
	await one.sync.setSync('remote:server-a', false);
	assert.equal(await stored(), undefined);
	assert.equal(invites.hasLiveChain, false);
	await two.sync.connected(profileId);
	assert.equal(two.sync.snapshot().servers[0].sync, 'off');
	assert.equal(invites.hasLiveChain, false);
});

// @covers account-sync: Desktop keeps a synced server's invite usable
// @covers account-sync: Revoking a device ends sync for the server
test('an ageing invite is replaced on connect, and a revocation is shown, not undone', options, async (t) => {
	const { clock, exposure, invites, paired, sessionOrigin, stored } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	clock.offset = -10 * DAY;
	await one.sync.setSync('remote:server-a', true);
	const first = await stored();
	await one.sync.connected('remote:server-a');
	assert.equal((await stored()).invite.inviteId, first.invite.inviteId);
	clock.offset = 60_000;
	await one.sync.connected('remote:server-a');
	const second = await stored();
	assert.notEqual(second.invite.inviteId, first.invite.inviteId);
	assert.equal(second.invite.chainId, first.invite.chainId);

	const { publicKey } = (await import('node:crypto')).generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { format: 'pem', type: 'spki' },
		privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
	});
	exposure.devices.enroll({ deviceId: 'device-lost', deviceName: 'Lost phone', publicKeyPem: publicKey });
	await exposure.revokeDevice('device-lost');
	await one.sync.connected('remote:server-a');
	assert.equal(one.sync.snapshot().servers[0].sync, 'ended');
	assert.equal(invites.hasLiveChain, false);
	assert.deepEqual(one.world.errors, []);
	assert.equal((await one.world.store.loadDevice(sessionOrigin)).deviceName, 'First Desktop');
});

// @covers account-sync: A refused invite is answered
// @covers account-sync: Syncing is chosen per server
test('a refused invite is known at once, and a chain ends once its server is back', options, async (t) => {
	const { desktop, exposure, invites, paired } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	one.world.away = true;
	await one.sync.setSync('remote:server-a', false);
	assert.equal(invites.hasLiveChain, true);
	one.world.away = false;
	await one.sync.connected('remote:server-a');
	assert.equal(invites.hasLiveChain, false);
	const started = Date.now();
	await assert.rejects(two.sync.open(entry.id), /no longer accepts the synced invite/u);
	assert.ok(Date.now() - started < 10_000, 'the refusal is not a timeout');
	assert.equal(two.world.used.length, 1);
	assert.deepEqual(exposure.listJoinedDevices(), []);
});

// @covers account-sync: Opening a synced server enrols the device
test('through a relay that loses the refusal, opening still ends with what to do', options, async (t) => {
	const { desktop, paired, relay } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	one.world.away = true;
	await one.sync.setSync('remote:server-a', false);
	one.world.away = false;
	await one.sync.connected('remote:server-a');
	for (const [loses, limit] of [['strip', 10_000], ['drop', 60_000]]) {
		relay.state.inviteRefusals = loses;
		const started = Date.now();
		await assert.rejects(
			two.sync.open(entry.id),
			/could not be opened\. Check that it is running, or add it with a pairing link/u,
		);
		const took = Date.now() - started;
		assert.ok(took < limit, `${loses}: ${took} ms`);
	}
	assert.equal(two.world.used.length, 2, 'the same invite is not tried again by itself');
	assert.equal(two.sync.syncedProfiles().length, 1, 'the entry stays');
});

// @covers account-sync: Joining with an invite
test('a host with another key is told nothing about the device', options, async (t) => {
	const { desktop, exposure, invites, paired, sessionOrigin } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	two.world.pin = randomBytes(32).toString('base64url');
	await assert.rejects(two.sync.open(two.sync.syncedProfiles()[0].id));
	assert.equal(two.world.used.length, 1, 'another key is not tried again');
	assert.deepEqual(exposure.listJoinedDevices(), []);
	assert.equal(await two.world.store.loadDevice(sessionOrigin), null);
	assert.equal(invites.hasLiveChain, true);
});

// @covers account-sync: A refused invite is answered
test('a refusal meant for another device is ignored, and one for this device is not', options, async (t) => {
	const { desktop, hostKey, invites, paired, relay } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	const refusal = ({ sessionId, deviceId }, clientNonce, key) =>
		sign(null, inviteRefusalPayload({ sessionId, inviteId: deviceId, clientNonce }), key).toString('base64url');
	let sent = 0;
	relay.state.refusalsFor = (join) => {
		if (!join.deviceId.startsWith('invite-')) return [];
		sent += 1;
		return [
			// The server's own, for a join by somebody else.
			refusal(join, randomBytes(32).toString('base64url'), hostKey.privateKeyPem),
			// For this join, but by another key.
			refusal(join, join.clientNonce, createHostedHostKey().privateKeyPem),
			randomBytes(64).toString('base64url'),
			'nonsense',
			null,
			{ inviteRefusal: true },
		];
	};
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	assert.equal(await two.sync.open(two.sync.syncedProfiles()[0].id), 'remote:server-a');
	assert.equal(sent, 1, 'the first dial went through');
	assert.equal(two.world.used.length, 1);
	assert.deepEqual(two.world.errors, []);

	// Its own refusal still ends the wait at once, among all the others.
	const three = desktop('Third Desktop');
	await three.sync.signIn();
	invites.endAll();
	const started = Date.now();
	await assert.rejects(three.sync.open(three.sync.syncedProfiles()[0].id), /no longer accepts the synced invite/u);
	assert.ok(Date.now() - started < 10_000);
});

// @covers account-sync: The account key stays where it is held
test('nothing written about sync names an invite, a chain, a key, a token or the subject', options, async (t) => {
	const written = [];
	for (const method of ['log', 'info', 'warn', 'error', 'debug'])
		t.mock.method(console, method, (...values) => written.push(values.map(String).join(' ')));
	const { account, desktop, diagnostics, exposure, invites, paired, relay, stored } = await setup(t);
	account.subject = 'subject-that-must-stay-private';
	const secrets = new Set([account.subject, account.accountKey.toString('base64url'), account.accountKey.toString('hex')]);
	const learn = async () => {
		const record = await stored();
		if (record === undefined) return;
		const { inviteId, privateKey, chainId } = record.invite;
		for (const secret of [inviteId, inviteId.slice('invite-'.length), privateKey, chainId, chainId.slice('chain-'.length)])
			secrets.add(secret);
	};
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.setSync('remote:server-a', true);
	await learn();
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const three = desktop('Third Desktop');
	await three.sync.signIn();
	await two.sync.open(two.sync.syncedProfiles()[0].id);
	await learn();
	// And when things go wrong: a refusal, a lost server, a store that is down.
	invites.endAll();
	relay.state.inviteRefusals = 'forward';
	await assert.rejects(three.sync.open(three.sync.syncedProfiles()[0].id), (error) => {
		written.push(String(error.stack));
		return true;
	});
	one.world.away = true;
	await one.sync.connected('remote:server-a');
	one.world.away = false;
	account.offline = true;
	await two.sync.refreshList(true);
	account.offline = false;
	await one.sync.deleteRecords();

	const { checkValue } = await deriveAccountKeys(account.accountKey, account.subject);
	secrets.add(checkValue);
	for (const token of [...account.accessTokens, ...account.refreshTokens]) secrets.add(token);
	for (const [secret] of account.records) secrets.add(secret);
	assert.ok(secrets.size > 10);
	const errors = [one, two, three].flatMap(({ world }) => world.errors.map((error) => `${error.stack} ${JSON.stringify(error)}`));
	assert.ok(diagnostics.length > 0 && errors.length > 0);
	const everything = JSON.stringify([
		diagnostics,
		exposure.audit.list(),
		errors,
		written,
		[one, two, three].map(({ sync }) => [sync.snapshot(), sync.syncedProfiles()]),
	]);
	for (const secret of secrets)
		assert.equal(everything.includes(secret), false, createHash('sha256').update(secret).digest('hex').slice(0, 8));
});
