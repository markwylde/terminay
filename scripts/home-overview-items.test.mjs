import assert from 'node:assert/strict';
import test from 'node:test';
import { buildHomeOverview as buildOverview } from '../src/workspace/homeOverviewModel.ts';
import { buildWorkflowRows } from '../src/workspace/workflows/workflowsHomeModel.ts';

/**
 * The Home overview's listed items: Needs you, workflows, pull requests, bots,
 * bot sessions, and the run history. Fixtures are the shapes the window holds.
 */

/** The overview, with its workflow rows built as the window builds them. */
function buildHomeOverview({ workflowsByServer, ...input }) {
	return buildOverview({
		...input,
		workflowRows: buildWorkflowRows(
			input.sources,
			new Map([...(workflowsByServer ?? [])].map(([id, all]) => [id, { all }])),
			input.bots ?? [],
			input.now ?? Date.now(),
		),
	});
}

function project(id, title = id) {
	return { color: '#336699', emoji: '', id, title };
}

function panel(projectId, panelId, overrides = {}) {
	return {
		color: '#336699',
		emoji: '',
		isAgentStatus: false,
		kind: 'terminal',
		panelId,
		projectEmoji: '',
		projectId,
		projectTitle: projectId,
		status: 'idle',
		title: panelId,
		...overrides,
	};
}

function agent(entryId, state, overrides = {}) {
	return {
		active: true,
		activationTerminalSessionId: null,
		activeTools: [],
		agentId: entryId,
		entryId,
		inProcess: false,
		kind: 'root',
		lastEventKind: 'turn.started',
		lastEventSequence: 1,
		provider: 'terminay/claude-code',
		providerDisplayName: 'Claude Code',
		sessionId: `sess-${entryId}`,
		state,
		stateStartedAt: 0,
		terminalSessionId: null,
		unread: false,
		updatedAt: 10,
		...overrides,
	};
}

function source(overrides = {}) {
	return {
		serverId: 'server-a',
		serverLabel: 'Local',
		available: true,
		hasInventory: true,
		projects: [],
		inventoryByProject: {},
		agentsByProject: {},
		...overrides,
	};
}

function step(id, status, overrides = {}) {
	return {
		id,
		title: id,
		prompt: '',
		icon: 'code',
		status,
		note: '',
		startedAt: null,
		endedAt: null,
		...overrides,
	};
}

function workflow(sessionId, steps, overrides = {}) {
	return {
		id: `wf-${sessionId}`,
		owner: { kind: 'terminal', sessionId },
		projectId: '',
		endedAt: null,
		sessionId,
		state: 'attached',
		resumeStepId: null,
		unfinished: true,
		workflow: {
			id: `wf-${sessionId}`,
			name: `Workflow ${sessionId}`,
			title: '',
			pullRequestUrl: '',
			openingPrompt: '',
			templateId: null,
			createdAt: 0,
			// Each step waits on the one before, as a normalised flat workflow does.
			steps: steps.map((step, index) => ({
				after: index === 0 ? [] : [steps[index - 1].id],
				...step,
			})),
		},
		...overrides,
	};
}

function bot(id, overrides = {}) {
	return {
		serverId: 'server-a',
		serverLabel: 'Local',
		bot: { id, name: id, colour: '#7cc4ff', avatar: '' },
		sessions: [],
		environment: 'running',
		...overrides,
	};
}

function session(id, state, startedAt, overrides = {}) {
	return {
		id,
		botId: 'b',
		origin: { kind: 'chat' },
		state,
		startedAt,
		endedAt: null,
		permission: null,
		permissions: [],
		queuedMessage: null,
		...overrides,
	};
}

const terminals = {
	'p-a': [
		panel('p-a', 't1', { sessionId: 's1', folderId: 'f1' }),
		panel('p-a', 't2', { sessionId: 's2', folderId: 'f1' }),
		panel('p-a', 't3', { sessionId: 's3', folderId: 'f2' }),
		panel('p-a', 't4', { sessionId: 's4', folderId: 'f3' }),
	],
};

// @covers workspace-dashboard: Needs you widget
test('Needs you lists agents, bot sessions, and workflow inputs oldest first, then failures', () => {
	const overview = buildHomeOverview({
		sources: [
			source({
				projects: [project('p-a')],
				inventoryByProject: terminals,
				agentsByProject: {
					'p-a': [
						agent('waiting', 'waiting', {
							activationTerminalSessionId: 's1',
							stateStartedAt: 300,
						}),
						agent('working', 'working', { activationTerminalSessionId: 's2' }),
					],
				},
			}),
		],
		bots: [
			bot('b', {
				sessions: [
					session('ask', 'running', 200, {
						permission: { toolCall: { title: 'git push' } },
					}),
					session('done', 'completed', 50),
				],
			}),
		],
		workflowsByServer: new Map([
			[
				'server-a',
				[
					workflow('s3', [step('review', 'needs_input', { startedAt: 100 })]),
					workflow('s4', [
						step('build', 'failed', { startedAt: 10, endedAt: 20 }),
					]),
				],
			],
		]),
		now: 1_000,
	});
	const items = overview.attention.items;
	assert.deepEqual(
		items.map((item) => item.kind),
		['workflow', 'bot', 'agent', 'workflow'],
	);
	assert.equal(items[1].summary, 'Wants to run: git push');
	assert.equal(items[3].workflow.sessionId, 's4');
});

// @covers workspace-dashboard: Workflows widget
test('workflows rank alert, running, other unfinished, then finished newest first', () => {
	const overview = buildHomeOverview({
		sources: [
			source({ projects: [project('p-a')], inventoryByProject: terminals }),
		],
		workflowsByServer: new Map([
			[
				'server-a',
				[
					workflow('s1', [
						step('a', 'done', { endedAt: 5 }),
						step('b', 'done', { endedAt: 50 }),
					]),
					workflow('s2', [
						step('a', 'done'),
						step('b', 'running', { startedAt: 400 }),
						step('c', 'not_started'),
					]),
					workflow('s3', [step('a', 'not_started')]),
					workflow('s4', [
						step('a', 'failed', { endedAt: 9 }),
						step('b', 'not_started'),
					]),
					workflow('gone', [step('a', 'running')]),
				],
			],
		]),
		now: 1_000,
	});
	const items = overview.workflows.items;
	assert.deepEqual(
		items.map((item) => [item.sessionId, item.rank]),
		[
			['s4', 'alert'],
			['s2', 'running'],
			['s3', 'unfinished'],
			['s1', 'finished'],
		],
	);
	const running = items[1];
	assert.deepEqual(running.current, { title: 'b', status: 'running' });
	assert.equal(running.currentStartedAt, 400);
	assert.equal(running.summary.done, 1);
	assert.equal(running.summary.total, 3);
	// A failed step is the current step when nothing is active, and has no time.
	assert.deepEqual(items[0].current, { title: 'a', status: 'failed' });
	assert.equal(items[0].currentStartedAt, undefined);
	// Otherwise the first step not done.
	assert.deepEqual(items[2].current, { title: 'a', status: 'not_started' });
	assert.equal(items[3].finishedAt, 50);
});

test('an unrestorable workflow is listed as an alert', () => {
	const overview = buildHomeOverview({
		sources: [
			source({ projects: [project('p-a')], inventoryByProject: terminals }),
		],
		workflowsByServer: new Map([
			['server-a', [{ ...workflow('s1', []), workflow: undefined, state: 'unrestorable' }]],
		]),
	});
	assert.equal(overview.workflows.items[0].rank, 'alert');
	assert.equal(
		overview.workflows.items[0].summary.label,
		'Workflow could not be restored',
	);
});

// @covers workspace-dashboard: Pull requests widget
test('pull requests: one row per folder, open and draft only, failing first', () => {
	const facts = (state, checks) => ({
		pullRequest: { number: 7, title: `PR ${state}`, state },
		...(checks === undefined ? {} : { checks }),
	});
	const overview = buildHomeOverview({
		sources: [
			source({
				projects: [project('p-a')],
				inventoryByProject: {
					'p-a': [
						panel('p-a', 'a1', {
							folderId: 'f1',
							worktree: facts('open', {
								failed: 0,
								passed: 3,
								pending: 0,
								skipped: 0,
								total: 3,
							}),
						}),
						panel('p-a', 'a2', { folderId: 'f1', worktree: facts('open') }),
						panel('p-a', 'b1', { folderId: 'f2', worktree: facts('draft') }),
						panel('p-a', 'c1', { folderId: 'f3', worktree: facts('merged') }),
						panel('p-a', 'd1', {
							folderId: 'f4',
							worktree: facts('open', {
								failed: 1,
								passed: 3,
								pending: 0,
								skipped: 0,
								total: 4,
							}),
						}),
					],
				},
			}),
		],
	});
	const items = overview.pullRequests.items;
	assert.deepEqual(
		items.map((item) => item.panelId),
		['d1', 'a1', 'b1'],
	);
	assert.equal(items[2].draft, true);
	assert.equal(items[2].checks, undefined, 'no check data reads as No checks');
});

test('workflows and pull requests name servers whose panels are not held', () => {
	const overview = buildHomeOverview({
		sources: [
			source({ projects: [project('p-a')], inventoryByProject: terminals }),
			source({
				serverId: 'server-b',
				serverLabel: 'Remote',
				hasInventory: false,
			}),
		],
		workflowsByServer: new Map([
			['server-a', [workflow('s1', [step('a', 'running')])]],
			['server-b', [workflow('s1', [step('a', 'running')])]],
		]),
	});
	assert.equal(overview.workflows.items.length, 1);
	assert.equal(overview.workflows.items[0].serverLabel, 'Local');
	assert.deepEqual(
		overview.workflows.unavailable.map((item) => [
			item.serverLabel,
			item.reason,
		]),
		[['Remote', 'not-held']],
	);
	assert.deepEqual(
		overview.pullRequests.unavailable,
		overview.workflows.unavailable,
	);
});

test('equal bot ids on two servers stay two bots, each named with its server', () => {
	const overview = buildHomeOverview({
		sources: [
			source(),
			source({ serverId: 'server-b', serverLabel: 'Remote' }),
		],
		bots: [
			bot('same'),
			bot('same', { serverId: 'server-b', serverLabel: 'Remote' }),
		],
	});
	const keys = overview.bots.items.map((item) => item.key);
	assert.equal(new Set(keys).size, 2);
	assert.deepEqual(overview.bots.items.map((item) => item.serverLabel).sort(), [
		'Local',
		'Remote',
	]);
});

test('bots lead with those that need the user and expose the soonest trigger', () => {
	const overview = buildHomeOverview({
		sources: [source()],
		bots: [
			bot('idle', { nextTrigger: { name: 'Nightly', at: 500 } }),
			bot('asking', {
				sessions: [session('x', 'needs-you', 1)],
				nextTrigger: { name: 'Hourly', at: 100 },
			}),
		],
	});
	assert.equal(overview.bots.items[0].bot.id, 'asking');
	assert.equal(overview.bots.items[0].needsYou, 1);
	assert.equal(overview.bots.nextTrigger?.nextTrigger.name, 'Hourly');
});

// @covers terminay-bots: Ranked bot lists break ties by the server's order
test("bots of equal activity keep the server's bot order", () => {
	const overview = buildHomeOverview({
		sources: [source()],
		bots: [bot('Cal'), bot('Ada'), bot('Bea')],
	});
	assert.deepEqual(
		overview.bots.items.map((item) => item.bot.id),
		['Cal', 'Ada', 'Bea'],
	);
});

test('bot sessions are listed newest first across bots', () => {
	const overview = buildHomeOverview({
		sources: [source()],
		bots: [
			bot('one', {
				sessions: [session('a', 'completed', 10), session('b', 'failed', 30)],
			}),
			bot('two', { sessions: [session('c', 'running', 20)] }),
		],
	});
	assert.deepEqual(
		overview.botSessions.map((item) => item.sessionId),
		['b', 'c', 'a'],
	);
});

test('remember executions stay out of Needs you, the bot cards and bot sessions', () => {
	const remember = { kind: 'remember', messageId: 'm'.repeat(24) };
	const overview = buildHomeOverview({
		sources: [source()],
		bots: [
			bot('quiet', {
				sessions: [
					session('r-run', 'running', 40, { origin: remember }),
					session('r-ask', 'needs-you', 30, {
						origin: remember,
						permission: { id: 'p', options: [], toolCall: { title: 'ls' } },
					}),
					session('chat', 'completed', 10),
				],
			}),
		],
	});
	assert.deepEqual(
		overview.attention.items.filter((item) => item.kind === 'bot'),
		[],
	);
	assert.equal(overview.bots.items[0].activity, 'idle');
	assert.equal(overview.bots.items[0].needsYou, 0);
	assert.deepEqual(
		overview.botSessions.map((item) => item.sessionId),
		['chat'],
	);
});

// @covers workspace-dashboard: Run history widget
test('run success rate counts succeeded over succeeded, failed, and timed out', () => {
	const outcomes = [
		...Array(26).fill('success'),
		'failure',
		'timed-out',
		'skipped',
		'running',
		'success',
	];
	const overview = buildHomeOverview({
		sources: [source()],
		automationSources: [
			{
				serverId: 'server-a',
				serverLabel: 'Local',
				available: true,
				automations: [],
				runs: outcomes.map((outcome, index) => ({
					runId: `r${index}`,
					automationId: 'a',
					automationName: 'Hourly',
					startedAt: 1_000 - index,
					outcome,
				})),
			},
		],
	});
	const history = overview.automations.history;
	assert.equal(history.runs.length, 30, 'only the last thirty runs');
	assert.equal(history.succeeded, 26);
	assert.equal(history.failed, 2);
	assert.equal(history.skipped, 1);
	assert.equal(history.running, 1);
	assert.equal(Math.round((history.successRate ?? 0) * 100), 93);
});

// @covers workspace-dashboard: Run history widget
test('no finished runs, no rate', () => {
	const overview = buildHomeOverview({ sources: [source()] });
	assert.equal(overview.automations.history.successRate, undefined);
});

test('project items carry their counts and tab totals', () => {
	const overview = buildHomeOverview({
		sources: [
			source({
				projects: [project('p-a', 'Alpha')],
				inventoryByProject: terminals,
			}),
		],
	});
	assert.equal(overview.projectItems[0].title, 'Alpha');
	assert.equal(overview.projectItems[0].tabs, 4);
	assert.equal(overview.projectItems[0].terminals, 4);
});

test('a workflow item carries its title, and an unrestorable one has none', () => {
	const titled = workflow('s1', [step('a', 'running')]);
	titled.workflow.title = '#35 Login lockout';
	const overview = buildHomeOverview({
		sources: [
			source({ projects: [project('p-a')], inventoryByProject: terminals }),
		],
		workflowsByServer: new Map([
			[
				'server-a',
				[
					titled,
					workflow('s2', [step('a', 'running')]),
					{ ...workflow('s3', []), workflow: undefined, state: 'unrestorable' },
				],
			],
		]),
	});
	const titles = new Map(
		overview.workflows.items.map((item) => [item.sessionId, item.title]),
	);
	assert.deepEqual(
		[titles.get('s1'), titles.get('s2'), titles.get('s3')],
		['#35 Login lockout', '', undefined],
	);
});

test("a workflow item carries its folder's pull request, shared by every workflow in the folder", () => {
	const facts = {
		pullRequest: { number: 285, title: 'Lockout', url: 'https://forge.test/a/b/pulls/285', state: 'open' },
		checks: { failed: 2, passed: 12, pending: 2, skipped: 0, total: 16 },
	};
	const overview = buildHomeOverview({
		sources: [
			source({
				projects: [project('p-a')],
				inventoryByProject: {
					'p-a': [
						panel('p-a', 'a1', { sessionId: 's1', folderId: 'f1', worktree: facts }),
						panel('p-a', 'a2', { sessionId: 's2', folderId: 'f1', worktree: facts }),
						panel('p-a', 'b1', { sessionId: 's3', folderId: 'f2' }),
						panel('p-a', 'c1', { sessionId: 's4', folderId: 'f1', worktree: facts }),
					],
				},
			}),
		],
		workflowsByServer: new Map([
			[
				'server-a',
				[
					workflow('s1', [step('a', 'running')]),
					workflow('s2', [step('a', 'done')]),
					workflow('s3', [step('a', 'running')]),
					{ ...workflow('s4', []), workflow: undefined, state: 'unrestorable' },
				],
			],
		]),
	});
	const bySession = new Map(overview.workflows.items.map((item) => [item.sessionId, item.pullRequest]));
	assert.match(bySession.get('s1'), /^PR #285 · 2 failed/);
	assert.equal(bySession.get('s2'), bySession.get('s1'));
	assert.equal(bySession.get('s3'), undefined, 'a folder without facts gives none');
	assert.equal(bySession.get('s4'), undefined, 'an unrestorable workflow shows none');
});

// @covers workspace-dashboard: Workflows widget
test('a bot workflow is listed and can need you; a closed terminal one never does', () => {
	const ask = [step('ask', 'needs_input', { startedAt: 100 })];
	const now = 10_000;
	const overview = buildHomeOverview({
		sources: [source({ projects: [project('p-a')], inventoryByProject: terminals })],
		bots: [bot('b')],
		workflowsByServer: new Map([
			['server-a', [
				{ ...workflow('', ask), id: 'wf-bot', owner: { kind: 'bot', botId: 'b' } },
				{ ...workflow('gone', ask), id: 'wf-closed', projectId: 'p-a', endedAt: 200 },
			]],
		]),
		now,
	});
	const items = overview.workflows.items;
	assert.deepEqual(items.map((item) => [item.owner, item.rank, item.botId]), [['bot', 'alert', 'b'], ['closed', 'unfinished', undefined]]);
	assert.equal(items[1].current, undefined);
	assert.match(items[1].summary.label, /^Terminal closed/);
	assert.deepEqual(overview.attention.items.map((item) => item.workflow?.key), ['server-a:wf-bot']);
});
