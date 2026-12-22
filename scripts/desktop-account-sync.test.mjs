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

/** Desktop's optional account and sync, with every server faked (ADR-0230).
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
	{ keepAccountSetting, refuseAccountUse },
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
		enabled: true,
		endpoints,
		servers: change.servers ?? [laptop, studio],
		hosts: change.hosts ?? hosts(),
		away: new Set(),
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
		enabled: () => world.enabled,
		endpoints: () => world.endpoints,
		servers: () => world.servers,
		openBrowser: (url) => (world.browser ?? service.browser)(url),
		confirmKeyChange: async () => {
			world.dialogs.push('key');
			return world.answers.key;
		},
		confirmDeleteRecords: async () => {
			world.dialogs.push('delete');
			return world.answers.delete;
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
			if (request.action === 'start') return { ...identity, answer: { status: 'live', invite: authority.start() } };
			if (request.action === 'end') {
				authority.end(request.chainId);
				return { ...identity, answer: { status: 'ended', deviceRemoved: false } };
			}
			try {
				return {
					...identity,
					answer:
						request.inviteId !== undefined && authority.holds(request.chainId, request.inviteId)
							? { status: 'live' }
							: { status: 'live', invite: authority.refresh(request.chainId) },
				};
			} catch {
				return { ...identity, answer: { status: 'ended', deviceRemoved: authority.endedByRevocation } };
			}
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
			world.waits.push(ms);
			await world.whileWaiting?.();
		},
		...change.options,
	});
	return { sync, world };
}

function hosts() {
	return new Map([
		['server-studio', new ServerInviteAuthority()],
		['server-laptop', new ServerInviteAuthority()],
	]);
}

const service = () => createAccountService({ appServer: endpoints.appServer });
const stateOf = (sync, profileId) => sync.snapshot().servers.find((server) => server.profileId === profileId)?.sync;
const opened = async (account) => {
	const keys = await deriveAccountKeys(account.accountKey, account.subject);
	return Promise.all([...account.records.values()].map((record) => openAccountRecord(keys, record, endpoints)));
};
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

// @covers account-sync: Signing in is optional
test('with the setting off nothing is shown and nothing is requested', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	world.enabled = false;
	await sync.signIn();
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	sync.settingChanged();
	await assert.rejects(sync.setSync('remote:studio', true));
	await assert.rejects(sync.deleteRecords());
	assert.deepEqual(sync.snapshot(), { enabled: false, status: 'signed-out', unreadable: 0, servers: [] });
	assert.deepEqual(sync.syncedProfiles(), []);
	assert.deepEqual(account.requests, []);
	assert.deepEqual(world.asked, []);
	assert.equal(existsSync(world.file), false);

	// Switched off while signed in, it is at rest again.
	world.enabled = true;
	await sync.signIn();
	account.requests.length = 0;
	world.enabled = false;
	sync.settingChanged();
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	assert.deepEqual(account.requests, []);
});

// @covers account-sync: Syncing is chosen per server
// @covers account-sync: The account key stays where it is held
test('signing in syncs nothing, and no secret is shown or stored in the clear', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	assert.deepEqual(sync.snapshot(), {
		enabled: true,
		status: 'signed-in',
		displayName: 'Alex',
		unreadable: 0,
		servers: [
			{ profileId: 'local:own', sync: 'off' },
			{ profileId: 'remote:studio', sync: 'off' },
		],
	});
	assert.equal(account.records.size, 0);
	assert.deepEqual(world.asked, []);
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
	const again = desktop(account, { file: world.file });
	assert.equal(again.sync.snapshot().status, 'signed-in');
	await again.sync.refreshList();
	assert.deepEqual(again.world.errors, []);
	assert.equal(account.opened.length, 1);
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
	const { sync, world } = desktop(account, { options: { signInTimeoutMs: 40 } });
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
	const keepAlive = setTimeout(() => undefined, 5_000);
	await sync.signIn();
	clearTimeout(keepAlive);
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
	await sync.signIn();
	await sync.setSync('remote:studio', true);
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
	await sync.signIn();
	await sync.setSync('remote:studio', true);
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

// @covers account-sync: A changed account key needs confirmation
test('a changed key is used only after the host asks, and then replaces what the old one wrote', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	await sync.setSync('local:own', true);
	const old = [...account.records.keys()];
	sync.signOut();
	account.accountKey = randomBytes(32);
	const before = structuredClone([...account.records]);
	account.requests.length = 0;
	await sync.signIn();
	assert.equal(sync.snapshot().status, 'key-changed');
	await sync.refreshList(true);
	await sync.connected('remote:studio');
	await assert.rejects(sync.setSync('remote:studio', true), /key changed/u);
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
	await until(() => world.errors.length > 0, 'the server that is away was tried');
	await until(() => old.filter((id) => account.records.has(id)).length === 1, 'the server that was reached is written again');
	assert.equal(sync.snapshot().unreadable, 0, 'a record this device will replace is not reported');
	world.away.clear();
	await sync.connected('remote:studio');
	assert.equal(old.some((id) => account.records.has(id)), false, 'no record under the old key remains');
	assert.deepEqual((await opened(account)).map((record) => record.serverId).sort(), ['server-laptop', 'server-studio']);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});

// @covers account-sync: A changed account key needs confirmation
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
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
	const two = desktop(account, { hosts: one.world.hosts });
	await two.sync.signIn();
	assert.equal(stateOf(two.sync, 'remote:studio'), 'on');
	account.accountKey = randomBytes(32);
	await one.sync.signIn();
	await two.sync.signIn();
	return { account, one, two, authority: one.world.hosts.get('server-studio') };
}

// @covers account-sync: A changed account key needs confirmation
test('accepting a changed key does not bring back a server whose sync was turned off meanwhile', async () => {
	const { account, one, authority } = await changedKey();
	account.records.clear();
	assert.equal(authority.hasLiveChain, true, 'the device that turned it off could not reach the server');
	await one.sync.confirmKeyChange();
	await until(() => stateOf(one.sync, 'remote:studio') === 'off');
	await until(() => !authority.hasLiveChain, 'the chain ends');
	assert.equal(account.records.size, 0);
	assert.equal(one.world.asked.some(({ action }) => action === 'refresh'), false);
});

// @covers account-sync: A changed account key needs confirmation
test('two Desktops that accept a changed key keep one server synced between them', async () => {
	const { account, one, two, authority } = await changedKey();
	const [old] = account.records.keys();
	one.world.away.add('server-studio');
	await one.sync.confirmKeyChange();
	await until(() => one.world.errors.length > 0);
	// The second finds the old record still there, and writes the new one.
	await two.sync.confirmKeyChange();
	await until(() => account.records.size === 1 && !account.records.has(old));
	assert.equal(stateOf(two.sync, 'remote:studio'), 'on');
	const [record] = await opened(account);
	one.world.away.clear();
	await one.sync.connected('remote:studio');
	assert.equal(stateOf(one.sync, 'remote:studio'), 'on');
	assert.equal((await opened(account))[0].invite.chainId, record.invite.chainId);
	assert.equal(authority.hasLiveChain, true);
});

// @covers account-sync: Syncing is chosen per server
test('turning sync off before a changed key was written again deletes the earlier record', async () => {
	const { account, one, authority } = await changedKey();
	one.world.away.add('server-studio');
	await one.sync.confirmKeyChange();
	await until(() => one.world.errors.length > 0);
	assert.equal(account.records.size, 1);
	await one.sync.setSync('remote:studio', false);
	assert.equal(account.records.size, 0);
	one.world.away.clear();
	await one.sync.connected('remote:studio');
	assert.equal(authority.hasLiveChain, false);
	assert.equal(account.records.size, 0);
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
		await first.sync.signIn();
		await first.sync.setSync('remote:studio', true);
		first.world.away.add('server-studio');
		await first.sync.setSync('remote:studio', false);
		const saved = readFileSync(first.world.file, 'utf8');
		account.requests.length = 0;
		account.opened.length = 0;

		const lock = { on: true };
		const { sync, world } = desktop(account, { file: first.world.file, hosts: first.world.hosts, codec: codec(change(lock)) });
		assert.equal(sync.snapshot().status, 'unavailable', name);
		assert.match(sync.snapshot().problem, /password storage/u);
		assert.deepEqual(sync.snapshot().servers, []);
		assert.deepEqual(sync.syncedProfiles(), []);
		await sync.signIn();
		await sync.refreshList(true);
		await sync.connected('remote:studio');
		await assert.rejects(sync.setSync('remote:studio', true));
		assert.equal(sync.snapshot().status, 'unavailable', name);
		assert.deepEqual(account.opened, [], 'no browser opens');
		assert.deepEqual(account.requests, []);
		assert.equal(readFileSync(world.file, 'utf8'), saved, 'the record is untouched');

		lock.on = false;
		await sync.refreshList(true);
		assert.equal(sync.snapshot().status, 'signed-in', name);
		assert.equal('problem' in sync.snapshot(), false);
		await sync.connected('remote:studio');
		assert.equal(world.hosts.get('server-studio').hasLiveChain, false, 'the promised end was kept');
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

test('signing out where the record cannot be written keeps what it promised to end', async () => {
	const account = service();
	let locked = false;
	const { sync, world } = desktop(account, { codec: codec({ isAvailable: () => !locked }) });
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	world.away.add('server-studio');
	await sync.setSync('remote:studio', false);
	locked = true;
	sync.signOut();
	assert.equal(existsSync(world.file), false, 'no key stays behind');
	locked = false;
	world.away.clear();
	await sync.connected('remote:studio');
	assert.equal(world.hosts.get('server-studio').hasLiveChain, false);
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
	const { sync, world } = desktop(account);
	await sync.signIn();
	world.clock = 10 * 60_000;
	account.requests.length = 0;
	await Promise.all([sync.setSync('remote:studio', true), sync.setSync('local:own', true)]);
	assert.equal(account.requests.filter(({ url }) => url.endsWith('/token')).length, 1);
	assert.equal(account.records.size, 2);
});

// Per server -------------------------------------------------------------------

// @covers account-sync: Syncing is chosen per server
test('this computer is synced under its own name, not as Local', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	world.servers = [{ ...laptop, label: 'Local', recordName: 'studio-laptop' }];
	await sync.signIn();
	await sync.setSync('local:own', true);
	const [record] = await opened(account);
	assert.equal(record.displayName, 'studio-laptop');
});

// @covers account-sync: Syncing is chosen per server
test('sync is turned on and off for one server, and the others stay off', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	world.servers = [
		laptop,
		studio,
		{ ...studio, profileId: 'remote:direct', serverId: 'server-direct', origin: 'https://192-168-1-2.direct.example.net:8443' },
		{ ...studio, profileId: 'remote:unopened', serverId: undefined, origin: origin('unopened-01') },
	];
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.equal(stateOf(sync, 'local:own'), 'off');
	const [record] = await opened(account);
	assert.deepEqual(
		{ serverId: record.serverId, sessionOrigin: record.sessionOrigin, hostPublicKey: record.hostPublicKey, displayName: record.displayName },
		{ serverId: 'server-studio', sessionOrigin: studio.origin, hostPublicKey, displayName: 'Studio' },
	);
	for (const [profileId, reason] of [['remote:direct', /reached directly, not through app\.example\.com/u], ['remote:unopened', /Open this server once/u]]) {
		const server = sync.snapshot().servers.find((entry) => entry.profileId === profileId);
		assert.equal(server.sync, 'unavailable');
		assert.match(server.detail, reason);
		await assert.rejects(sync.setSync(profileId, true), reason);
	}
	await sync.setSync('remote:studio', false);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.equal(account.records.size, 0);
	assert.equal(world.hosts.get('server-studio').hasLiveChain, false);
});

// @covers account-sync: Syncing is chosen per server
test('turned off while the server is away, the chain ends when Desktop next connects', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	world.away.add('server-studio');
	await sync.setSync('remote:studio', false);
	assert.equal(account.records.size, 0);
	const { sync: state, detail } = sync.snapshot().servers.find((server) => server.profileId === 'remote:studio');
	assert.equal(state, 'off');
	assert.match(detail, /can still join until/u);
	assert.equal(world.hosts.get('server-studio').hasLiveChain, true);

	// It holds across a restart, and after signing out.
	const restarted = desktop(account, { file: world.file, hosts: world.hosts });
	restarted.sync.signOut();
	await restarted.sync.connected('remote:studio');
	assert.equal(world.hosts.get('server-studio').hasLiveChain, false);
	await restarted.sync.signIn();
	assert.equal('detail' in restarted.sync.snapshot().servers[1], false);
});

test('an invite that cannot be stored does not leave a chain behind', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	account.intercept = ({ method }) => (method === 'PUT' ? new Response('', { status: 503 }) : undefined);
	await assert.rejects(sync.setSync('remote:studio', true), /could not be reached/u);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.equal(world.hosts.get('server-studio').hasLiveChain, false);
	account.intercept = () => undefined;
	await sync.setSync('remote:studio', true);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});

// @covers account-sync: Desktop keeps a synced server's invite usable
test('connecting replaces an invite that was used or is ageing, and no other', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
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
test('after a device was removed nothing is minted until the user turns sync on again', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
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
	assert.equal(world.asked.some(({ action }) => action === 'start'), false);
	await sync.setSync('remote:studio', true);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
	assert.equal(account.records.size, 1);
	assert.equal(authority.hasLiveChain, true);
});

// @covers account-sync: Clients use the account records store safely
test('joining a synced server survives another device writing or deleting its record first', async () => {
	for (const meanwhile of ['written', 'deleted']) {
		const account = service();
		const one = desktop(account);
		await one.sync.signIn();
		await one.sync.setSync('remote:studio', true);
		const authority = one.world.hosts.get('server-studio');
		const [{ invite }] = await opened(account);
		authority.redeem(invite.inviteId, { deviceId: 'device-phone', deviceName: 'Phone' });
		const two = desktop(account, { hosts: one.world.hosts });
		await two.sync.signIn();
		let raced = false;
		account.intercept = async ({ method }) => {
			if (method !== 'PUT' || raced) return undefined;
			raced = true;
			if (meanwhile === 'written') await one.sync.connected('remote:studio');
			else account.records.clear();
			return undefined;
		};
		await two.sync.setSync('remote:studio', true);
		assert.equal(raced, true);
		assert.equal(stateOf(two.sync, 'remote:studio'), 'on', meanwhile);
		assert.equal(account.records.size, 1);
		const [after] = await opened(account);
		assert.equal(after.invite.chainId === invite.chainId, meanwhile === 'written');
		assert.equal(authority.holds(after.invite.chainId, after.invite.inviteId), true);
	}
});

test('two Desktops that turn sync on together end up on one chain', async () => {
	const account = service();
	const one = desktop(account);
	const two = desktop(account, { hosts: one.world.hosts });
	await one.sync.signIn();
	await two.sync.signIn();
	let raced = false;
	account.intercept = async ({ method }) => {
		if (method !== 'PUT' || raced) return undefined;
		raced = true;
		await two.sync.setSync('remote:studio', true);
		return undefined;
	};
	await one.sync.setSync('remote:studio', true);
	const [record] = await opened(account);
	const chains = new Set(two.world.asked.concat(one.world.asked).filter(({ action }) => action === 'end').map(({ chainId }) => chainId));
	assert.equal(chains.size, 1, 'the chain nobody stored is ended');
	assert.equal(chains.has(record.invite.chainId), false);
	assert.equal(one.world.hosts.get('server-studio').holds(record.invite.chainId, record.invite.inviteId), true);
});

// @covers account-sync: Clients use the account records store safely
test('a server being turned on while everything is deleted does not come back', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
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
	const turningOn = sync.setSync('remote:studio', true).then(() => 'on', (error) => error.message);
	await until(() => writing);
	const deleting = sync.deleteRecords();
	await new Promise((resolve) => setTimeout(resolve, 20));
	release();
	await deleting;
	assert.match(await turningOn, /deleted/u);
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	await until(() => !world.hosts.get('server-studio').hasLiveChain, 'its chain is ended');
	account.intercept = () => undefined;
	await sync.setSync('remote:studio', true);
	assert.equal(stateOf(sync, 'remote:studio'), 'on');
});

test('two Desktops share one chain, and turning sync off on one turns it off on the other', async () => {
	const account = service();
	const one = desktop(account);
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
	const two = desktop(account, { hosts: one.world.hosts });
	await two.sync.signIn();
	assert.equal(stateOf(two.sync, 'remote:studio'), 'on');
	await two.sync.setSync('remote:studio', true);
	assert.equal(two.world.asked.some(({ action }) => action === 'start'), false);
	await two.sync.setSync('remote:studio', false);
	await one.sync.connected('remote:studio');
	assert.equal(stateOf(one.sync, 'remote:studio'), 'off');
	assert.equal(account.records.size, 0, 'the record is not created again');
});

// @covers account-sync: Clients use the account records store safely
test('deleting synced data asks first, deletes every record and unpairs nothing', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	await sync.setSync('local:own', true);
	world.answers.delete = false;
	await sync.deleteRecords();
	assert.equal(account.records.size, 2);
	world.answers.delete = true;
	await sync.deleteRecords();
	assert.equal(account.records.size, 0);
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
	assert.equal(world.servers.length, 2);
	await until(() => ![...world.hosts.values()].some((authority) => authority.hasLiveChain));
});

// Listing and opening ----------------------------------------------------------

// @covers account-sync: Synced servers appear on a signed-in device
// @covers account-sync: Opening a synced server enrols the device
test('another device lists a synced server without reaching it, then opens it with its invite', async () => {
	const account = service();
	const one = desktop(account);
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
	const [{ invite: first }] = await opened(account);
	const two = desktop(account, { servers: [{ ...laptop, serverId: 'server-other' }], hosts: one.world.hosts });
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	assert.deepEqual({ ...entry, id: undefined }, { id: undefined, label: 'Studio', serverId: 'server-studio' });
	assert.deepEqual(two.world.asked, []);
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
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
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
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
	const two = desktop(account, { servers: [], hosts: one.world.hosts });
	await two.sync.signIn();
	const [entry] = two.sync.syncedProfiles();
	two.world.away.add('server-studio');
	await assert.rejects(two.sync.open(entry.id), /Studio could not be opened.*pairing link/u);
	assert.deepEqual(two.world.waits, []);
	two.world.away.clear();
	one.world.hosts.get('server-studio').endAll();
	await assert.rejects(two.sync.open(entry.id), /no longer accepts the synced invite.*pairing link/u);
	assert.equal(two.world.waits.length, 3, 'the wait is bounded');
	assert.equal(two.sync.syncedProfiles().length, 1);

	// An identity this device already has is never replaced by an invite.
	two.world.enrolled.length = 0;
	two.world.credentials.add(studio.origin);
	assert.equal(await two.sync.open(entry.id), 'remote:server-studio');
	assert.deepEqual(two.world.enrolled, []);
});

// @covers account-sync: Storing a successor never revives sync
test('a successor is dropped when sync was turned off or another is already stored', async () => {
	for (const meanwhile of ['deleted', 'replaced']) {
		const account = service();
		const one = desktop(account);
		await one.sync.signIn();
		await one.sync.setSync('remote:studio', true);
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
	}
});

// @covers account-sync: Storing a successor never revives sync
test('storing a successor changes the invite and nothing else in the record', async () => {
	const account = service();
	const one = desktop(account);
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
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

// @covers account-sync: Desktop keeps a synced server's invite usable
test('a record deleted elsewhere is never made again by connecting', async () => {
	const account = service();
	const { sync, world } = desktop(account);
	await sync.signIn();
	await sync.setSync('remote:studio', true);
	account.records.clear();
	const asked = world.asked.length;
	await sync.connected('remote:studio');
	await sync.connected('remote:studio');
	assert.equal(account.records.size, 0);
	assert.equal(world.asked.length, asked, 'the server is not asked for an invite');
	assert.equal(stateOf(sync, 'remote:studio'), 'off');
});

// @covers account-sync: Records are checked before use
test('records that cannot be read are counted and hide nothing else', async () => {
	const account = service();
	const one = desktop(account);
	await one.sync.signIn();
	await one.sync.setSync('remote:studio', true);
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
	await assert.rejects(sync.setSync('remote:studio', true));
	assert.deepEqual(account.requests, []);
});

// @covers account-sync: Only the Local bundle may use the account
test('a window on a server bundle may not use the account, a synced server or its setting', () => {
	const source = readFileSync(new URL('../packages/protocol/src/host.ts', import.meta.url), 'utf8');
	const accountActions = [...new Set(source.match(/'account\.[a-z-]+'/gu))].map((name) => name.slice(1, -1));
	assert.ok(accountActions.length >= 7, 'every action the contract names is tried');
	const synced = (profileId) => profileId.startsWith('synced:');
	for (const type of accountActions)
		assert.throws(() => refuseAccountUse({ type }, synced), /only available from the Local server/u, type);
	for (const type of ['connections.select', 'connections.open-window']) {
		assert.throws(() => refuseAccountUse({ type, profileId: 'synced:one' }, synced), /only available/u);
		refuseAccountUse({ type, profileId: 'remote:studio' }, synced);
	}
	refuseAccountUse({ type: 'connections.list' }, synced);
	for (const accountSync of [true, false])
		assert.deepEqual(
			keepAccountSetting({ fontSize: 17, accountSync: !accountSync }, { accountSync }),
			{ fontSize: 17, accountSync },
		);
});
