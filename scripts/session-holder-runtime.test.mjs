import { spawn } from 'node:child_process';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	HOLDER_RUNTIME_EXECUTABLE,
	PRUNE_GRACE_MS,
	verifyHolderRuntime,
	holderRuntimeRoot,
	prepareHolderRuntime,
	pruneHolderRuntimes,
} from '../electron/sessionHolderRuntime.ts';

// Every call these tests make is synchronous: copies, fsyncs, digests and
// removals. `--test-timeout` is a timer on the same thread, so it can never
// fire while one of those calls has not returned, and the runner does not
// bound a test file's process. One stuck call held the unit-test job for over
// two hours (#1099). So each scenario runs in a process of its own, in its own
// temporary directory, and is killed, failed and cleaned up once it outlives
// its bound.
const SCENARIO = process.env.TERMINAY_HOLDER_RUNTIME_SCENARIO;
const SCENARIO_LIMIT_MS = 30_000;
const EXIT_LIMIT_MS = 5_000;
const SELF = fileURLToPath(import.meta.url);

function scenario(name, body) {
	if (SCENARIO === undefined) test(name, () => runScenario(name));
	else if (SCENARIO === name) test(name, body);
}

/** Run one scenario in its own process group. It fails with its output when it
 * fails, and is killed and failed when it outlives `limitMs`. Its process and
 * temporary files never outlive this call. */
async function runScenario(name, { limitMs = SCENARIO_LIMIT_MS, spawned } = {}) {
	const scratch = mkdtempSync(join(tmpdir(), 'thr-run-'));
	const env = { ...process.env, TERMINAY_HOLDER_RUNTIME_SCENARIO: name, TMPDIR: scratch, TMP: scratch, TEMP: scratch };
	// Run as a plain script, reporting to its own output, not to this runner.
	delete env.NODE_TEST_CONTEXT;
	const child = spawn(process.execPath, ['--experimental-strip-types', '--test-reporter=spec', SELF], {
		detached: process.platform !== 'win32',
		env,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	spawned?.(child, scratch);
	let output = '';
	child.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
	child.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
	const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
	let timer;
	try {
		const outcome = await Promise.race([
			exited,
			new Promise((_, reject) => child.once('error', reject)),
			new Promise((resolve) => { timer = setTimeout(resolve, limitMs); }),
		]);
		if (outcome === undefined) {
			assert.fail(`"${name}" did not finish within ${limitMs} ms, so it was killed: a call it made never returned.\n${output}`);
		}
		assert.equal(outcome.code, 0, `"${name}" failed (${outcome.code ?? outcome.signal}):\n${output}`);
		assert.match(output, /^ℹ pass 1$/mu, `"${name}" ran no test:\n${output}`);
	} finally {
		clearTimeout(timer);
		if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
			try {
				process.kill(process.platform === 'win32' ? child.pid : -child.pid, 'SIGKILL');
			} catch {
				// It ended in the meantime.
			}
			// A process stuck in the kernel may not even die; never wait on it forever.
			let wait;
			await Promise.race([exited, new Promise((resolve) => { wait = setTimeout(resolve, EXIT_LIMIT_MS); })]);
			clearTimeout(wait);
		}
		rmSync(scratch, { recursive: true, force: true });
	}
}

/** Make a directory look as old as an abandoned one, past pruning's grace. */
function age(directory) {
	const then = new Date(Date.now() - PRUNE_GRACE_MS - 60_000);
	utimesSync(directory, then, then);
}

// Design decision 4: an installed Windows build runs its holders from a copy,
// so the installation can be replaced while they hold terminals.

function installation(t) {
	const root = mkdtempSync(join(tmpdir(), 'thr-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const install = join(root, 'Programs', 'Terminay');
	const resources = join(install, 'resources');
	const unpacked = join(resources, 'app.asar.unpacked');
	mkdirSync(join(unpacked, 'dist-electron'), { recursive: true });
	mkdirSync(join(unpacked, 'node_modules', 'node-pty', 'build', 'Release'), { recursive: true });
	mkdirSync(join(install, 'locales'), { recursive: true });
	writeFileSync(join(install, 'Terminay.exe'), 'exe');
	writeFileSync(join(install, 'ffmpeg.dll'), 'dll');
	writeFileSync(join(install, 'icudtl.dat'), 'icu');
	writeFileSync(join(install, 'Uninstall Terminay.exe'), 'uninstaller');
	writeFileSync(join(install, 'locales', 'en-US.pak'), 'pak');
	writeFileSync(join(resources, 'app.asar'), 'asar');
	writeFileSync(join(unpacked, 'dist-electron', 'sessionHolderEntry.js'), 'entry');
	writeFileSync(join(unpacked, 'node_modules', 'node-pty', 'build', 'Release', 'conpty.dll'), 'conpty');
	for (const name of ['headless', 'addon-serialize']) {
		const directory = join(unpacked, 'node_modules', '@xterm', name);
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: `@xterm/${name}`, main: 'index.cjs' }));
		writeFileSync(join(directory, 'index.cjs'), `module.exports = { name: '${name}' };`);
	}
	return {
		executablePath: join(install, 'Terminay.exe'),
		resourcesPath: resources,
		dataRoot: join(root, 'data'),
	};
}

scenario('the holder runtime is the renamed executable, its runtime files, the holder bundle and node-pty', (t) => {
	const host = installation(t);
	const runtime = prepareHolderRuntime({ ...host, buildId: '1.0.0:1' });
	assert.equal(readFileSync(runtime.executablePath, 'utf8'), 'exe');
	assert.ok(runtime.executablePath.endsWith(HOLDER_RUNTIME_EXECUTABLE));
	assert.equal(readFileSync(runtime.entryPath, 'utf8'), 'entry');
	const copy = join(runtime.executablePath, '..');
	assert.deepEqual(readdirSync(copy).sort(), ['.complete', 'app', 'ffmpeg.dll', 'icudtl.dat', 'manifest.json', HOLDER_RUNTIME_EXECUTABLE].sort());
	assert.ok(existsSync(join(copy, 'app', 'node_modules', 'node-pty', 'build', 'Release', 'conpty.dll')));
	assert.equal(runtime.verification.outcome, 'copied');
	// The same build reuses its copy, once the copy has proved itself.
	writeFileSync(join(host.executablePath), 'changed');
	const reused = prepareHolderRuntime({ ...host, buildId: '1.0.0:1' });
	assert.equal(reused.verification.outcome, 'reused');
	assert.equal(readFileSync(reused.executablePath, 'utf8'), 'exe');
});

scenario("another build's copy is removed once nothing runs from it, and an unfinished copy is never used", (t) => {
	const host = installation(t);
	const old = prepareHolderRuntime({ ...host, buildId: '1.0.0:1' });
	const unfinished = join(holderRuntimeRoot(host.dataRoot), 'abc.tmp');
	mkdirSync(unfinished);
	age(unfinished);
	const current = prepareHolderRuntime({ ...host, buildId: '1.0.1:2' });
	pruneHolderRuntimes(host.dataRoot, '1.0.1:2');
	assert.equal(existsSync(old.executablePath), false);
	assert.equal(existsSync(unfinished), false);
	assert.ok(existsSync(current.executablePath));
	assert.deepEqual(readdirSync(holderRuntimeRoot(host.dataRoot)).length, 1);
});

// ADR-0088: after a power loss a copy's files can keep their sizes and be all
// zeros. Such a copy is set aside and made again, never run.
for (const [name, damage] of [
	['a zero-filled native module', (copy) => writeFileSync(join(copy, 'app', 'node_modules', 'node-pty', 'build', 'Release', 'conpty.dll'), Buffer.alloc(6))],
	['a zero-filled executable', (copy) => writeFileSync(join(copy, HOLDER_RUNTIME_EXECUTABLE), Buffer.alloc(3))],
	['a zero-filled holder bundle', (copy) => writeFileSync(join(copy, 'app', 'dist-electron', 'sessionHolderEntry.js'), Buffer.alloc(5))],
	['a missing file', (copy) => rmSync(join(copy, 'ffmpeg.dll'))],
	['a zero-filled manifest', (copy) => writeFileSync(join(copy, 'manifest.json'), Buffer.alloc(64))],
	['no manifest (a copy from an older build of Terminay)', (copy) => rmSync(join(copy, 'manifest.json'))],
]) {
	scenario(`a copy with ${name} is set aside and copied again`, (t) => {
		const host = installation(t);
		const first = prepareHolderRuntime({ ...host, buildId: '2.0.0:1' });
		const copy = join(first.executablePath, '..');
		damage(copy);
		assert.equal(verifyHolderRuntime(copy, '2.0.0:1'), false);
		const again = prepareHolderRuntime({ ...host, buildId: '2.0.0:1' });
		assert.equal(again.verification.outcome, 'recopied-corrupt');
		assert.equal(readFileSync(again.executablePath, 'utf8'), 'exe');
		assert.equal(readFileSync(join(copy, 'app', 'node_modules', 'node-pty', 'build', 'Release', 'conpty.dll'), 'utf8'), 'conpty');
		assert.equal(verifyHolderRuntime(copy, '2.0.0:1'), true);
		const root = holderRuntimeRoot(host.dataRoot);
		assert.equal(readdirSync(root).filter((entry) => entry.includes('.corrupt-')).length, 1, 'the damaged copy is kept aside');
		pruneHolderRuntimes(host.dataRoot, '2.0.0:1');
		assert.deepEqual(readdirSync(root).length, 1, 'and pruned once nothing runs from it');
	});
}

scenario('a copy whose manifest names another build is not trusted', (t) => {
	const host = installation(t);
	const runtime = prepareHolderRuntime({ ...host, buildId: '3.0.0:1' });
	assert.equal(verifyHolderRuntime(join(runtime.executablePath, '..'), '3.0.0:2'), false);
});


scenario('the copied holder resolves its presentation dependencies after the installation is removed', t => {
	const host = installation(t);
	const runtime = prepareHolderRuntime({ ...host, buildId: 'presentation' });
	rmSync(join(host.resourcesPath, '..'), { recursive: true, force: true });
	const require = createRequire(runtime.entryPath);
	assert.equal(require('@xterm/headless').name, 'headless');
	assert.equal(require('@xterm/addon-serialize').name, 'addon-serialize');
	assert.equal(verifyHolderRuntime(join(runtime.executablePath, '..'), 'presentation'), true);
});

// Windows refuses to rename or delete a directory a running holder's image is
// in. Simulate that for one directory: rename from or into it, or remove
// anything inside it (or only the directory itself), fails with EBUSY as it
// does there, or with the code given.
function holdRunning(t, directory, { code = 'EBUSY', onlyTheDirectory = false } = {}) {
	const inside = (path) => {
		const from = relative(directory, String(path));
		return from === '' || (!from.startsWith('..') && !from.startsWith(sep));
	};
	const busy = (syscall, path) =>
		Object.assign(new Error(`${code}: resource busy or locked, ${syscall} '${path}'`), { code, syscall, path });
	const { renameSync, rmSync: remove } = fs;
	t.mock.method(fs, 'renameSync', (from, to) => {
		if (inside(from) || inside(to)) throw busy('rename', from);
		return renameSync(from, to);
	});
	t.mock.method(fs, 'rmSync', (path, options) => {
		if (onlyTheDirectory ? relative(directory, String(path)) === '' : inside(path)) throw busy('rm', path);
		return remove(path, options);
	});
	syncBuiltinESMExports();
	const release = () => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	};
	t.after(release);
	return release;
}

// @covers server-runtime-and-protocol: A damaged holder runtime in use does not stop terminals starting
scenario('a damaged copy a holder is still running from is left in place and the runtime is copied beside it', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '4.0.0:1' });
	const running = dirname(first.executablePath);
	writeFileSync(join(running, 'ffmpeg.dll'), Buffer.alloc(3));
	const release = holdRunning(t, running);

	const again = prepareHolderRuntime({ ...host, buildId: '4.0.0:1' });
	assert.equal(again.verification.outcome, 'recopied-corrupt');
	const copy = dirname(again.executablePath);
	assert.notEqual(copy, running, 'the fresh copy is made under another name');
	assert.equal(readFileSync(again.executablePath, 'utf8'), 'exe');
	assert.equal(verifyHolderRuntime(copy, '4.0.0:1'), true);
	assert.ok(existsSync(first.executablePath), 'the running copy is not touched');

	// The next launch reuses that copy rather than making another.
	const third = prepareHolderRuntime({ ...host, buildId: '4.0.0:1' });
	assert.equal(third.verification.outcome, 'reused');
	assert.equal(third.executablePath, again.executablePath);

	// Pruning keeps the copy in use and the copy holders now run from.
	pruneHolderRuntimes(host.dataRoot, '4.0.0:1', copy);
	assert.ok(existsSync(first.executablePath));
	assert.ok(existsSync(again.executablePath));

	// Once the old holder has gone, the damaged copy is replaced in its place
	// and every other copy of the build is pruned.
	release();
	age(copy);
	const fourth = prepareHolderRuntime({ ...host, buildId: '4.0.0:1' });
	assert.equal(fourth.verification.outcome, 'recopied-corrupt');
	assert.equal(fourth.executablePath, first.executablePath);
	pruneHolderRuntimes(host.dataRoot, '4.0.0:1', dirname(fourth.executablePath));
	assert.deepEqual(readdirSync(holderRuntimeRoot(host.dataRoot)), [dirname(fourth.executablePath).split(sep).pop()]);
});

scenario('a locked rename reported as EPERM also leaves the copy in place', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '5.0.0:1' });
	writeFileSync(join(first.directory, 'icudtl.dat'), Buffer.alloc(3));
	holdRunning(t, first.directory, { code: 'EPERM' });
	const again = prepareHolderRuntime({ ...host, buildId: '5.0.0:1' });
	assert.equal(again.verification.outcome, 'recopied-corrupt');
	assert.notEqual(again.directory, first.directory);
	assert.equal(verifyHolderRuntime(again.directory, '5.0.0:1'), true);
});

scenario('an unfinished copy a holder still holds is left in place too', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '6.0.0:1' });
	rmSync(join(first.directory, '.complete'));
	holdRunning(t, first.directory);
	const again = prepareHolderRuntime({ ...host, buildId: '6.0.0:1' });
	assert.equal(again.verification.outcome, 'copied');
	assert.notEqual(again.directory, first.directory);
	assert.ok(existsSync(first.executablePath));
	assert.equal(verifyHolderRuntime(again.directory, '6.0.0:1'), true);
});

// @covers server-runtime-and-protocol: A damaged holder runtime in use does not stop terminals starting
scenario('a copy beside it that is unfinished or damaged is never reused, and is pruned once unused', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '7.0.0:1' });
	const root = holderRuntimeRoot(host.dataRoot);
	const key = first.directory.split(sep).pop();
	// Sorted before any random name, so they are considered first.
	const unfinished = join(root, `${key}.alt-0000`);
	cpSync(first.directory, unfinished, { recursive: true });
	rmSync(join(unfinished, '.complete'));
	const damaged = join(root, `${key}.alt-0001`);
	cpSync(first.directory, damaged, { recursive: true });
	writeFileSync(join(damaged, HOLDER_RUNTIME_EXECUTABLE), Buffer.alloc(3));
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	holdRunning(t, first.directory);

	const again = prepareHolderRuntime({ ...host, buildId: '7.0.0:1' });
	assert.equal(again.verification.outcome, 'recopied-corrupt');
	assert.ok(![first.directory, unfinished, damaged].includes(again.directory));
	assert.equal(verifyHolderRuntime(again.directory, '7.0.0:1'), true);
	age(unfinished);
	age(damaged);
	pruneHolderRuntimes(host.dataRoot, '7.0.0:1', again.directory);
	assert.deepEqual(readdirSync(root).sort(), [key, again.directory.split(sep).pop()].sort());
});

// @covers server-runtime-and-protocol: Pruning holder runtime copies keeps the copies in use
scenario('a copy pruning cannot remove is kept and pruning does not fail', (t) => {
	const host = installation(t);
	const old = prepareHolderRuntime({ ...host, buildId: '8.0.0:1' });
	// Its executable is already gone, but another of its files is held open.
	rmSync(old.executablePath);
	const current = prepareHolderRuntime({ ...host, buildId: '8.0.0:2' });
	holdRunning(t, old.directory, { onlyTheDirectory: true });
	assert.doesNotThrow(() => pruneHolderRuntimes(host.dataRoot, '8.0.0:2', current.directory));
	assert.ok(existsSync(old.directory));
	assert.ok(existsSync(current.executablePath));
});

// @covers server-runtime-and-protocol: Preparing the holder runtime never deletes another server's fresh copy
scenario('a copy another server of the build has just made under the usual name is used, never deleted', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '9.0.0:1' });
	const good = join(host.dataRoot, 'good-copy');
	cpSync(first.directory, good, { recursive: true });
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	// The other server sets the damaged copy aside first, so this one's rename
	// finds it gone, and then installs its own copy while this one is copying.
	const { renameSync, cpSync: copy } = fs;
	t.mock.method(fs, 'renameSync', (from, to) => {
		if (from === first.directory) {
			renameSync(from, `${from}.corrupt-theirs`);
			throw Object.assign(new Error(`ENOENT: no such file or directory, rename '${from}'`), { code: 'ENOENT' });
		}
		return renameSync(from, to);
	});
	let installed = false;
	t.mock.method(fs, 'cpSync', (from, to, options) => {
		if (!installed && String(to).includes('.tmp')) {
			installed = true;
			copy(good, first.directory, { recursive: true });
			fs.writeFileSync(join(first.directory, 'theirs'), 'running');
		}
		return copy(from, to, options);
	});
	syncBuiltinESMExports();
	t.after(() => {
		t.mock.restoreAll();
		syncBuiltinESMExports();
	});
	const again = prepareHolderRuntime({ ...host, buildId: '9.0.0:1' });
	assert.equal(again.verification.outcome, 'reused');
	assert.equal(again.directory, first.directory);
	assert.equal(readFileSync(join(first.directory, 'theirs'), 'utf8'), 'running', "the other server's copy is untouched");
});

scenario('if making the copy beside fails, a verified copy another server made beside is used', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '10.0.0:1' });
	const root = holderRuntimeRoot(host.dataRoot);
	const good = join(host.dataRoot, 'good-copy');
	cpSync(first.directory, good, { recursive: true });
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	holdRunning(t, first.directory);
	// The other server finishes its copy beside while this one is copying,
	// and this one's copy then fails.
	const { cpSync: copy } = fs;
	let raced = false;
	t.mock.method(fs, 'cpSync', (from, to, options) => {
		if (!raced && String(to).includes('.tmp')) {
			raced = true;
			copy(good, join(root, `${first.directory.split(sep).pop()}.alt-ffff`), { recursive: true });
			throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
		}
		return copy(from, to, options);
	});
	syncBuiltinESMExports();
	const again = prepareHolderRuntime({ ...host, buildId: '10.0.0:1' });
	assert.equal(again.verification.outcome, 'reused');
	assert.equal(again.verification.beside, true);
	assert.ok(again.directory.endsWith('.alt-ffff'));
});

// @covers server-runtime-and-protocol: Pruning holder runtime copies keeps the copies in use
scenario('a copy just made beside, by any server, is spared by pruning for a while', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '11.0.0:1' });
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	const release = holdRunning(t, first.directory);
	const beside = prepareHolderRuntime({ ...host, buildId: '11.0.0:1' });
	assert.equal(beside.verification.beside, true);
	release();
	// Another server, whose own preparation chose the usual name, prunes
	// before this one's holder has started from the copy beside.
	pruneHolderRuntimes(host.dataRoot, '11.0.0:1', first.directory);
	assert.ok(existsSync(beside.executablePath));
	age(beside.directory);
	pruneHolderRuntimes(host.dataRoot, '11.0.0:1', first.directory);
	assert.equal(existsSync(beside.directory), false);
});

scenario('if making the copy beside fails, an unfinished copy in use is still never used', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '12.0.0:1' });
	rmSync(join(first.directory, '.complete'));
	holdRunning(t, first.directory);
	const { cpSync: copy } = fs;
	t.mock.method(fs, 'cpSync', (from, to, options) => {
		if (String(to).includes('.tmp')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
		return copy(from, to, options);
	});
	syncBuiltinESMExports();
	assert.throws(() => prepareHolderRuntime({ ...host, buildId: '12.0.0:1' }), /ENOSPC/);
});

scenario('when the damaged copy is reclaimed, a copy beside it a holder still runs from is kept until it is free', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '13.0.0:1' });
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	const releaseFirst = holdRunning(t, first.directory);
	const beside = prepareHolderRuntime({ ...host, buildId: '13.0.0:1' });
	releaseFirst();
	age(beside.directory);
	// The old holder has gone; one now runs from the copy beside.
	const releaseBeside = holdRunning(t, beside.directory);
	const reclaimed = prepareHolderRuntime({ ...host, buildId: '13.0.0:1' });
	assert.equal(reclaimed.verification.outcome, 'recopied-corrupt');
	assert.equal(reclaimed.directory, first.directory);
	const root = holderRuntimeRoot(host.dataRoot);
	for (const name of readdirSync(root).filter((entry) => entry.includes('.corrupt-'))) age(join(root, name));
	pruneHolderRuntimes(host.dataRoot, '13.0.0:1', reclaimed.directory);
	assert.deepEqual(readdirSync(root).sort(), [first.directory, beside.directory].map((path) => path.split(sep).pop()).sort());
	assert.ok(existsSync(beside.executablePath));
	releaseBeside();
	pruneHolderRuntimes(host.dataRoot, '13.0.0:1', reclaimed.directory);
	assert.deepEqual(readdirSync(root), [first.directory.split(sep).pop()]);
});

scenario('with several verified copies beside, every preparation picks the first by name', (t) => {
	const host = installation(t);
	const first = prepareHolderRuntime({ ...host, buildId: '14.0.0:1' });
	const root = holderRuntimeRoot(host.dataRoot);
	const key = first.directory.split(sep).pop();
	for (const suffix of ['ffff', '0001', '8000']) cpSync(first.directory, join(root, `${key}.alt-${suffix}`), { recursive: true });
	writeFileSync(join(first.directory, 'ffmpeg.dll'), Buffer.alloc(3));
	holdRunning(t, first.directory);
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const runtime = prepareHolderRuntime({ ...host, buildId: '14.0.0:1' });
		assert.equal(runtime.verification.outcome, 'reused');
		assert.equal(runtime.directory, join(root, `${key}.alt-0001`));
	}
});

// #1099: a synchronous call that never returns, here a copy, is a hang that
// `--test-timeout` cannot end. This scenario is never run on its own: it is
// what the bound is proved against.
const NEVER_RETURNS = 'a copy that never returns (run only to prove the bound)';
if (SCENARIO === NEVER_RETURNS) {
	test(NEVER_RETURNS, (t) => {
		const host = installation(t);
		t.mock.method(fs, 'cpSync', () => {
			Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
		});
		syncBuiltinESMExports();
		prepareHolderRuntime({ ...host, buildId: 'never' });
	});
}

if (SCENARIO === undefined) {
	test('a scenario whose call never returns is killed and failed within its bound, leaving nothing behind', async () => {
		let child;
		let scratch;
		const started = performance.now();
		await assert.rejects(
			runScenario(NEVER_RETURNS, { limitMs: 1_000, spawned: (spawned, directory) => { child = spawned; scratch = directory; } }),
			/did not finish within 1000 ms, so it was killed/,
		);
		const took = performance.now() - started;
		assert.ok(took < 1_000 + EXIT_LIMIT_MS, `the hang failed in ${Math.round(took)} ms`);
		assert.equal(child.signalCode, 'SIGKILL', 'the stuck scenario was killed');
		if (process.platform !== 'win32') assert.throws(() => process.kill(-child.pid, 0), { code: 'ESRCH' }, 'nothing of its process group is left');
		assert.equal(existsSync(scratch), false, 'nor any of its files');
	});
}
