import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
	chmod,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	PARAKEET_MLX_VERSION,
	ParakeetRuntime,
	ServerParakeetDictationProvider,
} from '../dist/index.js';

const packageRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
);

function fakeChild(onSpawn) {
	const child = new EventEmitter();
	child.stdin = new PassThrough();
	child.stdout = new PassThrough();
	child.stderr = new PassThrough();
	child.kill = () => {
		setImmediate(() => child.emit('exit', null));
		return true;
	};
	setImmediate(() => onSpawn(child));
	return child;
}

async function makeFixture(t) {
	const root = await mkdtemp(
		path.join(os.tmpdir(), 'terminay-parakeet-install-'),
	);
	t.after(() => rm(root, { force: true, recursive: true }));
	const home = path.join(root, 'home');
	const uv = path.join(home, '.local', 'bin', 'uv');
	await mkdir(path.dirname(uv), { recursive: true });
	await writeFile(uv, '#!/bin/sh\nexit 0\n');
	await chmod(uv, 0o755);
	const runtimeRoot = path.join(root, 'runtime');
	const python = path.join(runtimeRoot, 'venv', 'bin', 'python');
	return { home, python, runtimeRoot, uv };
}

// A runtime whose uv and worker are fakes. `failPipInstall` makes the
// `uv pip install` step exit non-zero the way a hash mismatch does.
function makeRuntime(
	fixture,
	{ failPipInstall = false, failModelLoad = false } = {},
) {
	const calls = [];
	const runtime = new ParakeetRuntime({
		rootDirectory: fixture.runtimeRoot,
		homeDirectory: fixture.home,
		platform: 'darwin',
		arch: 'arm64',
		spawnProcess(command, args, options) {
			const call = {
				env: options?.env,
				command,
				args: [...args],
				requirements: undefined,
				requirementsMode: undefined,
			};
			calls.push(call);
			return fakeChild(async (child) => {
				if (command !== fixture.uv) {
					child.stdout.write(
						`${JSON.stringify(failModelLoad ? { type: 'fatal', error: 'model download failed' } : { type: 'ready' })}\n`,
					);
					return;
				}
				if (args[0] === 'venv') {
					await mkdir(path.dirname(fixture.python), { recursive: true });
					await writeFile(fixture.python, '');
					await chmod(fixture.python, 0o755);
				}
				const requirementIndex = args.findIndex(
					(arg) => arg === '-r' || arg === '--requirement',
				);
				if (requirementIndex !== -1) {
					const requirementsPath = path.resolve(
						fixture.runtimeRoot,
						args[requirementIndex + 1],
					);
					call.requirements = await readFile(requirementsPath, 'utf8');
					call.requirementsMode = (await stat(requirementsPath)).mode & 0o777;
				}
				if (failPipInstall && args[0] === 'pip') {
					child.stderr.write(
						`Resolved 53 packages\nerror: Hash mismatch for \`numpy==2.5.5\` from ${fixture.runtimeRoot}/parakeet-requirements.txt\n\nExpected:\n${'  sha256:0000000000000000000000000000000000000000000000000000000000000000\n'.repeat(40)}`,
					);
					child.emit('exit', 1);
					return;
				}
				child.emit('exit', 0);
			});
		},
	});
	// ffmpeg is only looked up at fixed Homebrew paths; stand one in.
	runtime.findFfmpeg = async () => '/opt/homebrew/bin/ffmpeg';
	return { calls, runtime };
}

function pipInstallCall(calls, uv) {
	return calls.find(
		(call) =>
			call.command === uv &&
			call.args[0] === 'pip' &&
			call.args[1] === 'install',
	);
}

async function installedMarkers(runtimeRoot) {
	return (await readdir(runtimeRoot)).filter((entry) =>
		entry.endsWith('.installed'),
	);
}

function requirementEntries(text) {
	// Join backslash continuations, drop comments and blank lines.
	return text
		.replace(/\\\r?\n/gu, ' ')
		.split(/\r?\n/u)
		.map((line) => line.replace(/(^|\s)#.*$/u, '').trim())
		.filter(Boolean);
}

// @covers dictation: Parakeet hash-locked engine installation
test('Parakeet setup installs the engine and every transitive dependency from a hash-locked requirements file', async (t) => {
	const fixture = await makeFixture(t);
	const { calls, runtime } = makeRuntime(fixture);
	t.after(() => runtime.stop());
	const status = await runtime.install();
	assert.equal(status.state, 'ready', status.message);
	const pipInstall = pipInstallCall(calls, fixture.uv);
	assert.ok(pipInstall, 'setup runs uv pip install');
	assert.ok(
		pipInstall.args.includes('--require-hashes'),
		`uv pip install must pass --require-hashes; got: ${pipInstall.args.join(' ')}`,
	);
	assert.equal(
		pipInstall.args.some((arg) => /^parakeet-mlx==/u.test(arg)),
		false,
		'the engine must not be installed from a bare top-level spec',
	);
	assert.ok(
		pipInstall.requirements !== undefined,
		`uv pip install must read a requirements file (-r); got: ${pipInstall.args.join(' ')}`,
	);

	const entries = requirementEntries(pipInstall.requirements);
	const names = new Set();
	for (const entry of entries) {
		assert.match(
			entry,
			/^[A-Za-z0-9][A-Za-z0-9._-]*==[^\s;]+(\s*;(?:(?!--hash=).)*)?(\s+--hash=sha256:[0-9a-f]{64})+$/u,
			`every requirement is exactly pinned and carries sha256 hashes: ${entry}`,
		);
		names.add(entry.split('==')[0].toLowerCase().replace(/[._]/gu, '-'));
	}
	assert.ok(
		entries.some((entry) =>
			entry.startsWith(`parakeet-mlx==${PARAKEET_MLX_VERSION} `),
		),
		'the lock pins the disclosed engine version',
	);
	for (const transitive of ['mlx', 'huggingface-hub', 'numpy']) {
		assert.ok(
			names.has(transitive),
			`the lock pins transitive dependency ${transitive}`,
		);
	}
});

test('Parakeet setup installs wheels only, ignores ambient uv config, and keeps the lock private', async (t) => {
	const fixture = await makeFixture(t);
	const { calls, runtime } = makeRuntime(fixture);
	t.after(() => runtime.stop());
	assert.equal((await runtime.install()).state, 'ready');
	const pipInstall = pipInstallCall(calls, fixture.uv);
	for (const flag of ['--no-build', '--no-config'])
		assert.ok(pipInstall.args.includes(flag), `pip install passes ${flag}`);
	assert.equal(
		pipInstall.args.includes('--no-deps'),
		false,
		'a dependency missing from the lock must fail, not be skipped',
	);
	const venv = calls.find(
		(call) => call.command === fixture.uv && call.args[0] === 'venv',
	);
	assert.ok(venv.args.includes('--no-config'), 'uv venv passes --no-config');
	assert.equal(pipInstall.requirementsMode, 0o600);
	for (const call of calls.filter((entry) => entry.command === fixture.uv))
		assert.deepEqual(
			Object.keys(call.env ?? {}).sort(),
			['HOME', 'PATH'],
			'uv runs without ambient UV_*, PIP_* or XDG_* variables',
		);
	const digest = createHash('sha256')
		.update(pipInstall.requirements, 'utf8')
		.digest('hex')
		.slice(0, 16);
	assert.deepEqual(await installedMarkers(fixture.runtimeRoot), [
		`parakeet-mlx-${PARAKEET_MLX_VERSION}-${digest}.installed`,
	]);
	assert.equal((await runtime.getStatus()).state, 'ready');
});

// @covers dictation: Parakeet installation is bound to the shipped lock
test('an environment installed from a different lock is not installed and never starts the worker', async (t) => {
	for (const staleMarker of [
		`parakeet-mlx-${PARAKEET_MLX_VERSION}.installed`,
		`parakeet-mlx-${PARAKEET_MLX_VERSION}-0123456789abcdef.installed`,
	]) {
		const fixture = await makeFixture(t);
		await mkdir(path.dirname(fixture.python), { recursive: true });
		await writeFile(fixture.python, '');
		await chmod(fixture.python, 0o755);
		await writeFile(path.join(fixture.runtimeRoot, 'worker.py'), '');
		await writeFile(
			path.join(fixture.runtimeRoot, staleMarker),
			`${PARAKEET_MLX_VERSION}\n`,
		);
		const { calls, runtime } = makeRuntime(fixture);
		t.after(() => runtime.stop());
		assert.equal(
			(await runtime.getStatus()).state,
			'not-installed',
			staleMarker,
		);
		await assert.rejects(runtime.transcribe('/tmp/audio.webm'));
		assert.equal(
			calls.length,
			0,
			'no worker or tool is spawned for a stale environment',
		);

		assert.equal(
			(await runtime.install()).state,
			'ready',
			'setup replaces the stale environment',
		);
		const markers = await installedMarkers(fixture.runtimeRoot);
		assert.equal(markers.length, 1);
		assert.notEqual(markers[0], staleMarker);
	}
});

test('a failed hash-checked install leaves no installed marker, even over a working install', async (t) => {
	const fixture = await makeFixture(t);
	const first = makeRuntime(fixture);
	assert.equal((await first.runtime.install()).state, 'ready');
	first.runtime.stop();

	const failing = makeRuntime(fixture, { failPipInstall: true });
	const status = await failing.runtime.install();
	assert.equal(status.state, 'error');
	assert.match(status.message, /Hash mismatch for `numpy==2\.5\.5`/u);
	assert.ok(
		status.message.length <= 512,
		'the error fits the status message bound',
	);
	assert.equal(
		status.message.includes(fixture.runtimeRoot),
		false,
		'no local paths',
	);
	const viaProvider = await new ServerParakeetDictationProvider(
		makeRuntime(fixture, { failPipInstall: true }).runtime,
		path.join(fixture.runtimeRoot, 'inputs'),
	).install();
	assert.equal(viaProvider.state, 'error');
	assert.match(
		viaProvider.message ?? '',
		/Hash mismatch/u,
		'the provider keeps the error message',
	);
	assert.deepEqual(await installedMarkers(fixture.runtimeRoot), []);
	assert.equal(
		failing.calls.some((call) => call.command === fixture.python),
		false,
		'the worker is not started after a failed install',
	);

	const restarted = makeRuntime(fixture);
	assert.equal((await restarted.runtime.getStatus()).state, 'not-installed');
});

test('a setup whose model fails to load is not installed after a restart', async (t) => {
	const fixture = await makeFixture(t);
	const failing = makeRuntime(fixture, { failModelLoad: true });
	const status = await failing.runtime.install();
	assert.equal(status.state, 'error');
	assert.deepEqual(await installedMarkers(fixture.runtimeRoot), []);
	const restarted = makeRuntime(fixture);
	assert.equal((await restarted.runtime.getStatus()).state, 'not-installed');
});

test('the embedded Parakeet lock is the committed requirements file byte for byte', async () => {
	const committed = await readFile(
		path.join(packageRoot, 'python', 'parakeet-requirements.txt'),
		'utf8',
	);
	const { PARAKEET_REQUIREMENTS_LOCK } = await import(
		'../dist/aiService/parakeetRequirementsLock.generated.js'
	);
	assert.equal(PARAKEET_REQUIREMENTS_LOCK, committed);
});
