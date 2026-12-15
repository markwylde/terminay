import type { IncomingMessage } from 'node:http';
import { get, type RequestOptions } from 'node:https';

/**
 * The CLI talks to GitHub and the hosts GitHub redirects to (plus nodejs.org
 * for a source build's runtime) over TLS and reads bounded documents.
 * `node:https` covers that without a client library, which keeps the
 * dependency an operator runs as root down to the QR renderer.
 */

const USER_AGENT = 'terminay-cli';
const MAX_REDIRECTS = 5;
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

/** Sentinel for `openStream`: return the redirect itself rather than follow it. */
export const NO_REDIRECT = -1;

export interface HttpResponse {
	readonly status: number;
	readonly headers: Readonly<Record<string, string | string[] | undefined>>;
	readonly body: string;
}

/** The only hosts `GITHUB_TOKEN` is meant for. */
const GITHUB_TOKEN_HOSTS: ReadonlySet<string> = new Set([
	'api.github.com',
	'github.com',
]);

/** The only caller-supplied headers a request carries. */
const FORWARDED_HEADERS: ReadonlySet<string> = new Set(['range', 'if-range']);

/**
 * The authorization value for a request, or undefined when it must go without.
 *
 * An authenticated request lifts the anonymous rate limit that an `npx`
 * install on a busy network can otherwise hit, but the token is a GitHub
 * credential: it goes only to GitHub's own hosts, and never on a hop reached by
 * a redirect, whose target the answering server chose.
 */
export function githubTokenFor(
	url: URL,
	redirected: boolean,
): string | undefined {
	if (redirected) return undefined;
	if (url.protocol !== 'https:') return undefined;
	if (!GITHUB_TOKEN_HOSTS.has(url.hostname)) return undefined;
	const token = process.env.GITHUB_TOKEN;
	if (typeof token !== 'string' || token.length === 0) return undefined;
	return `Bearer ${token}`;
}

function headers(
	url: URL,
	accept: string,
	redirected: boolean,
	extraHeaders: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
	const value: Record<string, string> = { 'user-agent': USER_AGENT, accept };
	// A caller may ask for a byte range, conditional on the entity tag it
	// recorded, and nothing else, so no credential of
	// its own (authorization, cookie, …) can follow a redirect: the only
	// authorization this client sends is the one `githubTokenFor` allows.
	for (const [name, header] of Object.entries(extraHeaders ?? {}))
		if (FORWARDED_HEADERS.has(name.toLowerCase()))
			value[name.toLowerCase()] = header;
	const authorization = githubTokenFor(url, redirected);
	if (authorization !== undefined) value.authorization = authorization;
	return value;
}

export function openStream(
	url: string,
	accept = '*/*',
	redirectsLeft: number = MAX_REDIRECTS,
	extraHeaders?: Readonly<Record<string, string>>,
): Promise<IncomingMessage> {
	return openHop(url, accept, redirectsLeft, extraHeaders, false);
}

function openHop(
	url: string,
	accept: string,
	redirectsLeft: number,
	extraHeaders: Readonly<Record<string, string>> | undefined,
	redirected: boolean,
): Promise<IncomingMessage> {
	return new Promise((resolve, reject) => {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch (error) {
			reject(error);
			return;
		}
		if (parsed.protocol !== 'https:') {
			reject(new Error(`refusing a non-HTTPS download: ${url}`));
			return;
		}
		// Credentials in a URL would become an `authorization: Basic` header,
		// so they are dropped: no request carries authorization of its own.
		parsed.username = '';
		parsed.password = '';
		const options: RequestOptions = {
			headers: headers(parsed, accept, redirected, extraHeaders),
		};
		const request = get(parsed, options, (response) => {
			const status = response.statusCode ?? 0;
			const location = response.headers.location;
			if (status >= 300 && status < 400 && typeof location === 'string') {
				// A caller passing NO_REDIRECT wants the hop itself, not its target.
				if (redirectsLeft === NO_REDIRECT) {
					resolve(response);
					return;
				}
				response.resume();
				if (redirectsLeft <= 0) {
					reject(new Error(`too many redirects fetching ${url}`));
					return;
				}
				// A redirect to a signed asset host must not carry the GitHub
				// token onward, so the next hop is marked as redirected.
				let next: string;
				try {
					next = new URL(location, parsed).toString();
				} catch (error) {
					reject(error);
					return;
				}
				resolve(openHop(next, accept, redirectsLeft - 1, extraHeaders, true));
				return;
			}
			resolve(response);
		});
		request.setTimeout(REQUEST_TIMEOUT_MS, () =>
			request.destroy(new Error(`timed out fetching ${url}`)),
		);
		request.on('error', reject);
	});
}

export async function request(
	url: string,
	accept = '*/*',
	followRedirects = true,
): Promise<HttpResponse> {
	// A caller that needs to read where a redirect points — `releases/latest`
	// names the newest tag only in its Location — asks not to be followed.
	const response = await openStream(
		url,
		accept,
		followRedirects ? MAX_REDIRECTS : NO_REDIRECT,
	);
	const chunks: Buffer[] = [];
	let total = 0;
	for await (const chunk of response) {
		total += (chunk as Buffer).length;
		if (total > MAX_DOCUMENT_BYTES) {
			response.destroy();
			throw new Error(
				`response from ${url} is larger than the ${MAX_DOCUMENT_BYTES}-byte limit`,
			);
		}
		chunks.push(chunk as Buffer);
	}
	return Object.freeze({
		status: response.statusCode ?? 0,
		headers: response.headers,
		body: Buffer.concat(chunks).toString('utf8'),
	});
}

export async function requestJson(url: string): Promise<unknown> {
	const response = await request(url, 'application/vnd.github+json');
	if (response.status !== 200)
		throw new Error(`GitHub returned ${response.status} for ${url}`);
	try {
		return JSON.parse(response.body);
	} catch {
		throw new Error(`GitHub returned an unreadable document for ${url}`);
	}
}
