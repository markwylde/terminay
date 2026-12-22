import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import test from 'node:test';
import {
	beginAccountSignIn,
	discoverAccountProvider,
	finishAccountSignIn,
	parseAccountProvider,
	readBoundedText,
	refreshAccountTokens,
	safeProviderUrl,
} from '../dist/index.js';

const issuer = 'https://auth.example.com';
const provider = { issuer, clientId: 'terminay' };
const endpoints = { authorization: `${issuer}/authorize`, token: `${issuer}/token`, revocation: null };
const redirectUri = 'http://127.0.0.1:4555/account/callback';
const b64 = (value) => Buffer.from(value).toString('base64url');
const sha = (value) => createHash('sha256').update(value).digest('base64url');
const cak = Buffer.alloc(32, 7);

/** A provider's compact ECDH-ES JWE, written independently of the client. */
async function encryptDelivery(zkPub, payload, header = {}, ivLength = 12) {
	const { subtle } = webcrypto;
	const recipient = await subtle.importKey('jwk', JSON.parse(Buffer.from(zkPub, 'base64url')), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
	const pair = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
	const { x, y } = await subtle.exportKey('jwk', pair.publicKey);
	const shared = Buffer.from(await subtle.deriveBits({ name: 'ECDH', public: recipient }, pair.privateKey, 256));
	const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
	const secret = createHash('sha256').update(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)])).digest();
	const head = b64(JSON.stringify({ alg: 'ECDH-ES', enc: 'A256GCM', epk: { kty: 'EC', crv: 'P-256', x, y }, ...header }));
	const iv = webcrypto.getRandomValues(new Uint8Array(ivLength));
	const key = await subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
	const sealed = Buffer.from(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: Buffer.from(head) }, key, Buffer.from(JSON.stringify(payload))));
	return [head, '', b64(iv), b64(sealed.subarray(0, -16)), b64(sealed.subarray(-16))].join('.');
}

async function attempt(change = {}) {
	const pending = await beginAccountSignIn({ provider, endpoints, redirectUri });
	const query = new URL(pending.url).searchParams;
	const seconds = Math.floor(Date.now() / 1000);
	const jwe = await encryptDelivery(query.get('zk_pub'), {
		typ: 'DarkAuth-Client-Key', version: 'v2', key_kind: 'client_app_key',
		client_id: 'terminay', aud: 'terminay', sub: 'subject-1', key_id: 'k1',
		state_hash: sha(pending.state), redirect_uri_hash: sha(redirectUri),
		iat: seconds, exp: seconds + 120, cak: b64(cak), ...change.payload,
	}, change.header, change.ivLength);
	let sent;
	const request = async (_url, init) => {
		sent = new URLSearchParams(init.body);
		return Response.json({
			access_token: 'access', refresh_token: 'refresh', expires_in: 300,
			id_token: `e30.${b64(JSON.stringify({ iss: issuer, sub: 'subject-1', aud: 'terminay', exp: seconds + 300, name: 'Alex', ...change.claims }))}.x`,
			zk_key_hash: sha(jwe), zk_key_kind: 'client_app_key', zk_key_version: 'v2', ...change.token,
		}, { status: change.status ?? 200 });
	};
	const returned = change.returned?.(pending, jwe)
		?? `${redirectUri}?code=c1&state=${pending.state}#darkauth_key_jwe=${jwe}`;
	return { pending, query, sent: () => sent, result: finishAccountSignIn({ pending, endpoints, returned }, request) };
}

// @covers account-sync: A delivered account key is verified
test('a verified delivery yields the account key', async () => {
	const { pending, query, sent, result } = await attempt();
	const signedIn = await result;
	assert.deepEqual(Buffer.from(signedIn.accountKey), cak);
	assert.equal(signedIn.subject, 'subject-1');
	assert.equal(signedIn.displayName, 'Alex');
	assert.equal(signedIn.tokens.refreshToken, 'refresh');
	assert.equal(query.get('code_challenge'), sha(pending.verifier));
	assert.equal(query.get('code_challenge_method'), 'S256');
	assert.equal(sent().get('code_verifier'), pending.verifier);
	assert.equal('d' in JSON.parse(Buffer.from(query.get('zk_pub'), 'base64url')), false);
	assert.equal(pending.url.includes(pending.verifier), false);
	assert.equal(pending.privateKey.extractable, false);
});

test('an account name is made safe to show', async () => {
	const named = async (claims) => (await (await attempt({ claims })).result).displayName;
	assert.equal(await named({ name: ' Al\u0007ex\n' }), 'Al ex');
	assert.equal(await named({ name: '\u0000', email: 'a@b.example' }), 'a@b.example');
	assert.equal(await named({ name: 7 }), 'Signed in');
	assert.equal((await named({ name: 'x'.repeat(500) })).length, 128);
});

// @covers account-sync: A delivered account key is verified
test('a delivery bound to anything else is refused', async () => {
	const past = Math.floor(Date.now() / 1000) - 5;
	const cases = {
		client: { payload: { client_id: 'other' } },
		audience: { payload: { aud: 'other' } },
		subject: { payload: { sub: 'subject-2' } },
		state: { payload: { state_hash: sha('other') } },
		'return address': { payload: { redirect_uri_hash: sha('https://x.example') } },
		expiry: { payload: { exp: past } },
		'long lifetime': { payload: { exp: past + 86_400 } },
		'root key': { payload: { key_kind: 'root_key' } },
		'short key': { payload: { cak: 'AAAA' } },
		hash: { token: { zk_key_hash: sha('other') } },
		'token audience': { claims: { aud: 'other' } },
		'token issuer': { claims: { iss: 'https://evil.example' } },
		'no token issuer': { claims: { iss: undefined } },
		'listed token issuer': { claims: { iss: [issuer] } },
		'token expiry': { claims: { exp: past } },
		'no token expiry': { claims: { exp: undefined } },
		'text token expiry': { claims: { exp: String(past + 600) } },
		'two-part token': { token: { id_token: `e30.${b64(JSON.stringify({ iss: issuer, sub: 'subject-1', aud: 'terminay', exp: past + 600 }))}` } },
		'four-part token': { token: { id_token: `e30.${b64(JSON.stringify({ iss: issuer, sub: 'subject-1', aud: 'terminay', exp: past + 600 }))}.x.y` } },
		'token in a list': { token: { id_token: [`e30.${b64(JSON.stringify({ iss: issuer, sub: 'subject-1', aud: 'terminay', exp: past + 600 }))}.x`] } },
		'long nonce': { ivLength: 16 },
		'key wrap header': { header: { apu: 'AA' } },
		'refused code': { status: 400 },
		'returned state': { returned: (_p, jwe) => `${redirectUri}?code=c1&state=other#darkauth_key_jwe=${jwe}` },
		'other path': { returned: (p, jwe) => `http://127.0.0.1:4555/x?code=c1&state=${p.state}#darkauth_key_jwe=${jwe}` },
		'no key': { returned: (p) => `${redirectUri}?code=c1&state=${p.state}` },
	};
	for (const [name, change] of Object.entries(cases))
		await assert.rejects((await attempt(change)).result, { code: 'invalid' }, name);
});

// The manager that asks is app.terminay.com, whose own tests cover when it does.
// @covers account-sync: The manager recovers the key only on request
test('a sign-in is silent only when asked for, and says when the provider needs the user', async () => {
	const prompt = async (silent) =>
		new URL((await beginAccountSignIn({ provider, endpoints, redirectUri, ...silent })).url).searchParams.get('prompt');
	assert.equal(await prompt({}), null);
	assert.equal(await prompt({ silent: false }), null);
	assert.equal(await prompt({ silent: true }), 'none');
	for (const code of ['login_required', 'interaction_required', 'consent_required', 'account_selection_required'])
		await assert.rejects(
			(await attempt({ returned: (p) => `${redirectUri}?error=${code}&state=${p.state}` })).result,
			{ code: 'interaction-required' },
			code,
		);
});

test('provider answers are told apart', async () => {
	const error = (code) => ({ returned: (p) => `${redirectUri}?error=${code}&state=${p.state}` });
	await assert.rejects((await attempt(error('login_required'))).result, { code: 'interaction-required' });
	await assert.rejects((await attempt(error('consent_required'))).result, { code: 'interaction-required' });
	await assert.rejects((await attempt(error('access_denied'))).result, { code: 'denied' });
	const refresh = (respond) => refreshAccountTokens({ endpoints, clientId: 'terminay', refreshToken: 'old' }, respond);
	await assert.rejects(refresh(async () => { throw new TypeError('offline'); }), { code: 'unavailable' });
	await assert.rejects(refresh(async () => new Response('', { status: 503 })), { code: 'unavailable' });
	await assert.rejects(refresh(async () => Response.json({}, { status: 401 })), { code: 'interaction-required' });
	assert.equal((await refresh(async () => Response.json({ access_token: 'a', refresh_token: 'new' }))).refreshToken, 'new');
});

// @covers account-sync: Desktop chooses its identity provider safely
test('an unsafe provider address is refused', async () => {
	for (const bad of ['file:///etc/passwd', 'smb://host/x', 'javascript:alert(1)', 'http://auth.example.com', 'https://u:p@auth.example.com', 'nonsense'])
		assert.throws(() => safeProviderUrl(bad, false), { code: 'invalid' }, bad);
	assert.throws(() => safeProviderUrl('http://127.0.0.1:9', false), { code: 'invalid' });
	assert.equal(safeProviderUrl('http://127.0.0.1:9/', true), 'http://127.0.0.1:9/');
	assert.throws(() => safeProviderUrl('http://auth.example.com', true), { code: 'invalid' });
	assert.throws(() => parseAccountProvider({ issuer, clientId: 'a b' }, false), { code: 'invalid' });
	const found = (body) => discoverAccountProvider(provider, false, async () => Response.json(body));
	const good = { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token` };
	assert.deepEqual(await found(good), endpoints);
	await assert.rejects(found({ ...good, issuer: 'https://evil.example' }), { code: 'invalid' });
	await assert.rejects(found({ ...good, authorization_endpoint: 'file:///x' }), { code: 'invalid' });
});

test('an issuer written with a trailing slash is the same issuer', async () => {
	const { result } = await attempt({ claims: { iss: `${issuer}/` } });
	assert.equal((await result).subject, 'subject-1');
});

test('an answer is read only up to its limit', async () => {
	let sent = 0;
	const endless = () => new Response(new ReadableStream({
		pull(controller) {
			sent += 1;
			if (sent > 1_000) return controller.close();
			controller.enqueue(new Uint8Array(16 * 1024).fill(32));
		},
	}));
	await assert.rejects(discoverAccountProvider(provider, false, async () => endless()), { code: 'invalid' });
	assert.ok(sent < 20, `${sent} parts were read`);
	assert.equal(await readBoundedText(new Response('é'), 2), 'é');
	assert.equal(await readBoundedText(new Response('é'), 1), undefined);
	assert.equal(await readBoundedText(new Response(null, { status: 204 }), 1), '');
});

test('provider metadata is read as it is written', async () => {
	const good = { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token` };
	const found = (body) => discoverAccountProvider(provider, false, async () => Response.json(body));
	assert.deepEqual(await found({ ...good, revocation_endpoint: null }), endpoints);
	await assert.rejects(found({ ...good, token_endpoint: [`${issuer}/token`] }), { code: 'invalid' });
	await assert.rejects(found({ ...good, issuer: [issuer] }), { code: 'invalid' });
	assert.throws(() => safeProviderUrl([`${issuer}/`], false), { code: 'invalid' });
	assert.throws(() => safeProviderUrl(new URL(issuer), false), { code: 'invalid' });
});
