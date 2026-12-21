import assert from 'node:assert/strict';
import test from 'node:test';
import {
	applyWorkflowsHomeView,
	buildWorkflowRows,
	isHighlighted,
	needsYouCount,
	homeWorkflowLabel,
	UNRESTORABLE_WORKFLOW_NAME,
	workflowRowContext,
	workflowRowLabel,
	workflowTone,
} from '../src/workspace/workflows/workflowsHomeModel.ts';
import {
	DEFAULT_WORKFLOWS_HOME_VIEW,
	isDefaultWorkflowsHomeView,
	parseWorkflowsHomeView,
	readWorkflowsHomeView,
	WORKFLOWS_HOME_VIEW_KEY,
	writeWorkflowsHomeView,
} from '../src/workspace/workflows/workflowsHomeView.ts';

const step = (id, status, extra = {}) => ({
	id,
	title: `Step ${id}`,
	prompt: '',
	icon: '',
	status,
	note: '',
	startedAt: null,
	endedAt: null,
	...extra,
});
const attached = (sessionId, name, steps) => ({
	id: `wf-${sessionId}`,
	owner: { kind: 'terminal', sessionId },
	projectId: '',
	endedAt: null,
	sessionId,
	state: 'attached',
	workflow: { id: `wf-${sessionId}`, name, title: '', pullRequestUrl: '', openingPrompt: '', templateId: null, createdAt: 0, steps },
	resumeStepId: null,
	unfinished: true,
});
const terminal = (panelId, title = panelId) => ({
	panelId,
	kind: 'terminal',
	title,
	color: '#000000',
	emoji: '',
	isAgentStatus: false,
	status: 'idle',
	sessionId: `session-${panelId}`,
});
const source = (serverId, projects) => ({
	serverId,
	serverLabel: serverId,
	projects: projects.map(([id, title]) => ({ id, title, color: '#123456', emoji: '' })),
	inventoryByProject: Object.fromEntries(projects.map(([id, , panels]) => [id, panels])),
});
const server = (...views) => ({ all: views });
const view = (overrides = {}) => ({ ...DEFAULT_WORKFLOWS_HOME_VIEW, ...overrides });

// A window: project A with two terminals that have workflows and one that has
// none; project B with one.
const sources = [
	source('s1', [
		['a', 'Alpha', [terminal('a1', 'claude · pairing'), terminal('a2'), terminal('a3')]],
		['b', 'Beta', [terminal('b1')]],
	]),
];
const workflows = new Map([
	[
		's1',
		server(
			attached('session-a1', 'OpenSpec', [
				step('1', 'done', { startedAt: 1000, endedAt: 2000 }),
				step('2', 'running', { startedAt: 3000 }),
			]),
			attached('session-a2', 'Release', [step('1', 'failed', { startedAt: 500, endedAt: 900 })]),
			attached('session-b1', 'OpenSpec', [
				step('1', 'done', { startedAt: 100, endedAt: 200 }),
				step('2', 'done', { startedAt: 200, endedAt: 400 }),
			]),
			// No dashboard panel holds this session.
			attached('session-elsewhere', 'Hidden', [step('1', 'running')]),
		),
	],
]);
const rows = buildWorkflowRows(sources, workflows);

// @covers workspace-dashboard: Workflows section lists the window's workflows
test('1.1 workflows join to the dashboard rows of their terminals', () => {
	assert.deepEqual(
		rows.map((row) => [row.key, row.projectTitle, row.ownerTitle, row.name]),
		[
			['s1:wf-session-a1', 'Alpha', 'claude · pairing', 'OpenSpec'],
			['s1:wf-session-a2', 'Alpha', 'a2', 'Release'],
			['s1:wf-session-b1', 'Beta', 'b1', 'OpenSpec'],
		],
	);
	assert.equal(rows[0].panel.panelId, 'a1');
	assert.equal(rows[0].lastChange, 3000);
	assert.equal(rows[0].done, 1);
	assert.equal(rows[0].fraction, 0.5);
});

// @covers workspace-dashboard: Workflows section lists the window's workflows
test('1.1 a workflow whose terminal the dashboard does not list is dropped', () => {
	assert.equal(rows.some((row) => row.sessionId === 'session-elsewhere'), false);
});

test('1.1 the same session id on two servers stays two rows', () => {
	const two = buildWorkflowRows(
		[source('x', [['p', 'P', [terminal('t')]]]), source('y', [['p', 'P', [terminal('t')]]])],
		new Map([
			['x', server(attached('session-t', 'One', [step('1', 'running')]))],
			['y', server(attached('session-t', 'Two', [step('1', 'done')]))],
		]),
	);
	assert.deepEqual(
		two.map((row) => [row.key, row.name, row.projectKey]),
		[
			['x:wf-session-t', 'One', 'x:p'],
			['y:wf-session-t', 'Two', 'y:p'],
		],
	);
});

// @covers workspace-dashboard: Workflow tone
test('1.1 tones, including failed beside running and unrestorable', () => {
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'failed'), step('2', 'running')])), 'alert');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'needs_input')])), 'alert');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'done'), step('2', 'running')])), 'running');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'done')])), 'done');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'done'), step('2', 'not_started')])), 'idle');
	assert.equal(workflowTone({ ...attached('s', '', []), state: 'unrestorable' }), 'alert');
	assert.deepEqual(
		['running', 'needs_input', 'failed', 'done', 'not_started'].map(isHighlighted),
		[true, true, true, false, false],
	);
});

// @covers workspace-dashboard: Unrestorable workflow column
test('1.1 an unrestorable workflow is named and needs the user', () => {
	const [row] = buildWorkflowRows(
		[source('s', [['p', 'Proj', [terminal('t', 'build')]]])],
		new Map([['s', server({ ...attached('session-t', '', []), workflow: undefined, state: 'unrestorable' })]]),
	);
	assert.equal(row.name, UNRESTORABLE_WORKFLOW_NAME);
	assert.equal(row.tone, 'alert');
	assert.equal(row.total, 0);
	assert.equal(applyWorkflowsHomeView([row], view({ text: 'build' })).shown.length, 1);
	assert.equal(applyWorkflowsHomeView([row], view({ text: 'proj' })).shown.length, 1);
});

// @covers workspace-dashboard: Workflows text filter
test('1.2 the text filter matches name, terminal title, and project, ignoring case', () => {
	assert.deepEqual(applyWorkflowsHomeView(rows, view({ text: 'PAIRING' })).shown.map((r) => r.key), ['s1:wf-session-a1']);
	assert.deepEqual(applyWorkflowsHomeView(rows, view({ text: 'release' })).shown.map((r) => r.key), ['s1:wf-session-a2']);
	assert.deepEqual(applyWorkflowsHomeView(rows, view({ text: 'beta' })).shown.map((r) => r.key), ['s1:wf-session-b1']);
	assert.equal(applyWorkflowsHomeView(rows, view({ text: 'beta' })).total, 3);
});

// @covers workspace-dashboard: Workflows status filter
test('1.2 status filters combine, and none means every status', () => {
	assert.equal(applyWorkflowsHomeView(rows, view()).shown.length, 3);
	assert.deepEqual(
		applyWorkflowsHomeView(rows, view({ statuses: ['alert', 'running'] })).shown.map((r) => r.tone),
		['alert', 'running'],
	);
	assert.deepEqual(applyWorkflowsHomeView(rows, view({ statuses: ['done'] })).shown.map((r) => r.tone), ['done']);
});

// @covers workspace-dashboard: Workflows project filter
test('1.2 leaving a project out hides it and narrows the counts', () => {
	const model = applyWorkflowsHomeView(rows, view({ excludedProjects: ['s1:a'] }));
	assert.deepEqual(model.shown.map((r) => r.projectTitle), ['Beta']);
	assert.deepEqual(model.statusCounts, { alert: 0, running: 0, done: 1 });
	assert.deepEqual(
		model.projects.map((p) => [p.title, p.count, p.included]),
		[
			['Alpha', 2, false],
			['Beta', 1, true],
		],
	);
});

// @covers workspace-dashboard: Workflows project filter
test('1.2 a project the device has not seen is included', () => {
	const model = applyWorkflowsHomeView(rows, view({ excludedProjects: ['s1:gone'] }));
	assert.equal(model.shown.length, 3);
});

// @covers workspace-dashboard: Show finished toggle
test('1.2 show finished off hides done workflows', () => {
	const model = applyWorkflowsHomeView(rows, view({ showFinished: false }));
	assert.equal(model.shown.some((r) => r.tone === 'done'), false);
	assert.equal(model.statusCounts.done, 1);
});

test('1.2 the needs-you count ignores the filters', () => {
	assert.equal(needsYouCount(rows), 1);
});

// @covers workspace-dashboard: Workflows sort
test('1.3 sorts', () => {
	const keys = (sort) => applyWorkflowsHomeView(rows, view({ sort })).shown.map((r) => r.sessionId);
	assert.deepEqual(keys('attention'), ['session-a2', 'session-a1', 'session-b1']);
	assert.deepEqual(keys('recent'), ['session-a1', 'session-a2', 'session-b1']);
	assert.deepEqual(keys('progress'), ['session-b1', 'session-a1', 'session-a2']);
	// By label; without titles those are the terminals' titles: a2, b1, claude · pairing.
	assert.deepEqual(keys('name'), ['session-a2', 'session-b1', 'session-a1']);
});

// @covers workspace-dashboard: Workflows sort
test('1.3 a workflow with no step times sorts last by recency', () => {
	const fresh = buildWorkflowRows(
		[source('s', [['p', 'P', [terminal('n'), terminal('o')]]])],
		new Map([
			[
				's',
				server(
					attached('session-n', 'New', [step('1', 'not_started')]),
					attached('session-o', 'Old', [step('1', 'done', { startedAt: 1, endedAt: 2 })]),
				),
			],
		]),
	);
	assert.deepEqual(
		applyWorkflowsHomeView(fresh, view({ sort: 'recent' })).shown.map((r) => r.name),
		['Old', 'New'],
	);
});

// @covers workspace-dashboard: Workflows grouping
test('1.3 grouping by project and by workflow, ordered by first member, with counts', () => {
	const byProject = applyWorkflowsHomeView(rows, view({ group: 'project', folded: ['s1:b'] }));
	assert.deepEqual(
		byProject.groups.map((g) => [g.key, g.title, g.rows.length, g.counts, g.folded]),
		[
			['s1:a', 'Alpha', 2, { alert: 1, running: 1, done: 0 }, false],
			['s1:b', 'Beta', 1, { alert: 0, running: 0, done: 1 }, true],
		],
	);
	const byWorkflow = applyWorkflowsHomeView(rows, view({ group: 'workflow' }));
	assert.deepEqual(
		byWorkflow.groups.map((g) => [g.title, g.rows.map((r) => r.sessionId)]),
		[
			['Release', ['session-a2']],
			['OpenSpec', ['session-a1', 'session-b1']],
		],
	);
	assert.equal(applyWorkflowsHomeView(rows, view()).groups, undefined);
});

function memoryStorage(initial) {
	const map = new Map(initial === undefined ? [] : [[WORKFLOWS_HOME_VIEW_KEY, initial]]);
	return {
		getItem: (key) => (map.has(key) ? map.get(key) : null),
		setItem: (key, value) => map.set(key, value),
		map,
	};
}

// @covers workspace-dashboard: Workflows view is per-device and remembered
test('2.1 a view round-trips through storage', () => {
	const storage = memoryStorage();
	const chosen = view({ view: 'list', group: 'project', layout: 'rows', statuses: ['alert'], excludedProjects: ['s:p'], folded: ['s:p'], notes: 'current', narrow: true, showFinished: false, sort: 'name', text: 'x' });
	writeWorkflowsHomeView(chosen, storage);
	assert.deepEqual(readWorkflowsHomeView(storage), chosen);
});

// @covers workspace-dashboard: Workflows view is per-device and remembered
test('2.1 corrupt and partial records fall back field by field', () => {
	assert.deepEqual(readWorkflowsHomeView(memoryStorage('{not json')), DEFAULT_WORKFLOWS_HOME_VIEW);
	assert.deepEqual(readWorkflowsHomeView(memoryStorage(undefined)), DEFAULT_WORKFLOWS_HOME_VIEW);
	const partial = parseWorkflowsHomeView({ group: 'rows', layout: 'rows', statuses: ['alert', 'bogus'], narrow: 'yes', folded: [1, 'k', 'k'] });
	assert.equal(partial.group, 'none');
	assert.equal(partial.layout, 'rows');
	assert.deepEqual(partial.statuses, ['alert']);
	assert.equal(partial.narrow, false);
	assert.deepEqual(partial.folded, ['k']);
	assert.deepEqual(parseWorkflowsHomeView([]), DEFAULT_WORKFLOWS_HOME_VIEW);
});

// @covers workspace-dashboard: Workflows view is per-device and remembered
test('2.1 throwing storage yields the defaults and no error', () => {
	const throwing = {
		getItem() {
			throw new Error('denied');
		},
		setItem() {
			throw new Error('full');
		},
	};
	assert.deepEqual(readWorkflowsHomeView(throwing), DEFAULT_WORKFLOWS_HOME_VIEW);
	assert.doesNotThrow(() => writeWorkflowsHomeView(view({ narrow: true }), throwing));
	assert.deepEqual(readWorkflowsHomeView(undefined), DEFAULT_WORKFLOWS_HOME_VIEW);
});

// @covers workspace-dashboard: Reset view
test('2.1 reset is the default view', () => {
	assert.equal(isDefaultWorkflowsHomeView(DEFAULT_WORKFLOWS_HOME_VIEW), true);
	assert.equal(isDefaultWorkflowsHomeView(view({ group: 'project' })), false);
	assert.deepEqual(DEFAULT_WORKFLOWS_HOME_VIEW, {
		view: 'stack',
		text: '',
		statuses: [],
		excludedProjects: [],
		group: 'none',
		layout: 'side',
		sort: 'attention',
		notes: 'full',
		showFinished: true,
		narrow: false,
		folded: [],
	});
});

// @covers workspace-dashboard: Workflows views
// @covers collection-pages: The chosen view is remembered per page on the device
test('2.2 the view is stack by default, kept when known, and unknown falls back', () => {
	assert.equal(DEFAULT_WORKFLOWS_HOME_VIEW.view, 'stack');
	for (const known of ['stack', 'columns', 'list'])
		assert.equal(parseWorkflowsHomeView({ view: known }).view, known);
	for (const unknown of ['grid', 'board', '', 3, null, ['list']])
		assert.equal(parseWorkflowsHomeView({ view: unknown, group: 'project' }).view, 'stack');
	// A record from before the view existed opens in Stack and keeps the rest.
	const old = parseWorkflowsHomeView({ group: 'project', layout: 'rows' });
	assert.equal(old.view, 'stack');
	assert.equal(old.layout, 'rows');
	const storage = memoryStorage(JSON.stringify({ view: 'columns' }));
	assert.equal(readWorkflowsHomeView(storage).view, 'columns');
});

// @covers workspace-dashboard: Reset view
test('2.2 a view other than Stack is a change, and reset returns to Stack', () => {
	assert.equal(isDefaultWorkflowsHomeView(view({ view: 'columns' })), false);
	assert.equal(isDefaultWorkflowsHomeView(view({ view: 'list' })), false);
	assert.equal(isDefaultWorkflowsHomeView(parseWorkflowsHomeView({ view: 'stack' })), true);
	assert.equal(isDefaultWorkflowsHomeView(parseWorkflowsHomeView({ view: 'grid' })), true);
});

// skip-workflow-steps

test('a skipped step counts as done for tone, progress, finished, and sort', () => {
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'done'), step('2', 'skipped')])), 'done');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'skipped')])), 'done');
	assert.equal(workflowTone(attached('s', 'n', [step('1', 'skipped'), step('2', 'not_started')])), 'idle');
	assert.equal(isHighlighted('skipped'), false);
	const skippedRows = buildWorkflowRows(
		[source('s1', [['a', 'Alpha', [terminal('x'), terminal('y')]]])],
		new Map([
			[
				's1',
				server(
					attached('session-x', 'Skips', [step('1', 'done'), step('2', 'skipped', { note: 'n/a' })]),
					attached('session-y', 'Half', [step('1', 'done'), step('2', 'not_started')]),
				),
			],
		]),
	);
	assert.deepEqual(
		skippedRows.map((row) => [row.sessionId, row.done, row.fraction, row.tone]),
		[
			['session-x', 2, 1, 'done'],
			['session-y', 1, 0.5, 'idle'],
		],
	);
	assert.deepEqual(applyWorkflowsHomeView(skippedRows, view({ showFinished: false })).shown.map((r) => r.sessionId), ['session-y']);
	assert.deepEqual(applyWorkflowsHomeView(skippedRows, view({ sort: 'progress' })).shown.map((r) => r.sessionId), ['session-x', 'session-y']);
});

// workflow titles

const titled = (sessionId, name, title) => {
	const value = attached(sessionId, name, [step('1', 'running')]);
	return { ...value, workflow: { ...value.workflow, title } };
};
const titledRows = (...entries) =>
	buildWorkflowRows(
		[source('s', [['p', 'Proj', entries.map(([panel, title]) => terminal(panel, title))]])],
		new Map([['s', server(...entries.map(([panel, , name, title]) => titled(`session-${panel}`, name, title)))]]),
	);

// @covers workspace-dashboard: A workflow's label on Home
test('a label is the title, else the terminal title, and nothing is said twice', () => {
	assert.equal(homeWorkflowLabel({ title: '', name: 'Flow', owner: 'terminal', ownerTitle: 'issue-35' }), 'issue-35');
	const [withTitle, without, sameAsName, sameAsTerminal] = titledRows(
		['t1', 'issue-35', 'Flow', 'Login lockout'],
		['t2', 'issue-36', 'Flow', ''],
		['t3', 'issue-37', 'Flow', 'Flow'],
		['t4', 'issue-38', 'Flow', 'issue-38'],
	);
	assert.deepEqual([withTitle, without, sameAsName, sameAsTerminal].map(workflowRowLabel), ['Login lockout', 'issue-36', 'Flow', 'issue-38']);
	assert.deepEqual(workflowRowContext(withTitle, 'none'), { name: 'Flow', ownerTitle: 'issue-35' });
	assert.deepEqual(workflowRowContext(withTitle, 'workflow'), { ownerTitle: 'issue-35' });
	assert.deepEqual(workflowRowContext(without, 'none'), { name: 'Flow' });
	assert.deepEqual(workflowRowContext(sameAsName, 'none'), { ownerTitle: 'issue-37' });
	assert.deepEqual(workflowRowContext(sameAsTerminal, 'project'), { name: 'Flow' });
	// A terminal named after the routine is still shown under another label.
	const [named] = titledRows(['t5', 'Flow', 'Flow', 'Lockout']);
	assert.deepEqual(workflowRowContext(named, 'workflow'), { ownerTitle: 'Flow' });
});

// @covers workspace-dashboard: Workflows text filter
test('the text filter matches titles, the name sort follows labels, and grouping stays by name', () => {
	const list = titledRows(
		['t1', 'a', 'Flow', 'Zebra'],
		['t2', 'b', 'Flow', 'Apple'],
		['t3', 'm', 'Other', ''],
	);
	assert.deepEqual(applyWorkflowsHomeView(list, view({ text: 'zEb' })).shown.map((r) => r.title), ['Zebra']);
	assert.deepEqual(applyWorkflowsHomeView(list, view({ sort: 'name' })).shown.map(workflowRowLabel), ['Apple', 'm', 'Zebra']);
	assert.deepEqual(
		applyWorkflowsHomeView(list, view({ group: 'workflow', sort: 'name' })).groups.map((g) => [g.title, g.rows.length]),
		[['Flow', 2], ['Other', 1]],
	);
});

// @covers workspace-dashboard: A workflow's pull request on Home
test("rows carry the folder's pull request through the dashboard's panel row (#1093)", () => {
	const facts = {
		pullRequest: { number: 285, title: 'Lockout', url: 'https://forge.test/a/b/pulls/285', state: 'open' },
		checks: { failed: 1, passed: 3, pending: 0, skipped: 0, total: 4 },
	};
	const withPr = { ...terminal('a1'), folderId: 'f1', worktree: facts };
	const rows = buildWorkflowRows(
		[source('s1', [['a', 'Alpha', [withPr, { ...terminal('a2'), folderId: 'f1', worktree: facts }, terminal('a3')]]])],
		new Map([
			[
				's1',
				server(
					attached('session-a1', 'One', [step('1', 'running')]),
					attached('session-a2', 'Two', [step('1', 'running')]),
					attached('session-a3', 'Three', [step('1', 'running')]),
				),
			],
		]),
	);
	const byTerminal = new Map(rows.map((row) => [row.ownerTitle, row.pullRequest]));
	assert.equal(byTerminal.get('a1').chip, 'PR #285');
	assert.deepEqual(byTerminal.get('a2'), byTerminal.get('a1'));
	assert.match(byTerminal.get('a1').words, /1/);
	assert.equal(byTerminal.get('a3'), undefined);
});

const NOW = 100 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const owned = (id, steps, extra = {}, more = {}) => {
	const value = attached('', 'Flow', steps);
	return { ...value, id, owner: { kind: 'bot', botId: 'bird' }, ...extra, workflow: { ...value.workflow, id, ...more } };
};

// @covers workspace-dashboard: Workflows section lists the window's workflows
test('a terminal has a row per workflow, and bots and ended workflows are listed for a day', () => {
	const bots = [{ serverId: 's1', bot: { id: 'bird', name: 'Bird', colour: '#abcdef' } }];
	const closed = (id, endedAt, projectId = 'a') =>
		owned(id, [step('1', 'needs_input', { startedAt: 1 })], { owner: { kind: 'terminal', sessionId: 'gone' }, sessionId: 'gone', projectId, endedAt });
	const list = buildWorkflowRows(
		[source('s1', [['a', 'Alpha', [terminal('a1', 'issues')]]])],
		new Map([['s1', server(
			owned('w1', [step('1', 'running')], { owner: { kind: 'terminal', sessionId: 'session-a1' }, sessionId: 'session-a1' }, { title: '#12' }),
			owned('w2', [step('1', 'done')], { owner: { kind: 'terminal', sessionId: 'session-a1' }, sessionId: 'session-a1' }, { title: '#15' }),
			owned('bot-now', [step('1', 'failed')], {}, { title: 'Tidy' }),
			owned('bot-old', [step('1', 'done', { startedAt: 1, endedAt: NOW - 25 * HOUR })]),
			owned('other-bot', [step('1', 'running')], { owner: { kind: 'bot', botId: 'unknown' } }),
			closed('closed-now', NOW - HOUR),
			closed('closed-old', NOW - 25 * HOUR),
			closed('closed-elsewhere', NOW - HOUR, 'z'),
		)]]),
		bots,
		NOW,
	);
	assert.deepEqual(
		list.map((row) => [row.view.id, row.owner, row.ownerTitle, row.projectTitle]),
		[
			['w1', 'terminal', 'issues', 'Alpha'],
			['w2', 'terminal', 'issues', 'Alpha'],
			['bot-now', 'bot', 'Bird', 'Bird'],
			['closed-now', 'ended', 'Ended', 'Alpha'],
		],
	);
	// A bot's can need the user; nobody is left to answer an ended one.
	assert.deepEqual(list.map((row) => row.tone), ['running', 'done', 'alert', 'idle']);
	assert.equal(needsYouCount(list), 1);
	const groups = applyWorkflowsHomeView(list, view({ group: 'project' })).groups;
	assert.deepEqual(groups.map((group) => [group.title, group.rows.length]).sort(), [['Alpha', 3], ['Bird', 1]]);
});

// @covers workspace-dashboard: Opening a workflow's terminal
// @covers workspace-dashboard: Unrestorable workflow column
test('an ended workflow whose tab is still open names and opens it, and an unrestorable one needs nobody', () => {
	const ended = { owner: { kind: 'terminal', sessionId: 'session-a1' }, sessionId: 'session-a1', projectId: 'a', endedAt: NOW - HOUR };
	const list = buildWorkflowRows(
		[source('s1', [['a', 'Alpha', [terminal('a1', 'issues')]]])],
		new Map([['s1', server(
			owned('w1', [step('1', 'failed')], ended),
			{ ...ended, id: 'w2', state: 'unrestorable' },
		)]]),
		[],
		NOW,
	);
	assert.deepEqual(
		list.map((row) => [row.owner, row.ownerTitle, row.panel?.sessionId, row.tone]),
		[['ended', 'issues', 'session-a1', 'idle'], ['ended', 'issues', 'session-a1', 'idle']],
	);
	// It is where its tab is now, even when its last project has closed.
	const [moved] = buildWorkflowRows(
		[source('s1', [['b', 'Beta', [terminal('a1', 'issues')]]])],
		new Map([['s1', server(owned('w1', [step('1', 'failed')], ended))]]),
		[],
		NOW,
	);
	assert.equal(moved.projectTitle, 'Beta');
});

// @covers workspace-dashboard: A workflow's label on Home
test('an untitled workflow with no terminal to name is called by its name', () => {
	assert.equal(homeWorkflowLabel({ title: '', name: 'Flow', owner: 'bot', ownerTitle: 'Bird' }), 'Flow');
	assert.equal(homeWorkflowLabel({ title: '', name: 'Flow', owner: 'ended', ownerTitle: 'Ended' }), 'Flow');
	assert.equal(homeWorkflowLabel({ title: '', name: 'Flow', owner: 'ended', ownerTitle: 'issues' }), 'issues');
	assert.equal(homeWorkflowLabel({ title: 'Tidy', name: 'Flow', owner: 'bot', ownerTitle: 'Bird' }), 'Tidy');
});

// @covers workflow-owners: A workflow can name its pull request
// @covers workspace-dashboard: A workflow's pull request on Home
test('a named pull request takes the folder one\'s place, with checks only where they are known', () => {
	const url = 'https://forge.test/a/b/pulls/1377';
	const known = {
		pullRequest: { number: 1377, title: 'Owners', url, state: 'open' },
		checks: { failed: 0, passed: 0, pending: 41, skipped: 0, total: 41 },
	};
	const folder = { pullRequest: { number: 9, title: 'Other', url: 'https://forge.test/a/b/pulls/9', state: 'open' } };
	const rowOf = (pullRequestUrl, panels) =>
		buildWorkflowRows(
			[source('s1', [['a', 'Alpha', panels]])],
			new Map([['s1', server(owned('w', [step('1', 'running')], { owner: { kind: 'terminal', sessionId: 'session-a1' }, sessionId: 'session-a1' }, { pullRequestUrl }))]]),
		)[0].pullRequest;
	const mine = { ...terminal('a1'), worktree: folder };
	assert.match(rowOf(url, [mine, { ...terminal('a2'), worktree: known }]).words, /PR #1377.*41 running/);
	const unknown = rowOf(url, [mine]);
	assert.deepEqual([unknown.chip, unknown.url, unknown.checks], ['PR #1377', url, undefined]);
	assert.equal(rowOf('https://forge.test/no-number', [mine]).chip, 'Pull request');
	assert.equal(rowOf('', [mine]).chip, 'PR #9');
});
