import assert from 'node:assert/strict';
import test from 'node:test';
import {
	failedSourcesText,
	createForgeClickIntent,
	defaultIssueBranch,
	FORGE_DOUBLE_CLICK_MS,
	forgeItemPlaceholderTitle,
	forgeItemTabTitle,
	drawnForgeDetailWidth,
	emptyReason,
	filterForgeItems,
	forgeFilterOptions,
	pressSole,
	soleChoice,
	forgeDetailLayout,
	forgeDetailWidthBounds,
	groupByRepository,
	orderedChecks,
	projectPullRequestGroups,
	pullRequestActions,
	readForgeItemTarget,
	readGitPaneLayout,
	readPreferences,
	homeAccountOptions,
	effectiveAccount,
	belongsToAccount,
	type ForgeAccountOption,
	reviewPrompt,
	startWorkAvailability,
	startWorkPrompt,
	worktreeChipLabel,
} from './forgeModel.ts';

const ORIGIN = 'https://git.example.net';

function entry(number: number, updatedAt: string, extra: Record<string, unknown> = {}, repo = 'app') {
	return {
		sourceId: 'com.terminay.gitea/forge',
		item: {
			reference: { kind: 'pullRequest' as const, origin: ORIGIN, owner: 'acme', name: repo, number },
			title: `PR ${number}`,
			url: `${ORIGIN}/acme/${repo}/pulls/${number}`,
			state: 'open' as const,
			author: 'octo',
			labels: [],
			comments: 0,
			createdAt: updatedAt,
			updatedAt,
			pullRequest: { headBranch: `b${number}`, baseBranch: 'main', headOwner: 'acme', headName: repo },
			...extra,
		},
		worktrees: [],
	};
}

// @covers pull-requests-and-issues: Home Issues section
// @covers pull-requests-and-issues: Home Pull Requests section
test('a first visit selects Needs my review, open, grouped by repository', () => {
	assert.deepEqual(readPreferences('pullRequest', null), { scope: 'reviewRequested', state: 'open', group: 'repo', account: null, view: 'list' });
	assert.deepEqual(readPreferences('issue', 'not json'), { scope: 'assigned', state: 'open', group: 'repo', account: null, view: 'list' });
	assert.deepEqual(readPreferences('issue', '{"scope":"mentioned","state":"closed","group":"none"}'), { scope: 'mentioned', state: 'closed', group: 'none', account: null, view: 'list' });
	assert.equal(readPreferences('issue', '{"state":"merged"}').state, 'open', 'issues have no merged state');
});

test('Scope and State filter one at a time, and none on is All', () => {
	assert.deepEqual(soleChoice('all'), []);
	assert.deepEqual(soleChoice('open'), ['open']);
	assert.equal(pressSole('all', 'open'), 'open');
	assert.equal(pressSole('open', 'merged'), 'merged');
	assert.equal(pressSole('open', 'open'), 'all');
	const pulls = forgeFilterOptions('pullRequest');
	assert.deepEqual(pulls.scopes.map((option) => option.id), ['reviewRequested', 'authored', 'involved']);
	assert.deepEqual(pulls.states.map((option) => option.id), ['open', 'merged']);
	const issues = forgeFilterOptions('issue');
	assert.deepEqual(issues.scopes.map((option) => option.id), ['assigned', 'authored', 'mentioned']);
	assert.deepEqual(issues.states.map((option) => option.id), ['open', 'closed']);
	// A stored All, from the old strip or the filter with none on, reads back as All.
	assert.deepEqual(
		[readPreferences('pullRequest', '{"scope":"all","state":"all"}').scope, readPreferences('pullRequest', '{"scope":"all","state":"all"}').state],
		['all', 'all'],
	);
});

// @covers pull-requests-and-issues: Pull request and issue section views
// @covers collection-pages: The chosen view is remembered per page on the device
test('the view is remembered per kind, and an unknown one falls back to List', () => {
	assert.equal(readPreferences('pullRequest', '{"view":"grid"}').view, 'grid');
	assert.equal(readPreferences('issue', '{"view":"list"}').view, 'list');
	assert.equal(readPreferences('issue', '{"view":"board"}').view, 'list');
	assert.equal(readPreferences('issue', '{"view":7}').view, 'list');
	assert.equal(readPreferences('pullRequest', '{"scope":"all"}').view, 'list');
});

// @covers pull-requests-and-issues: Pull request and issue text filter
test('the text filter matches title, number, author, repository and labels in any case', () => {
	const items = [
		entry(1, '2026-11-01T00:00:00Z', { title: 'Fix WebSocket reconnect' }),
		entry(22, '2026-11-02T00:00:00Z', { author: 'Mallory' }, 'site'),
		entry(3, '2026-11-03T00:00:00Z', { labels: [{ name: 'Needs-Design', color: 'ff0000' }] }),
		entry(4, '2026-11-04T00:00:00Z', {}, 'docs'),
	];
	const numbers = (text: string) => filterForgeItems(items, text).map((each) => each.item.reference.number);
	assert.deepEqual(numbers(''), [1, 22, 3, 4]);
	assert.deepEqual(numbers('   '), [1, 22, 3, 4]);
	assert.deepEqual(numbers('websocket'), [1]);
	assert.deepEqual(numbers('WEBSOCKET'), [1]);
	assert.deepEqual(numbers('22'), [22]);
	assert.deepEqual(numbers('#4'), [4]);
	assert.deepEqual(numbers('mallory'), [22]);
	assert.deepEqual(numbers('acme/docs'), [4]);
	assert.deepEqual(numbers('SITE'), [22]);
	assert.deepEqual(numbers('needs-design'), [3]);
	assert.deepEqual(numbers('nothing like it'), []);
});

test('groups are repositories in the order of their newest item', () => {
	const groups = groupByRepository([
		entry(1, '2026-11-01T00:00:00Z'),
		entry(2, '2026-11-03T00:00:00Z', {}, 'site'),
		entry(3, '2026-11-02T00:00:00Z'),
	]);
	assert.deepEqual(groups.map((group) => [group.name, group.items.map((item) => item.item.reference.number)]), [
		['site', [2]],
		['app', [3, 1]],
	]);
});

test('the worktree chip names the first project and how many more', () => {
	const title = (id: string) => ({ a: 'Forum', b: 'Forum Review' })[id];
	const matches = [
		{ projectId: 'b', worktreeId: 'w2', branch: 'x' },
		{ projectId: 'a', worktreeId: 'w1', branch: 'x' },
	];
	assert.equal(worktreeChipLabel(matches, title, ['a', 'b']), 'Forum +1');
	assert.equal(worktreeChipLabel(matches.slice(0, 1), title, ['a', 'b']), 'Forum Review');
	assert.equal(worktreeChipLabel([], title, []), undefined);
});

test('the default branch for an issue is a 64-character slug', () => {
	assert.equal(
		defaultIssueBranch(541, 'Home sidebar: Pull requests and Issues sections'),
		'issue-541-home-sidebar-pull-requests-and-issues-sections',
	);
	const long = defaultIssueBranch(7, 'A very long title that goes on and on and on past the limit of characters');
	assert.ok(long.length <= 64);
	assert.ok(!long.endsWith('-'));
	assert.equal(defaultIssueBranch(9, '!!!'), 'issue-9');
	assert.equal(defaultIssueBranch(3, 'Café crème'), 'issue-3-cafe-creme');
});

test('prompts name the number, title, and URL', () => {
	const item = entry(88, '2026-11-01T00:00:00Z').item;
	assert.match(reviewPrompt(item), /#88, "PR 88" \(https:\/\/git\.example\.net\/acme\/app\/pulls\/88\)/u);
	const prompt = startWorkPrompt({ ...item, reference: { ...item.reference, kind: 'issue' } }, 'The   sidebar\nshould list them.');
	assert.match(prompt, /issue #88/u);
	assert.match(prompt, /"The sidebar should list them\."/u);
	assert.ok(!prompt.startsWith('-'));
});

test('pull request actions say why they are unavailable', () => {
	const projects = [{ projectId: 'p', title: 'App' }];
	const fork = { ...entry(1, 'x'), item: { ...entry(1, 'x').item, pullRequest: { headBranch: 'main', baseBranch: 'main', headOwner: 'forker', headName: 'app' } } };
	const forkActions = pullRequestActions(fork, projects, true, true);
	assert.equal(forkActions.checkOut.enabled, false);
	assert.match(forkActions.checkOut.reason ?? '', /forks/u);
	assert.equal(forkActions.review.enabled, false);
	assert.match(pullRequestActions(entry(1, 'x'), [], true, true).checkOut.reason ?? '', /Open this repository/u);
	const matched = { ...entry(1, 'x'), worktrees: [{ projectId: 'p', worktreeId: 'w', branch: 'b1' }] };
	const actions = pullRequestActions(matched, projects, true, true);
	assert.deepEqual([actions.openWorktree.enabled, actions.checkOut.enabled, actions.review.enabled], [true, false, true]);
	assert.equal(pullRequestActions(entry(1, 'x'), projects, true, true).checkOut.enabled, true);
	assert.equal(pullRequestActions(entry(1, 'x'), projects, false, true).checkOut.enabled, false);
	assert.equal(startWorkAvailability([], true).enabled, false);
});

test('failed and pending checks come first', () => {
	const checks = { passed: 1, failed: 2, pending: 1, skipped: 0, total: 4, items: [
		{ name: 'lint', state: 'passed' as const },
		{ name: 'e2e', state: 'failed' as const },
		{ name: 'unit', state: 'pending' as const },
		{ name: 'build', state: 'failed' as const },
	] };
	assert.deepEqual(orderedChecks(checks).map((check) => check.name), ['e2e', 'build', 'unit', 'lint']);
});

test('an empty list says why', () => {
	assert.deepEqual(emptyReason(0, 0, []), { kind: 'noAccounts' });
	assert.deepEqual(emptyReason(0, 1, []), { kind: 'noMatches' });
	const failed = [{ sourceId: 's', state: 'failed' as const, error: 'timeout' }];
	assert.deepEqual(emptyReason(0, 1, failed), { kind: 'failed', sources: failed });
	assert.deepEqual(emptyReason(3, 1, failed), { kind: 'failed', sources: failed }, 'items from others still show');
	assert.equal(emptyReason(3, 1, []), undefined);
});

// @covers pull-requests-and-issues: Project Git tab
test('the project tab lists this worktree first and at most five merged', () => {
	const mine = { ...entry(535, '2026-11-01T00:00:00Z'), worktrees: [{ projectId: 'p', worktreeId: 'w', branch: 'b' }] };
	const merged = Array.from({ length: 7 }, (_, index) => entry(100 + index, `2026-10-0${index + 1}T00:00:00Z`, { state: 'merged' }));
	const groups = projectPullRequestGroups([entry(1, '2026-11-05T00:00:00Z'), mine], merged, 'w');
	assert.deepEqual(groups.map((group) => [group.id, group.items.length]), [['thisWorktree', 1], ['open', 1], ['merged', 5]]);
	assert.equal(groups[0]?.items[0]?.item.reference.number, 535);
});

test('the Git tab layout defaults to Issues then Pull requests, and keeps what it can of a stored one', () => {
	const fresh = readGitPaneLayout(null);
	assert.deepEqual(fresh.order, ['issues', 'pullRequests']);
	assert.deepEqual(fresh.collapsed, { issues: false, pullRequests: false });
	assert.deepEqual(readGitPaneLayout('not json').order, ['issues', 'pullRequests']);
	const stored = readGitPaneLayout(
		JSON.stringify({
			order: ['pullRequests', 'bogus'],
			collapsed: { pullRequests: true },
			heights: { issues: 90, pullRequests: -1 },
		}),
	);
	assert.deepEqual(stored.order, ['pullRequests', 'issues']);
	assert.deepEqual(stored.collapsed, { issues: false, pullRequests: true });
	assert.equal(stored.heights.issues, 90);
	assert.equal(stored.heights.pullRequests, fresh.heights.pullRequests);
});

function fakeTimers() {
	const pending = new Map<number, () => void>();
	let next = 0;
	const delays: number[] = [];
	return {
		delays,
		pending,
		timers: {
			set: (run: () => void, delayMs: number) => {
				next += 1;
				pending.set(next, run);
				delays.push(delayMs);
				return next;
			},
			clear: (handle: unknown) => {
				pending.delete(handle as number);
			},
		},
		flush: () => {
			const runs = [...pending.values()];
			pending.clear();
			for (const run of runs) run();
		},
	};
}

test('a row that leaves the list waits out a single click and drops it for a double click', () => {
	const calls: string[] = [];
	const clock = fakeTimers();
	const intent = createForgeClickIntent(
		() => calls.push('single'),
		() => calls.push('double'),
		clock.timers,
	);
	intent.click(1);
	assert.deepEqual(calls, []);
	assert.deepEqual(clock.delays, [FORGE_DOUBLE_CLICK_MS]);
	clock.flush();
	assert.deepEqual(calls, ['single']);

	calls.length = 0;
	intent.click(1);
	intent.click(2);
	clock.flush();
	assert.deepEqual(calls, ['double']);

	calls.length = 0;
	intent.click(1);
	intent.click(2);
	intent.click(3);
	clock.flush();
	assert.deepEqual(calls, ['double'], 'a third click opens nothing more');
});

test('a keyboard activation of a row acts at once', () => {
	const calls: string[] = [];
	const clock = fakeTimers();
	const intent = createForgeClickIntent(
		() => calls.push('single'),
		() => calls.push('double'),
		clock.timers,
	);
	intent.click(0);
	assert.deepEqual(calls, ['single']);
	assert.equal(clock.pending.size, 0);
});

test('a row that goes away drops its waiting single click', () => {
	const calls: string[] = [];
	const clock = fakeTimers();
	const intent = createForgeClickIntent(
		() => calls.push('single'),
		() => calls.push('double'),
		clock.timers,
	);
	intent.click(1);
	intent.cancel();
	clock.flush();
	assert.deepEqual(calls, []);
});

test('an item tab is titled by repository and number until it loads, then by number and title', () => {
	const reference = { kind: 'issue' as const, origin: ORIGIN, owner: 'acme', name: 'app', number: 540 };
	assert.equal(forgeItemPlaceholderTitle(reference), 'app#540');
	assert.equal(forgeItemTabTitle(reference, ' Open issues in a new tab '), '#540 Open issues in a new tab');
	assert.equal(forgeItemTabTitle(reference, '   '), 'app#540');
});

test('an item tab reads only a well-formed target from its parameters', () => {
	const target = {
		sourceId: 'com.terminay.gitea/forge',
		reference: { kind: 'pullRequest', origin: ORIGIN, owner: 'acme', name: 'app', number: 7 },
	};
	assert.deepEqual(readForgeItemTarget(target), target);
	assert.equal(readForgeItemTarget(undefined), undefined);
	assert.equal(readForgeItemTarget({ ...target, sourceId: '' }), undefined);
	assert.equal(readForgeItemTarget({ ...target, reference: { ...target.reference, kind: 'commit' } }), undefined);
	assert.equal(readForgeItemTarget({ ...target, reference: { ...target.reference, number: 0 } }), undefined);
	assert.equal(readForgeItemTarget({ ...target, reference: { ...target.reference, number: 1.5 } }), undefined);
	assert.equal(readForgeItemTarget({ ...target, reference: { ...target.reference, owner: '' } }), undefined);
	assert.deepEqual(
		readForgeItemTarget({ ...target, extra: true, reference: { ...target.reference, extra: true } }),
		target,
		'only the fields a tab needs are kept',
	);
});

// @covers pull-requests-and-issues: Home detail preview width bounds
test('the Home preview is drawn within its bounds and leaves the list its room', () => {
	assert.equal(drawnForgeDetailWidth(380, undefined), 380);
	assert.equal(drawnForgeDetailWidth(380, 1_400), 380);
	assert.equal(drawnForgeDetailWidth(900, 2_000), 900);
	assert.equal(drawnForgeDetailWidth(100, 2_000), 280);
	assert.equal(drawnForgeDetailWidth(720, 900), 580);
	assert.equal(drawnForgeDetailWidth(480.6, undefined), 481);
	// Too narrow for both: the preview keeps its minimum.
	assert.equal(drawnForgeDetailWidth(500, 400), 280);
	assert.deepEqual(forgeDetailWidthBounds(900), { min: 280, max: 580 });
	assert.deepEqual(forgeDetailWidthBounds(undefined), { min: 280, max: Number.POSITIVE_INFINITY });
	// Shrink and regrow: drawing never changes the chosen width, so it returns.
	assert.deepEqual([1_400, 900, 1_400].map((grid) => drawnForgeDetailWidth(720, grid)), [720, 580, 720]);
	// A stored width under the minimum is drawn at it; a wide one leaves the list its 320.
	assert.equal(drawnForgeDetailWidth(30, 1_400), 280);
	assert.equal(drawnForgeDetailWidth(2_000, 1_600), 1_280);
});

// @covers pull-requests-and-issues: Home detail preview stacks in a narrow area
test('the Home preview stacks under the list when the area is too narrow for both', () => {
	assert.equal(forgeDetailLayout(undefined), 'side');
	assert.equal(forgeDetailLayout(600), 'side');
	assert.equal(forgeDetailLayout(599), 'stacked');
	assert.equal(forgeDetailLayout(560), 'stacked');
});

// ── Account filter ─────────────────────────────────────────────────────

const GITHUB_ORIGIN = 'https://github.com';
const giteaAccount = { sourceId: 'com.terminay.gitea/forge', origin: ORIGIN };
const githubAccount = { sourceId: 'com.terminay.github/forge', origin: GITHUB_ORIGIN };
const accountSources = [
	{
		sourceId: giteaAccount.sourceId,
		displayName: 'Gitea',
		kinds: ['pullRequest', 'issue'] as const,
		settings: { pullRequestsOnHome: true, issuesOnHome: true },
	},
	{
		sourceId: githubAccount.sourceId,
		displayName: 'GitHub',
		kinds: ['pullRequest', 'issue'] as const,
		settings: { pullRequestsOnHome: true, issuesOnHome: false },
	},
];
const accountsAnswer = [
	{
		sourceId: giteaAccount.sourceId,
		accounts: [
			{ origin: ORIGIN, login: 'alice', state: 'ready' },
			{ origin: 'https://old.example', login: 'alice', state: 'rejected' },
		],
	},
	{ sourceId: githubAccount.sourceId, accounts: [{ origin: GITHUB_ORIGIN, login: 'alice', state: 'ready' }] },
];

test('a remembered account round-trips; a malformed one reads as All accounts', () => {
	const stored = JSON.stringify({ scope: 'all', state: 'open', group: 'repo', account: giteaAccount });
	assert.deepEqual(readPreferences('pullRequest', stored).account, giteaAccount);
	for (const account of [
		null,
		'gitea',
		{ sourceId: '', origin: ORIGIN },
		{ sourceId: 'x', origin: 'http://insecure.example' },
		{ sourceId: 'x' },
	])
		assert.equal(readPreferences('pullRequest', JSON.stringify({ account })).account, null, JSON.stringify(account));
});

test('the account control offers ready accounts of sources that show the kind on Home', () => {
	const pulls = homeAccountOptions(accountsAnswer, accountSources, 'pullRequest');
	assert.deepEqual(
		pulls.map((option) => option.label),
		[`alice · ${new URL(ORIGIN).host} (Gitea)`, 'alice · github.com (GitHub)'],
	);
	const issues = homeAccountOptions(accountsAnswer, accountSources, 'issue');
	assert.deepEqual(
		issues.map((option) => option.account),
		[giteaAccount],
		'GitHub does not show issues on Home',
	);
	assert.deepEqual(homeAccountOptions(accountsAnswer, [], 'pullRequest'), [], 'an unknown source offers nothing');
});

test('the effective account', () => {
	const two: ForgeAccountOption[] = homeAccountOptions(accountsAnswer, accountSources, 'pullRequest');
	const one = two.slice(0, 1);
	assert.equal(effectiveAccount(null, two, false), null);
	assert.deepEqual(effectiveAccount(giteaAccount, two, false), giteaAccount);
	assert.deepEqual(effectiveAccount(giteaAccount, undefined, false), giteaAccount, 'before the accounts answer');
	assert.equal(effectiveAccount(giteaAccount, two, true), null, 'a repository focus shows every account');
	assert.equal(effectiveAccount(giteaAccount, one, false), null, 'fewer than two accounts');
	assert.equal(effectiveAccount({ sourceId: 'gone/forge', origin: ORIGIN }, two, false), null, 'a missing account');
});

test('an item belongs to the account of its source and origin', () => {
	assert.ok(belongsToAccount({ sourceId: giteaAccount.sourceId, reference: { origin: ORIGIN } }, giteaAccount));
	assert.ok(!belongsToAccount({ sourceId: giteaAccount.sourceId, reference: { origin: GITHUB_ORIGIN } }, giteaAccount));
	assert.ok(!belongsToAccount({ sourceId: githubAccount.sourceId, reference: { origin: ORIGIN } }, giteaAccount));
});

test('a source that failed as a whole is named without an empty origin (#1469)', () => {
	assert.equal(
		failedSourcesText([{ sourceId: 's', origin: '', state: 'failed', error: 'did not answer' }], new Map([['s', 'Gitea']])),
		'Gitea could not be reached: did not answer',
	);
});
