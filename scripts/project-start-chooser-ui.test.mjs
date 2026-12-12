import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// The start chooser of a project awaiting its start choice, the server folder
// browser, and the "No root folder" state of the sidebar panes (ADR-0066).

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(
	join(process.cwd(), '.project-start-ui-test-'),
);

async function bundleComponent(entryPoint, outputName) {
	const outputPath = join(testDirectory, outputName);
	await build({
		entryPoints: [entryPoint],
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react', 'react-dom'],
		jsx: 'automatic',
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	return require(outputPath);
}

const { ProjectStartChooserView } = await bundleComponent(
	'src/workspace/ProjectStartChooser.tsx',
	'project-start-chooser.cjs',
);
const { RootFolderBrowserView } = await bundleComponent(
	'src/workspace/RootFolderBrowser.tsx',
	'root-folder-browser.cjs',
);
const { NoRootFolderState } = await bundleComponent(
	'src/workspace/NoRootFolderState.tsx',
	'no-root-folder-state.cjs',
);
const [app, css] = await Promise.all([
	readFile('src/App.tsx', 'utf8'),
	readFile('src/workspace/projectStart.css', 'utf8'),
]);

test.after(() => rm(testDirectory, { force: true, recursive: true }));

const noop = () => {};

const chooser = (overrides = {}) =>
	renderToStaticMarkup(
		React.createElement(ProjectStartChooserView, {
			projectId: 'project-2',
			projectTitle: 'Project 2',
			projectColor: '#7c5cff',
			isActive: true,
			isCompact: false,
			recent: [
				{ path: '/srv/projects/terminay', name: 'terminay', available: true },
				{ path: '/srv/projects/gone', name: 'gone', available: false },
			],
			recentError: null,
			error: null,
			busy: false,
			onOpenFolder: noop,
			onHome: noop,
			onOpenRecent: noop,
			onForgetRecent: noop,
			...overrides,
		}),
	);

/** Every control the arrow keys walk, in document order. */
function chooserItems(markup) {
	return [
		...markup.matchAll(/<button[^>]*data-start-chooser-item=""[^>]*>/gu),
	].map(([tag]) => tag);
}

// @covers project-start-chooser: Start chooser presentation
test('the chooser offers Open a folder, Home directory, and the server recent folders', () => {
	const markup = chooser();
	assert.match(markup, /data-terminay-start-chooser="true"/u);
	assert.match(markup, /data-terminay-project-id="project-2"/u);
	assert.match(markup, /project-workspace--active/u);
	assert.match(markup, /Start Project 2/u);
	assert.match(
		markup,
		/data-terminay-start-action="folder"[\s\S]*Open a folder/u,
	);
	assert.match(
		markup,
		/data-terminay-start-action="home"[\s\S]*Home directory/u,
	);
	assert.match(markup, /Recent projects/u);
	// Each entry shows its name and full path, and offers Forget.
	assert.match(
		markup,
		/data-terminay-recent-folder="\/srv\/projects\/terminay"/u,
	);
	assert.match(markup, />terminay<\/span>/u);
	assert.match(markup, />\/srv\/projects\/terminay<\/span>/u);
	assert.match(markup, /aria-label="Forget terminay"/u);
	// No terminal, panel layout, or sidebar is drawn with it.
	assert.doesNotMatch(markup, /dockview|terminal-panel|file-explorer-sidebar/u);
});

test('an unavailable recent folder is shown, reachable, not openable, and still forgettable', () => {
	const markup = chooser();
	const row = markup.match(
		/<li[^>]*data-terminay-recent-folder="\/srv\/projects\/gone"[\s\S]*?<\/li>/u,
	)?.[0];
	assert.ok(row);
	assert.match(row, /data-available="false"/u);
	assert.match(row, /Unavailable/u);
	assert.match(row, /data-terminay-recent-open="true"/u);
	assert.match(row, /aria-disabled="true"/u);
	assert.doesNotMatch(
		row.match(/<button[^>]*data-terminay-recent-open[^>]*>/u)[0],
		/ disabled=""/u,
		'kept in the focus order',
	);
	const forget = row.match(/<button[^>]*data-terminay-recent-forget[^>]*>/u)[0];
	assert.doesNotMatch(forget, /disabled/u);
});

test('the arrow keys walk each start and each recent row, and Tab still reaches Forget', () => {
	const markup = chooser();
	const items = chooserItems(markup);
	assert.equal(items.length, 4);
	assert.match(
		items[0],
		/data-terminay-start-action="folder"/u,
		'the first action leads',
	);
	assert.match(items[1], /data-terminay-start-action="home"/u);
	assert.match(items[2], /data-terminay-recent-open/u);
	assert.match(items[3], /data-terminay-recent-open/u);
	for (const item of items) assert.match(item, /type="button"/u);
	// Forget is out of the arrow order but stays a focusable button for Tab.
	const forgets = [
		...markup.matchAll(/<button[^>]*data-terminay-recent-forget[^>]*>/gu),
	].map(([tag]) => tag);
	assert.equal(forgets.length, 2);
	for (const forget of forgets) {
		assert.doesNotMatch(forget, /data-start-chooser-item/u);
		assert.doesNotMatch(forget, /tabindex="-1"/u);
	}
});

test('the arrows from a forget control return to its row, not to the first start', async () => {
	const source = await readFile(
		'src/workspace/ProjectStartChooser.tsx',
		'utf8',
	);
	assert.match(
		source,
		/focused\?\.dataset\.terminayRecentForget !== undefined[\s\S]{0,200}closest\('\[data-terminay-recent-folder\]'\)[\s\S]{0,120}\[data-terminay-recent-open\]/u,
	);
});

test('a focused recent folder outlines its whole row', () => {
	// The row is the design system's, which rings the whole row, never the
	// button inside it, while its press has the keyboard.
	const row = chooser().match(
		/<li[^>]*data-terminay-recent-folder="\/srv\/projects\/terminay"[\s\S]*?<\/li>/u,
	)?.[0];
	assert.ok(row);
	assert.match(row, /<div class="tds-row"/u);
	assert.match(
		row,
		/<button[^>]*class="tds-row-title tds-row-press"[^>]*data-terminay-recent-open="true"/u,
	);
	assert.doesNotMatch(css, /recent-open:focus-visible/u);
});

const manyRecent = (count) =>
	Array.from({ length: count }, (_, index) => ({
		path: `/srv/projects/app-${index}`,
		name: `app-${index}`,
		available: true,
	}));

// @covers project-start-chooser: The chooser collapses recent folders to five
test('many recent folders show five, a search box above, and Show more below', () => {
	const markup = chooser({ recent: manyRecent(12) });
	assert.equal(
		[...markup.matchAll(/data-terminay-recent-folder=/gu)].length,
		5,
	);
	assert.match(markup, /data-terminay-recent-folder="\/srv\/projects\/app-4"/u);
	assert.doesNotMatch(
		markup,
		/data-terminay-recent-folder="\/srv\/projects\/app-5"/u,
	);
	assert.match(
		markup,
		/<input[^>]*type="search"[^>]*aria-label="Search recent projects"/u,
	);
	assert.match(markup, /placeholder="Search 12 recent projects"/u);
	assert.match(
		markup,
		/data-terminay-recent-show-more="true"[^>]*>Show 7 more</u,
	);
	// Search comes before the rows, Show more after them, all in key order.
	const items = [
		...markup.matchAll(
			/<(?:button|input)[^>]*data-start-chooser-item=""[^>]*>/gu,
		),
	].map(([tag]) => tag);
	assert.match(items[2], /data-terminay-recent-search/u);
	// Down from the search box reaches the first row, then the second.
	assert.match(items[3], /data-terminay-recent-open/u);
	assert.match(items[4], /data-terminay-recent-open/u);
	assert.match(items.at(-1), /data-terminay-recent-show-more/u);
});

test('five or fewer recent folders show every one below a search box, with no Show more', () => {
	const markup = chooser({ recent: manyRecent(5) });
	assert.equal(
		[...markup.matchAll(/data-terminay-recent-folder=/gu)].length,
		5,
	);
	assert.match(markup, /data-terminay-recent-search/u);
	assert.doesNotMatch(markup, /data-terminay-recent-show-more/u);
});

test('a single recent folder still gets a search box', () => {
	const markup = chooser({ recent: manyRecent(1) });
	assert.match(markup, /data-terminay-recent-search/u);
});

test('the search box and Show more are styled and sized for touch in compact', () => {
	// Both are the design system's, which sizes them for the pointer.
	const markup = chooser({ recent: manyRecent(12) });
	assert.match(
		markup,
		/<input[^>]*class="tds-find-input"[^>]*data-terminay-recent-search="true"/u,
	);
	assert.match(
		markup,
		/<button[^>]*data-terminay-recent-show-more="true"[^>]*class="tds-button"/u,
	);
});

test('the chooser names its server only when more than one connection is attached', () => {
	assert.doesNotMatch(chooser(), /data-terminay-start-chooser-server/u);
	assert.match(
		chooser({ serverLabel: 'build-box' }),
		/data-terminay-start-chooser-server="true"[^>]*>On build-box</u,
	);
	assert.match(
		app,
		/connections\.length > 1\s*\?\s*\{ serverLabel: currentServerLabel \}/u,
	);
});

// @covers project-start-chooser: The start chooser is a launch page
test('a refused choice is shown inline, and the starts wait while one is being made', () => {
	const refused = chooser({
		error: 'That folder does not exist on the server.',
	});
	assert.match(
		refused,
		/role="alert" data-terminay-start-chooser-error="true">That folder does not exist on the server\./u,
	);
	const busy = chooser({ busy: true });
	assert.match(busy, /aria-busy="true"/u);
	assert.match(busy, /data-terminay-start-action="folder"/u);
	assert.equal(
		chooserItems(busy).filter((item) => / disabled=""/u.test(item)).length,
		2,
	);
	assert.equal(
		[
			...busy.matchAll(
				/<button[^>]*data-terminay-recent-forget[^>]*aria-disabled="true"[^>]*>|<button[^>]*aria-disabled="true"[^>]*data-terminay-recent-forget[^>]*>/gu,
			),
		].length,
		2,
	);
});

test('the chooser says when the server has no recent folders, or is still reading them', () => {
	assert.match(chooser({ recent: [] }), /No recent projects yet\./u);
	assert.match(
		chooser({ recent: null }),
		/role="status">Loading recent projects/u,
	);
});

test('the compact chooser is one column scrolled vertically alone', () => {
	const markup = chooser({ isCompact: true });
	assert.match(markup, /project-start--compact/u);
	const rule = (selector) =>
		css.match(
			new RegExp(
				`${selector.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*\\{([^}]*)\\}`,
				'u',
			),
		)?.[1] ?? '';
	assert.match(rule('.project-start'), /overflow-x:\s*hidden/u);
	assert.match(rule('.project-start'), /overflow-y:\s*auto/u);
	// The starts are rows in a card, one column at every width: a launch page.
	assert.match(markup, /data-tds-launch-column/u);
	assert.doesNotMatch(css, /project-start__actions/u);
	// A path is its row's detail, which wraps instead of widening the row.
	assert.match(
		markup,
		/<span class="tds-row-detail">\/srv\/projects\/terminay<\/span>/u,
	);
	// Nothing in the chooser holds a fixed width wider than a phone.
	assert.doesNotMatch(
		css.slice(0, css.indexOf('.root-folder-browser {')),
		/(?:^|[^-])width:\s*[4-9]\d\dpx|min-width:\s*[1-9]\d{2,}px/mu,
	);
	assert.match(rule('.project-start__panel'), /min-width:\s*0/u);
	assert.match(rule('.root-folder-browser__list'), /overflow-x:\s*hidden/u);
	assert.match(
		rule('.root-folder-browser__entry-name'),
		/text-overflow:\s*ellipsis/u,
	);
});

const home = {
	path: '/home/mark',
	parent: '/home',
	entries: [
		{ name: '.cache' },
		{ name: 'code' },
		{ name: 'config' },
		{ name: 'notes' },
	],
	truncated: false,
};
const field = (value, extra = {}) => ({
	value,
	highlight: -1,
	cycle: null,
	...extra,
});
const browserView = (
	value,
	listing = { state: 'ready', folder: home },
	overrides = {},
) =>
	renderToStaticMarkup(
		React.createElement(RootFolderBrowserView, {
			field: field(value),
			listing,
			targetName: null,
			onTypedPathChange: noop,
			onKey: noop,
			onEnterFolder: noop,
			onChooseEntered: noop,
			onChoose: noop,
			onCancel: noop,
			...overrides,
		}),
	);

test('the folder browser shows the path once, in its field, with the folders in it', () => {
	const markup = browserView('/home/mark/', undefined, { targetName: 'mark' });
	assert.match(markup, /data-terminay-root-folder-browser="true"/u);
	assert.match(
		markup,
		/role="combobox"[^>]*data-terminay-root-folder-path="true" value="\/home\/mark\/"/u,
	);
	assert.equal(
		markup.split('/home/mark/').length - 1,
		1,
		'the typed path appears once',
	);
	assert.match(
		markup,
		/3 folders in <code data-terminay-root-folder-listed="true">\/home\/mark<\/code>/u,
	);
	assert.match(markup, /data-terminay-root-folder-entry="code"/u);
	assert.match(markup, /data-terminay-root-folder-entry="notes"/u);
	assert.doesNotMatch(
		markup,
		/data-terminay-root-folder-entry="\.cache"/u,
		'hidden folders wait for a dot',
	);
	assert.match(markup, /Type \. for hidden folders/u);
	assert.doesNotMatch(
		markup,
		/data-terminay-root-folder-(?:current|parent)|>Go</u,
	);
	assert.match(markup, />Cancel</u);
	const choose = markup.match(
		/<button[^>]*data-terminay-root-folder-choose[^>]*>[^<]*/u,
	)[0];
	assert.doesNotMatch(choose, /disabled/u);
	assert.match(choose, /Open “mark”/u);
	assert.doesNotMatch(markup, /data-terminay-root-folder-truncated/u);
});

test('typing filters the folders, and a dot shows the hidden ones', () => {
	const typed = browserView('/home/mark/co');
	assert.match(typed, /2 folders in/u);
	assert.match(typed, /role="listbox"/u);
	assert.match(
		typed,
		/data-terminay-root-folder-entry="code"[^>]*>[\s\S]*?<mark>co<\/mark>de/u,
	);
	assert.doesNotMatch(typed, /data-terminay-root-folder-entry="notes"/u);
	const dotted = browserView('/home/mark/.');
	assert.match(dotted, /data-terminay-root-folder-entry="\.cache"/u);
	assert.doesNotMatch(dotted, /Type \. for hidden folders/u);
});

test('the highlighted folder is the active option, and a Tab cycle lists its matches', () => {
	const highlighted = browserView('/home/mark/', undefined, {
		field: field('/home/mark/', { highlight: 1 }),
	});
	assert.match(highlighted, /aria-activedescendant="[^"]*-1"/u);
	assert.match(
		highlighted,
		/aria-selected="true"[^>]*data-terminay-root-folder-entry="config"/u,
	);
	const cycling = browserView(
		'/home/mark/code/',
		{ state: 'loading' },
		{
			field: field('/home/mark/code/', {
				cycle: {
					head: '/home/mark/',
					names: ['code', 'config'],
					index: 0,
					original: '/home/mark/c',
				},
			}),
		},
	);
	assert.match(
		cycling,
		/aria-selected="true"[^>]*data-terminay-root-folder-entry="code"/u,
	);
	assert.match(cycling, /data-terminay-root-folder-entry="config"/u);
});

test('the folder browser holds one height and scrolls its listing inside it', () => {
	const markup = browserView('/home/mark/', { state: 'loading' });
	assert.match(markup, /Listing folders…/u);
	assert.match(markup, /data-terminay-root-folder-body="true"/u);
	assert.match(
		css,
		/\.root-folder-browser__body \{[^}]*\bheight: min\(50vh, 360px\);/u,
	);
	assert.match(
		css,
		/\.root-folder-browser__list \{[^}]*flex: 1;[^}]*overflow-y: auto;/u,
	);
	assert.match(
		css,
		/\.root-folder-browser__ghost \{[^}]*position: absolute;[^}]*pointer-events: none;/u,
	);
});

test('the folder browser marks a truncated listing', () => {
	const markup = browserView('/big/', {
		state: 'ready',
		folder: {
			path: '/big',
			parent: '/',
			entries: [{ name: 'a' }, { name: 'b' }],
			truncated: true,
		},
	});
	assert.match(
		markup,
		/data-terminay-root-folder-truncated="true"[^>]*>Showing the first 2 folders/u,
	);
});

test('a folder the server cannot list is said plainly, and nothing can be chosen', () => {
	const markup = browserView('/missing/', {
		state: 'error',
		message: 'That folder does not exist on the server.',
	});
	assert.match(
		markup,
		/role="alert" data-terminay-root-folder-error="true">That folder does not exist on the server\./u,
	);
	assert.doesNotMatch(markup, /data-terminay-root-folder-entry/u);
	assert.match(
		markup.match(/<button[^>]*data-terminay-root-folder-choose[^>]*>/u)[0],
		/disabled/u,
	);
	assert.match(
		browserView('/', {
			state: 'ready',
			folder: { path: '/', entries: [], truncated: false },
		}),
		/This folder holds no folders\./u,
	);
	assert.match(
		browserView('', undefined, { listing: undefined }),
		/Finding your home folder…/u,
	);
});

test('the browser is drawn in the one in-page window frame and starts at home', async () => {
	const source = await readFile('src/workspace/RootFolderBrowser.tsx', 'utf8');
	assert.match(source, /<InPageWindow[\s\S]*name="root-folder-browser"/u);
	assert.match(source, /browse\(\)\.then\(/u, 'opens at the server home');
	assert.match(
		source,
		/browse\(target\)\.then\(\s*\(chosen\) => \{\s*if \(live\.current\) onChoose\(chosen\.path\)/u,
		'chooses the canonical path',
	);
});

// @covers file-explorer-and-folder-tabs: Sidebar panes of a project with no root folder
test('each no-root pane says so and offers to open a folder', () => {
	for (const pane of ['explorer', 'git', 'documentation']) {
		const markup = renderToStaticMarkup(
			React.createElement(NoRootFolderState, { pane, onOpenFolder: noop }),
		);
		assert.match(
			markup,
			new RegExp(`data-terminay-no-root-folder="${pane}"`, 'u'),
		);
		assert.match(markup, /No root folder/u);
		assert.match(
			markup,
			/data-terminay-no-root-open-folder="true"[^>]*>[\s\S]*Open a folder/u,
		);
		assert.doesNotMatch(markup, /Not a git repository/u);
	}
});

test('a no-root project wires no filesystem client to its Explorer, Git, watches, or Documentation', () => {
	assert.match(
		app,
		/const rootScopedAuthority = rootScopedFeatureAuthority\(featureAvailability\)/u,
	);
	assert.match(
		app,
		/const projectFileViewerClient = rootScopedAuthority\?\.fileViewerClient/u,
	);
	assert.match(
		app,
		/rootScopedAuthority\?\.fileObservationClient\?\.forFolder\(linkedFolderId\)/u,
	);
	assert.match(app, /gitClient: rootScopedAuthority\?\.gitClient/u);
	assert.match(
		app,
		/enabled: isDocumentationIndexingStarted && !isNoRootProject/u,
	);
	assert.match(app, /client: rootScopedAuthority\?\.documentationClient/u);
	for (const pane of ['explorer', 'git', 'documentation'])
		assert.match(app, new RegExp(`<NoRootFolderState\\s+pane="${pane}"`, 'u'));
	assert.match(
		app,
		/await store\.setProjectRoot\(\{ projectId: project\.id, root \}\)/u,
	);
});

test('a project awaiting its choice renders its chooser instead of its workspace and sidebar', () => {
	assert.match(
		app,
		/projectAwaitsStartChoice\(workspaceSnapshot, project\.id\)[\s\S]{0,200}<ProjectStartChooser/u,
	);
	assert.match(app, /onStarted=\{launchStartedProjectTerminal\}/u);
	assert.match(
		app,
		/createInitialTerminalForProjectRef\.current\(projectId\);\s*window\.requestAnimationFrame\(\(\) =>\s*scheduleCreatedTerminalFocus\(sessionId\)/u,
	);
});

test('the chooser focuses its first start, Open a folder, when it is shown', async () => {
	const source = await readFile(
		'src/workspace/ProjectStartChooser.tsx',
		'utf8',
	);
	assert.match(source, /if \(isActive\) firstActionRef\.current\?\.focus\(/u);
	assert.match(
		source,
		/pressRef=\{firstActionRef\}[\s\S]{0,200}'data-terminay-start-action': 'folder'/u,
	);
	// With a search box, focus moves there from the first start, so typing
	// searches at once, but never from where the person has already moved.
	assert.match(source, /inputRef=\{searchRef\}/u);
	assert.match(
		source,
		/if \(!isActive \|\| !searchable \|\| isCompact\) return;[\s\S]{0,400}focused\.dataset\.terminayStartAction === 'folder'[\s\S]{0,200}searchRef\.current\?\.focus\(/u,
	);
	// A creation that ends awaiting a choice does not send focus to a terminal.
	assert.match(
		app,
		/if \(sessionId !== null\)\s*window\.requestAnimationFrame/u,
	);
});
