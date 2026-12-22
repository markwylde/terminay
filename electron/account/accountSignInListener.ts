import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Where the system browser returns after a sign-in (ADR-0230). It listens on
 * 127.0.0.1 only, for one result, and serves a page whose one job is to hand
 * its own address back: the account key arrives after `#`, which a browser
 * never sends to a server.
 */

export const ACCOUNT_CALLBACK_PATH = '/account/callback';
/** What the provider has registered. Any port is accepted in its place. */
export const ACCOUNT_REGISTERED_REDIRECT = `http://127.0.0.1${ACCOUNT_CALLBACK_PATH}`;
export const ACCOUNT_SIGN_IN_TIMEOUT_MS = 5 * 60_000;
const MAX_BODY_BYTES = 64 * 1024;

export class AccountSignInCancelledError extends Error {
	readonly reason: 'cancelled' | 'timeout';
	constructor(reason: 'cancelled' | 'timeout') {
		super(
			reason === 'timeout'
				? 'Sign-in was not finished in time.'
				: 'Sign-in was cancelled.',
		);
		this.name = 'AccountSignInCancelledError';
		this.reason = reason;
	}
}

export type AccountSignInListener = Readonly<{
	redirectUri: string;
	/** Until this is called nothing is accepted. */
	expect: (state: string) => void;
	/** The full address the browser was sent to, with its fragment. */
	returned: Promise<string>;
	close: () => void;
}>;

export async function listenForAccountSignIn(
	options: Readonly<{ signal?: AbortSignal; timeoutMs?: number }> = {},
): Promise<AccountSignInListener> {
	options.signal?.throwIfAborted();
	const once = randomBytes(32).toString('base64url');
	let expected: string | undefined;
	let settled = false;
	let resolve!: (url: string) => void;
	let reject!: (error: Error) => void;
	const returned = new Promise<string>((done, fail) => {
		resolve = done;
		reject = fail;
	});
	// The caller may stop before it waits for this.
	returned.catch(() => undefined);

	const server = createServer((request, response) => {
		void answer(request, response).catch(() => {
			if (!response.headersSent) refuse(response, 400);
			else response.destroy();
		});
	});
	server.maxConnections = 16;
	server.requestTimeout = 10_000;
	await new Promise<void>((done, fail) => {
		server.once('error', fail);
		server.listen(0, '127.0.0.1', () => {
			server.off('error', fail);
			done();
		});
	});
	server.on('error', () => undefined);
	const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const redirectUri = `${origin}${ACCOUNT_CALLBACK_PATH}`;

	const stop = () => {
		clearTimeout(timer);
		options.signal?.removeEventListener('abort', cancel);
		server.close();
		server.closeIdleConnections();
	};
	const fail = (reason: 'cancelled' | 'timeout') => {
		if (settled) return;
		settled = true;
		stop();
		server.closeAllConnections();
		reject(new AccountSignInCancelledError(reason));
	};
	const cancel = () => fail('cancelled');
	const timer = setTimeout(
		() => fail('timeout'),
		options.timeoutMs ?? ACCOUNT_SIGN_IN_TIMEOUT_MS,
	);
	timer.unref?.();
	options.signal?.addEventListener('abort', cancel, { once: true });
	if (options.signal?.aborted) cancel();

	const forThisSignIn = (url: URL) =>
		expected !== undefined &&
		url.searchParams.getAll('state').length === 1 &&
		same(url.searchParams.get('state') ?? '', expected);

	async function answer(
		request: IncomingMessage,
		response: ServerResponse,
	): Promise<void> {
		// Another name for this address, as a rebound DNS name would send, or
		// another site's page, is refused before anything else is looked at.
		// A browser may send `null` for the provider's redirect here. That page
		// load still needs this sign-in's state, and gives nothing away.
		const { host, origin: from } = request.headers;
		if (
			host !== origin.slice('http://'.length) ||
			(from !== undefined &&
				from !== origin &&
				!(from === 'null' && request.method === 'GET'))
		)
			return refuse(response, 403);
		const url = new URL(request.url ?? '/', origin);
		if (url.pathname !== ACCOUNT_CALLBACK_PATH || settled)
			return refuse(response, 404);
		if (request.method === 'GET') {
			if (!forThisSignIn(url)) return refuse(response, 400);
			const { html, policy } = returnPage(once);
			response.writeHead(200, {
				...HEADERS,
				'content-security-policy': policy,
				'content-type': 'text/html; charset=utf-8',
			});
			response.end(html);
			return;
		}
		if (request.method !== 'POST') return refuse(response, 405);
		if (
			request.headers.origin !== origin ||
			request.headers['content-type'] !== 'application/json'
		)
			return refuse(response, 403);
		const body = JSON.parse(await readBody(request)) as Record<string, unknown>;
		if (
			typeof body?.once !== 'string' ||
			!same(body.once, once) ||
			typeof body.url !== 'string'
		)
			return refuse(response, 403);
		const result = new URL(body.url);
		if (
			result.origin !== origin ||
			result.pathname !== ACCOUNT_CALLBACK_PATH ||
			!forThisSignIn(result)
		)
			return refuse(response, 400);
		if (settled) return refuse(response, 404);
		settled = true;
		response.writeHead(204, HEADERS);
		response.end();
		stop();
		resolve(result.href);
	}

	return Object.freeze({
		redirectUri,
		expect: (state: string) => {
			expected = state;
		},
		returned,
		close: cancel,
	});
}

const HEADERS = Object.freeze({
	'cache-control': 'no-store',
	connection: 'close',
	'cross-origin-opener-policy': 'same-origin',
	'cross-origin-resource-policy': 'same-origin',
	'referrer-policy': 'no-referrer',
	'x-content-type-options': 'nosniff',
	'x-frame-options': 'DENY',
});

function refuse(response: ServerResponse, status: number): void {
	response.writeHead(status, {
		...HEADERS,
		'content-security-policy': "default-src 'none'",
		'content-type': 'text/plain; charset=utf-8',
	});
	response.end(status === 404 ? 'Not found' : 'Refused');
}

/** The address is cleared before anything is sent, so neither the code nor the
 * encrypted key stays in the tab's history. */
function returnPage(once: string): { html: string; policy: string } {
	const script = `const url=location.href;history.replaceState(null,'',location.pathname);const say=(text)=>{document.getElementById('status').textContent=text};fetch(location.pathname,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({once:${JSON.stringify(once)},url})}).then((answer)=>say(answer.ok?'Return to Terminay to continue. You can close this tab.':'Terminay did not accept this sign-in. Close this tab and try again.')).catch(()=>say('Terminay is no longer waiting for this sign-in. Close this tab and try again.'));`;
	const digest = createHash('sha256').update(script).digest('base64');
	return {
		policy: `default-src 'none'; script-src 'sha256-${digest}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
		html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Terminay</title></head><body><p id="status" role="status">Returning to Terminay…</p><script>${script}</script></body></html>`,
	};
}

async function readBody(request: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request as AsyncIterable<Buffer>) {
		size += chunk.length;
		if (size > MAX_BODY_BYTES) throw new Error('The request is too large.');
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString('utf8');
}

function same(left: string, right: string): boolean {
	const a = createHash('sha256').update(left).digest();
	const b = createHash('sha256').update(right).digest();
	return timingSafeEqual(a, b);
}
