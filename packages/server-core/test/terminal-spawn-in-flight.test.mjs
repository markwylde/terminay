import assert from 'node:assert/strict';
import test from 'node:test';
import { TerminalService, TerminalServiceError } from '../dist/index.js';

/**
 * A terminal that is still spawning holds its place (#735). Shutdown ends a
 * process whose spawn was in flight when it ran, and creates that overlap one
 * another cannot exceed the session limit or share a session id.
 */

const SERVER = 'spawn-in-flight';

/** A PTY factory whose spawns resolve only when the test releases them. */
function deferredPtyFactory() {
	const pending = [];
	const ptys = [];
	const factory = {
		spawn(options) {
			return new Promise((resolve) => {
				pending.push(() => {
					const pty = {
						options,
						pid: 51_000 + ptys.length,
						killed: false,
						disposed: false,
						exitListeners: new Set(),
						write() {},
						resize() {},
						kill() {
							pty.killed = true;
							for (const listener of [...pty.exitListeners])
								listener({ exitCode: 143, signal: 15 });
						},
						dispose() {
							pty.disposed = true;
						},
						onData() {
							return () => {};
						},
						onExit(listener) {
							pty.exitListeners.add(listener);
							return () => pty.exitListeners.delete(listener);
						},
					};
					ptys.push(pty);
					resolve(pty);
				});
			});
		},
	};
	return {
		factory,
		ptys,
		get waiting() {
			return pending.length;
		},
		releaseAll() {
			for (const release of pending.splice(0)) release();
		},
	};
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

const resolvedLaunch = (service, sessionId) => ({
	identity: service.allocateIdentity('project-a', sessionId),
	createdAt: 1,
	workspaceRevision: 1,
	settingsRevision: 1,
	profile: {
		id: 'system',
		revision: 1,
		name: 'System',
		targetSummary: '/bin/sh',
	},
	shellPath: '/bin/sh',
	args: [],
	cwd: '/',
	env: {},
	cols: 80,
	rows: 24,
});

function service(pty, limits = {}) {
	return new TerminalService({
		serverId: SERVER,
		ptyFactory: pty.factory,
		...limits,
	});
}

function isServiceError(code) {
	return (error) => {
		assert.ok(error instanceof TerminalServiceError, String(error));
		assert.equal(error.code, code);
		return true;
	};
}

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('a resolved spawn still in flight when shutdown runs is killed when it lands', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	creating.catch(() => {});
	await tick();
	assert.equal(pty.waiting, 1);

	const stopping = terminals.shutdown();
	pty.releaseAll();
	await stopping;

	assert.equal(pty.ptys.length, 1);
	assert.equal(
		pty.ptys[0].killed,
		true,
		'the PTY that landed after shutdown is still running',
	);
	assert.equal(pty.ptys[0].disposed, true);
	const [outcome] = await Promise.allSettled([creating]);
	assert.equal(outcome.status, 'rejected');
	isServiceError('service_shutdown')(outcome.reason);
	assert.equal(terminals.listSessions().length, 0);
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('a spawn still in flight when shutdown runs is killed when it lands', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createSession({
		projectId: 'project-a',
		sessionId: 's1',
		shellPath: '/bin/sh',
		cols: 80,
		rows: 24,
	});
	creating.catch(() => {});
	await tick();
	assert.equal(pty.waiting, 1);

	const stopping = terminals.shutdown();
	pty.releaseAll();
	await stopping;

	assert.equal(pty.ptys.length, 1);
	assert.equal(
		pty.ptys[0].killed,
		true,
		'the PTY that landed after shutdown is still running',
	);
	await assert.rejects(creating, isServiceError('service_shutdown'));
});

// @covers server-runtime-and-protocol: A terminal still starting holds its place
test('creates that overlap cannot pass the session limit together', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty, { maxSessions: 1 });
	const first = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	const second = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's2'),
	);
	const outcomes = Promise.allSettled([first, second]);
	await tick();
	pty.releaseAll();
	const [a, b] = await outcomes;

	assert.equal(a.status, 'fulfilled');
	assert.equal(b.status, 'rejected');
	assert.equal(b.reason.code, 'session_limit');
	assert.equal(
		pty.ptys.length,
		1,
		'more PTYs were spawned than the limit allows',
	);
	assert.equal(terminals.listSessions().length, 1);
	await terminals.shutdown();
});

// @covers server-runtime-and-protocol: A terminal still starting holds its place
test('creates that overlap cannot claim the same session id', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const first = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	const second = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	const outcomes = Promise.allSettled([first, second]);
	await tick();
	pty.releaseAll();
	const [a, b] = await outcomes;

	assert.equal(a.status, 'fulfilled');
	assert.equal(b.status, 'rejected');
	assert.equal(b.reason.code, 'session_exists');
	assert.equal(
		pty.ptys.length,
		1,
		'a second PTY was spawned for a session id in use',
	);
	await terminals.shutdown();
});

// @covers server-runtime-and-protocol: A terminal still starting holds its place
test('a resolved spawn that fails releases its reserved place', async () => {
	let fail = true;
	const pty = deferredPtyFactory();
	const factory = {
		spawn(options) {
			if (fail) return Promise.reject(new Error('no pty'));
			return pty.factory.spawn(options);
		},
	};
	const terminals = new TerminalService({
		serverId: SERVER,
		ptyFactory: factory,
		maxSessions: 1,
	});
	await assert.rejects(
		terminals.createResolvedSession(resolvedLaunch(terminals, 's1')),
		isServiceError('spawn_failed'),
	);
	fail = false;
	const again = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	await tick();
	pty.releaseAll();
	await again;
	assert.equal(terminals.listSessions().length, 1);
	await terminals.shutdown();
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('shutdown waits only a bounded time, and a spawn landing later is still killed', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	creating.catch(() => {});
	await tick();

	await terminals.shutdown({ spawnWaitMs: 5 });
	assert.equal(pty.ptys.length, 0, 'the spawn has not landed yet');
	pty.releaseAll();
	await assert.rejects(creating, isServiceError('service_shutdown'));
	assert.equal(pty.ptys[0].killed, true);
	assert.equal(terminals.listSessions().length, 0);
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('an ending shutdown kills running terminals without waiting for spawns first', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const running = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	await tick();
	pty.releaseAll();
	await running;
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's2'),
	);
	creating.catch(() => {});
	await tick();

	const stopping = terminals.shutdown({ spawnWaitMs: 60_000 });
	await tick();
	assert.equal(
		pty.ptys[0].killed,
		true,
		'running terminal waited for the spawn',
	);
	pty.releaseAll();
	await stopping;
	assert.equal(pty.ptys[1].killed, true);
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('a detaching shutdown does not wait, and a spawn landing after it is killed', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const running = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	await tick();
	pty.releaseAll();
	await running;
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's2'),
	);
	creating.catch(() => {});
	await tick();

	await terminals.shutdown({ detach: true, spawnWaitMs: 60_000 });
	assert.equal(
		pty.ptys[0].killed,
		false,
		'a detached running terminal is let go, not killed',
	);
	pty.releaseAll();
	await assert.rejects(creating, isServiceError('service_shutdown'));
	assert.equal(
		pty.ptys[1].killed,
		true,
		'a terminal that failed to open was left to the holder',
	);
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('ending terminals and then detaching still kills a spawn landing after both', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	creating.catch(() => {});
	await tick();

	await terminals.shutdown({ spawnWaitMs: 5 });
	await terminals.shutdown({ detach: true });
	pty.releaseAll();
	await assert.rejects(creating, isServiceError('service_shutdown'));
	assert.equal(pty.ptys[0].killed, true);
});

function heldProcess() {
	return {
		pid: 61_000,
		write() {},
		resize() {},
		kill() {},
		onData() {
			return () => {};
		},
		onExit() {
			return () => {};
		},
	};
}

// @covers server-runtime-and-protocol: A terminal still starting holds its place
test('adopting a session cannot take the place or id of one still starting', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty, { maxSessions: 1 });
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	await tick();
	const adopt = (sessionId) =>
		terminals.adoptSession({
			identity: terminals.allocateIdentity('project-a', sessionId),
			cwd: '/',
			createdAt: 1,
			cols: 80,
			rows: 24,
			process: heldProcess(),
			outputPosition: 0,
		});
	assert.throws(() => adopt('s1'), isServiceError('session_exists'));
	assert.throws(() => adopt('s2'), isServiceError('session_limit'));
	pty.releaseAll();
	await creating;
	await terminals.shutdown();
});

// @covers server-runtime-and-protocol: A terminal still starting holds its place
test('restoring an ended session cannot take the id of one still starting', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createResolvedSession(
		resolvedLaunch(terminals, 's1'),
	);
	await tick();
	assert.throws(
		() =>
			terminals.restoreEndedSession({
				identity: terminals.allocateIdentity('project-a', 's1'),
				cwd: '/',
				createdAt: 1,
				cols: 80,
				rows: 24,
				status: 'exited',
				exitCode: 0,
				endedAt: 2,
				outputPosition: 0,
				bytes: new Uint8Array(),
			}),
		isServiceError('session_exists'),
	);
	pty.releaseAll();
	await creating;
	await terminals.shutdown();
});

test('a terminal closed while it starts keeps its ended handle and ends its process', async () => {
	const pty = deferredPtyFactory();
	const terminals = service(pty);
	const creating = terminals.createSession({
		projectId: 'project-a',
		sessionId: 's1',
		shellPath: '/bin/sh',
		cols: 80,
		rows: 24,
	});
	await tick();
	await terminals.kill('s1');
	pty.releaseAll();
	const handle = await creating;
	assert.equal(pty.ptys[0].killed, true);
	assert.notEqual(handle.snapshot().status, 'running');
	await terminals.shutdown();
});

test('a spawn still in flight at a detaching shutdown releases what was prepared for it', async () => {
	const pty = deferredPtyFactory();
	const exited = [];
	const released = [];
	const terminals = new TerminalService({
		serverId: SERVER,
		ptyFactory: pty.factory,
		sessionLifecycle: {
			prepareTerminalSession: () => undefined,
			terminalExited: (identity) => exited.push(identity.sessionId),
		},
	});
	terminals.onRelease((identity) => released.push(identity.sessionId));
	const creating = terminals.createSession({
		projectId: 'project-a',
		sessionId: 's1',
		shellPath: '/bin/sh',
		cols: 80,
		rows: 24,
	});
	creating.catch(() => {});
	await tick();
	await terminals.shutdown({ detach: true });
	pty.releaseAll();
	await assert.rejects(creating, isServiceError('service_shutdown'));
	assert.equal(pty.ptys[0].killed, true);
	assert.deepEqual(exited, ['s1']);
	assert.deepEqual(released, ['s1']);
});

// @covers server-runtime-and-protocol: Shutdown ends a terminal that is still starting
test('a spawn that fails after shutdown began rejects with service_shutdown', async () => {
	let reject;
	const terminals = new TerminalService({
		serverId: SERVER,
		ptyFactory: {
			spawn: () =>
				new Promise((_, rejectSpawn) => {
					reject = rejectSpawn;
				}),
		},
	});
	const creating = terminals.createSession({
		projectId: 'project-a',
		sessionId: 's1',
		shellPath: '/bin/sh',
		cols: 80,
		rows: 24,
	});
	creating.catch(() => {});
	await tick();
	const stopping = terminals.shutdown({ spawnWaitMs: 60_000 });
	reject(new Error('no pty'));
	await stopping;
	await assert.rejects(creating, isServiceError('service_shutdown'));
});
