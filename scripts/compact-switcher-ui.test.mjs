import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.compact-ui-test-'));

async function bundleComponent(entryPoint, outputName) {
	const outputPath = join(testDirectory, outputName);
	await build({
		entryPoints: [entryPoint],
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react'],
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	return require(outputPath);
}

const { CompactChromeRow, compactTitleLabel } = await bundleComponent(
	'src/workspace/CompactChromeRow.tsx',
	'compact-chrome-row.cjs',
);
const { CompactSwitcher } = await bundleComponent(
	'src/workspace/CompactSwitcher.tsx',
	'compact-switcher.cjs',
);
const { workflowStepLine } = await bundleComponent(
	'src/workspace/workflows/WorkflowTabBadge.tsx',
	'workflow-tab-badge.cjs',
);

test.after(() => rm(testDirectory, { force: true, recursive: true }));

const noop = () => {};

const terminalTitle = {
	kind: 'project',
	projectTitle: 'Paged',
	color: '#7c5cff',
	folderName: 'worktree-mobile-rail',
	panel: {
		title: 'server',
		panelId: 'panel-a',
		isTerminal: true,
		serverId: 'local',
		sessionId: 's-a',
	},
};

const row = (overrides) =>
	renderToStaticMarkup(
		React.createElement(CompactChromeRow, {
			connection: {
				isReachable: true,
				serverLabel: 'Marks-MacBook-Air',
			},
			isExplorerOpen: false,
			isNotificationsOpen: false,
			isSwitcherOpen: false,
			notificationCount: 0,
			onOpenCommandBar: noop,
			onOpenSwitcher: noop,
			onToggleExplorer: noop,
			onToggleNotifications: noop,
			title: terminalTitle,
			...overrides,
		}),
	);

test('the compact row holds one control per destination, the sidebar toggle last', () => {
	const markup = row({ pixelSlotRef: () => {} });
	const order = [
		'data-compact-command-bar',
		'data-compact-breadcrumb',
		'data-compact-notifications-button',
		'data-compact-pixel-slot',
		'data-compact-sidebar-toggle',
	];
	let cursor = -1;
	for (const marker of order) {
		const next = markup.indexOf(marker);
		assert.ok(next > cursor, `${marker} is out of order`);
		cursor = next;
	}
	// Home, the server, and the application menu live in the switcher.
	assert.doesNotMatch(
		markup,
		/data-compact-home-toggle|data-compact-connection/,
	);
	assert.doesNotMatch(markup, /Application menu/);
	// The toggle opens the right-hand column, and its glyph says so.
	assert.match(
		markup,
		/data-compact-sidebar-toggle="true"[\s\S]*?<path d="M9 2\.25V11\.75"/,
	);
});

test('the title block carries the server warning whether or not Pixel is on', () => {
	for (const pixel of [{}, { pixelSlotRef: () => {} }]) {
		const markup = row({
			...pixel,
			connection: { isReachable: false, serverLabel: 'Local' },
		});
		assert.match(markup, /data-compact-breadcrumb-alert="true"/);
		assert.match(markup, /Local unreachable/);
	}
	assert.doesNotMatch(row({}), /data-compact-breadcrumb-alert/);
});

// @covers workspace-and-project-tabs: Compact title block
test('the title block names the terminal over its project and folder, without the worktree prefix', () => {
	const markup = row({});
	assert.match(
		markup,
		/data-compact-breadcrumb-segment="terminal"[^>]*>server</,
	);
	assert.match(markup, /data-compact-breadcrumb-segment="project"[^>]*>Paged</);
	assert.match(markup, /compact-title__folder">mobile-rail</);
	assert.doesNotMatch(markup, />worktree-mobile-rail</);
	// The accessible name keeps the full folder name.
	assert.match(
		markup,
		/aria-label="Switch terminal — server, worktree-mobile-rail in Paged"/,
	);
	assert.match(markup, /aria-haspopup="dialog"/);
});

test('a file panel in front is named by its file and carries no dial', () => {
	const markup = row({
		title: {
			...terminalTitle,
			folderName: 'General',
			panel: { title: 'README.md', panelId: 'file-1', isTerminal: false },
		},
	});
	assert.match(
		markup,
		/data-compact-breadcrumb-segment="terminal"[^>]*>README\.md</,
	);
	assert.doesNotMatch(markup, /workflow-dial/);
	assert.match(
		markup,
		/aria-label="Switch terminal — README\.md, General in Paged"/,
	);
});

test('a project with no panel in front is named by the project', () => {
	const markup = row({
		title: { kind: 'project', projectTitle: 'Paged', folderName: 'General' },
	});
	assert.match(
		markup,
		/data-compact-breadcrumb-segment="terminal"[^>]*>Paged</,
	);
	assert.match(markup, /aria-label="Switch terminal — General in Paged"/);
});

test('on Home the title block names the Home tab over Home', () => {
	const markup = row({
		title: { kind: 'home', tabTitle: 'Workflows' },
	});
	assert.match(
		markup,
		/data-compact-breadcrumb-segment="terminal"[^>]*>Workflows</,
	);
	assert.match(markup, /compact-title__where">Home</);
	assert.equal(
		compactTitleLabel({ kind: 'home', tabTitle: 'Workflows' }),
		'Switch terminal — Workflows, Home',
	);
});

test('a pending update stays on the compact row', () => {
	const markup = row({
		updateAction: React.createElement(
			'div',
			{ className: 'app-update-status' },
			'Update Now',
		),
	});
	assert.match(markup, /app-update-status/);
	assert.ok(
		markup.indexOf('app-update-status') <
			markup.indexOf('data-compact-notifications-button'),
	);
});

/* ------------------------------------------------------------ the drawer */

const terminalRow = (overrides) => ({
	isAgentStatus: false,
	key: 'local:panel-a',
	panelId: 'panel-a',
	panelKind: 'terminal',
	projectId: 'p1',
	serverId: 'local',
	sessionId: 's-a',
	state: 'idle',
	title: 'server',
	...overrides,
});

const server = terminalRow({
	preview: '✓ built in 2.41s',
	folderId: 'general',
});
const claude = terminalRow({
	isAgentStatus: true,
	key: 'local:panel-b',
	panelId: 'panel-b',
	sessionId: 's-b',
	state: 'working',
	title: 'claude',
	folderId: 'wt',
});

const folder = (folderId, name, panels, extra = {}) => ({
	folderId,
	isGeneral: false,
	isLinked: false,
	key: `local:folder:${folderId}`,
	name,
	panels,
	...extra,
});

const paged = {
	color: '#7c5cff',
	emoji: '',
	folders: [
		folder('general', 'General', [server], { isGeneral: true }),
		folder('wt', 'worktree-mobile-rail', [claude], { isLinked: true }),
		folder('empty', 'scratch', []),
	],
	key: 'local:p1',
	projectId: 'p1',
	serverId: 'local',
	panels: [server, claude],
	summary: { attention: 0, working: 1, done: 0, idle: 1 },
	title: 'Paged',
};

const dotfiles = {
	color: '#4fd08a',
	emoji: '🔧',
	folders: [],
	key: 'local:p2',
	projectId: 'p2',
	serverId: 'local',
	panels: [
		terminalRow({
			key: 'local:panel-c',
			panelId: 'panel-c',
			projectId: 'p2',
			sessionId: 's-c',
			state: 'waiting',
			title: 'codex',
		}),
	],
	summary: { attention: 1, working: 0, done: 0, idle: 0 },
	title: 'dotfiles',
};

const remotePaged = {
	...paged,
	folders: [],
	key: 'remote:p1',
	serverId: 'remote',
	panels: [
		terminalRow({
			key: 'remote:panel-a',
			serverId: 'remote',
			title: 'deploy',
		}),
	],
	summary: { attention: 0, working: 0, done: 0, idle: 1 },
};

const groups = [
	{
		projects: [paged, dotfiles],
		serverId: 'local',
		serverLabel: 'Marks-MacBook-Air',
	},
];

const switcher = (overrides) =>
	renderToStaticMarkup(
		React.createElement(CompactSwitcher, {
			activePanelKey: 'local:panel-a',
			collapsedFolderIdsFor: () => new Set(),
			currentServer: {
				id: 'local',
				label: 'Marks-MacBook-Air',
				isReachable: true,
			},
			frontProjectKey: 'local:p1',
			groups,
			homeSections: [
				{ section: 'home', summary: 'Overview' },
				{ section: 'tabs', summary: '3 tabs open' },
				{ section: 'bots', summary: 'Bots' },
				{ section: 'automations', summary: 'Runs' },
				{ section: 'workflows', summary: 'Checklists' },
				{ section: 'recordings', summary: 'Recordings' },
			],
			isHomeSelected: false,
			launchers: [
				{ id: 'claude', displayName: 'Claude Code', icon: 'terminal' },
				{ id: 'codex', displayName: 'Codex', icon: 'terminal' },
			],
			rememberedLauncherId: 'shell',
			selectedFolderIdFor: () => 'general',
			onActivateFolder: noop,
			onActivatePanel: noop,
			onAddConnection: noop,
			onClosePanel: noop,
			onCloseProject: noop,
			onCreateTerminal: noop,
			onDismiss: noop,
			onEditProject: noop,
			onFolderMenuAction: noop,
			onMovePanelToFolder: noop,
			onNewProject: noop,
			onOpenHomeSection: noop,
			onRenamePanel: noop,
			onReorderFolders: noop,
			onReorderPanels: noop,
			onReorderProjects: noop,
			onToggleFolderCollapsed: noop,
			...overrides,
		}),
	);

test('the drawer is a dialog holding a rail and a panel', () => {
	const markup = switcher({});
	assert.match(markup, /role="dialog"/);
	assert.match(markup, /aria-label="Switch terminal"/);
	assert.match(markup, /data-compact-drawer="true"/);
	assert.match(markup, /<nav class="compact-drawer__rail" aria-label="Places"/);
});

// @covers workspace-and-project-tabs: Compact switcher project rail
test('the rail runs Servers, Home, divider, projects, New project', () => {
	const markup = switcher({});
	const order = [
		'data-compact-switcher-server',
		'data-compact-switcher-home',
		'compact-drawer__rail-divider',
		'data-compact-switcher-project="local:p1"',
		'data-compact-switcher-project="local:p2"',
		'compact-drawer__rail-add',
	].map((marker) => markup.indexOf(marker));
	assert.ok(order.every((index) => index >= 0));
	assert.deepEqual(
		order,
		[...order].sort((left, right) => left - right),
	);
	// Servers is a rail item with a label; its name says which server is
	// current, even with one attached, and it opens no menu.
	assert.match(
		markup,
		/aria-label="Servers, Marks-MacBook-Air" aria-pressed="false"/,
	);
	assert.match(
		markup,
		/compact-drawer__rail-label" aria-hidden="true">Servers</,
	);
	assert.doesNotMatch(
		markup,
		/data-compact-switcher-server="true"[^>]*aria-haspopup/,
	);
	// One connection: no group headings.
	assert.doesNotMatch(markup, /compact-drawer__rail-heading/);
});

test('rail items carry their badge: attention before working', () => {
	const markup = switcher({});
	assert.match(
		markup,
		/data-compact-switcher-project="local:p1"(?:(?!<\/button>)[\s\S])*compact-drawer__badge--working[^>]*>1</,
	);
	assert.match(
		markup,
		/data-compact-switcher-project="local:p2"(?:(?!<\/button>)[\s\S])*compact-drawer__badge--attention[^>]*>1</,
	);
	// An emoji stands for a project when it has one; initials otherwise.
	assert.match(markup, /compact-drawer__rail-glyph" aria-hidden="true">🔧</);
	assert.match(markup, /compact-drawer__rail-glyph" aria-hidden="true">Pa</);
	// Home counts what needs the user everywhere.
	assert.match(markup, /aria-label="Home, 1 needs you"/);
});

test('two connections head their groups, the window server first', () => {
	const markup = switcher({
		groups: [
			{
				projects: [remotePaged],
				serverId: 'remote',
				serverLabel: 'paged-prod',
			},
			...groups,
		],
	});
	const own = markup.indexOf('>Marks-MacBook-Air</span>');
	const other = markup.indexOf('>paged-prod</span>');
	assert.ok(own >= 0 && other > own);
	assert.ok(
		markup.indexOf('data-compact-switcher-project="local:p1"') <
			markup.indexOf('data-compact-switcher-project="remote:p1"'),
	);
});

// @covers workspace-and-project-tabs: Compact switcher folder tree
test('the drawer opens on the project in front, its tree in folder order', () => {
	const markup = switcher({});
	assert.match(
		markup,
		/data-compact-switcher-project="local:p1"[^>]*|aria-pressed="true"[^>]*data-compact-switcher-project="local:p1"/,
	);
	const order = [
		'>General<',
		'>server<',
		'>mobile-rail<',
		'>claude<',
		'>scratch<',
	].map((text) => markup.indexOf(text));
	assert.ok(
		order.every((index) => index >= 0),
		'every folder and row is listed',
	);
	assert.deepEqual(
		order,
		[...order].sort((left, right) => left - right),
	);
	// The whole header line is the folder's disclosure.
	assert.match(
		markup,
		/data-compact-switcher-folder-toggle="local:folder:wt"[^>]*aria-label="worktree-mobile-rail" aria-expanded="true"/,
	);
	assert.match(markup, /compact-drawer__folder-glyph/);
	// Every folder carries a glyph, so every name starts on one line.
	const heads = markup.match(/data-compact-switcher-folder-toggle=/g) ?? [];
	const icons = markup.match(/compact-drawer__folder-icon/g) ?? [];
	assert.ok(heads.length >= 2);
	assert.equal(icons.length, heads.length);
});

// @covers workspace-and-project-tabs: Compact switcher Home panel
test('opening on Home presents the sections and what needs you', () => {
	const markup = switcher({
		isHomeSelected: true,
		homeFrontSection: 'workflows',
	});
	assert.match(markup, /data-compact-home-panel="true"/);
	const sections = [
		...markup.matchAll(/data-compact-home-section="(\w+)"/g),
	].map((match) => match[1]);
	assert.deepEqual(sections, [
		'home',
		'tabs',
		'bots',
		'automations',
		'workflows',
		'recordings',
	]);
	assert.match(
		markup,
		/aria-current="page"[^>]*data-compact-home-section="workflows"/,
	);
	assert.match(markup, /data-compact-needs-you="true"/);
	assert.match(markup, />codex</);
	// Home has no edit control and no folder tree.
	assert.doesNotMatch(markup, /data-compact-switcher-edit/);
	assert.doesNotMatch(markup, /data-compact-switcher-folder=/);
	// With Home presented the create bar offers New project alone.
	assert.doesNotMatch(markup, /data-compact-switcher-new-terminal/);
	assert.match(
		markup,
		/compact-drawer__create-wide"[^>]*>(?:(?!<\/button>)[\s\S])*New project/,
	);
});

// @covers workspace-and-project-tabs: Compact switcher folder header
test('a folder header holds its count, a new-terminal control, and a ⋯ menu', () => {
	const markup = switcher({});
	assert.match(markup, /data-compact-switcher-folder-add="local:folder:wt"/);
	assert.match(
		markup,
		/aria-label="New terminal in worktree-mobile-rail of Paged"/,
	);
	assert.match(markup, /data-compact-switcher-folder-menu="local:folder:wt"/);
	assert.match(markup, /aria-label="More for worktree-mobile-rail"/);
	// An empty folder offers one New terminal entry, which stands in for its
	// header's + and carries its name; it shows no count of nothing.
	assert.match(
		markup,
		/aria-label="New terminal in scratch of Paged"[^>]*data-compact-switcher-empty-folder="local:folder:empty"/,
	);
	assert.doesNotMatch(
		markup,
		/data-compact-switcher-folder-add="local:folder:empty"/,
	);
	const empty = markup.slice(
		markup.indexOf('data-compact-switcher-folder-toggle="local:folder:empty"'),
		markup.indexOf('data-compact-switcher-empty-folder="local:folder:empty"'),
	);
	assert.doesNotMatch(empty, /compact-drawer__folder-count/);
});

test('every row ends in ⋯, with a dial column only for terminals', () => {
	const markup = switcher({});
	const rows = markup.match(/class="compact-drawer__row[ "]/g) ?? [];
	const terminals = markup.match(/data-compact-switcher-terminal="/g) ?? [];
	const dials = markup.match(/data-compact-workflow-slot="true"/g) ?? [];
	const menus = markup.match(/data-compact-switcher-row-menu="/g) ?? [];
	assert.equal(dials.length, terminals.length);
	assert.equal(menus.length, rows.length);
	assert.match(markup, /aria-label="More for claude"/);
	// The folder header's trailing column is the rows' ⋯ column.
	assert.match(
		markup,
		/compact-drawer__wslot"><button[^>]*compact-drawer__folder-more/,
	);
	assert.match(
		markup,
		/compact-drawer__wslot"><button[^>]*compact-drawer__row-more/,
	);
});

test('a workflow-less terminal gives the dial column back to its title', async () => {
	const css = await readFile('src/workspace/CompactSwitcher.css', 'utf8');
	assert.match(css, /\.compact-drawer__dial:empty \{\s*display: none;/);
});

test('a row carries its preview line, and a row without one carries none', () => {
	const markup = switcher({});
	assert.match(markup, /compact-drawer__row-sub">✓ built in 2\.41s</);
	assert.equal(
		(markup.match(/compact-drawer__row-sub/g) ?? []).length,
		1,
		'a terminal with no buffer must show no placeholder',
	);
});

test('the panel on screen is the current row', () => {
	const markup = switcher({});
	assert.match(
		markup,
		/aria-current="true"[^>]*data-compact-switcher-terminal="local:panel-a"/,
	);
});

// @covers terminal-activity-signals: Compact switcher activity presentation
test('row state uses the shared activity vocabulary, and working is a dot', () => {
	const markup = switcher({});
	assert.match(markup, /agent-status-indicator--working/);
	assert.match(markup, /agent-status-indicator--idle/);
});

test('the panel header summarises its terminals', () => {
	const markup = switcher({});
	assert.match(markup, /data-compact-switcher-summary="local:p1"/);
	assert.match(markup, /aria-label="1 working, 1 idle"/);
	assert.match(
		markup,
		/compact-drawer__summary-group--working">1 working<\/span><span class="compact-drawer__summary-group"> · 1 idle</,
	);
});

test('the split control repeats the remembered launcher and names where it creates', () => {
	const shell = switcher({});
	assert.match(shell, /data-compact-launcher="shell"/);
	assert.match(shell, /compact-drawer__split-label">Terminal</);
	// The folder it creates in is on the control, not only in its name.
	assert.match(
		shell,
		/compact-drawer__split-target"[^>]*>in (?:<!-- -->)?General</,
	);
	assert.match(shell, /aria-label="New Terminal terminal in General of Paged"/);
	assert.match(shell, /data-compact-switcher-launchers="true"/);
	// The shared icon button writes its name before its classes.
	assert.match(
		shell,
		/<button[^>]*aria-label="New project"[^>]*compact-drawer__create-icon"/,
	);
	// Add connection lives in the Servers panel's create bar, not a project's.
	assert.doesNotMatch(shell, /Add connection/);

	const codex = switcher({ rememberedLauncherId: 'codex' });
	assert.match(codex, /compact-drawer__split-label">Codex</);
	assert.match(codex, /aria-label="New Codex terminal in General of Paged"/);

	const gone = switcher({ rememberedLauncherId: 'retired' });
	assert.match(gone, /compact-drawer__split-label">Terminal</);
});

// @covers workspace-and-project-tabs: Compact switcher actions on another connection
test('another server project offers only what switches there first', () => {
	const markup = switcher({
		frontProjectKey: 'remote:p1',
		groups: [
			...groups,
			{
				projects: [remotePaged],
				serverId: 'remote',
				serverLabel: 'paged-prod',
			},
		],
	});
	// The project presented is another server's: no edit control, and its
	// split control starts the default shell whatever this device remembers.
	assert.doesNotMatch(markup, /data-compact-switcher-edit/);
	assert.match(markup, /data-compact-launcher="shell"/);
	assert.match(markup, />deploy</);
});

test("another server's menus offer only what needs no switch", async () => {
	// The menus are layers opened by a press, so their gating is read from the
	// component: a static render never opens one.
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	const rowLayer = source.slice(
		source.indexOf("if (layer?.kind === 'row')"),
		source.indexOf("layer?.kind === 'folder'"),
	);
	// Open is always offered; Rename, Move and Close only on this server.
	assert.match(rowLayer, /key: 'open'[\s\S]*if \(own\) \{[\s\S]*key: 'rename'/);
	assert.match(rowLayer, /const own = row\.serverId === currentServer\.id;/);
	const folderLayer = source.slice(
		source.indexOf("layer?.kind === 'folder'"),
		source.indexOf("layer?.kind === 'dropup'"),
	);
	assert.match(
		folderLayer,
		/isOwnServer && props\.folderMenuFor !== undefined[\s\S]*: \[\];/,
	);
	const launchers = source.slice(
		source.indexOf('const launcherItems'),
		source.indexOf('const announce'),
	);
	// Another server gets the default shell alone, and is told where to go.
	assert.match(
		launchers,
		/const ids = \[COMPACT_SHELL_LAUNCHER, \.\.\.\(own \? launcherIds : \[\]\)\];/,
	);
	assert.match(
		launchers,
		/Switch to \$\{serverLabelOf\(project\.serverId\)\} for its launchers\./,
	);
	const create = source.slice(
		source.indexOf('const create = ('),
		source.indexOf('const launcherItems'),
	);
	assert.match(
		create,
		/project\.serverId === currentServer\.id\s*\?\s*launcherId\s*:\s*COMPACT_SHELL_LAUNCHER/,
	);
});

test("another server's project draws no grips or close controls in its rail", () => {
	const markup = switcher({
		groups: [
			...groups,
			{
				projects: [remotePaged],
				serverId: 'remote',
				serverLabel: 'paged-prod',
			},
		],
	});
	assert.doesNotMatch(
		markup,
		/data-compact-switcher-close-project="remote:p1"/,
	);
});

test('the filter starts collapsed and takes no focus', () => {
	const markup = switcher({});
	assert.match(markup, /aria-label="Search terminals and projects"/);
	assert.doesNotMatch(markup, /<input/);
	assert.doesNotMatch(markup, /autoFocus|autofocus/);
});

test('the drawer opens on Tabs when it presents the project in front', () => {
	const markup = switcher({
		agents: React.createElement('div', { className: 'agents-probe' }, 'agent'),
	});
	assert.match(markup, /role="tablist"/);
	const tabs = [...markup.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map(
		([tab]) => tab,
	);
	assert.deepEqual(
		tabs.map((tab) => /aria-label="(\w+)"/.exec(tab)?.[1]),
		['Tabs', 'Agents'],
	);
	assert.match(tabs[0], /aria-selected="true"/);
	assert.doesNotMatch(markup, /agents-probe/);
});

test('no tab bar without agents content, or for a background project', () => {
	assert.doesNotMatch(switcher({}), /role="tablist"/);
	assert.doesNotMatch(
		switcher({
			frontProjectKey: 'local:p2',
			agents: React.createElement('div', null, 'agent'),
			isHomeSelected: true,
		}),
		/role="tablist"/,
	);
});

test('a rail project is the long-press target for editing it', () => {
	const markup = switcher({});
	assert.match(markup, /title="Long-press to edit project"/);
	// The tile's name carries what its badge shows.
	assert.match(markup, /aria-label="Paged, 1 working, 1 idle"/);
	assert.match(markup, /compact-drawer__rail-label" aria-hidden="true">Paged</);
	assert.match(markup, /compact-drawer__rail-label" aria-hidden="true">Home</);
});

test('a swipe on a rail tile scrolls the rail outside edit mode', async () => {
	const css = await readFile('src/workspace/CompactSwitcher.css', 'utf8');
	const item = css.match(
		/\.compact-drawer__rail-item \.compact-drawer__rail-tile \{([\s\S]*?)\n\}/,
	)?.[1];
	assert.ok(item);
	assert.doesNotMatch(item, /touch-action: none/);
	assert.match(
		css,
		/\.compact-drawer__rail-item--editable \{\s*touch-action: none;/,
	);
});

test('every tree and header control is a 44px target', async () => {
	const css = await readFile('src/workspace/CompactSwitcher.css', 'utf8');
	for (const selector of [
		'.compact-drawer__icon',
		'.compact-drawer__grip',
		'.compact-drawer__folder-name',
		'.compact-drawer__empty-folder',
	]) {
		const escaped = selector.replace(/[.]/g, '\\.');
		const blocks = [
			...css.matchAll(new RegExp(`${escaped}[,\\s][^{]*\\{([^}]*)\\}`, 'g')),
		].map((match) => match[1]);
		const height = blocks
			.map((block) => Number(block.match(/(?:min-)?height: (\d+)px;/)?.[1]))
			.find((value) => Number.isFinite(value));
		assert.ok(height >= 44, `${selector} is ${height}px`);
	}
});

test('the header closes the drawer, and Show folder is in the folder menu', async () => {
	const markup = switcher({});
	assert.match(markup, /aria-label="Close switcher"/);
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	const folderLayer = source.slice(
		source.indexOf("layer?.kind === 'folder'"),
		source.indexOf("layer?.kind === 'dropup'"),
	);
	assert.match(
		folderLayer,
		/launcherItems\(presented, folder[\s\S]*key: 'show-folder'[\s\S]*props\.onActivateFolder\(presented, folder\)[\s\S]*entries\.forEach/,
	);
});

test('rows open their menu by long press, secondary click, or the keyboard', async () => {
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	assert.match(
		source,
		/event\.key === 'ContextMenu' \|\| \(event\.key === 'F10' && event\.shiftKey\)/,
	);
	const component = source.slice(
		source.indexOf('function PanelRow('),
		source.indexOf('function FolderSection('),
	);
	// bindClick lets a completed long press swallow the click that follows it.
	assert.match(component, /onClick=\{longPress\.bindClick\(/);
	assert.match(component, /useMenuGesture\(onMenu, isEditing\)/);
	assert.match(component, /aria-haspopup="menu"/);
});

test('the dismiss key closes the topmost layer first', async () => {
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	// The dropup's folder picker, then a menu or the dropup, then the filter,
	// and only then the drawer.
	assert.match(
		source,
		/if \(current\?\.kind === 'dropup' && current\.picking === true\)\s*collapsePicker\(\{ \.\.\.current, picking: false \}\);\s*else if \(current !== null\) closeLayer\(\);\s*else if \(searchOpenRef\.current\) closeSearch\(\);\s*else onDismiss\(\);/,
	);
	// The drawer shell routes a press beside the drawer and the key here.
	assert.match(source, /onPressOutside=\{dismissTopLayer\}/);
	assert.match(source, /onEscape=\{dismissTopLayer\}/);
	// A drag in progress owns the key.
	assert.match(source, /isEscapeEnabled=\{\(\) => !gripDragState\.active\}/);
	// The switcher draws no Escape listener of its own.
	assert.doesNotMatch(source, /addEventListener\('keydown'/);
});

test('the entrance is the shared drawer shell alone, and reduced motion removes it', async () => {
	const own = await readFile('src/workspace/CompactSwitcher.css', 'utf8');
	// The switcher draws no entrance, scrim, or geometry of its own.
	assert.doesNotMatch(own, /animation:|@keyframes/);
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	assert.match(source, /<CompactEdgeDrawer\s+edge="leading"/);
	const shell = await readFile('src/workspace/CompactEdgeDrawer.css', 'utf8');
	const animated = [
		...shell.matchAll(/\n(\.[\w-]+(?:[^{]*))\{[^}]*animation:/g),
	];
	assert.equal(animated.length, 1);
	assert.match(animated[0][1], /^\.compact-edge-drawer\s*$/);
	assert.match(
		shell,
		/@media \(prefers-reduced-motion: reduce\) \{\s*\.compact-edge-drawer \{\s*animation: none;/,
	);
});

test('the launcher dropup picks its folder with Open in, not a chip per folder', async () => {
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	assert.doesNotMatch(source, /compact-drawer__chip/);
	assert.doesNotMatch(source, /kind: 'server'/);
	const dropup = source.slice(source.indexOf("layer?.kind === 'dropup'"));
	// One folder: nothing to pick, so no disclosure.
	assert.match(dropup, /const canPick = folders\.length > 1;/);
	assert.match(dropup, /aria-expanded=\{picking\}/);
	assert.match(dropup, /data-compact-dropup-open-in="true"/);
	// While picking, the filter and the list stand in for the entries.
	assert.match(dropup, /picking \? \[\] : launcherItems\(/);
	const picker = source.slice(
		source.indexOf('function FolderPicker('),
		source.indexOf(
			'/* ---------------------------------------------------------------- shell */',
		),
	);
	assert.match(picker, /aria-label="Filter folders"/);
	assert.match(picker, /role="listbox"/);
	assert.match(
		picker,
		/displayFolderName\(folder\.name\)\.toLowerCase\(\)\.includes\(needle\)/,
	);
	assert.match(picker, /No folders match/);
	// The field is 16px and scaled back, like the switcher's own filter.
	assert.match(picker, /className="compact-drawer__field"/);
});

test('a workflow step line names the step being worked on or waiting', () => {
	const view = (steps) => ({
		state: 'attached',
		workflow: { steps },
	});
	assert.equal(workflowStepLine(undefined), undefined);
	assert.equal(
		workflowStepLine(
			view([
				{ status: 'done', title: 'Propose' },
				{ status: 'needs_input', title: 'Review' },
				{ status: 'not_started', title: 'Ship' },
			]),
		),
		'Needs input · 2/3 Review',
	);
	assert.equal(
		workflowStepLine(
			view([
				{ status: 'done', title: 'Propose' },
				{ status: 'running', title: 'Implement' },
			]),
		),
		'2/2 Implement',
	);
	assert.equal(
		workflowStepLine(view([{ status: 'done', title: 'Propose' }])),
		'All 1 step done',
	);
});

/* ------------------------------------------------------------ the wiring */

test('the drawer is given agents only for a project in front with agents on', async () => {
	const app = await readFile('src/App.tsx', 'utf8');
	const wiring = app.slice(
		app.indexOf('<CompactSwitcher'),
		app.indexOf('onActivatePanel={(row) => {'),
	);
	assert.match(wiring, /settings\.agentIntegration\.enabled/);
	assert.match(wiring, /!isHomeSelected/);
	assert.match(wiring, /activeProject !== null/);
	assert.match(app, /onCompactAgentActivated=\{closeCompactSwitcher\}/);
});

test('editing a switcher panel names the panel rather than racing activation', async () => {
	const app = await readFile('src/App.tsx', 'utf8');
	const handler = app.slice(
		app.indexOf('const editCompactSwitcherPanel'),
		app.indexOf('const closeCompactSwitcherPanel'),
	);
	assert.match(handler, /activateCompactSwitcherPanel\(row\)/);
	assert.match(
		handler,
		/'terminay-edit-terminal',\s*\{\s*detail: \{ panelId: row\.panelId \}/,
	);
	assert.doesNotMatch(handler, /requestAnimationFrame|setTimeout/);
});

test('closing a switcher panel uses the hidden tab close events', async () => {
	const app = await readFile('src/App.tsx', 'utf8');
	const handler = app.slice(
		app.indexOf('const closeCompactSwitcherPanel'),
		app.indexOf('const createCompactSwitcherTerminal'),
	);
	assert.match(handler, /terminay-request-close-terminal/);
	assert.match(handler, /terminay-request-close-file/);
	assert.match(handler, /panelId: row\.panelId/);
	assert.match(handler, /sessionId: row\.sessionId/);
});

test('closing a switcher project uses the project tab close path', async () => {
	const app = await readFile('src/App.tsx', 'utf8');
	const wiring = app.slice(
		app.indexOf('<CompactSwitcher'),
		app.indexOf('onDismiss={closeCompactSwitcher}'),
	);
	assert.match(wiring, /onCloseProject=\{\(group\) => \{/);
	assert.match(wiring, /closeComposedTab\(/);
});

test('folder actions in the drawer are the Folders tree context menu', async () => {
	const app = await readFile('src/App.tsx', 'utf8');
	assert.match(app, /describeFolderMenuRef\.current = describeFolderMenu;/);
	const handler = app.slice(
		app.indexOf('const runCompactFolderAction'),
		app.indexOf('const reportCompactError'),
	);
	// Run in the folder's own workspace, brought to the front first.
	assert.match(handler, /runInFolderWorkspace\(/);
	assert.match(
		handler,
		/workspace\.folderMenu\(folder\.folderId\)\?\.run\(action, origin\)/,
	);
	const controller = await readFile(
		'src/workspace/useFolderMenuController.tsx',
		'utf8',
	);
	assert.match(controller, /entries=\{shownMenu\.entries\}/);
});

test('the host application menu runs across the top of the drawer, when there is one', () => {
	const without = switcher({});
	assert.doesNotMatch(without, /data-compact-switcher-app-menu/);
	const markup = switcher({
		applicationMenu: React.createElement(
			'nav',
			{ 'aria-label': 'Application menu' },
			'Terminay Edit View Help',
		),
	});
	// Above both the rail and the panel.
	const band = markup.indexOf('data-compact-switcher-app-menu="true"');
	assert.ok(band > -1, 'the band is drawn');
	assert.ok(band < markup.indexOf('compact-drawer__rail'));
	assert.ok(band < markup.indexOf('compact-drawer__panel'));
	assert.match(markup, /aria-label="Application menu"/);
});

test('rail tiles carry a visible label and an activity summary in their name', () => {
	const markup = switcher({});
	assert.match(
		markup,
		/data-compact-switcher-project="local:p1"(?:(?!<\/button>)[\s\S])*compact-drawer__rail-label[^>]*>Paged</,
	);
	assert.match(
		markup,
		/data-compact-switcher-home(?:(?!<\/button>)[\s\S])*compact-drawer__rail-label[^>]*>Home</,
	);
	// The badge is hidden, so the name has to say what it counts.
	const name = markup.match(
		/aria-label="([^"]*)"[^>]*data-compact-switcher-project="local:p1"/,
	)?.[1];
	assert.ok(name?.startsWith('Paged, '), name);
	assert.match(name, /working/);
});

test('an empty folder offers one New terminal entry and no count or + control', () => {
	const markup = switcher({ selectedProjectKey: 'local:p1' });
	const group = markup.match(
		/data-compact-switcher-folder-group="local:folder:empty"[\s\S]*?(?=data-compact-switcher-folder-group=|<\/section>|$)/,
	)?.[0];
	assert.ok(group, 'the empty folder is listed');
	assert.match(group, /compact-drawer__empty-folder/);
	assert.doesNotMatch(group, /compact-drawer__folder-add/);
	assert.doesNotMatch(group, /compact-drawer__folder-count/);
	// A folder with terminals keeps its + control and count.
	assert.match(
		markup,
		/data-compact-switcher-folder-group="local:folder:general"(?:(?!data-compact-switcher-folder-group=)[\s\S])*compact-drawer__folder-count[^>]*>1<(?:(?!data-compact-switcher-folder-group=)[\s\S])*compact-drawer__folder-add/,
	);
});

test('the split create control names the folder it creates in', () => {
	const markup = switcher({ selectedProjectKey: 'local:p1' });
	assert.match(markup, /compact-drawer__split-target[^>]*>in General</);
});
