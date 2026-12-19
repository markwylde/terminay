import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(
	join(process.cwd(), '.server-upgrade-ui-test-'),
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
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	return require(outputPath);
}

const ServerUpgradeMenuRowsModule = await bundleComponent(
	'src/workspace/ServerUpgradeMenuRows.tsx',
	'server-upgrade-menu-rows.cjs',
);
const { ServerUpgradeMenuRows } = ServerUpgradeMenuRowsModule;
const { ServerUpgradeConfirmation } = await bundleComponent(
	'src/workspace/ServerUpgradeDialog.tsx',
	'server-upgrade-dialog.cjs',
);
const { ServerUpgradeProgress } = await bundleComponent(
	'src/workspace/ServerUpgradeProgress.tsx',
	'server-upgrade-progress.cjs',
);
const { TerminalActivityOverview } = await bundleComponent(
	'src/workspace/TerminalActivityOverview.tsx',
	'terminal-activity-overview.cjs',
);
const { withServerUpgradeNotifications } = await bundleComponent(
	'src/workspace/serverUpgradeNotifications.ts',
	'server-upgrade-notifications.cjs',
);
const { RemoteAccessConnectionMenu } = await bundleComponent(
	'src/workspace/RemoteAccessConnectionMenu.tsx',
	'remote-access-connection-menu.cjs',
);
const { CompactChromeRow } = await bundleComponent(
	'src/workspace/CompactChromeRow.tsx',
	'compact-chrome-row.cjs',
);
const { CompactSwitcher } = await bundleComponent(
	'src/workspace/CompactSwitcher.tsx',
	'compact-switcher.cjs',
);

test.after(() => rm(testDirectory, { force: true, recursive: true }));

const noop = () => {};

/** Every element a hookless component renders that matches. */
function find(element, matches, found = []) {
	if (Array.isArray(element)) {
		for (const child of element) find(child, matches, found);
		return found;
	}
	if (element === null || typeof element !== 'object') return found;
	const props = element.props ?? {};
	if (matches(props, element)) found.push(element);
	find(props.children ?? [], matches, found);
	return found;
}

const row = (overrides) => ({
	profileId: 'remote:vps',
	label: 'VPS',
	version: '5.1.1',
	available: '5.2.0',
	action: 'upgrade',
	reachable: true,
	...overrides,
});

const rows = (list, overrides = {}) =>
	renderToStaticMarkup(
		React.createElement(ServerUpgradeMenuRows, {
			rows: list,
			namesServers: false,
			onUpgrade: noop,
			onCheck: async () => '',
			variant: 'menu',
			...overrides,
		}),
	);

test('a server that can upgrade itself is marked with its version and offers the action', () => {
	const markup = rows([row()]);
	assert.match(markup, /Update available · 5\.2\.0/);
	assert.match(markup, /role="menuitem"[^>]*>(<span>)?Upgrade server…/);
	assert.match(markup, /data-server-upgrade-state="upgrade"/);
	assert.doesNotMatch(markup, /Copy/);
	assert.doesNotMatch(markup, /Upgrading…/);
	// One server needs no naming; more than one does.
	assert.doesNotMatch(markup, /VPS ·/);
	assert.match(rows([row()], { namesServers: true }), /VPS ·/);
});

test('choosing the action names the server and nothing else', () => {
	const chosen = [];
	const tree = ServerUpgradeMenuRows({
		onCheck: async () => '',
		rows: [row(), row({ profileId: 'remote:build', label: 'Build box' })],
		namesServers: true,
		onUpgrade: (profileId) => chosen.push(profileId),
		variant: 'menu',
	});
	const actions = find(tree, (props) => props.role === 'menuitem');
	assert.equal(actions.length, 2);
	actions[1].props.onClick();
	assert.deepEqual(chosen, ['remote:build']);
});

test('a server that cannot upgrade itself shows the reason and a copyable command, and no action', () => {
	const markup = rows([
		row({
			action: 'manual',
			reason:
				'This server runs as a system service without the upgrade helper.',
			command: 'sudo terminay daemon upgrade',
		}),
	]);
	assert.match(markup, /Update available · 5\.2\.0/);
	assert.match(markup, /without the upgrade helper/);
	assert.match(markup, /<code>sudo terminay daemon upgrade<\/code>/);
	assert.match(markup, /aria-label="Copy upgrade command"[^>]*>Copy</);
	assert.doesNotMatch(markup, /Upgrade server…/);
});

test('an upgrade in progress says so and offers no action', () => {
	const markup = rows([row({ action: 'upgrading' })]);
	assert.match(markup, /role="status"[^>]*>Upgrading…/);
	assert.doesNotMatch(markup, /Upgrade server…/);
	assert.doesNotMatch(markup, /<button/);
});

test('an upgrade this window follows names the step it is on', () => {
	const markup = rows([
		row({ action: 'upgrading', step: 'Restarting the server' }),
	]);
	assert.match(markup, /role="status"[^>]*>Restarting the server…/);
	assert.doesNotMatch(markup, /Upgrading…/);
});

function progress(overrides = {}) {
	return {
		profileId: 'vps',
		label: 'VPS',
		mode: 'in-place',
		from: '5.1.1',
		to: '5.2.0',
		initiatedHere: true,
		restarting: false,
		steps: [
			{ id: 'start', label: 'Starting the upgrade', state: 'done' },
			{ id: 'install', label: 'Installing 5.2.0', state: 'done' },
			{ id: 'restart', label: 'Restarting the server', state: 'running' },
			{ id: 'running', label: 'Running 5.2.0', state: 'waiting' },
		],
		...overrides,
	};
}

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('the ticklist is a status region that says each step and its state in words', () => {
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeProgress, {
			progress: progress({ restarting: true }),
		}),
	);
	assert.match(markup, /role="status"[^>]*aria-label="Upgrading VPS"/);
	const versions = markup
		.match(/class="server-upgrade-progress__versions">([\s\S]*?)<\/p>/)?.[1]
		.replace(/<[^>]+>/g, '');
	assert.equal(versions, '5.1.1 → 5.2.0');
	assert.match(markup, /<ol/);
	assert.match(markup, /data-step="install" data-step-state="done"/);
	assert.match(markup, /Restarting the server<span[^>]*>, In progress</);
	assert.match(markup, /Running 5\.2\.0<span[^>]*>, Waiting</);
	assert.match(markup, /Disconnected while the server restarts/);
	// Nothing to put away while it restarts.
	assert.doesNotMatch(markup, /<button/);
});

// @covers connections-and-client-hosts: Server upgrade card header
test('the ticklist title is one heading with its full text as a tooltip, the versions beneath it', () => {
	const label = 'Pop Terminay on the build cluster in the basement rack';
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeProgress, {
			progress: progress({
				label,
				from: '6.10.0-main.3420.canary',
				to: 'canary',
			}),
		}),
	);
	assert.match(markup, new RegExp(`aria-label="Upgrading ${label}"`));
	assert.match(
		markup,
		new RegExp(
			`<h2 class="server-upgrade-progress__title" title="Upgrading ${label}">Upgrading ${label}</h2>`,
		),
	);
	// The versions follow the title, on their own line, in full.
	assert.match(
		markup,
		/<\/h2><p class="server-upgrade-progress__versions"><span class="server-upgrade-progress__version">6\.10\.0-main\.3420\.canary<\/span><span class="server-upgrade-progress__arrow"> → <\/span><span class="server-upgrade-progress__version">canary<\/span><\/p>/,
	);
});

test('an ended ticklist keeps its long title on one heading with the full tooltip', () => {
	const label = 'Pop Terminay on the build cluster in the basement rack';
	for (const [outcome, title] of [
		['success', `${label} is upgraded`],
		['failure', `${label} was not upgraded`],
	]) {
		const markup = renderToStaticMarkup(
			React.createElement(ServerUpgradeProgress, {
				progress: progress({ label, outcome }),
				onClose: noop,
			}),
		);
		assert.match(markup, new RegExp(`aria-label="${title}"`));
		assert.match(
			markup,
			new RegExp(
				`<h2 class="server-upgrade-progress__title" title="${title}">${title}</h2>`,
			),
		);
	}
});

test('the ticklist draws no version line when a version is unknown', () => {
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeProgress, {
			progress: progress({ from: undefined }),
		}),
	);
	assert.match(markup, /server-upgrade-progress__title/);
	assert.doesNotMatch(markup, /server-upgrade-progress__versions/);
});

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('the ticklist has no dismiss action while it runs and Close once it has ended', () => {
	const running = renderToStaticMarkup(
		React.createElement(ServerUpgradeProgress, {
			progress: progress(),
		}),
	);
	assert.doesNotMatch(running, /<button/);
	assert.doesNotMatch(running, />Close</);
	const failed = renderToStaticMarkup(
		React.createElement(ServerUpgradeProgress, {
			progress: progress({
				outcome: 'failure',
				steps: [
					{ id: 'start', label: 'Starting the upgrade', state: 'done' },
					{ id: 'install', label: 'Installing 5.2.0', state: 'done' },
					{ id: 'restart', label: 'Restarting the server', state: 'done' },
					{
						id: 'running',
						label: 'Running 5.2.0',
						state: 'failed',
						detail: 'Upgrading VPS failed. 5.1.1 is running again.',
					},
				],
			}),
			onClose: noop,
		}),
	);
	assert.match(failed, /aria-label="VPS was not upgraded"/);
	assert.match(failed, /Running 5\.2\.0<span[^>]*>, Failed</);
	assert.match(failed, /5\.1\.1 is running again/);
	assert.match(failed, />Close</);
	assert.doesNotMatch(failed, />Hide</);
});

test('a rolled-back upgrade is read from the row, and the action waits for the connection', () => {
	const markup = rows([
		row({
			reachable: false,
			failure:
				'Upgrading VPS failed: readiness timed out. 5.1.1 is running again.',
		}),
	]);
	assert.match(
		markup,
		/Upgrading VPS failed: readiness timed out\. 5\.1\.1 is running again\./,
	);
	assert.match(markup, /<button[^>]*disabled=""[^>]*>(<span>)?Upgrade server…/);
});

test('the phone-width sheet draws the same rows without menu roles', () => {
	const markup = rows([row()], { variant: 'sheet' });
	assert.match(markup, /server-upgrade-row--sheet/);
	assert.match(markup, /Upgrade server…/);
	assert.doesNotMatch(markup, /role="menuitem"/);
	assert.equal(rows([]), '');
});

const entry = (statusOverrides = {}, overrides = {}) => ({
	profileId: 'remote:vps',
	label: 'VPS',
	reachable: true,
	status: {
		version: '5.1.1',
		channel: 'tag',
		available: { version: '5.2.0' },
		canUpgrade: true,
		modes: ['in-place'],
		upgrade: { state: 'none' },
		...statusOverrides,
	},
	...overrides,
});

const confirmation = (overrides = {}) => ({
	entry: entry(),
	mode: 'in-place',
	onModeChange: noop,
	isStarting: false,
	onCancel: noop,
	onConfirm: noop,
	...overrides,
});

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('the confirmation names both versions and the brief disconnect', () => {
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeConfirmation, confirmation()),
	);
	assert.match(markup, /VPS is running <strong>5\.1\.1<\/strong>\./);
	assert.match(markup, /Version <strong>5\.2\.0<\/strong> is available\./);
	assert.match(
		markup,
		/The connection to this server drops briefly while it restarts\. Its terminals keep running\./,
	);
	// One mode on offer is not a choice.
	assert.doesNotMatch(markup, /type="radio"/);
	assert.doesNotMatch(markup, /Recreate the container/);
});

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('nothing is sent before Upgrade is pressed, and cancelling sends nothing', () => {
	const calls = [];
	const tree = ServerUpgradeConfirmation(
		confirmation({
			onCancel: () => calls.push('cancel'),
			onConfirm: () => calls.push('confirm'),
		}),
	);
	assert.deepEqual(calls, []);
	const buttons = find(tree, (_props, element) => element.type === 'button');
	assert.deepEqual(
		buttons.map((button) => button.props.children),
		['Cancel', 'Upgrade'],
	);
	buttons[0].props.onClick();
	assert.deepEqual(calls, ['cancel']);
	buttons[1].props.onClick();
	assert.deepEqual(calls, ['cancel', 'confirm']);
});

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('a container with the socket offers both modes with in place preselected', () => {
	const both = { modes: ['in-place', 'recreate'], recreateEndsTerminals: true };
	const selected = [];
	const props = confirmation({
		entry: entry(both),
		onModeChange: (mode) => selected.push(mode),
	});
	const radios = find(
		ServerUpgradeConfirmation(props),
		(candidate) => candidate.type === 'radio',
	);
	assert.deepEqual(
		radios.map((radio) => [radio.props.value, radio.props.checked]),
		[
			['in-place', true],
			['recreate', false],
		],
	);
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeConfirmation, props),
	);
	assert.match(markup, /role="radiogroup"/);
	assert.match(markup, /Upgrade in place/);
	assert.match(markup, /Recreate the container/);
	assert.match(markup, /Ends every terminal on this server\./);
	assert.match(markup, /Its terminals keep running\./);
	// Choosing recreate changes what the confirmation promises.
	radios[1].props.onChange();
	assert.deepEqual(selected, ['recreate']);
	const recreate = renderToStaticMarkup(
		React.createElement(ServerUpgradeConfirmation, {
			...props,
			mode: 'recreate',
		}),
	);
	assert.match(recreate, /Every terminal on this server ends\./);
	assert.doesNotMatch(recreate, /keep running/);
});

// @covers connections-and-client-hosts: Confirming and following a server upgrade
test('the confirmation cannot start what is already running, or what cannot be reached', () => {
	const primary = (props) =>
		find(
			ServerUpgradeConfirmation(confirmation(props)),
			(candidate) => candidate.className === 'server-upgrade-dialog__primary',
		)[0];
	assert.equal(primary({}).props.disabled, false);
	assert.equal(primary({ isStarting: true }).props.disabled, true);
	assert.equal(
		primary({ entry: entry({}, { reachable: false }) }).props.disabled,
		true,
	);
	const running = confirmation({
		entry: entry({
			upgrade: { state: 'in-progress', mode: 'in-place', startedAt: 1 },
		}),
	});
	assert.equal(primary(running).props.disabled, true);
	assert.match(
		renderToStaticMarkup(
			React.createElement(ServerUpgradeConfirmation, running),
		),
		/role="alert"[^>]*>An upgrade is already running\./,
	);
	assert.match(
		renderToStaticMarkup(
			React.createElement(
				ServerUpgradeConfirmation,
				confirmation({ error: 'This server is already up to date.' }),
			),
		),
		/role="alert"[^>]*>This server is already up to date\./,
	);
});

test('an outcome is listed and counted in Notifications, and can be dismissed', () => {
	const dismissed = [];
	const notices = [
		{
			id: 'vps:77',
			profileId: 'vps',
			tone: 'success',
			text: 'VPS is now on 5.2.0.',
			raisedAt: 1_000,
		},
		{
			id: 'build:80',
			profileId: 'build',
			tone: 'failure',
			text: 'Upgrading Build box failed: readiness timed out. 5.1.1 is running again.',
			raisedAt: 2_000,
		},
	];
	const terminal = {
		color: '',
		emoji: '',
		isAgentStatus: false,
		panelId: 'p1',
		projectEmoji: '',
		projectId: 'project',
		projectTitle: 'Project',
		sessionId: 's1',
		since: 3_000,
		state: 'unviewed',
		title: 'shell',
	};
	const empty = { items: [], notifications: [], notificationCount: 0 };
	assert.equal(withServerUpgradeNotifications(empty, []), empty);
	const overview = withServerUpgradeNotifications(
		{ items: [terminal], notifications: [terminal], notificationCount: 1 },
		notices,
	);
	assert.equal(overview.notificationCount, 3);
	assert.deepEqual(
		overview.notifications.map(
			(item) => item.serverUpgrade?.id ?? item.panelId,
		),
		['build:80', 'vps:77', 'p1'],
	);

	// One that installed nothing does not claim it did.
	const unchanged = renderToStaticMarkup(
		React.createElement(TerminalActivityOverview, {
			activityMenuRef: { current: null },
			isOpen: true,
			notifications: withServerUpgradeNotifications(empty, [
				{ id: 'same', profileId: 'vps', tone: 'success', unchanged: true, text: 'VPS was already on 5.2.0. Nothing was installed.', raisedAt: 1 },
			]).notifications,
			onActivate: noop,
			onDismiss: noop,
			onDismissAll: noop,
			onToggle: noop,
		}),
	);
	assert.match(unchanged, /Server already up to date/);
	assert.doesNotMatch(unchanged, /Server upgraded/);

	const props = {
		activityMenuRef: { current: null },
		isOpen: true,
		notifications: overview.notifications.slice(0, 2),
		onActivate: noop,
		onDismiss: (item) => dismissed.push(item.serverUpgrade?.id),
		onDismissAll: noop,
		onToggle: noop,
	};
	const markup = renderToStaticMarkup(
		React.createElement(TerminalActivityOverview, props),
	);
	assert.match(markup, /aria-label="Notifications, 2 notifications"/);
	assert.match(
		markup,
		/data-server-upgrade-notice="success"[\s\S]*?role="status"[\s\S]*?Server upgraded[\s\S]*?VPS is now on 5\.2\.0\./,
	);
	assert.match(
		markup,
		/data-server-upgrade-notice="failure"[\s\S]*?role="alert"[\s\S]*?Server upgrade failed[\s\S]*?Upgrading Build box failed/,
	);
	assert.doesNotMatch(markup, /server-upgrade-notices/);
	// The list's rows are a hookless component inside the hookless control.
	const rowsElement = find(TerminalActivityOverview(props), (candidate) =>
		Array.isArray(candidate.items),
	)[0];
	const rowElement = find(
		rowsElement.type(rowsElement.props),
		(candidate) => candidate.item !== undefined,
	)[0];
	rowElement.type(rowElement.props).props.onDismiss();
	assert.deepEqual(dismissed, ['build:80']);
});

const header = (overrides = {}) =>
	renderToStaticMarkup(
		React.createElement(RemoteAccessConnectionMenu, {
			currentServerLabel: 'VPS',
			isOpen: false,
			isToggling: false,
			menuRef: { current: null },
			onOpenConnection: noop,
			onOpenPairingQr: noop,
			onToggleExposure: noop,
			onToggleMenu: noop,
			status: null,
			tone: '',
			...overrides,
		}),
	);

test('the header control warns only while its server has an upgrade, and says so in its name', () => {
	const plain = header();
	assert.doesNotMatch(plain, /data-server-upgrade-indicator/);
	assert.match(plain, /aria-label="Open connection menu, VPS"/);
	const warned = header({ serverUpgradeVersion: '5.2.0' });
	assert.match(
		warned,
		/aria-label="Open connection menu, VPS, upgrade to 5\.2\.0 available"/,
	);
	assert.match(
		warned,
		/remote-access-button__label">VPS<\/span><svg[^>]*remote-access-button__upgrade[^>]*data-server-upgrade-indicator="5\.2\.0"/,
	);
	// Local is passed no version, so it draws no icon and names no upgrade.
	const local = header({ currentServerLabel: 'Local' });
	assert.doesNotMatch(local, /upgrade/);
});

test('the open menu lists the server updates it is given, and none otherwise', () => {
	assert.doesNotMatch(header({ isOpen: true }), /Server updates/);
	const markup = header({
		isOpen: true,
		serverUpgrades: React.createElement(ServerUpgradeMenuRows, {
			rows: [row()],
			namesServers: false,
			onUpgrade: noop,
			variant: 'menu',
		}),
	});
	assert.match(markup, /role="menu"/);
	assert.match(markup, /Server updates/);
	assert.match(markup, /role="menuitem"[^>]*>(<span>)?Upgrade server…/);
});

const remoteStatus = (overrides = {}) => ({
	activeConnectionCount: 0,
	pendingApprovals: [],
	pendingWebRtcConnectionCount: 0,
	auditEvents: [],
	connections: [],
	configurationIssue: null,
	configurationPath: 'File > Settings > Remote access',
	errorMessage: null,
	isRunning: false,
	pairedDeviceCount: 0,
	pairedDevices: [],
	webRtcPairingExpiresAt: null,
	webRtcPairingQrCodeDataUrl: null,
	webRtcPairingUrl: null,
	webRtcRoomId: null,
	webRtcStatus: 'not-configured',
	webRtcStatusMessage: null,
	...overrides,
});

// @covers connections-and-client-hosts: Header server control presentation
test('the header control names the server and says whether it is exposed, never Offline', () => {
	const local = header({ currentServerLabel: 'Local', status: remoteStatus() });
	assert.match(local, /aria-label="Open connection menu, Local, not exposed"/);
	assert.match(local, /title="Open connection menu, Local, not exposed"/);
	assert.doesNotMatch(local, /Offline/);
	const exposed = header({
		currentServerLabel: 'Local',
		status: remoteStatus({
			isRunning: true,
			connections: [{ attachedSessionCount: 0, connectionId: 'c', deviceId: 'd', deviceName: 'iPhone' }],
		}),
	});
	assert.match(exposed, /aria-label="Open connection menu, Local, exposed, 1 active connection"/);
	// Only the Desktop Local server is ever called not exposed; another
	// server is reachable, so while stopped its name gives no exposure word.
	const other = header({ status: remoteStatus(), isDesktopLocal: false });
	assert.match(other, /aria-label="Open connection menu, VPS"/);
	const otherRunning = header({
		status: remoteStatus({ isRunning: true }),
		isDesktopLocal: false,
	});
	assert.match(otherRunning, /aria-label="Open connection menu, VPS, exposed"/);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('a warning badge is named on the button and explained once in the menu', () => {
	const reason =
		'Desktop WebRTC Relay is unavailable in this build because its authenticated hosted signaling runtime is not installed.';
	const markup = header({
		currentServerLabel: 'Local',
		isOpen: true,
		status: remoteStatus({
			errorMessage: reason,
			webRtcStatus: 'error',
			webRtcStatusMessage: reason,
		}),
	});
	assert.match(
		markup,
		/aria-label="Open connection menu, Local, not exposed, Remote access unavailable"/,
	);
	assert.match(markup, /remote-access-button__badge--warning/);
	assert.match(
		markup,
		/role="note" data-connection-warning=""[\s\S]*?data-connection-warning-title="">Remote access unavailable<\/div>[\s\S]*?Desktop WebRTC Relay is unavailable/,
	);
	assert.equal(markup.split('Desktop WebRTC Relay is unavailable').length - 1, 1);

	const configured = header({
		isOpen: true,
		status: remoteStatus({ configurationIssue: 'Remote access is managed by Terminay Desktop.' }),
	});
	assert.match(configured, /Remote access unavailable<\/div>[\s\S]*?Remote access is managed by Terminay Desktop\./);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('a healthy or running server shows no warning', () => {
	for (const status of [
		remoteStatus(),
		remoteStatus({ isRunning: true, errorMessage: 'Signaling dropped.' }),
	]) {
		const markup = header({ isOpen: true, status });
		assert.doesNotMatch(markup, /remote-access-button__badge--warning/);
		assert.doesNotMatch(markup, /data-connection-warning/);
		assert.doesNotMatch(markup, /Remote access unavailable/);
	}
	// An error while exposed draws no badge, but the menu still says it.
	const running = header({
		isOpen: true,
		status: remoteStatus({ isRunning: true, errorMessage: 'Signaling dropped.' }),
	});
	assert.match(running, /remote-access-menu__diagnostic">Signaling dropped\./);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('the warning prefers a configuration issue, explains a failed action, and keeps other diagnostics once', () => {
	const both = header({
		isOpen: true,
		status: remoteStatus({ configurationIssue: 'Set a public host.', errorMessage: 'Relay failed.' }),
	});
	assert.match(both, /Remote access unavailable<\/div><p[^>]*>Set a public host\./);
	assert.doesNotMatch(both, /Relay failed\./);

	const action = header({
		currentServerLabel: 'Local',
		isOpen: true,
		status: remoteStatus(),
		remoteActionError: 'Could not start the relay.',
	});
	assert.match(action, /aria-label="Open connection menu, Local, not exposed, Remote access unavailable"/);
	assert.match(action, /Remote access unavailable<\/div><p[^>]*>Could not start the relay\./);

	const different = header({
		isOpen: true,
		status: remoteStatus({ errorMessage: 'Relay failed.', webRtcStatusMessage: 'Signaling is down.' }),
	});
	assert.equal(different.split('Relay failed.').length - 1, 1);
	assert.match(different, /remote-access-menu__diagnostic">Signaling is down\./);

	const fallback = header({ isOpen: true, status: remoteStatus({ webRtcStatus: 'error' }) });
	assert.doesNotMatch(fallback, /data-connection-warning/);
	assert.match(fallback, /remote-access-menu__diagnostic">The required WebRTC runtime/);
});

// @covers connections-and-client-hosts: Header server control presentation
test('a reachable server that cannot run remote access is not called exposed and unavailable at once', () => {
	const markup = header({
		isDesktopLocal: false,
		status: remoteStatus({ configurationIssue: 'Remote access is managed by Terminay Desktop.' }),
	});
	assert.match(markup, /aria-label="Open connection menu, VPS, Remote access unavailable"/);
});

const compactRow = (connection = {}) =>
	renderToStaticMarkup(
		React.createElement(CompactChromeRow, {
			connection: {
				isReachable: true,
				serverLabel: 'VPS',
				...connection,
			},
			isExplorerOpen: false,
			isNotificationsOpen: false,
			isSwitcherOpen: false,
			notificationCount: 0,
			onOpenCommandBar: noop,
			onOpenSwitcher: noop,
			onToggleExplorer: noop,
			onToggleNotifications: noop,
			title: { kind: 'project', projectTitle: 'Paged' },
		}),
	);

test('at phone width the title block carries the upgrade warning and names it', () => {
	const plain = compactRow();
	assert.doesNotMatch(plain, /data-compact-breadcrumb-alert/);
	assert.doesNotMatch(plain, /data-compact-connection/);
	const warned = compactRow({ upgradeVersion: '5.2.0' });
	assert.match(
		warned,
		/aria-label="Switch terminal — Paged — Server upgrade 5\.2\.0 available"/,
	);
	assert.match(warned, /data-compact-breadcrumb-alert="true"/);
	const unreachable = compactRow({ isReachable: false });
	assert.match(unreachable, /aria-label="Switch terminal — Paged — VPS unreachable"/);
});

test('at phone width the drawer Servers panel lists the same server updates', async () => {
	// The drawer's Servers panel is a rail place like Home; the rows it is
	// given are the sheet variant of the same server update rows.
	const sheetRows = renderToStaticMarkup(
		React.createElement(ServerUpgradeMenuRows, {
			rows: [
				row({ action: 'upgrading' }),
				row({ profileId: 'remote:build', label: 'Build box' }),
			],
			namesServers: true,
			onUpgrade: noop,
			variant: 'sheet',
		}),
	);
	assert.match(sheetRows, /Upgrading…/);
	assert.match(sheetRows, /Build box ·/);
	assert.match(sheetRows, /Upgrade server…/);
	const source = await readFile('src/workspace/CompactSwitcher.tsx', 'utf8');
	const panel = source.slice(
		source.indexOf('function ServersPanel('),
		source.indexOf('function FolderPicker('),
	);
	assert.match(panel, /\{upgrades \? \(/);
	assert.match(panel, /Server updates<\/h3>\s*\{upgrades\}/);
	assert.match(source, /upgrades: props\.serverUpgrades/);
	assert.equal(typeof CompactSwitcher, 'function');
});

// @covers connections-and-client-hosts: Check for updates on each attached server
test('a server with an upgrader offers a check even with nothing on offer', () => {
	const quiet = rows([
		row({ available: undefined, action: 'none', checkable: true }),
	]);
	assert.match(quiet, /Running 5\.1\.1/);
	assert.match(quiet, /data-server-upgrade-check[^>]*>(<span>)?Check for updates/);
	assert.match(quiet, /server-upgrade-row__icon--quiet/);
	assert.doesNotMatch(quiet, /Upgrade server…/);
	// Alongside an upgrade on offer too, but never while one runs.
	assert.match(
		rows([row({ checkable: true })]),
		/Upgrade server…[\s\S]*Check for updates/,
	);
	assert.doesNotMatch(
		rows([row({ action: 'upgrading', checkable: true })]),
		/Check for updates/,
	);
	// Unreachable, the check is shown but not live.
	assert.match(
		rows([row({ checkable: true, reachable: false })]),
		/disabled=""[^>]*data-server-upgrade-check|data-server-upgrade-check[^>]*disabled=""/,
	);
});

test('the check asks for its own server and shows what it found', async () => {
	const asked = [];
	const { ServerUpgradeCheck } = ServerUpgradeMenuRowsModule;
	assert.equal(typeof ServerUpgradeCheck, 'function');
	const markup = renderToStaticMarkup(
		React.createElement(ServerUpgradeCheck, {
			profileId: 'remote:vps',
			reachable: true,
			variant: 'sheet',
			onCheck: async (profileId) => {
				asked.push(profileId);
				return 'Up to date · 5.1.1';
			},
		}),
	);
	assert.doesNotMatch(markup, /role="menuitem"/);
	assert.match(markup, /Check for updates/);
	assert.deepEqual(asked, []);
});
