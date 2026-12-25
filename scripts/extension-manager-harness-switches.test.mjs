import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const directory = await mkdtemp(
	join(process.cwd(), '.extension-manager-test-'),
);
const outfile = join(directory, 'extension-manager.cjs');
await build({
	entryPoints: ['src/components/ExtensionManager.tsx'],
	outfile,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const { ExtensionManager, ExtensionPreview, extensionListStatus, installCompletion, harnessSwitchKey, isHarnessEnabled } = require(
	outfile,
);
test.after(async () => {
	await rm(directory, { recursive: true, force: true });
});

const SOURCE = 'com.terminay.builtin-agents/agents';
const agentsExtension = {
	id: 'com.terminay.builtin-agents',
	packageName: 'terminay-builtin-agents',
	displayName: 'Built-in Agents',
	description: 'Agent status and Terminay MCP registration.',
	version: '1.0.0',
	state: 'installed',
	official: true,
	permissions: ['agent-observation', 'mcp-registration'],
	dependants: [],
	agentSessionSources: [
		{
			id: SOURCE,
			displayName: 'Agents',
			harnesses: [
				{ id: 'claude-code', displayName: 'Claude Code' },
				{ id: 'codex', displayName: 'Codex' },
				{ id: 'grok', displayName: 'Grok' },
				{ id: 'oh-my-pi', displayName: 'oh-my-pi' },
				{ id: 'antigravity', displayName: 'Antigravity' },
				{ id: 'opencode', displayName: 'OpenCode' },
			],
		},
	],
};

function render(props) {
	return renderToStaticMarkup(
		React.createElement(ExtensionManager, {
			extensions: [agentsExtension],
			serverName: 'This Mac',
			revision: 1,
			onPreview: async () => {
				throw new Error('unused');
			},
			onPreviewPackageFile: async () => {
				throw new Error('unused');
			},
			onInstall: async () => {},
			onUpdate: async () => {},
			onAction: async () => {},
			...props,
		}),
	);
}

/** The markup of each harness switch row, from its key on. */
function harnessRows(markup) {
	return markup
		.split('data-harness-switch="')
		.slice(1)
		.map((row) => row.split('</div></div>')[0]);
}

// @covers extension-platform: Harness switches for session sources
test('a session source extension card shows one switch per declared harness, on by default', () => {
	const markup = render({ onHarnessSwitchChange: () => {} });
	for (const harness of [
		'claude-code',
		'codex',
		'grok',
		'oh-my-pi',
		'antigravity',
		'opencode',
	]) {
		assert.match(
			markup,
			new RegExp(`data-harness-switch="${SOURCE}/${harness}"`),
		);
	}
	// Each is a switch named after its harness, saying what it reports.
	const rows = harnessRows(markup);
	assert.equal(rows.length, 6);
	for (const row of rows) assert.match(row, /role="switch"[^>]*aria-checked="true"/u);
	assert.equal(markup.match(/>Report [^<]+ sessions\.</g)?.length, 6);
});

// @covers built-in-extensions: Disabling an agent extension is scoped to that extension
test('a switched-off harness renders off and the others stay on', () => {
	const markup = render({
		harnessSwitches: { [`${SOURCE}/grok`]: false },
		onHarnessSwitchChange: () => {},
	});
	const rows = harnessRows(markup);
	assert.equal(rows.filter((row) => /role="switch"[^>]*aria-checked="true"/u.test(row)).length, 5);
	const grok = rows.find((row) => row.startsWith(`${SOURCE}/grok"`));
	assert.match(grok, /role="switch"[^>]*aria-checked="false"/u);
});

test('harness switch keys pair the source id with the harness id and default to on', () => {
	assert.equal(harnessSwitchKey(SOURCE, 'codex'), `${SOURCE}/codex`);
	assert.equal(isHarnessEnabled({}, SOURCE, 'codex'), true);
	assert.equal(
		isHarnessEnabled({ [`${SOURCE}/codex`]: false }, SOURCE, 'codex'),
		false,
	);
	assert.equal(
		isHarnessEnabled({ [`${SOURCE}/codex`]: true }, SOURCE, 'codex'),
		true,
	);
});

test('an extension without session sources renders no harness switches', () => {
	const markup = renderToStaticMarkup(
		React.createElement(ExtensionManager, {
			extensions: [
				{ ...agentsExtension, id: 'lang', agentSessionSources: undefined },
			],
			serverName: 'This Mac',
			revision: 1,
			onPreview: async () => ({}),
			onPreviewPackageFile: async () => ({}),
			onInstall: async () => {},
			onUpdate: async () => {},
			onAction: async () => {},
		}),
	);
	assert.doesNotMatch(markup, /data-harness-switch/);
});

test('settings keep only well-formed harness switches', async () => {
	const settingsOut = join(directory, 'terminal-settings.cjs');
	await build({
		entryPoints: ['src/terminalSettings.ts'],
		outfile: settingsOut,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	const { normalizeTerminalSettings, defaultTerminalSettings } =
		require(settingsOut);
	assert.deepEqual(defaultTerminalSettings.agentIntegration.harnesses, {});
	const normalized = normalizeTerminalSettings({
		agentIntegration: {
			enabled: true,
			harnesses: {
				[`${SOURCE}/grok`]: false,
				[`${SOURCE}/codex`]: true,
				'not a key': false,
				[`${SOURCE}/oh-my-pi`]: 'off',
			},
		},
	});
	assert.deepEqual(normalized.agentIntegration.harnesses, {
		[`${SOURCE}/grok`]: false,
		[`${SOURCE}/codex`]: true,
	});
	assert.deepEqual(
		normalizeTerminalSettings({ agentIntegration: { enabled: false } })
			.agentIntegration,
		{ enabled: false, harnesses: {} },
	);
});

function withSource(extra, rest = {}) {
	return {
		...agentsExtension,
		...rest,
		agentSessionSources: [
			{ ...agentsExtension.agentSessionSources[0], ...extra },
		],
	};
}

// @covers extension-platform: Session source state in Extensions
test('an installed extension is On only while its sources are live', () => {
	for (const [extra, rest, expected] of [
		[{}, {}, { status: 'On', tone: 'ok' }],
		[{ status: 'live' }, {}, { status: 'On', tone: 'ok' }],
		[{ status: 'live', pending: ['antigravity'] }, {}, { status: 'On', tone: 'ok' }],
		[{ status: 'starting' }, {}, { status: 'Starting', tone: 'warn' }],
		[{ status: 'reconnecting' }, {}, { status: 'Reconnecting', tone: 'warn' }],
		[{ status: 'reconnecting' }, { state: 'disabled' }, { status: 'Off', tone: 'off' }],
		[{ status: 'reconnecting' }, { state: 'quarantined' }, { status: 'Quarantined', tone: 'bad' }],
	])
		assert.deepEqual(extensionListStatus(withSource(extra, rest)), expected);
});

// @covers extension-platform: Session source state in Extensions
test('a live source names only the harnesses that are not live', () => {
	const rowOf = (html, id) =>
		html
			.split('data-harness-switch="')
			.slice(1)
			.find((row) => row.startsWith(`${SOURCE}/${id}"`));
	const html = render({
		extensions: [
			withSource({ status: 'live', pending: ['antigravity'], failed: ['grok'] }),
		],
	});
	assert.match(rowOf(html, 'antigravity'), /Starting…/u);
	assert.match(rowOf(html, 'grok'), /Could not start\. Trying again…/u);
	assert.doesNotMatch(rowOf(html, 'codex'), /Starting|Could not/u);
	const lost = render({ extensions: [withSource({ status: 'reconnecting' })] });
	assert.match(lost, /Working, reconnecting/u);
	assert.doesNotMatch(lost, /Starting…|Could not start/u);
});

// @covers extension-platform: Extension actions and blocked-action reporting
test('an extension other extensions depend on lists them and cannot be uninstalled', () => {
	const offer = (dependants) =>
		renderToStaticMarkup(
			React.createElement(ExtensionManager, {
				extensions: [{ ...agentsExtension, dependants }],
				serverName: 'This Mac',
				revision: 1,
				onPreview: async () => ({}),
				onPreviewPackageFile: async () => ({}),
				onInstall: async () => {},
				onUpdate: async () => {},
				onAction: async () => {},
			}),
		);
	const uninstallButton = (markup) => markup.match(/<button[^>]*>[^<]*Uninstall…[^<]*<\/button>/u)?.[0];

	const blocked = offer(['Workflow Pack', 'Gitea Forge']);
	assert.match(blocked, /Used by Workflow Pack, Gitea Forge\. Uninstall them first\./u);
	assert.match(uninstallButton(blocked) ?? '', /aria-disabled="true"/u);
	// The other actions stay offered.
	for (const action of ['Update', 'Restart', 'Roll back'])
		assert.match(blocked, new RegExp(`>${action}<`, 'u'), action);

	const one = offer(['Workflow Pack']);
	assert.match(one, /Used by Workflow Pack\. Uninstall it first\./u);

	const free = offer([]);
	assert.doesNotMatch(free, /Used by/u);
	assert.ok(uninstallButton(free), 'Uninstall is offered');
	assert.doesNotMatch(uninstallButton(free), /aria-disabled="true"/u);
});

// @covers extension-platform: Extensions wording names the server in a sentence
test('the install page names a server without a name of its own as "this server"', () => {
	const unnamed = render({ serverName: 'This server', selectedId: '__install__' });
	assert.match(unnamed, /They run on this server and can access files and networks/u);
	assert.match(unnamed, /Upload a \.tgz package \(maximum 12 MiB\) to this server\./u);
	assert.doesNotMatch(unnamed, /This server/u);
	// A name is written as it is.
	const named = render({ serverName: 'Build Box', selectedId: '__install__' });
	assert.match(named, /They run on Build Box and can access/u);
	assert.match(named, /\(maximum 12 MiB\) to Build Box\./u);
});

// @covers extension-platform: Extensions wording names the server in a sentence
test('a package review names the server in its sentence and on its button', () => {
	const preview = {
		previewDigest: 'digest',
		packageName: 'example',
		version: '2.0.0',
		source: 'npm',
		integrity: 'sha512-example',
		permissions: [],
		dependencies: [],
		audit: null,
	};
	const review = (serverName, update) =>
		renderToStaticMarkup(
			React.createElement(ExtensionPreview, {
				preview,
				serverName,
				update,
				busy: false,
				onCancel: () => {},
				onConfirm: async () => {},
			}),
		);
	const install = review('This server', false);
	assert.match(install, /before running it on this server\./u);
	assert.match(install, /Install on this server</u);
	assert.match(review('This server', true), /Update on this server</u);
	assert.match(review('Build Box', true), /Update on Build Box</u);
	assert.equal(installCompletion(preview, false, 'This server'), 'example@2.0.0 was installed on this server.');
	assert.equal(installCompletion(preview, true, 'This server'), 'example@2.0.0 was updated on this server.');
	assert.equal(installCompletion(preview, true, 'Build Box'), 'example@2.0.0 was updated on Build Box.');
});

function renderReview(preview) {
	return renderToStaticMarkup(
		React.createElement(ExtensionPreview, {
			preview: {
				previewDigest: 'digest',
				packageName: 'example',
				version: '2.0.0',
				source: 'npmjs',
				integrity: 'sha512-example',
				permissions: [],
				dependencies: [],
				audit: null,
				...preview,
			},
			serverName: 'This server',
			update: false,
			busy: false,
			onCancel: () => {},
			onConfirm: async () => {},
		}),
	);
}

// @covers extension-platform: An install review states what the package asks for
test('a package review lists permissions, dependencies and the warning', () => {
	const markup = renderReview({
		permissions: ['network', 'agent-observation'],
		dependencies: ['left-pad@^1.3.0'],
		trustedCodeWarning: 'This is third-party trusted code.',
		audit: { critical: 1, high: 2, moderate: 3, low: 4 },
	});
	assert.match(markup, /network, agent-observation/u);
	assert.match(markup, /left-pad@\^1\.3\.0/u);
	assert.match(markup, /This is third-party trusted code\./u);
	assert.match(markup, /1 critical · 2 high · 3 moderate · 4 low/u);
});

// @covers extension-platform: An install review states what the package asks for
test('a package review says what is absent and that no audit ran', () => {
	const markup = renderReview({ audit: { critical: 0, high: 0, moderate: 0, low: 0 } });
	assert.match(markup, /None requested/u);
	assert.match(markup, /None declared/u);
	const unaudited = renderReview({ audit: null });
	assert.match(unaudited, /Not checked/u);
	assert.doesNotMatch(unaudited, /critical/u);
});

// @covers extension-platform: An install review states what the package asks for
test('a package review warns only for third-party code and never claims unreported dependencies', () => {
	const official = renderReview({ dependencies: null });
	assert.match(official, /Not reported by this server/u);
	assert.doesNotMatch(official, /None declared|third-party/u);
	assert.match(
		renderReview({ trustedCodeWarning: 'x' }),
		/third-party trusted code\. It runs on this server/u,
	);
});

