import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
	chmod,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	readiness,
	spawnStandaloneServer,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';

// The helper every standalone-server test starts its server through
// (issue #786), checked against a stand-in server so each guarantee is quick
// and does not depend on the real server's behaviour.
const entry = 'test/fixtures/stand-in-server.mjs';
const posix = process.platform !== 'win32';

function alive(pid) {
	// A zombie has ended: in a container whose init does not reap orphans it
	// stays listed, and signal 0 still reaches it.
	if (process.platform === 'linux') {
		const state = existsSync(`/proc/${pid}/stat`)
			? readFileSync(`/proc/${pid}/stat`, 'utf8')
			: '';
		if (state === '' || /^\d+ \(.*\) Z /su.test(state)) return false;
	}
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error.code === 'EPERM';
	}
}

async function gone(pid, ms = 5_000) {
	const deadline = Date.now() + ms;
	while (alive(pid) && Date.now() < deadline)
		await new Promise((resolve) => setTimeout(resolve, 50));
	return !alive(pid);
}

const tempRoot = () => mkdtemp(join(tmpdir(), 'terminay-helper-'));

// @covers pull-request-ci: Standalone-server tests leave nothing running
test('a server inherits no TERMINAY_* setting and keeps no terminals by default', async (t) => {
	const root = await tempRoot();
	const saved = {
		TERMINAY_HEALTH_PORT: process.env.TERMINAY_HEALTH_PORT,
		TERMINAY_CONTROL_SOCKET: process.env.TERMINAY_CONTROL_SOCKET,
	};
	process.env.TERMINAY_HEALTH_PORT = '8444';
	process.env.TERMINAY_CONTROL_SOCKET = '/somewhere/else.sock';
	t.after(() => {
		for (const [name, value] of Object.entries(saved))
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
	});
	const { ready } = await startStandaloneServer(t, {
		root,
		args: [],
		entry,
		passphrase: null,
		env: { TERMINAY_CONTROL_SOCKET: '/the/test/own.sock' },
	});
	assert.equal(ready.env.TERMINAY_HEALTH_PORT, undefined);
	assert.equal(ready.env.TERMINAY_CONTROL_SOCKET, '/the/test/own.sock');
	assert.equal(ready.env.TERMINAY_SESSION_HOLDER, '0');
	assert.equal(ready.env.HOME, root);
});

test('stop ends a server that ignores SIGTERM, and what it left in its group', {
	skip: !posix,
}, async (t) => {
	const root = await tempRoot();
	const server = await startStandaloneServer(t, {
		root,
		args: [],
		entry,
		passphrase: null,
		stopGraceMs: 500,
		env: { STAND_IN_MODE: 'ignore-term' },
	});
	await server.stop();
	assert.ok(await gone(server.ready.pid), 'the server is gone');
	assert.ok(await gone(server.ready.grandchild), 'its child is gone');
});

test('a server that exits cleanly still takes its group with it', {
	skip: !posix,
}, async (t) => {
	const root = await tempRoot();
	const server = await startStandaloneServer(t, {
		root,
		args: [],
		entry,
		passphrase: null,
	});
	await server.stop();
	assert.ok(
		await gone(server.ready.grandchild),
		'the child it left behind is gone',
	);
});

test('a server that exits before readiness fails with its stderr, and its root is removed after the test', async (t) => {
	const root = await tempRoot();
	await t.test('the failing start', async (t) => {
		await assert.rejects(
			startStandaloneServer(t, {
				root,
				args: [],
				entry,
				passphrase: null,
				env: { STAND_IN_MODE: 'exit-early' },
			}),
			/CLI exited \(3\) before readiness: stand-in: refused to start/u,
		);
	});
	assert.equal(existsSync(root), false);
});

test('stop keeps the root, so a test can restart on the same data', async (t) => {
	const root = await tempRoot();
	const first = await startStandaloneServer(t, {
		root,
		args: [],
		entry,
		passphrase: null,
	});
	await writeFile(join(root, 'kept'), 'yes');
	await first.stop();
	assert.equal(await readFile(join(root, 'kept'), 'utf8'), 'yes');
	const second = await startStandaloneServer(t, {
		root,
		args: [],
		entry,
		passphrase: null,
	});
	assert.notEqual(second.ready.pid, first.ready.pid);
});

test('a root with a read-only directory in it is still removed after the test', {
	skip: !posix,
}, async (t) => {
	const root = await tempRoot();
	await t.test('a test that leaves a directory read-only', async (t) => {
		await startStandaloneServer(t, { root, args: [], entry, passphrase: null });
		const locked = join(root, 'data', 'locked');
		await mkdir(locked, { recursive: true });
		await writeFile(join(locked, 'file'), 'x');
		await chmod(join(root, 'data'), 0o500);
		await chmod(locked, 0o500);
	});
	assert.equal(existsSync(root), false);
});

test('a server that never prints readiness fails with its stderr, and is ended after the test', async (t) => {
	const root = await tempRoot();
	let pid;
	await t.test('the silent start', async (t) => {
		const server = spawnStandaloneServer(t, {
			root,
			args: [],
			entry,
			passphrase: null,
			env: { STAND_IN_MODE: 'silent' },
		});
		pid = server.child.pid;
		await assert.rejects(
			readiness(server, { timeoutMs: 1_000 }),
			/CLI printed nothing for 1000 ms before readiness: stand-in: staying quiet/u,
		);
	});
	assert.ok(await gone(pid), 'the server is gone');
	assert.equal(existsSync(root), false);
});

test('a server started without a test is stopped by its caller and the root stays', async () => {
	const root = await tempRoot();
	const server = await startStandaloneServer(undefined, {
		root,
		args: [],
		entry,
		passphrase: null,
	});
	await server.stop();
	assert.ok(await gone(server.ready.pid), 'the server is gone');
	assert.equal(existsSync(root), true, 'the caller removes its own root');
	await rm(root, { recursive: true, force: true });
});
