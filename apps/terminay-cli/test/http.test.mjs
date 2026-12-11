import assert from 'node:assert/strict';
import dns from 'node:dns';
import test from 'node:test';

import { githubTokenFor, openStream, request } from '../dist/http.js';
import { startHttpsFixture } from './https-fixture.mjs';

const TOKEN = 'ghp_issue1021_must_not_leak';

async function withToken(run) {
	const previous = process.env.GITHUB_TOKEN;
	process.env.GITHUB_TOKEN = TOKEN;
	try {
		await run();
	} finally {
		if (previous === undefined) delete process.env.GITHUB_TOKEN;
		else process.env.GITHUB_TOKEN = previous;
	}
}

/** Records the authorization header each request to the fixture carried. */
async function recordingFixture(handler) {
	const seen = [];
	const fixture = await startHttpsFixture((req, res) => {
		seen.push(req.headers.authorization);
		handler(req, res);
	});
	return { ...fixture, seen };
}

test('a redirect target never receives the GitHub token', async () => {
	await withToken(async () => {
		const target = await recordingFixture((_req, res) => {
			res.writeHead(200, { 'content-length': 2 });
			res.end('ok');
		});
		// A second host, as the release-asset CDN is to github.com.
		const targetUrl = target.origin.replace('127.0.0.1', 'localhost');
		const origin = await recordingFixture((_req, res) => {
			res.writeHead(302, { location: `${targetUrl}/asset.tar.gz` });
			res.end();
		});
		try {
			const response = await request(`${origin.origin}/download`);
			assert.equal(response.status, 200);
			assert.equal(target.seen.length, 1, 'the redirect was followed');
			assert.equal(
				target.seen[0],
				undefined,
				'the redirected hop carries no authorization header',
			);
		} finally {
			await origin.close();
			await target.close();
		}
	});
});

test('a host other than github.com never receives the GitHub token', async () => {
	await withToken(async () => {
		// Stands in for nodejs.org, which a source build downloads from.
		const other = await recordingFixture((_req, res) => {
			res.writeHead(200, { 'content-length': 2 });
			res.end('ok');
		});
		try {
			const response = await openStream(`${other.origin}/node.tar.xz`);
			response.resume();
			assert.equal(other.seen.length, 1);
			assert.equal(
				other.seen[0],
				undefined,
				'a non-GitHub host gets no authorization header',
			);
		} finally {
			await other.close();
		}
	});
});

test('the token goes to api.github.com and github.com on a first hop', async () => {
	await withToken(async () => {
		for (const url of [
			'https://api.github.com/repos/markwylde/terminay/releases/latest',
			'https://github.com/markwylde/terminay/releases/latest',
			'https://GitHub.com/markwylde/terminay',
			'https://github.com:443/markwylde/terminay',
		]) {
			assert.equal(githubTokenFor(new URL(url), false), `Bearer ${TOKEN}`, url);
		}
	});
});

test('the token never goes to another host or across a redirect', async () => {
	await withToken(async () => {
		for (const url of [
			'https://nodejs.org/dist/v22.0.0/node-v22.0.0-linux-x64.tar.xz',
			'https://objects.githubusercontent.com/release-asset',
			'https://release-assets.githubusercontent.com/asset',
			'https://evil.github.com/',
			'https://github.com.evil.example/',
			'https://api.github.com.evil.example/',
			'http://github.com/markwylde/terminay',
		]) {
			assert.equal(githubTokenFor(new URL(url), false), undefined, url);
		}
		assert.equal(
			githubTokenFor(new URL('https://github.com/markwylde/terminay'), true),
			undefined,
			'a redirected hop gets no token even on github.com',
		);
		assert.equal(
			githubTokenFor(new URL('https://api.github.com/'), true),
			undefined,
		);
	});
});

test('no token is sent when GITHUB_TOKEN is unset or empty', () => {
	const previous = process.env.GITHUB_TOKEN;
	try {
		delete process.env.GITHUB_TOKEN;
		assert.equal(
			githubTokenFor(new URL('https://api.github.com/'), false),
			undefined,
		);
		process.env.GITHUB_TOKEN = '';
		assert.equal(
			githubTokenFor(new URL('https://api.github.com/'), false),
			undefined,
		);
	} finally {
		if (previous === undefined) delete process.env.GITHUB_TOKEN;
		else process.env.GITHUB_TOKEN = previous;
	}
});

/**
 * Resolves GitHub's own host names to the local fixture for the duration of
 * `run`, so a first hop really goes to `github.com` and the redirect flag, not
 * the host allowlist, is what keeps the token off later hops.
 */
async function withGithubOnLoopback(run) {
	const original = dns.lookup;
	const local = new Set(['github.com', 'api.github.com']);
	dns.lookup = (hostname, options, callback) => {
		const done = typeof options === 'function' ? options : callback;
		const opts = typeof options === 'object' && options !== null ? options : {};
		if (!local.has(hostname)) return original(hostname, options, callback);
		if (opts.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
		else done(null, '127.0.0.1', 4);
	};
	try {
		await run();
	} finally {
		dns.lookup = original;
	}
}

test('a redirect chain through GitHub hosts carries the token on the first hop only', async () => {
	await withToken(() =>
		withGithubOnLoopback(async () => {
			const seen = [];
			let port;
			const fixture = await startHttpsFixture((req, res) => {
				seen.push({
					host: req.headers.host,
					path: req.url,
					authorization: req.headers.authorization,
					range: req.headers.range,
				});
				if (req.url === '/first') {
					res.writeHead(302, {
						location: `https://api.github.com:${port}/second`,
					});
					res.end();
				} else if (req.url === '/second') {
					res.writeHead(307, { location: `https://github.com:${port}/third` });
					res.end();
				} else {
					res.writeHead(200, { 'content-length': 2 });
					res.end('ok');
				}
			});
			port = new URL(fixture.origin).port;
			try {
				const response = await openStream(
					`https://github.com:${port}/first`,
					'*/*',
					undefined,
					{ range: 'bytes=0-1', Authorization: 'Bearer smuggled' },
				);
				response.resume();
				assert.deepEqual(
					seen.map((hop) => [hop.path, hop.authorization]),
					[
						['/first', `Bearer ${TOKEN}`],
						['/second', undefined],
						['/third', undefined],
					],
				);
				assert.ok(
					seen.every((hop) => hop.range === 'bytes=0-1'),
					'caller headers other than authorization still reach every hop',
				);
			} finally {
				await fixture.close();
			}
		}),
	);
});

test('a caller cannot add an authorization header to a non-GitHub request', async () => {
	await withToken(async () => {
		const other = await recordingFixture((_req, res) => {
			res.writeHead(200, { 'content-length': 2 });
			res.end('ok');
		});
		try {
			const response = await openStream(`${other.origin}/x`, '*/*', undefined, {
				authorization: 'Bearer smuggled',
			});
			response.resume();
			assert.deepEqual(other.seen, [undefined]);
		} finally {
			await other.close();
		}
	});
});
