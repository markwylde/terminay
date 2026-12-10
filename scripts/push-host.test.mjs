import assert from 'node:assert/strict';
import test from 'node:test';
import {
	bindPushHost,
	boundedNotificationCount,
	findNotificationTargetPanel,
	maySessionReportCount,
	PUSH_OPERATIONS,
	readSessionNotificationsHost,
	stepHeldNotificationTarget,
} from '../src/workspace/pushHost.ts';

const settle = async () => {
	for (let turn = 0; turn < 10; turn += 1)
		await new Promise((resolve) => setImmediate(resolve));
};

const enrolment = (overrides = {}) => ({
	routingId: 'routing',
	key: 'key',
	token: 'token',
	silent: true,
	...overrides,
});

function harness(options = {}) {
	const { command } = options;
	const state = {
		// `undefined` is a real value here: the manager holds no enrolment.
		current: 'current' in options ? options.current : enrolment(),
		visible: options.visible ?? true,
	};
	const commands = [];
	const enrolmentListeners = new Set();
	const visibilityListeners = new Set();
	const stop = bindPushHost({
		host: {
			getPushEnrolment: async () => state.current,
			subscribePushEnrolment: (listener) => {
				enrolmentListeners.add(listener);
				return () => enrolmentListeners.delete(listener);
			},
			setNotificationCount: () => {},
			subscribeNotificationTarget: () => () => {},
		},
		command:
			command ??
			(async (operation, payload) => {
				commands.push([operation, payload]);
			}),
		isVisible: () => state.visible,
		onVisibilityChange: (listener) => {
			visibilityListeners.add(listener);
			return () => visibilityListeners.delete(listener);
		},
	});
	return {
		state,
		commands,
		stop,
		enrolmentChanged: () => {
			for (const listener of enrolmentListeners) listener();
		},
		visibilityChanged: () => {
			for (const listener of visibilityListeners) listener();
		},
		listeners: () => enrolmentListeners.size + visibilityListeners.size,
	};
}

test('the enrolment the manager holds is sent to the server once per connection', async () => {
	const h = harness();
	await settle();
	assert.deepEqual(h.commands, [[PUSH_OPERATIONS.enrol, enrolment()]]);
});

test('only the four enrolment fields are forwarded', async () => {
	const h = harness({
		current: enrolment({ endpoint: 'https://push.example.test/abc', label: 'Mac Studio' }),
	});
	await settle();
	assert.deepEqual(Object.keys(h.commands[0][1]).sort(), ['key', 'routingId', 'silent', 'token']);
});

test('without an enrolment the server is told to hold none', async () => {
	const h = harness({ current: undefined });
	await settle();
	assert.deepEqual(h.commands, [[PUSH_OPERATIONS.withdraw, {}]]);
});

test('a manager that fails to answer is treated as having no enrolment', async () => {
	const commands = [];
	bindPushHost({
		host: {
			getPushEnrolment: async () => {
				throw new Error('the app host did not answer in time');
			},
			subscribePushEnrolment: () => () => {},
			setNotificationCount: () => {},
			subscribeNotificationTarget: () => () => {},
		},
		command: async (operation, payload) => {
			commands.push([operation, payload]);
		},
		isVisible: () => true,
		onVisibilityChange: () => () => {},
	});
	await settle();
	assert.deepEqual(commands, [[PUSH_OPERATIONS.withdraw, {}]]);
});

test('turning notifications off, then on, withdraws and enrols again', async () => {
	const h = harness();
	await settle();
	h.state.current = undefined;
	h.enrolmentChanged();
	await settle();
	h.state.current = enrolment({ token: 'new-token' });
	h.enrolmentChanged();
	await settle();
	assert.deepEqual(
		h.commands.map(([operation]) => operation),
		[PUSH_OPERATIONS.enrol, PUSH_OPERATIONS.withdraw, PUSH_OPERATIONS.enrol],
	);
	assert.equal(h.commands.at(-1)[1].token, 'new-token');
});

test('a change that arrives mid-sync is applied after it, never before', async () => {
	const order = [];
	let release;
	const first = new Promise((resolve) => {
		release = resolve;
	});
	const h = harness({
		command: async (operation) => {
			order.push(operation);
			if (order.length === 1) await first;
		},
	});
	await settle();
	// Switched off while the enrolment is still in flight.
	h.state.current = undefined;
	h.enrolmentChanged();
	await settle();
	assert.deepEqual(order, [PUSH_OPERATIONS.enrol], 'the withdrawal waits its turn');
	release();
	await settle();
	assert.deepEqual(order, [PUSH_OPERATIONS.enrol, PUSH_OPERATIONS.withdraw]);
});

test('visibility is reported when it changes', async () => {
	const h = harness();
	await settle();
	h.state.visible = false;
	h.visibilityChanged();
	h.state.visible = true;
	h.visibilityChanged();
	await settle();
	assert.deepEqual(h.commands.slice(1), [
		[PUSH_OPERATIONS.visibility, { visible: false }],
		[PUSH_OPERATIONS.visibility, { visible: true }],
	]);
});

test('a window that enrols while hidden says it is hidden', async () => {
	const h = harness({ visible: false });
	await settle();
	assert.deepEqual(h.commands, [
		[PUSH_OPERATIONS.enrol, enrolment()],
		[PUSH_OPERATIONS.visibility, { visible: false }],
	]);
});

test('a failed command is swallowed and the next change tries again', async () => {
	let attempts = 0;
	const h = harness({
		command: async () => {
			attempts += 1;
			throw new Error('connection lost');
		},
	});
	await settle();
	h.enrolmentChanged();
	await settle();
	assert.equal(attempts, 2);
});

test('ending the binding stops every report and releases its listeners', async () => {
	const h = harness();
	await settle();
	h.stop();
	assert.equal(h.listeners(), 0);
	h.visibilityChanged();
	h.enrolmentChanged();
	await settle();
	assert.equal(h.commands.length, 1);
});

test("a banner's target resolves to its terminal's panel, or to nothing", () => {
	const inventory = {
		'project-a': [
			{ kind: 'file', panelId: 'panel-file', projectId: 'project-a' },
			{ kind: 'terminal', panelId: 'panel-1', projectId: 'project-a', sessionId: 'session-1' },
			{ kind: 'terminal', panelId: 'panel-2', projectId: 'project-a', sessionId: 'session-2' },
		],
		'project-b': [
			{ kind: 'terminal', panelId: 'panel-3', projectId: 'project-b', sessionId: 'session-1' },
		],
	};
	assert.deepEqual(
		findNotificationTargetPanel(inventory, { projectId: 'project-a', sessionId: 'session-2' }),
		{ projectId: 'project-a', panelId: 'panel-2' },
	);
	// The same session id in another project is a different terminal.
	assert.deepEqual(
		findNotificationTargetPanel(inventory, { projectId: 'project-b', sessionId: 'session-1' }),
		{ projectId: 'project-b', panelId: 'panel-3' },
	);
	// A terminal that has closed, and a project this window does not show.
	assert.equal(findNotificationTargetPanel(inventory, { projectId: 'project-a', sessionId: 'gone' }), undefined);
	assert.equal(findNotificationTargetPanel(inventory, { projectId: 'elsewhere', sessionId: 'session-1' }), undefined);
});

const readApp = async () => {
	const { readFile } = await import('node:fs/promises');
	return readFile('src/App.tsx', 'utf8');
};
/** The text from `from` up to `to`, both of which must be present. */
const between = (text, from, to) => {
	const start = text.indexOf(from);
	assert.notEqual(start, -1, `App.tsx contains ${from}`);
	const end = text.indexOf(to, start);
	assert.notEqual(end, -1, `App.tsx contains ${to} after ${from}`);
	return text.slice(start, end);
};

test('the workspace wires the manager to the count, the enrolment, and the target', async () => {
	const app = await readApp();
	// The manager is told a count and nothing else.
	assert.match(app, /sessionNotifications\?\.setNotificationCount\(\s*boundedNotificationCount\(notificationCount\),?\s*\)/);
	// Enrolment and visibility are bound only for a server that pushes.
	assert.match(app, /!serverPushes\s*\)\s*return;\s*return bindPushHost\(/);
	// A target selects its panel the way a list row does, and only if it exists.
	const target = between(app, 'sessionNotifications.subscribeNotificationTarget(', 'const dismissAllNotifications');
	assert.match(target, /findNotificationTargetPanel\(/);
	assert.match(target, /if \(panel === undefined\) return;/);
	assert.match(between(app, 'const selectNotificationPanel =', 'const sessionServerIdRef'), /activatePanelInProject\(projectId, panelId\)/);
});

test("push enrolment goes only to the session's own server, never the active tab's", async () => {
	const app = await readApp();
	// The window works in whichever server owns the active tab: clicking a tab
	// of an attached server rebinds `currentServerId` to it.
	assert.match(
		between(app, 'const activateComposedTab =', 'activateProject(target.projectId);'),
		/setRequestedServerId\(target\.serverId\)/,
	);
	// Server A's enrolment (routing id, key, token) belongs to A alone. With a
	// tab of attached server B active, reading the active tab's server would
	// send it to B and leave A without visibility updates.
	const connection = between(app, 'const pushConnection =', '\n');
	assert.doesNotMatch(
		connection,
		/currentServerId|activeConnection|requestedServerId|terminalClientContext|byServerId/,
		'push is bound to the active tab\'s server, not the session\'s own',
	);
	assert.match(connection, /const pushConnection = primaryClientContext \?\? primary\?\.context;/);
	// Push is gated on the session server's own capability, and the effect
	// depends only on it, so a tab switch neither re-enrols nor withdraws.
	const binding = between(app, 'const pushClient =', '// Which project a terminal belongs to');
	assert.match(binding, /^const pushClient = pushConnection\?\.applicationClient;/);
	assert.match(binding, /const serverPushes =\s*pushConnection\?\.serverCapabilities\?\.includes\(FEATURE_CAPABILITIES\.push\)/);
	assert.doesNotMatch(binding, /currentServerId|byServerId|terminalClientContext/);
	assert.match(binding, /\}, \[pushClient, serverPushes, sessionNotifications\]\);/);
});

test("the manager's count is reported only while working in the session's own server", async () => {
	const app = await readApp();
	const report = between(app, 'const sessionServerId =', 'const pushClient =');
	assert.match(report, /pushConnection !== undefined && currentServerId === sessionServerId/);
	assert.match(report, /maySessionReportCount\(\{/);
	assert.match(report, /if \(!reportsSessionCount\) return;\s*sessionNotifications\?\.setNotificationCount\(/);
});

test('a count is reported only for the session server, never in the render that still holds another', () => {
	const session = new Set(['a-1', 'a-2']);
	// Working in an attached server.
	assert.equal(maySessionReportCount({ workingInSessionServer: false, projectIds: ['a-1'], sessionProjectIds: session }), false);
	// Back on the session server, but the collection is still the other one's.
	assert.equal(maySessionReportCount({ workingInSessionServer: true, projectIds: ['b-1'], sessionProjectIds: session }), false);
	assert.equal(maySessionReportCount({ workingInSessionServer: true, projectIds: ['a-1', 'b-1'], sessionProjectIds: session }), false);
	// The session server's own collection, or one with no projection to check.
	assert.equal(maySessionReportCount({ workingInSessionServer: true, projectIds: ['a-1', 'a-2'], sessionProjectIds: session }), true);
	assert.equal(maySessionReportCount({ workingInSessionServer: true, projectIds: [], sessionProjectIds: session }), true);
	assert.equal(maySessionReportCount({ workingInSessionServer: true, projectIds: ['x'], sessionProjectIds: undefined }), true);
});

test("a banner is resolved among the session server's terminals only", async () => {
	const app = await readApp();
	const handler = between(app, 'sessionNotifications.subscribeNotificationTarget(', 'const dismissAllNotifications');
	// Elsewhere, the window returns to the session's server before any lookup.
	assert.match(handler, /if \(workingInSessionServerRef\.current\) \{/);
	assert.match(handler, /serverId: sessionServerIdRef\.current,\s*projectId: target\.projectId,/);
	assert.match(handler, /setRequestedServerId\(undefined\);/);
	// The held target is stepped against this server's collection and inventory.
	assert.match(handler, /stepHeldNotificationTarget\(held, \{\s*now: Date\.now\(\),\s*workingInSessionServer,\s*projectIds,\s*inventoryByProject,\s*\}\)/);
	assert.match(handler, /\[\s*inventoryByProject,\s*projectIds,\s*selectNotificationPanel,\s*workingInSessionServer,\s*\]/);
});

test('a held banner target waits for its terminal, selects it, or is dropped', () => {
	const target = { projectId: 'project-1', sessionId: 'session-a' };
	const held = { target, until: 1_000 };
	const terminal = (folderPanel, sessionId) => ({
		kind: 'terminal',
		panelId: folderPanel,
		projectId: 'project-1',
		sessionId,
	});
	const state = (overrides = {}) => ({
		now: 0,
		workingInSessionServer: true,
		projectIds: ['project-1'],
		inventoryByProject: { 'project-1': [terminal('panel-a', 'session-a')] },
		...overrides,
	});
	assert.deepEqual(stepHeldNotificationTarget(held, state()), {
		kind: 'select',
		projectId: 'project-1',
		panelId: 'panel-a',
	});
	// Leaving the session's server, or running past the deadline, drops it.
	assert.deepEqual(stepHeldNotificationTarget(held, state({ workingInSessionServer: false })), { kind: 'drop' });
	assert.deepEqual(stepHeldNotificationTarget(held, state({ now: 1_001 })), { kind: 'drop' });
	// The collection is not yet this server's: wait, even if an inventory with
	// the same ids is present.
	assert.deepEqual(stepHeldNotificationTarget(held, state({ projectIds: ['other'] })), { kind: 'wait' });
	// One folder has published and the terminal is in another: wait for it.
	assert.deepEqual(
		stepHeldNotificationTarget(held, state({ inventoryByProject: { 'project-1': [terminal('panel-b', 'session-b')] } })),
		{ kind: 'wait' },
	);
	assert.deepEqual(stepHeldNotificationTarget(held, state({ inventoryByProject: {} })), { kind: 'wait' });
});

test('the count handed to the manager is a whole number in range', () => {
	assert.equal(boundedNotificationCount(3), 3);
	assert.equal(boundedNotificationCount(0), 0);
	assert.equal(boundedNotificationCount(-2), 0);
	assert.equal(boundedNotificationCount(2.9), 2);
	assert.equal(boundedNotificationCount(123_456), 9999);
	assert.equal(boundedNotificationCount(Number.NaN), 0);
});

test('the notifications surface is read only from a complete session host', () => {
	const complete = {
		getPushEnrolment: async () => undefined,
		subscribePushEnrolment: () => () => {},
		setNotificationCount: () => {},
		subscribeNotificationTarget: () => () => {},
	};
	assert.equal(
		readSessionNotificationsHost({
			__TERMINAY_SESSION_TRANSPORT__: { notifications: complete },
		}),
		complete,
	);
	// Desktop and a first-party tab have no manager behind them.
	assert.equal(readSessionNotificationsHost({}), undefined);
	assert.equal(
		readSessionNotificationsHost({ __TERMINAY_SESSION_TRANSPORT__: {} }),
		undefined,
	);
	const { setNotificationCount: _dropped, ...partial } = complete;
	assert.equal(
		readSessionNotificationsHost({
			__TERMINAY_SESSION_TRANSPORT__: { notifications: partial },
		}),
		undefined,
		'a partial surface is not used',
	);
});

test("after a switch, no surface reads the previous server's notifications or terminals as this one's", async () => {
	const { readFile } = await import('node:fs/promises');
	const app = await readApp();
	// The inventory is kept per server and read only for the working server;
	// a folder publishes into the server whose tree it belongs to.
	assert.match(app, /const inventoryByFolder = inventoryByServer\[currentServerId\] \?\? NO_FOLDER_INVENTORIES;/);
	const publish = between(app, 'const updateWorkspaceInventory =', '/** Every attached server that serves automations');
	assert.match(publish, /\[currentServerId\]: next/);
	assert.match(publish, /\},\s*\[currentServerId\],\s*\);/);
	// The published list is read with the client it came from, so the render
	// that changes server never shows the previous server's list.
	const hook = await readFile('src/workspace/usePublishedNotifications.ts', 'utf8');
	assert.match(hook, /return read\.client === client \? read\.snapshot : client\?\.store\.snapshot;/);
});
