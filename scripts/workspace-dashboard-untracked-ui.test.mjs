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
	entryPoints: ['src/workspace/WorkspaceDashboard.tsx'],
	outfile: outputPath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const { WorkspaceDashboard } = require(outputPath);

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

function render(values) {
	globalThis.localStorage = storage({
		'terminay.view.dashboard-mode.v1': 'board',
		...values,
	});
	try {
		return renderToStaticMarkup(
			React.createElement(WorkspaceDashboard, {
				onActivate: () => {},
				onActivateAgent: () => {},
				sources,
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

test('the Untracked column starts collapsed and still names its count', () => {
	const markup = render({});
	const column = untrackedColumn(markup);
	assert.match(column, /data-terminay-dashboard-column-collapsed="true"/);
	assert.match(column, /aria-expanded="false"/);
	assert.match(column, /aria-label="Untracked, 1 tab\. Expand"/);
	assert.doesNotMatch(column, /data-terminay-dashboard-panel="caffeinate"/);
	// It is in no other column either, and the summary counts it apart.
	assert.doesNotMatch(markup, /data-terminay-dashboard-panel="caffeinate"/);
	assert.match(markup, /data-terminay-dashboard-summary="untracked"/);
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

test('the search card holds the views, the summary and, on the Board, Group by project', () => {
	const markup = render({});
	const bar = slice(markup, 'tds-coll-bar', 'data-terminay-dashboard-column=');
	// The search comes first, then the three views at its end.
	const find = slice(bar, 'tds-coll-find', 'tds-coll-filters');
	assert.match(find, /data-terminay-dashboard-filter="true"/);
	const modes = [...find.matchAll(/data-terminay-dashboard-mode="(\w+)"/g)].map((m) => m[1]);
	assert.deepEqual(modes, ['list', 'board', 'projects']);
	assert.match(find, /aria-pressed="true"[^>]*data-terminay-dashboard-mode="board"|data-terminay-dashboard-mode="board"[^>]*aria-pressed="true"/);
	assert.match(find, /aria-label="Dashboard view"/);
	// The summary starts the filter row and Group by project ends it.
	const quick = slice(bar, 'tds-coll-quick', 'tds-coll-menus');
	assert.match(quick, /data-terminay-dashboard-summary="attention"/);
	assert.match(quick, /data-terminay-dashboard-summary="idle"/);
	assert.doesNotMatch(quick, /<button[^>]*data-terminay-dashboard-summary/);
	assert.match(slice(bar, 'tds-coll-menus'), /data-terminay-dashboard-group-by-project="true"/);
	// The header keeps the title and a count, and no view buttons.
	const header = slice(markup, 'tds-hd', 'tds-coll-bar');
	assert.match(header, /Tabs<\/span><span class="tds-hd-note">2<\/span>/);
	assert.doesNotMatch(header, /data-terminay-dashboard-mode/);
	assert.doesNotMatch(header, /Group by project/);
});

test('Group by project is offered on the Board only', () => {
	for (const mode of ['list', 'projects']) {
		const markup = render({ 'terminay.view.dashboard-mode.v1': mode });
		assert.match(markup, new RegExp(`data-terminay-dashboard-mode="${mode}"`));
		assert.doesNotMatch(markup, /data-terminay-dashboard-group-by-project/);
		assert.doesNotMatch(markup, /tds-coll-menus/);
	}
});
