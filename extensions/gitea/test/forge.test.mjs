import assert from 'node:assert/strict';
import test from 'node:test';
import { validateExtensionManifest, validateForgePage } from '@terminay/extension-api';
import { readFile } from 'node:fs/promises';
import { createGiteaForgeSource, createGiteaProbe, createTeaTokenStore, searchStreams } from '../dist/index.js';

const A = 'https://git.example.net';
const B = 'https://git.other.org';
const signal = new AbortController().signal;

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).terminay;

function tea(text) {
	return createTeaTokenStore({ path: '/tea.yml', readFile: async () => text });
}

function credentials(stored = {}) {
	const rejected = [];
	return {
		rejected,
		token: async (origin) => stored[origin],
		reject: async (origin) => {
			rejected.push(origin);
		},
		onAvailable: () => ({ dispose() {} }),
	};
}

function issue(number, updated, extra = {}) {
	return {
		number,
		title: `Item ${number}`,
		html_url: `${A}/acme/app/issues/${number}`,
		state: 'open',
		comments: 0,
		created_at: '2026-11-01T00:00:00Z',
		updated_at: updated,
		user: { login: 'octo' },
		labels: [{ name: 'bug', color: 'd73a4a' }],
		repository: { full_name: 'acme/app', name: 'app', owner: 'acme' },
		...extra,
	};
}

/** Route Gitea API paths to answers, recording each request. */
function fakeFetch(routes) {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url, authorization: init?.headers?.authorization });
		const { pathname, search } = new URL(url);
		const key = `${pathname.replace(/^\/api\/v1/u, '')}${search}`;
		for (const [pattern, answer] of routes) {
			if (typeof pattern === 'string' ? key === pattern : pattern.test(key)) {
				const value = typeof answer === 'function' ? answer(key, url) : answer;
				// `{ status }` or `{ body, total }` describes a response; anything else is its JSON.
				const wrapped = value !== null && typeof value === 'object' && !Array.isArray(value) && ('status' in value || 'total' in value);
				const status = wrapped ? (value.status ?? 200) : 200;
				return {
					status,
					ok: status < 400,
					headers: { get: (name) => (name === 'x-total-count' && wrapped ? (value.total ?? null) : null) },
					json: async () => (wrapped ? value.body : value),
				};
			}
		}
		return { status: 404, ok: false, headers: { get: () => null }, json: async () => ({}) };
	};
	return { fetch, calls };
}

const probe = { isGitea: async (origin) => origin === A || origin === B };

test('the manifest declares the forge source with readable reach and its permission', () => {
	assert.equal(validateExtensionManifest(manifest).ok, true);
	assert.ok(manifest.permissions.includes('forge-source'));
	assert.deepEqual(manifest.contributes.forgeSources.map((source) => [source.id, source.allReach]), [
		['com.terminay.gitea/forge', 'readable'],
	]);
});

// @covers built-in-extensions: Forge extensions discover every account
// @covers forge-sources: Forge accounts
test('two tea logins on two origins give two accounts; two on one origin give one', async () => {
	const config = `logins:\n  - name: a\n    url: ${A}\n    token: ta\n    user: me\n  - name: a2\n    url: ${A}/\n    token: ta2\n  - name: b\n    url: ${B}\n    token: tb\n`;
	const { fetch, calls } = fakeFetch([
		['/user', (_key, url) => ({ login: url.startsWith(A) ? 'me' : 'you' })],
		['/user/orgs?limit=50', [{ username: 'acme' }]],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials() });
	const accounts = await source.accounts(signal);
	assert.deepEqual(accounts.map((account) => [account.origin, account.login, account.credentialSource, account.owners]), [
		[A, 'me', 'cli-config', ['me', 'acme']],
		[B, 'you', 'cli-config', ['you', 'acme']],
	]);
	assert.ok(calls.filter((call) => call.url.startsWith(A)).every((call) => call.authorization === 'token ta'));
});

test('a 401 marks the account rejected and stops offering that token', async () => {
	const config = `logins:\n  - url: ${A}\n    token: bad\n    user: me\n`;
	const { fetch } = fakeFetch([['/user', { status: 401 }]]);
	const store = tea(config);
	const source = createGiteaForgeSource({ fetch, probe, tea: store, credentials: credentials() });
	const accounts = await source.accounts(signal);
	assert.deepEqual(accounts.map((account) => [account.login, account.state]), [['me', 'rejected']]);
	assert.equal(await store.token(A), undefined);
});

test('a signed-in origin seen through a claim becomes an account', async () => {
	const { fetch } = fakeFetch([['/user', { login: 'me' }], ['/user/orgs?limit=50', []]]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(''), credentials: credentials({ [A]: 'stored' }) });
	assert.deepEqual(await source.claim({ name: 'origin', url: 'ssh://git@git.example.net:4222/acme/app.git' }, signal), { origin: A, owner: 'acme', name: 'app' });
	assert.equal(await source.claim({ name: 'gh', url: 'git@github.com:acme/app.git' }, signal), null);
	const accounts = await source.accounts(signal);
	assert.deepEqual(accounts.map((account) => [account.origin, account.credentialSource]), [[A, 'sign-in']]);
});

// @covers built-in-extensions: Forge extensions claim their own remotes
test('a Gitea that could not be reached is not "not Gitea": the claim fails, and succeeds once the probe answers (#1070)', async () => {
	let now = 0;
	let up = false;
	const probe = createGiteaProbe({
		now: () => now,
		fetch: async () => {
			if (!up) throw new Error('connect ECONNREFUSED');
			return { status: 200, ok: true, json: async () => ({ version: '1.22.0' }) };
		},
	});
	const source = createGiteaForgeSource({ fetch: async () => { throw new Error('unused'); }, probe, tea: tea(''), credentials: credentials() });
	const remote = { name: 'origin', url: 'ssh://git@git.example.net:4222/acme/app.git' };
	await assert.rejects(source.claim(remote, signal), /could not reach/);
	up = true;
	now += 44_999;
	await assert.rejects(source.claim(remote, signal), /could not reach/, 'the probe waits 45 seconds before asking again');
	now += 1;
	assert.deepEqual(await source.claim(remote, signal), { origin: A, owner: 'acme', name: 'app' });
});

// @covers built-in-extensions: Gitea forge queries
test('each scope and state maps to the right search request', () => {
	const shape = (query) => searchStreams({ kind: 'pullRequest', state: 'open', ...query }).map((params) => params.toString());
	assert.deepEqual(shape({ scope: 'reviewRequested' }), ['type=pulls&state=open&review_requested=true']);
	assert.deepEqual(shape({ scope: 'authored', state: 'merged' }), ['type=pulls&state=closed&created=true']);
	assert.deepEqual(shape({ scope: 'all', owners: ['acme'] }), ['type=pulls&state=open&owner=acme']);
	assert.deepEqual(shape({ scope: 'involved' }).length, 4);
	assert.deepEqual(searchStreams({ kind: 'issue', scope: 'mentioned', state: 'all' }).map(String), ['type=issues&state=all&mentioned=true']);
	assert.deepEqual(searchStreams({ kind: 'issue', scope: 'assigned', state: 'closed', repositories: [{ owner: 'acme', name: 'app' }], text: 'crash' }).map(String), [
		'type=issues&state=closed&owner=acme&q=crash&assigned=true',
	]);
});

// @covers built-in-extensions: Gitea forge queries
test('Involved merges four requests, and its second page repeats nothing', async () => {
	// Created: 1, 3; assigned: 1, 2; mentioned: 4; review requested: none.
	const pages = {
		created: [issue(1, '2026-11-10T05:00:00Z'), issue(3, '2026-11-10T03:00:00Z')],
		assigned: [issue(1, '2026-11-10T05:00:00Z'), issue(2, '2026-11-10T04:00:00Z')],
		mentioned: [issue(4, '2026-11-10T02:00:00Z')],
		review_requested: [],
	};
	const { fetch } = fakeFetch([
		[/^\/repos\/issues\/search\?/u, (key) => {
			const params = new URLSearchParams(key.split('?')[1]);
			const flag = ['created', 'assigned', 'mentioned', 'review_requested'].find((name) => params.get(name) === 'true');
			const limit = Number(params.get('limit'));
			const page = Number(params.get('page'));
			return pages[flag].slice((page - 1) * limit, page * limit);
		}],
		[/^\/repos\/acme\/app\/issues\/\d+\/comments/u, []],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(`logins:\n  - url: ${A}\n    token: t\n`), credentials: credentials() });
	const query = { kind: 'issue', scope: 'involved', state: 'open', origin: A, pageSize: 2 };
	const seen = [];
	let cursor;
	for (let round = 0; round < 5; round += 1) {
		const page = await source.query({ ...query, ...(cursor === undefined ? {} : { cursor }) }, signal);
		assert.equal(validateForgePage(page, query).value.dropped, 0);
		seen.push(...page.items.map((item) => item.reference.number));
		cursor = page.nextCursor;
		if (cursor === undefined) break;
	}
	assert.deepEqual(seen, [1, 2, 3, 4]);
});

// @covers built-in-extensions: Gitea forge queries
test('merged narrows closed pull requests and may give a short page that continues', async () => {
	const merged = issue(7, '2026-11-10T02:00:00Z', { state: 'closed', pull_request: { merged: true }, html_url: `${A}/acme/app/pulls/7` });
	const closed = issue(8, '2026-11-10T03:00:00Z', { state: 'closed', pull_request: { merged: false }, html_url: `${A}/acme/app/pulls/8` });
	const { fetch } = fakeFetch([
		[/^\/repos\/issues\/search\?/u, () => ({ body: [merged, closed], total: '2' })],
		[/^\/repos\/acme\/app\/pulls\/\d+$/u, (key) => ({ number: Number(key.split('/').at(-1)), head: { ref: 'feat', sha: 'abc1234def', repo: { name: 'app', owner: { login: 'acme' } } }, base: { ref: 'main' } })],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(`logins:\n  - url: ${A}\n    token: t\n`), credentials: credentials() });
	const query = { kind: 'pullRequest', scope: 'authored', state: 'merged', origin: A, pageSize: 1 };
	const first = await source.query(query, signal);
	assert.deepEqual(first.items, [], 'the newer item was closed unmerged');
	assert.ok(first.nextCursor, 'a page the merged filter emptied still continues');
	assert.equal(first.totalCount, undefined, 'a filtered page has no honest total');
	const page = await source.query({ ...query, cursor: first.nextCursor }, signal);
	assert.deepEqual(page.items.map((item) => [item.reference.number, item.state]), [[7, 'merged']]);
	assert.equal(page.items[0].pullRequest.headBranch, 'feat');
});

test('an open pull request carries its head, base, and combined status', async () => {
	const pull = issue(5, '2026-11-10T00:00:00Z', { pull_request: { merged: false }, html_url: `${A}/acme/app/pulls/5` });
	const { fetch } = fakeFetch([
		[/^\/repos\/issues\/search\?/u, () => ({ body: [pull], total: '1' })],
		['/repos/acme/app/pulls/5', { number: 5, head: { ref: 'change/13', sha: 'deadbeef', repo: { name: 'app', owner: { login: 'forker' } } }, base: { ref: 'main' } }],
		['/repos/acme/app/commits/deadbeef/status?limit=100', { statuses: [{ context: 'ci', status: 'success', target_url: '/acme/app/actions/runs/1' }] }],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(`logins:\n  - url: ${A}\n    token: t\n`), credentials: credentials() });
	const query = { kind: 'pullRequest', scope: 'all', state: 'open', origin: A, pageSize: 50 };
	const page = await source.query(query, signal);
	assert.equal(validateForgePage(page, query).value.dropped, 0);
	assert.equal(page.totalCount, 1);
	const facts = page.items[0].pullRequest;
	assert.deepEqual([facts.headBranch, facts.baseBranch, facts.headOwner, facts.checks.passed], ['change/13', 'main', 'forker', 1]);
	assert.equal(facts.checks.items[0].url, `${A}/acme/app/actions/runs/1`);
});

// @covers built-in-extensions: Gitea forge queries
test('a pull request whose status request fails keeps its branches and has no checks (#1472)', async () => {
	const pull = (number) => issue(number, '2026-11-10T00:00:00Z', { pull_request: { merged: false }, html_url: `${A}/acme/app/pulls/${number}` });
	const facts = (number, sha) => ({ number, head: { ref: `change/${number}`, sha, repo: { name: 'app', owner: { login: 'acme' } } }, base: { ref: 'main' } });
	const { fetch } = fakeFetch([
		[/^\/repos\/issues\/search\?/u, () => ({ body: [pull(30), pull(31)], total: '2' })],
		['/repos/acme/app/issues/30', pull(30)],
		['/repos/acme/app/pulls/30', facts(30, 'deadbeef')],
		['/repos/acme/app/pulls/31', facts(31, 'cafef00d')],
		['/repos/acme/app/commits/deadbeef/status?limit=100', { status: 500 }],
		['/repos/acme/app/commits/cafef00d/status?limit=100', { statuses: [{ context: 'ci', status: 'success' }] }],
	]);
	const source = signedIn(fetch);
	const query = { kind: 'pullRequest', scope: 'all', state: 'open', origin: A, pageSize: 50 };
	const page = await source.query(query, signal);
	assert.equal(validateForgePage(page, query).value.dropped, 0);
	assert.deepEqual(
		page.items.map((item) => [item.reference.number, item.pullRequest.headBranch, item.pullRequest.baseBranch, item.pullRequest.checks?.passed]),
		[[30, 'change/30', 'main', undefined], [31, 'change/31', 'main', 1]],
	);
	const detail = await source.detail({ kind: 'pullRequest', origin: A, owner: 'acme', name: 'app', number: 30 }, signal);
	assert.deepEqual([detail.summary.pullRequest.headBranch, detail.summary.pullRequest.checks], ['change/30', undefined]);
});

// @covers built-in-extensions: Gitea forge queries
test('status requests that never answer are all given up within the forge call limit (#1472)', async () => {
	// Enough that waiting them out 6 at a time would outlast the call.
	const numbers = Array.from({ length: 20 }, (_, index) => index + 1);
	const pulls = numbers.map((number) => issue(number, '2026-11-10T00:00:00Z', { pull_request: { merged: false }, html_url: `${A}/acme/app/pulls/${number}` }));
	const { fetch } = fakeFetch([
		[/^\/repos\/issues\/search\?/u, () => ({ body: pulls, total: '20' })],
		[/^\/repos\/acme\/app\/pulls\/\d+$/u, { head: { ref: 'change', sha: 'deadbeef' }, base: { ref: 'main' } }],
	]);
	const source = signedIn((url, init) =>
		url.includes('/status?')
			? new Promise((_resolve, reject) => {
					if (init.signal.aborted) reject(init.signal.reason);
					init.signal.addEventListener('abort', () => reject(init.signal.reason));
				})
			: fetch(url, init),
	);
	const controller = new AbortController();
	let timer;
	// Terminay cancels a forge call after 15 seconds.
	const limit = new Promise((resolve) => {
		timer = setTimeout(resolve, 12_000, undefined);
	});
	const query = { kind: 'pullRequest', scope: 'all', state: 'open', origin: A, pageSize: 50 };
	try {
		const page = await Promise.race([source.query(query, controller.signal), limit]);
		assert.ok(page !== undefined, 'the list answered within the forge call limit');
		assert.equal(validateForgePage(page, query).value.dropped, 0);
		assert.deepEqual(
			page.items.map((item) => [item.pullRequest.headBranch, item.pullRequest.baseBranch, item.pullRequest.checks]),
			numbers.map(() => ['change', 'main', undefined]),
		);
	} finally {
		clearTimeout(timer);
		controller.abort();
	}
});

test('detail reads the body and the ten most recent comments, oldest first', async () => {
	const comments = Array.from({ length: 10 }, (_, index) => ({ user: { login: 'c' }, created_at: `2026-11-0${(index % 9) + 1}T00:00:00Z`, body: `comment ${index + 11}` }));
	const { fetch, calls } = fakeFetch([
		['/repos/acme/app/issues/3', issue(3, '2026-11-10T00:00:00Z', { body: 'The body', comments: 20 })],
		['/repos/acme/app/issues/3/comments?limit=10&page=2', comments],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(`logins:\n  - url: ${A}\n    token: t\n`), credentials: credentials() });
	const detail = await source.detail({ kind: 'issue', origin: A, owner: 'acme', name: 'app', number: 3 }, signal);
	assert.equal(detail.body, 'The body');
	assert.equal(detail.comments.length, 10);
	assert.equal(detail.comments[0].body, 'comment 11');
	assert.ok(calls.every((call) => call.url.startsWith(`${A}/api/v1/`)));
});

/**
 * A search that behaves as Gitea's does: newest created first whatever was
 * updated since, filtered by `since`/`before` on the update time, with the
 * total in `X-Total-Count`.
 */
function giteaSearch(items, { maxItems = 50 } = {}) {
	return fakeFetch([
		[/^\/repos\/issues\/search\?/u, (key) => {
			const params = new URLSearchParams(key.split('?')[1]);
			const since = params.has('since') ? Date.parse(params.get('since')) : -Infinity;
			const before = params.has('before') ? Date.parse(params.get('before')) : Infinity;
			const found = items
				.filter((item) => Date.parse(item.updated_at) >= since && Date.parse(item.updated_at) <= before)
				.sort((left, right) => right.number - left.number);
			const limit = Math.min(maxItems, Number(params.get('limit')));
			const page = Number(params.get('page'));
			return { body: found.slice((page - 1) * limit, page * limit), total: String(found.length) };
		}],
	]);
}

async function readAllPages(source, query) {
	const pages = [];
	let cursor;
	do {
		const page = await source.query({ ...query, ...(cursor === undefined ? {} : { cursor }) }, signal);
		assert.equal(validateForgePage(page, query).value.dropped, 0);
		pages.push(page.items.map((item) => item.reference.number));
		cursor = page.nextCursor;
		assert.ok(pages.length < 200, 'paging ends');
	} while (cursor !== undefined);
	return pages;
}

const signedIn = (fetch) => createGiteaForgeSource({ fetch, probe, tea: tea(`logins:\n  - url: ${A}\n    token: t\n`), credentials: credentials() });

// @covers built-in-extensions: Gitea forge queries
test('an old item updated today is on the first page, though Gitea lists by creation (#1468)', async () => {
	// #1 is the oldest and was updated last; the rest were last updated as they were created.
	const items = Array.from({ length: 30 }, (_, index) =>
		issue(index + 1, index === 0 ? '2026-12-22T00:00:00Z' : new Date(Date.UTC(2026, 10, 1, index)).toISOString()));
	const source = signedIn(giteaSearch(items).fetch);
	const pages = await readAllPages(source, { kind: 'issue', scope: 'all', state: 'open', origin: A, pageSize: 20 });
	assert.deepEqual(pages.flat(), [1, ...Array.from({ length: 29 }, (_, index) => 30 - index)]);
});

const HOUR = 3_600_000;
const EPOCH = Date.UTC(2026, 10, 1);
const at = (hours) => new Date(EPOCH + hours * HOUR).toISOString();

/** Numbers in the order pages should give them: update time, then number. */
const newestFirst = (items) =>
	[...items].sort((left, right) => Date.parse(right.updated_at) - Date.parse(left.updated_at) || left.number - right.number).map((item) => item.number);

const everyIssue = { kind: 'issue', scope: 'all', state: 'open', origin: A, pageSize: 50 };

// @covers built-in-extensions: Gitea forge queries
test('more matches than are read at once all arrive, in update order, once each', async () => {
	// Update order unrelated to creation order, spread over about two months.
	const items = Array.from({ length: 1_300 }, (_, index) => issue(index + 1, at((index * 7_919) % 1_300)));
	const search = giteaSearch(items);
	const source = signedIn(search.fetch);
	const first = await source.query(everyIssue, signal);
	assert.equal(first.totalCount, 1_300);
	const second = await source.query({ ...everyIssue, cursor: first.nextCursor }, signal);
	assert.equal(second.totalCount, 1_300, 'the total is the whole list, not what is left');
	assert.ok(first.nextCursor.length <= 1_024);
	search.calls.length = 0;
	assert.deepEqual((await readAllPages(source, everyIssue)).flat(), newestFirst(items));
	assert.ok(search.calls.some((call) => call.url.includes('since=')), 'older pages are reached by window');
});

// @covers built-in-extensions: Gitea forge queries
test('a large Involved list stays in update order across its four searches', async () => {
	const all = Array.from({ length: 900 }, (_, index) => issue(index + 1, at((index * 7_919) % 900)));
	// Created is large enough to be windowed; the others are small and overlap it.
	const sets = {
		created: all.slice(0, 700),
		assigned: all.slice(650, 900),
		mentioned: all.slice(0, 30),
		review_requested: [],
	};
	const searches = Object.fromEntries(Object.entries(sets).map(([flag, items]) => [flag, giteaSearch(items).fetch]));
	const fetch = (url, init) => searches[Object.keys(sets).find((flag) => new URL(url).searchParams.get(flag) === 'true')](url, init);
	const pages = await readAllPages(signedIn(fetch), { ...everyIssue, scope: 'involved' });
	assert.deepEqual(pages.flat(), newestFirst(all));
});

// @covers built-in-extensions: Gitea forge queries
test('more items in one second than a page holds are passed, on small and large lists', async () => {
	for (const older of [10, 700]) {
		const items = [
			...Array.from({ length: 120 }, (_, index) => issue(index + 1, at(5_000))),
			...Array.from({ length: older }, (_, index) => issue(index + 121, at(index))),
		];
		const pages = await readAllPages(signedIn(giteaSearch(items).fetch), { ...everyIssue, pageSize: 20 });
		assert.deepEqual(pages.flat(), newestFirst(items));
	}
});

// @covers built-in-extensions: Gitea forge queries
test('an item updated between pages is not returned twice', async () => {
	const items = Array.from({ length: 6 }, (_, index) => issue(index + 1, at(index)));
	const source = signedIn(giteaSearch(items).fetch);
	const query = { ...everyIssue, pageSize: 3 };
	const first = await source.query(query, signal);
	items[5] = issue(6, at(100));
	const second = await source.query({ ...query, cursor: first.nextCursor }, signal);
	assert.deepEqual([...first.items, ...second.items].map((item) => item.reference.number), [6, 5, 4, 3, 2, 1]);
	assert.equal(second.nextCursor, undefined);
});

// @covers built-in-extensions: Gitea forge queries
test('update times order as instants, and a server with smaller pages is read to the end', async () => {
	const offsets = [issue(1, '2026-11-10T11:00:00+02:00'), issue(2, '2026-11-10T09:30:00Z'), issue(3, '2026-11-10T03:00:00-07:00')];
	const source = signedIn(giteaSearch(offsets).fetch);
	assert.deepEqual((await readAllPages(source, everyIssue)).flat(), [3, 2, 1]);
	const many = Array.from({ length: 95 }, (_, index) => issue(index + 1, at((index * 31) % 95)));
	const capped = signedIn(giteaSearch(many, { maxItems: 20 }).fetch);
	assert.deepEqual((await readAllPages(capped, everyIssue)).flat(), newestFirst(many));
});

// @covers built-in-extensions: Gitea forge queries
test('more items in one second than are read at once are all listed', async () => {
	const items = [
		...Array.from({ length: 600 }, (_, index) => issue(index + 1, at(5_000))),
		...Array.from({ length: 10 }, (_, index) => issue(index + 601, at(index))),
	];
	const pages = await readAllPages(signedIn(giteaSearch(items).fetch), everyIssue);
	assert.deepEqual(pages.flat(), newestFirst(items));
});

// @covers built-in-extensions: Gitea forge queries
test('an item Terminay cannot place does not cost the items beside it', async () => {
	const items = [
		issue(1, at(10)),
		issue(2, at(10), { number: 'two' }),
		issue(3, at(10)),
		issue(4, at(9), { repository: { full_name: `acme/${'x'.repeat(2_000)}` } }),
		issue(5, 'never'),
		issue(6, at(8)),
	];
	const { fetch } = fakeFetch([[/^\/repos\/issues\/search\?/u, () => ({ body: items, total: String(items.length) })]]);
	const pages = await readAllPages(signedIn(fetch), { ...everyIssue, pageSize: 1 });
	assert.deepEqual(pages.flat(), [1, 3, 6]);
});

// @covers built-in-extensions: Gitea forge queries
test('without a total, a server with smaller pages is still read to the end', async () => {
	const items = Array.from({ length: 95 }, (_, index) => issue(index + 1, at(index)));
	for (const total of [null, '']) {
		const { fetch } = fakeFetch([[/^\/repos\/issues\/search\?/u, (key) => {
			const page = Number(new URLSearchParams(key.split('?')[1]).get('page'));
			return { body: items.slice((page - 1) * 20, page * 20), total };
		}]]);
		assert.deepEqual((await readAllPages(signedIn(fetch), everyIssue)).flat(), newestFirst(items));
	}
});

// @covers built-in-extensions: Gitea forge queries
test('an item closed while the matches are being read does not hide another', async () => {
	const items = Array.from({ length: 120 }, (_, index) => issue(index + 1, at(index)));
	const open = [...items];
	const search = giteaSearch(open);
	let closed = false;
	const fetch = async (url, init) => {
		const answer = await search.fetch(url, init);
		if (!closed && new URL(url).searchParams.get('page') === '1') {
			closed = true;
			open.pop();
		}
		return answer;
	};
	const pages = await readAllPages(signedIn(fetch), everyIssue);
	const listed = new Set(pages.flat());
	assert.ok(open.every((item) => listed.has(item.number)), 'every item still open is listed');
});

// @covers forge-sources: Forge accounts
test('an origin that cannot be reached keeps its account, so its list fails instead of vanishing (#1469)', async () => {
	const config = `logins:\n  - url: ${A}\n    token: ta\n    user: me\n  - url: ${B}\n    token: tb\n`;
	const broken = () => {
		throw new Error('connect ECONNREFUSED');
	};
	for (const [answer, reason] of [[broken, /ECONNREFUSED/], [() => ({ status: 500 }), /answered 500/]]) {
		const { fetch } = fakeFetch([[/./u, answer]]);
		const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials() });
		const accounts = await source.accounts(signal);
		assert.deepEqual(
			accounts.map((account) => [account.origin, account.login, account.state, account.owners]),
			[
				[A, 'me', 'ready', []],
				[B, 'unknown', 'ready', []],
			],
		);
		await assert.rejects(source.query({ kind: 'issue', scope: 'assigned', state: 'open', origin: A, pageSize: 10 }, signal), reason);
	}
});

// @covers forge-sources: Forge accounts
test('an origin that stops answering keeps its last known login and owners (#1469)', async () => {
	const config = `logins:\n  - url: ${A}\n    token: ta\n`;
	let up = true;
	const { fetch } = fakeFetch([
		['/user', () => (up ? { login: 'me' } : { status: 502 })],
		['/user/orgs?limit=50', () => (up ? [{ username: 'acme' }] : { status: 502 })],
	]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials() });
	const before = await source.accounts(signal);
	up = false;
	assert.deepEqual(await source.accounts(signal), before);
});

// @covers forge-sources: Forge accounts
test('a server that never answers does not hold back the other accounts (#1469)', { timeout: 5_000 }, async () => {
	const config = `logins:\n  - url: ${A}\n    token: ta\n    user: me\n  - url: ${B}\n    token: tb\n`;
	const answering = fakeFetch([['/user', { login: 'you' }], ['/user/orgs?limit=50', []]]).fetch;
	const fetch = (url, init) =>
		url.startsWith(B) ? answering(url, init) : new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials(), accountTimeoutMs: 20 });
	const alive = setTimeout(() => {}, 4_000);
	try {
		assert.deepEqual((await source.accounts(signal)).map((account) => [account.origin, account.login]), [[A, 'me'], [B, 'you']]);
	} finally {
		clearTimeout(alive);
	}
});

// @covers forge-sources: Forge accounts
test('a rejected login is not carried over to the next credential of an unreachable origin (#1469)', async () => {
	const config = `logins:\n  - url: ${A}\n    token: old\n    user: tea-user\n`;
	let answer = { login: 'alice' };
	const { fetch } = fakeFetch([['/user', () => answer], ['/user/orgs?limit=50', []], [/^\/repos\/issues\/search/u, { status: 401 }]]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials({ [A]: 'new' }) });
	await source.accounts(signal);
	await assert.rejects(source.query({ kind: 'issue', scope: 'assigned', state: 'open', origin: A, pageSize: 10 }, signal), /refused/);
	answer = { status: 500 };
	assert.deepEqual(
		(await source.accounts(signal)).map((account) => [account.login, account.credentialSource, account.owners]),
		[['unknown', 'sign-in', []]],
	);
});

// @covers forge-sources: Forge accounts
test('a tea user name the host would refuse does not cost the account list (#1469)', async () => {
	const config = `logins:\n  - url: ${A}\n    token: ta\n    user: Ada Lovelace\n`;
	const { fetch } = fakeFetch([['/user', { status: 500 }]]);
	const source = createGiteaForgeSource({ fetch, probe, tea: tea(config), credentials: credentials() });
	assert.deepEqual((await source.accounts(signal)).map((account) => account.login), ['unknown']);
});
