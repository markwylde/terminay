import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(process.cwd(), '.account-sync-ui-test-'));
const outfile = join(directory, 'ui.cjs');
await build({
	stdin: {
		contents: `
			export { AccountSyncView } from './src/components/settings/AccountSyncPanel';
			export { JoinedDevicesSection } from './src/shared/JoinedDevices';
			export { RemoteAccessConnectionMenu } from './src/workspace/RemoteAccessConnectionMenu';
			export { ConnectionsControl, serverRows } from './src/workspace/ConnectionsControl';
			export { createHostAccount } from './src/shared/connections/hostAccount';
			export { createDesktopConnectionHost } from './src/shared/connections/hostConnections';
			export { ConfirmProvider, DesignRoot } from '@terminay/design-system';
		`,
		loader: 'tsx',
		resolveDir: process.cwd(),
	},
	outfile,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react', 'react-dom'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const ui = require(outfile);
test.after(() => rm(directory, { force: true, recursive: true }));

const noop = async () => {};
const account = {
	read: noop, subscribe: () => noop, signIn: noop, cancelSignIn: noop, signOut: noop,
	confirmKey: noop, declineKey: noop, setSync: noop, deleteRecords: noop,
};
const profiles = [
	{ id: 'local:a', label: 'Local', status: 'connected', isLocal: true },
	{ id: 'remote:b', label: 'Build box', status: 'offline' },
	{ id: 'remote:c', label: 'LAN box', status: 'offline' },
];
const view = (state, more = {}) =>
	renderToStaticMarkup(
		React.createElement(ui.AccountSyncView, {
			account,
			act: noop,
			changes: {},
			profiles,
			setSync: noop,
			state: { enabled: true, status: 'signed-in', unreadable: 0, servers: [], ...state },
			...more,
		}),
	);

// @covers account-sync: Signing in is optional
test('signed out, the page offers sign-in and lists no server', () => {
	const markup = view({ status: 'signed-out' });
	assert.match(markup, /Sign in…/u);
	assert.match(markup, /encrypted before they leave this computer/u);
	assert.doesNotMatch(markup, /role="switch"|Delete…|Sign out/u);
	assert.match(view({ status: 'signing-in' }), /Waiting for your browser.*Cancel/u);
});

// @covers account-sync: The account key stays where it is held
test('an account that cannot be read is not shown as signed out', () => {
	const markup = view({ status: 'unavailable', problem: 'It could not be read.' });
	assert.match(markup, /It could not be read\./u);
	assert.match(markup, /Account unavailable/u);
	assert.match(markup, /still saved on this computer/u);
	assert.match(markup, /Try again/u);
	assert.doesNotMatch(markup, /Not signed in|Sign in…|role="switch"|Delete…/u);
});

// @covers account-sync: Syncing is chosen per server
test('signed in, each server has its own switch and says why it cannot sync', () => {
	const markup = view({
		displayName: 'Sam',
		servers: [
			{ profileId: 'local:a', sync: 'on' },
			{ profileId: 'remote:b', sync: 'off' },
			{ profileId: 'remote:c', sync: 'unavailable', detail: 'Reached directly.' },
			{ profileId: 'remote:gone', sync: 'on' },
		],
	});
	const switches = markup.match(/<button[^>]*role="switch"[^>]*>/gu);
	assert.equal(switches.length, 3, 'a server that is no longer saved has no row');
	assert.match(switches[0], /aria-checked="true"/u);
	assert.match(switches[1], /aria-checked="false"/u);
	assert.match(switches[2], /aria-disabled="true"/u);
	assert.match(markup, /Reached directly\./u);
	assert.match(markup, /Sam/u);
	assert.match(markup, /Sign out/u);
	assert.match(markup, /Delete synced data/u);
});

test('a change in progress and a change that failed are both said on their own row', () => {
	const servers = [
		{ profileId: 'local:a', sync: 'off' },
		{ profileId: 'remote:b', sync: 'off' },
	];
	const markup = view(
		{ servers },
		{ changes: { 'local:a': { busy: 'on' }, 'remote:b': { error: 'It is offline.' } } },
	);
	assert.match(markup, /Turning on…/u);
	assert.match(markup, /role="alert"[^>]*>It is offline\./u);
});

// @covers account-sync: Revoking a device ends sync for the server
test('sync that ended because a device was removed says so, with its switch off', () => {
	const markup = view({
		servers: [
			{
				profileId: 'remote:b',
				sync: 'ended',
				detail: 'Sync stopped because a device was removed from this server.',
			},
		],
	});
	assert.match(markup, /aria-checked="false"/u);
	assert.match(markup, /Sync stopped because a device was removed/u);
	assert.match(markup, /sign it out of your account/u);
});

// @covers account-sync: A changed account key needs confirmation
test('a changed key shows the choice and no server switches', () => {
	const markup = view({ status: 'key-changed', displayName: 'Sam' });
	assert.match(markup, /Your account’s key changed/u);
	assert.match(markup, /Review…/u);
	assert.doesNotMatch(markup, /role="switch"|Delete…/u);
	assert.match(view({ status: 'sign-in-needed' }), /Sign in again to keep syncing/u);
});

test('a problem and records that could not be read are shown', () => {
	const markup = view({ problem: 'The account service did not answer.', unreadable: 2 });
	assert.match(markup, /role="alert"[^>]*>.*The account service did not answer\./u);
	assert.match(markup, /2 synced servers could not be read/u);
});

const rooted = (element) =>
	renderToStaticMarkup(
		React.createElement(
			ui.DesignRoot,
			null,
			React.createElement(ui.ConfirmProvider, null, element),
		),
	);
const joined = [
	{ deviceId: 'device-1', joinedAt: new Date().toISOString(), name: 'Terminay Desktop' },
];
const status = {
	activeConnectionCount: 0, pendingApprovals: [], joinedDevices: joined, connections: [],
	pairedDevices: [], isRunning: true, errorMessage: null, configurationIssue: null,
};
const menu = (more = {}) =>
	rooted(
		React.createElement(ui.RemoteAccessConnectionMenu, {
			currentServerLabel: 'Local',
			isOpen: true,
			isToggling: false,
			menuRef: { current: null },
			onOpenConnection: noop,
			onOpenPairingQr: noop,
			onToggleExposure: noop,
			onToggleMenu: noop,
			onCloseMenu: noop,
			onKeepDevice: noop,
			onRevokeDevice: noop,
			status,
			tone: '',
			...more,
		}),
	);

// @covers account-sync: Joining through sync is announced
test('a joined device is announced in Settings and in the header, with Revoke and Keep', () => {
	const settings = rooted(
		React.createElement(ui.JoinedDevicesSection, {
			devices: joined, onKeep: noop, onRevoke: noop,
		}),
	);
	for (const markup of [settings, menu()]) {
		assert.match(markup, /Terminay Desktop joined/u);
		assert.match(markup, />Keep</u);
		assert.match(markup, />Revoke…</u);
		assert.match(markup, /sign it out of your account too/u);
	}
	assert.match(menu(), /aria-label="Open connection menu, Local, exposed, 1 device joined through sync"/u);
	const quiet = menu({ status: { ...status, joinedDevices: [] } });
	assert.doesNotMatch(quiet, /joined|remote-access-button__badge/u);
});

// @covers account-sync: Synced servers appear on a signed-in device
test('a synced server is marked in the header list', () => {
	const servers = [...profiles, { id: 'synced:x', label: 'Laptop', status: 'offline', synced: true }];
	assert.deepEqual(
		ui.serverRows(servers, 'local:a').map((row) => [row.label, row.isSynced]),
		[['Local', false], ['Build box', false], ['LAN box', false], ['Laptop', true]],
	);
	const markup = renderToStaticMarkup(
		ui.ConnectionsControl({
			currentProfileId: 'local:a', currentServerLabel: 'Local', onSwitch: noop, servers,
		}),
	);
	assert.equal(markup.match(/>Synced</gu).length, 1);
});

// @covers account-sync: The account key stays where it is held
test('a window reaches the account only through the host capability', async () => {
	const context = {
		hostBridgeVersion: 1, schemaVersion: 1, profileId: 'local:a', serverId: 's', sourceId: 'x',
		windowId: 'w', profiles: [], capabilities: { connections: 1 },
	};
	const asked = [];
	let send;
	const host = {
		requestAction: async (request) => {
			asked.push(request.action);
			return { enabled: false, status: 'signed-out', unreadable: 0, servers: [] };
		},
		subscribeEvent: (listener) => {
			send = listener;
			return () => {};
		},
	};
	assert.equal(ui.createDesktopConnectionHost(context, host).account, undefined);
	const offered = ui.createDesktopConnectionHost(
		{ ...context, capabilities: { connections: 1, account: 1 } },
		host,
	).account;
	assert.equal((await offered.read()).enabled, false);
	await offered.setSync('remote:b', true);
	assert.deepEqual(asked, [
		{ type: 'account.read' },
		{ type: 'account.sync-set', profileId: 'remote:b', enabled: true },
	]);
	const heard = [];
	offered.subscribe((state) => heard.push(state.status));
	send({ event: { type: 'connections.changed', profiles: [] } });
	send({
		event: {
			type: 'account.changed',
			state: { enabled: true, status: 'signed-in', unreadable: 0, servers: [] },
		},
	});
	assert.deepEqual(heard, ['signed-in']);
});
