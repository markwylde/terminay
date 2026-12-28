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
const testDirectory = await mkdtemp(join(process.cwd(), '.workflows-home-ui-test-'));
process.on('exit', () => rmSync(testDirectory, { recursive: true, force: true }));

async function bundle(entryPoint, outputName, source) {
	const outputPath = join(testDirectory, outputName);
	await build({
		...(source === undefined
			? { entryPoints: [entryPoint] }
			: { stdin: { contents: source, resolveDir: process.cwd(), loader: 'ts' } }),
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react', 'react-dom'],
		loader: { '.css': 'empty' },
		alias: {
			'@terminay/client-core': './packages/client-core/src/index.ts',
			'@terminay/protocol': './packages/protocol/src/index.ts',
			// From source: the fast CI gate runs before any package is built.
			'@terminay/design-system': './packages/design-system/src/index.ts',
		},
		logLevel: 'silent',
	});
	return require(outputPath);
}

// The section draws design-system parts, which need the root that every
// window has. It comes from the same bundle, so both share one context.
const { WorkflowsHome, WorkflowsDisplayOptions, DesignRoot, ConfirmProvider, deleteWorkflowBody } = await bundle(
	undefined,
	'home.cjs',
	"export * from './src/workspace/workflows/WorkflowsHome.tsx'; export { deleteWorkflowBody } from './src/workspace/workflows/WorkflowDelete.tsx'; export { DesignRoot, ConfirmProvider } from '@terminay/design-system';",
);
const model = await bundle('src/workspace/workflows/workflowsHomeModel.ts', 'model.cjs');
const viewModule = await bundle('src/workspace/workflows/workflowsHomeView.ts', 'view.cjs');
const { HomeView } = await bundle('src/workspace/HomeView.tsx', 'home-view.cjs');

const NOW = 10_000_000;
const MIN = 60_000;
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
const attached = (sessionId, name, steps, openingPrompt = '') => ({
	id: `wf-${sessionId}`,
	owner: { kind: 'terminal', sessionId },
	projectId: '',
	endedAt: null,
	sessionId,
	state: 'attached',
	workflow: {
		id: `wf-${sessionId}`,
		name,
		title: '',
		pullRequestUrl: '',
		openingPrompt,
		templateId: null,
		createdAt: 0,
		// Steps given without dependencies run in order.
		steps: steps.map((item, index) => ({ after: index === 0 ? [] : [steps[index - 1].id], ...item })),
	},
	resumeStepId: null,
	unfinished: true,
});
const unrestorable = (sessionId) => ({ ...attached(sessionId, '', []), workflow: undefined, state: 'unrestorable' });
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
const rowsFor = (projects, views) =>
	model.buildWorkflowRows(
		[
			{
				serverId: 's',
				serverLabel: 's',
				projects: projects.map(([id, title]) => ({ id, title, color: '#123456', emoji: '' })),
				inventoryByProject: Object.fromEntries(projects.map(([id, , panels]) => [id, panels])),
			},
		],
		new Map([['s', { all: views }]]),
	);

const running = attached(
	'session-a1',
	'OpenSpec: Propose → Ship',
	[
		step('1', 'done', { note: 'Proposed', startedAt: NOW - 20 * MIN, endedAt: NOW - 19 * MIN }),
		step('2', 'done', { note: 'Reviewed', startedAt: NOW - 19 * MIN, endedAt: NOW - 18 * MIN }),
		step('3', 'done', { note: 'Amended', startedAt: NOW - 18 * MIN, endedAt: NOW - 17 * MIN }),
		step('4', 'running', { note: 'Editing', startedAt: NOW - 14 * MIN }),
		step('5', 'not_started'),
		step('6', 'not_started'),
		step('7', 'not_started'),
	],
	'Build the thing',
);
const failing = attached('session-a2', 'Release beta', [
	step('1', 'failed', { note: 'notarytool: Invalid', startedAt: NOW - 5 * MIN, endedAt: NOW - 4 * MIN }),
	step('2', 'running', { note: 'Retrying', startedAt: NOW - MIN }),
	step('3', 'done', { note: 'Old note' }),
]);
const finished = attached('session-b1', 'OpenSpec: Propose → Ship', [
	step('1', 'done', { note: '<img src=x onerror=alert(1)>', startedAt: NOW - 60 * MIN, endedAt: NOW - 30 * MIN }),
]);
const rows = rowsFor(
	[
		['a', 'Alpha', [terminal('a1', 'claude · pairing'), terminal('a2', 'release')]],
		['b', 'Beta', [terminal('b1', 'deps')]],
	],
	[running, failing, finished],
);
// Most cases below are of Columns; the Stack and List cases say so.
const view = (overrides = {}) => ({ ...viewModule.DEFAULT_WORKFLOWS_HOME_VIEW, view: 'columns', ...overrides });
const render = (props = {}) =>
	renderToStaticMarkup(
		React.createElement(
			DesignRoot,
			null,
			React.createElement(ConfirmProvider, null, React.createElement(WorkflowsHome, {
				rows,
				loading: false,
				onOpen: () => {},
				onDelete: async () => {},
				onOpenSettings: () => {},
				now: NOW,
				initialView: view(),
				...props,
			})),
		),
	);
const count = (html, needle) => html.split(needle).length - 1;

test('3.1 every workflow is a column naming its project and terminal', () => {
	const html = render();
	assert.equal(count(html, 'data-workflows-home-column='), 3);
	assert.match(html, /data-workflows-home-count="true">3<span class="tds-hd-sep" aria-hidden="true">·<\/span><button type="button" class="tds-hd-alert" data-workflows-home-alert="true">1 needs you<\/button>/);
	assert.match(html, /claude · pairing/);
	assert.match(html, /Alpha/);
	// The heading is the open control (#839): an untitled workflow's label is its terminal, said once.
	assert.match(html, /<button type="button" aria-label="release, open terminal" data-workflows-home-open="release" class="tds-button workflows-home__title" data-kind="quiet"><span class="workflow-name">release<\/span><\/button>/);
	assert.doesNotMatch(html, />Open<\/button>/);
});

// @covers workspace-dashboard: Workflow column content
test('3.1 a column shows progress, the brief, notes, and the running time', () => {
	const html = render({ initialView: view({ text: 'pairing' }) });
	assert.match(html, /3 of 7 done · 20m elapsed/);
	assert.match(html, /<summary>Brief<\/summary><p class="workflow-text">Build the thing<\/p>/);
	for (const note of ['Proposed', 'Reviewed', 'Amended', 'Editing']) assert.match(html, new RegExp(note));
	assert.match(html, /workflow-step workflow-step--active" data-status="running"/);
	assert.match(html, /<span class="workflow-step-time">14m<\/span>/);
});

// @covers workspace-dashboard: Workflow tone
test('3.1 a failed step and a running step are both highlighted, and the column needs you', () => {
	const html = render({ initialView: view({ text: 'release' }) });
	assert.equal(count(html, 'workflow-step--active'), 2);
	assert.match(html, /data-tone="alert"/);
	assert.match(html, /aria-label="release, needs you"/);
});

// @covers workspace-dashboard: Workflows density
test('3.1 Current only keeps the notes of failed, running and waiting steps only', () => {
	const html = render({ initialView: view({ text: 'release', notes: 'current' }) });
	assert.match(html, /notarytool: Invalid/);
	assert.match(html, /Retrying/);
	assert.doesNotMatch(html, /Old note/);
	assert.match(html, /workflows-home--notes-current/);
});

// @covers workspace-dashboard: Workflow column content
test('3.1 notes are text, never markup', () => {
	const html = render({ initialView: view({ text: 'deps' }) });
	assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
	assert.doesNotMatch(html, /<img/);
	assert.match(html, /1 of 1 done · finished/);
});

// @covers workspace-dashboard: Workflows status filter
// @covers collection-pages: Filter narrows, and shows what it narrowed
test('3.1 a status filter shows as a removable chip and on the Filter button', () => {
	const html = render({ initialView: view({ statuses: ['alert'] }) });
	assert.match(html, /aria-label="Remove filter: Needs you" data-workflows-home-chip="status:alert"/);
	assert.match(html, /data-workflows-home-filter="true"[^>]*>.*?Filter<span class="tds-filter-on">1<\/span>/);
	// One chip offers no Clear.
	assert.doesNotMatch(html, /tds-chip-clear/);
	assert.equal(count(html, 'data-workflows-home-column='), 1);
	const two = render({ initialView: view({ statuses: ['alert', 'running'] }) });
	assert.equal(count(two, 'data-workflows-home-chip='), 2);
	assert.match(two, /class="tds-chip-clear">Clear</);
});

// @covers workspace-dashboard: Workflows frame on a wide pane
test('3.1 projects left out show as chips naming the projects kept', () => {
	const html = render({ initialView: view({ excludedProjects: ['s:b'] }) });
	assert.match(html, /aria-label="Remove filter: Project: Alpha" data-workflows-home-chip="project:Alpha"/);
	assert.doesNotMatch(html, /project:Beta/);
	assert.equal(count(html, 'data-workflows-home-column='), 2);
	// A project this device has not seen does not count as a filter.
	const unseen = render({ initialView: view({ excludedProjects: ['s:zzz'] }) });
	assert.doesNotMatch(unseen, /tds-coll-bar|data-workflows-home-chip/);
	// Every project left out still says so, so it can be taken off.
	const none = render({ initialView: view({ excludedProjects: ['s:a', 's:b'] }) });
	assert.match(none, /data-workflows-home-chip="project:none"/);
});

// @covers workspace-dashboard: Workflows group layout
test('3.1 grouping by project in rows: one row per project, columns do not repeat the project', () => {
	const html = render({ initialView: view({ group: 'project', layout: 'rows' }) });
	assert.match(html, /data-workflows-home-layout="rows"/);
	assert.equal(count(html, 'data-workflows-home-group='), 2);
	assert.equal(count(html, 'workflows-home__row-scroller'), 2);
	assert.equal(count(html, 'class="workflows-home__project"'), 0);
	assert.match(html, /1 need you<\/span><span>1 working/);
	// Each group is headed by the shared heading, its kind before its name.
	assert.match(html, /class="tds-group-kind">Project<\/span><span class="tds-group-name tds-cut">Alpha<\/span><span class="tds-group-count">2</);
});

// @covers workspace-dashboard: Workflows grouping
test('3.1 grouping by workflow drops the repeated name from columns, keeping their labels', () => {
	const html = render({ initialView: view({ group: 'workflow' }) });
	assert.match(html, /data-workflows-home-layout="side"/);
	assert.match(html, /data-workflows-home-group="OpenSpec: Propose → Ship"/);
	assert.equal(count(html, 'class="workflow-subname"'), 0);
	assert.match(html, /class="workflow-name">claude · pairing</);
});

// @covers workspace-dashboard: Folding a group
test('3.1 a folded group keeps its header and a dial per workflow, and says it is collapsed', () => {
	const html = render({ initialView: view({ group: 'project', folded: ['s:a'] }) });
	assert.match(html, /data-workflows-home-fold="Alpha"><button type="button" class="tds-group-fold" aria-expanded="false">/);
	assert.match(html, /data-workflows-home-fold="Beta"><button type="button" class="tds-group-fold" aria-expanded="true">/);
	assert.equal(count(html, 'data-workflow-dial='), 2);
	assert.equal(count(html, 'data-workflows-home-column='), 1);
});

// @covers workspace-dashboard: Workflows section loading and empty states
test('3.1 loading, empty, and no-match states', () => {
	assert.match(render({ rows: [], loading: true }), /data-workflows-home-state="loading"/);
	const empty = render({ rows: [] });
	assert.match(empty, /data-workflows-home-state="empty"/);
	assert.match(empty, /Launch one from a terminal’s Command bar/);
	assert.equal(count(empty, 'Open Settings › Workflows</button>'), 1);
	const none = render({ initialView: view({ text: 'zzz' }) });
	assert.match(none, /data-workflows-home-state="no-match"/);
	assert.match(none, /data-workflows-home-count="true">3</);
	// The text keeps the search open.
	assert.match(none, /aria-label="Filter workflows"[^>]*value="zzz"|value="zzz"[^>]*aria-label="Filter workflows"/);
});

// @covers workspace-dashboard: Unrestorable workflow column
test('3.1 an unrestorable workflow says so and needs you', () => {
	const broken = rowsFor([['p', 'Proj', [terminal('t', 'build')]]], [unrestorable('session-t')]);
	const html = render({ rows: broken });
	assert.match(html, /This workflow could not be restored\./);
	assert.match(html, /aria-label="Workflow could not be restored, build, needs you"/);
	// Its heading is its only control, and opens the terminal.
	assert.match(html, /aria-label="Workflow could not be restored, open terminal build" data-workflows-home-open="build" class="tds-button workflows-home__title" data-kind="quiet"><span class="workflow-name">Workflow could not be restored<\/span><\/button>/);
	assert.equal(count(html, 'data-workflows-home-open='), 1);
});

test('3.2 fifty workflows render as fifty columns quickly', () => {
	const panels = Array.from({ length: 50 }, (_, index) => terminal(`t${index}`));
	const views = panels.map((panel) => attached(panel.sessionId, 'OpenSpec', running.workflow.steps));
	const many = rowsFor([['p', 'Proj', panels]], views);
	// One warm-up render, then the fastest of three, so a cold JIT or a busy
	// CI runner cannot fail a render that is fast (flake hunt 36398).
	let html = render({ rows: many });
	let took = Infinity;
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const started = performance.now();
		html = render({ rows: many });
		took = Math.min(took, performance.now() - started);
	}
	assert.equal(count(html, 'data-workflows-home-column='), 50);
	assert.ok(took < 1000, `rendered fifty columns in ${Math.round(took)}ms`);
});

// @covers workspace-dashboard: Workflows needing the user are counted on the sidebar
test('4.1 the Home sidebar lists its sections and shows the workflows badge in its name', () => {
	const html = renderToStaticMarkup(
		React.createElement(
			HomeView,
			{
				currentSection: 'workflows',
				isActive: true,
				isSidebarVisible: true,
				onDismissSidebar: () => {},
				onOpenSection: () => {},
				onSidebarWidthCommit: () => {},
				sidebarWidth: 220,
				sectionBadges: { workflows: { count: 2, label: '2 workflows need you' } },
			},
			null,
		),
	);
	const order = [...html.matchAll(/data-terminay-home-section-tab="([a-zA-Z]+)"/g)].map((match) => match[1]);
	assert.deepEqual(order, ['home', 'whatsNew', 'tabs', 'bots', 'automations', 'workflows', 'recordings', 'pullRequests', 'issues']);
	assert.match(html, /aria-label="Workflows, 2 workflows need you"/);
	assert.match(html, /data-terminay-home-section-badge="workflows">2</);
});

// @covers workspace-dashboard: Workflows needing the user are counted on the sidebar
test('4.1 no badge when nothing needs you', () => {
	const html = renderToStaticMarkup(
		React.createElement(
			HomeView,
			{
				currentSection: 'home',
				isActive: true,
				isSidebarVisible: true,
				onDismissSidebar: () => {},
				onOpenSection: () => {},
				onSidebarWidthCommit: () => {},
				sidebarWidth: 220,
				sectionBadges: { workflows: { count: 0, label: '0 workflows need you' } },
			},
			null,
		),
	);
	assert.doesNotMatch(html, /data-terminay-home-section-badge/);
});

// dag-workflows 5.6: Home's columns draw the panel's arrangement.
// @covers workspace-dashboard: Workflow column content
test('a column draws steps that run alongside each other as a bracket, as the panel does', () => {
	const reviews = attached('session-a1', 'Reviews', [
		step('propose', 'done', { title: 'Propose', after: [] }),
		step('codex', 'running', { title: 'Codex review', after: ['propose'], startedAt: NOW - MIN }),
		step('specs', 'needs_input', { title: 'Spec review', after: ['propose'], startedAt: NOW - MIN }),
		step('amend', 'not_started', { title: 'Amend', after: ['codex', 'specs'] }),
	]);
	const html = render({
		rows: rowsFor([['a', 'Alpha', [terminal('a1', 'claude · pairing')]]], [reviews]),
	});
	assert.equal(count(html, 'class="workflow-group '), 1);
	assert.match(html, /class="workflow-group workflow-group--alert"/);
	assert.equal(count(html, 'class="workflow-track"'), 2);
	assert.doesNotMatch(html, /workflow-step-after/);
});

// workflow titles
// @covers workspace-dashboard: A workflow's label on Home
test('a titled column leads with its title, then its name and terminal', () => {
	const value = { ...running, workflow: { ...running.workflow, title: '#35 <Login>' } };
	const html = render({ rows: rowsFor([['a', 'Alpha', [terminal('a1', 'issue-35')]]], [value]) });
	assert.match(html, /class="workflow-name">#35 &lt;Login&gt;<\/span><\/button><span class="workflow-subname">OpenSpec: Propose → Ship<\/span><span class="workflows-home__terminal">issue-35</);
	assert.match(html, /aria-label="#35 &lt;Login&gt;, issue-35/);
	assert.match(html, /aria-label="#35 &lt;Login&gt;, open terminal issue-35" data-workflows-home-open="issue-35"/);
});

test('the Workflows widget names an idle workflow once, with escaped text', async () => {
	const { WorkflowsWidget } = await bundle('src/workspace/homeOverviewWidgets.tsx', 'widgets.cjs');
	for (const title of ['#35 <Login>', '']) {
		const workflow = {
			key: 's:wf-session-a1', owner: 'terminal', name: 'Flow', panelId: 'a1', sessionId: 'session-a1',
			serverId: 's', projectId: 'a', ownerTitle: 'issue-35', title,
			rank: 'idle', steps: ['not_started'],
			summary: { total: 1, done: 0, tone: 'idle' },
		};
		const html = renderToStaticMarkup(React.createElement(WorkflowsWidget, {
			overview: { workflows: { items: [workflow] } }, actions: {}, now: NOW,
		}));
		const label = title === '' ? 'issue-35' : '#35 &lt;Login&gt;';
		assert.equal(html.split(label).length - 1, 1, html);
		assert.doesNotMatch(html, /<Login>/);
	}
});

// home-workflow-widget-titles
test('the Workflows and Needs you widgets lead with the label, then the step', async () => {
	const { WorkflowsWidget, NeedsYouWidget } = await bundle('src/workspace/homeOverviewWidgets.tsx', 'widgets.cjs');
	const item = (overrides = {}) => ({
		key: 's:wf-session-a1', owner: 'terminal', name: 'Flow', panelId: 'a1', sessionId: 'session-a1',
		serverId: 's', projectId: 'a', projectTitle: 'quackui', ownerTitle: 'issue-35', title: '#35 <Login>',
		rank: 'running', steps: ['done', 'running'],
		summary: { total: 2, done: 1, tone: 'running' },
		current: { title: 'Implement', status: 'running' },
		...overrides,
	});
	const lines = (html) => [
		html.match(/class="tds-row-title tds-row-press">(.*?)<\/button>/)?.[1],
		html.match(/class="home-workflow__line">(.*?)<\/span>/)?.[1].replace(/<!-- -->/g, ''),
	];
	const row = (overrides) => lines(renderToStaticMarkup(React.createElement(WorkflowsWidget, {
		overview: { workflows: { items: [item(overrides)] } }, actions: {}, now: NOW,
	})));
	const label = '#35 &lt;Login&gt;';
	assert.deepEqual(row({}), [label, 'Implement']);
	assert.deepEqual(row({ current: { title: 'Approve', status: 'needs_input' } }), [label, 'Approve needs you']);
	assert.deepEqual(row({ current: { title: 'Tests', status: 'failed' } }), [label, 'Tests failed']);
	assert.deepEqual(row({ rank: 'idle', current: { title: 'Plan', status: 'not_started' } }), [label, 'Plan is next']);
	assert.deepEqual(row({ rank: 'finished', current: undefined }), [label, 'All 2 steps done']);
	assert.deepEqual(row({ rank: 'idle', current: undefined, steps: [] }), [label, undefined]);
	assert.deepEqual(row({ title: '' }), ['issue-35', 'Implement']);
	assert.deepEqual(row({ title: undefined, current: undefined, rank: 'alert' }), ['Workflow could not be restored', 'issue-35']);

	const needs = renderToStaticMarkup(React.createElement(NeedsYouWidget, {
		overview: { attention: { items: [{ kind: 'workflow', key: 'w', serverId: 's', since: NOW, workflow: item({ current: { title: 'Approve', status: 'needs_input' } }) }] } },
		actions: {}, now: NOW,
	}));
	assert.deepEqual(lines(needs), [label, 'Approve needs you · quackui']);
});

// collection-pages-share-one-frame: the frame, and the Stack, Columns and List views.

// @covers workspace-dashboard: Workflows frame on a wide pane
// @covers collection-pages: Collection pages share one frame
// @covers collection-pages: Header actions in one order
test('the header holds the count and Search, Filter and Display; nothing stands under it until used', () => {
	const html = render({ initialView: view({ view: 'stack' }) });
	const header = html.slice(html.indexOf('class="tds-hd"'), html.indexOf('</div>', html.indexOf('tds-hd-actions')));
	const order = ['data-workflows-home-search-toggle', 'data-workflows-home-filter', 'data-workflows-home-display'].map((hook) => header.indexOf(hook));
	assert.ok(order.every((at) => at > 0), 'every control is in the header');
	assert.deepEqual([...order].sort((x, y) => x - y), order, 'Search, Filter, Display in that order');
	assert.match(header, /aria-label="Search workflows"[^>]*aria-expanded="false"|aria-expanded="false"[^>]*aria-label="Search workflows"/);
	// No search card, quick filters, view switch or toolbar menus.
	assert.doesNotMatch(html, /tds-coll-bar|tds-coll-quick|tds-views|data-workflows-home-projects|workflows-home__toolbar/);
	assert.doesNotMatch(html, /data-workflows-home-options-toggle/);
	// Reset view is at Display's foot, never in the header, changed or not.
	assert.doesNotMatch(html, /Reset view/);
	assert.doesNotMatch(render({ initialView: view({ view: 'list' }) }), /Reset view/);
	// No alert while nothing needs the user: Beta has none.
	const calm = render({ initialView: view({ excludedProjects: ['s:a'] }) });
	assert.doesNotMatch(calm, /data-workflows-home-alert/);
});

// @covers workspace-dashboard: Workflows frame on a wide pane
// @covers collection-pages: Display holds how items are drawn
test('Display dims Layout, Notes and Narrow columns off Columns, saying they apply to Columns', () => {
	const display = (overrides) =>
		renderToStaticMarkup(
			React.createElement(DesignRoot, null, React.createElement(WorkflowsDisplayOptions, { view: view(overrides), onChange: () => {} })),
		);
	for (const mode of ['stack', 'list']) {
		const html = display({ view: mode, group: 'project' });
		assert.equal(count(html, 'Applies to Columns'), 3, mode);
		assert.match(html, /aria-disabled="true"[^>]*data-workflows-home-menu="layout"/);
		assert.match(html, /aria-disabled="true"[^>]*data-workflows-home-menu="notes"/);
		assert.match(html, /aria-disabled="true"[^>]*data-workflows-home-toggle="narrow"/);
		assert.doesNotMatch(html, /aria-disabled="true"[^>]*data-workflows-home-toggle="finished"/);
	}
	const columns = display({ view: 'columns', group: 'project' });
	assert.doesNotMatch(columns, /Applies to Columns|aria-disabled/);
	// Ungrouped Columns has no layout to choose.
	assert.match(display({ view: 'columns' }), /Applies when grouped/);
	// Narrow, the section is always Columns stacked: no Layout or Narrow columns, nothing dimmed.
	const narrow = renderToStaticMarkup(
		React.createElement(DesignRoot, null, React.createElement(WorkflowsDisplayOptions, { view: view({ view: 'stack', group: 'project' }), compact: true, onChange: () => {} })),
	);
	assert.doesNotMatch(narrow, /data-workflows-home-menu="layout"|data-workflows-home-toggle="narrow"|aria-disabled/);
	assert.match(narrow, /data-workflows-home-menu="notes"/);
});

// @covers workspace-dashboard: A Stack card's progress line
// @covers workspace-dashboard: Workflows Stack view shows the workflow bar
test('Stack: a long card per workflow with its status, title, template, project, time and the collapsed strip', () => {
	const html = render({ initialView: view({ view: 'stack' }) });
	assert.match(html, /data-workflows-home-layout="stack"/);
	assert.equal(count(html, 'data-workflows-home-card='), 3);
	assert.equal(count(html, 'data-workflows-home-column='), 0);
	const card = html.slice(html.indexOf('data-workflows-home-card="claude · pairing"'));
	// The title opens the terminal, as the column's heading does.
	assert.match(card, /<button type="button" class="tds-coll-card-title tds-coll-card-press" aria-label="claude · pairing, open terminal" data-workflows-home-open="claude · pairing">claude · pairing<\/button>/);
	assert.match(card, /tds-coll-card-detail tds-cut">OpenSpec: Propose → Ship</);
	// The project, the current step and the time share one line, the time last.
	assert.match(card, /tds-coll-card-detail tds-cut"><span class="workflows-home__where"><span class="workflows-home__where-project">Alpha · <\/span><span class="workflow-strip-now"[^>]*><span><b>Step 4<\/b><\/span><\/span><span class="workflows-home__elapsed"> · 20m elapsed<\/span>/);
	assert.match(card, /data-status="working"><\/span><span>Working</);
	// The strip: the count and the small map, its words on the line above.
	assert.match(card, /<span class="workflow-strip-count">3\/7<\/span><svg class="workflow-strip-map"[\s\S]*?<\/svg><\/div>/);
	assert.doesNotMatch(card.slice(card.indexOf('data-workflows-home-strip'), card.indexOf('</li>')), /workflow-strip-now/);
	// Steps sits at the top right, after the status.
	assert.match(card, /<span class="tds-coll-card-status"><span class="workflows-home__card-end"><span class="tds-status">[\s\S]*?<\/span><\/span><button type="button" aria-expanded="false"[^>]*data-workflows-home-expand="claude · pairing"[^>]*>.*?Steps<\/button>/);
	assert.doesNotMatch(html, /data-workflows-home-map|workflow-station/);
	// Stack scrolls the page, so the page has no panes.
	assert.doesNotMatch(html, /tds-page-in tds-fixed/);
	assert.match(render(), /tds-page-in tds-fixed/);
	// The finished card says it is done and how long it took.
	assert.match(html, /Beta · <\/span><span class="workflow-strip-now"[^>]*>Finished<\/span><span class="workflows-home__elapsed"> · finished in 30m<\/span>/);
});

// @covers workspace-dashboard: Workflows Stack view shows the workflow bar
test('Stack: expanding one card shows its full map in a sideways box, read-only, and no other card', () => {
	const html = render({ initialView: view({ view: 'stack' }), initialExpanded: ['s:wf-session-a1'] });
	assert.equal(count(html, 'data-workflows-home-map'), 1);
	const mapId = html.match(/aria-expanded="true" aria-controls="(workflows-home-map-[^"]+)"[^>]*>.*?Steps</)?.[1];
	assert.ok(mapId, 'the expanded card controls its map');
	assert.ok(
		html.includes(`class="workflows-home__map" id="${mapId}" data-workflows-home-map="true"><div class="workflow-drawer-body"><div class="workflow-metro"`),
	);
	assert.equal(count(html, 'data-workflow-step-id='), 7);
	assert.match(html, /class="workflow-station-label">Step 4</);
	// No step actions: there is no client.
	assert.doesNotMatch(html, /Skip|Restore/);
	assert.equal(count(html, 'aria-expanded="false" aria-controls="workflows-home-map-'), 2);
});

test('Stack: grouped by project, each group is headed and its cards drop the project', () => {
	const html = render({ initialView: view({ view: 'stack', group: 'project', folded: ['s:b'] }) });
	assert.equal(count(html, 'data-workflows-home-group='), 2);
	assert.match(html, /data-workflows-home-fold="Alpha"><button type="button" class="tds-group-fold" aria-expanded="true">/);
	assert.match(html, /data-workflows-home-fold="Beta"><button type="button" class="tds-group-fold" aria-expanded="false">/);
	assert.equal(count(html, 'data-workflows-home-card='), 2);
	assert.doesNotMatch(html, /Alpha · /);
	assert.match(html, /<span class="workflows-home__where"><span class="workflow-strip-now"[^>]*>[\s\S]*?<\/span><span class="workflows-home__elapsed"> · 20m elapsed<\/span>/);
});

// @covers workspace-dashboard: Workflows views
test('List: one row per workflow under its headings, the title opening the terminal', () => {
	const html = render({ initialView: view({ view: 'list' }) });
	assert.match(html, /data-workflows-home-layout="list"/);
	assert.match(html, /<span>Workflow<\/span><span class="tds-col">Status<\/span><span class="tds-col" data-number="">Progress<\/span><span class="tds-col">Current step<\/span><span class="tds-col" data-number="">Elapsed<\/span>/);
	assert.equal(count(html, 'data-workflows-home-list-row='), 3);
	const row = html.slice(html.indexOf('data-workflows-home-list-row="claude · pairing"'));
	assert.match(row, /aria-label="claude · pairing, open terminal" data-workflows-home-open="claude · pairing">claude · pairing<\/button>/);
	assert.match(row, /<span>Working<\/span><\/span><\/span><span class="tds-col tds-cut" data-number="">3\/7<\/span><span class="tds-col tds-cut">Step 4<\/span><span class="tds-col tds-cut" data-number="">20m<\/span>/);
	// Filters, Show finished and sort hold in List as in every view.
	const filtered = render({ initialView: view({ view: 'list', showFinished: false }) });
	assert.equal(count(filtered, 'data-workflows-home-list-row='), 2);
	assert.ok(filtered.indexOf('list-row="release"') < filtered.indexOf('list-row="claude · pairing"'));
});

// @covers workspace-dashboard: Workflows views
test('an unrestorable workflow says so in Stack and in List', () => {
	const broken = rowsFor([['p', 'Proj', [terminal('t', 'build')]]], [unrestorable('session-t')]);
	const stack = render({ rows: broken, initialView: view({ view: 'stack' }) });
	assert.match(stack, /This workflow could not be restored\./);
	assert.match(stack, /Workflow could not be restored/);
	assert.doesNotMatch(stack, /data-workflows-home-expand/);
	const list = render({ rows: broken, initialView: view({ view: 'list' }) });
	assert.match(list, /<span class="tds-col tds-cut">Could not be restored<\/span>/);
});

test('narrow, the section shows Columns under the same header whatever view it remembers', () => {
	for (const mode of ['stack', 'list']) {
		const html = render({ initialView: view({ view: mode }), initialCompact: true });
		assert.match(html, /data-workflows-home-compact="true"/);
		assert.match(html, /data-workflows-home-view="columns"/);
		assert.equal(count(html, 'data-workflows-home-column='), 3);
		assert.doesNotMatch(html, /data-workflows-home-options-toggle|tds-coll-bar|tds-views/);
		for (const hook of ['data-workflows-home-search-toggle', 'data-workflows-home-filter', 'data-workflows-home-display'])
			assert.match(html, new RegExp(hook));
		assert.match(html, /data-workflows-home-count="true">3</);
	}
});

// workflow-pull-request-status (#1093): the folder's pull request beside each workflow.

const PR_FACTS = {
	pullRequest: { number: 285, title: 'Login <lockout>', url: 'https://forge.test/acme/app/pulls/285', state: 'open' },
	checks: { failed: 2, passed: 12, pending: 2, skipped: 0, total: 16 },
};
const MERGED_FACTS = {
	pullRequest: { number: 301, title: 'Release', url: 'https://forge.test/acme/app/pulls/301', state: 'merged', mergeable: false },
	checks: { failed: 0, passed: 4, pending: 0, skipped: 0, total: 4 },
};
const prRows = rowsFor(
	[
		[
			'a',
			'Alpha',
			[
				{ ...terminal('a1', 'claude · pairing'), folderId: 'f1', worktree: PR_FACTS },
				{ ...terminal('a2', 'release'), folderId: 'f2', worktree: MERGED_FACTS },
			],
		],
		['b', 'Beta', [{ ...terminal('b1', 'deps'), folderId: 'f3' }]],
	],
	[running, failing, finished],
);

// @covers workspace-dashboard: A workflow without a pull request
// @covers workspace-dashboard: A workflow's pull request on Home
test('a column shows its pull request link and checks after the progress line, and none without one', () => {
	const html = render({ rows: prRows });
	const pairing = html.slice(html.indexOf('data-workflows-home-column="claude · pairing"'));
	const column = pairing.slice(0, pairing.indexOf('</article>'));
	assert.ok(column.indexOf('workflow-progress') < column.indexOf('data-workflow-pull-request="285"'), 'after the progress line');
	assert.match(column, /aria-label="Pull request #285, open: Login &lt;lockout&gt;. Open in browser"/);
	assert.match(column, /title="#285 Login &lt;lockout&gt;\nopen"/);
	assert.match(column, /data-workflow-pull-request-open="285"[^>]*>.*?PR #285<\/button>/);
	assert.match(column, /workflow-pr__checks--failed" title="Checks: 2 failed, 12 passed, 2 pending" data-workflow-pull-request-checks="failed">/);
	assert.match(column, /2 failed/);
	assert.doesNotMatch(column, /Show checks/);
	const release = html.slice(html.indexOf('data-workflows-home-column="release"'));
	assert.match(release.slice(0, release.indexOf('</article>')), /PR #301<span class="workflow-pr__state">merged<\/span>/);
	assert.match(release, /Has merge conflicts/);
	const deps = html.slice(html.indexOf('data-workflows-home-column="deps"'));
	assert.doesNotMatch(deps.slice(0, deps.indexOf('</article>')), /data-workflow-pull-request/);
	assert.equal(count(html, 'data-workflow-pull-request='), 2);
});

test('an unrestorable column shows no pull request', () => {
	const broken = rowsFor(
		[['a', 'Alpha', [{ ...terminal('a1'), folderId: 'f1', worktree: PR_FACTS }]]],
		[unrestorable('session-a1')],
	);
	assert.doesNotMatch(render({ rows: broken }), /data-workflow-pull-request/);
	assert.doesNotMatch(render({ rows: broken, initialView: view({ view: 'stack' }) }), /data-workflow-pull-request/);
	assert.doesNotMatch(render({ rows: broken, initialView: view({ view: 'list' }) }), /PR #/);
});

test('an unrestorable workflow shows no pull request on a phone', async () => {
	const { WorkflowsCompactPage } = await bundle(
		undefined,
		'compact.cjs',
		"export { WorkflowsCompactPage } from './src/workspace/workflows/WorkflowsCompactPage.tsx';",
	);
	const broken = rowsFor(
		[['a', 'Alpha', [{ ...terminal('a1'), folderId: 'f1', worktree: PR_FACTS }]]],
		[unrestorable('session-a1')],
	);
	for (const detailKey of [undefined, 's:wf-session-a1']) {
		const html = renderToStaticMarkup(
			React.createElement(WorkflowsCompactPage, {
				rows: broken, loading: false, view: view(), onChange: () => {}, tab: 'all', onTab: () => {},
				detailKey, onDetail: () => {}, now: NOW, onOpen: () => {}, onOpenSettings: () => {},
			}),
		);
		assert.doesNotMatch(html, /PR #|data-workflow-pull-request/);
	}
});

// @covers workspace-dashboard: Opening a workflow's pull request
test("a Stack card shows the link in its body; a List row says it in its line", () => {
	const stack = render({ rows: prRows, initialView: view({ view: 'stack' }) });
	assert.match(stack, /class="tds-coll-card-body"><span class="workflow-pr" data-workflow-pull-request="285">/);
	assert.equal(count(stack, 'data-workflow-pull-request-open='), 2);
	const list = render({ rows: prRows, initialView: view({ view: 'list' }) });
	assert.doesNotMatch(list, />Pull request</, 'no column of its own');
	assert.match(list, /class="tds-row-detail">Working · 3 of 7 done · Step 4 · PR #285 · 2 failed</);
	assert.match(list, /class="tds-row-detail">Failed · 1 of 3 done · Step 2 · PR #301 merged · 4 passed</);
	assert.doesNotMatch(list, /data-workflow-pull-request-open/, 'a List row is one control');
});

// @covers workspace-dashboard: Workflows section loading and empty states
test('on a phone the empty page offers Settings › Workflows once', async () => {
	const { WorkflowsCompactPage } = await bundle(
		undefined,
		'compact.cjs',
		"export { WorkflowsCompactPage } from './src/workspace/workflows/WorkflowsCompactPage.tsx';",
	);
	const html = renderToStaticMarkup(
		React.createElement(WorkflowsCompactPage, {
			rows: [], loading: false, view: view(), onChange: () => {}, tab: 'all', onTab: () => {},
			detailKey: undefined, onDetail: () => {}, now: NOW, onOpen: () => {}, onOpenSettings: () => {},
		}),
	);
	assert.match(html, /No workflows yet/);
	assert.equal(count(html, 'Open Settings › Workflows</'), 1);
});

test('on a phone the row says the pull request and the workflow page links to it', async () => {
	const { WorkflowsCompactPage } = await bundle(
		undefined,
		'compact.cjs',
		"export { WorkflowsCompactPage } from './src/workspace/workflows/WorkflowsCompactPage.tsx'; export { DesignRoot } from '@terminay/design-system';",
	);
	const page = (detailKey) =>
		renderToStaticMarkup(
			React.createElement(WorkflowsCompactPage, {
				rows: prRows, loading: false, view: view(), onChange: () => {}, tab: 'all', onTab: () => {},
				detailKey, onDetail: () => {}, now: NOW, onOpen: () => {}, onOpenSettings: () => {},
			}),
		);
	const list = page(undefined);
	assert.match(list, /data-workflow-context="pull-request">.*?<span class="crow__context-text">PR #285 · 2 failed<\/span>/);
	assert.doesNotMatch(list, /data-workflow-pull-request-open/);
	const detail = page('s:wf-session-a1');
	assert.match(detail, /class="cdetail__pr"><span class="workflow-pr" data-workflow-pull-request="285">/);
	assert.ok(detail.indexOf('cdetail__pr') < detail.indexOf('cdetail__open'), 'before Open terminal');
});

test('the Workflows widget says the pull request after the step, and alone without one', async () => {
	const { WorkflowsWidget } = await bundle('src/workspace/homeOverviewWidgets.tsx', 'widgets.cjs');
	const item = (overrides = {}) => ({
		key: 's:wf-session-a1', owner: 'terminal', name: 'Flow', panelId: 'a1', sessionId: 'session-a1',
		serverId: 's', projectId: 'a', projectTitle: 'quackui', ownerTitle: 'issue-35', title: '#35 Login',
		rank: 'running', steps: ['done', 'running'],
		summary: { total: 2, done: 1, tone: 'running' },
		current: { title: 'Implement', status: 'running' },
		pullRequest: 'PR #285 · 2 failed',
		...overrides,
	});
	const line = (overrides) =>
		renderToStaticMarkup(React.createElement(WorkflowsWidget, {
			overview: { workflows: { items: [item(overrides)] } }, actions: {}, now: NOW,
		}))
			.match(/class="home-workflow__line">(.*?)<\/span><\/span>/)?.[1]
			.replace(/<!-- -->/g, '')
			.replace(/<[^>]+>/g, '');
	assert.equal(line({}), 'Implement · PR #285 · 2 failed');
	assert.equal(line({ rank: 'idle', current: undefined, steps: [] }), 'PR #285 · 2 failed');
	assert.equal(line({ pullRequest: 'PR #301 merged · 4 passed' }), 'Implement · PR #301 merged · 4 passed');
	const none = renderToStaticMarkup(React.createElement(WorkflowsWidget, {
		overview: { workflows: { items: [item({ pullRequest: undefined })] } }, actions: {}, now: NOW,
	}));
	assert.doesNotMatch(none, /data-terminay-home-workflow-pr|PR #/);
});

// @covers workspace-dashboard: A Stack card's time follows its steps
test('#1094 Stack: a card says its status first and its elapsed time last, on one line', () => {
	const html = render({ initialView: view({ view: 'stack' }) });
	const card = html.slice(html.indexOf('data-workflows-home-card="claude · pairing"'));
	const where = card.slice(card.indexOf('<span class="workflows-home__where">'), card.indexOf('</li>'));
	const status = where.indexOf('class="workflow-strip-now"');
	const time = where.indexOf('20m elapsed');
	assert.ok(status !== -1 && time !== -1, where);
	assert.ok(status < time, `status must come before the elapsed time: ${where}`);
	// The project still leads, the time follows the status after a separator, in its own span.
	assert.match(where, /^<span class="workflows-home__where"><span class="workflows-home__where-project">Alpha · <\/span><span class="workflow-strip-now"[^>]*>[\s\S]*?<\/span><span class="workflows-home__elapsed"> · 20m elapsed<\/span><\/span>/);
	// The finished card says what it is, then how long it took.
	assert.match(html, /<span class="workflow-strip-now"[^>]*>Finished<\/span><span class="workflows-home__elapsed"> · finished in 30m<\/span>/);
	// Grouped by project, the line starts at the status.
	const grouped = render({ initialView: view({ view: 'stack', group: 'project' }) });
	assert.match(grouped, /<span class="workflows-home__where"><span class="workflow-strip-now"[^>]*>[\s\S]*?<\/span><span class="workflows-home__elapsed"> · 20m elapsed<\/span><\/span>/);
});

// @covers workspace-dashboard: A Stack card's progress line
test('#1094 Stack: a step needing the user, and a workflow not started, keep the time last', () => {
	const asking = attached('session-c1', 'Ship', [
		step('1', 'done', { startedAt: NOW - 12 * MIN, endedAt: NOW - 10 * MIN }),
		step('2', 'needs_input', { title: 'Approve rollout', startedAt: NOW - MIN }),
	]);
	const idle = attached('session-c2', 'Ship', [step('1', 'not_started'), step('2', 'not_started')]);
	const html = render({
		rows: rowsFor([['c', 'Gamma', [terminal('c1', 'asking'), terminal('c2', 'idle')]]], [asking, idle]),
		initialView: view({ view: 'stack' }),
	});
	assert.match(html, /<span class="workflows-home__where-project">Gamma · <\/span><span class="workflow-strip-now"[^>]*><span><b class="workflow-strip-word--alert">Approve rollout<\/b> needs you<\/span><\/span><span class="workflows-home__elapsed"> · 12m elapsed<\/span>/);
	assert.match(html, /<span class="workflows-home__where-project">Gamma · <\/span><span class="workflow-strip-now"[^>]*>Waiting<\/span><span class="workflows-home__elapsed"> · not started<\/span>/);
});

// @covers workspace-dashboard: A Stack card's time follows its steps
test('#1094 Stack: waiting between steps keeps its time last, and an unrestorable card shows only its project', () => {
	const between = attached('session-d1', 'Ship', [
		step('1', 'done', { startedAt: NOW - 125 * MIN, endedAt: NOW - 120 * MIN }),
		step('2', 'not_started'),
	]);
	const html = render({
		rows: rowsFor([['d', 'Delta', [terminal('d1', 'between'), terminal('d2', 'broken')]]], [between, unrestorable('session-d2')]),
		initialView: view({ view: 'stack' }),
	});
	assert.match(html, /<span class="workflow-strip-now"[^>]*>[^<]*<\/span><span class="workflows-home__elapsed"> · 2h 5m elapsed<\/span>/);
	const start = html.indexOf('data-workflows-home-card="broken"');
	const broken = html.slice(start, html.indexOf('</li>', start));
	assert.match(broken, /tds-coll-card-detail tds-cut">Delta</);
	assert.doesNotMatch(broken, /workflows-home__where|workflows-home__elapsed/);
});

// workflow owners

const ownedRows = model.buildWorkflowRows(
	[{
		serverId: 's', serverLabel: 's',
		projects: [{ id: 'a', title: 'Alpha', color: '#123456', emoji: '' }],
		inventoryByProject: { a: [] },
	}],
	new Map([['s', { all: [
		{ ...failing, id: 'wf-bot', sessionId: '', owner: { kind: 'bot', botId: 'bird' }, workflow: { ...failing.workflow, title: 'Tidy up', pullRequestUrl: 'https://forge.test/a/b/pulls/77' } },
		{ ...failing, id: 'wf-closed', owner: { kind: 'terminal', sessionId: 'gone' }, projectId: 'a', endedAt: NOW - 2 * MIN },
	] }]]),
	[{ serverId: 's', bot: { id: 'bird', name: 'Bird', colour: '#abcdef' } }],
	NOW,
);

// @covers workspace-dashboard: Opening a workflow's terminal
// @covers workspace-dashboard: Workflows section lists the window's workflows
// @covers workflow-owners: A workflow can name its pull request
test('a bot workflow opens the bot, and an ended one says so and needs nobody', async () => {
	for (const mode of ['stack', 'columns', 'list']) {
		const html = render({ rows: ownedRows, initialView: view({ view: mode }) });
		assert.match(html, /aria-label="Tidy up, open Bird’s workflows"/, mode);
		assert.match(html, /aria-label="Release beta, ended"/, mode);
		assert.match(html, />Ended</, mode);
		assert.match(html, /PR #77/, mode);
		assert.match(html, />1 needs you</, mode);
	}
	// With no tab to name, "Ended" is above and nothing is between the separators.
	const line = (group) => {
		const html = render({ rows: ownedRows.filter((row) => row.owner === 'ended'), initialView: view({ view: 'stack', group }) });
		return html.match(/<span class="workflows-home__where">([\s\S]*?elapsed)</)[1].replace(/<[^>]*>/g, '');
	};
	assert.match(line('none'), /^Alpha · \d+\w+ elapsed$/);
	assert.match(line('project'), /^\d+\w+ elapsed$/);
	assert.equal(model.homeWorkflowLabel({ title: '', name: 'Flow', ownerTitle: 'Ended', owner: 'terminal' }), 'Ended', "a tab's own title");
	const { WorkflowsCompactPage } = await bundle(undefined, 'compact-owned.cjs', "export { WorkflowsCompactPage } from './src/workspace/workflows/WorkflowsCompactPage.tsx';");
	const page = (detailKey) =>
		renderToStaticMarkup(React.createElement(WorkflowsCompactPage, {
			rows: ownedRows, loading: false, view: view(), onChange: () => {}, tab: 'all', onTab: () => {},
			detailKey, onDetail: () => {}, now: NOW, onOpen: () => {}, onOpenSettings: () => {},
		}));
	assert.match(page('s:wf-bot'), /Open bot</);
	assert.doesNotMatch(page('s:wf-closed'), /cdetail__open|Open terminal/);
});

// @covers workspace-dashboard: Deleting a workflow from the Workflows section
test('every workflow, whatever its state and owner, has its own Delete… menu in each view', () => {
	const broken = rowsFor([['a', 'Alpha', [terminal('a1', 'pairing')]]], [unrestorable('session-a1')]);
	const all = [...rows, ...ownedRows, ...broken];
	for (const mode of ['stack', 'columns', 'list']) {
		const html = render({ rows: all, initialView: view({ view: mode }) });
		assert.equal((html.match(/data-workflows-home-more=/g) ?? []).length, all.length, mode);
		assert.match(html, /aria-label="More for Tidy up"/, mode);
		assert.match(html, /aria-label="More for Workflow could not be restored"/, mode);
	}
});

// @covers workspace-dashboard: Deleting a workflow from the Workflows section
test('the question says what is lost, and that a working agent goes on', () => {
	const [working] = rows;
	const goesOn = /An agent working through it is not stopped\./;
	assert.match(deleteWorkflowBody(working), /cannot be undone/);
	assert.match(deleteWorkflowBody(working), goesOn);
	assert.doesNotMatch(deleteWorkflowBody({ ...working, view: { ...working.view, unfinished: false } }), goesOn);
	assert.doesNotMatch(deleteWorkflowBody({ ...working, view: { ...working.view, endedAt: NOW } }), goesOn);
	assert.match(deleteWorkflowBody({ ...working, view: { state: 'unrestorable' } }), /could not be restored.*cannot be undone/);
});
