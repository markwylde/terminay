import assert from 'node:assert/strict';
import test from 'node:test';
import { createCompositionTerminalOpener } from '../dist/mcp/openTerminal.js';

const project = { id: 'project-a', name: 'Alpha', root: '/work/a' };

function harness({ spawnFails = false, panelFails = false } = {}) {
	const log = [];
	const workspace = {
		state: {
			revision: 1,
			projects: { 'project-a': project },
			terminalSessions: {},
			panels: {},
			folders: {},
		},
	};
	const composition = {
		terminalLaunchResolver: {
			resolve: async ({ identity, cols, rows }) => ({
				identity,
				cwd: '/work/a',
				shellPath: '/bin/zsh',
				cols,
				rows,
			}),
		},
		terminal: {
			allocateIdentity: (projectId) => ({
				serverId: 'server-a',
				projectId,
				sessionId: 'session-1',
			}),
			createResolvedSession: async (launch) => {
				log.push('spawn');
				if (spawnFails) throw new Error('spawn failed');
				const snapshot = {
					serverId: 'server-a',
					projectId: launch.identity.projectId,
					sessionId: 'session-1',
					cwd: launch.cwd,
					pid: 42,
					status: 'running',
					createdAt: 1,
				};
				return {
					sessionId: 'session-1',
					projectId: launch.identity.projectId,
					snapshot: () => snapshot,
				};
			},
			kill: async () => {
				log.push('kill');
			},
		},
		workspaceOperations: {
			applyHostCommand: () =>
				panelFails
					? { ok: false, conflict: { message: 'panel refused' } }
					: { ok: true },
		},
	};
	return { log, workspace, composition };
}

function recordingsWith(enabled, log, { throws = false, fails = false } = {}) {
	return {
		started: [],
		finalized: [],
		startIfEnabled(sessionId, metadata) {
			log.push('record');
			if (throws) throw new Error('disk full');
			if (fails)
				return {
					sessionId,
					recordingId: null,
					status: 'failed',
					bytesWritten: 0,
					eventCount: 0,
					startedAt: null,
					errorMessage: 'disk full',
				};
			if (!enabled)
				return {
					sessionId,
					recordingId: null,
					status: 'idle',
					bytesWritten: 0,
					eventCount: 0,
					startedAt: null,
					errorMessage: null,
				};
			this.started.push({ sessionId, metadata });
			return {
				sessionId,
				recordingId: 'rec-1',
				status: 'recording',
				bytesWritten: 0,
				eventCount: 0,
				startedAt: 'now',
				errorMessage: null,
			};
		},
		finalize(sessionId, _exitCode, _signal, lifecycle) {
			log.push('finalize');
			this.finalized.push({ sessionId, lifecycle });
		},
	};
}

// @covers recording: Host-created terminals follow the server recording setting
test('an MCP-opened terminal on a standalone server is recorded before it spawns when Record new terminals is on', async () => {
	const { log, workspace, composition } = harness();
	const recordings = recordingsWith(true, log);
	const open = createCompositionTerminalOpener({
		composition: () => composition,
		workspace,
		recordings,
	});
	const opened = await open('project-a');
	assert.equal(opened.id, 'session-1');
	assert.deepEqual(log, ['record', 'spawn']);
	assert.equal(recordings.started.length, 1);
	assert.deepEqual(recordings.started[0], {
		sessionId: 'session-1',
		metadata: {
			serverId: 'server-a',
			projectId: 'project-a',
			projectName: 'Alpha',
			projectRoot: '/work/a',
			cwd: '/work/a',
			shell: '/bin/zsh',
			cols: 80,
			rows: 24,
		},
	});
});

// @covers recording: Host-created terminals follow the server recording setting
test('an MCP-opened terminal on a standalone server is not recorded when Record new terminals is off', async () => {
	const { log, workspace, composition } = harness();
	const recordings = recordingsWith(false, log);
	await createCompositionTerminalOpener({
		composition: () => composition,
		workspace,
		recordings,
	})('project-a');
	assert.equal(recordings.started.length, 0);
	assert.deepEqual(recordings.finalized, []);
});

// @covers recording: Host-created terminals follow the server recording setting
test('a recording that cannot start never stops the MCP-opened terminal', async () => {
	const { log, workspace, composition } = harness();
	const recordings = recordingsWith(true, log, { throws: true });
	const opened = await createCompositionTerminalOpener({
		composition: () => composition,
		workspace,
		recordings,
	})('project-a');
	assert.equal(opened.status, 'running');
	assert.deepEqual(log, ['record', 'spawn']);
});

test('a terminal that fails to spawn finalizes its recording as failed', async () => {
	const { log, workspace, composition } = harness({ spawnFails: true });
	const recordings = recordingsWith(true, log);
	await assert.rejects(
		createCompositionTerminalOpener({
			composition: () => composition,
			workspace,
			recordings,
		})('project-a'),
		/spawn failed/,
	);
	assert.deepEqual(recordings.finalized, [
		{ sessionId: 'session-1', lifecycle: 'failed' },
	]);
});

test('a recording that never started is not finalized when the spawn fails', async () => {
	const { log, workspace, composition } = harness({ spawnFails: true });
	const recordings = recordingsWith(true, log, { fails: true });
	await assert.rejects(
		createCompositionTerminalOpener({
			composition: () => composition,
			workspace,
			recordings,
		})('project-a'),
		/spawn failed/,
	);
	assert.deepEqual(recordings.finalized, []);
});

test('a terminal whose panel cannot be registered finalizes its recording as failed before it is killed', async () => {
	const { log, workspace, composition } = harness({ panelFails: true });
	const recordings = recordingsWith(true, log);
	await assert.rejects(
		createCompositionTerminalOpener({
			composition: () => composition,
			workspace,
			recordings,
		})('project-a'),
		/panel refused/,
	);
	assert.deepEqual(log, ['record', 'spawn', 'finalize', 'kill']);
	assert.deepEqual(recordings.finalized, [
		{ sessionId: 'session-1', lifecycle: 'failed' },
	]);
});
