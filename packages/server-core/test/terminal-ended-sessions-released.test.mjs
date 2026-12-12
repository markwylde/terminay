import assert from 'node:assert/strict';
import test from 'node:test';
import {
	TerminalActivityService,
	TerminalService,
	WorkspaceStore,
	createInitialWorkspace,
	createServerCoreComposition,
} from '../dist/index.js';

/**
 * An ended terminal does not hold a place forever (#730). Only running
 * terminals count toward the session limit, and a terminal whose panel is
 * closed is let go along with everything retained for it.
 */

const SERVER = 'ended-server';
const encoder = new TextEncoder();

function createPtyFactory() {
	const ptys = [];
	return {
		ptys,
		spawn() {
			const pty = {
				pid: 44_000 + ptys.length,
				dataListeners: new Set(),
				exitListeners: new Set(),
				write() {},
				resize() {},
				kill() {
					pty.exit(143);
				},
				onData(listener) {
					pty.dataListeners.add(listener);
					return () => pty.dataListeners.delete(listener);
				},
				onExit(listener) {
					pty.exitListeners.add(listener);
					return () => pty.exitListeners.delete(listener);
				},
				emit(text) {
					for (const listener of [...pty.dataListeners])
						listener(encoder.encode(text));
				},
				exit(exitCode) {
					for (const listener of [...pty.exitListeners])
						listener({ exitCode, signal: null });
				},
			};
			ptys.push(pty);
			return pty;
		},
	};
}

function workspaceWithProject() {
	const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
	const viewId = workspace.state.viewOrder[0];
	for (const projectId of ['project-a', 'project-b'])
		assert.equal(
			workspace.apply({
				commandId: projectId,
				command: {
					type: 'project.create',
					projectId,
					viewId,
					root: `/repo/${projectId}`,
					name: projectId,
				},
			}).ok,
			true,
		);
	return workspace;
}

function openPanel(workspace, sessionId, projectId = 'project-a') {
	assert.equal(
		workspace.apply({
			commandId: `panel-${sessionId}-${Math.random()}`,
			command: {
				type: 'terminal.createPanel',
				sessionId,
				projectId,
				panelId: `panel-${sessionId}`,
				cwd: '/repo',
				createdAt: 1,
			},
		}).ok,
		true,
	);
}

function closePanel(workspace, sessionId) {
	assert.equal(
		workspace.apply({
			commandId: `close-${sessionId}-${Math.random()}`,
			command: { type: 'panel.close', panelId: `panel-${sessionId}` },
		}).ok,
		true,
	);
}

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0));

function composeWith(workspace, extra = {}) {
	const ptyFactory = createPtyFactory();
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: SERVER,
		serverVersion: 'test',
		capabilities: ['workspace', 'terminal'],
		ptyFactory,
		workspace,
		...extra,
	});
	return { composition, ptyFactory };
}

const create = (service, projectId, sessionId) =>
	service.createSession({
		projectId,
		...(sessionId === undefined ? {} : { sessionId }),
		shellPath: '/bin/sh',
		cols: 80,
		rows: 24,
	});

// @covers server-runtime-and-protocol: Ended terminals do not count toward the session limit
test('a terminal opens after 256 others have opened and ended (#730)', async () => {
	const ptyFactory = createPtyFactory();
	const service = new TerminalService({ serverId: SERVER, ptyFactory });
	try {
		for (let index = 0; index < 256; index += 1) {
			await create(service, 'project-a');
			ptyFactory.ptys.at(-1).emit('bye\r\n');
			ptyFactory.ptys.at(-1).exit(0);
		}
		const next = await create(service, 'project-a');
		assert.equal(next.status, 'running');
	} finally {
		await service.shutdown();
	}
});

// @covers server-runtime-and-protocol: Ended terminals do not count toward the session limit
test('the session limit counts running terminals only', async () => {
	const ptyFactory = createPtyFactory();
	const service = new TerminalService({
		serverId: SERVER,
		ptyFactory,
		maxSessions: 2,
	});
	try {
		await create(service, 'project-a', 's1');
		await create(service, 'project-a', 's2');
		await assert.rejects(create(service, 'project-a', 's3'), {
			code: 'session_limit',
		});
		ptyFactory.ptys[0].exit(0);
		const third = await create(service, 'project-a', 's3');
		assert.equal(third.status, 'running');
		// The ended terminal is still shown, with its output, until it is let go.
		assert.equal(service.getSession('s1')?.status, 'exited');
	} finally {
		await service.shutdown();
	}
});

// @covers server-runtime-and-protocol: A terminal is let go when its panel closes
test('an ended terminal is let go once its panel is closed', async () => {
	const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
	const viewId = workspace.state.viewOrder[0];
	assert.equal(
		workspace.apply({
			commandId: 'p',
			command: {
				type: 'project.create',
				projectId: 'project-a',
				viewId,
				root: '/repo/a',
				name: 'a',
			},
		}).ok,
		true,
	);
	const ptyFactory = createPtyFactory();
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: SERVER,
		serverVersion: 'test',
		capabilities: ['workspace', 'terminal'],
		ptyFactory,
		workspace,
	});
	try {
		const handle = await create(composition.terminal, 'project-a', 's1');
		assert.equal(
			workspace.apply({
				commandId: 'panel',
				command: {
					type: 'terminal.createPanel',
					sessionId: 's1',
					projectId: 'project-a',
					panelId: 'panel-1',
					cwd: '/repo/a',
					createdAt: 1,
				},
			}).ok,
			true,
		);
		ptyFactory.ptys[0].emit('output\r\n');
		ptyFactory.ptys[0].exit(0);
		assert.equal(handle.status, 'exited');
		assert.equal(composition.terminal.getSession('s1')?.status, 'exited');
		assert.equal(
			workspace.apply({
				commandId: 'close',
				command: { type: 'panel.close', panelId: 'panel-1' },
			}).ok,
			true,
		);
		assert.equal(composition.terminal.getSession('s1'), undefined);
		assert.equal(composition.terminal.size, 0);
	} finally {
		await composition.shutdown();
	}
});

// @covers server-runtime-and-protocol: A terminal is let go when its panel closes
test('a running terminal whose panel is closed is let go when it ends', async () => {
	const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
	const viewId = workspace.state.viewOrder[0];
	assert.equal(
		workspace.apply({
			commandId: 'p',
			command: {
				type: 'project.create',
				projectId: 'project-a',
				viewId,
				root: '/repo/a',
				name: 'a',
			},
		}).ok,
		true,
	);
	const ptyFactory = createPtyFactory();
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: SERVER,
		serverVersion: 'test',
		capabilities: ['workspace', 'terminal'],
		ptyFactory,
		workspace,
	});
	try {
		await create(composition.terminal, 'project-a', 's1');
		assert.equal(
			workspace.apply({
				commandId: 'panel',
				command: {
					type: 'terminal.createPanel',
					sessionId: 's1',
					projectId: 'project-a',
					panelId: 'panel-1',
					cwd: '/repo/a',
					createdAt: 1,
				},
			}).ok,
			true,
		);
		assert.equal(
			workspace.apply({
				commandId: 'close',
				command: { type: 'panel.close', panelId: 'panel-1' },
			}).ok,
			true,
		);
		// Closing the panel through the store alone does not end the shell.
		assert.equal(composition.terminal.getSession('s1')?.status, 'running');
		ptyFactory.ptys[0].exit(0);
		// Exit observers can still read it while the exit is being handled.
		assert.equal(composition.terminal.getSession('s1')?.status, 'exited');
		await macrotask();
		assert.equal(composition.terminal.getSession('s1'), undefined);
	} finally {
		await composition.shutdown();
	}
});

test('terminals keep opening once the activity service has seen its limit of them end (#730)', async () => {
	const workspace = workspaceWithProject();
	const ptyFactory = createPtyFactory();
	const activity = new TerminalActivityService({
		serverId: SERVER,
		maxSessions: 2,
	});
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: SERVER,
		serverVersion: 'test',
		capabilities: ['workspace', 'terminal'],
		ptyFactory,
		workspace,
		activity,
	});
	try {
		for (const sessionId of ['s1', 's2', 's3', 's4']) {
			await create(composition.terminal, 'project-a', sessionId);
			openPanel(workspace, sessionId);
			ptyFactory.ptys.at(-1).exit(0);
			closePanel(workspace, sessionId);
		}
		assert.equal(composition.terminal.size, 0);
		// The activity service forgets them too, fence and all.
		assert.equal(activity.projectIdForSession('s1'), undefined);
		assert.equal(activity.snapshot().sessions.s1, undefined);
	} finally {
		await composition.shutdown();
	}
});

// @covers server-runtime-and-protocol: A terminal is let go when its panel closes
test('a running terminal given a panel again before it ends is kept', async () => {
	const workspace = workspaceWithProject();
	const { composition, ptyFactory } = composeWith(workspace);
	try {
		await create(composition.terminal, 'project-a', 's1');
		openPanel(workspace, 's1');
		closePanel(workspace, 's1');
		openPanel(workspace, 's1');
		ptyFactory.ptys[0].exit(0);
		await macrotask();
		assert.equal(composition.terminal.getSession('s1')?.status, 'exited');
	} finally {
		await composition.shutdown();
	}
});

test('closing a project lets its ended terminals go', async () => {
	const workspace = workspaceWithProject();
	const { composition, ptyFactory } = composeWith(workspace);
	try {
		await create(composition.terminal, 'project-a', 's1');
		openPanel(workspace, 's1');
		ptyFactory.ptys[0].exit(0);
		assert.equal(
			workspace.apply({
				commandId: 'close-project',
				command: { type: 'project.close', projectId: 'project-a' },
			}).ok,
			true,
		);
		assert.equal(composition.terminal.getSession('s1'), undefined);
	} finally {
		await composition.shutdown();
	}
});

test("moving an ended terminal's panel to another project keeps the terminal", async () => {
	const workspace = workspaceWithProject();
	const { composition, ptyFactory } = composeWith(workspace);
	try {
		await create(composition.terminal, 'project-a', 's1');
		openPanel(workspace, 's1');
		ptyFactory.ptys[0].emit('kept\r\n');
		ptyFactory.ptys[0].exit(0);
		assert.equal(
			workspace.apply({
				commandId: 'move',
				command: {
					type: 'panel.move',
					panelId: 'panel-s1',
					targetProjectId: 'project-b',
				},
			}).ok,
			true,
		);
		await macrotask();
		assert.equal(composition.terminal.getSession('s1')?.status, 'exited');
	} finally {
		await composition.shutdown();
	}
});

test('a released terminal can no longer be read, and its subscribers are closed', async () => {
	const ptyFactory = createPtyFactory();
	const service = new TerminalService({ serverId: SERVER, ptyFactory });
	const released = [];
	service.onRelease((identity) => released.push(identity.sessionId));
	try {
		await create(service, 'project-a', 's1');
		assert.equal(
			service.releaseSession('s1'),
			false,
			'a running terminal is not let go',
		);
		assert.equal(service.releaseSession('missing'), false);
		const events = [];
		const subscription = service.subscribe('s1', {
			onEvent: (event) => events.push(event.type),
		});
		ptyFactory.ptys[0].exit(0);
		assert.deepEqual(events, ['exit']);
		assert.equal(service.releaseSession('s1'), true);
		assert.equal(subscription.closed, true);
		assert.deepEqual(released, ['s1']);
		assert.throws(() => service.readRetainedOutput('s1', {}), {
			code: 'session_not_found',
		});
		assert.throws(() => service.subscribe('s1'), { code: 'session_not_found' });
	} finally {
		await service.shutdown();
	}
});

// @covers server-runtime-and-protocol: Ended terminals are bounded
test('the server keeps at most its session limit of ended terminals, oldest let go first', async () => {
	const ptyFactory = createPtyFactory();
	let now = 1_000;
	const service = new TerminalService({
		serverId: SERVER,
		ptyFactory,
		maxSessions: 2,
		now: () => now,
	});
	const released = [];
	service.onRelease((identity) => released.push(identity.sessionId));
	try {
		for (const sessionId of ['s1', 's2', 's3', 's4']) {
			await create(service, 'project-a', sessionId);
			now += 1;
			ptyFactory.ptys.at(-1).exit(0);
		}
		assert.deepEqual(released, ['s1', 's2']);
		assert.deepEqual(
			service.listSessions().map((session) => session.sessionId),
			['s3', 's4'],
		);
	} finally {
		await service.shutdown();
	}
});
