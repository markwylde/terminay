import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	accountRecordId,
	deriveAccountKeys,
	openAccountRecord,
	parseHostedEndpoints,
	PRODUCTION_HOSTED_ENDPOINTS,
	sealAccountRecord,
} from '../packages/protocol/dist/index.js';
import { ServerInviteAuthority } from '../packages/server-core/dist/remote/index.js';
import {
	createAccountService,
	importDesktopModules,
	visitReturnPage,
} from './support/accountService.mjs';

/** Desktop's optional account and sync, with every server faked (ADR-0230, ADR-0231).
 * `desktop-account-sync-host.test.mjs` runs it against a real pairing host. */

const bundled = await importDesktopModules([
	'electron/account/accountSync.ts',
	'electron/account/accountSignInListener.ts',
	'electron/account/accountStateStore.ts',
	'electron/account/accountRecordsClient.ts',
	'electron/account/accountWindowAccess.ts',
]);
const [
	{ AccountSync },
	{ listenForAccountSignIn },
	{ AccountStateStore, EMPTY_ACCOUNT_STATE },
	{ AccountRecordsClient },
	{ refuseAccountUse },
] = bundled.modules;
const root = await mkdtemp(join(tmpdir(), 'terminay-account-state-'));
test.after(async () => {
	await bundled.remove();
	await rm(root, { force: true, recursive: true });
});

const endpoints = parseHostedEndpoints({
	appServer: 'https://app.example.com',
	sessionServer: 'https://<session>.example.com',
});
const hostPublicKey = randomBytes(32).toString('base64url');
const origin = (id) => `https://${id}.example.com`;
const studio = { profileId: 'remote:studio', label: 'Studio', embedded: false, serverId: 'server-studio', origin: origin('studio-0001') };
const laptop = { profileId: 'local:own', label: 'Laptop', embedded: true, serverId: 'server-laptop' };

function codec(change = {}) {
	const mask = (bytes) => Buffer.from(bytes.map((byte) => byte ^ 0x5a));
	return {
		isAvailable: () => true,
		encrypt: (value) => mask(Buffer.from(value)),
		decrypt: (value) => mask(value).toString('utf8'),
		...change,
	};
}

let sequence = 0;

/** One signed-out Desktop. `hosts` maps server ids to their real invite
 * authorities, shared between Desktops as the servers would be. */
function desktop(service, change = {}) {
	sequence += 1;
	const file = change.file ?? join(root, `account-${sequence}.json`);
	const world = {
		file,
		endpoints,
		servers: change.servers ?? [laptop, studio],
		hosts: change.hosts ?? hosts(),
		away: new Set(),
		owner: change.owner ?? 'allows',
		asked: [],
		enrolled: [],
		credentials: new Set(),
		answers: { key: true, delete: true },
		dialogs: [],
		changes: 0,
		errors: [],
		waits: [],
		clock: 0,
	};
	const sync = new AccountSync({
		store: new AccountStateStore({ file, codec: change.codec ?? codec() }),
		endpoints: () => world.endpoints,
		servers: () => world.servers,
		openBrowser: (url) => (world.browser ?? service.browser)(url),
		confirmRemoteAccess: async (question) => {
			world.dialogs.push(question);
			await world.beforeConfirm?.();
			return world.answers.enable === true;
		},
		confirmKeyChange: async () => {
			world.dialogs.push('key');
			return world.answers.key;
		},
		confirmDeleteRecords: async () => {
			world.dialogs.push('delete');
			return world.answers.delete;
		},
		consent: {
			choice: () => world.hosts.get('server-laptop')?.accessChoice,
			allow: (proof) => world.hosts.get('server-laptop').allow(proof),
			decline: () => world.hosts.get('server-laptop').withdrawAccess(),
		},
		invites: async (server, request) => {
			world.asked.push({ serverId: server.serverId, ...request });
			if (world.away.has(server.serverId)) throw new Error('Desktop could not reach hosted signaling.');
			const authority = world.hosts.get(server.serverId);
			const identity = {
				serverId: server.serverId,
				sessionOrigin: server.origin ?? origin('laptop-0001'),
				hostPublicKey,
			};
			const proof = request.accountProof;
			if (request.action === 'enable') {
				request.check(world.currentPin ?? hostPublicKey);
				authority.allowFirstAccount(proof);
				const access = authority.accessFor(proof);
				world.afterEnable?.();
				return { ...identity, answer: { status: 'access', access } };
			}
			if (request.action === 'access') {
				if (world.older?.has(server.serverId)) throw new Error('Not found');
				// Unless a test says otherwise, each server's owner allows the
				// account that asks.
				if (world.owner === 'allows') authority.allow(proof);
				return {
					...identity,
					answer: {
						status: 'access',
						access: authority.accessFor(proof),
						...(authority.canEnableRemotely && !world.legacy
							? { canEnable: true }
							: {}),
					},
				};
			}
			if (request.action === 'start')
				try {
					return { ...identity, answer: { status: 'live', invite: authority.start({ again: request.again === true, proof, device: { deviceId: 'device-this', deviceName: 'Terminay Desktop' } }) } };
				} catch (error) {
					return {
						...identity,
						answer: error.code === 'consent-required' ? { status: 'consent-required' } : { status: 'ended', deviceRemoved: true },
					};
				}
			if (request.action === 'end') {
				authority.end(request.chainId);
				return { ...identity, answer: { status: 'ended', deviceRemoved: false } };
			}
			try {
				return {
					...identity,
					answer:
						request.inviteId !== undefined && authority.holds(request.chainId, request.inviteId, proof)
							? { status: 'live' }
							: { status: 'live', invite: authority.refresh(request.chainId, proof) },
				};
			} catch {
				return { ...identity, answer: { status: 'ended', deviceRemoved: authority.endedByRevocation } };
			}
		},
		identity: async (server) =>
			world.unpinned?.has(server.serverId)
				? undefined
				: { serverId: server.serverId, sessionOrigin: server.origin ?? origin('laptop-0001'), hostPublicKey },
		rename: (profileId, label) => {
			world.servers = world.servers.map((server) => (server.profileId === profileId ? { ...server, label } : server));
		},
		forget: async (profileId) => {
			if (world.shown === profileId) throw new Error('A window is showing this server.');
			world.servers = world.servers.filter((server) => server.profileId !== profileId);
		},
		hasCredential: async (value) => world.credentials.has(value),
		enrol: async (record) => {
			world.enrolled.push(record.invite.inviteId);
			if (world.away.has(record.serverId)) throw new Error('Desktop could not reach hosted signaling.');
			await world.beforeEnrol?.(record);
			try {
				const { chainId: _chain, ...successor } = world.hosts
					.get(record.serverId)
					.redeem(record.invite.inviteId, { deviceId: `device-${randomBytes(6).toString('hex')}`, deviceName: 'Terminay Desktop' });
				return successor;
			} catch {
				throw Object.assign(new Error('refused'), { code: 'invite-refused' });
			}
		},
		remember: ({ label, origin: address, serverId }) => {
			const profileId = `remote:${serverId}`;
			world.servers = [...world.servers, { profileId, label, embedded: false, serverId, origin: address }];
			return profileId;
		},
		onChanged: () => {
			world.changes += 1;
		},
		onBackgroundError: (error) => world.errors.push(error),
		fetch: service.fetch,
		now: () => Date.now() + world.clock,
		delay: async (ms) => {
			// How long forgetting waits for a server; the fakes answer at once.
			if (ms === 5_000) return new Promise((resolve) => setTimeout(resolve, 200).unref());
			world.waits.push(ms);
			await world.whileWaiting?.();
		},
		...change.options,
	});
	return { sync, world };
}

/** A server whose owner allows the account. What a test does to it directly is
 * done as that account. */
class AllowedInvites extends ServerInviteAuthority {
	account = 'A'.repeat(43);
	constructor(...options) {
		super(...options);
		super.allow(this.account);
	}
	allow(proof) {
		this.account = proof;
		super.allow(proof);
	}
	start(options = {}) {
		return super.start({ proof: this.account, ...options });
	}
	refresh(chainId, proof = this.account) {
		return super.refresh(chainId, proof);
	}
	holds(chainId, inviteId, proof = this.account) {
		return super.holds(chainId, inviteId, proof);
	}
}

function hosts() {
	return new Map([
		['server-studio', new AllowedInvites()],
		['server-laptop', new AllowedInvites()],
	]);
}

const service = () => createAccountService({ appServer: endpoints.appServer });
const stateOf = (sync, profileId) => sync.snapshot().servers.find((server) => server.profileId === profileId)?.sync;
const opened = async (account) => {
	const keys = await deriveAccountKeys(account.accountKey, account.subject);
	return Promise.all([...account.records.values()].map((record) => openAccountRecord(keys, record, endpoints)));
};
/** Sign in, and wait until every server was asked for its invite. */
async function joined({ sync, world }) {
	await sync.signIn();
	await reached({ sync, world });
}
async function reached({ sync, world }) {
	for (const { profileId } of world.servers) await sync.connected(profileId);
}
const labels = ({ sync, world }) => [...world.servers.map(({ label }) => label), ...sync.syncedProfiles().map(({ label }) => label)].sort();
/** Work nobody waits for, such as keeping Desktop's own invite usable. */
async function until(check, message) {
	const deadline = Date.now() + 5_000;
	while (!check()) {
		if (Date.now() > deadline) assert.fail(message ?? 'timed out');
		await new Promise((resolve) => setImmediate(resolve));
	}
}

// Sign-in listener ------------------------------------------------------------

function raw(redirectUri, { method = 'GET', path, headers = {}, body } = {}) {
	const url = new URL(redirectUri);
	return new Promise((resolve, reject) => {
		const request = httpRequest(
			{ host: '127.0.0.1', port: url.port, method, path: path ?? url.pathname, headers: { host: url.host, ...headers } },
			(response) => {
				let text = '';
				response.on('data', (chunk) => {
					text += chunk;
				});
				response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, text }));
			},
		);
		request.on('error', reject);
		request.end(body);
	});
}

// @covers account-sync: Desktop sign-in uses the system browser
test('the listener takes one result, for its own state, from its own page', async () => {
	const listener = await listenForAccountSignIn();
	const { redirectUri } = listener;
	assert.match(redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/account\/callback$/u);
	const own = new URL(redirectUri).origin;
	const path = '/account/callback?code=c&state=right';
	assert.equal((await raw(redirectUri, { path })).status, 400, 'nothing is expected yet');
	listener.expect('right');
	for (const [name, options, status] of [
		['another state', { path: '/account/callback?code=c&state=wrong' }, 400],
		['no state', { path: '/account/callback?code=c' }, 400],
		['two states', { path: `${path}&state=wrong` }, 400],
		['a rebound name', { path, headers: { host: 'evil.example' } }, 403],
		['localhost', { path, headers: { host: `localhost:${new URL(redirectUri).port}` } }, 403],
		['another origin', { path, headers: { origin: 'https://evil.example' } }, 403],
		['an unnamed origin with another state', { path: '/account/callback?code=c&state=wrong', headers: { origin: 'null' } }, 400],
		// Some browsers send this after a redirect between sites.
		['an unnamed origin', { path, headers: { origin: 'null' } }, 200],
		['an icon', { path: '/favicon.ico' }, 404],
		['another method', { path, method: 'PUT' }, 405],
	])
		assert.equal((await raw(redirectUri, options)).status, status, name);

	const page = await raw(redirectUri, { path });
	assert.equal(page.status, 200);
	assert.equal(page.headers['cache-control'], 'no-store');
	assert.equal(page.headers['referrer-policy'], 'no-referrer');
	assert.match(page.headers['content-security-policy'], /^default-src 'none'; script-src 'sha256-[^']+'; connect-src 'self'; /u);
	assert.doesNotMatch(page.text, /src=|href=/u);
	assert.ok(page.text.indexOf('history.replaceState') < page.text.indexOf('fetch('), 'the address is cleared first');
	const once = /once:"([^"]+)"/u.exec(page.text)[1];
	const url = `${own}${path}#darkauth_key_jwe=secret`;
	const post = (body, headers = {}) =>
		raw(redirectUri, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: own, ...headers },
			body: typeof body === 'string' ? body : JSON.stringify(body),
		});
	assert.equal((await post({ once: 'guess', url })).status, 403);
	assert.equal((await post({ once, url }, { origin: 'https://evil.example' })).status, 403);
	assert.equal((await post({ once, url }, { origin: 'null' })).status, 403);
	assert.equal((await post({ once, url }, { 'content-type': 'text/plain' })).status, 403);
	assert.equal((await post({ once, url: url.replace('right', 'wrong') })).status, 400);
	assert.equal((await post({ once, url: `https://evil.example${path}` })).status, 400);
	assert.equal((await post('{')).status, 400);
	assert.equal((await post({ once, url: `${url}${'x'.repeat(70_000)}` })).status, 400);
	assert.equal((await post({ once, url })).status, 204);
	assert.equal(await listener.returned, url);
	await assert.rejects(raw(redirectUri, { path }), 'the listener is gone after its one result');
});

test('the listener ends at its time limit and when it is cancelled', async () => {
	const late = await listenForAccountSignIn({ timeoutMs: 20 });
	const keepAlive = setTimeout(() => undefined, 5_000);
	await assert.rejects(late.returned, { reason: 'timeout' });
	clearTimeout(keepAlive);
	await assert.rejects(raw(late.redirectUri));
	const controller = new AbortController();
	const cancelled = await listenForAccountSignIn({ signal: controller.signal });
	controller.abort();
	await assert.rejects(cancelled.returned, { reason: 'cancelled' });
	await assert.rejects(raw(cancelled.redirectUri));
});

// Signing in and out ----------------------------------------------------------

// @covers account-sync: An account is optional
test('signed out, nothing is requested and no server is asked anything', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	sync.changed('remote:studio');
	sync.paired('remote:studio');
	sync.endpointsChanged();
	await sync.removeServer('remote:studio');
	assert.equal(sync.inAccount('remote:studio'), false);
	await assert.rejects(sync.addServer('remote:studio'), /Sign in first/u);
	await assert.rejects(sync.deleteRecords(), /Sign in first/u);
	assert.deepEqual(sync.snapshot(), { status: 'signed-out', appServerHost: 'app.example.com',
		ownServer: { name: 'Laptop', consent: 'allowed', otherAccount: false, ask: false },
		unreadable: 0, servers: [] });
	assert.deepEqual(sync.syncedProfiles(), []);
	assert.deepEqual(account.requests, []);
	assert.deepEqual(world.asked, []);
	assert.equal(existsSync(world.file), false);
});

// @covers account-sync: Approved connections are in the account while signed in
// @covers account-sync: The account key stays where it is held
test('signing in adds the servers this computer has, and no secret is shown or stored in the clear', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	assert.deepEqual(sync.snapshot(), {
		status: 'signed-in',
		displayName: 'Alex',
		appServerHost: 'app.example.com',
		ownServer: { name: 'Laptop', consent: 'allowed', otherAccount: false, ask: false },
		unreadable: 0,
		servers: [
			{ profileId: 'local:own', sync: 'unavailable', detail: 'Expose this server to add it to your account.' },
			{ profileId: 'remote:studio', sync: 'on' },
		],
	});
	const [record] = await opened(account);
	assert.equal(account.records.size, 1);
	assert.deepEqual({ ...record, invite: undefined }, { serverId: 'server-studio', sessionOrigin: studio.origin, hostPublicKey, displayName: 'Studio', invite: undefined });
	assert.equal(world.hosts.get('server-studio').holds(record.invite.chainId, record.invite.inviteId), true);
	const authorization = new URL(account.opened[0]);
	assert.match(authorization.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/account\/callback$/u);
	assert.equal(authorization.searchParams.get('prompt'), null);
	const saved = readFileSync(world.file, 'utf8');
	assert.deepEqual(Object.keys(JSON.parse(saved)), ['schema', 'encrypted']);
	for (const secret of [account.accountKey.toString('base64url'), [...account.refreshTokens][0], account.subject])
		assert.equal(Buffer.from(JSON.parse(saved).encrypted, 'base64').includes(secret), false);
	for (const { url, headers } of account.requests) {
		const store = url.startsWith(`${endpoints.appServer}/api/account/records`);
		assert.equal('authorization' in headers, store, url);
		assert.doesNotMatch(url, /access-|refresh-/u);
	}

	// A restart needs no browser: the refresh token is enough.
	const again = desktop(account, { file: world.file, hosts: world.hosts });
	assert.equal(again.sync.snapshot().status, 'signed-in');
	await again.sync.refreshList();
	assert.deepEqual(again.world.errors, []);
	assert.equal(account.opened.length, 1);
});

// @covers account-sync: Clients learn eligibility before they upload
test('a server that is away, or cannot say it allows the account, is not put in it', async () => {
	const account = service();
	const one = desktop(account);
	one.world.away.add('server-studio');
	await joined(one);
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(one.sync, 'remote:studio'), 'off');

	one.world.away.clear();
	one.world.older = new Set(['server-studio']);
	await reached(one);
	assert.equal(account.records.size, 0);
	assert.match(one.sync.snapshot().servers[1].detail, /needs a newer version/u);

	one.world.older.clear();
	await reached(one);
	assert.equal(stateOf(one.sync, 'remote:studio'), 'on');
	assert.equal(account.records.size, 1);

	// A server that stops being able to say so leaves the account, not this device.
	one.world.older.add('server-studio');
	await reached(one);
	assert.equal(account.records.size, 0);
	assert.equal(one.world.servers.length, 2);
});

// @covers account-sync: Approved connections are in the account while signed in
test('a server paired, or exposed, while signed in is added without being asked', async () => {
	const account = service();
	const { sync, world } = desktop(account, { servers: [laptop] });
	await joined({ sync, world });
	assert.equal(account.records.size, 0);
	world.servers = [laptop, studio];
	sync.paired('remote:studio');
	await until(() => account.records.size === 1);
	world.servers = [{ ...laptop, exposed: true, recordName: 'studio-laptop' }, studio];
	sync.exposed('local:own');
	await until(() => account.records.size === 2);
	await reached({ sync, world });
	const records = await opened(account);
	assert.deepEqual(records.map(({ displayName }) => displayName).sort(), ['Studio', 'studio-laptop'], 'not as Local');
	assert.ok(records.every(({ invite }) => invite !== undefined));
	// Hiding it again does not take it out.
	world.servers = [laptop, studio];
	assert.equal(stateOf(sync, 'local:own'), 'on');
});

// @covers account-sync: A rename reaches every device
test('a rename on one device reaches the other, and is kept while offline', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { hosts: one.world.hosts });
	await joined(two);
	const rename = (label) => {
		one.world.servers = one.world.servers.map((server) => (server === one.world.servers[1] ? { ...server, label } : server));
		one.sync.changed('remote:studio');
	};
	rename('Edit suite');
	await until(() => stateOf(one.sync, 'remote:studio') === 'on' && !one.sync.snapshot().servers[1].detail);
	await two.sync.refreshList(true);
	assert.deepEqual(labels(two), ['Edit suite', 'Laptop']);
	assert.deepEqual(labels(one), ['Edit suite', 'Laptop']);

	account.offline = true;
	rename('Studio B');
	await until(() => one.world.errors.length > 0);
	assert.match(one.sync.snapshot().servers[1].detail, /new name is on this computer.*saved to your account when/u);
	assert.ok(one.sync.snapshot().problem);
	account.offline = false;
	await one.sync.refreshList(true);
	assert.equal(one.sync.snapshot().problem, undefined);
	await two.sync.refreshList(true);
	assert.deepEqual(labels(two), ['Laptop', 'Studio B']);

	// Renamed on both: what the account holds stands.
	account.offline = true;
	rename('One');
	two.world.servers = two.world.servers.map((server) => (server.label === 'Studio B' ? { ...server, label: 'Two' } : server));
	account.offline = false;
	await two.sync.refreshList(true);
	await one.sync.refreshList(true);
	assert.deepEqual(labels(one), labels(two));
});

// @covers account-sync: A rename reaches every device
test('a server this computer has not opened can be renamed and deleted', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await joined(two);
	const [{ id }] = two.sync.syncedProfiles();
	await two.sync.renameServer(id, 'Edit suite');
	assert.deepEqual(labels(two), ['Edit suite']);
	await one.sync.refreshList(true);
	assert.deepEqual(labels(one), ['Edit suite', 'Laptop']);
	assert.equal(two.sync.inAccount(id), true);
	await two.sync.removeServer(id);
	assert.deepEqual(labels(two), []);
	await one.sync.refreshList(true);
	assert.deepEqual(labels(one), ['Laptop']);
});

/** Forget as Desktop does: the account first, then this computer. */
async function forget({ sync, world }, profileId) {
	await sync.removeServer(profileId);
	world.servers = world.servers.filter((server) => server.profileId !== profileId);
}

// @covers account-sync: A deletion reaches every device
test('forgetting a server forgets it everywhere, and its invites end', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { hosts: one.world.hosts });
	await joined(two);
	await forget(one, 'remote:studio');
	assert.equal(one.world.hosts.get('server-studio').hasLiveChain, false);
	const [record] = await opened(account);
	assert.deepEqual(Object.keys(record).sort(), ['chainId', 'deletedAt', 'serverId']);
	await one.sync.refreshList(true);
	assert.deepEqual(labels(one), ['Laptop'], 'it is not listed again');

	// The other is showing it, so it waits until no window does.
	two.world.shown = 'remote:studio';
	await two.sync.refreshList(true);
	await two.sync.connected('remote:studio');
	assert.deepEqual(labels(two), ['Laptop', 'Studio']);
	assert.equal('deletedAt' in (await opened(account))[0], true, 'it is not written back');
	two.world.shown = undefined;
	await two.sync.refreshList(true);
	assert.deepEqual(labels(two), ['Laptop']);
});

// @covers account-sync: A deletion reaches every device
test('a server forgotten offline is deleted later, even after a restart', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	account.offline = true;
	await forget(one, 'remote:studio');
	assert.match(one.sync.snapshot().problem, /still on your other devices/u);
	assert.equal('deletedAt' in (await opened(account))[0], false);
	account.offline = false;
	const again = desktop(account, { file: one.world.file, servers: [laptop], hosts: one.world.hosts });
	await again.sync.refreshList(true);
	assert.deepEqual(labels(again), ['Laptop']);
	assert.equal('deletedAt' in (await opened(account))[0], true);
	assert.equal(again.sync.snapshot().problem, undefined);
});

// @covers account-sync: A deletion reaches every device
test('pairing again brings a deleted server back, and an old deletion put back does not remove it', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	await forget(one, 'remote:studio');
	const [id] = account.records.keys();
	const deletion = structuredClone(account.records.get(id));
	one.world.clock += 1_000;
	one.world.servers = [laptop, studio];
	one.sync.paired('remote:studio');
	await reached(one);
	assert.equal(stateOf(one.sync, 'remote:studio'), 'on');
	assert.equal((await opened(account))[0].displayName, 'Studio');
	account.records.set(id, { ...deletion, revision: 'replayed' });
	await one.sync.refreshList(true);
	assert.deepEqual(labels(one), ['Laptop', 'Studio']);
	assert.equal((await opened(account))[0].displayName, 'Studio', 'it is written again');
});

// @covers account-sync: A deletion reaches every device
test('a record that is merely gone deletes nothing, and is not made again by itself', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	account.records.clear();
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	assert.equal(account.records.size, 0);
	assert.deepEqual(labels({ sync, world }), ['Laptop', 'Studio']);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.match(sync.snapshot().servers[1].detail, /Not in your account/u);
	await sync.addServer('remote:studio');
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.equal(account.records.size, 1);
	account.records.clear();
	await sync.refreshList(true);
	await sync.signIn();
	await reached({ sync, world });
	assert.equal(stateOf(sync, 'remote:studio'), 'on', 'signing in adds it too');
});

// @covers account-sync: A deletion reaches every device
test('this computer deleted elsewhere stays here, and is out until it is exposed again', async () => {
	const account = service();
	const own = { ...laptop, exposed: true };
	const one = desktop(account, { servers: [own] });
	await joined(one);
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await joined(two);
	await two.sync.removeServer(two.sync.syncedProfiles()[0].id);
	await one.sync.refreshList(true);
	await one.sync.connected('local:own');
	assert.equal(stateOf(one.sync, 'local:own'), 'off');
	assert.equal(one.world.hosts.get('server-laptop').hasLiveChain, false);
	assert.equal(one.world.servers.length, 1);
	one.world.clock += 1_000;
	one.sync.exposed('local:own');
	await until(() => stateOf(one.sync, 'local:own') === 'on');
	assert.equal((await opened(account))[0].displayName, 'Laptop');
});

// @covers account-sync: A deletion reaches every device
test('an old deletion is cleared away', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	await forget(one, 'remote:studio');
	one.world.clock += 89 * 24 * 60 * 60_000;
	await one.sync.refreshList(true);
	assert.equal(account.records.size, 1);
	one.world.clock += 2 * 24 * 60 * 60_000;
	await one.sync.refreshList(true);
	assert.equal(account.records.size, 0);
});

// @covers account-sync: Approved connections are in the account while signed in
test('state written before every connection was kept in the account still reads', async () => {
	const file = join(root, 'earlier.json');
	const save = (servers) =>
		writeFileSync(file, JSON.stringify({ schema: 1, encrypted: Buffer.from(codec().encrypt(JSON.stringify({ version: 1, servers, pendingEnds: [] }))).toString('base64') }));
	const chainId = new AllowedInvites().start().chainId;
	save([{ serverId: 'server-studio', chainId, recordId: randomBytes(32).toString('base64url') }, { serverId: 'server-b', chainId, ended: 'turned-off' }]);
	const state = new AccountStateStore({ file, codec: codec() }).load();
	assert.equal(state.servers.length, 2);
	assert.equal('ended' in state.servers[1], false);
	assert.deepEqual(state.removals, []);
});

// @covers account-sync: The account key stays where it is held
test('without protected storage Desktop explains, and opens and stores nothing', async () => {
	for (const change of [{ isAvailable: () => false }, { backend: () => 'basic_text' }]) {
		const account = service();
		const { sync, world } = desktop(account, { codec: codec(change) });
		await sync.signIn();
		assert.equal(sync.snapshot().status, 'signed-out');
		assert.match(sync.snapshot().problem, /cannot sign in here/u);
		assert.deepEqual(account.opened, []);
		assert.deepEqual(account.requests, []);
		assert.equal(existsSync(world.file), false);
	}
});

test('a sign-in can be cancelled, refused or left, and tried again', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	let arrived;
	const waiting = new Promise((resolve) => {
		arrived = resolve;
	});
	world.browser = async () => arrived();
	const attempt = sync.signIn();
	await waiting;
	assert.equal(sync.snapshot().status, 'signing-in');
	sync.cancelSignIn();
	await attempt;
	assert.equal(sync.snapshot().status, 'signed-out');
	assert.equal(sync.snapshot().problem, undefined);

	world.browser = async (address) => {
		const query = new URL(address).searchParams;
		await visitReturnPage(`${query.get('redirect_uri')}?error=access_denied&state=${query.get('state')}`);
	};
	await sync.signIn();
	assert.match(sync.snapshot().problem, /not completed/u);
	world.browser = async () => undefined;
	// Only this sign-in is meant to run out of time. A real one can take longer
	// than this on a busy host.
	sync.options.signInTimeoutMs = 40;
	const keepAlive = setTimeout(() => undefined, 5_000);
	await sync.signIn();
	clearTimeout(keepAlive);
	sync.options.signInTimeoutMs = undefined;
	assert.match(sync.snapshot().problem, /in time/u);
	assert.equal(existsSync(world.file), false);
	world.browser = undefined;
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'signed-in');
	assert.equal(sync.snapshot().problem, undefined);
});

// @covers account-sync: Desktop chooses its identity provider safely
test('production pins the provider, and an unsafe one is refused unopened', async () => {
	const hosted = createAccountService({ appServer: PRODUCTION_HOSTED_ENDPOINTS.appServer, issuer: 'https://auth.puzed.com' });
	hosted.config = { announce: true, clientId: 'other', issuer: 'https://evil.example' };
	const production = desktop(hosted);
	production.world.endpoints = PRODUCTION_HOSTED_ENDPOINTS;
	let opened;
	production.world.browser = async (address) => {
		opened = new URL(address);
		production.sync.cancelSignIn();
	};
	await production.sync.signIn();
	assert.equal(opened.origin, 'https://auth.puzed.com');
	assert.equal(opened.searchParams.get('client_id'), 'terminay');
	assert.equal(hosted.requests.some(({ url }) => url.includes('/api/account/config')), false);

	for (const change of [
		{ config: { clientId: 'x', issuer: 'http://auth.example.com' } },
		{ config: { clientId: 'x', issuer: 'https://u:p@auth.example.com' } },
		{ config: { clientId: 'x', issuer: 'http://127.0.0.1:9' } },
		{ metadata: { authorization_endpoint: 'file:///etc/passwd' } },
		{ metadata: { token_endpoint: 'http://auth.example.com/token' } },
	]) {
		const account = Object.assign(service(), change);
		const { sync } = desktop(account);
		await sync.signIn();
		assert.equal(sync.snapshot().status, 'signed-out');
		assert.ok(sync.snapshot().problem);
		assert.deepEqual(account.opened, []);
	}
});

// @covers account-sync: Signing out
// @covers account-sync: Desktop chooses its identity provider safely
test('the App Server cannot make Desktop read an endless answer', async () => {
	const account = service();
	const { sync } = desktop(account);
	let sent = 0;
	account.intercept = ({ url }) =>
		url.pathname === '/api/account/config'
			? new Response(new ReadableStream({
					pull(controller) {
						sent += 1;
						if (sent > 1_000) return controller.close();
						controller.enqueue(new Uint8Array(16 * 1024).fill(32));
					},
				}))
			: undefined;
	await sync.signIn();
	assert.match(sync.snapshot().problem, /does not offer sign-in/u);
	assert.ok(sent < 20, `${sent} parts were read`);
});

test('signing out works offline, and leaves records, invites and saved servers alone', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	const [{ invite }] = await opened(account);
	const second = desktop(account, { servers: [laptop], hosts: world.hosts });
	await second.sync.signIn();
	assert.equal(second.sync.syncedProfiles().length, 1);

	account.offline = true;
	second.sync.signOut();
	assert.equal(second.sync.snapshot().status, 'signed-out');
	assert.equal('displayName' in second.sync.snapshot(), false);
	assert.deepEqual(second.sync.syncedProfiles(), []);
	const stored = new AccountStateStore({ file: second.world.file, codec: codec() }).load();
	assert.equal(stored.session, undefined);
	assert.equal(JSON.stringify(stored).includes(account.accountKey.toString('base64url')), false);

	account.offline = false;
	assert.equal(account.records.size, 1);
	assert.equal(world.hosts.get('server-studio').holds(invite.chainId, invite.inviteId), true);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.equal(second.world.servers.length, 1);
	const kept = [...account.refreshTokens];
	sync.signOut();
	await until(() => account.revoked.length === 1, 'the provider hears of it when it can');
	assert.ok(kept.includes(account.revoked[0]));
});

test('when the provider ends the sign-in, Desktop asks for it again and keeps its choices', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	account.refreshTokens.clear();
	account.accessTokens.clear();
	await sync.refreshList(true);
	assert.equal(sync.snapshot().status, 'sign-in-needed');
	assert.equal(account.opened.length, 1, 'no prompt opens by itself');
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'signed-in');
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.deepEqual(world.dialogs, []);
});

// @covers account-sync: A changed account key is confirmed first
test('a changed key is used only after the host asks, and then replaces what the old one wrote', async () => {
	const account = service();
	const { sync, world } = desktop(account, { servers: [{ ...laptop, exposed: true }, studio] });
	await joined({ sync, world });
	const old = [...account.records.keys()];
	sync.signOut();
	account.accountKey = randomBytes(32);
	const before = structuredClone([...account.records]);
	account.requests.length = 0;
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'key-changed');
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	await assert.rejects(sync.addServer('remote:studio'), /key changed/u);
	assert.deepEqual([...account.records], before);
	assert.equal(account.requests.some(({ url }) => url.includes('/api/account/records')), false);

	world.answers.key = false;
	await sync.confirmKeyChange();
	assert.equal(sync.snapshot().status, 'key-changed');
	assert.deepEqual(world.dialogs, ['key']);

	world.answers.key = true;
	world.away.add('server-studio');
	await sync.confirmKeyChange();
	assert.equal(sync.snapshot().status, 'signed-in');
	assert.equal(old.some((id) => account.records.has(id)), false, 'no record under the old key remains, even of a server that is away');
	assert.equal(sync.snapshot().unreadable, 0);
	world.away.clear();
	await reached({ sync, world });
	assert.ok((await opened(account)).every(({ invite }) => invite !== undefined));
	assert.deepEqual((await opened(account)).map((record) => record.serverId).sort(), ['server-laptop', 'server-studio']);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});

// @covers account-sync: A changed account key is confirmed first
test('declining a changed key signs out, and the next sign-in asks again', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	const first = account.accountKey;
	account.accountKey = randomBytes(32);
	await sync.signIn();
	sync.declineKeyChange();
	assert.equal(sync.snapshot().status, 'signed-out');
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'key-changed');
	assert.deepEqual(world.dialogs, []);
	account.accountKey = first;
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'signed-in');
});

/** An account whose key changed after `studio` was synced, signed in again. */
async function changedKey() {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { hosts: one.world.hosts });
	await two.sync.signIn();
	assert.equal(stateOf(two.sync, 'remote:studio'), 'on');
	account.accountKey = randomBytes(32);
	await one.sync.signIn();
	await two.sync.signIn();
	return { account, one, two, authority: one.world.hosts.get('server-studio') };
}


// @covers account-sync: A changed account key is confirmed first
test('two Desktops that accept a changed key keep one record and one chain between them', async () => {
	const { account, one, two, authority } = await changedKey();
	const [old] = account.records.keys();
	await one.sync.confirmKeyChange();
	await two.sync.confirmKeyChange();
	await reached(one);
	await reached(two);
	assert.equal(account.records.size, 1);
	assert.equal(account.records.has(old), false);
	const [{ invite }] = await opened(account);
	assert.equal(authority.holds(invite.chainId, invite.inviteId), true);
	assert.equal(stateOf(one.sync, 'remote:studio'), 'on');
	assert.equal(stateOf(two.sync, 'remote:studio'), 'on');
});


// @covers account-sync: The account key stays where it is held
test('a locked keyring is not an empty account, and nothing is lost when it is unlocked', async () => {
	const locks = {
		'no protected storage': (lock) => ({ isAvailable: () => !lock.on }),
		'a refused decryption': (lock) => ({
			decrypt: (value) => {
				if (lock.on) throw new Error('Error while decrypting the ciphertext');
				return codec().decrypt(value);
			},
		}),
	};
	for (const [name, change] of Object.entries(locks)) {
		const account = service();
		const first = desktop(account);
		await joined(first);
		account.offline = true;
		await forget(first, 'remote:studio');
		account.offline = false;
		const saved = readFileSync(first.world.file, 'utf8');
		account.requests.length = 0;
		account.opened.length = 0;

		const lock = { on: true };
		const { sync, world } = desktop(account, { file: first.world.file, servers: [laptop], hosts: first.world.hosts, codec: codec(change(lock)) });
		assert.equal(sync.snapshot().status, 'unavailable', name);
		assert.match(sync.snapshot().problem, /password storage/u);
		assert.deepEqual(sync.snapshot().servers, []);
		assert.deepEqual(sync.syncedProfiles(), []);
		await sync.signIn();
		await sync.refreshList(true);
		await assert.rejects(sync.addServer('local:own'));
		assert.equal(sync.snapshot().status, 'unavailable', name);
		assert.deepEqual(account.opened, [], 'no browser opens');
		assert.deepEqual(account.requests, []);
		assert.equal(readFileSync(world.file, 'utf8'), saved, 'the record is untouched');

		lock.on = false;
		await sync.refreshList(true);
		assert.equal(sync.snapshot().status, 'signed-in', name);
		assert.equal('problem' in sync.snapshot(), false);
		assert.equal('deletedAt' in (await opened(account))[0], true, 'the promised deletion was kept');
		// It still knows the key it accepted.
		account.accountKey = randomBytes(32);
		await sync.signIn();
		assert.equal(sync.snapshot().status, 'key-changed');
	}
});

test('an unlocked keyring is noticed without a restart, and a locked one is not asked again and again', async () => {
	const account = service();
	const first = desktop(account);
	await first.sync.signIn();
	let locked = true;
	let asked = 0;
	const { sync, world } = desktop(account, {
		file: first.world.file,
		codec: codec({
			decrypt: (value) => {
				asked += 1;
				if (locked) throw new Error('locked');
				return codec().decrypt(value);
			},
		}),
	});
	for (let look = 0; look < 20; look += 1) sync.snapshot();
	assert.equal(asked, 1);
	sync.look();
	assert.equal(asked, 2, 'a user who asks is answered at once');
	locked = false;
	world.clock += 10_000;
	assert.equal(sync.snapshot().status, 'signed-in');
	await until(() => world.changes > 0, 'windows are told');
	assert.equal(world.errors.length, 1);
});

test('signing out where the record cannot be written leaves no key behind', async () => {
	const account = service();
	let locked = false;
	const { sync, world } = desktop(account, { codec: codec({ isAvailable: () => !locked }) });
	await joined({ sync, world });
	locked = true;
	sync.signOut();
	assert.equal(existsSync(world.file), false);
	assert.equal(sync.snapshot().status, 'signed-out');
});

test('a damaged account record reads as signed out', () => {
	const file = join(root, 'damaged.json');
	const store = new AccountStateStore({ file, codec: codec() });
	assert.deepEqual(store.load(), EMPTY_ACCOUNT_STATE);
	assert.throws(() => store.save({ ...EMPTY_ACCOUNT_STATE, extra: 1 }), TypeError);
	writeFileSync(file, JSON.stringify({ schema: 1, encrypted: Buffer.from('nonsense').toString('base64') }));
	assert.deepEqual(store.load(), EMPTY_ACCOUNT_STATE);
});

test('an account record that cannot be read is reported, and never replaced', async () => {
	const target = join(root, 'elsewhere.json');
	writeFileSync(target, 'untouched');
	const file = join(root, 'linked.json');
	symlinkSync(target, file);
	const account = service();
	const { sync, world } = desktop(account, { file });
	assert.deepEqual(sync.syncedProfiles(), []);
	await sync.refreshList(true);
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'unavailable');
	assert.match(sync.snapshot().problem, /could not be read/u);
	assert.deepEqual(account.requests, []);
	assert.equal(world.errors.length, 1);
	assert.equal(readFileSync(target, 'utf8'), 'untouched');
});
// Records store ----------------------------------------------------------------

// @covers account-sync: Clients use the account records store safely
test('the records client states what it replaces and bounds what it reads', async () => {
	const account = service();
	account.accessTokens.add('good');
	const renewals = [];
	const client = new AccountRecordsClient({
		appServer: endpoints.appServer,
		fetch: account.fetch,
		accessToken: async (renew) => {
			renewals.push(renew);
			return renew ? 'good' : 'stale';
		},
	});
	const id = randomBytes(32).toString('base64url');
	const first = await client.put(id, 'AAAA', null);
	assert.deepEqual(renewals, [false, true], 'a refused token is replaced once');
	await assert.rejects(client.put(id, 'BBBB', null), { code: 'conflict' });
	const second = await client.put(id, 'BBBB', first);
	await assert.rejects(client.put(id, 'CCCC', first), { code: 'conflict' });
	await assert.rejects(client.remove(id, first), { code: 'conflict' });
	assert.equal((await client.get(id)).ciphertext, 'BBBB');
	await client.remove(id, second);
	await client.remove(id, second);
	assert.equal(await client.get(id), null);
	await assert.rejects(client.put(id, 'CCCC', second), { code: 'conflict' }, 'a deleted record is not created again');
	assert.equal(account.records.size, 0);
	assert.ok(account.requests.every(({ url }) => new URL(url).origin === endpoints.appServer));

	const record = { id, revision: 'r1', ciphertext: 'AAAA' };
	for (const [name, answer, code] of [
		['too many', () => Response.json({ records: Array.from({ length: 101 }, () => ({ ...record, id: randomBytes(32).toString('base64url') })) }), 'invalid'],
		['twice', () => Response.json({ records: [record, record] }), 'invalid'],
		['oversized', () => new Response('x'.repeat(600_000)), 'invalid'],
		['oversized record', () => Response.json({ records: [{ ...record, ciphertext: 'A'.repeat(5_000) }] }), 'invalid'],
		['bad id', () => Response.json({ records: [{ ...record, id: '../x' }] }), 'invalid'],
		['not json', () => new Response('<html>'), 'invalid'],
		['missing route', () => new Response('Not found', { status: 404 }), 'unavailable'],
		['down', () => new Response('<html>', { status: 502 }), 'unavailable'],
		['busy', () => Response.json({ error: 'rate_limited' }, { status: 429 }), 'unavailable'],
		['refused', () => Response.json({ error: 'unauthorized' }, { status: 401 }), 'unauthorized'],
	]) {
		account.intercept = answer;
		await assert.rejects(client.list(), { code }, name);
	}
	account.intercept = () => undefined;
	account.offline = true;
	await assert.rejects(client.list(), { code: 'unavailable' });
	await assert.rejects(client.get('../../config'), TypeError);
});

test('two requests at once spend one refresh token', async () => {
	const account = service();
	const { sync, world } = desktop(account, { servers: [{ ...laptop, exposed: true }, studio] });
	await joined({ sync, world });
	account.records.clear();
	await sync.refreshList(true);
	world.clock = 10 * 60_000;
	account.requests.length = 0;
	await Promise.all([sync.addServer('remote:studio'), sync.addServer('local:own')]);
	assert.equal(account.requests.filter(({ url }) => url.endsWith('/token')).length, 1);
	assert.equal(account.records.size, 2);
});

// Per server -------------------------------------------------------------------


// @covers account-sync: Approved connections are in the account while signed in
test('a server that cannot be in the account says why', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	world.servers = [
		studio,
		{ ...studio, profileId: 'remote:direct', serverId: 'server-direct', origin: 'https://192-168-1-2.direct.example.net:8443' },
		{ ...studio, profileId: 'remote:unopened', serverId: undefined, origin: origin('unopened-01') },
	];
	await joined({ sync, world });
	assert.equal(account.records.size, 1);
	for (const [profileId, reason] of [['remote:direct', /reached directly, not through app\.example\.com/u], ['remote:unopened', /Open this server once/u]]) {
		const server = sync.snapshot().servers.find((entry) => entry.profileId === profileId);
		assert.equal(server.sync, 'unavailable');
		assert.match(server.detail, reason);
		await assert.rejects(sync.addServer(profileId), reason);
		assert.equal(sync.inAccount(profileId), false);
	}
});


test('an invite that cannot be stored does not leave a chain behind', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	account.intercept = ({ method }) => (method === 'PUT' ? new Response('', { status: 503 }) : undefined);
	await joined({ sync, world });
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.ok(sync.snapshot().problem, 'the page says the account cannot be reached');
	assert.equal(world.hosts.get('server-studio').hasLiveChain, false);
	account.intercept = () => undefined;
	await reached({ sync, world });
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});

// @covers account-sync: An invite in the account is kept usable
test('connecting replaces an invite that was used or is ageing, and no other', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	const authority = world.hosts.get('server-studio');
	const [{ invite: first }] = await opened(account);
	await sync.connected('remote:studio');
	assert.equal((await opened(account))[0].invite.inviteId, first.inviteId, 'a good invite is kept');

	authority.redeem(first.inviteId, { deviceId: 'device-lost', deviceName: 'Phone' });
	await sync.connected('remote:studio');
	const [{ invite: second }] = await opened(account);
	assert.notEqual(second.inviteId, first.inviteId);
	assert.equal(second.chainId, first.chainId);
	assert.equal(authority.holds(second.chainId, second.inviteId), true);
});

// @covers account-sync: Revoking a device ends sync for the server
test('after a device was removed nothing is minted until the user allows new devices', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	const authority = world.hosts.get('server-studio');
	authority.endAll();
	world.asked.length = 0;
	await sync.connected('remote:studio');
	const ended = sync.snapshot().servers[1];
	assert.equal(ended.sync, 'ended');
	assert.match(ended.detail, /a device was removed.*sign it out of your account/u);
	await sync.connected('remote:studio');
	await sync.refreshList(true);
	assert.equal(stateOf(sync, 'remote:studio'), 'ended');
	assert.equal(authority.hasLiveChain, false);
	assert.equal(world.asked.some(({ again }) => again), false);
	// Another Desktop that finds no invite does not undo it either.
	const two = desktop(account, { hosts: world.hosts });
	await joined(two);
	assert.equal(stateOf(two.sync, 'remote:studio'), 'ended');
	assert.equal(authority.hasLiveChain, false);
	await sync.addServer('remote:studio');
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.equal(account.records.size, 1);
	assert.equal(authority.hasLiveChain, true);
});

// @covers account-sync: Clients use the account records store safely
test('a write another device was quicker with is made again from what that device wrote', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const authority = one.world.hosts.get('server-studio');
	const [{ invite }] = await opened(account);
	authority.redeem(invite.inviteId, { deviceId: 'device-phone', deviceName: 'Phone' });
	const two = desktop(account, { hosts: one.world.hosts });
	let raced = false;
	account.intercept = async ({ method }) => {
		if (method !== 'PUT' || raced) return undefined;
		raced = true;
		one.world.servers = [laptop, { ...studio, label: 'Edit suite' }];
		await one.sync.connected('remote:studio');
		return undefined;
	};
	await joined(two);
	assert.equal(raced, true);
	assert.equal(account.records.size, 1);
	const [after] = await opened(account);
	assert.equal(after.displayName, 'Edit suite');
	assert.equal(after.invite.chainId, invite.chainId);
	assert.equal(authority.holds(after.invite.chainId, after.invite.inviteId), true);
	assert.deepEqual(labels(two), ['Edit suite', 'Laptop']);
});

test('two Desktops that sign in together end up on one chain', async () => {
	const account = service();
	const one = desktop(account);
	const two = desktop(account, { hosts: one.world.hosts });
	await Promise.all([joined(one), joined(two)]);
	const [record] = await opened(account);
	const authority = one.world.hosts.get('server-studio');
	assert.equal(account.records.size, 1);
	assert.equal(authority.holds(record.invite.chainId, record.invite.inviteId), true);
	const asked = two.world.asked.concat(one.world.asked);
	const ended = new Set(asked.filter(({ action }) => action === 'end').map(({ chainId }) => chainId));
	assert.equal(asked.filter(({ action }) => action === 'start').length, ended.size + 1, 'a chain nobody stored is ended');
	assert.equal(ended.has(record.invite.chainId), false);
});

// @covers account-sync: Clients use the account records store safely
test('a server being added while everything is deleted does not come back', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await joined({ sync, world });
	account.records.clear();
	await sync.refreshList(true);
	let release;
	const held = new Promise((resolve) => {
		release = resolve;
	});
	let writing = false;
	account.intercept = async ({ method }) => {
		if (method !== 'PUT') return undefined;
		writing = true;
		await held;
		return undefined;
	};
	const adding = sync.addServer('remote:studio').then(() => 'on', (error) => error.message);
	await until(() => writing);
	const deleting = sync.deleteRecords();
	await new Promise((resolve) => setTimeout(resolve, 20));
	release();
	await deleting;
	assert.match(await adding, /deleted/u);
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	account.intercept = () => undefined;
	await sync.addServer('remote:studio');
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});


// @covers account-sync: Clients use the account records store safely
test('deleting account data asks first, deletes every record and forgets nothing', async () => {
	const account = service();
	const { sync, world } = desktop(account, { servers: [{ ...laptop, exposed: true }, studio] });
	await joined({ sync, world });
	world.answers.delete = false;
	await sync.deleteRecords();
	assert.equal(account.records.size, 2);
	world.answers.delete = true;
	await sync.deleteRecords();
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.equal(world.servers.length, 2);
	await until(() => ![...world.hosts.values()].some((authority) => authority.hasLiveChain));
	await reached({ sync, world });
	await sync.refreshList(true);
	assert.equal(account.records.size, 0, 'nothing is added again by itself');
});

// Listing and opening ----------------------------------------------------------

// @covers account-sync: Synced servers appear on a signed-in device
// @covers account-sync: Opening a synced server enrols the device
test('another device lists a synced server without reaching it, then opens it with its invite', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const [{ invite: first }] = await opened(account);
	const two = desktop(account, { servers: [{ ...laptop, serverId: 'server-other' }], hosts: one.world.hosts });
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	assert.deepEqual({ ...entry, id: undefined }, { id: undefined, label: 'Studio', serverId: 'server-studio' });
	// Only its own server is asked anything, in this process.
	assert.deepEqual(two.world.asked.filter((request) => request.serverId !== 'server-other'), []);
	assert.deepEqual(two.world.enrolled, []);

	const [profile, again] = await Promise.all([two.sync.open(entry.id), two.sync.open(entry.id)]);
	assert.equal(profile, 'remote:server-studio');
	assert.equal(again, profile);
	assert.deepEqual(two.world.enrolled, [first.inviteId], 'two windows share one enrolment');
	assert.deepEqual(two.sync.syncedProfiles(), []);
	assert.equal(stateOf(two.sync, profile), 'on');
	const [{ invite: successor }] = await opened(account);
	assert.notEqual(successor.inviteId, first.inviteId);
	assert.equal(one.world.hosts.get('server-studio').holds(successor.chainId, successor.inviteId), true);
});

// @covers account-sync: Opening a synced server enrols the device
test('a device that loses the race waits for the successor and tries once more', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const authority = one.world.hosts.get('server-studio');
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	const [{ invite }] = await opened(account);
	authority.redeem(invite.inviteId, { deviceId: 'device-winner', deviceName: 'Phone' });
	two.world.whileWaiting = () => (two.world.waits.length === 2 ? one.sync.connected('remote:studio') : undefined);
	assert.equal(await two.sync.open(entry.id), 'remote:server-studio');
	assert.equal(two.world.enrolled.length, 2);
	assert.deepEqual(two.world.waits, [1_000, 2_000]);
});

// @covers account-sync: Opening a synced server enrols the device
test('with no live invite the server needs a link, and stays listed', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	two.world.away.add('server-studio');
	await assert.rejects(two.sync.open(entry.id), /Studio is offline or could not be reached.*try again/u);
	assert.deepEqual(two.world.waits, []);
	two.world.away.clear();
	one.world.hosts.get('server-studio').endAll();
	await assert.rejects(two.sync.open(entry.id), /Studio needs a pairing link/u);
	assert.equal(two.world.waits.length, 3, 'the wait is bounded');
	assert.equal(two.sync.syncedProfiles().length, 1);

	// An identity this device already has is never replaced by an invite.
	two.world.enrolled.length = 0;
	two.world.credentials.add(studio.origin);
	assert.equal(await two.sync.open(entry.id), 'remote:server-studio');
	assert.deepEqual(two.world.enrolled, []);
});

// @covers account-sync: Storing a successor never undoes a deletion
test('a successor is dropped when the server was deleted or another is already stored', async () => {
	for (const meanwhile of ['deleted', 'replaced']) {
		const account = service();
		const one = desktop(account);
		await joined(one);
		const two = desktop(account, { servers: [], hosts: one.world.hosts });
		await two.sync.signIn();
		const keys = await deriveAccountKeys(account.accountKey, account.subject);
		const id = await accountRecordId(keys, 'server-studio');
		let left;
		two.world.beforeEnrol = async (record) => {
			if (meanwhile === 'deleted') account.records.clear();
			else {
				const other = await sealAccountRecord(keys, { ...record, invite: { ...record.invite, inviteId: `invite-${'A'.repeat(22)}` } });
				account.records.set(id, { id, revision: 'other', ciphertext: other.ciphertext });
			}
			left = structuredClone([...account.records]);
		};
		await two.sync.open(two.sync.syncedProfiles()[0].id);
		assert.deepEqual([...account.records], left, meanwhile);
		await reached(two);
		assert.equal(account.records.size, left.length, 'connecting does not bring it back');
	}
});

// @covers account-sync: Storing a successor never undoes a deletion
test('storing a successor changes the invite and nothing else in the record', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await two.sync.signIn();
	const keys = await deriveAccountKeys(account.accountKey, account.subject);
	let before;
	two.world.beforeEnrol = async (record) => {
		before = { ...record, displayName: 'Renamed meanwhile' };
		const sealed = await sealAccountRecord(keys, before);
		account.records.set(sealed.id, { ...sealed, revision: 'renamed' });
	};
	await two.sync.open(two.sync.syncedProfiles()[0].id);
	const [after] = await opened(account);
	assert.notEqual(after.invite.inviteId, before.invite.inviteId);
	assert.equal(after.invite.chainId, before.invite.chainId);
	assert.deepEqual({ ...after, invite: undefined }, { ...before, invite: undefined });
});


// @covers account-sync: Records are checked before use
test('records that cannot be read are counted and hide nothing else', async () => {
	const account = service();
	const one = desktop(account);
	await joined(one);
	const id = randomBytes(32).toString('base64url');
	account.records.set(id, { ...[...account.records.values()][0], id });
	const two = desktop(account, { servers: [] });
	await two.sync.signIn();
	assert.equal(two.sync.snapshot().unreadable, 1);
	assert.equal(two.sync.syncedProfiles().length, 1);
});

test('a session is never used with an App Server other than its own', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	account.requests.length = 0;
	world.endpoints = parseHostedEndpoints({ appServer: 'https://app.other.example', sessionServer: 'https://<session>.other.example' });
	assert.equal(sync.snapshot().status, 'signed-out');
	await sync.refreshList(true);
	await assert.rejects(sync.addServer('remote:studio'));
	assert.deepEqual(account.requests, []);
});

// @covers account-sync: Only the Local bundle may use the account
test('a window on a server bundle may not use the account, or a server that is only in it', () => {
	const source = readFileSync(new URL('../packages/protocol/src/host.ts', import.meta.url), 'utf8');
	const accountActions = [...new Set(source.match(/'account\.[a-z-]+'/gu))].map((name) => name.slice(1, -1));
	assert.ok(accountActions.length >= 7, 'every action the contract names is tried');
	const synced = (profileId) => profileId.startsWith('synced:');
	for (const type of accountActions)
		assert.throws(() => refuseAccountUse({ type }, synced), /only available from the Local server/u, type);
	for (const type of ['connections.select', 'connections.open-window', 'connections.rename', 'connections.forget']) {
		assert.throws(() => refuseAccountUse({ type, profileId: 'synced:one' }, synced), /only available/u);
		refuseAccountUse({ type, profileId: 'remote:studio' }, synced);
	}
	refuseAccountUse({ type: 'connections.list' }, synced);
	refuseAccountUse({ type: 'account-page.open' }, synced);
});

// @covers account-sync: Approved connections are in the account while signed in
// @covers account-sync: The owner is asked before anything is uploaded
test('signing in uploads nothing about a server whose owner never allowed the account', async () => {
	const account = service();
	const silent = new Map([
		['server-studio', new ServerInviteAuthority()],
		['server-laptop', new ServerInviteAuthority()],
	]);
	const one = desktop(account, { owner: 'silent', hosts: silent });
	await one.sync.signIn();
	await new Promise((resolve) => setTimeout(resolve, 500));
	assert.equal(account.records.size, 0, 'a record was uploaded without consent');
});

/** A Desktop whose servers' owners have allowed nobody, with `servers`. */
function unasked(account, servers) {
	const silent = new Map([
		['server-studio', new ServerInviteAuthority()],
		['server-laptop', new ServerInviteAuthority()],
	]);
	const one = desktop(account, { owner: 'silent', hosts: silent, servers });
	return { ...one, silent };
}

const exposedLaptop = { ...laptop, exposed: true };

// @covers account-sync: The owner is asked before anything is uploaded
// @covers account-sync: Account access needs the server owner's consent
test('the question follows signing in or exposing, and only the answer uploads', async () => {
	const account = service();
	const { sync, world, silent } = unasked(account, [laptop]);
	await sync.signIn();
	assert.equal(sync.snapshot().ownServer.ask, false, 'nothing is exposed yet');
	world.servers = [exposedLaptop];
	sync.exposed('local:own');
	assert.equal(sync.snapshot().ownServer.ask, true);
	sync.askLater();
	assert.deepEqual(sync.snapshot().ownServer, { name: 'Laptop', consent: 'undecided', otherAccount: false, ask: false });
	await sync.signIn();
	await reached({ sync, world });
	assert.equal(sync.snapshot().ownServer.ask, true, 'a later sign-in asks again');
	assert.equal(account.records.size, 0);

	await sync.allowAccess();
	assert.equal(silent.get('server-laptop').accessChoice, 'allowed');
	assert.equal(account.records.size, 1);
	assert.equal(stateOf(sync, 'local:own'), 'on');
});

// @covers account-sync: The owner is asked before anything is uploaded
test('a decline is remembered, and a restart asks nothing by itself', async () => {
	const account = service();
	const one = unasked(account, [exposedLaptop]);
	await one.sync.signIn();
	await one.sync.stopAccess();
	await one.sync.signIn();
	await reached(one);
	assert.equal(one.sync.snapshot().ownServer.ask, false);
	assert.equal(account.records.size, 0);

	const two = unasked(account, [exposedLaptop]);
	await two.sync.signIn();
	const again = desktop(account, { owner: 'silent', hosts: two.silent, file: two.world.file, servers: [exposedLaptop] });
	await again.sync.refreshList(true);
	assert.equal(again.sync.snapshot().ownServer.ask, false, 'nothing opens at startup');
});

// @covers account-sync: Turning account access off ends it everywhere
test('turning access off ends the invites at once, and the record goes when the account is reached', async () => {
	const account = service();
	const one = unasked(account, [exposedLaptop, studio]);
	await joined(one);
	await one.sync.allowAccess();
	assert.equal(account.records.size, 1);
	const authority = one.silent.get('server-laptop');
	assert.equal(authority.hasLiveChain, true);
	one.world.credentials.add(studio.origin);

	account.offline = true;
	await one.sync.stopAccess();
	assert.equal(authority.hasLiveChain, false);
	assert.equal(authority.accessChoice, 'declined');
	assert.equal(account.records.size, 1, 'it cannot be reached yet');

	// After a restart the deletion is still owed.
	account.offline = false;
	const again = desktop(account, { owner: 'silent', hosts: one.silent, file: one.world.file, servers: [exposedLaptop, studio] });
	await again.sync.refreshList(true);
	await again.sync.connected('local:own');
	assert.equal(account.records.size, 0);
	assert.equal(again.world.servers.length, 2);
	assert.equal(one.world.credentials.has(studio.origin), true);

	// Allowing again puts it back.
	await again.sync.allowAccess();
	assert.equal(account.records.size, 1);
});

// @covers account-sync: Consent is bound to one account by an opaque proof
test('another account is not prompted, and uploads nothing until the owner allows it', async () => {
	const account = service();
	const one = unasked(account, [exposedLaptop]);
	await joined(one);
	await one.sync.allowAccess();
	one.sync.signOut();

	const other = createAccountService({ appServer: endpoints.appServer });
	other.subject = 'another-user';
	const two = desktop(other, { owner: 'silent', hosts: one.silent, servers: [exposedLaptop] });
	await joined(two);
	assert.equal(other.records.size, 0);
	assert.deepEqual(
		{ ...two.sync.snapshot().ownServer, name: undefined },
		{ name: undefined, consent: 'allowed', otherAccount: true, ask: false },
	);
	await two.sync.allowAccess();
	assert.equal(other.records.size, 1);
});

// @covers account-sync: A standalone administrator allows account access from the command line
test('adding a server that refuses the account shows the code its administrator allows', async () => {
	const account = service();
	const one = unasked(account, [studio]);
	await joined(one);
	one.silent.get('server-studio').withdrawAccess();
	await one.sync.addServer('remote:studio');
	assert.deepEqual(one.world.dialogs, []);
	assert.equal(stateOf(one.sync, 'remote:studio'), 'pending');
	const authority = one.silent.get('server-studio');
	const [{ code }] = authority.accessRequests();
	assert.match(one.sync.snapshot().servers[0].detail, new RegExp(`account-access allow ${code}`, 'u'));
	assert.equal(account.records.size, 0);

	authority.allowRequest(code);
	await one.sync.addServer('remote:studio');
	assert.equal(stateOf(one.sync, 'remote:studio'), 'on');
	assert.equal(account.records.size, 1);
});

// @covers account-sync: Clients learn eligibility before they upload
test('a record uploaded before consent existed is removed once its server is reached', async () => {
	const account = service();
	const before = desktop(account, { servers: [studio] });
	await joined(before);
	assert.equal(account.records.size, 1);
	before.world.credentials.add(studio.origin);
	before.world.hosts.get('server-studio').withdrawAccess('undecided');
	before.world.owner = 'silent';
	await reached(before);
	assert.equal(account.records.size, 0);
	assert.equal(before.world.servers.length, 1);
	assert.equal(before.world.credentials.has(studio.origin), true);
});

// @covers account-sync: Turning account access off ends it everywhere
test('access turned off while another device is enrolling lets nothing in', async () => {
	const account = service();
	const one = unasked(account, [exposedLaptop]);
	await joined(one);
	await one.sync.allowAccess();
	const two = desktop(account, { owner: 'silent', hosts: one.silent, servers: [] });
	await joined(two);
	const [{ id }] = two.sync.syncedProfiles();
	two.world.beforeEnrol = () => one.sync.stopAccess();
	await assert.rejects(two.sync.open(id), /pairing link/u);
	assert.equal(one.silent.get('server-laptop').hasLiveChain, false);
	assert.equal(two.world.servers.length, 0);
});

// @covers account-sync: An action that fails says so where it was asked for
test('adding a server that cannot be reached says so', async () => {
	const account = service();
	const one = desktop(account);
	one.world.away.add('server-studio');
	await joined(one);
	await assert.rejects(one.sync.addServer('remote:studio'), /could not be reached/u);
	assert.equal(account.records.size, 0);
});

// @covers account-sync: Approved connections are in the account while signed in
// @covers account-sync: Account access is reversible in Server Settings
test('an unexposed server is allowed or refused without being uploaded, and says for which account', async () => {
	const account = service();
	const one = unasked(account, [exposedLaptop]);
	await joined(one);
	await one.sync.stopAccess();
	one.world.servers = [laptop];
	await one.sync.allowAccess();
	assert.equal(account.records.size, 0, 'unexposed, it is not in the account');
	assert.equal(one.sync.snapshot().ownServer.consent, 'allowed');
	one.sync.signOut();

	const other = createAccountService({ appServer: endpoints.appServer });
	other.subject = 'another-user';
	const two = desktop(other, { owner: 'silent', hosts: one.silent, servers: [laptop] });
	await two.sync.signIn();
	assert.equal(two.sync.snapshot().ownServer.otherAccount, true);
	assert.equal(other.records.size, 0);
});

// @covers account-sync: Turning account access off ends it everywhere
test('a deletion that failed is made later, even while its server is away', async () => {
	const account = service();
	const one = desktop(account, { servers: [studio] });
	await joined(one);
	one.world.hosts.get('server-studio').withdrawAccess();
	one.world.owner = 'silent';
	const { fetch } = account;
	let refuse = true;
	const failing = desktop(account, {
		owner: 'silent',
		hosts: one.world.hosts,
		file: one.world.file,
		servers: [studio],
		options: {
			fetch: (url, init) =>
				refuse && init?.method === 'DELETE' ? Promise.reject(new Error('offline')) : fetch(url, init),
		},
	});
	await failing.sync.connected('remote:studio');
	assert.equal(account.records.size, 1);
	refuse = false;
	failing.world.away.add('server-studio');
	await failing.sync.refreshList(true);
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(failing.sync, 'remote:studio'), 'off');
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('Add asks in the host, then saves the approved server and its invite', async () => {
	const account = service();
	const one = unasked(account, [studio]);
	await joined(one);
	assert.deepEqual(one.world.dialogs, []);
	one.world.answers.enable = true;
	one.world.beforeConfirm = () => assert.equal(account.records.size, 0);
	await one.sync.addServer(studio.profileId);
	assert.deepEqual(one.world.dialogs, [
		{
			label: studio.label,
			origin: studio.origin,
			displayName: 'Alex',
			appServer: new URL(endpoints.appServer).host,
		},
	]);
	assert.equal(stateOf(one.sync, studio.profileId), 'on');
	assert.ok((await opened(account))[0].invite);
	assert.equal(one.silent.get(studio.serverId).accessChoice, 'allowed');
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('a signed-in manual pair offers access after mount, cancel preserves pairing and reconnect stays quiet', async () => {
	const account = service();
	const one = unasked(account, [studio]);
	assert.equal(one.sync.paired(studio.profileId), undefined);
	await joined(one);
	const mounted = one.sync.paired(studio.profileId);
	assert.deepEqual(one.world.dialogs, []);
	await mounted();
	await reached(one);
	assert.equal(one.world.dialogs.length, 1);
	assert.equal(one.silent.get(studio.serverId).accessChoice, 'undecided');
	assert.equal(one.silent.get(studio.serverId).accessRequests().length, 0);
	assert.equal(account.records.size, 0);
	assert.deepEqual(one.world.servers, [studio]);
	one.world.answers.enable = true;
	await one.sync.paired(studio.profileId)();
	assert.equal(one.world.dialogs.length, 2);
	assert.equal(account.records.size, 1);
	assert.deepEqual(one.world.errors, []);
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('stale confirmations cannot grant after sign-out, pin change or a local decision', async () => {
	for (const change of ['sign-out', 'pin', 'decline', 'switch']) {
		const account = service();
		const one = unasked(account, [studio]);
		await joined(one);
		const authority = one.silent.get(studio.serverId);
		one.world.answers.enable = true;
		one.world.beforeConfirm = () => {
			if (change === 'sign-out') one.sync.signOut();
			if (change === 'pin') one.world.currentPin = 'different';
			if (change === 'decline') authority.withdrawAccess();
			if (change === 'switch') authority.allow('A'.repeat(43));
		};
		await assert.rejects(
			one.sync.addServer(studio.profileId),
			/signed out|changed|on the server/u,
		);
		assert.equal(
			authority.accessChoice,
			change === 'decline'
				? 'declined'
				: change === 'switch'
					? 'allowed'
					: 'undecided',
		);
		assert.equal(account.records.size, 0);
	}
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('another account or a server without the offer uses the operator path', async () => {
	for (const legacy of [false, true]) {
		const account = service();
		const one = unasked(account, [studio]);
		one.world.legacy = legacy;
		if (!legacy) one.silent.get(studio.serverId).allow('A'.repeat(43));
		await joined(one);
		await one.sync.addServer(studio.profileId);
		assert.equal(stateOf(one.sync, studio.profileId), 'pending');
		assert.deepEqual(one.world.dialogs, []);
		assert.equal(account.records.size, 0);
	}
});

// @covers account-sync: Turning account access off ends it everywhere
test('withdrawal between confirmation and invite creation prevents the upload', async () => {
	const account = service();
	const one = unasked(account, [studio]);
	await joined(one);
	one.world.answers.enable = true;
	one.world.afterEnable = () =>
		one.silent.get(studio.serverId).withdrawAccess();
	await assert.rejects(
		one.sync.addServer(studio.profileId),
		/no longer allows/u,
	);
	assert.equal(account.records.size, 0);
});
