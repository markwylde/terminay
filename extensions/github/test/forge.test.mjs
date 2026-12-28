import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { validateExtensionManifest, validateForgePage } from '@terminay/extension-api';
import { createCliTokenStore, createGitHubForgeSource, createGitHubProbe, RateLimitedError, searchString } from '../dist/index.js';

const GH = 'https://github.com';
const signal = new AbortController().signal;
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).terminay;
const viewer = { login: 'me', owners: ['me', 'acme'] };

function cli({ hosts = '', env = {}, gh = async () => undefined } = {}) {
	const runs = [];
	const store = createCliTokenStore({
		env,
		path: '/hosts.yml',
		readFile: async () => hosts,
		ghToken: async (host) => {
			runs.push(host);
			return gh(host);
		},
	});
	return { store, runs };
}

const credentials = (stored = {}) => ({
	token: async (origin) => stored[origin],
	reject: async () => {},
	onAvailable: () => ({ dispose() {} }),
});

/**
 * The fields of a GraphQL document that share a response name in one selection
 * set but differ in name or arguments. GitHub rejects such a document as a
 * whole (OverlappingFieldsCanBeMerged) and answers with errors and no data.
 * Inline fragments are checked together with the selection set they sit in,
 * which is stricter than GraphQL for fragments on different object types.
 */
function fieldConflicts(document) {
	const tokens = document.match(/\.\.\.|"(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_]*|-?\d+(?:\.\d+)?|[{}():$!,[\]=]/gu) ?? [];
	let at = tokens.indexOf('{');
	if (at < 0) throw new Error('document has no selection set');
	const conflicts = [];
	const unbalanced = () => {
		if (at >= tokens.length) throw new Error('document ends inside a selection set');
	};
	const balanced = (open, close) => {
		const start = at;
		let depth = 0;
		do {
			unbalanced();
			if (tokens[at] === open) depth += 1;
			else if (tokens[at] === close) depth -= 1;
			at += 1;
		} while (depth > 0);
		return tokens.slice(start, at).join(' ');
	};
	const selectionSet = (seen = new Map()) => {
		at += 1;
		for (;;) {
			unbalanced();
			if (tokens[at] === '}') break;
			if (tokens[at] === '...') {
				at += tokens[at + 1] === 'on' ? 3 : 1;
				if (tokens[at] !== '{') throw new Error('named fragment spreads are not supported');
				selectionSet(seen);
				continue;
			}
			let name = tokens[at++];
			const responseName = name;
			if (tokens[at] === ':') {
				name = tokens[at + 1];
				at += 2;
			}
			const args = tokens[at] === '(' ? balanced('(', ')') : '';
			if (tokens[at] === '{') selectionSet();
			const field = `${name}${args}`;
			const earlier = seen.get(responseName);
			if (earlier !== undefined && earlier !== field) conflicts.push(`${responseName}: ${earlier} vs ${field}`);
			seen.set(responseName, field);
		}
		at += 1;
	};
	selectionSet();
	return conflicts;
}

function graphqlFetch(answer) {
	const calls = [];
	const fetch = async (url, init) => {
		const body = JSON.parse(init.body);
		calls.push({ url, body, authorization: init.headers.authorization });
		const conflicts = fieldConflicts(body.query);
		if (conflicts.length > 0) {
			return {
				status: 200,
				ok: true,
				headers: { get: () => null },
				json: async () => ({ data: null, errors: conflicts.map((message) => ({ message: `Fields conflict: ${message}` })) }),
			};
		}
		const value = await answer(body, calls.length);
		const status = value?.status ?? 200;
		const headers = value?.headers ?? {};
		return {
			status,
			ok: status < 400,
			headers: { get: (name) => headers[name] ?? null },
			json: async () => value?.json ?? { data: value },
		};
	};
	return { fetch, calls };
}

const viewerAnswer = { viewer: { login: 'me', organizations: { nodes: [{ login: 'acme' }] } } };

function pull(number, extra = {}) {
	return {
		__typename: 'PullRequest',
		number,
		title: `PR ${number}`,
		url: `${GH}/acme/app/pull/${number}`,
		state: 'OPEN',
		createdAt: '2026-11-01T00:00:00Z',
		updatedAt: '2026-11-10T00:00:00Z',
		author: { login: 'octo' },
		labels: { nodes: [{ name: 'bug', color: 'D73A4A' }] },
		comments: { totalCount: 2 },
		repository: { name: 'app', owner: { login: 'acme' } },
		isDraft: false,
		merged: false,
		headRefName: 'feat',
		baseRefName: 'main',
		headRefOid: 'abc1234def',
		headRepository: { name: 'app', owner: { login: 'acme' } },
		commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { totalCount: 1, nodes: [{ __typename: 'CheckRun', name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: 'https://ci.example.com/1' }] } } } }] },
		...extra,
	};
}

test('the manifest declares the forge source with owners reach and its permission', () => {
	assert.equal(validateExtensionManifest(manifest).ok, true);
	assert.ok(manifest.permissions.includes('forge-source'));
	assert.deepEqual(manifest.contributes.forgeSources.map((source) => [source.id, source.allReach]), [['com.terminay.github/forge', 'owners']]);
});

// @covers built-in-extensions: GitHub forge queries
test('the search string per scope uses fixed qualifiers', () => {
	const pr = (scope, extra = {}) => searchString({ kind: 'pullRequest', scope, state: 'open', ...extra }, viewer);
	assert.equal(pr('reviewRequested'), 'is:pr archived:false is:open review-requested:@me sort:updated-desc');
	assert.equal(pr('authored', { state: 'merged' }), 'is:pr archived:false is:merged author:@me sort:updated-desc');
	assert.equal(pr('involved', { state: 'closed' }), 'is:pr archived:false is:closed is:unmerged involves:@me sort:updated-desc');
	assert.equal(pr('all'), 'is:pr archived:false is:open user:me user:acme sort:updated-desc');
	assert.equal(pr('all', { owners: ['acme', 'stranger'] }), 'is:pr archived:false is:open user:acme sort:updated-desc');
	assert.equal(pr('all', { owners: ['stranger'] }), undefined, 'All outside the account reach asks nothing');
	const issue = (scope) => searchString({ kind: 'issue', scope, state: 'all' }, viewer);
	assert.equal(issue('assigned'), 'is:issue archived:false assignee:@me sort:updated-desc');
	assert.equal(issue('mentioned'), 'is:issue archived:false mentions:@me sort:updated-desc');
	assert.equal(
		searchString({ kind: 'issue', scope: 'authored', state: 'open', repositories: [{ owner: 'acme', name: 'app' }] }, viewer),
		'is:issue archived:false is:open author:@me repo:acme/app sort:updated-desc',
	);
});

// @covers built-in-extensions: GitHub forge queries
test('text that looks like a qualifier stays one quoted phrase', () => {
	const q = searchString({ kind: 'issue', scope: 'assigned', state: 'open', text: 'repo:evil/x "is:closed" \\ crash' }, viewer);
	assert.equal(q, 'is:issue archived:false is:open assignee:@me "repo:evil/x is:closed crash" sort:updated-desc');
	assert.equal(q.match(/repo:/gu).length, 1);
});

// @covers built-in-extensions: Forge extensions discover every account
test('keychain-only hosts run gh at most once across accounts and queries', async () => {
	const { store, runs } = cli({ hosts: 'github.com:\n    user: me\n    git_protocol: ssh\n', gh: async () => 'keychain-token' });
	const { fetch, calls } = graphqlFetch((body) =>
		body.query.includes('viewer') ? viewerAnswer : { search: { issueCount: 1, pageInfo: { hasNextPage: false }, nodes: [pull(1)] } },
	);
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const accounts = await source.accounts(signal);
	assert.deepEqual(accounts.map((account) => [account.origin, account.login, account.credentialSource, account.owners]), [[GH, 'me', 'cli', ['me', 'acme']]]);
	await source.query({ kind: 'pullRequest', scope: 'all', state: 'open', origin: GH, pageSize: 50 }, signal);
	await source.accounts(signal);
	assert.equal(runs.length, 1);
	assert.ok(calls.every((call) => call.url === 'https://api.github.com/graphql' && call.authorization === 'bearer keychain-token'));
});

test('a page maps to valid summaries with checks, a cursor, and a total', async () => {
	const { store } = cli({ env: { GH_TOKEN: 'env' } });
	const { fetch, calls } = graphqlFetch((body) =>
		body.query.includes('viewer')
			? viewerAnswer
			: { search: { issueCount: 7, pageInfo: { hasNextPage: true, endCursor: 'Y3Vyc29y' }, nodes: [pull(1), pull(2, { isDraft: true }), { __typename: 'Issue' }] } },
	);
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const query = { kind: 'pullRequest', scope: 'reviewRequested', state: 'open', origin: GH, pageSize: 2 };
	const page = await source.query(query, signal);
	const checked = validateForgePage(page, query);
	assert.equal(checked.ok, true);
	assert.equal(checked.value.dropped, 0);
	assert.deepEqual(page.items.map((item) => [item.reference.number, item.state]), [[1, 'open'], [2, 'draft']]);
	assert.equal(page.items[0].pullRequest.checks.passed, 1);
	assert.equal(page.items[0].labels[0].color, 'd73a4a');
	assert.equal(page.nextCursor, 'Y3Vyc29y');
	assert.equal(page.totalCount, 7);
	const search = calls.find((call) => call.body.query.includes('search('));
	assert.equal(search.body.variables.first, 2);
	assert.equal((await source.accounts(signal))[0].credentialSource, 'environment');
});

test('a spent rate limit backs off until it resets', async () => {
	let now = 1_000_000;
	const { store } = cli({ env: { GH_TOKEN: 'env' } });
	const { fetch, calls } = graphqlFetch((body) =>
		body.query.includes('viewer') ? viewerAnswer : { status: 403, headers: { 'x-ratelimit-remaining': '0', 'retry-after': '30' } },
	);
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials(), now: () => now });
	const query = { kind: 'issue', scope: 'assigned', state: 'open', origin: GH, pageSize: 10 };
	await assert.rejects(source.query(query, signal), RateLimitedError);
	const before = calls.length;
	await assert.rejects(source.query(query, signal), RateLimitedError);
	assert.equal(calls.length, before, 'no request while the limit is spent');
	now += 31_000;
	await assert.rejects(source.query(query, signal), RateLimitedError);
	assert.equal(calls.length, before + 1);
});

test('detail reads the body and recent comments', async () => {
	const { store } = cli({ env: { GH_TOKEN: 'env' } });
	const { fetch } = graphqlFetch(() => ({
		repository: {
			issueOrPullRequest: {
				...pull(9),
				__typename: 'Issue',
				url: `${GH}/acme/app/issues/9`,
				body: 'Body',
				comments: { totalCount: 1 },
				recentComments: { nodes: [{ author: { login: 'c' }, createdAt: '2026-11-02T00:00:00Z', body: 'hi' }] },
			},
		},
	}));
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const detail = await source.detail({ kind: 'issue', origin: GH, owner: 'acme', name: 'app', number: 9 }, signal);
	assert.equal(detail.summary.comments, 1);
	assert.equal(detail.body, 'Body');
	assert.deepEqual(detail.comments, [{ author: 'c', createdAt: '2026-11-02T00:00:00Z', body: 'hi' }]);
});

test('the conflict check throws on a document it cannot finish reading', () => {
	assert.throws(() => fieldConflicts('{ a { b }'), /ends inside a selection set/u);
	assert.throws(() => fieldConflicts('{ a(x: 1 }'), /ends inside a selection set/u);
	assert.deepEqual(fieldConflicts('{ a b: a }'), []);
	assert.deepEqual(fieldConflicts('{ a(x: 1) a }'), ['a: a( x : 1 ) vs a']);
	assert.deepEqual(fieldConflicts('{ n { a(x: 1) ... on T { a } } }'), ['a: a( x : 1 ) vs a']);
	assert.deepEqual(fieldConflicts('{ n { ... { a(x: 1) } ... on T { a(x: 1) } } }'), []);
	assert.throws(() => fieldConflicts('{ n { ...Item } }'), /named fragment spreads/u);
});

test('detail asks GitHub a query it accepts, keeping the comment count and recent comments apart', async () => {
	const { store } = cli({ env: { GH_TOKEN: 'env' } });
	const { fetch, calls } = graphqlFetch(() => ({
		repository: {
			issueOrPullRequest: {
				...pull(7),
				comments: { totalCount: 14 },
				body: 'PR body',
				recentComments: { nodes: [{ author: { login: 'r' }, createdAt: '2026-11-03T00:00:00Z', body: 'looks good' }] },
			},
		},
	}));
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const detail = await source.detail({ kind: 'pullRequest', origin: GH, owner: 'acme', name: 'app', number: 7 }, signal);
	const { query } = calls.at(-1).body;
	assert.deepEqual(fieldConflicts(query), []);
	assert.match(query, /recentComments: comments\(last: 10\)/u);
	assert.equal(detail.summary.comments, 14);
	assert.equal(detail.body, 'PR body');
	assert.deepEqual(detail.comments, [{ author: 'r', createdAt: '2026-11-03T00:00:00Z', body: 'looks good' }]);
});

// @covers built-in-extensions: Forge extensions claim their own remotes
test('a GitHub Enterprise Server that could not be reached is not "not GitHub": the claim fails, and succeeds once the probe answers (#1070)', async () => {
	let now = 0;
	let up = false;
	const probe = createGitHubProbe({
		now: () => now,
		fetch: async () => {
			if (!up) throw new Error('connect ECONNREFUSED');
			return { status: 200, ok: true, headers: { get: (name) => (name === 'x-github-enterprise-version' ? '3.14' : null) }, json: async () => ({}) };
		},
	});
	const source = createGitHubForgeSource({ fetch: async () => { throw new Error('unused'); }, probe, cli: cli().store, credentials: credentials() });
	const remote = { name: 'origin', url: 'git@ghe.example.net:acme/app.git' };
	await assert.rejects(source.claim(remote, signal), /could not reach/);
	up = true;
	now += 44_999;
	await assert.rejects(source.claim(remote, signal), /could not reach/, 'the probe waits 45 seconds before asking again');
	now += 1;
	assert.deepEqual(await source.claim(remote, signal), { origin: 'https://ghe.example.net', owner: 'acme', name: 'app' });
});

// @covers built-in-extensions: Forge extensions claim their own remotes
test('claim recognises GitHub remotes only', async () => {
	const { store } = cli();
	const source = createGitHubForgeSource({ fetch: async () => { throw new Error('unused'); }, probe: { isGitHub: async (origin) => origin === GH }, cli: store, credentials: credentials() });
	assert.deepEqual(await source.claim({ name: 'origin', url: 'git@github.com:acme/app.git' }, signal), { origin: GH, owner: 'acme', name: 'app' });
	assert.equal(await source.claim({ name: 'other', url: 'git@git.example.net:acme/app.git' }, signal), null);
});

// @covers built-in-extensions: Forge extensions discover every account
test('the GH_HOST enterprise account is reported with its environment token, and no other host gets it (#754)', async () => {
	const { store } = cli({ env: { GH_ENTERPRISE_TOKEN: 'ghe-env', GH_HOST: 'ghe.internal' } });
	const { fetch, calls } = graphqlFetch(() => viewerAnswer);
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const accounts = await source.accounts(signal);
	assert.deepEqual(accounts.map((account) => [account.origin, account.credentialSource]), [['https://ghe.internal', 'environment']]);
	assert.ok(calls.every((call) => call.url === 'https://ghe.internal/api/graphql' && call.authorization === 'bearer ghe-env'));
	assert.equal(await store.token('https://evil.example'), undefined);
});

test('an account switched in gh is listed as the new account, not the old one (#755)', async () => {
	let hosts = 'github.com:\n    oauth_token: gho_old\n    user: old\n';
	const store = createCliTokenStore({
		env: {},
		path: '/hosts.yml',
		readFile: async () => hosts,
		ghToken: async () => undefined,
	});
	const { fetch } = graphqlFetch((body) => {
		if (!body.query.includes('viewer')) return {};
		const fresh = calls.at(-1).authorization === 'bearer gho_new';
		return { viewer: { login: fresh ? 'new' : 'old', organizations: { nodes: [{ login: fresh ? 'new-org' : 'old-org' }] } } };
	});
	const calls = [];
	const recording = async (url, init) => {
		calls.push({ authorization: init.headers.authorization });
		return fetch(url, init);
	};
	const source = createGitHubForgeSource({ fetch: recording, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	const listed = async () => (await source.accounts(signal)).map((account) => [account.login, account.owners]);
	assert.deepEqual(await listed(), [['old', ['old', 'old-org']]]);
	const viewerCalls = () => calls.length;
	const before = viewerCalls();
	assert.deepEqual(await listed(), [['old', ['old', 'old-org']]]);
	assert.equal(viewerCalls(), before, 'the same token reuses the viewer');
	hosts = 'github.com:\n    oauth_token: gho_new\n    user: new\n';
	assert.deepEqual(await listed(), [['new', ['new', 'new-org']]]);
});

test('a gh login made after startup is listed on the next account lookup, as Check again does (#755)', async () => {
	let hosts = null;
	const store = createCliTokenStore({
		env: {},
		path: '/hosts.yml',
		readFile: async () => {
			if (hosts === null) throw new Error('ENOENT');
			return hosts;
		},
		ghToken: async () => undefined,
	});
	const { fetch } = graphqlFetch(() => viewerAnswer);
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
	assert.deepEqual(await source.accounts(signal), []);
	hosts = 'github.com:\n    oauth_token: gho_later\n    user: me\n';
	assert.deepEqual((await source.accounts(signal)).map((account) => [account.origin, account.login]), [[GH, 'me']]);
});

// @covers forge-sources: Forge accounts
test('an origin that cannot be reached keeps its account, so its list fails instead of vanishing (#1469)', async () => {
	const broken = async () => {
		throw new Error('connect ECONNREFUSED');
	};
	const answered500 = graphqlFetch(() => ({ status: 500 })).fetch;
	for (const [fetch, reason] of [[broken, /ECONNREFUSED/], [answered500, /answered 500/]]) {
		const { store } = cli({ env: { GH_TOKEN: 'env' } });
		const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials() });
		const accounts = await source.accounts(signal);
		assert.deepEqual(accounts.map((account) => [account.origin, account.login, account.state, account.owners]), [[GH, 'unknown', 'ready', []]]);
		await assert.rejects(source.query({ kind: 'issue', scope: 'assigned', state: 'open', origin: GH, pageSize: 10 }, signal), reason);
	}
});

// @covers forge-sources: Forge accounts
test('a server that never answers is still listed within the account limit (#1469)', { timeout: 5_000 }, async () => {
	const fetch = (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
	const { store } = cli({ env: { GH_TOKEN: 'env' } });
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials(), accountTimeoutMs: 20 });
	const alive = setTimeout(() => {}, 4_000);
	try {
		assert.deepEqual((await source.accounts(signal)).map((account) => [account.origin, account.login]), [[GH, 'unknown']]);
	} finally {
		clearTimeout(alive);
	}
});

// @covers forge-sources: Forge accounts
test('one server that never answers does not hold back the other, and a known login survives an outage (#1469)', { timeout: 5_000 }, async () => {
	const answering = graphqlFetch(() => viewerAnswer).fetch;
	let down = false;
	const fetch = (url, init) =>
		url.startsWith('https://api.github.com') && !down
			? answering(url, init)
			: new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
	const { store } = cli({ env: { GH_TOKEN: 'env', GH_ENTERPRISE_TOKEN: 'ghe', GH_HOST: 'ghe.internal' } });
	const source = createGitHubForgeSource({ fetch, probe: { isGitHub: async () => true }, cli: store, credentials: credentials(), accountTimeoutMs: 20 });
	const alive = setTimeout(() => {}, 4_000);
	const listed = async () => (await source.accounts(signal)).map((account) => [account.origin, account.login]).sort();
	try {
		const expected = [['https://ghe.internal', 'unknown'], [GH, 'me']];
		assert.deepEqual(await listed(), expected);
		down = true;
		assert.deepEqual(await listed(), expected);
	} finally {
		clearTimeout(alive);
	}
});
