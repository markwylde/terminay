import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const b64 = (value) => Buffer.from(value).toString('base64url');
const sha = (value) => createHash('sha256').update(value).digest('base64url');

/** A provider's compact ECDH-ES JWE, written independently of the client. */
async function encryptDelivery(zkPub, payload) {
	const { subtle } = webcrypto;
	const curve = { name: 'ECDH', namedCurve: 'P-256' };
	const recipient = await subtle.importKey(
		'jwk',
		JSON.parse(Buffer.from(zkPub, 'base64url')),
		curve,
		false,
		[],
	);
	const pair = await subtle.generateKey(curve, true, ['deriveBits']);
	const { x, y } = await subtle.exportKey('jwk', pair.publicKey);
	const shared = Buffer.from(
		await subtle.deriveBits({ name: 'ECDH', public: recipient }, pair.privateKey, 256),
	);
	const u32 = (n) => {
		const bytes = Buffer.alloc(4);
		bytes.writeUInt32BE(n);
		return bytes;
	};
	const secret = createHash('sha256')
		.update(Buffer.concat([u32(1), shared, u32(7), Buffer.from('A256GCM'), u32(0), u32(0), u32(256)]))
		.digest();
	const head = b64(
		JSON.stringify({ alg: 'ECDH-ES', enc: 'A256GCM', epk: { kty: 'EC', crv: 'P-256', x, y } }),
	);
	const iv = randomBytes(12);
	const key = await subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
	const sealed = Buffer.from(
		await subtle.encrypt(
			{ name: 'AES-GCM', iv, additionalData: Buffer.from(head) },
			key,
			Buffer.from(JSON.stringify(payload)),
		),
	);
	return [head, '', b64(iv), b64(sealed.subarray(0, -16)), b64(sealed.subarray(-16))].join('.');
}

/**
 * An identity provider and the account records store, answering one injected
 * `fetch`. `browser` is the person's browser: it signs in at once and returns
 * to the address it was given.
 */
export function createAccountService({ appServer, issuer = 'https://auth.example.com' }) {
	const service = {
		issuer,
		requests: [],
		offline: false,
		accountKey: randomBytes(32),
		subject: 'subject-1',
		config: { announce: true, clientId: 'terminay-test', issuer },
		metadata: {},
		/** Claims to change in the identity token. */
		claims: {},
		records: new Map(),
		revoked: [],
		refreshTokens: new Set(),
		accessTokens: new Set(),
		opened: [],
		/** Replace the answer to a request, or return undefined. */
		intercept: () => undefined,
	};
	const codes = new Map();
	const issue = () => {
		const tokens = {
			access_token: `access-${randomBytes(8).toString('hex')}`,
			refresh_token: `refresh-${randomBytes(8).toString('hex')}`,
			expires_in: 300,
		};
		service.accessTokens.add(tokens.access_token);
		service.refreshTokens.add(tokens.refresh_token);
		return tokens;
	};
	const store = (method, path, init) => {
		const headers = new Headers(init.headers);
		const token = /^Bearer (.+)$/u.exec(headers.get('authorization') ?? '')?.[1];
		if (!service.accessTokens.has(token)) return Response.json({ error: 'unauthorized' }, { status: 401 });
		if (path === '/api/account' && method === 'DELETE') {
			service.records.clear();
			return new Response(null, { status: 204 });
		}
		if (path === '/api/account/records' && method === 'GET')
			return Response.json({ records: [...service.records.values()] });
		const id = path.slice('/api/account/records/'.length);
		const held = service.records.get(id);
		if (method === 'GET')
			return held ? Response.json(held) : Response.json({ error: 'not_found' }, { status: 404 });
		const match = headers.get('if-match')?.slice(1, -1);
		if (method === 'PUT' && headers.get('if-none-match') === '*') {
			if (held) return Response.json({ error: 'revision_mismatch' }, { status: 412 });
		} else if (!held) return Response.json({ error: 'not_found' }, { status: 404 });
		else if (held.revision !== match) return Response.json({ error: 'revision_mismatch' }, { status: 412 });
		if (method === 'DELETE') {
			service.records.delete(id);
			return new Response(null, { status: 204 });
		}
		const revision = randomBytes(16).toString('base64url');
		service.records.set(id, { id, revision, ciphertext: JSON.parse(init.body).ciphertext });
		return Response.json({ id, revision }, { status: held ? 200 : 201 });
	};
	service.fetch = async (input, init = {}) => {
		const url = new URL(String(input));
		const method = init.method ?? 'GET';
		service.requests.push({ method, url: url.href, headers: Object.fromEntries(new Headers(init.headers)) });
		if (service.offline) throw new TypeError('fetch failed');
		const replaced = await service.intercept({ method, url, init });
		if (replaced !== undefined) return replaced;
		if (url.origin === appServer)
			return url.pathname === '/api/account/config'
				? Response.json(service.config)
				: store(method, url.pathname, init);
		if (url.origin !== issuer) throw new Error(`unexpected request to ${url.href}`);
		if (url.pathname === '/.well-known/openid-configuration')
			return Response.json({
				issuer,
				authorization_endpoint: `${issuer}/authorize`,
				token_endpoint: `${issuer}/token`,
				revocation_endpoint: `${issuer}/revoke`,
				...service.metadata,
			});
		const form = new URLSearchParams(init.body);
		if (url.pathname === '/revoke') {
			service.revoked.push(form.get('token'));
			return new Response(null, { status: 200 });
		}
		if (form.get('grant_type') === 'refresh_token') {
			// Rotates: each token is spent once.
			if (!service.refreshTokens.delete(form.get('refresh_token')))
				return Response.json({ error: 'invalid_grant' }, { status: 400 });
			return Response.json(issue());
		}
		const code = codes.get(form.get('code'));
		codes.delete(form.get('code'));
		if (code === undefined || sha(form.get('code_verifier')) !== code.challenge)
			return Response.json({ error: 'invalid_grant' }, { status: 400 });
		return Response.json({
			...issue(),
			id_token: `e30.${b64(JSON.stringify({ iss: issuer, sub: service.subject, aud: service.config.clientId, exp: Math.floor(Date.now() / 1000) + 300, name: 'Alex', ...service.claims }))}.x`,
			zk_key_hash: sha(code.jwe),
			zk_key_kind: 'client_app_key',
			zk_key_version: 'v2',
		});
	};
	/** Where the provider sends the browser for one authorization address. */
	service.authorize = async (address) => {
		service.opened.push(address);
		const query = new URL(address).searchParams;
		const seconds = Math.floor(Date.now() / 1000);
		const clientId = query.get('client_id');
		const jwe = await encryptDelivery(query.get('zk_pub'), {
			typ: 'DarkAuth-Client-Key',
			version: 'v2',
			key_kind: 'client_app_key',
			client_id: clientId,
			aud: clientId,
			sub: service.subject,
			state_hash: sha(query.get('state')),
			redirect_uri_hash: sha(query.get('redirect_uri')),
			iat: seconds,
			exp: seconds + 120,
			cak: b64(service.accountKey),
		});
		const code = randomBytes(8).toString('hex');
		codes.set(code, { challenge: query.get('code_challenge'), jwe });
		return `${query.get('redirect_uri')}?code=${code}&state=${query.get('state')}#darkauth_key_jwe=${jwe}`;
	};
	/** The page the listener serves, run as a browser would. */
	service.browser = async (address) => {
		await visitReturnPage(await service.authorize(address));
	};
	return service;
}

export async function visitReturnPage(returned) {
	const page = await fetch(returned.split('#')[0]);
	const html = await page.text();
	const once = /once:"([^"]+)"/u.exec(html)?.[1];
	const { origin, pathname } = new URL(returned);
	return fetch(`${origin}${pathname}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', origin },
		body: JSON.stringify({ once, url: returned }),
	});
}

/** Bundle Electron main modules so a plain Node test can import them. */
export async function importDesktopModules(entries) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-desktop-account-'));
	await build({
		banner: {
			js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
		},
		bundle: true,
		entryPoints: entries,
		format: 'esm',
		logLevel: 'silent',
		outdir: directory,
		outExtension: { '.js': '.mjs' },
		platform: 'node',
		splitting: true,
		target: 'node20',
	});
	const names = entries.map((entry) => entry.replace(/^electron\//u, '').replace(/\.ts$/u, '.mjs'));
	const common = entries.every((entry) => entry.startsWith('electron/account/')) ? 'account/' : '';
	const modules = await Promise.all(
		names.map((name) => import(pathToFileURL(join(directory, name.slice(common.length))).href)),
	);
	return { directory, modules, remove: () => rm(directory, { force: true, recursive: true }) };
}
