import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * The left column's search of its Tabs list, as drawn: the control in the
 * band, the field as the list's first row, and the tree it narrows.
 */

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.folders-column-search-'));
test.after(() => rm(testDirectory, { recursive: true, force: true }));

const outputPath = join(testDirectory, 'folders-column.cjs');
await build({
	entryPoints: ['scripts/fixtures/folders-column-entry.ts'],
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
const { FoldersColumn, TerminalTitleStoreContext } = require(outputPath);
const h = React.createElement;

const terminal = (panelId, title) => ({ kind: 'terminal', panelId, sessionId: `s-${panelId}`, title, status: 'idle', isActive: false });
const folder = (id, name, kind, panels, extra = {}) => ({
	id,
	name,
	kind,
	isSelected: false,
	isDirty: false,
	isDeleting: false,
	isPulling: false,
	panels,
	isEmpty: panels.length === 0,
	...extra,
});
const FOLDERS = [
	folder('general', 'General', 'general', [terminal('a', 'api server'), terminal('b', 'web'), { kind: 'file', panelId: 'c', title: 'README.md', isActive: false }], { branch: 'main' }),
	folder('login', 'feat/login', 'linked', [terminal('d', 'api tests')], { branch: 'feat/login' }),
];

const column = (props = {}, titleStore) =>
	renderToStaticMarkup(
		h(TerminalTitleStoreContext.Provider, { value: titleStore }, h(FoldersColumn, {
			folders: FOLDERS,
			idPrefix: 'col',
			collapsedFolderIds: new Set(['login']),
			onToggleFolderCollapsed() {},
			onSelectTab() {},
			selectedTab: 'tabs',
			onSelectFolder() {},
			onSelectPanel() {},
			onNewTerminal() {},
			onCreateFolder() {},
			onReorderFolders() {},
			onOpenMenu() {},
			onSearchChange() {},
			agents: h('div'),
			...props,
		})),
	);
const searchToggle = (markup) => markup.match(/<button[^>]*data-folders-column-search-toggle="true"[^>]*>/u)?.[0];
const rowTitles = (markup) => [...markup.matchAll(/class="folders-tree__name" title="[^"]*">([^<]*)</gu)].map((match) => match[1]);

// @covers project-sidebar-layout: Left column chrome band
test('Search tabs sits before Tabs actions at the end of the band, and only beside the Tabs list', () => {
	const markup = column();
	const toggle = searchToggle(markup);
	assert.ok(toggle, 'the band holds Search tabs');
	assert.match(toggle, /aria-label="Search tabs"/u);
	assert.match(toggle, /title="Search tabs"/u);
	assert.ok(markup.indexOf('data-folders-column-search-toggle') < markup.indexOf('aria-label="Tabs actions"'), 'Search tabs comes first');
	assert.match(markup, /class="folders-column__actions"/u);

	const agents = column({ selectedTab: 'agents' });
	assert.equal(searchToggle(agents), undefined, 'not beside Agents');
	assert.doesNotMatch(agents, /aria-label="Tabs actions"/u);

	// With only the Tabs list there is no tab bar, and both controls stay.
	const alone = column({ agents: undefined });
	assert.doesNotMatch(alone, /role="tablist"/u);
	assert.ok(searchToggle(alone));
	assert.match(alone, /aria-label="Tabs actions"/u);

	// A column offered no search draws no control.
	assert.equal(searchToggle(column({ onSearchChange: undefined })), undefined);
});

// @covers project-sidebar-layout: Search tabs control
test('an open search is the Tabs list first row, and the control shows pressed', () => {
	const closed = column();
	assert.match(searchToggle(closed), /aria-pressed="false"/u);
	assert.doesNotMatch(closed, /data-folders-column-search="true"/u);

	const open = column({ search: { open: true, query: '' } });
	assert.match(searchToggle(open), /aria-pressed="true"/u);
	const tabsPanel = open.slice(open.indexOf('data-folders-column-panel="tabs"'));
	assert.ok(tabsPanel.indexOf('data-folders-column-search="true"') < tabsPanel.indexOf('role="tree"'), 'the field comes before the tree');
	assert.match(open, /aria-label="Search tabs"[^>]*placeholder="Search tabs and folders"|placeholder="Search tabs and folders"[^>]*aria-label="Search tabs"/u);
	// Nothing typed: no count, and the tree as it always is.
	assert.doesNotMatch(open, /\d+ match/u);
	assert.match(open, /New folder/u);
	assert.match(open, />New terminal</u);
	assert.match(open, /aria-label="Collapse General"/u);
});

// @covers project-sidebar-layout: Filtered Folders tree presentation
test('a filtered tree shows matches only, open, with nothing to fold, add or reorder, and full counts', () => {
	const markup = column({ search: { open: true, query: ' API ' } });
	// Each folder with a match, then only its matching tabs. `feat/login` is
	// collapsed, and is drawn open while filtered.
	assert.deepEqual(rowTitles(markup), ['General', 'api server', 'feat/login', 'api tests']);
	assert.doesNotMatch(markup, /New folder/u);
	assert.doesNotMatch(markup, /folders-tree__new-terminal|>New terminal</u);
	assert.doesNotMatch(markup, /aria-label="Collapse |aria-label="Expand /u);
	// General shows one tab of three, and its pill still says 3.
	assert.match(markup, /folders-tree__count"[^>]*>3</u);
	// No folder can be carried to a new place while filtered.
	assert.doesNotMatch(markup, /data-folder-drag-handle/u);
	assert.match(column(), /data-folder-drag-handle/u);
});

// @covers project-sidebar-layout: Tabs list filter matching
test('a terminal is found by the title a program set, which the rows do not hold', () => {
	const titleStore = {
		title: (panelId) => (panelId === 'b' ? 'vim notes.txt' : undefined),
		subscribe: () => () => {},
		subscribeAny: () => () => {},
		subscribeChanges: () => () => {},
	};
	const markup = column({ search: { open: true, query: 'notes' } }, titleStore);
	assert.match(markup, />1 match</u);
	assert.match(markup, /vim notes\.txt/u);
	// The title the row was built with no longer matches.
	assert.match(column({ search: { open: true, query: 'web' } }, titleStore), /data-folders-column-no-match="true"/u);
});

// @covers project-sidebar-layout: Tabs list filter feedback
test('the field says how many tabs match, and a filter with none offers Clear search', () => {
	assert.match(column({ search: { open: true, query: 'api' } }), />2 matches</u);
	assert.match(column({ search: { open: true, query: 'readme' } }), />1 match</u);
	// Spaces alone filter nothing and count nothing.
	const spaces = column({ search: { open: true, query: '   ' } });
	assert.doesNotMatch(spaces, /\d+ match/u);
	// The collapsed folder stays collapsed when nothing is filtered.
	assert.deepEqual(rowTitles(spaces), ['General', 'api server', 'web', 'README.md', 'feat/login']);

	const none = column({ search: { open: true, query: ' zzz ' } });
	assert.match(none, /data-folders-column-no-match="true"/u);
	assert.match(none, /No tabs match “zzz”\./u);
	assert.match(none, />Clear search</u);
	assert.doesNotMatch(none, /role="tree"/u);
});

// @covers project-sidebar-layout: Tabs list filter matching
test('a folder found by its branch keeps every tab', () => {
	const markup = column({ search: { open: true, query: 'main' } });
	assert.deepEqual(rowTitles(markup), ['General', 'api server', 'web', 'README.md']);
	assert.match(markup, />3 matches</u);
});
