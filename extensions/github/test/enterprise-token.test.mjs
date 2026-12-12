import assert from 'node:assert/strict';
import test from 'node:test';
import {
	createCliTokenStore,
	createGitHubInsightRuntime,
	createGitHubProbe,
} from '../dist/index.js';

const settle = () => new Promise((resolve) => setImmediate(resolve));
async function flush() {
	for (let index = 0; index < 20; index += 1) await settle();
}

function response(status, body, headers = {}) {
	return {
		status,
		ok: status >= 200 && status < 300,
		headers: { get: (name) => headers[name.toLowerCase()] ?? null },
		json: async () => body,
	};
}

const HOSTS_YML = `github.com:
    oauth_token: gho_dotcom
    user: octocat
ghe.example.com:
    user: octocat
`;

function store(env, text = HOSTS_YML) {
	return createCliTokenStore({
		env,
		path: '/hosts.yml',
		readFile: async () => {
			if (text === null) throw new Error('ENOENT');
			return text;
		},
		ghToken: async () => undefined,
	});
}

/**
 * Open a repository whose origin is a host the user never configured, which
 * claims to be GitHub Enterprise Server, while GH_ENTERPRISE_TOKEN is set.
 * Returns every request the host received.
 */
async function openRepositoryOn(remoteUrl, env, text = HOSTS_YML) {
	const requests = [];
	const fetch = async (url, init = {}) => {
		requests.push({ url, authorization: init.headers?.authorization });
		if (url.endsWith('/api/v3/meta'))
			return response(401, {}, { 'x-github-enterprise-version': '3.14.0' });
		return response(401, { message: 'Bad credentials' });
	};
	const cli = store(env, text);
	const runtime = createGitHubInsightRuntime({
		fetch,
		probe: createGitHubProbe({ fetch }),
		cli,
	});
	const controller = new AbortController();
	runtime.start({
		contexts: [
			{
				id: 'ctx-1',
				repositoryRoot: '/repo',
				remotes: [{ name: 'origin', url: remoteUrl }],
				worktrees: [
					{
						id: 'wt-main',
						path: '/repo',
						branch: 'main',
						upstream: { remote: 'origin', branch: 'main' },
						head: '1',
					},
				],
			},
		],
		signal: controller.signal,
		onContextsChanged: () => ({ dispose() {} }),
		publisher: { publish() {}, requestSignIn() {} },
		credentials: {
			token: async () => undefined,
			reject: async () => {},
			onAvailable: () => ({ dispose() {} }),
		},
	});
	await flush();
	controller.abort();
	cli.dispose();
	return requests;
}

// @covers built-in-extensions: GitHub enterprise environment tokens go only to configured hosts
test('GH_ENTERPRISE_TOKEN is not sent to a host that only claims to be GitHub Enterprise (#754)', async () => {
	const requests = await openRepositoryOn(
		'https://evil.example/owner/repo.git',
		{ GH_ENTERPRISE_TOKEN: 'ghe_secret' },
	);
	const leaked = requests.filter(
		(request) => request.authorization?.includes('ghe_secret') === true,
	);
	assert.deepEqual(leaked, [], 'the enterprise token reached evil.example');
	// The attack path really ran: the host was probed and called GitHub.
	assert.ok(
		requests.some(({ url }) => url === 'https://evil.example/api/v3/meta'),
		'the probe never reached evil.example',
	);
});

// @covers built-in-extensions: GitHub enterprise environment tokens go only to configured hosts
test('the enterprise environment token is offered only to GH_HOST and hosts gh lists', async () => {
	const env = { GH_ENTERPRISE_TOKEN: 'ghe_secret' };
	assert.equal(await store(env).token('https://evil.example'), undefined);
	assert.equal(await store(env).token('https://ghe.example.com'), 'ghe_secret');
	assert.equal(
		await store({ ...env, GH_HOST: 'GHE.internal' }, null).token(
			'https://ghe.internal',
		),
		'ghe_secret',
	);
	assert.equal(
		await store({ ...env, GH_HOST: 'ghe.internal' }, null).token(
			'https://evil.example',
		),
		undefined,
	);
	assert.equal(
		await store(
			{ GITHUB_ENTERPRISE_TOKEN: 'ghe_legacy', GH_HOST: 'ghe.internal' },
			null,
		).token('https://ghe.internal'),
		'ghe_legacy',
	);
});

// @covers built-in-extensions: GitHub enterprise environment tokens go only to configured hosts
test('the enterprise token is not offered to a configured host on another port', async () => {
	const env = { GH_ENTERPRISE_TOKEN: 'ghe_secret', GH_HOST: 'ghe.internal' };
	assert.equal(
		await store(env, null).token('https://ghe.internal:8443'),
		undefined,
	);
	assert.equal(
		await store({ ...env, GH_HOST: 'ghe.internal:8443' }, null).token(
			'https://ghe.internal:8443',
		),
		'ghe_secret',
	);
	assert.equal(
		await store({ ...env, GH_HOST: 'ghe.internal:443' }, null).token(
			'https://ghe.internal',
		),
		'ghe_secret',
	);
});

test('a GH_HOST that is not a bare host, or is github.com, enables nothing', async () => {
	for (const GH_HOST of [
		'https://ghe.internal',
		'ghe.internal/',
		'user@ghe.internal',
		'ghe.internal:99999',
		'github.com',
		'',
	]) {
		const env = { GH_ENTERPRISE_TOKEN: 'ghe_secret', GH_HOST };
		const cli = store(env, null);
		assert.equal(await cli.token('https://ghe.internal'), undefined, GH_HOST);
		assert.equal(await cli.token('https://github.com'), undefined, GH_HOST);
		assert.deepEqual(await cli.origins(), [], GH_HOST);
	}
	assert.equal(
		await store(
			{ GH_ENTERPRISE_TOKEN: 'ghe_secret', GH_HOST: '  GHE.internal ' },
			null,
		).token('https://ghe.internal'),
		'ghe_secret',
	);
});

test('an unreadable hosts.yml leaves only GH_HOST eligible', async () => {
	const cli = store(
		{ GH_ENTERPRISE_TOKEN: 'ghe_secret', GH_HOST: 'ghe.internal' },
		null,
	);
	assert.equal(await cli.token('https://ghe.internal'), 'ghe_secret');
	assert.equal(await cli.token('https://ghe.example.com'), undefined);
	assert.equal(cli.sourceOf('https://ghe.internal'), 'environment');
});

test('the forge source sees the GH_HOST account only when an enterprise token is set', async () => {
	assert.deepEqual(
		(
			await store({
				GH_ENTERPRISE_TOKEN: 'ghe_secret',
				GH_HOST: 'ghe.internal',
			}).origins()
		).sort(),
		['https://ghe.example.com', 'https://ghe.internal', 'https://github.com'],
	);
	assert.deepEqual(
		(await store({ GH_HOST: 'ghe.internal' }).origins()).sort(),
		['https://ghe.example.com', 'https://github.com'],
	);
});

test('GH_TOKEN for github.com is unchanged', async () => {
	assert.equal(
		await store({ GH_TOKEN: 'gh_dotcom' }, null).token('https://github.com'),
		'gh_dotcom',
	);
});

test('a github.com origin on an explicit port never gets the enterprise token', async () => {
	const env = { GH_ENTERPRISE_TOKEN: 'ghe_secret' };
	// It may get github.com's own hosts.yml login, never the enterprise token.
	assert.notEqual(
		await store(env).token('https://github.com:443'),
		'ghe_secret',
	);
	assert.equal(
		await store(env, null).token('https://github.com:443'),
		undefined,
	);
	assert.equal(
		await store({ ...env, GH_HOST: 'github.com:8443' }, null).token(
			'https://github.com:8443',
		),
		undefined,
	);
});
