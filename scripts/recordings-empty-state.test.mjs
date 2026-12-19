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
const testDirectory = await mkdtemp(join(process.cwd(), '.recordings-empty-state-test-'));
process.on('exit', () => rmSync(testDirectory, { recursive: true, force: true }));

const outputPath = join(testDirectory, 'pane.cjs');
await build({
	stdin: {
		contents:
			"export * from './src/shared/SharedRecordingsLibraryPane.tsx'; export { DesignRoot } from '@terminay/design-system';",
		resolveDir: process.cwd(),
		loader: 'ts',
	},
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
const { SharedRecordingsLibraryPane, DesignRoot } = require(outputPath);

const ACTION = 'Open Settings › Recording';
const recording = (id) => ({
	recordingId: id,
	recordingState: 'completed',
	title: id,
	projectTitle: 'Alpha',
	projectColor: '#4db5ff',
	cwdLabel: '~/alpha',
	shellName: '/bin/zsh',
	startedAt: new Date().toISOString(),
	durationMs: 61_000,
	bytesWritten: 2048,
});
const paging = (total, allTotal = total) => ({
	total,
	...(allTotal === undefined ? {} : { allTotal }),
	hasMore: false,
	loadingMore: false,
	onLoadMore: () => {},
});
const twoServers = {
	value: 'a',
	options: [
		{ value: 'a', label: 'Alpha server' },
		{ value: 'b', label: 'Beta server' },
	],
	onChange: () => {},
};

function render(compact, { recordings = [], ...props } = {}) {
	const now = new Date();
	const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
		.map((part) => String(part).padStart(2, '0'))
		.join('-');
	return renderToStaticMarkup(
		React.createElement(
			DesignRoot,
			null,
			React.createElement(SharedRecordingsLibraryPane, {
				groupedRecordings: recordings.length === 0 ? [] : [[today, recordings]],
				isLoading: false,
				onQueryChange: () => {},
				onRefresh: () => {},
				onDelete: () => {},
				onOpenSettings: () => {},
				onSelect: () => {},
				query: '',
				recordings,
				selectedRecordingId: null,
				titleFor: (item) => item.title,
				durationFor: () => '1m 1s',
				updatedLabel: 'Updated now',
				layout: 'page',
				compact,
				paging: paging(recordings.length),
				...props,
			}),
		),
	);
}

const count = (html, needle) => html.split(needle).length - 1;
// The wide page shows the field; the phone's is behind its Search button.
const hasSearch = (html) => /Search recordings|data-compact-search/.test(html);
const hasRefresh = (html) => /Refresh recordings|data-compact-view-options/.test(html);
const hasCount = (html) => /data-terminay-recordings-count|cpage__summary/.test(html);

for (const compact of [false, true]) {
	const where = compact ? 'phone' : 'wide';

	// @covers recording: An empty timeline offers Settings
	test(`${where}: nothing recorded offers Settings, with nothing to search or refresh`, () => {
		const html = render(compact);
		assert.match(html, /No recordings yet/);
		assert.equal(count(html, `${ACTION}</`), 1);
		assert.equal(hasSearch(html), false);
		assert.equal(hasRefresh(html), false);
		assert.equal(hasCount(html), false);
		assert.doesNotMatch(html, /Updated now/);
		if (!compact) assert.match(html, /tds-card[\s\S]*No recordings yet/);
	});

	// @covers recording: An empty timeline offers Settings
	test(`${where}: an empty timeline keeps its message while it is read again`, () => {
		assert.match(render(compact, { isLoading: true }), new RegExp(ACTION));
	});

	// @covers recording: An empty timeline offers Settings
	test(`${where}: an empty server among two keeps the server choice`, () => {
		const html = render(compact, { server: twoServers });
		assert.equal(count(html, `${ACTION}</`), 1);
		assert.match(html, compact ? /data-compact-view-options/ : /data-terminay-recordings-server-selector/);
		assert.equal(hasSearch(html), false);
		assert.doesNotMatch(html, /Refresh recordings|Updated now/);
	});

	// @covers recording: An empty timeline offers Settings
	test(`${where}: an empty timeline keeps its action under a failed re-read`, () => {
		const html = render(compact, { error: { title: 'These recordings may be out of date' } });
		assert.match(html, /may be out of date/);
		assert.equal(count(html, `${ACTION}</`), 1);
	});

	// @covers recording: The timeline is empty only once the server says so
	test(`${where}: before the first answer it claims nothing`, () => {
		const html = render(compact, { isLoading: true, paging: { ...paging(0), allTotal: undefined } });
		assert.doesNotMatch(html, /No recordings yet/);
		assert.match(html, /Loading/);
		assert.equal(html.includes(ACTION), false);
		assert.equal(hasCount(html), false);
		assert.equal(hasSearch(html), false);
		assert.equal(hasRefresh(html), false);
	});

	// @covers recording: The timeline is empty only once the server says so
	test(`${where}: a failed first read says so and offers Try again`, () => {
		const html = render(compact, {
			error: { title: 'Recordings could not be read' },
			paging: { ...paging(0), allTotal: undefined },
		});
		assert.match(html, /Recordings could not be read/);
		assert.match(html, /Try again/);
		assert.doesNotMatch(html, /No recordings yet/);
		// No card is left with nothing in it.
		assert.doesNotMatch(html, /recordings-page__find/);
	});

	// @covers recording: The timeline is empty only once the server says so
	test(`${where}: a search with no match keeps the search, and so does clearing it`, () => {
		const none = render(compact, { query: 'zzz', paging: paging(0, 12) });
		assert.match(none, /No recordings match\./);
		assert.equal(none.includes(ACTION), false);
		assert.equal(hasSearch(none), true);
		const cleared = render(compact, { isLoading: true, paging: paging(12, 12) });
		assert.equal(hasSearch(cleared), true);
		assert.doesNotMatch(cleared, /No recordings yet/);
	});

	// @covers recording: Recordings screens are built from shared parts in cards
	// @covers recording: Timeline shows the server's current recordings
	test(`${where}: a day of recordings has its rows, search and refresh`, () => {
		const html = render(compact, { recordings: ['one', 'two', 'three'].map(recording) });
		assert.match(html, /Today/);
		assert.equal(count(html, 'data-terminay-recording-row='), 3);
		assert.equal(hasSearch(html), true);
		assert.equal(hasRefresh(html), true);
		assert.equal(hasCount(html), true);
		assert.equal(html.includes(ACTION), false);
	});
}
