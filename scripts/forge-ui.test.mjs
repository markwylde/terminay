// Pull Requests and Issues views (ADR-0106), drawn to markup.
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.forge-ui-test-'));
process.on('exit', () => rmSync(testDirectory, { recursive: true, force: true }));

async function bundle(entryPoint, outputName) {
	const outputPath = join(testDirectory, outputName);
	await build({
		entryPoints: [entryPoint],
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react', 'react-dom'],
		loader: { '.css': 'empty' },
		alias: {
			'@terminay/client-core': './packages/client-core/src/index.ts',
			'@terminay/protocol': './packages/protocol/src/index.ts',
		},
		logLevel: 'silent',
	});
	return require(outputPath);
}

// The views are design-system parts, whose menus and choices need the design
// root above them: both come from one bundle so they share it.
const views = await bundle('scripts/fixtures/forge-views-entry.ts', 'views.cjs');
const viewHtml = (element) => html(h(views.DesignRoot, null, element));
// The settings are design-system parts, whose choices need the design root
// above them: both come from one bundle so they share it.
const settingsModule = await bundle('scripts/fixtures/forge-settings-entry.ts', 'settings.cjs');
const settingsHtml = (props) =>
	html(h(settingsModule.DesignRoot, null, h(settingsModule.ForgeSettingsView, props)));
const homeModule = await bundle('scripts/fixtures/forge-home-entry.ts', 'forge-home.cjs');
const separatorModule = await bundle('src/components/PaneEdgeSeparator.tsx', 'pane-edge-separator.cjs');
const { HomeView } = await bundle('src/workspace/HomeView.tsx', 'home-view.cjs');
const { FoldersColumn } = await bundle('src/components/folders/FoldersColumn.tsx', 'folders-column.cjs');

const h = React.createElement;
const html = (element) => renderToStaticMarkup(element);
const ORIGIN = 'https://git.example.net';
const NOW = Date.parse('2026-11-11T12:00:00Z');

function entry(number, extra = {}, repo = 'app', worktrees = []) {
	return {
		sourceId: 'com.terminay.gitea/forge',
		item: {
			reference: { kind: 'pullRequest', origin: ORIGIN, owner: 'acme', name: repo, number },
			title: `Pull request ${number}`,
			url: `${ORIGIN}/acme/${repo}/pulls/${number}`,
			state: 'open',
			author: 'octo',
			labels: [],
			comments: 0,
			createdAt: '2026-11-10T00:00:00Z',
			updatedAt: `2026-11-1${number % 10}T00:00:00Z`.slice(0, 20),
			pullRequest: { headBranch: `change/${number}`, baseBranch: 'main', headOwner: 'acme', headName: repo },
			...extra,
		},
		worktrees,
	};
}

const issue = (number, title = `Issue ${number}`) => ({
	...entry(number),
	item: {
		...entry(number).item,
		reference: { kind: 'issue', origin: ORIGIN, owner: 'acme', name: 'app', number },
		title,
		url: `${ORIGIN}/acme/app/issues/${number}`,
		pullRequest: undefined,
	},
});

const actions = {
	openWorktree() {},
	planWorktree: async () => ({ path: null, branchValid: true, branchExists: false, checkedOutAt: null }),
	openInWorktree: async () => ({ ok: true }),
	openExternal() {},
	openSettings() {},
};

function environment(overrides = {}) {
	return {
		projects: [
			{ projectId: 'forum', title: 'Forum' },
			{ projectId: 'review', title: 'Forum Review' },
		],
		claims: new Map([
			['forum', [{ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, owner: 'acme', name: 'app', kinds: ['pullRequest', 'issue'], projectTabs: true }]],
		]),
		launchers: [
			{ id: 'claude', label: 'Claude Code' },
			{ id: 'codex', label: 'Codex' },
		],
		canWrite: true,
		displayNames: new Map([['com.terminay.gitea/forge', 'Gitea']]),
		actions,
		...overrides,
	};
}

const listProps = (overrides = {}) => ({
	kind: 'pullRequest',
	preferences: { scope: 'reviewRequested', state: 'open', group: 'repo', view: 'list' },
	onPreferencesChange() {},
	items: [],
	sources: [],
	noAccounts: false,
	loading: false,
	settled: true,
	now: NOW,
	onSelect() {},
	onRefresh() {},
	onLoadMore() {},
	onOpenSettings() {},
	projectTitle: (id) => ({ forum: 'Forum', review: 'Forum Review' })[id],
	projectOrder: ['forum', 'review'],
	displayNames: new Map([['com.terminay.gitea/forge', 'Gitea']]),
	...overrides,
});

const giteaAccount = { sourceId: 'com.terminay.gitea/forge', origin: ORIGIN };
const githubAccount = { sourceId: 'com.terminay.github/forge', origin: 'https://github.com' };
const accountOption = (account, login, host, forge) => ({ account, login, host, forge, label: `${login} · ${host} (${forge})` });
const twoAccounts = [
	accountOption(giteaAccount, 'alice', new URL(ORIGIN).host, 'Gitea'),
	accountOption(githubAccount, 'alice', 'github.com', 'GitHub'),
];

// ── Home sidebar (6.1) ──────────────────────────────────────────────────

const homeView = (props = {}) =>
	html(
		h(HomeView, {
			currentSection: 'home',
			isActive: true,
			isSidebarVisible: true,
			onDismissSidebar() {},
			onOpenSection() {},
			onSidebarWidthCommit() {},
			sidebarWidth: 220,
			...props,
		}, h('div')),
	);

test('Home lists Pull requests and Issues after Recordings, with neutral counts', () => {
	const markup = homeView({
		sectionBadges: {
			pullRequests: { count: 2, label: '2 pull requests need your review', tone: 'neutral' },
			issues: { count: 4, label: '4 issues assigned to you', tone: 'neutral' },
			workflows: { count: 1, label: '1 workflow needs you' },
		},
	});
	const order = [...markup.matchAll(/data-terminay-home-section-tab="([a-zA-Z]+)"/gu)].map((match) => match[1]);
	assert.deepEqual(order, ['home', 'whatsNew', 'tabs', 'bots', 'automations', 'workflows', 'recordings', 'pullRequests', 'issues']);
	assert.match(markup, /class="home-sidebar__badge home-sidebar__badge--neutral"[^>]*data-terminay-home-section-badge="pullRequests">2</u);
	assert.match(markup, /data-terminay-home-section-badge="issues">4</u);
	assert.match(markup, /class="home-sidebar__badge"[^>]*data-terminay-home-section-badge="workflows"/u);
	assert.match(markup, /aria-label="Pull requests, 2 pull requests need your review"/u);
});

test('Home hides the sections it does not offer', () => {
	const markup = homeView({ hiddenSections: new Set(['pullRequests', 'issues']) });
	assert.doesNotMatch(markup, /data-terminay-home-section-tab="pullRequests"/u);
	assert.doesNotMatch(markup, /data-terminay-home-section-tab="issues"/u);
	const issuesOnly = homeView({ hiddenSections: new Set(['pullRequests']) });
	assert.match(issuesOnly, /data-terminay-home-section-tab="issues"/u);
	assert.doesNotMatch(issuesOnly, /data-terminay-home-section-tab="pullRequests"/u);
});

// ── The list (6.2, 6.8) ─────────────────────────────────────────────────

// @covers pull-requests-and-issues: Home Pull Requests section
test('the list groups by repository, marks the selected row, and chips worktrees with +N', () => {
	const markup = viewHtml(
		h(views.ForgeListPane, listProps({
			items: [
				entry(1, {}, 'app', [
					{ projectId: 'review', worktreeId: 'w2', branch: 'change/1' },
					{ projectId: 'forum', worktreeId: 'w1', branch: 'change/1' },
				]),
				entry(3, {}, 'site'),
				entry(2),
			],
			selectedKey: 'pullRequest\u0000https://git.example.net\u0000acme/app#2',
		})),
	);
	const groups = [...markup.matchAll(/data-forge-group="([^"]+)"/gu)].map((match) => match[1]);
	assert.deepEqual(groups, ['acme/site', 'acme/app']);
	assert.match(markup, /data-forge-row="2"[^>]*data-selected=""/u);
	assert.equal(markup.match(/aria-current="true"/gu)?.length, 1);
	assert.match(markup, /aria-current="true"[^>]*>Pull request 2</u);
	assert.match(markup, /data-forge-worktree-chip="true">.*Forum \+1</u);
	assert.match(markup, /data-forge-chip="scope:reviewRequested"/u);
});

// @covers pull-requests-and-issues: Home Pull Requests section
test('All carries the owners reach note; other scopes do not', () => {
	const note = 'GitHub: All covers repositories owned by your account and its organisations.';
	const all = viewHtml(h(views.ForgeListPane, listProps({ preferences: { scope: 'all', state: 'open', group: 'repo', view: 'list' }, ownersReachNote: note })));
	assert.match(all, /data-forge-owners-note="true">GitHub: All covers/u);
	const mine = viewHtml(h(views.ForgeListPane, listProps({ preferences: { scope: 'authored', state: 'open', group: 'repo', view: 'list' }, ownersReachNote: note })));
	assert.doesNotMatch(mine, /data-forge-owners-note/u);
});

// @covers pull-requests-and-issues: Empty, signed-out, and failure states
test('empty lists say why: no accounts, no matches, or a failed source', () => {
	const noAccounts = viewHtml(h(views.ForgeListPane, listProps({ noAccounts: true })));
	assert.match(noAccounts, /data-forge-empty="noAccounts"/u);
	assert.match(noAccounts, /No forge account is set up/u);
	assert.match(noAccounts, /Open Settings › Extensions/u);
	const none = viewHtml(h(views.ForgeListPane, listProps()));
	assert.match(none, /data-forge-empty="noMatches"/u);
	const failed = viewHtml(h(views.ForgeListPane, listProps({ sources: [{ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, state: 'failed', error: 'timeout' }] })));
	assert.match(failed, /data-forge-empty="failed"/u);
	assert.match(failed, /Gitea \(https:\/\/git\.example\.net\) could not be reached: timeout/u);
	assert.match(failed, />Retry</u);
});

// @covers pull-requests-and-issues: Empty, signed-out, and failure states
test('a phone list with nothing loaded says which forge could not be reached (#1469)', () => {
	const failed = viewHtml(
		h(views.ForgeCompactPage, {
			...listProps({ sources: [{ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, state: 'failed', error: 'timeout' }] }),
			counts: new Map(),
			repository: undefined,
			onRepository() {},
			accountOptions: [],
			account: null,
			onAccountChange() {},
			notes: null,
		}),
	);
	assert.match(failed, /Could not load pull requests/u);
	assert.match(failed, /Gitea \(https:\/\/git\.example\.net\) could not be reached: timeout/u);
	assert.match(failed, />Retry</u);
	assert.doesNotMatch(failed, /No pull requests here/u);
});

// @covers pull-requests-and-issues: Empty, signed-out, and failure states
test('a phone list with items still names a forge that could not be reached (#1469)', () => {
	const partial = viewHtml(
		h(views.ForgeCompactPage, {
			...listProps({ items: [entry(1)], sources: [{ sourceId: 'com.terminay.gitea/forge', origin: 'https://git.other.org', state: 'failed', error: 'timeout' }] }),
			counts: new Map(),
			repository: undefined,
			onRepository() {},
			accountOptions: [],
			account: null,
			onAccountChange() {},
			notes: null,
		}),
	);
	assert.match(partial, /data-forge-failure="true"/u);
	assert.match(partial, /Gitea \(https:\/\/git\.other\.org\) could not be reached: timeout/u);
	assert.match(partial, /Pull request 1/u);
});

// @covers pull-requests-and-issues: Empty, signed-out, and failure states
test('a partial failure still shows the items from the others', () => {
	const markup = viewHtml(
		h(views.ForgeListPane, listProps({
			items: [entry(1)],
			sources: [
				{ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, state: 'ok' },
				{ sourceId: 'com.terminay.github/forge', origin: 'https://github.com', state: 'failed', error: 'rate limited' },
			],
		})),
	);
	assert.match(markup, /data-forge-failure="true"/u);
	assert.match(markup, /data-forge-row="1"/u);
	assert.doesNotMatch(markup, /data-forge-empty/u);
});

// ── The collection frame (collection-pages-share-one-frame) ─────────────

// @covers collection-pages: Collection pages share one frame
// @covers collection-pages: Folding groups share one heading
test('the bar under the header holds the filters that are on, and the search only once opened', () => {
	const markup = viewHtml(h(views.ForgeListPane, listProps({ items: [entry(1), entry(2, {}, 'site')] })));
	assert.match(markup, /class="tds-card tds-coll-bar"[^>]*aria-label="Search and filter pull requests"/u);
	const bar = markup.slice(markup.indexOf('tds-coll-bar'), markup.indexOf('forge-list__body'));
	assert.doesNotMatch(bar, /type="search"/u, 'the search waits for the header\'s Search');
	assert.match(bar, /aria-label="Remove filter: Needs my review"[^>]*data-forge-chip="scope:reviewRequested"/u);
	assert.match(bar, /aria-label="Remove filter: Open"[^>]*data-forge-chip="state:open"/u);
	assert.match(bar, />Clear</u);
	// Opened, the search comes first.
	const open = viewHtml(h(views.ForgeListPane, listProps({ items: [entry(1)], searchOpen: true })));
	assert.match(open, /tds-coll-find[\s\S]*type="search"[^>]*aria-label="Filter pull requests"[^>]*data-forge-filter="true"/u);
	// With every filter off and the search closed, nothing is drawn.
	const quiet = viewHtml(h(views.ForgeListPane, listProps({ preferences: { scope: 'all', state: 'all', group: 'repo', view: 'list' } })));
	assert.doesNotMatch(quiet, /tds-coll-bar/u);
	assert.match(markup, /class="tds-group-head"[^>]*data-forge-group="acme\/app"/u);
	assert.match(markup, /data-forge-group="acme\/app"><button[^>]*aria-expanded="true"[\s\S]*?Repo<\/span>[\s\S]*?acme\/app<\/span><span class="tds-group-count">1</u);
	assert.doesNotMatch(markup, /forge-group__head/u);
});

// @covers collection-pages: Header actions in one order
// @covers collection-pages: Filter narrows, and shows what it narrowed
test('the header holds Search, Filter with how many are on, and Display', () => {
	const controls = (preferences, extra = {}) =>
		viewHtml(
			h(views.ForgeListControls, {
				kind: 'pullRequest',
				preferences,
				onPreferencesChange() {},
				searchOpen: false,
				onSearchToggle() {},
				...extra,
			}),
		);
	const markup = controls({ scope: 'reviewRequested', state: 'open', group: 'repo', view: 'list' });
	assert.match(markup, /data-forge-search-toggle="true" aria-label="Search"/u);
	assert.match(markup, /data-forge-filter-menu="true"[\s\S]*?Filter<span class="tds-filter-on">2<\/span>/u);
	assert.match(markup, /data-forge-display="true"[\s\S]*?Display/u);
	const none = controls({ scope: 'all', state: 'all', group: 'repo', view: 'list' });
	assert.doesNotMatch(none, /tds-filter-on/u);
});

// @covers collection-pages: Filter narrows, and shows what it narrowed
test('Scope, State and Account each hold one choice, and none is All', () => {
	const changes = [];
	const accounts = [];
	const preferences = { scope: 'reviewRequested', state: 'open', group: 'repo', account: null, view: 'list' };
	const groups = views.forgeFilterGroups({
		kind: 'pullRequest',
		preferences,
		onPreferencesChange: (next) => changes.push([next.scope, next.state]),
		accountOptions: twoAccounts,
		account: githubAccount,
		onAccountChange: (next) => accounts.push(next),
	});
	assert.deepEqual(groups.map((group) => group.id), ['scope', 'state', 'account']);
	const [scope, state, account] = groups;
	assert.deepEqual(scope.options.map((option) => option.value), ['reviewRequested', 'authored', 'involved']);
	assert.deepEqual(scope.value, ['reviewRequested']);
	assert.deepEqual(state.options.map((option) => option.value), ['open', 'merged']);
	assert.deepEqual(account.value, ['1']);
	scope.onToggle('authored');
	scope.onToggle('reviewRequested');
	state.onToggle('open');
	assert.deepEqual(changes, [['authored', 'open'], ['all', 'open'], ['reviewRequested', 'all']]);
	account.onToggle('1');
	account.onToggle('0');
	assert.deepEqual(accounts, [null, giteaAccount]);
	const issueGroups = views.forgeFilterGroups({ kind: 'issue', preferences: { ...preferences, scope: 'all', state: 'all' }, onPreferencesChange() {} });
	assert.deepEqual(issueGroups.map((group) => group.id), ['scope', 'state'], 'one account offers no Account filter');
	assert.deepEqual(issueGroups[0].value, []);
	assert.deepEqual(issueGroups[1].options.map((option) => option.label), ['Open', 'Closed']);
});

test('a project tab\'s repository shows as a chip that takes it off', () => {
	let cleared = 0;
	const markup = viewHtml(
		h(views.ForgeListPane, listProps({
			repositoryFilter: { origin: ORIGIN, owner: 'acme', name: 'app' },
			onClearRepositoryFilter: () => {
				cleared += 1;
			},
		})),
	);
	assert.match(markup, /aria-label="Remove filter: acme\/app"[^>]*data-forge-repository-filter="true"/u);
	const chips = views.forgeFilterChips({
		...listProps(),
		repositoryFilter: { origin: ORIGIN, owner: 'acme', name: 'app' },
		onClearRepositoryFilter: () => {
			cleared += 1;
		},
	});
	chips.find((chip) => chip.id === 'repository').onRemove();
	assert.equal(cleared, 1);
});

// @covers pull-requests-and-issues: Pull request and issue text filter
test('the text filter narrows the loaded items in every view', () => {
	const items = [
		entry(1, { title: 'Fix WebSocket reconnect' }),
		entry(2, { author: 'mallory' }),
		entry(3, { labels: [{ name: 'websocket', color: '00ff00' }] }, 'site'),
	];
	for (const view of ['list', 'grid']) {
		const markup = viewHtml(
			h(views.ForgeListPane, listProps({ items, filterText: 'WEBSOCKET', preferences: { scope: 'reviewRequested', state: 'open', group: 'repo', view } })),
		);
		const shown = [...markup.matchAll(view === 'list' ? /data-forge-row="(\d+)"/gu : /data-forge-card="(\d+)"/gu)].map((match) => match[1]).sort();
		assert.deepEqual(shown, ['1', '3'], view);
		assert.match(markup, /value="WEBSOCKET"/u);
	}
	const byAuthor = viewHtml(h(views.ForgeListPane, listProps({ items, filterText: 'Mallory' })));
	assert.deepEqual([...byAuthor.matchAll(/data-forge-row="(\d+)"/gu)].map((match) => match[1]), ['2']);
});

// @covers pull-requests-and-issues: Pull request and issue text filter
test('a filter that hides every loaded item says so, offers Clear filter, and keeps Load more', () => {
	const markup = viewHtml(h(views.ForgeListPane, listProps({ items: [entry(1)], filterText: 'nothing like it', nextCursor: 'next' })));
	assert.match(markup, /data-forge-empty="noFilterMatches"/u);
	assert.match(markup, /No loaded pull requests match\./u);
	assert.match(markup, />Clear filter</u);
	assert.match(markup, />Load more</u);
	assert.doesNotMatch(markup, /data-forge-row=/u);
	const issues = viewHtml(h(views.ForgeListPane, listProps({ kind: 'issue', items: [issue(5)], filterText: 'zzz' })));
	assert.match(issues, /No loaded issues match\./u);
	// With nothing loaded at all, the scope's own empty state stays.
	const none = viewHtml(h(views.ForgeListPane, listProps({ filterText: 'zzz' })));
	assert.match(none, /data-forge-empty="noMatches"/u);
	assert.doesNotMatch(none, /noFilterMatches/u);
});

// @covers pull-requests-and-issues: Pull request and issue section views
test('Grid shows a card per item, with its facts, and the selected card marked', () => {
	const checks = { passed: 2, failed: 0, pending: 0, skipped: 0, total: 2 };
	const items = [
		entry(1, { labels: [{ name: 'bug', color: 'ff0000' }], pullRequest: { ...entry(1).item.pullRequest, checks } }, 'app', [
			{ projectId: 'forum', worktreeId: 'w1', branch: 'change/1' },
		]),
		entry(2),
		entry(3, {}, 'site'),
	];
	const grid = (group, selectedKey) =>
		viewHtml(
			h(views.ForgeListPane, listProps({
				items,
				preferences: { scope: 'reviewRequested', state: 'open', group, view: 'grid' },
				...(selectedKey === undefined ? {} : { selectedKey }),
			})),
		);
	const markup = grid('repo', 'pullRequest\u0000https://git.example.net\u0000acme/app#2');
	assert.match(markup, /data-forge-list-view="grid"/u);
	assert.deepEqual([...markup.matchAll(/data-forge-grid="([^"]+)"/gu)].map((match) => match[1]), ['acme/site', 'acme/app']);
	assert.doesNotMatch(markup, /data-forge-row=/u);
	const card = (number) => {
		const start = markup.indexOf(`data-forge-card="${number}"`);
		return markup.slice(markup.lastIndexOf('<div', start), markup.indexOf('data-forge-card=', start + 20) === -1 ? undefined : markup.indexOf('data-forge-card=', start + 20));
	};
	const first = card(1);
	assert.match(first, /class="forge-state forge-state--open"/u);
	assert.match(first, /data-forge-card-press="1"[^>]*>Pull request 1</u);
	assert.match(first, />#1<\/span><span>octo</u);
	assert.match(first, /data-forge-checks="ok"/u);
	assert.match(first, /class="forge-label"[^>]*>bug</u);
	assert.match(first, /data-forge-worktree-chip="true">.*Forum</u);
	assert.match(first, />Updated /u);
	assert.doesNotMatch(first, />acme\/app</u, 'grouped by repo, a card does not repeat the repository');
	assert.match(markup, /data-selected=""[^>]*data-forge-card="2"/u);
	assert.match(markup, /aria-current="true"[^>]*data-forge-card-press="2"/u);
	assert.equal(markup.match(/aria-current="true"/gu)?.length, 1);
	const ungrouped = grid('none');
	assert.match(ungrouped, /data-forge-card="3"[\s\S]*?>acme\/site</u, 'ungrouped, a card names its repository');
	assert.doesNotMatch(ungrouped, /data-forge-group=/u);
});

// @covers pull-requests-and-issues: Pull request and issue section views
test('pressing a card selects its item, as its row does', () => {
	const selected = [];
	const card = views.ForgeCard({
		entry: entry(7),
		showRepository: false,
		selected: false,
		now: NOW,
		onSelect: (next) => selected.push(next.item.reference.number),
		projectTitle: () => undefined,
		projectOrder: [],
	});
	card.props.onPress();
	assert.deepEqual(selected, [7]);
});

// @covers pull-requests-and-issues: Pull request and issue section views
// @covers collection-pages: The chosen view is remembered per page on the device
// @covers pull-requests-and-issues: Pull request and issue text filter
test('choosing Grid is remembered with the other preferences of its kind', () => {
	const changes = [];
	// The switch reports the whole preferences with the new view.
	const markup = viewHtml(h(views.ForgeListPane, listProps({ onPreferencesChange: (next) => changes.push(next) })));
	assert.match(markup, /data-forge-list-view="list"/u);
	const stored = (kind, view) => ({ [`terminay.forge.${kind}.view.v1`]: JSON.stringify({ scope: 'all', state: 'open', group: 'repo', account: null, view }) });
	const section = (kind) =>
		html(
			h(homeModule.DesignRoot, null, h(homeModule.ForgeHomeSection, {
				client: {},
				kind,
				environment: environment(),
				sources: [],
				visible: false,
			})),
		);
	withStorage({ ...stored('pullRequest', 'grid') }, () => {
		assert.match(section('pullRequest'), /data-forge-list-view="grid"/u);
		assert.match(section('issue'), /data-forge-list-view="list"/u, 'Issues keeps its own view');
	});
	withStorage({ ...stored('issue', 'board') }, () => {
		assert.match(section('issue'), /data-forge-list-view="list"/u, 'an unknown view falls back to List');
	});
	withStorage({}, () => {
		assert.doesNotMatch(section('issue'), /type="search"[^>]*value="[^"]/u, 'the text filter starts empty');
	});
});

// ── The detail pane (6.2, 6.3) ──────────────────────────────────────────

// @covers pull-requests-and-issues: Item detail pane
test('the detail never renders body markup and lists failed checks first', () => {
	const checks = {
		passed: 1, failed: 2, pending: 0, skipped: 0, total: 3,
		items: [
			{ name: 'unit', state: 'passed' },
			{ name: 'e2e (shard 4/10)', state: 'failed' },
			{ name: 'e2e (shard 7/10)', state: 'failed' },
		],
	};
	const pr = entry(88, { pullRequest: { headBranch: 'change/13-events', baseBranch: 'main', headOwner: 'acme', headName: 'app', checks } });
	const markup = viewHtml(
		h(views.ForgeDetailPane, {
			entry: pr,
			body: '<script>alert(1)</script> See https://example.com/x.',
			comments: [],
			loading: false,
			environment: environment(),
			now: NOW,
		}),
	);
	assert.doesNotMatch(markup, /<script/u);
	assert.match(markup, /alert\(1\)/u, 'the script text shows as text');
	assert.match(markup, /<a href="https:\/\/example.com\/x">https:\/\/example.com\/x<\/a>/u);
	const order = [...markup.matchAll(/data-forge-check="([a-z]+)"/gu)].map((match) => match[1]);
	assert.deepEqual(order, ['failed', 'failed', 'passed']);
	assert.match(markup, /change\/13-events → main/u);
	assert.match(markup, /data-forge-action="Check out in new worktree"/u);
	assert.match(markup, /Open on Gitea/u);
});

// #877: an issue body is Markdown, and Gitea embeds its uploaded images as
// <img> tags pointing at the repository's attachments.
const MARKDOWN_BODY = [
	'## Steps',
	'',
	'Open the **Issues** view and pick:',
	'',
	'- the first issue',
	'- its `body`',
	'',
	'<img width="1648" alt="shot.png" src="attachments/943b201c-09aa-4f9a-ae2a-ff8fef91c56e">',
	'',
	'It should format the markdown and display the images.',
].join('\n');
const ATTACHMENT_URL = `${ORIGIN}/acme/app/attachments/943b201c-09aa-4f9a-ae2a-ff8fef91c56e`;

test('the detail formats the issue body as Markdown and shows its attached images', () => {
	const markup = viewHtml(
		h(views.ForgeDetailPane, {
			entry: issue(877),
			body: MARKDOWN_BODY,
			comments: [{ author: 'octo', createdAt: '2026-11-10T00:00:00Z', body: 'Seen with **bold** too.' }],
			images: new Map([[ATTACHMENT_URL, 'blob:terminay/shot']]),
			loading: false,
			environment: environment(),
			now: NOW,
		}),
	);
	assert.doesNotMatch(markup, /## Steps/u, 'the heading marker is shown as text');
	assert.match(markup, /<h2[^>]*>Steps<\/h2>/u);
	assert.match(markup, /<strong>Issues<\/strong>/u);
	assert.match(markup, /<li>the first issue<\/li>/u);
	assert.match(markup, /<code>body<\/code>/u);
	assert.match(markup, /<strong>bold<\/strong>/u, 'comments are Markdown too');
	assert.doesNotMatch(markup, /&lt;img/u, 'the attachment is shown as an escaped tag');
	assert.match(markup, /<img[^>]*src="blob:terminay\/shot"[^>]*>/u);
	assert.match(markup, /<img[^>]*alt="shot.png"/u);
});

test('the Home preview separator is a focusable vertical separator carrying its width and bounds', () => {
	const markup = html(
		h(separatorModule.PaneEdgeSeparator, {
			className: 'forge-home__separator',
			label: 'Resize preview',
			step: 16,
			data: { 'data-forge-detail-separator': 'true' },
			width: 380, min: 280, max: 580, onPreview() {}, onCommit() {} }),
	);
	assert.match(markup, /^<hr /u);
	assert.match(markup, /data-forge-detail-separator="true"/u);
	assert.match(markup, /aria-label="Resize preview"/u);
	assert.match(markup, /aria-orientation="vertical"/u);
	assert.match(markup, /aria-valuemin="280"/u);
	assert.match(markup, /aria-valuemax="580"/u);
	assert.match(markup, /aria-valuenow="380"/u);
	assert.match(markup, /tabindex="0"/iu);
});

// @covers pull-requests-and-issues: Pull request actions
// @covers pull-requests-and-issues: Pull request and issue screens are built from shared parts in cards
test('actions from a fork are disabled and say why', () => {
	const fork = entry(9, { pullRequest: { headBranch: 'main', baseBranch: 'main', headOwner: 'forker', headName: 'app' } });
	const markup = viewHtml(h(views.ForgeDetailPane, { entry: fork, loading: false, environment: environment(), now: NOW }));
	assert.match(markup, /data-forge-action="Check out in new worktree"[^>]*aria-disabled="true"/u);
	assert.match(markup, /data-forge-reason="Check out in new worktree">Pull requests from forks cannot be checked out\./u);
	assert.match(markup, /data-forge-reason="Review with agent">Pull requests from forks cannot be checked out\./u);
});

test('the detail offers Open in tab only where its item can open as a tab', () => {
	const without = viewHtml(h(views.ForgeDetailPane, { entry: entry(1), loading: false, environment: environment(), now: NOW }));
	assert.doesNotMatch(without, /data-forge-open-in-tab/u);
	const withTab = viewHtml(
		h(views.ForgeDetailPane, { entry: issue(5), loading: false, environment: environment(), now: NOW, onOpenInTab() {} }),
	);
	assert.match(withTab, /data-forge-open-in-tab="true"[^>]*>Open in tab</u);
});

test('an item tab with no forge on its server says so, and names its item', async () => {
	const tabModule = await bundle('src/forge/ForgeItemTab.tsx', 'forge-item-tab.cjs');
	const markup = html(
		h(tabModule.ForgeItemView, {
			client: undefined,
			environment: environment(),
			target: { sourceId: 'com.terminay.gitea/forge', reference: issue(540).item.reference },
			setTitle() {},
		}),
	);
	assert.match(markup, /data-forge-item-tab="issue:540"/u);
	assert.match(markup, /This server does not offer pull requests and issues\./u);
});

test('a repository not open as a project disables checkout and Start work', () => {
	const env = environment({ claims: new Map() });
	const pull = viewHtml(h(views.ForgeDetailPane, { entry: entry(1), loading: false, environment: env, now: NOW }));
	assert.match(pull, /Open this repository as a project to check out its pull requests\./u);
	const iss = viewHtml(h(views.ForgeDetailPane, { entry: issue(5), loading: false, environment: env, now: NOW }));
	assert.match(iss, /data-forge-reason="Start work">Open this repository as a project to start work on its issues\./u);
});

test('a matched worktree offers Open worktree, and a choice when there are two', () => {
	const matched = entry(1, {}, 'app', [
		{ projectId: 'forum', worktreeId: 'w1', branch: 'change/1', path: '/a' },
		{ projectId: 'review', worktreeId: 'w2', branch: 'change/1', path: '/b' },
	]);
	const markup = viewHtml(h(views.ForgeDetailPane, { entry: matched, loading: false, environment: environment(), now: NOW }));
	assert.match(markup, /data-forge-action="Open worktree"/u);
	assert.doesNotMatch(markup, /data-forge-action="Check out in new worktree"/u);
	// The choice shows the first, and offers both by project and branch.
	assert.match(markup, /data-value="0"[^>]*data-forge-worktree="true"/u);
	assert.match(markup, /Forum · change\/1/u);
	assert.deepEqual(
		views.worktreeChoices(matched.worktrees, (id) => ({ forum: 'Forum', review: 'Forum Review' })[id]).map((option) => option.label),
		['Forum · change/1', 'Forum Review · change/1'],
	);
});

// @covers pull-requests-and-issues: Matching items to open projects and worktrees
test('Check out offers a project choice when the repository is open twice', () => {
	const claim = [{ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, owner: 'acme', name: 'app', kinds: ['pullRequest'], projectTabs: true }];
	const env = environment({ claims: new Map([['forum', claim], ['review', claim]]) });
	const markup = viewHtml(h(views.ForgeDetailPane, { entry: entry(1), loading: false, environment: env, now: NOW }));
	assert.match(markup, /data-value="forum"[^>]*data-forge-project="true"/u);
	assert.deepEqual(views.projectChoices(env.projects), [
		{ value: 'forum', label: 'Forum' },
		{ value: 'review', label: 'Forum Review' },
	]);
});

// @covers pull-requests-and-issues: Start work on an issue
test('Start work suggests the issue branch, prompt-accepting launchers, and Shell only', () => {
	const item = issue(541, 'Home sidebar: Pull requests and Issues sections').item;
	const markup = viewHtml(
		h(views.StartWorkPanel, {
			item,
			body: 'The sidebar should list them.',
			projects: [{ projectId: 'forum', title: 'Forum' }],
			launchers: [{ id: 'claude', label: 'Claude Code' }],
			actions,
			onDone() {},
			onCancel() {},
		}),
	);
	assert.match(markup, /value="issue-541-home-sidebar-pull-requests-and-issues-sections"/u);
	assert.match(markup, /data-value="claude"[^>]*data-forge-launcher="true"/u);
	assert.deepEqual(views.launcherChoices([{ id: 'claude', label: 'Claude Code' }], true), [
		{ value: 'claude', label: 'Claude Code' },
		{ value: '', label: 'Shell only' },
	]);
	assert.match(markup, /Work on issue #541, &quot;Home sidebar: Pull requests and Issues sections&quot;/u);
	assert.match(markup, /The issue says: &quot;The sidebar should list them\.&quot;/u);
});

test('Review with agent suggests a prompt naming the pull request', () => {
	const markup = viewHtml(h(views.ReviewPanel, { item: entry(88).item, launchers: [{ id: 'codex', label: 'Codex' }], busy: false, onConfirm() {}, onCancel() {} }));
	assert.match(markup, /Review pull request #88, &quot;Pull request 88&quot; \(https:\/\/git.example.net\/acme\/app\/pulls\/88\)/u);
	assert.match(markup, /data-value="codex"[^>]*data-forge-launcher="true"/u);
	assert.match(markup, />Codex</u);
	assert.deepEqual(views.launcherChoices([{ id: 'codex', label: 'Codex' }]), [{ value: 'codex', label: 'Codex' }]);
});

// ── Project Git tab (6.5, 6.9) ──────────────────────────────────────────────────

const column = (props) =>
	html(
		h(FoldersColumn, {
			folders: [],
			idPrefix: 'col',
			collapsedFolderIds: new Set(),
			onToggleFolderCollapsed() {},
			onSelectTab() {},
			selectedTab: 'tabs',
			onSelectFolder() {},
			onSelectPanel() {},
			...props,
		}),
	);

test('the left column shows one Git tab only when claimed, after Agents, with no count', () => {
	const tabs = (markup) => [...markup.matchAll(/id="col-tab-([a-zA-Z]+)"/gu)].map((match) => match[1]);
	assert.deepEqual(tabs(column({})), [], 'one list: no tabs');
	assert.deepEqual(tabs(column({ agents: h('div') })), ['tabs', 'agents']);
	const git = h('div', null, 'panes');
	const withAgents = column({ agents: h('div'), git });
	assert.deepEqual(tabs(withAgents), ['tabs', 'agents', 'git']);
	assert.match(withAgents, /aria-label="Git"/u);
	assert.doesNotMatch(withAgents, /data-sidebar-tab-badge=/u);
	assert.deepEqual(tabs(column({ git })), ['tabs', 'git']);
	const selected = column({ git, selectedTab: 'git' });
	assert.match(selected, /data-folders-column-panel="git" aria-hidden="false"/u);
	const gone = column({ selectedTab: 'git', agents: h('div') });
	assert.match(gone, /data-folders-column-panel="tabs" aria-hidden="false"/u);
});

// @covers pull-requests-and-issues: Project Git tab
test('a project row goes to Home with its repository and item, or opens here when bound', () => {
	const pr = entry(535);
	assert.deepEqual(homeModule.projectRowActivation(pr, false), {
		kind: 'home',
		focus: {
			kind: 'pullRequest',
			repository: { origin: ORIGIN, owner: 'acme', name: 'app' },
			item: pr.item.reference,
			sourceId: 'com.terminay.gitea/forge',
		},
	});
	assert.deepEqual(homeModule.projectRowActivation(pr, true), {
		kind: 'detail',
		sourceId: 'com.terminay.gitea/forge',
		reference: pr.item.reference,
	});
});

function gitPanes(options) {
	let captured;
	function Probe() {
		captured = homeModule.useProjectGitPanes(options);
		return null;
	}
	html(h(Probe));
	return captured;
}

/** A pane's title row and body, as the stack would draw them. */
const paneMarkup = (pane) => html(h(homeModule.DesignRoot, null, h('div', null, pane.actions, pane.children)));

function withStorage(values, run) {
	const previous = globalThis.localStorage;
	const store = new Map(Object.entries(values));
	globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
	try {
		return run();
	} finally {
		globalThis.localStorage = previous;
	}
}

// @covers pull-requests-and-issues: Project Git tab
test('the Git tab holds Issues then Pull requests panes per claim, with Show all on Home unless bound', () => {
	const claim = (kinds, projectTabs = true) => ({ sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, owner: 'acme', name: 'app', kinds, projectTabs });
	const base = { client: undefined, projectId: 'forum', visible: true, bound: false, environment: environment(), openInHome() {} };
	const both = gitPanes({ ...base, claims: [claim(['pullRequest', 'issue'])] });
	assert.deepEqual(both.items.map((pane) => pane.title), ['Issues', 'Pull requests']);
	assert.deepEqual(both.items.map((pane) => pane.collapsed), [false, false]);
	assert.match(paneMarkup(both.items[1]), /data-forge-pane-more="pullRequest" data-forge-pane-shows-all="true"/u);
	assert.match(paneMarkup(both.items[0]), /data-forge-pane-more="issue" data-forge-pane-shows-all="true"/u);
	assert.match(paneMarkup(both.items[1]), /data-forge-project-tab="pullRequest"/u);
	assert.deepEqual(gitPanes({ ...base, claims: [claim(['issue'])] }).items.map((pane) => pane.title), ['Issues']);
	assert.equal(gitPanes({ ...base, claims: [claim(['pullRequest'], false)] }), undefined, 'switched off in Settings');
	assert.equal(gitPanes({ ...base, claims: [] }), undefined);
	const bound = gitPanes({ ...base, bound: true, claims: [claim(['pullRequest'])] });
	assert.match(paneMarkup(bound.items[0]), /data-forge-pane-shows-all="false"/u);
});

test('the Git tab lays its panes out as this device remembers', () => {
	const claim = { sourceId: 'com.terminay.gitea/forge', origin: ORIGIN, owner: 'acme', name: 'app', kinds: ['pullRequest', 'issue'], projectTabs: true };
	const base = { client: undefined, projectId: 'forum', visible: true, bound: false, environment: environment(), openInHome() {}, claims: [claim] };
	const stored = { 'terminay.forge.gitPanes': JSON.stringify({ order: ['pullRequests', 'issues'], collapsed: { issues: true }, heights: { issues: 120 } }) };
	const panes = withStorage(stored, () => gitPanes(base));
	assert.deepEqual(panes.items.map((pane) => pane.title), ['Pull requests', 'Issues']);
	assert.deepEqual(panes.items.map((pane) => pane.collapsed), [false, true]);
	assert.equal(panes.items[1].height, 120);
});

test('a Git tab row is one line with its state, title, number, and checks', () => {
	const pr = entry(88, {
		pullRequest: {
			headBranch: 'change/13-events',
			baseBranch: 'main',
			headOwner: 'acme',
			headName: 'app',
			checks: { passed: 1, failed: 2, pending: 0, skipped: 0, total: 3, items: [] },
		},
	});
	const markup = viewHtml(
		h(views.ForgeSidebarRow, {
			entry: pr,
			showRepository: false,
			selected: false,
			onSelect() {},
			projectTitle: () => undefined,
			projectOrder: [],
		}),
	);
	assert.match(markup, /class="forge-side-row"/u);
	assert.match(markup, /class="forge-side-row__number">#88</u);
	assert.match(markup, /data-forge-checks="bad"/u);
	assert.match(markup, /title="#88 [^"]*change\/13-events → main/u);
});

// ── Settings (6.7) ──────────────────────────────────────────────────────

const settingsData = (overrides = {}) => ({
	sources: [{ sourceId: 'com.terminay.github/forge', extensionId: 'com.terminay.github', displayName: 'GitHub', allReach: 'owners', settings: { repositories: 'owners', owners: ['acme'], pullRequestsOnHome: true, issuesOnHome: false, projectTabs: true } }],
	accounts: [
		{ origin: 'https://github.com', login: 'octo', credentialSource: 'cli-config', state: 'ready', owners: ['octo', 'acme'], removable: false },
		{ origin: 'https://ghe.example.com', login: 'octo', credentialSource: 'sign-in', state: 'rejected', owners: ['octo'], removable: true },
	],
	accountErrors: [],
	owners: ['acme', 'octo'],
	settings: { repositories: 'owners', owners: ['acme'], pullRequestsOnHome: true, issuesOnHome: false, projectTabs: true },
	...overrides,
});

test('Settings lists detected accounts and asks a rejected one to sign in', () => {
	const markup = settingsHtml({ data: settingsData(), busy: false, onSettingsChange() {}, onAddAccount() {}, onRemoveAccount() {}, onRecheck() {} });
	assert.match(markup, /data-forge-account="https:\/\/github.com" data-forge-account-state="ready"/u);
	assert.match(markup, /From the CLI login · 1 organisation/u);
	assert.match(markup, /data-forge-account-state="rejected"[\s\S]*?Sign in again[\s\S]*?>Sign in<\/button>[\s\S]*?>Remove</u);
	assert.match(markup, /data-forge-add-account="true"/u);
});

test('Settings shows the owner catalogue, the owners reach label, and the switches', () => {
	const render = (data) => settingsHtml({ data, busy: false, onSettingsChange() {}, onAddAccount() {}, onRemoveAccount() {}, onRecheck() {} });
	const markup = render(settingsData());
	// Repositories is a choice: closed, it shows what is chosen.
	assert.match(markup, /role="combobox"[^>]*data-value="owners"[^>]*>(?:<[^>]*>)*Chosen owners</u);
	assert.match(markup, /data-forge-owner-catalogue="true"/u);
	assert.match(markup, /role="switch"[^>]*aria-checked="true"[^>]*>acme</u);
	assert.match(markup, /role="switch"[^>]*aria-checked="false"[^>]*>octo</u);
	assert.match(markup, /data-forge-switch="pullRequestsOnHome">(?:<(?!button)[^>]*>)*<button[^>]*role="switch"[^>]*aria-checked="true"/u);
	assert.match(markup, /data-forge-switch="issuesOnHome">(?:<(?!button)[^>]*>)*<button[^>]*role="switch"[^>]*aria-checked="false"/u);
	const everything = (allReach) => {
		const base = settingsData();
		const settings = { ...base.settings, repositories: 'all' };
		return render({ ...base, settings, sources: [{ ...base.sources[0], allReach, settings }] });
	};
	assert.match(everything('owners'), /data-value="all"[^>]*>(?:<[^>]*>)*Everything my accounts and their organisations own</u);
	assert.doesNotMatch(everything('owners'), /data-forge-owner-catalogue/u);
	assert.match(everything('readable'), /data-value="all"[^>]*>(?:<[^>]*>)*Everything I can access</u);
});

test('loadForgeSettings reads one extension\'s sources, accounts, and owners', async () => {
	const calls = [];
	const client = {
		sources: async () => ({ sources: [...settingsData().sources, { sourceId: 'other/forge', extensionId: 'other', displayName: 'X', allReach: 'readable', settings: {} }] }),
		accounts: async (fresh) => {
			calls.push(`accounts ${fresh}`);
			return { sources: [{ extensionId: 'com.terminay.github', accounts: settingsData().accounts }, { extensionId: 'other', accounts: [{ origin: 'x' }] }] };
		},
		owners: async () => ({ owners: { 'com.terminay.github': ['acme', 'octo'] } }),
	};
	const data = await settingsModule.loadForgeSettings(client, 'com.terminay.github', true);
	assert.equal(data.accounts.length, 2);
	assert.deepEqual(data.owners, ['acme', 'octo']);
	assert.deepEqual(calls, ['accounts true']);
	assert.equal(await settingsModule.loadForgeSettings(client, 'missing'), undefined);
});

// ── Account filter (filter-forge-lists-by-account) ──────────────────────


test('the Account filter offers each account with two or more, and the chosen one is a chip', () => {
	const all = viewHtml(h(views.ForgeListPane, listProps({ accountOptions: twoAccounts, account: null, onAccountChange() {} })));
	assert.doesNotMatch(all, /data-forge-account-chip/u);
	assert.deepEqual(
		views.accountChoices(twoAccounts).map((choice) => `${choice.value} ${choice.label}`),
		['all All accounts', `0 ${twoAccounts[0].label}`, '1 alice · github.com (GitHub)'],
	);
	const chosen = viewHtml(h(views.ForgeListPane, listProps({ accountOptions: twoAccounts, account: githubAccount, onAccountChange() {} })));
	assert.match(chosen, /aria-label="Remove filter: alice · github\.com \(GitHub\)"[^>]*data-forge-account-chip="1"/u);
	const one = views.forgeFilterGroups({ ...listProps(), accountOptions: twoAccounts.slice(0, 1), account: null, onAccountChange() {} });
	assert.equal(one.some((group) => group.id === 'account'), false);
});

test('an empty list for the chosen account names it and offers Show all accounts; a failure comes first', () => {
	const empty = viewHtml(h(views.ForgeListPane, listProps({ accountOptions: twoAccounts, account: githubAccount, onAccountChange() {} })));
	assert.match(empty, /data-forge-empty="noMatchesForAccount"/u);
	assert.match(empty, /No pull requests for alice on github\.com\./u);
	assert.match(empty, />Show all accounts</u);
	const failed = viewHtml(
		h(views.ForgeListPane, listProps({
			accountOptions: twoAccounts,
			account: githubAccount,
			onAccountChange() {},
			sources: [{ sourceId: githubAccount.sourceId, origin: githubAccount.origin, state: 'failed', error: 'timeout' }],
		})),
	);
	assert.match(failed, /data-forge-empty="failed"/u);
	assert.doesNotMatch(failed, /noMatchesForAccount/u);
	const unfiltered = viewHtml(h(views.ForgeListPane, listProps({ accountOptions: twoAccounts, account: null, onAccountChange() {} })));
	assert.match(unfiltered, /data-forge-empty="noMatches"/u);
});
