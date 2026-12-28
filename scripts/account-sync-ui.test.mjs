import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
			export { AccountElsewherePanel, AccountSyncView } from './src/components/settings/AccountSyncPanel';
			export { AccountAccessDialog } from './src/components/settings/AccountAccess';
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
	confirmKey: noop, declineKey: noop, addServer: noop, deleteRecords: noop, allowAccess: noop, stopAccess: noop, askLater: noop,
};
const profiles = [
	{ id: 'local:a', label: 'Local', status: 'connected', isLocal: true },
	{ id: 'remote:b', label: 'Build box', status: 'offline' },
	{ id: 'remote:c', label: 'LAN box', status: 'offline' },
];
const view = (state, more = {}) =>
	rooted(
		React.createElement(ui.AccountSyncView, {
			account,
			act: noop,
			change: noop,
			changes: {},
			openServer: noop,
			profiles,
			state: { status: 'signed-in', unreadable: 0, servers: [], ...state },
			...more,
		}),
	);

// @covers account-sync: An account is optional
test('signed out, the page offers sign-in and lists no server', () => {
	const markup = view({ status: 'signed-out' });
	assert.match(markup, /Sign in…/u);
	assert.match(markup, /encrypted before it leaves this computer/u);
	assert.doesNotMatch(markup, /data-sync-state|Delete…|Sign out/u);
	assert.match(view({ status: 'signing-in' }), /Waiting for your browser.*Cancel/u);
});

// @covers account-sync: The account key stays where it is held
test('an account that cannot be read is not shown as signed out', () => {
	const markup = view({ status: 'unavailable', problem: 'It could not be read.' });
	assert.match(markup, /It could not be read\./u);
	assert.match(markup, /Account unavailable/u);
	assert.match(markup, /still saved on this computer/u);
	assert.match(markup, /Try again/u);
	assert.doesNotMatch(markup, /Not signed in|Sign in…|data-sync-state|Delete…/u);
});

// @covers account-sync: Approved connections are in the account while signed in
test('signed in, every server is listed, with what can be done about one that is not in the account', () => {
	const markup = view(
		{
			displayName: 'Sam',
			servers: [
				{ profileId: 'local:a', sync: 'on' },
				{ profileId: 'remote:b', sync: 'off', detail: 'Not in your account.' },
				{ profileId: 'remote:c', sync: 'unavailable', detail: 'Reached directly.' },
				{ profileId: 'remote:gone', sync: 'on' },
			],
		},
		{ profiles: [...profiles, { id: 'synced:x', label: 'Laptop', status: 'offline', synced: true }] },
	);
	assert.deepEqual(
		[...markup.matchAll(/data-sync-state="([a-z]+)"/gu)].map(([, state]) => state),
		['on', 'off', 'unavailable', 'available'],
		'a server that is no longer saved has no row',
	);
	assert.deepEqual(
		[...markup.matchAll(/aria-label="((?:Add|Open|Allow)[^"]*)"/gu)].map(([, name]) => name),
		['Add Build box', 'Open Laptop'],
	);
	assert.match(markup, /Reached directly\./u);
	assert.match(markup, /Not opened on this computer yet/u);
	assert.match(markup, /Sam/u);
	assert.match(markup, /Sign out/u);
	assert.match(markup, /Delete account data/u);
});

// @covers lost-device-response: Account actions say that they revoke nothing
test('signing out and deleting account data say that no server access is revoked', () => {
	const markup = view({ displayName: 'Sam', servers: [] });
	assert.match(markup, /Signing out[^<]*revokes no server access/u);
	assert.match(markup, /Delete account data.*does not revoke any device’s access to a server/u);
});

// @covers lost-device-response: Account actions say that they revoke nothing
test('forgetting and deleting across the account are confirmed with what stays allowed', async () => {
	const main = await readFile('electron/main.ts', 'utf8');
	const dialog = (from) => main.slice(main.indexOf(from), main.indexOf(from) + 900);
	assert.match(dialog('async function confirmAccountWideChange'), /does not revoke server access/u);
	assert.match(dialog('confirmDeleteRecords: () =>'), /does not revoke any device’s access to a server/u);
});

// @covers account-sync: An action that fails says so where it was asked for
test('a change in progress and a change that failed are both said on their own row', () => {
	const servers = [
		{ profileId: 'local:a', sync: 'off' },
		{ profileId: 'remote:b', sync: 'off' },
	];
	const markup = view(
		{ servers },
		{ changes: { 'local:a': { busy: true }, 'remote:b': { error: 'It is offline.' } } },
	);
	assert.match(markup, /Local.*Adding….*Build box.*role="alert"[^>]*>It is offline\./u);
});

// @covers account-sync: An action that fails says so where it was asked for
test('a server that could not be opened from the header says so under its own name', () => {
	const markup = renderToStaticMarkup(
		ui.ConnectionsControl({
			currentProfileId: 'local:a', currentServerLabel: 'Local', onSwitch: noop, servers: profiles,
			switchError: { profileId: 'remote:b', message: 'Build box is offline.' },
		}),
	);
	const [before, after] = markup.split('Build box is offline.');
	assert.match(before, /data-connection-profile-id="remote:b".*remote-access-menu__error" role="alert">$/u);
	assert.doesNotMatch(before, /remote:c/u);
	assert.match(after, /remote:c/u);
});

// @covers account-sync: Revoking a device ends sync for the server
test('a server that lets no new device in says why, and offers to allow them', () => {
	const markup = view({
		servers: [
			{
				profileId: 'remote:b',
				sync: 'ended',
				detail: 'New devices need a pairing link, because a device was removed from this server.',
			},
		],
	});
	assert.match(markup, /aria-label="Allow new devices Build box"/u);
	assert.match(markup, /a device was removed/u);
	assert.match(markup, /sign it out of your account/u);
});

// @covers account-sync: Only the Local bundle may use the account
test('a window on another server offers to open the account elsewhere and shows nothing of it', () => {
	const markup = renderToStaticMarkup(React.createElement(ui.AccountElsewherePanel, { open: noop }));
	assert.match(markup, /Open account/u);
	assert.match(markup, /cannot see your account/u);
});

// @covers account-sync: Account access is reversible in Server Settings
test('this computer’s own server is allowed through the question, not by adding it', () => {
	const own = { name: 'studio-mac', consent: 'declined', otherAccount: false, ask: false };
	const markup = view({ ownServer: own, servers: [{ profileId: 'local:a', sync: 'off' }] });
	assert.match(markup, /aria-label="Allow… Local"/u);
	assert.doesNotMatch(markup, /aria-label="Add Local"/u);
	const allowed = view({
		ownServer: { ...own, consent: 'allowed' },
		servers: [{ profileId: 'local:a', sync: 'on' }],
	});
	assert.doesNotMatch(allowed, /Allow…/u);
});

// @covers account-sync: A changed account key is confirmed first
test('a changed key shows the choice and no servers', () => {
	const markup = view({ status: 'key-changed', displayName: 'Sam' });
	assert.match(markup, /Your account’s key changed/u);
	assert.match(markup, /Review…/u);
	assert.doesNotMatch(markup, /data-sync-state|Delete…/u);
	assert.match(view({ status: 'sign-in-needed' }), /Sign in again.*Changes stay on this computer/u);
});

test('a problem and records that could not be read are shown', () => {
	const markup = view({ problem: 'The account service did not answer.', unreadable: 2 });
	assert.match(markup, /role="alert"[^>]*>.*The account service did not answer\./u);
	assert.match(markup, /2 servers could not be read/u);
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
			return { status: 'signed-out', unreadable: 0, servers: [] };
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
	assert.equal((await offered.read()).status, 'signed-out');
	await offered.addServer('remote:b');
	assert.deepEqual(asked, [
		{ type: 'account.read' },
		{ type: 'account.server-add', profileId: 'remote:b' },
	]);
	const elsewhere = ui.createDesktopConnectionHost(
		{ ...context, capabilities: { connections: 1, accountPage: 1 } },
		host,
	);
	assert.equal(elsewhere.account, undefined);
	await elsewhere.openAccountPage();
	assert.deepEqual(asked.at(-1), { type: 'account-page.open' });
	const heard = [];
	offered.subscribe((state) => heard.push(state.status));
	send({ event: { type: 'connections.changed', profiles: [] } });
	send({
		event: {
			type: 'account.changed',
			state: { status: 'signed-in', unreadable: 0, servers: [] },
		},
	});
	assert.deepEqual(heard, ['signed-in']);
});

// @covers lost-device-response: Account actions say that they revoke nothing
test('signing out of an ended sign-in or a changed key says it revokes nothing too', () => {
	const ended = view({ status: 'sign-in-needed', displayName: 'Sam' });
	assert.equal(ended.match(/revokes no server access/gu)?.length, 2);
	const changed = view({ status: 'key-changed', displayName: 'Sam' });
	assert.match(changed, /sign out, which revokes no server access/u);
});

// @covers account-sync: A paired administrator may confirm the first account remotely
test('a pending operator request offers to check approval', () => {
	const markup = view({
		servers: [
			{
				profileId: 'remote:b',
				sync: 'pending',
				detail: 'Waiting for approval on the server.',
			},
		],
	});
	assert.match(
		markup,
		/Waiting for approval.*aria-label="Check approval Build box"/u,
	);
	assert.doesNotMatch(markup, /aria-label="Add Build box"/u);
});
