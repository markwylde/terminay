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

// @covers daemon-cli: The GitHub token goes only to GitHub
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

// @covers daemon-cli: The GitHub token goes only to GitHub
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

// @covers daemon-cli: The GitHub token goes only to GitHub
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
		process.nextTick(() => {
			if (opts.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
			else done(null, '127.0.0.1', 4);
		});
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

test('github.com gets the token and the asset host it redirects to does not', async () => {
	await withToken(() =>
		withGithubOnLoopback(async () => {
			const asset = await recordingFixture((_req, res) => {
				res.writeHead(200, { 'content-length': 2 });
				res.end('ok');
			});
			const assetUrl = asset.origin.replace('127.0.0.1', 'localhost');
			const github = await recordingFixture((req, res) => {
				if (req.url === '/release') {
					// A relative redirect stays on github.com but is still a redirect.
					res.writeHead(302, { location: '/download' });
				} else {
					res.writeHead(302, { location: `${assetUrl}/asset.tar.gz` });
				}
				res.end();
			});
			const port = new URL(github.origin).port;
			try {
				const response = await request(`https://github.com:${port}/release`);
				assert.equal(response.status, 200);
				assert.deepEqual(github.seen, [`Bearer ${TOKEN}`, undefined]);
				assert.deepEqual(asset.seen, [undefined]);
			} finally {
				await github.close();
				await asset.close();
			}
		}),
	);
});

test('api.github.com gets the token on a first request', async () => {
	await withToken(() =>
		withGithubOnLoopback(async () => {
			const api = await recordingFixture((_req, res) => {
				res.writeHead(200, { 'content-length': 2 });
				res.end('{}');
			});
			try {
				const port = new URL(api.origin).port;
				await request(`https://api.github.com:${port}/repos/x/y`);
				assert.deepEqual(api.seen, [`Bearer ${TOKEN}`]);
			} finally {
				await api.close();
			}
		}),
	);
});

test('credentials in a URL never become an authorization header', async () => {
	await withToken(async () => {
		const target = await recordingFixture((_req, res) => {
			res.writeHead(200, { 'content-length': 2 });
			res.end('ok');
		});
		const port = new URL(target.origin).port;
		const origin = await recordingFixture((_req, res) => {
			res.writeHead(302, {
				location: `https://foo:bar@127.0.0.1:${port}/next`,
			});
			res.end();
		});
		try {
			// A look-alike whose host is not github.com, and a redirect carrying
			// its own userinfo.
			const first = await openStream(`https://github.com@127.0.0.1:${port}/x`);
			first.resume();
			const followed = await openStream(`${origin.origin}/start`);
			followed.resume();
			assert.deepEqual(target.seen, [undefined, undefined]);
			assert.deepEqual(origin.seen, [undefined]);
		} finally {
			await origin.close();
			await target.close();
		}
	});
});

test('a malformed redirect location rejects instead of throwing', async () => {
	const origin = await startHttpsFixture((_req, res) => {
		res.writeHead(302, { location: 'https://[::1' });
		res.end();
	});
	try {
		await assert.rejects(() => request(`${origin.origin}/start`));
	} finally {
		await origin.close();
	}
});

test('caller headers other than a conditional byte range never reach the server', async () => {
	const seen = [];
	const fixture = await startHttpsFixture((req, res) => {
		seen.push({
			cookie: req.headers.cookie,
			proxy: req.headers['proxy-authorization'],
			range: req.headers.range,
			ifRange: req.headers['if-range'],
		});
		res.writeHead(200, { 'content-length': 2 });
		res.end('ok');
	});
	try {
		const response = await openStream(`${fixture.origin}/x`, '*/*', undefined, {
			cookie: 'session=1',
			'proxy-authorization': 'Basic x',
			range: 'bytes=1-',
			'if-range': '"tag"',
		});
		response.resume();
		assert.deepEqual(seen, [
			{
				cookie: undefined,
				proxy: undefined,
				range: 'bytes=1-',
				ifRange: '"tag"',
			},
		]);
	} finally {
		await fixture.close();
	}
});

// @covers daemon-cli: Download resume
test('a resumed request keeps its range across a redirect and the token stays with GitHub', async () => {
	await withToken(() =>
		withGithubOnLoopback(async () => {
			const seen = [];
			const target = await startHttpsFixture((req, res) => {
				seen.push({
					hop: 'asset host',
					range: req.headers.range,
					ifRange: req.headers['if-range'],
					authorization: req.headers.authorization,
				});
				res.writeHead(200, { 'content-length': 2 });
				res.end('ok');
			});
			const github = await startHttpsFixture((req, res) => {
				seen.push({
					hop: 'github.com',
					range: req.headers.range,
					ifRange: req.headers['if-range'],
					authorization: req.headers.authorization,
				});
				res.writeHead(302, { location: `${target.origin}/asset` });
				res.end();
			});
			try {
				const port = new URL(github.origin).port;
				const response = await openStream(
					`https://github.com:${port}/release/asset`,
					'*/*',
					undefined,
					{ range: 'bytes=10-', 'if-range': '"build-a"' },
				);
				response.resume();
				assert.deepEqual(seen, [
					{
						hop: 'github.com',
						range: 'bytes=10-',
						ifRange: '"build-a"',
						authorization: `Bearer ${TOKEN}`,
					},
					{
						hop: 'asset host',
						range: 'bytes=10-',
						ifRange: '"build-a"',
						authorization: undefined,
					},
				]);
			} finally {
				await github.close();
				await target.close();
			}
		}),
	);
});
