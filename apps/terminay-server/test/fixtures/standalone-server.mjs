import { spawn } from 'node:child_process';
import { chmodSync, lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Starting a standalone server for a test, so that nothing it starts outlives
 * the test.
 *
 * Issue #786: a test whose cleanup never ran — a `finally` after an `await`
 * that --test-timeout abandoned, then --test-force-exit — left its server
 * running for good, reparented to init. The server desktop's holder is built
 * to outlive its server and ends its desktop only once its directory is gone,
 * so the display server and a whole XFCE session stayed too. Enough of them
 * exhausted the account's inotify instances and broke every later run.
 *
 * Every server started here leads its own process group. After the test, and
 * when this process exits or is signalled, every group still running is
 * killed and every root is removed; removing a root is what ends a desktop
 * holder started under it. A reaper process outside this process's group does
 * the same if this process dies without running any of that, SIGKILL
 * included.
 */

const serverRoot = new URL('../../', import.meta.url);
const STOP_GRACE_MS = 10_000;
const ENTRY = 'dist/cli.js';
const posix = process.platform !== 'win32';

/** Servers whose process group may still hold processes. */
const running = new Set();
/** Temporary roots to remove when this process ends. */
const roots = new Set();

function killGroup(server, signal) {
	// Once the server has exited and its group has been killed, the group id
	// may be reused by an unrelated process: never signal it again.
	if (server.reaped) return;
	try {
		// Windows has no process groups: end the server itself.
		if (posix) process.kill(-server.child.pid, signal);
		else server.child.kill(signal);
	} catch {
		/* the group is already empty */
	}
}

/** Make every directory under `path` writable again, so a test that made one
 * read-only and never restored it cannot keep its root from being removed. */
function makeWritable(path) {
	let stat;
	try {
		stat = lstatSync(path);
	} catch {
		return;
	}
	if (!stat.isDirectory()) return;
	try {
		chmodSync(path, 0o700);
	} catch {
		/* not ours to change */
	}
	let entries = [];
	try {
		entries = readdirSync(path);
	} catch {
		return;
	}
	for (const entry of entries) makeWritable(join(path, entry));
}

/** Remove a test root, synchronously, whatever a test did to it. A desktop
 * session that is still ending may write into it meanwhile; the retries give
 * it the time it needs. */
function removeRootNow(root) {
	try {
		rmSync(root, {
			recursive: true,
			force: true,
			maxRetries: 5,
			retryDelay: 200,
		});
	} catch {
		makeWritable(root);
		rmSync(root, {
			recursive: true,
			force: true,
			maxRetries: 5,
			retryDelay: 200,
		});
	}
	roots.delete(root);
	tellReaper({ remove: 'root', path: root });
}

let reaper;
/** Tell the reaper, if this platform has one, what is live. */
function tellReaper(message) {
	if (reaper === undefined || reaper.stdin.destroyed) return;
	reaper.stdin.write(`${JSON.stringify(message)}\n`);
}

/** End everything, synchronously: the process is about to end. */
function endAll() {
	for (const server of running) killGroup(server, 'SIGKILL');
	running.clear();
	for (const root of roots) {
		try {
			removeRootNow(root);
		} catch {
			/* nothing more can be done as the process ends */
		}
	}
}

let hooked = false;
function hookProcessEnd() {
	if (hooked) return;
	hooked = true;
	// --test-force-exit ends the process with process.exit(), which runs this
	// even when a timed-out test's own cleanup never will.
	process.once('exit', endAll);
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
		process.once(signal, () => {
			endAll();
			// Then end as the signal would have.
			process.kill(process.pid, signal);
		});
	if (posix) {
		// Nothing in this process runs when it is killed outright, or when its
		// whole process group is (`timeout -k`, a cancelled CI job). The reaper
		// is in a group of its own and learns of it when its stdin ends.
		reaper = spawn(
			process.execPath,
			[fileURLToPath(new URL('./reaper.mjs', import.meta.url))],
			{ detached: true, stdio: ['pipe', 'ignore', 'ignore'] },
		);
		reaper.unref();
		reaper.stdin.unref?.();
		reaper.stdin.on('error', () => undefined);
	}
}

function trackRoot(root) {
	hookProcessEnd();
	if (roots.has(root)) return;
	roots.add(root);
	tellReaper({ add: 'root', path: root });
}

/** Stop every server running on `root`, then remove it. */
async function stopAndRemove(root) {
	for (const server of [...running])
		if (server.root === root) await server.stop();
	if (roots.has(root)) removeRootNow(root);
}

/** Remove `root` after test `t` and, whatever happens, when this process
 * ends. Call it right after creating a root that a server will use later, so
 * the root is removed even if setup fails before the server starts. */
export function removeRootAfter(t, root) {
	trackRoot(root);
	t?.after(() => stopAndRemove(root));
}

/** The environment a test server inherits: this process's, without the
 * settings of any Terminay Server the tests themselves run under, which would
 * point the test server at that server's ports, sockets and data. */
function inheritedEnv() {
	return Object.fromEntries(
		Object.entries(process.env).filter(
			([name]) => !name.startsWith('TERMINAY_'),
		),
	);
}

/** The arguments most tests start a server with: `start`, loopback HTTP on a
 * free port, nothing exposed, the vault unlocked from descriptor 3. */
export function standaloneStartArgs({
	serverId,
	root,
	dataRoot = join(root, 'data'),
	projectRoot = root,
}) {
	return [
		'start',
		'--server-id',
		serverId,
		'--data-root',
		dataRoot,
		'--project-root',
		projectRoot,
		'--http-host',
		'127.0.0.1',
		'--http-port',
		'0',
		'--remote-origin',
		'http://127.0.0.1:9123',
		'--expose',
		'off',
		'--vault-unlock-fd',
		'3',
	];
}

/**
 * Spawn `node dist/cli.js ...args` (or `entry`, in `cwd`) for a test. `root`
 * is the test's temporary directory: it is removed after test `t` (when given) and,
 * whatever happens, when this process ends. `passphrase` is written to
 * descriptor 3; pass `null` for a server started without `--vault-unlock-fd`.
 *
 * The server inherits no `TERMINAY_*` variable, its HOME is `root`, and its
 * terminals do not outlive it (TERMINAY_SESSION_HOLDER=0); `env` overrides
 * any of that.
 *
 * Returns the child, its stderr so far, and `stop()`, which ends the server
 * (SIGTERM, then SIGKILL to its group after `stopGraceMs`) but keeps `root`,
 * so a test can start another server on it.
 */
export function spawnStandaloneServer(
	t,
	{
		root,
		args,
		env = {},
		passphrase = 'test-vault-passphrase',
		stopGraceMs = STOP_GRACE_MS,
		entry = ENTRY,
		cwd = serverRoot,
	},
) {
	trackRoot(root);
	const child = spawn(process.execPath, [entry, ...args], {
		cwd,
		// Its own process group, so it and everything it starts that stays in
		// the group can be ended together.
		detached: true,
		env: {
			...inheritedEnv(),
			HOME: root,
			TERMINAY_SERVER_VERSION: 'test',
			TERMINAY_SESSION_HOLDER: '0',
			...env,
		},
		stdio:
			passphrase === null
				? ['ignore', 'pipe', 'pipe']
				: ['ignore', 'pipe', 'pipe', 'pipe'],
	});
	const server = { child, root, reaped: false, closed: false };
	if (child.pid !== undefined) {
		running.add(server);
		tellReaper({ add: 'group', pid: child.pid });
	}
	const exited = new Promise((resolve) => {
		child.once('exit', () => {
			// The server is gone; anything it left in its group is not.
			killGroup(server, 'SIGKILL');
			server.reaped = true;
			running.delete(server);
			tellReaper({ remove: 'group', pid: child.pid });
			resolve();
		});
		child.once('error', resolve);
	});
	if (passphrase !== null) {
		// The server reads its passphrase and may close its end at once.
		child.stdio[3].on('error', () => undefined);
		child.stdio[3].end(`${passphrase}\n`);
	}
	let stderr = '';
	child.stdout.setEncoding('utf8');
	child.stderr.setEncoding('utf8');
	child.stderr.on('data', (text) => (stderr += text));
	child.once('close', () => (server.closed = true));
	const stop = async () => {
		if (
			child.exitCode === null &&
			child.signalCode === null &&
			child.pid !== undefined
		) {
			child.kill('SIGTERM');
			const timer = setTimeout(() => killGroup(server, 'SIGKILL'), stopGraceMs);
			await exited;
			clearTimeout(timer);
		}
		await exited;
	};
	server.stop = stop;
	// After the test: stop the server (and any other on this root), then
	// remove the root.
	t?.after(() => stopAndRemove(root));
	return { child, stderr: () => stderr, stop, closed: () => server.closed };
}

/** How long a server may take to print readiness. */
const READINESS_MS = 60_000;

/** The first line the server prints on stdout, parsed: its readiness. Rejects
 * naming everything the server wrote to stderr if it ends first, or prints
 * nothing within `timeoutMs`. */
export function readiness(server, { timeoutMs = READINESS_MS } = {}) {
	const { child } = server;
	return new Promise((resolve, reject) => {
		const fail = (why) =>
			reject(new Error(`CLI ${why} before readiness: ${server.stderr()}`));
		if (server.closed()) {
			fail(`exited (${child.exitCode ?? child.signalCode})`);
			return;
		}
		let output = '';
		const onData = (text) => {
			output += text;
			const end = output.indexOf('\n');
			if (end < 0) return;
			finish();
			try {
				resolve(JSON.parse(output.slice(0, end)));
			} catch (error) {
				reject(error);
			}
		};
		// 'close', not 'exit': stderr may still hold unread output at 'exit'.
		const onClose = (code, signal) => {
			finish();
			fail(`exited (${code ?? signal})`);
		};
		const onError = (error) => {
			finish();
			reject(error);
		};
		const timer = setTimeout(() => {
			finish();
			fail(`printed nothing for ${timeoutMs} ms`);
		}, timeoutMs);
		function finish() {
			clearTimeout(timer);
			child.stdout.off('data', onData);
			child.off('close', onClose);
			child.off('error', onError);
		}
		child.stdout.on('data', onData);
		child.once('close', onClose);
		child.once('error', onError);
	});
}

/** Spawn a server as `spawnStandaloneServer` does and wait for readiness. */
export async function startStandaloneServer(t, options) {
	const server = spawnStandaloneServer(t, options);
	return {
		...server,
		ready: await readiness(server, { timeoutMs: options.readinessTimeoutMs }),
	};
}
