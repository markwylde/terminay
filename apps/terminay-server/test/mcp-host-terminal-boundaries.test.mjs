import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	DEFAULT_MCP_PERMISSIONS,
	McpApprovalService,
	TerminalInputSourceAdapter,
	TerminalPresentationCheckpointAuthority,
	TerminalService,
} from '@terminay/server-core';
import { createMcpHost } from '../dist/index.js';

/**
 * How the host's own terminal tools address and write to terminals, over its
 * real control socket: a terminal is addressed by its handle and never by a
 * name, a terminal with no activity record is still listed, and a write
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
async function serverWith(sessions, { desktop = false, policies } = {}) {
	const pty = ptyFactory();
	const ids = sessions.map(([id]) => id);
	const terminal = new TerminalService({
		serverId: SERVER,
		ptyFactory: pty,
		generateSessionId: () => ids.shift(),
		presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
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
			mcpApprovals: new McpApprovalService(
				policies === undefined ? {} : { policies },
			),
			appWindows: { endAll() {}, takeModelContext: () => undefined },
		},
		workspace: {
			state: {
				serverId: SERVER,
				revision: 1,
				projects: Object.fromEntries(
					projectIds.map((id) => [id, {
						id, serverId: SERVER, name: id,
						panelIds: Object.values(panels).filter((panel) => panel.projectId === id).map((panel) => panel.id),
					}]),
				),
				terminalSessions: Object.fromEntries(
					sessions.map(([sessionId, projectId]) => [
						sessionId,
						{ id: sessionId, projectId, createdAt: 12345 },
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
test('a display name never identifies a terminal, shared or not', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['twin-0', 'project-a', 'Build'],
			['twin-1', 'project-a', 'Build'],
			['solo', 'project-a', 'Solo'],
		],
		async ({ call, processes, accepted }) => {
			for (const terminal of ['Build', 'Solo'])
				for (const op of ['get_terminal_status', 'read_terminal', 'write_terminal']) {
					const response = await call(op, { terminal, text: 'echo no' });
					assert.equal(response.ok, false, op);
					assert.equal(response.error.code, 'terminal_not_found', op);
					assert.equal('candidates' in response.error, false, op);
				}
			// No terminal was chosen, so nothing was typed anywhere.
			assert.equal(accepted.length, 0);
			for (const process of Object.values(processes))
				assert.deepEqual(process.writes, []);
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

test('the bound host lists a terminal chat reference only for a reachable workspace tab', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Build'],
			['detached', 'project-a', null],
			['orphan', 'project-a', 'Build'],
			['other', 'project-b', 'Build'],
		],
		async ({ call, server }) => {
			const project = server.workspace.state.projects['project-a'];
			project.panelIds = project.panelIds.filter((id) => id !== 'panel-orphan');
			const listed = await call('list_terminals');
			assert.equal(listed.ok, true);
			const rows = Object.fromEntries(listed.result.terminals.map((row) => [row.terminal, row]));
			assert.equal(rows.caller.chat_reference, '<terminal id="caller@12345"/>');
			assert.equal(rows.detached.chat_reference, undefined);
			assert.equal(rows.orphan.chat_reference, undefined);
			assert.equal(rows.other, undefined);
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
			processes.sibling.emitData('\u001b[?2004h');
			const body = '\u001b[200~line one\nline two\u001b[201~';
			const written = await call('write_terminal', {
				terminal: 'sibling',
				text: 'line one\nline two',
				keys: ['Left'],
				submit: true,
			});
			assert.equal(written.ok, true, JSON.stringify(written));
			assert.deepEqual(written.result, {
				terminal: 'sibling',
				bytes: Buffer.byteLength(`${body}\u001b[D\r`),
				submitted: true,
			});
			assert.deepEqual(processes.sibling.writes, [body, '\u001b[D', '\r']);
			// Each write was accepted by the server's input boundary, in order,
			// for the exact session, as non-interactive input.
			assert.deepEqual(
				accepted.map((event) => [
					event.identity.sessionId,
					event.source,
					Buffer.from(event.data).toString('utf8'),
				]),
				[
					['sibling', 'remote', body],
					['sibling', 'remote', '\u001b[D'],
					['sibling', 'remote', '\r'],
				],
			);

			processes.sibling.emitExit();
			const afterExit = await call('write_terminal', {
				terminal: 'sibling',
				text: 'ls',
				submit: true,
			});
			assert.equal(afterExit.ok, false);
			assert.equal(afterExit.error.code, 'terminal_not_found');
			assert.deepEqual(processes.sibling.writes, [body, '\u001b[D', '\r']);
			assert.equal(accepted.length, 3);

			assert.equal(host.capabilities.revoke(env.TERMINAY_CONTROL_TOKEN), true);
			const afterRevoke = await call('write_terminal', {
				terminal: 'caller',
				text: 'ls',
				submit: true,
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
	const output = 'hello\r\n\u001b[?2004h';
	const observe = async (desktop) => {
		let observed;
		await withHost(
			sessions,
			async ({ call, processes }) => {
				processes.sibling.emitData(output);
				const written = await call('write_terminal', {
					terminal: 'sibling',
					text: 'x',
					submit: true,
				});
				assert.equal(written.ok, true, JSON.stringify(written));
				assert.deepEqual(processes.sibling.writes, ['\u001b[200~x\u001b[201~', '\r']);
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
		assert.equal(host.status.output_position, Buffer.byteLength(output), 'output_position counts PTY bytes');
	}
	assert.deepEqual(desktop.listed.map(common), standalone.listed.map(common));
	assert.deepEqual(common(desktop.status), common(standalone.status));
	// The listing and the status agree on what the common fields mean.
	assert.deepEqual(
		common(standalone.listed.find((row) => row.terminal === 'sibling')),
		common(standalone.status),
	);
});

// @covers mcp-server: Presentation search results
test('search finds an old retained visual row at every result budget that fits it (#1515)', async () => {
	await withHost(
		[['caller', 'project-a', 'Caller']],
		async ({ call, processes }) => {
			const query = 'early build error';
			const rows = Array.from({ length: 1_000 }, (_, index) =>
				`row ${String(index).padStart(4, '0')} ${index === 100 ? query : ''}`.padEnd(
					76,
					'.',
				),
			);
			for (let index = 0; index < rows.length; index += 100)
				processes.caller.emitData(
					`${rows.slice(index, index + 100).join('\r\n')}\r\n`,
				);

			const params = { terminal: 'caller', query };
			const read = await call('read_terminal', {
				terminal: 'caller',
				format: 'text',
				max_bytes: 64 * 1024,
			});
			assert.equal(read.ok, true, JSON.stringify(read));
			assert.equal(read.result.presentation_truncated, true);
			assert.ok(read.result.output.includes(rows.at(-1)));
			assert.ok(!read.result.output.includes(query));

			for (const max_bytes of [undefined, 200, 64 * 1024]) {
				const search = await call('search_terminal', { ...params, max_bytes });
				assert.equal(search.ok, true, JSON.stringify(search));
				assert.deepEqual(
					search.result.matches.map(({ row, text }) => ({ row, text })),
					[{ row: 100, text: rows[100] }],
					`retained match with max_bytes=${max_bytes ?? 'default'}`,
				);
				assert.equal(search.result.presentation_truncated, false);
				assert.equal(search.result.matches_truncated, false);
				assert.equal(search.result.output_position, read.result.output_position);
				assert.deepEqual(search.result.dimensions, read.result.dimensions);
				assert.ok(
					Buffer.byteLength(JSON.stringify(search.result.matches)) <=
						(max_bytes ?? 16 * 1024),
				);
				assert.deepEqual(
					search.result.matches[0].before,
					max_bytes === 200 ? [] : rows.slice(98, 100),
				);
				assert.deepEqual(
					search.result.matches[0].after,
					max_bytes === 200 ? [] : rows.slice(101, 103),
				);
			}

			processes.caller.emitData(query);
			for (const [limits, expectedTexts] of [
				[{ max_bytes: 240 }, [rows[100], query]],
				[{ max_bytes: 150 }, [rows[100]]],
				[{ max_bytes: 100 }, []],
				[{ max_matches: 1 }, [rows[100]]],
			]) {
				const search = await call('search_terminal', { ...params, ...limits });
				assert.equal(search.ok, true, JSON.stringify(search));
				assert.deepEqual(
					search.result.matches.map(({ text }) => text),
					expectedTexts,
				);
				assert.equal(search.result.matches_truncated, expectedTexts.length < 2);
				assert.equal(search.result.presentation_truncated, false);
				assert.ok(
					Buffer.byteLength(JSON.stringify(search.result.matches)) <=
						(limits.max_bytes ?? 16 * 1024),
				);
			}
		},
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
			const served = await call('get_terminal_status', { terminal: 'sibling' });
			assert.equal(served.ok, true, JSON.stringify(served));
			for (const terminal of ['Build server', 'build server', 'Build', 'Build server ', 'sibling-1', 'Sibling', 'Deploy', 'other']) {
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

const ASK_TERMINALS = {
	policies: { ...DEFAULT_MCP_PERMISSIONS, terminalsManage: 'ask' },
};

/** Start a call and wait until it either raises a prompt or is answered. */
async function prompted(call, approvals, op, params) {
	let answered;
	const response = call(op, params).then((value) => {
		answered = value;
		return value;
	});
	for (let i = 0; i < 300; i += 1) {
		if (answered !== undefined || approvals.list().length > 0) break;
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	const [pending] = approvals.list();
	assert.ok(pending !== undefined || answered !== undefined, 'the call stalled');
	return { response, pending };
}

// @covers mcp-server: Terminal names over MCP
test('titles swapped while a prompt is open cannot redirect a command (#1517)', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['first', 'project-a', 'Deploy box'],
			['second', 'project-a', 'Scratch'],
		],
		async ({ call, server, processes }) => {
			const approvals = server.composition.mcpApprovals;
			const { panels } = server.workspace.state;
			const { response, pending } = await prompted(call, approvals, 'run_command', {
				terminal: 'Deploy box',
				command: 'make deploy',
			});
			if (pending !== undefined) {
				panels['panel-first'].title = 'Scratch';
				panels['panel-second'].title = 'Deploy box';
				approvals.decide(pending.id, 'once');
			}
			const settled = await response;
			assert.deepEqual(processes.second.writes, [], 'typed into the other terminal');
			assert.deepEqual(processes.first.writes, []);
			assert.equal(settled.error?.code, 'terminal_not_found');
			assert.equal(pending, undefined, 'nobody is asked about a display name');
		},
		ASK_TERMINALS,
	);
});

// @covers mcp-server: Names are not identities
test("a terminal titled with another terminal's handle never makes it ambiguous (#1517)", async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['first', 'project-a', 'One'],
			['second', 'project-a', 'first'],
		],
		async ({ call }) => {
			const response = await call('get_terminal_status', { terminal: 'first' });
			assert.equal(response.ok, true, JSON.stringify(response));
			assert.equal(response.result.terminal, 'first');
		},
	);
});

// @covers mcp-permissions: Approval binds the exact request
test('an approved command stays with its handle, and fails if that terminal ended', async () => {
	await withHost(
		[
			['caller', 'project-a', 'Caller'],
			['first', 'project-a', 'Deploy box'],
			['second', 'project-a', 'Scratch'],
		],
		async ({ call, server, processes }) => {
			const approvals = server.composition.mcpApprovals;
			const { panels } = server.workspace.state;
			const params = { terminal: 'first', command: 'make deploy' };

			const swapped = await prompted(call, approvals, 'run_command', params);
			panels['panel-first'].title = 'Scratch';
			panels['panel-second'].title = 'first';
			approvals.decide(swapped.pending.id, 'once');
			const ran = await swapped.response;
			assert.equal(ran.ok, true, JSON.stringify(ran));
			assert.deepEqual(processes.first.writes, ['make deploy', '\r']);
			assert.deepEqual(processes.second.writes, []);

			const ended = await prompted(call, approvals, 'run_command', params);
			processes.first.emitExit();
			approvals.decide(ended.pending.id, 'once');
			const refused = await ended.response;
			assert.equal(refused.error?.code, 'terminal_not_found');
			assert.deepEqual(processes.first.writes, ['make deploy', '\r']);
			assert.deepEqual(processes.second.writes, []);
		},
		ASK_TERMINALS,
	);
});

// @covers mcp-permissions: Never Allow refusal
test('Never Allow refuses a display name without saying whether it names a terminal', async () => {
	await withHost(
		[['caller', 'project-a', 'Caller']],
		async ({ call, accepted }) => {
			const response = await call('run_command', { terminal: 'Caller', command: 'ls' });
			assert.equal(response.error?.code, 'permission_denied');
			assert.equal(accepted.length, 0);
		},
		{ policies: { ...DEFAULT_MCP_PERMISSIONS, terminalsManage: 'deny' } },
	);
});
