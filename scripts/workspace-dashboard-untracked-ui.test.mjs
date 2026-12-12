import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * The Board's Untracked column, as rendered: it starts collapsed with its
 * count showing, opens from a control in its header, and its cards carry no
 * status.
 */

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.dashboard-untracked-ui-test-'));
test.after(() => rm(testDirectory, { force: true, recursive: true }));

const outputPath = join(testDirectory, 'workspace-dashboard.cjs');
await build({
	// The dashboard, and the design root its choices need, from one bundle.
	stdin: {
		contents:
			"export * from './src/workspace/WorkspaceDashboard.tsx';\nexport { DesignRoot } from '@terminay/design-system';",
		resolveDir: process.cwd(),
		loader: 'ts',
	},
	outfile: outputPath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const { DesignRoot, TabsDisplayOptions, WorkspaceDashboard } = require(outputPath);

function storage(values) {
	return {
		getItem: (key) => (key in values ? values[key] : null),
		setItem: (key, value) => {
			values[key] = String(value);
		},
	};
}

const entry = (panelId, overrides) => ({
	color: '#336699',
	emoji: '',
	isAgentStatus: false,
	kind: 'terminal',
	panelId,
	projectEmoji: '',
	projectId: 'p-a',
	projectTitle: 'Terminay',
	sessionId: `s-${panelId}`,
	status: 'idle',
	title: panelId,
	...overrides,
});

const sources = [
	{
		serverId: 'srv-1',
		serverLabel: 'Local',
		projects: [{ color: '#336699', emoji: '', id: 'p-a', title: 'Terminay' }],
		inventoryByProject: {
			'p-a': [
				entry('caffeinate', { indicatorsSuppressed: true, untracked: true }),
				entry('build', { status: 'recent' }),
			],
		},
		agentsByProject: {},
	},
];

function render(values, from = sources) {
	globalThis.localStorage = storage({
		'terminay.view.dashboard-mode.v1': 'board',
		...values,
	});
	try {
		return renderToStaticMarkup(
			React.createElement(WorkspaceDashboard, {
				onActivate: () => {},
				onActivateAgent: () => {},
				sources: from,
			}),
		);
	} finally {
		delete globalThis.localStorage;
	}
}

function untrackedColumn(markup) {
	const start = markup.indexOf('data-terminay-dashboard-column="untracked"');
	assert.notEqual(start, -1, 'the Untracked column is rendered');
	const end = markup.indexOf('</section>', start);
	return markup.slice(start, end);
}

// @covers workspace-dashboard: Untracked column
test('the Untracked column starts collapsed and still names its count', () => {
	const markup = render({});
	const column = untrackedColumn(markup);
	assert.match(column, /data-terminay-dashboard-column-collapsed="true"/);
	assert.match(column, /aria-expanded="false"/);
	assert.match(column, /aria-label="Untracked, 1 tab\. Expand"/);
	assert.doesNotMatch(column, /data-terminay-dashboard-panel="caffeinate"/);
	// It is in no other column either.
	assert.doesNotMatch(markup, /data-terminay-dashboard-panel="caffeinate"/);
	// Columns read in order, Untracked last.
	const order = [...markup.matchAll(/data-terminay-dashboard-column="(\w+)"/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(order, ['idle', 'working', 'attention', 'done', 'untracked']);
});

test('an opened Untracked column shows its cards without a status', () => {
	const column = untrackedColumn(
		render({ 'terminay.view.dashboard-board-untracked-collapsed.v1': 'false' }),
	);
	assert.match(column, /aria-expanded="true"/);
	assert.match(column, /data-terminay-dashboard-panel="caffeinate"/);
	assert.doesNotMatch(column, /agent-status-indicator/);
	assert.match(column, /untracked<\/span>/);
});

test('grouped by project, every lane keeps the Untracked column', () => {
	const markup = render({
		'terminay.view.dashboard-board-grouped.v1': 'true',
		'terminay.view.dashboard-board-untracked-collapsed.v1': 'false',
	});
	assert.match(markup, /data-terminay-dashboard-board-grouped="true"/);
	const cell = markup.slice(
		markup.indexOf('data-terminay-dashboard-column="untracked"', markup.indexOf('data-terminay-dashboard-lane=')),
	);
	assert.match(cell, /^[^>]*data-terminay-dashboard-column-collapsed="false"/);
	assert.match(cell, /data-terminay-dashboard-panel="caffeinate"/);
});

/** The slice of markup inside the element whose opening tag carries `marker`. */
function slice(markup, marker, endMarker) {
	const start = markup.indexOf(marker);
	assert.notEqual(start, -1, `${marker} is rendered`);
	const end = endMarker === undefined ? markup.length : markup.indexOf(endMarker, start);
	return markup.slice(start, end);
}

test('the header holds the count, Search, Filter and Display, and nothing is drawn under it', () => {
	const markup = render({});
	const header = slice(markup, 'tds-hd', 'data-terminay-dashboard-column=');
	assert.match(header, /Tabs<\/span><span class="tds-hd-note">2<\/span>/);
	assert.match(header, /data-terminay-dashboard-search-toggle="true" aria-label="Search"/);
	assert.match(header, /data-terminay-dashboard-filter-menu="true"[\s\S]*?Filter<\/button>/);
	assert.match(header, /data-terminay-dashboard-display="true"[\s\S]*?Display<\/button>/);
	// The views and the grouping wait in Display; search waits for Search.
	assert.doesNotMatch(markup, /data-terminay-dashboard-mode=/);
	assert.doesNotMatch(markup, /data-terminay-dashboard-filter="true"/);
	assert.doesNotMatch(markup, /tds-coll-bar/);
	// Nothing needs the reader, so the note says only the count.
	assert.doesNotMatch(markup, /tds-hd-alert/);
});

test('the note names what needs the reader as a link', () => {
	const waiting = [
		{
			...sources[0],
			inventoryByProject: {
				'p-a': [...sources[0].inventoryByProject['p-a'], entry('ask', { status: 'waiting' })],
			},
		},
	];
	const markup = render({}, waiting);
	assert.match(markup, /class="tds-hd-alert"[^>]*data-terminay-dashboard-alert="attention"[^>]*>1 needs you</);
});

// @covers workspace-dashboard: Board grouping by project
test('Display groups by project on the Board only', () => {
	const board = renderToStaticMarkup(
		React.createElement(
			DesignRoot,
			null,
			React.createElement(TabsDisplayOptions, { mode: 'board', boardGrouped: true, onBoardGrouped() {} }),
		),
	);
	assert.match(board, /data-terminay-dashboard-group-by-project="true"/);
	assert.match(board, /Project/);
	for (const mode of ['list', 'projects']) {
		const markup = renderToStaticMarkup(
			React.createElement(TabsDisplayOptions, { mode, boardGrouped: true, onBoardGrouped() {} }),
		);
		assert.equal(markup, '');
	}
});
