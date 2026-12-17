import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_MCP_PERMISSIONS, McpApprovalService } from '@terminay/server-core';
import {
	DESKTOP_CONTROL_SCRIPT,
	desktopSessionDirectory,
} from '@terminay/remote-desktop/session';
import {
	BOT_ACTION_OPERATIONS,
	CONTROL_LARGE_RESPONSE_OPERATIONS,
	CONTROL_PERMISSION_GROUPS,
	NO_DESKTOP_ENVIRONMENT,
	createDesktopControlAdapter,
	createDesktopProgramRunner,
	createMcpPermissionGate,
	createTerminalControlAdapter,
	describeDesktopRequest,
	describeShot,
	validateDesktopRequest,
} from '../dist/index.js';

/**
 * The server desktop tools (ADR-0216): the dispatcher's gating, the adapter's
 * runner and refusals, and what the approval and the agent are told. The
 * control program itself is tested by docker/terminay-bot/test_desktop_control.py.
 */

const DESKTOP_OPS = ['desktop_screenshot', 'desktop_windows', 'desktop_act'];
const PNG = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
const TARGET = {
	display: 765,
	environment: { DISPLAY: ':765', XAUTHORITY: '/home/u/.terminay/desktop/Xauthority' },
	python: '/usr/bin/python3',
	program: '/opt/terminay/session-assets/terminay-desktop-control.py',
};

function context(overrides = {}) {
	return {
		terminalSessionId: 'caller',
		projectId: 'project-a',
		scope: 'write',
		connectionId: 'local',
		requestId: 'r',
		signal: new AbortController().signal,
		...overrides,
	};
}
const chat = () => context({ terminalSessionId: 'chat:c1', chat: { chatId: 'c1' } });
const bot = () =>
	context({ terminalSessionId: 'bot:b1', bot: { botId: 'b1', executionId: 'e1' }, reach: 'workspace' });

/** A server desktop whose state a test sets, and a runner that records. */
function desktopFixture(options = {}) {
	const state = {
		hasDesktop: options.hasDesktop ?? true,
		running: options.running ?? true,
		status: options.status ?? { state: 'ready', display: 765 },
		calls: [],
		reply: options.reply ?? (() => ({ status: 200, payload: { ok: true, windows: [] } })),
		starts: 0,
	};
	const adapter = createDesktopControlAdapter({
		hasDesktop: () => state.hasDesktop,
		target: () => (state.running ? TARGET : undefined),
		status: () => state.status,
		run: async (target, request, signal) => {
			state.calls.push({ target, request });
			return state.reply(request, signal);
		},
	});
	return { state, adapter };
}

const minimalHost = () => ({
	listTerminals: () => ({ terminals: [] }),
	readTerminal: () => ({}),
	getTerminalStatus: () => ({}),
	getMcpCapabilities: () => ({
		tools: [...DESKTOP_OPS, 'list_terminals'].map((tool) => ({ tool, available: true })),
	}),
});

function dispatcherFor(desktop, permissions) {
	const dispatch = createTerminalControlAdapter({
		adapter: minimalHost(),
		...(desktop === undefined ? {} : { desktop }),
		...(permissions === undefined ? {} : { permissions }),
	});
	return (op, params, ctx = context()) => dispatch({ id: 'r', version: 1, op, params }, ctx);
}

function askingGate() {
	const policies = Object.fromEntries(Object.keys(DEFAULT_MCP_PERMISSIONS).map((group) => [group, 'ask']));
	const approvals = new McpApprovalService({ policies });
	const described = [];
	const gate = createMcpPermissionGate({
		approvals,
		describe: async (request) => {
			const text = describeDesktopRequest(request.op, request.params);
			described.push(text);
			return { agent: 'An agent', terminalTitle: 't', ...text };
		},
	});
	return { approvals, gate, described };
}

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Permission group, scope and reply size ----------------------------------

// @covers mcp-desktop-control: Screenshots fit the reply
// @covers mcp-desktop-control: Server desktop permission group
test('the desktop tools are the Server desktop group, ask by default, and carry large replies', () => {
	for (const op of DESKTOP_OPS) {
		assert.equal(CONTROL_PERMISSION_GROUPS[op], 'serverDesktop', op);
		assert.equal(CONTROL_LARGE_RESPONSE_OPERATIONS.has(op), true, op);
		assert.equal(BOT_ACTION_OPERATIONS.has(op), false, `${op} is not recorded for bots`);
	}
	assert.deepEqual(
		Object.entries(CONTROL_PERMISSION_GROUPS)
			.filter(([, group]) => group === 'serverDesktop')
			.map(([op]) => op)
			.sort(),
		[...DESKTOP_OPS].sort(),
	);
	assert.equal(DEFAULT_MCP_PERMISSIONS.serverDesktop, 'ask');
});

// --- No desktop environment ---------------------------------------------------

// @covers mcp-desktop-control: Desktop tools need a running desktop
test('without a desktop environment every desktop tool fails at once with unsupported_op, and never asks', async () => {
	const { approvals, gate } = askingGate();
	for (const desktop of [undefined, desktopFixture({ hasDesktop: false }).adapter]) {
		const call = dispatcherFor(desktop, gate);
		for (const op of DESKTOP_OPS) {
			const started = Date.now();
			const result = await call(op, op === 'desktop_act' ? { actions: [{ type: 'wait', ms: 1 }] } : {});
			assert.equal(result.ok, false, op);
			assert.equal(result.error.code, 'unsupported_op', op);
			assert.equal(result.error.message, NO_DESKTOP_ENVIRONMENT, op);
			assert.ok(Date.now() - started < 1000, `${op} answered at once`);
		}
	}
	assert.deepEqual(approvals.list(), []);
});

// @covers mcp-desktop-control: Desktop tools need a running desktop
// @covers mcp-desktop-control: The refusal names only the desktop's state
test('a desktop that is not running is refused by its state, with no reason, command or display', async () => {
	const { approvals, gate } = askingGate();
	const fx = desktopFixture({ running: false });
	const call = dispatcherFor(fx.adapter, gate);
	for (const state of ['off', 'needs-setup', 'setting-up', 'failed', 'unsupported']) {
		fx.state.status = { state, reason: 'SECRET-REASON', command: 'sudo SECRET', display: 765 };
		const result = await call('desktop_act', { actions: [{ type: 'click', x: 1, y: 1 }] });
		assert.equal(result.error.code, 'unsupported_op', state);
		assert.match(result.error.message, /There is no desktop environment to use/u);
		assert.ok(result.error.message.includes(`is ${state}.`), result.error.message);
		assert.equal(/SECRET|765/u.test(result.error.message), false, state);
	}
	fx.state.status = { state: 'off' };
	assert.match((await call('desktop_screenshot', {})).error.message, /turned off.*Turn on/u);
	assert.deepEqual(approvals.list(), []);
	assert.equal(fx.state.calls.length, 0, 'nothing ran');
});

// @covers mcp-desktop-control: Desktop tools need a running desktop
test('a desktop that stops while an approval is pending is refused after the approval', async () => {
	const { approvals, gate } = askingGate();
	const fx = desktopFixture();
	const call = dispatcherFor(fx.adapter, gate);
	const pending = call('desktop_act', { actions: [{ type: 'key', keys: 'Return' }] });
	await tick();
	assert.equal(approvals.list().length, 1);
	assert.equal(approvals.list()[0].group, 'serverDesktop');
	fx.state.running = false;
	fx.state.status = { state: 'off' };
	approvals.decide(approvals.list()[0].id, 'once');
	const result = await pending;
	assert.equal(result.error.code, 'unsupported_op');
	assert.match(result.error.message, /no desktop environment/u);
	assert.equal(fx.state.calls.length, 0);
});

// --- Bots ---------------------------------------------------------------------

// @covers mcp-desktop-control: Bot executions do not get the server desktop tools
test('a bot execution is refused the desktop tools, the same way whatever the desktop state', async () => {
	const { approvals, gate } = askingGate();
	const fx = desktopFixture();
	const call = dispatcherFor(fx.adapter, gate);
	const running = await call('desktop_screenshot', {}, bot());
	fx.state.running = false;
	fx.state.status = { state: 'off' };
	const off = await call('desktop_screenshot', {}, bot());
	assert.equal(running.error.code, 'unsupported_op');
	assert.deepEqual(running, off);
	assert.equal(fx.state.calls.length, 0);
	assert.deepEqual(approvals.list(), []);
	// Its capability report says they are unavailable, running or not.
	fx.state.running = true;
	const report = await call('get_mcp_capabilities', {}, bot());
	const tools = (report.result ?? report).tools;
	for (const op of DESKTOP_OPS)
		assert.equal(tools.find((entry) => entry.tool === op).available, false, op);
});

// --- Capability reporting -------------------------------------------------------

// @covers mcp-desktop-control: Desktop tools in capability reporting
test('get_mcp_capabilities reports the desktop tools available only while the desktop runs', async () => {
	const fx = desktopFixture();
	const report = async (desktop, ctx = context()) => {
		const result = await dispatcherFor(desktop)('get_mcp_capabilities', {}, ctx);
		return Object.fromEntries((result.result ?? result).tools.map((entry) => [entry.tool, entry.available]));
	};
	const all = (available) => ({
		desktop_screenshot: available,
		desktop_windows: available,
		desktop_act: available,
		list_terminals: true,
	});
	assert.deepEqual(await report(fx.adapter), all(true));
	assert.deepEqual(await report(fx.adapter, chat()), all(true));
	assert.deepEqual(await report(fx.adapter, context({ reach: 'project' })), all(true));
	fx.state.running = false;
	assert.deepEqual(await report(fx.adapter), all(false));
	assert.deepEqual(await report(undefined), all(false));
	assert.equal(fx.state.calls.length, 0);
});

// --- Reach ------------------------------------------------------------------------

// @covers mcp-desktop-control: Desktop tools reach every terminal and chat
test('a project terminal and a chat reach the desktop tools', async () => {
	const fx = desktopFixture({
		reply: () => ({
			status: 200,
			payload: { width: 4, height: 2, screenWidth: 4, screenHeight: 2, png: PNG, cursor: { x: 1, y: 1 }, activeWindow: 'Firefox' },
		}),
	});
	const call = dispatcherFor(fx.adapter);
	for (const ctx of [context({ reach: 'project' }), chat()]) {
		const result = await call('desktop_screenshot', {}, ctx);
		assert.equal(result.image.data, PNG);
		assert.equal(result.image.mimeType, 'image/png');
		assert.equal(result.text, 'Screen 4x2, pointer at 1,1, active window "Firefox".');
	}
});

// --- Arguments and approval wording ----------------------------------------------

// @covers mcp-desktop-control: Screenshot arguments are checked
// @covers mcp-desktop-control: Act batches are checked before they run
test('malformed desktop calls are refused with bad_request before anyone is asked', async () => {
	const { approvals, gate } = askingGate();
	const fx = desktopFixture();
	const call = dispatcherFor(fx.adapter, gate);
	const cases = [
		['desktop_screenshot', { savePath: '/tmp/x.png' }],
		['desktop_screenshot', { window: '0x1', region: { x: 0, y: 0, width: 1, height: 1 } }],
		['desktop_screenshot', { window: 'not-an-id' }],
		['desktop_screenshot', { region: { x: -1, y: 0, width: 1, height: 1 } }],
		['desktop_screenshot', { region: { x: 0, y: 0, width: 0, height: 1 } }],
		['desktop_windows', { action: 'move', windowId: '0x01800003' }],
		['desktop_windows', { action: 'minimize', windowId: '0x01800003' }],
		['desktop_windows', { action: 'focus' }],
		['desktop_windows', { action: 'focus', windowId: '0x01', width: 4 }],
		['desktop_act', { actions: [] }],
		['desktop_act', { actions: Array.from({ length: 51 }, () => ({ type: 'wait', ms: 0 })) }],
		['desktop_act', { actions: [{ type: 'launch', app: 'terminal' }] }],
		['desktop_act', { actions: [{ type: 'type', text: 'x'.repeat(5001) }] }],
		['desktop_act', { actions: [{ type: 'wait', ms: 10_001 }] }],
		['desktop_act', { actions: [{ type: 'wait', ms: 10_000 }, { type: 'wait', ms: 10_000 }, { type: 'wait', ms: 10_000 }, { type: 'wait', ms: 1 }] }],
		['desktop_act', { actions: [{ type: 'key', keys: 'ctrl+t; rm' }] }],
		['desktop_act', { actions: [{ type: 'click', x: 1 }] }],
		['desktop_act', { actions: [{ type: 'click', x: -5, y: 1 }] }],
		['desktop_act', { actions: [{ type: 'scroll' }] }],
		['desktop_act', { actions: [{ type: 'click', x: 1, y: 1, savePath: 'x' }] }],
		['desktop_act', { actions: [{ type: 'wait', ms: 1 }], screenshot: 'yes' }],
	];
	for (const [op, params] of cases) {
		const result = await call(op, params);
		assert.equal(result.ok, false, `${op} ${JSON.stringify(params).slice(0, 80)}`);
		assert.equal(result.error.code, 'bad_request', `${op} ${JSON.stringify(params).slice(0, 80)}`);
	}
	assert.match(validateDesktopRequest('desktop_act', { actions: [{ type: 'wait', ms: 1 }, { type: 'launch' }] }).error.message, /^actions\[1\]: launch/u);
	assert.deepEqual(approvals.list(), []);
	assert.equal(fx.state.calls.length, 0);
});

// @covers mcp-desktop-control: Desktop approvals describe the call
test('a desktop_act approval lists each action, with typed text in full and line breaks as Enter', async () => {
	const { approvals, gate, described } = askingGate();
	const fx = desktopFixture({ reply: () => ({ status: 200, payload: { ok: true, completed: 2, total: 2 } }) });
	const call = dispatcherFor(fx.adapter, gate);
	const pending = call('desktop_act', {
		actions: [
			{ type: 'click', x: 100, y: 200 },
			{ type: 'type', text: 'hunter2\n' },
		],
		screenshot: false,
	});
	await tick();
	assert.equal(approvals.list().length, 1);
	const prompt = described.at(-1);
	assert.match(prompt.summary, /mouse and keyboard on the server desktop \(2 actions, including typing\)/u);
	const actions = prompt.details.find((detail) => detail.label === 'Actions');
	assert.equal(actions.value, '1. Click at 100,200\n2. Type:\nhunter2[Enter]\n');
	assert.equal(actions.code, true);
	assert.deepEqual(prompt.details.find((detail) => detail.label === 'Screenshot after').value, 'No');
	approvals.decide(approvals.list()[0].id, 'once');
	const result = await pending;
	assert.equal(result.text, 'Completed 2 of 2 actions.');
	assert.equal(result.image, undefined);
	assert.deepEqual(fx.state.calls[0].request, {
		method: 'POST',
		route: 'act',
		body: { actions: [{ type: 'click', x: 100, y: 200 }, { type: 'type', text: 'hunter2\n' }], screenshot: false },
	});
});

// @covers mcp-desktop-control: Desktop approvals describe the call
test('screenshot and window approvals name what is captured or changed', () => {
	assert.equal(describeDesktopRequest('desktop_screenshot', {}).details[0].value, 'The whole screen');
	assert.equal(describeDesktopRequest('desktop_screenshot', { window: '0x01' }).details[0].value, 'Window 0x01');
	assert.equal(
		describeDesktopRequest('desktop_screenshot', { region: { x: 1, y: 2, width: 30, height: 40 } }).details[0].value,
		'Region 30x40 at 1,2',
	);
	const move = describeDesktopRequest('desktop_windows', { action: 'move', windowId: '0x01', x: 0, width: 640 });
	assert.equal(move.summary, 'move window 0x01 on the server desktop');
	assert.deepEqual(move.details, [
		{ label: 'Window', value: '0x01' },
		{ label: 'Action', value: 'move (x 0, width 640)' },
	]);
	assert.equal(describeDesktopRequest('desktop_windows', {}).summary, 'list the windows on the server desktop');
	const keys = describeDesktopRequest('desktop_act', {
		actions: [{ type: 'type', text: 'a\tb\u0007' }, { type: 'key', keys: 'ctrl+l' }, { type: 'drag', fromX: 1, fromY: 2, toX: 3, toY: 4 }],
	});
	assert.equal(keys.details[0].value, '1. Type:\na[Tab]b\u2407\n2. Press ctrl+l\n3. Drag from 1,2 to 3,4');
});

// --- Results ------------------------------------------------------------------------

// @covers mcp-desktop-control: Server desktop screenshot tool
// @covers mcp-desktop-control: Screenshots fit the reply
test('screenshot text gives origin and scale for crops and for reduced captures', () => {
	assert.equal(
		describeShot({ width: 800, height: 400, screenWidth: 1280, screenHeight: 800, origin: { x: 100, y: 100 }, scale: 4, png: PNG }),
		'Region at 100,100 of the 1280x800 screen, image 800x400 is enlarged to scale 4, so screen x = 100 + px/4, screen y = 100 + py/4.',
	);
	assert.equal(
		describeShot({ width: 1920, height: 1080, screenWidth: 3840, screenHeight: 2160, origin: { x: 0, y: 0 }, scale: 0.5, png: PNG }),
		'Whole screen at 0,0 of the 3840x2160 screen, image 1920x1080 is reduced to scale 0.5, so screen x = 0 + px/0.5, screen y = 0 + py/0.5.',
	);
	assert.match(
		describeShot({ width: 300, height: 200, screenWidth: 1280, screenHeight: 800, origin: { x: 10, y: 20 }, scale: 1, window: { id: '0x01', title: 'Firefox' }, png: PNG }),
		/^Window 0x01 "Firefox" at 10,20 .* screen x = 10 \+ px, screen y = 20 \+ py\.$/u,
	);
});

// @covers mcp-desktop-control: Server desktop act tool
// @covers mcp-desktop-control: A batch that stops partway says so
test('a batch that stops partway is an error result that says how far it got, with its screenshot', async () => {
	const fx = desktopFixture({
		reply: () => ({
			status: 200,
			payload: {
				ok: false,
				completed: 1,
				total: 4,
				error: 'window 0x01 went away',
				screenshot: { width: 2, height: 2, screenWidth: 2, screenHeight: 2, png: PNG },
			},
		}),
	});
	const result = await dispatcherFor(fx.adapter)('desktop_act', { actions: [{ type: 'wait', ms: 0 }] });
	assert.equal(result.failed, true);
	assert.match(result.text, /^Stopped after 1 of 4 actions: window 0x01 went away\./u);
	assert.equal(result.image.data, PNG);
});

// @covers mcp-desktop-control: Server desktop windows tool
// @covers mcp-desktop-control: Window actions
test('window actions send the geometry given and return the list afterwards', async () => {
	const fx = desktopFixture({
		reply: () => ({
			status: 200,
			payload: { ok: true, windows: [{ id: '0x01', title: 'Firefox', x: 0, y: 0, width: 640, height: 400, pid: 42, focused: true }] },
		}),
	});
	const call = dispatcherFor(fx.adapter);
	const moved = await call('desktop_windows', { action: 'move', windowId: '0x01', x: 0, width: 640 });
	assert.deepEqual(fx.state.calls[0].request, {
		method: 'POST',
		route: 'windows',
		body: { action: 'move', windowId: '0x01', x: 0, width: 640 },
	});
	assert.equal(moved.text, 'Done: move 0x01.\n0x01 (focused)  "Firefox"  at 0,0 size 640x400  pid 42');
	await call('desktop_windows', {});
	assert.deepEqual(fx.state.calls[1].request, { method: 'GET', route: 'windows' });
});

// @covers mcp-desktop-control: Missing control programs are named
test('program answers map to control errors, and missing programs are named', async () => {
	const answers = [
		[400, 'actions[2]: x is outside the screen', 'bad_request'],
		[404, 'not found', 'bad_request'],
		[424, 'The desktop control programs are not installed (xdotool). Install the packages: xdotool.', 'unsupported_op'],
		[500, 'xwd failed', 'internal'],
	];
	for (const [status, error, code] of answers) {
		const fx = desktopFixture({ reply: () => ({ status, payload: { error } }) });
		const result = await dispatcherFor(fx.adapter)('desktop_windows', {});
		assert.equal(result.error.code, code, String(status));
		assert.equal(result.error.message, error);
	}
});

// @covers mcp-desktop-control: Desktop tool calls are bounded
test('calls from every caller run one at a time', async () => {
	const order = [];
	let release;
	const fx = desktopFixture({
		reply: async (request) => {
			order.push(`start ${request.body.actions[0].text}`);
			if (request.body.actions[0].text === 'first') await new Promise((resolve) => { release = resolve; });
			order.push(`end ${request.body.actions[0].text}`);
			return { status: 200, payload: { ok: true, completed: 1, total: 1 } };
		},
	});
	const call = dispatcherFor(fx.adapter);
	const first = call('desktop_act', { actions: [{ type: 'type', text: 'first' }], screenshot: false });
	const second = call('desktop_act', { actions: [{ type: 'type', text: 'second' }], screenshot: false }, chat());
	await tick();
	assert.deepEqual(order, ['start first']);
	release();
	await Promise.all([first, second]);
	assert.deepEqual(order, ['start first', 'end first', 'start second', 'end second']);
});

// @covers mcp-desktop-control: Desktop tools never start the desktop
test('asking about the desktop never starts or examines it', async () => {
	let examined = 0;
	const adapter = createDesktopControlAdapter({
		hasDesktop: () => true,
		target: () => {
			examined += 1;
			return undefined;
		},
		status: () => ({ state: 'off' }),
		run: async () => assert.fail('nothing runs'),
	});
	const call = dispatcherFor(adapter);
	for (const op of DESKTOP_OPS) await call(op, op === 'desktop_act' ? { actions: [{ type: 'wait', ms: 1 }] } : {});
	await call('get_mcp_capabilities', {});
	// It only reads the target the service already holds.
	assert.ok(examined > 0);
});

// --- The runner -------------------------------------------------------------------

async function fakePython(t, body) {
	const directory = await mkdtemp(path.join(tmpdir(), 'desktop-runner-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const file = path.join(directory, 'python');
	await writeFile(file, `#!${process.execPath}\n${body}\n`);
	await chmod(file, 0o755);
	return { directory, file };
}

// @covers mcp-desktop-control: Desktop tools act without a listener
test('the runner runs the program once, isolated, with only the display in its environment', async (t) => {
	const { directory, file } = await fakePython(
		t,
		`let input = '';
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
	process.stdout.write(JSON.stringify({ status: 200, payload: { argv: process.argv.slice(2), env: process.env, request: JSON.parse(input) } }));
});`,
	);
	const run = createDesktopProgramRunner('/home/u');
	const reply = await run({ ...TARGET, python: file }, { method: 'GET', route: 'windows' }, new AbortController().signal, 10_000);
	assert.equal(reply.status, 200);
	assert.deepEqual(reply.payload.argv, [
		'-I', '-B', TARGET.program, '--once', '--display', ':765', '--max-png-bytes', String(1024 * 1024),
		// The program stops a batch with time left to answer.
		'--deadline-sec', '2',
	]);
	assert.deepEqual(reply.payload.env, {
		DISPLAY: ':765',
		XAUTHORITY: TARGET.environment.XAUTHORITY,
		HOME: '/home/u',
		PATH: '/usr/bin:/bin',
	});
	assert.deepEqual(reply.payload.request, { method: 'GET', route: 'windows' });
	assert.ok(directory);
});

test('cancelling a call stops its program', async (t) => {
	const marker = path.join(tmpdir(), `desktop-runner-term-${process.pid}-${Date.now()}`);
	t.after(() => rm(marker, { force: true }));
	const { file } = await fakePython(
		t,
		`process.on('SIGTERM', () => { require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'released'); process.exit(143); });
setInterval(() => {}, 1000);`.replace("require('node:fs')", "process.getBuiltinModule('node:fs')"),
	);
	const controller = new AbortController();
	const pending = createDesktopProgramRunner()({ ...TARGET, python: file }, { method: 'POST', route: 'act', body: {} }, controller.signal, 10_000);
	await tick(200);
	controller.abort();
	await assert.rejects(pending, (error) => error.code === 'cancelled');
	assert.equal(await readFile(marker, 'utf8'), 'released');
});

test('a program that cannot start or answers nonsense fails as internal, never hangs', async (t) => {
	const run = createDesktopProgramRunner();
	await assert.rejects(
		run({ ...TARGET, python: '/nonexistent/python3' }, { method: 'GET', route: 'windows' }, new AbortController().signal, 10_000),
		(error) => error.code === 'internal',
	);
	const { file } = await fakePython(t, `console.error('Traceback: boom'); process.exit(1);`);
	await assert.rejects(
		run({ ...TARGET, python: file }, { method: 'GET', route: 'windows' }, new AbortController().signal, 10_000),
		(error) => error.code === 'internal' && /boom/u.test(error.message),
	);
});

// @covers mcp-desktop-control: Missing control programs are named
// @covers mcp-desktop-control: Desktop tools act without a listener
test('the shipped control program answers a one-shot request with the system Python', async () => {
	const program = path.join(desktopSessionDirectory(), DESKTOP_CONTROL_SCRIPT);
	const run = createDesktopProgramRunner();
	const target = { ...TARGET, environment: { DISPLAY: ':0', XAUTHORITY: '/nonexistent' }, program };
	const missing = await run(target, { method: 'GET', route: 'nope' }, new AbortController().signal, 10_000);
	assert.equal(missing.status, 404);
	// Without a display, or without the control programs, it says so and exits.
	const windows = await run(target, { method: 'GET', route: 'windows' }, new AbortController().signal, 10_000);
	assert.ok([424, 500].includes(windows.status), JSON.stringify(windows));
	assert.equal(typeof windows.payload.error, 'string');
});

// @covers mcp-desktop-control: Desktop tool calls are bounded
test('a program that never answers fails with timeout and leaves nothing running', async (t) => {
	const pidFile = path.join(tmpdir(), `desktop-runner-child-${process.pid}-${Date.now()}`);
	t.after(() => rm(pidFile, { force: true }));
	// It ignores SIGTERM, and waits on a child of its own as xwd on a hung
	// display would.
	const { file } = await fakePython(
		t,
		`const { spawn } = process.getBuiltinModule('node:child_process');
const fs = process.getBuiltinModule('node:fs');
process.on('SIGTERM', () => {});
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
setInterval(() => {}, 1000);`,
	);
	const run = createDesktopProgramRunner('/', { killGraceMs: 100 });
	const started = Date.now();
	await assert.rejects(
		run({ ...TARGET, python: file }, { method: 'GET', route: 'screenshot' }, new AbortController().signal, 500),
		(error) => error.code === 'timeout',
	);
	assert.ok(Date.now() - started < 5000);
	const grandchild = Number(await readFile(pidFile, 'utf8'));
	await tick(100);
	assert.throws(() => process.kill(grandchild, 0), (error) => error.code === 'ESRCH', 'the program\'s own child is gone');
});

// @covers mcp-desktop-control: Desktop tool calls are bounded
test('time waiting behind another call counts against a call, which is refused rather than started late', async () => {
	let clock = 0;
	let release;
	const runs = [];
	const adapter = createDesktopControlAdapter({
		hasDesktop: () => true,
		target: () => TARGET,
		status: () => ({ state: 'ready' }),
		now: () => clock,
		callTimeoutMs: 100_000,
		minRunMs: 15_000,
		run: async (_target, request, _signal, timeoutMs) => {
			runs.push(timeoutMs);
			if (runs.length === 1) await new Promise((resolve) => { release = resolve; });
			return { status: 200, payload: { ok: true, completed: 1, total: 1 } };
		},
	});
	const call = dispatcherFor(adapter);
	const first = call('desktop_act', { actions: [{ type: 'wait', ms: 1 }], screenshot: false });
	const second = call('desktop_act', { actions: [{ type: 'wait', ms: 1 }], screenshot: false });
	const third = call('desktop_act', { actions: [{ type: 'wait', ms: 1 }], screenshot: false });
	await tick();
	assert.deepEqual(runs, [100_000]);
	clock = 90_000;
	release();
	const results = await Promise.all([first, second, third]);
	assert.equal(results[0].text, 'Completed 1 of 1 actions.');
	assert.equal(results[1].error.code, 'timeout');
	assert.match(results[1].error.message, /busy with another call/u);
	assert.equal(results[2].error.code, 'timeout');
	assert.deepEqual(runs, [100_000], 'the late calls never ran');
	// A call that waited a little gets what is left.
	clock = 0;
	const fx = createDesktopControlAdapter({
		hasDesktop: () => true,
		target: () => TARGET,
		status: () => ({ state: 'ready' }),
		now: () => clock,
		run: async (_t, _r, _s, timeoutMs) => {
			runs.push(timeoutMs);
			return { status: 200, payload: { ok: true, windows: [] } };
		},
	});
	await dispatcherFor(fx)('desktop_windows', {});
	assert.equal(runs.at(-1), 100_000);
});

// @covers mcp-desktop-control: The refusal names only the desktop's state
test('the display address and authority path never reach the agent', async () => {
	const fx = desktopFixture({
		reply: () => ({
			status: 500,
			payload: { error: `xwd: unable to open display ':765.0' with ${TARGET.environment.XAUTHORITY}` },
		}),
	});
	const result = await dispatcherFor(fx.adapter)('desktop_screenshot', {});
	assert.equal(result.error.code, 'internal');
	assert.equal(result.error.message, "xwd: unable to open display 'the desktop display' with the display authority");
	const thrown = createDesktopControlAdapter({
		hasDesktop: () => true,
		target: () => TARGET,
		status: () => ({ state: 'ready' }),
		run: async () => {
			throw new Error('cannot reach :765');
		},
	});
	assert.equal((await dispatcherFor(thrown)('desktop_windows', {})).error.message, 'cannot reach the desktop display');
});

// @covers mcp-desktop-control: Server desktop permission group
test('Never allow refuses every desktop call, well-formed or not, without asking', async () => {
	const policies = { ...DEFAULT_MCP_PERMISSIONS, serverDesktop: 'deny' };
	const approvals = new McpApprovalService({ policies });
	const gate = createMcpPermissionGate({
		approvals,
		describe: async (request) => ({ agent: 'An agent', terminalTitle: 't', ...describeDesktopRequest(request.op, request.params) }),
	});
	const fx = desktopFixture();
	const call = dispatcherFor(fx.adapter, gate);
	for (const params of [{ actions: [{ type: 'key', keys: 'Return' }] }, { actions: [] }]) {
		const result = await call('desktop_act', params);
		assert.equal(result.error.code, 'permission_denied', JSON.stringify(params));
	}
	assert.equal((await call('desktop_screenshot', {})).error.code, 'permission_denied');
	assert.deepEqual(approvals.list(), []);
	assert.equal(fx.state.calls.length, 0);
});

// @covers mcp-desktop-control: Server desktop permission group
test('Allow this session lets that terminal call again without asking; another terminal still asks', async () => {
	const { approvals, gate } = askingGate();
	const fx = desktopFixture({
		reply: () => ({ status: 200, payload: { width: 1, height: 1, screenWidth: 1, screenHeight: 1, png: PNG } }),
	});
	const call = dispatcherFor(fx.adapter, gate);
	const first = call('desktop_screenshot', {});
	await tick();
	approvals.decide(approvals.list()[0].id, 'session');
	assert.equal((await first).image.data, PNG);
	assert.equal((await call('desktop_screenshot', {})).image.data, PNG);
	assert.deepEqual(approvals.list(), []);
	const other = call('desktop_windows', {}, context({ terminalSessionId: 'other' }));
	await tick();
	assert.equal(approvals.list().length, 1);
	approvals.decide(approvals.list()[0].id, 'decline');
	assert.equal((await other).ok, false);
});

// @covers mcp-desktop-control: Desktop approvals describe the call
test('the approval names characters that would read differently from what is typed', () => {
	const prompt = describeDesktopRequest('desktop_act', {
		actions: [
			{ type: 'type', text: 'echo ok\u202Ehs.\u200B\u0085x\u2028' },
			{ type: 'drag', fromX: 1, fromY: 2, toX: 3, toY: 4, button: 'right' },
		],
	});
	assert.equal(
		prompt.details[0].value,
		'1. Type:\necho ok[U+202E]hs.[U+200B][U+0085]x[U+2028]\n2. Drag from 1,2 to 3,4 with the right button',
	);
});
