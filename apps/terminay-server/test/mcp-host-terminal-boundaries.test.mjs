import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	McpApprovalService,
	TerminalInputSourceAdapter,
	TerminalService,
} from '@terminay/server-core';
import { createMcpHost } from '../dist/index.js';

/**
 * How the host's own terminal tools address and write to terminals, over its
 * real control socket: a name is a convenience that never picks between
 * terminals, a terminal with no activity record is still listed, and a write
 * goes through the server's terminal input boundary and fails once the
 * terminal has ended or the capability is revoked.
 */

const SERVER = 'terminal-boundaries-test';

function ptyFactory() {
	const processes = [];
	return {
		processes,
		spawn(options) {
			const exitListeners = new Set();
			const dataListeners = new Set();
			const process = {
				pid: 7000 + processes.length,
				options,
				writes: [],
				write(bytes) {
					this.writes.push(Buffer.from(bytes).toString('utf8'));
				},
				resize() {},
				kill() {},
				onData(listener) {
					dataListeners.add(listener);
					return () => dataListeners.delete(listener);
				},
				emitData(value) {
					for (const listener of dataListeners)
						listener(new TextEncoder().encode(value));
				},
				onExit(listener) {
					exitListeners.add(listener);
					return () => exitListeners.delete(listener);
				},
				emitExit(exit = { exitCode: 0 }) {
					for (const listener of exitListeners) listener(exit);
				},
			};
			processes.push(process);
			return process;
		},
	};
}

/**
 * A bound server whose terminals are real `TerminalService` sessions over a
 * fake PTY. `sessions` lists [sessionId, projectId, panel title]; a terminal's
 * panel is omitted when its title is null. No session has an activity record.
 */
async function serverWith(sessions, { desktop = false } = {}) {
	const pty = ptyFactory();
	const ids = sessions.map(([id]) => id);
	const terminal = new TerminalService({
		serverId: SERVER,
		ptyFactory: pty,
		generateSessionId: () => ids.shift(),
	});
	const accepted = [];
	const terminalInputSources = new TerminalInputSourceAdapter(terminal, {
		onInputAccepted: (event) => {
			accepted.push(event);
		},
	});
	const processes = {};
	for (const [sessionId, projectId] of sessions) {
		await terminal.createSession({ projectId, cols: 80, rows: 24 });
		processes[sessionId] = pty.processes.at(-1);
	}
	const projectIds = [...new Set(sessions.map(([, projectId]) => projectId))];
	const panels = {};
	for (const [sessionId, projectId, title] of sessions)
		if (title !== null)
			panels[`panel-${sessionId}`] = {
				id: `panel-${sessionId}`,
				type: 'terminal',
				projectId,
				sessionId,
				title,
			};
	const server = {
		composition: {
			terminal,
			terminalInputSources,
			mcpApprovals: new McpApprovalService(),
			appWindows: { endAll() {}, takeModelContext: () => undefined },
		},
		workspace: {
			state: {
				serverId: SERVER,
				revision: 1,
				projects: Object.fromEntries(
					projectIds.map((id) => [id, { id, serverId: SERVER, name: id }]),
				),
				terminalSessions: Object.fromEntries(
					sessions.map(([sessionId, projectId]) => [
						sessionId,
						{ id: sessionId, projectId },
					]),
				),
				panels,
			},
			subscribe: () => () => undefined,
		},
		activity: { snapshot: () => ({ sessions: {} }), get: () => undefined },
		agents: { entriesForTerminal: () => [] },
		keepsTerminalsAcrossRestart: false,
		// Desktop binds its terminal authority, which writes and kills through
		// its own methods; the standalone server leaves both to the host.
		...(desktop
			? {
					write: (id, data, authorization) =>
						terminalInputSources.write({
							identity: {
								serverId: SERVER,
								projectId: terminal.getSession(id).projectId,
								sessionId: id,
							},
							clientId: 'desktop-authority',
							source: 'remote',
							data,
							...(authorization === undefined ? {} : { authorization }),
						}),
					kill: (id, authorization) => terminal.kill(id, authorization),
				}
			: {}),
	};
	return { server, processes, accepted };
}

async function withHost(sessions, run, binding = {}) {
	const root = await mkdtemp(join(tmpdir(), 'tmtb-'));
	const host = createMcpHost({
		serverId: SERVER,
		dataRoot: root,
		placement: {
			dataDirectory: root,
			platform: process.platform,
			temporaryDirectory: tmpdir(),
		},
		serverCommand: () => ({ command: process.execPath, args: ['entry.js'] }),
		clientVersion: 'test',
		homeDirectory: root,
		initialSettings: {},
		onSettingsChange: () => () => undefined,
		openTerminal: async () => {
			throw new Error('not used');
		},
	});
	try {
		const fixture = await serverWith(sessions, binding);
		await host.bind(fixture.server);
		const env = host.terminalLaunchEnvironmentFor(
			{ identity: { sessionId: 'caller', projectId: 'project-a' } },
			{},
		);
		let serial = 0;
		const call = (op, params = {}) =>
			request(env, { id: `${op}-${++serial}`, op, params });
		await run({ ...fixture, host, env, call });
	} finally {
		await host.stop();
		await rm(root, { recursive: true, force: true });
	}
}

async function request(env, { id, op, params }) {
	const socket = connect(env.TERMINAY_CONTROL_SOCKET);
	try {
		await new Promise((resolve, reject) => {
			socket.once('connect', resolve);
			socket.once('error', reject);
		});
		const response = new Promise((resolve, reject) => {
			let buffer = '';
			socket.on('data', (chunk) => {
				buffer += chunk;
				const end = buffer.indexOf('\n');
				if (end >= 0) resolve(JSON.parse(buffer.slice(0, end)));
			});
			socket.once('error', reject);
		});
		socket.write(
			`${JSON.stringify({ id, token: env.TERMINAY_CONTROL_TOKEN, version: 1, op, params })}\n`,
		);
		return await response;
	} finally {
		socket.destroy();
	}
}

// @covers mcp-server: Names are not identities
test('a name two terminals share returns bounded candidates and picks neither', async () => {
	const twins = Array.from({ length: 40 }, (_, index) => [
		`twin-${index}`,
		'project-a',
		'Build',
	]);
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			...twins,
			['elsewhere', 'project-b', 'Build'],
			['solo', 'project-a', 'Solo'],
		],
		async ({ call, processes, accepted, env }) => {
			for (const op of ['get_terminal_status', 'read_terminal', 'write_terminal']) {
				const response = await call(op, { terminal: 'Build', text: 'echo no' });
				assert.equal(response.ok, false, op);
				assert.equal(response.error.code, 'ambiguous_terminal', op);
				const { candidates } = response.error;
				assert.ok(candidates.length >= 2 && candidates.length <= 32, op);
				for (const candidate of candidates)
					assert.match(candidate, /^twin-\d+$/, `${op}: only in-scope terminals`);
				assert.equal(
					JSON.stringify(response).includes(env.TERMINAY_CONTROL_TOKEN),
					false,
				);
			}
			// No terminal was chosen, so nothing was typed anywhere.
			assert.equal(accepted.length, 0);
			for (const process of Object.values(processes))
				assert.deepEqual(process.writes, []);

			// A name only one terminal in scope carries still works, and the
			// same-named terminal of another project never counts.
			const solo = await call('get_terminal_status', { terminal: 'Solo' });
			assert.equal(solo.ok, true);
			assert.equal(solo.result.terminal, 'solo');
		},
	);
});

// @covers mcp-server: Restored terminals in listings
test('a restored terminal with no activity record is listed idle and without attention', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			// Restored: no panel title of its own and no activity record.
			['restored', 'project-a', null],
		],
		async ({ call }) => {
			const listed = await call('list_terminals');
			assert.equal(listed.ok, true, JSON.stringify(listed));
			const restored = listed.result.terminals.find(
				(row) => row.terminal === 'restored',
			);
			assert.ok(restored, 'the restored terminal is listed');
			assert.equal(restored.activity, 'idle');
			assert.equal(restored.attention, false);
			assert.equal(restored.status, 'running');
			assert.equal(listed.result.terminals.length, 2);
		},
	);
});

// @covers mcp-server: Terminal write boundary
test('a write goes through the terminal input boundary and fails after exit or revocation', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['sibling', 'project-a', 'Sibling'],
		],
		async ({ call, processes, accepted, host, env }) => {
			const written = await call('write_terminal', {
				terminal: 'sibling',
				text: 'ls',
				submit: true,
			});
			assert.equal(written.ok, true, JSON.stringify(written));
			assert.deepEqual(processes.sibling.writes, ['ls', '\r']);
			// Both writes were accepted by the server's input boundary, in order,
			// for the exact session, as non-interactive input.
			assert.deepEqual(
				accepted.map((event) => [
					event.identity.sessionId,
					event.source,
					Buffer.from(event.data).toString('utf8'),
				]),
				[
					['sibling', 'remote', 'ls'],
					['sibling', 'remote', '\r'],
				],
			);

			processes.sibling.emitExit();
			const afterExit = await call('write_terminal', {
				terminal: 'sibling',
				text: 'ls',
			});
			assert.equal(afterExit.ok, false);
			assert.equal(afterExit.error.code, 'terminal_not_found');
			assert.deepEqual(processes.sibling.writes, ['ls', '\r']);
			assert.equal(accepted.length, 2);

			assert.equal(host.capabilities.revoke(env.TERMINAY_CONTROL_TOKEN), true);
			const afterRevoke = await call('write_terminal', {
				terminal: 'caller',
				text: 'ls',
			});
			assert.equal(afterRevoke.ok, false);
			assert.equal(afterRevoke.error.code, 'invalid_token');
			assert.deepEqual(processes.caller.writes, []);
		},
	);
});

// @covers mcp-server: Cross-host response conformance
test('Desktop and standalone bindings list terminals and status with the same common fields', async () => {
	const sessions = [
		['caller', 'project-a', 'Caller'],
		['sibling', 'project-a', 'Sibling'],
	];
	const COMMON = ['terminal', 'status', 'output_position', 'replay_from'];
	const observe = async (desktop) => {
		let observed;
		await withHost(
			sessions,
			async ({ call, processes }) => {
				processes.sibling.emitData('hello\r\n');
				const written = await call('write_terminal', { terminal: 'sibling', text: 'x' });
				assert.equal(written.ok, true, JSON.stringify(written));
				const listed = await call('list_terminals');
				const status = await call('get_terminal_status', { terminal: 'sibling' });
				assert.equal(listed.ok, true, JSON.stringify(listed));
				assert.equal(status.ok, true, JSON.stringify(status));
				observed = { listed: listed.result.terminals, status: status.result };
			},
			{ desktop },
		);
		return observed;
	};
	const standalone = await observe(false);
	const desktop = await observe(true);
	const common = (row) => Object.fromEntries(COMMON.map((key) => [key, row[key]]));
	for (const host of [standalone, desktop]) {
		for (const row of [...host.listed, host.status]) {
			for (const key of COMMON) assert.ok(key in row, `${key} is present`);
			assert.equal(typeof row.terminal, 'string');
			assert.ok(['running', 'exited', 'interrupted', 'starting'].includes(row.status));
			assert.ok(Number.isSafeInteger(row.output_position) && row.output_position >= 0);
			assert.ok(Number.isSafeInteger(row.replay_from) && row.replay_from <= row.output_position);
		}
		assert.equal(host.status.output_position, 7, 'output_position counts PTY bytes');
	}
	assert.deepEqual(desktop.listed.map(common), standalone.listed.map(common));
	assert.deepEqual(common(desktop.status), common(standalone.status));
	// The listing and the status agree on what the common fields mean.
	assert.deepEqual(
		common(standalone.listed.find((row) => row.terminal === 'sibling')),
		common(standalone.status),
	);
});

// @covers mcp-server: MCP non-goals
test('a terminal title, cwd, or process id never stands in for a capability', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['sibling', 'project-a', 'Sibling'],
		],
		async ({ env, processes, accepted }) => {
			const forged = { ...env, TERMINAY_CONTROL_TOKEN: 'Caller' };
			for (const params of [
				{ terminal: 'Caller', text: 'x' },
				{ terminal: 'sibling', text: 'x', cwd: '/', pid: processes.caller.pid },
			]) {
				const response = await request(forged, { id: 'forged', op: 'write_terminal', params });
				assert.equal(response.ok, false);
				assert.ok(['invalid_token', 'bad_request'].includes(response.error.code), response.error.code);
			}
			const listed = await request(forged, { id: 'list', op: 'list_terminals', params: {} });
			assert.equal(listed.error.code, 'invalid_token');
			assert.equal(accepted.length, 0);
			assert.deepEqual(processes.sibling.writes, []);
			// The endpoint is a local socket path, never a network address.
			assert.match(env.TERMINAY_CONTROL_SOCKET, /^\//u);
			assert.doesNotMatch(env.TERMINAY_CONTROL_SOCKET, /^[a-z]+:\/\//u);
		},
	);
});

// @covers mcp-server: MCP eligibility on the server
test('a reference that only resembles a terminal in scope is not served', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['sibling', 'project-a', 'Build server'],
			['other', 'project-b', 'Deploy'],
		],
		async ({ call, accepted }) => {
			const served = await call('get_terminal_status', { terminal: 'Build server' });
			assert.equal(served.ok, true, JSON.stringify(served));
			for (const terminal of ['build server', 'Build', 'Build server ', 'sibling-1', 'Sibling', 'Deploy', 'other']) {
				const response = await call('write_terminal', { terminal, text: 'x' });
				assert.equal(response.ok, false, terminal);
				assert.equal(response.error.code, 'terminal_not_found', terminal);
				assert.equal('candidates' in response.error, false, terminal);
			}
			assert.equal(accepted.length, 0);
		},
	);
});

// @covers mcp-server: Bounded waits
test('wait_for_idle on a busy terminal returns idle: false once its timeout elapses (#1059)', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['busy', 'project-a', 'Busy'],
		],
		async ({ call, processes }) => {
			// The terminal keeps printing, so 30 s of quiet never comes.
			const chatter = setInterval(() => processes.busy.emitData('tick\n'), 20);
			try {
				const started = Date.now();
				const pending = call('wait_for_idle', {
					terminal: 'busy',
					seconds: 30,
					timeout: 0.2,
				});
				const unanswered = Symbol('unanswered');
				const response = await Promise.race([
					pending,
					new Promise((resolve) => setTimeout(resolve, 3_000, unanswered)),
				]);
				assert.notEqual(
					response,
					unanswered,
					'wait_for_idle was still blocked 3 s after its 0.2 s timeout',
				);
				assert.equal(response.ok, true, JSON.stringify(response));
				assert.equal(response.result.terminal, 'busy');
				assert.equal(response.result.idle, false);
				assert.equal(response.result.timedOut, true);
				assert.ok(Date.now() - started >= 150, 'it waited for its timeout');
			} finally {
				clearInterval(chatter);
			}
		},
	);
});

// @covers mcp-server: Bounded waits
test('wait_for_idle on a quiet terminal returns idle: true before its timeout', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['quiet', 'project-a', 'Quiet'],
		],
		async ({ call }) => {
			const response = await call('wait_for_idle', {
				terminal: 'quiet',
				seconds: 0.05,
				timeout: 5,
			});
			assert.equal(response.ok, true, JSON.stringify(response));
			assert.deepEqual(response.result, {
				terminal: 'quiet',
				idle: true,
				timedOut: false,
			});
		},
	);
});

// @covers mcp-server: Bounded waits
test('wait_for_idle with seconds equal to its timeout is idle on a quiet terminal', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['quiet', 'project-a', 'Quiet'],
		],
		async ({ call }) => {
			for (let attempt = 0; attempt < 5; attempt += 1) {
				const response = await call('wait_for_idle', {
					terminal: 'quiet',
					seconds: 0.05,
					timeout: 0.05,
				});
				assert.equal(response.ok, true, JSON.stringify(response));
				assert.equal(response.result.idle, true, `attempt ${attempt}`);
				assert.equal(response.result.timedOut, false);
			}
		},
	);
});

// @covers mcp-server: Bounded waits
test('cancelling a pending wait_for_idle ends its inactivity wait instead of timing out', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['busy', 'project-a', 'Busy'],
		],
		async ({ server, env }) => {
			const service = server.composition.terminal;
			const original = service.waitForInactivity.bind(service);
			let innerSignal;
			const settled = [];
			service.waitForInactivity = (session, ms, options) => {
				innerSignal = options.signal;
				return original(session, ms, options).then(
					() => settled.push('resolved'),
					(error) => {
						settled.push('rejected');
						throw error;
					},
				);
			};
			const socket = connect(env.TERMINAY_CONTROL_SOCKET);
			await new Promise((resolve, reject) => {
				socket.once('connect', resolve);
				socket.once('error', reject);
			});
			socket.write(
				`${JSON.stringify({ id: 'w', token: env.TERMINAY_CONTROL_TOKEN, version: 1, op: 'wait_for_idle', params: { terminal: 'busy', seconds: 30, timeout: 60 } })}\n`,
			);
			for (let i = 0; i < 100 && innerSignal === undefined; i += 1)
				await new Promise((resolve) => setTimeout(resolve, 10));
			assert.ok(innerSignal, 'the inactivity wait started');
			assert.equal(innerSignal.aborted, false);
			socket.destroy();
			for (let i = 0; i < 100 && settled.length === 0; i += 1)
				await new Promise((resolve) => setTimeout(resolve, 10));
			assert.equal(innerSignal.aborted, true);
			assert.deepEqual(settled, ['rejected']);
		},
	);
});
