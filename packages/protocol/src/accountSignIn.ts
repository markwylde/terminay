/**
 * Sign-in with an identity provider that delivers a client app key end to end
 * (ADR-0230). The key arrives in the return address, encrypted to a key made
 * for that one sign-in, and is used only after every binding is checked.
 */

export type AccountProvider = Readonly<{
	issuer: string;
	clientId: string;
}>;

export type AccountProviderEndpoints = Readonly<{
	authorization: string;
	token: string;
	revocation: string | null;
}>;

/** Held only by the client that started the sign-in, and only until it ends. */
export type PendingAccountSignIn = Readonly<{
	url: string;
	state: string;
	verifier: string;
	redirectUri: string;
	clientId: string;
	/** The provider the key and the identity must come from. */
	issuer: string;
	/** Extractable only where the caller must carry it across a navigation. */
	privateKey: CryptoKey;
}>;

export type AccountTokens = Readonly<{
	accessToken: string;
	accessTokenExpiresAt: number;
	refreshToken: string;
}>;

export type AccountSignInResult = Readonly<{
	accountKey: Uint8Array<ArrayBuffer>;
	subject: string;
	displayName: string;
	tokens: AccountTokens;
}>;

export class AccountSignInError extends Error {
	readonly code: 'denied' | 'interaction-required' | 'invalid' | 'unavailable';
	constructor(code: AccountSignInError['code'], message: string) {
		super(message);
		this.name = 'AccountSignInError';
		this.code = code;
	}
}

const MAX_RESPONSE = 64 * 1024;
const MAX_KEY_LIFETIME_S = 5 * 60;
const NEEDS_USER = new Set([
	'login_required',
	'interaction_required',
	'consent_required',
	'account_selection_required',
]);

/** An address a client may send a person or a token to: HTTPS with no
 * credentials, or loopback HTTP where the deployment itself is loopback. */
export function safeProviderUrl(value: unknown, allowLoopback: boolean): string {
	if (typeof value !== 'string') throw refused();
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw refused();
	}
	const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
	if (
		!(
			url.protocol === 'https:' ||
			(allowLoopback && loopback && url.protocol === 'http:')
		) ||
		url.username ||
		url.password ||
		url.hash
	)
		throw refused();
	return url.href;
}

export function parseAccountProvider(
	value: unknown,
	allowLoopback: boolean,
): AccountProvider {
	const input = object(value);
	const issuer = safeProviderUrl(input.issuer, allowLoopback);
	if (new URL(issuer).search) throw refused();
	if (
		typeof input.clientId !== 'string' ||
		!/^[A-Za-z0-9._-]{1,128}$/u.test(input.clientId)
	)
		throw refused();
	return Object.freeze({
		issuer: issuer.replace(/\/$/u, ''),
		clientId: input.clientId,
	});
}

export async function discoverAccountProvider(
	provider: AccountProvider,
	allowLoopback: boolean,
	request: typeof fetch = fetch,
): Promise<AccountProviderEndpoints> {
	const body = await json(
		() =>
			request(`${provider.issuer}/.well-known/openid-configuration`, {
				credentials: 'omit',
				redirect: 'error',
				signal: AbortSignal.timeout(15_000),
			}),
	);
	if (!body.ok || !isIssuer(body.value.issuer, provider.issuer))
		throw refused();
	return Object.freeze({
		authorization: safeProviderUrl(
			body.value.authorization_endpoint,
			allowLoopback,
		),
		token: safeProviderUrl(body.value.token_endpoint, allowLoopback),
		revocation:
			(body.value.revocation_endpoint ?? null) === null
				? null
				: safeProviderUrl(body.value.revocation_endpoint, allowLoopback),
	});
}

export async function beginAccountSignIn(
	input: Readonly<{
		provider: AccountProvider;
		endpoints: AccountProviderEndpoints;
		redirectUri: string;
		silent?: boolean;
		extractable?: boolean;
	}>,
): Promise<PendingAccountSignIn> {
	const pair = (await crypto.subtle.generateKey(
		{ name: 'ECDH', namedCurve: 'P-256' },
		input.extractable === true,
		['deriveBits'],
	)) as CryptoKeyPair;
	const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
	const state = random();
	const verifier = random();
	const url = new URL(input.endpoints.authorization);
	const query: Record<string, string> = {
		client_id: input.provider.clientId,
		redirect_uri: input.redirectUri,
		response_type: 'code',
		scope: 'openid profile',
		state,
		code_challenge: await sha256(verifier),
		code_challenge_method: 'S256',
		zk_pub: encode(
			new TextEncoder().encode(
				JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }),
			),
		),
		...(input.silent === true ? { prompt: 'none' } : {}),
	};
	for (const [name, value] of Object.entries(query))
		url.searchParams.set(name, value);
	return Object.freeze({
		url: url.href,
		state,
		verifier,
		redirectUri: input.redirectUri,
		clientId: input.provider.clientId,
		issuer: input.provider.issuer,
		privateKey: pair.privateKey,
	});
}

export async function finishAccountSignIn(
	input: Readonly<{
		pending: PendingAccountSignIn;
		endpoints: AccountProviderEndpoints;
		returned: string;
		now?: () => number;
	}>,
	request: typeof fetch = fetch,
): Promise<AccountSignInResult> {
	const { pending } = input;
	const now = input.now ?? Date.now;
	const url = new URL(input.returned);
	const expected = new URL(pending.redirectUri);
	if (
		url.origin !== expected.origin ||
		url.pathname !== expected.pathname ||
		url.searchParams.get('state') !== pending.state
	)
		throw mismatch();
	const failure = url.searchParams.get('error');
	if (failure !== null)
		throw NEEDS_USER.has(failure)
			? new AccountSignInError(
					'interaction-required',
					'Sign in again to continue.',
				)
			: new AccountSignInError('denied', 'Sign-in was not completed.');
	const code = url.searchParams.get('code');
	const delivery = new URLSearchParams(url.hash.slice(1)).get(
		'darkauth_key_jwe',
	);
	if (!code || !delivery || delivery.length > 16_384) throw mismatch();
	const response = await json(() =>
		request(
			input.endpoints.token,
			form({
				grant_type: 'authorization_code',
				code,
				client_id: pending.clientId,
				redirect_uri: pending.redirectUri,
				code_verifier: pending.verifier,
			}),
		),
	);
	if (!response.ok) throw mismatch();
	const claims = tokenClaims(response.value.id_token);
	const subject = claims.sub;
	const seconds = now() / 1000;
	if (
		typeof subject !== 'string' ||
		!subject ||
		subject.length > 256 ||
		!isIssuer(claims.iss, pending.issuer) ||
		!names(claims.aud, pending.clientId) ||
		typeof claims.exp !== 'number' ||
		!(claims.exp > seconds) ||
		response.value.zk_key_kind !== 'client_app_key' ||
		response.value.zk_key_version !== 'v2' ||
		response.value.zk_key_hash !== (await sha256(delivery))
	)
		throw mismatch();
	const payload = await openDelivery(delivery, pending.privateKey);
	if (
		payload.typ !== 'DarkAuth-Client-Key' ||
		(payload.version !== 'v2' && payload.version !== 'v2-client-key') ||
		payload.key_kind !== 'client_app_key' ||
		payload.client_id !== pending.clientId ||
		!names(payload.aud, pending.clientId) ||
		payload.sub !== subject ||
		payload.state_hash !== (await sha256(pending.state)) ||
		payload.redirect_uri_hash !== (await sha256(pending.redirectUri)) ||
		typeof payload.exp !== 'number' ||
		payload.exp <= seconds ||
		payload.exp > seconds + MAX_KEY_LIFETIME_S + 60 ||
		typeof payload.cak !== 'string'
	)
		throw mismatch();
	const accountKey = decode(payload.cak);
	if (accountKey.length !== 32) throw mismatch();
	// The provider lets a user choose it, and a host refuses control characters.
	const name = [claims.name, claims.preferred_username, claims.email]
		.map((value) =>
			typeof value === 'string' ? value.replace(/\p{Cc}+/gu, ' ').trim() : '',
		)
		.find((value) => value !== '');
	return Object.freeze({
		accountKey,
		subject,
		displayName: (name ?? 'Signed in').slice(0, 128),
		tokens: tokens(response.value, now()),
	});
}

export async function refreshAccountTokens(
	input: Readonly<{
		endpoints: AccountProviderEndpoints;
		clientId: string;
		refreshToken: string;
		now?: () => number;
	}>,
	request: typeof fetch = fetch,
): Promise<AccountTokens> {
	const response = await json(() =>
		request(
			input.endpoints.token,
			form({
				grant_type: 'refresh_token',
				client_id: input.clientId,
				refresh_token: input.refreshToken,
			}),
		),
	);
	if (!response.ok)
		throw response.status >= 500 || response.status === 429
			? unavailable()
			: new AccountSignInError(
					'interaction-required',
					'Sign in again to continue.',
				);
	return tokens(
		{ refresh_token: input.refreshToken, ...response.value },
		(input.now ?? Date.now)(),
	);
}

/** Best effort: signing out never waits on or depends on the provider. */
export async function revokeAccountToken(
	input: Readonly<{
		endpoints: AccountProviderEndpoints;
		clientId: string;
		refreshToken: string;
	}>,
	request: typeof fetch = fetch,
): Promise<void> {
	if (input.endpoints.revocation === null) return;
	await request(
		input.endpoints.revocation,
		form({
			token: input.refreshToken,
			token_type_hint: 'refresh_token',
			client_id: input.clientId,
		}),
	).catch(() => undefined);
}

function tokens(value: Record<string, unknown>, now: number): AccountTokens {
	const lifetime = Number(value.expires_in ?? 300);
	if (
		typeof value.access_token !== 'string' ||
		!value.access_token ||
		typeof value.refresh_token !== 'string' ||
		!value.refresh_token ||
		!Number.isFinite(lifetime) ||
		lifetime <= 0
	)
		throw mismatch();
	return Object.freeze({
		accessToken: value.access_token,
		accessTokenExpiresAt: now + Math.min(lifetime, 86_400) * 1000,
		refreshToken: value.refresh_token,
	});
}

/** Compact JWE, ECDH-ES with A256GCM (RFC 7518 section 4.6), and nothing else. */
async function openDelivery(
	jwe: string,
	privateKey: CryptoKey,
): Promise<Record<string, unknown>> {
	try {
		const [head, wrapped, iv, body, tag, extra] = jwe.split('.');
		if (!head || wrapped !== '' || !iv || !body || !tag || extra !== undefined)
			throw mismatch();
		const header = object(JSON.parse(text(decode(head))));
		const epk = object(header.epk);
		if (
			header.alg !== 'ECDH-ES' ||
			header.enc !== 'A256GCM' ||
			header.zip !== undefined ||
			header.crit !== undefined ||
			header.apu !== undefined ||
			header.apv !== undefined ||
			epk.kty !== 'EC' ||
			epk.crv !== 'P-256'
		)
			throw mismatch();
		const sender = await crypto.subtle.importKey(
			'jwk',
			{ kty: 'EC', crv: 'P-256', x: String(epk.x), y: String(epk.y) },
			{ name: 'ECDH', namedCurve: 'P-256' },
			false,
			[],
		);
		const shared = new Uint8Array(
			await crypto.subtle.deriveBits(
				{ name: 'ECDH', public: sender },
				privateKey,
				256,
			),
		);
		const algorithm = new TextEncoder().encode('A256GCM');
		const info = new Uint8Array(4 + 32 + 4 + algorithm.length + 4 + 4 + 4);
		const view = new DataView(info.buffer);
		view.setUint32(0, 1);
		info.set(shared, 4);
		view.setUint32(36, algorithm.length);
		info.set(algorithm, 40);
		view.setUint32(info.length - 4, 256);
		const key = await crypto.subtle.importKey(
			'raw',
			await crypto.subtle.digest('SHA-256', info),
			'AES-GCM',
			false,
			['decrypt'],
		);
		shared.fill(0);
		info.fill(0);
		const cipher = decode(body);
		const mac = decode(tag);
		const nonce = decode(iv);
		if (mac.length !== 16 || nonce.length !== 12) throw mismatch();
		const joined = new Uint8Array(cipher.length + 16);
		joined.set(cipher);
		joined.set(mac, cipher.length);
		const plaintext = new Uint8Array(
			await crypto.subtle.decrypt(
				{
					name: 'AES-GCM',
					iv: nonce,
					additionalData: new TextEncoder().encode(head),
				},
				key,
				joined,
			),
		);
		return object(JSON.parse(text(plaintext)));
	} catch {
		throw mismatch();
	}
}

/** The body as text, or nothing once it passes the limit. The rest of a longer
 * answer is never read. */
export async function readBoundedText(
	response: Response,
	maxBytes: number,
): Promise<string | undefined> {
	if (response.body === null) return '';
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let size = 0;
	let read = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return read + decoder.decode();
		size += value.byteLength;
		if (size > maxBytes) {
			await reader.cancel().catch(() => undefined);
			return undefined;
		}
		read += decoder.decode(value, { stream: true });
	}
}

async function json(
	send: () => Promise<Response>,
): Promise<{ ok: boolean; status: number; value: Record<string, unknown> }> {
	let response: Response;
	let body: string | undefined;
	try {
		response = await send();
		body = await readBoundedText(response, MAX_RESPONSE);
	} catch {
		throw unavailable();
	}
	if (body === undefined) throw refused();
	try {
		return {
			ok: response.ok,
			status: response.status,
			value: object(JSON.parse(body)),
		};
	} catch {
		if (response.ok) throw refused();
		return { ok: false, status: response.status, value: {} };
	}
}

function form(values: Record<string, string>): RequestInit {
	return {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(values).toString(),
		credentials: 'omit',
		redirect: 'error',
		signal: AbortSignal.timeout(15_000),
	};
}

/** The token came straight from the provider over TLS, so its claims are read
 * rather than verified (OpenID Connect Core section 3.1.3.7). */
function tokenClaims(value: unknown): Record<string, unknown> {
	try {
		if (typeof value !== 'string') throw mismatch();
		const parts = value.split('.');
		if (parts.length !== 3) throw mismatch();
		return object(JSON.parse(text(decode(parts[1]!))));
	} catch {
		throw mismatch();
	}
}

/** Providers differ only in whether they write the trailing slash. */
function isIssuer(value: unknown, issuer: string): boolean {
	return typeof value === 'string' && value.replace(/\/$/u, '') === issuer;
}

function names(value: unknown, clientId: string): boolean {
	return Array.isArray(value) ? value.includes(clientId) : value === clientId;
}

function object(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw refused();
	return value as Record<string, unknown>;
}

async function sha256(value: string): Promise<string> {
	return encode(
		new Uint8Array(
			await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
		),
	);
}

function random(): string {
	return encode(crypto.getRandomValues(new Uint8Array(32)));
}

function text(bytes: Uint8Array): string {
	return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function decode(value: string): Uint8Array<ArrayBuffer> {
	if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw mismatch();
	return Uint8Array.from(
		atob(value.replaceAll('-', '+').replaceAll('_', '/')),
		(character) => character.charCodeAt(0),
	);
}

function encode(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/u, '');
}

function mismatch(): AccountSignInError {
	return new AccountSignInError('invalid', 'Sign-in could not be verified.');
}
function refused(): AccountSignInError {
	return new AccountSignInError(
		'invalid',
		'The sign-in service sent an answer Terminay cannot use.',
	);
}
function unavailable(): AccountSignInError {
	return new AccountSignInError(
		'unavailable',
		'The sign-in service could not be reached.',
	);
}
