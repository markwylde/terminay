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
import { loopbackIceServers } from './support/loopbackStun.mjs';

const ICE_SERVERS = await loopbackIceServers();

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
	/** What a test asks the server directly, it asks as the allowed account. */
	const invites = new (class extends ServerInviteAuthority {
		account;
		allow(proof) {
			this.account = proof;
			super.allow(proof);
		}
		holds(chainId, inviteId) {
			return super.holds(chainId, inviteId, this.account);
		}
	})({ now: () => Date.now() + clock.offset });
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
				start: async () => {
					await transport.open();
					await new Promise(() => {});
				},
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
		iceServers: ICE_SERVERS,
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
			iceServers: ICE_SERVERS,
			signal: { connectHost: '127.0.0.1' },
		};
		const world = { servers: [], errors: [], store, dial, used: [] };
		const sync = new AccountSync({
			store: new AccountStateStore({ file: join(directory, 'account-sync.v1.json'), codec }),
			endpoints: () => endpoints,
			servers: () => world.servers,
			openBrowser: account.browser,
			confirmRemoteAccess: async () => world.confirmed === true,
			confirmKeyChange: async () => true,
			confirmDeleteRecords: async () => true,
			// No Desktop here hosts the server; its owner allows each account.
			consent: { choice: () => undefined, allow: () => undefined, decline: () => undefined },
			invites: async (server, request) => {
				if (world.away) throw new Error('Desktop could not reach hosted signaling.');
				if (request.action === 'access' && !world.manual) invites.allow(request.accountProof);
				const { answer, serverId, hostPublicKey } = await requestDesktopInvite({
					...dial,
					origin: server.origin,
					expectedServerId: server.serverId,
					request,
				});
				return { answer, serverId, hostPublicKey, sessionOrigin: server.origin };
			},
			identity: async ({ origin, serverId }) => {
				const pinned = await store.loadPinnedHostKey(origin);
				return pinned === null ? undefined : { serverId, sessionOrigin: origin, hostPublicKey: pinned.publicKey };
			},
			rename: (profileId, label) => {
				world.servers = world.servers.map((server) => (server.profileId === profileId ? { ...server, label } : server));
			},
			forget: async (profileId) => {
				const [gone] = world.servers.filter((server) => server.profileId === profileId);
				await store.remove(gone.origin);
				world.servers = world.servers.filter((server) => server !== gone);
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
			// A dial here can outlast the time forgetting a server gives it.
			delay: (ms) => new Promise((done) => setTimeout(done, ms === 5_000 ? 30_000 : 0).unref()),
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
// @covers account-sync: Approved connections are in the account while signed in
// @covers account-sync: A deletion reaches every device
test('a paired Desktop syncs its server and another one joins with the invite, then connects', options, async (t) => {
	const { connections, desktop, exposure, hostKey, invites, paired, sessionOrigin, stored } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.connected('remote:server-a');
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

	// Forgetting it on the first Desktop ends the invite the second stored, and
	// the second forgets it with its key.
	assert.equal(two.sync.inAccount(profileId), true);
	await one.sync.removeServer('remote:server-a');
	assert.equal('deletedAt' in (await stored()), true);
	assert.equal(invites.hasLiveChain, false);
	await two.sync.refreshList(true);
	assert.deepEqual(two.world.servers, []);
	assert.equal(await two.world.store.loadDevice(sessionOrigin), null);
});

// @covers account-sync: An invite in the account is kept usable
// @covers account-sync: Revoking a device ends sync for the server
test('an ageing invite is replaced on connect, and a revocation is shown, not undone', options, async (t) => {
	const { clock, exposure, invites, paired, sessionOrigin, stored } = await setup(t);
	const one = await paired('First Desktop');
	clock.offset = -10 * DAY;
	await one.sync.signIn();
	await one.sync.connected('remote:server-a');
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
	// Only a person lets new devices in again.
	const again = await one.sync.addServer('remote:server-a');
	assert.equal(again, undefined);
	assert.equal(one.sync.snapshot().servers[0].sync, 'on');
	assert.equal(invites.hasLiveChain, true);
	assert.deepEqual(one.world.errors, []);
	assert.equal((await one.world.store.loadDevice(sessionOrigin)).deviceName, 'First Desktop');
});

// @covers account-sync: A refused invite is answered
test('a refused invite is known at once', options, async (t) => {
	const { desktop, exposure, invites, paired } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.connected('remote:server-a');
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	invites.endAll();
	assert.equal(invites.hasLiveChain, false);
	const started = Date.now();
	await assert.rejects(two.sync.open(entry.id), /Studio needs a pairing link/u);
	assert.ok(Date.now() - started < 10_000, 'the refusal is not a timeout');
	assert.equal(two.world.used.length, 1);
	assert.deepEqual(exposure.listJoinedDevices(), []);
});

// @covers account-sync: Opening a synced server enrols the device
test('through a relay that loses the refusal, opening still ends with what to do', options, async (t) => {
	const { desktop, invites, paired, relay } = await setup(t);
	const one = await paired('First Desktop');
	await one.sync.signIn();
	await one.sync.connected('remote:server-a');
	const two = desktop('Second Desktop');
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	invites.endAll();
	for (const [loses, limit] of [['strip', 10_000], ['drop', 60_000]]) {
		relay.state.inviteRefusals = loses;
		const started = Date.now();
		await assert.rejects(
			two.sync.open(entry.id),
			/is offline or could not be reached\. Check that it is running/u,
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
	await one.sync.connected('remote:server-a');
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
	await one.sync.connected('remote:server-a');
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
	await assert.rejects(three.sync.open(three.sync.syncedProfiles()[0].id), /Studio needs a pairing link/u);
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
	await one.sync.connected('remote:server-a');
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

// @covers account-sync: A paired administrator may confirm the first account remotely
test(
	'Desktop confirms a first account over the paired peer and uploads a usable invite',
	options,
	async (t) => {
		const { paired, invites, stored } = await setup(t);
		const { sync, world } = await paired('First Desktop');
		world.manual = true;
		await sync.signIn();
		await sync.addServer('remote:server-a');
		assert.equal(invites.accessChoice, 'undecided');
		assert.equal(await stored(), undefined);
		world.confirmed = true;
		await sync.addServer('remote:server-a');
		const record = await stored();
		assert.equal(invites.accessChoice, 'allowed');
		assert.equal(
			invites.holds(record.invite.chainId, record.invite.inviteId),
			true,
		);
		assert.deepEqual(world.errors, []);
	},
);
