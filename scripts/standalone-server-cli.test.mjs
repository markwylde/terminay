import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { spawnStandaloneServer } from '../apps/terminay-server/test/fixtures/standalone-server.mjs';

// A session holder outlives the server that started it. This suite is not
// about held terminals, so the servers it starts keep theirs in-process and
// nothing is left running when it finishes.
process.env.TERMINAY_SESSION_HOLDER ??= '0';

// The CLI reads its whole configuration from TERMINAY_* variables. A runner
// that is itself hosted by a Terminay server inherits that server's identity,
// ports and version, so every child starts from a scrubbed environment and
// each test adds only the variables it is about.
for (const name of Object.keys(process.env)) {
	if (name.startsWith('TERMINAY_') && name !== 'TERMINAY_SESSION_HOLDER')
		delete process.env[name];
}

const cli = 'apps/terminay-server/dist/cli.js';
const run = (...args) =>
	execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' }).trim();
const runWithEnv = (args, env) =>
	execFileSync(process.execPath, [cli, ...args], {
		encoding: 'utf8',
		env: { ...process.env, ...env },
	}).trim();

test('standalone server CLI has deterministic version and redacted status entry points', () => {
	assert.equal(run('--version'), '0.0.0');
	const status = JSON.parse(
		run('--status', '--data-root', '/private/terminay'),
	);
	assert.equal(status.runtimeMode, 'standalone');
	assert.equal(status.serverId, 'local-server');
	assert.equal(status.dataRootConfigured, true);
	assert.equal(Object.hasOwn(status, 'dataRoot'), false);
	assert.deepEqual(status.remoteExposure, {
		state: 'disabled',
		roomId: null,
		expiresAt: null,
		connectedPeers: 0,
	});
	assert.deepEqual(status.exposureModes, []);
	assert.equal(JSON.stringify(status).includes('pairingUrl'), false);
});

test('status reports the enabled exposure modes as names only', () => {
	const hosted = JSON.parse(run('--status', '--expose', 'hosted'));
	assert.deepEqual(hosted.exposureModes, ['hosted']);

	const both = JSON.parse(
		run(
			'--status',
			'--expose',
			'hosted,direct',
			'--direct-origin',
			'https://box.example.test:8443',
		),
	);
	assert.deepEqual(both.exposureModes, ['hosted', 'direct']);
	// The mode names are diagnostics. Neither the direct origin nor any pairing
	// material may travel with them.
	const serialized = JSON.stringify(both);
	assert.equal(serialized.includes('box.example.test'), false);
	assert.equal(serialized.includes('pairingUrl'), false);
});

test('the pairing command fails with a clear message when no server owns the data root', async () => {
	assert.match(run('--help'), /--pairing/);
	assert.match(run('--help'), /headless MCP stdio adapter/);

	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-pairing-lookup-'));
	try {
		const result = spawnSync(process.execPath, [cli, '--pairing', '--data-root', dataRoot], {
			encoding: 'utf8',
		});
		assert.notEqual(result.status, 0);
		assert.equal(result.stdout, '');
		assert.match(result.stderr, /no running server accepts approvals at this data root/u);
		// A command that mints nothing cannot leak anything.
		assert.equal(result.stderr.includes('pairingToken'), false);
	} finally {
		await rm(dataRoot, { recursive: true, force: true });
	}
});

test('the pairing command asks the running server rather than minting a room of its own', async () => {
	const source = await readFile('apps/terminay-server/src/cli.ts', 'utf8');
	const pairingCommand = source.slice(source.indexOf('async function runPairingCommand'));
	assert.match(pairingCommand, /sendApprovalSocketRequest\(\s*approvalSocketPath\(options\.dataRoot\),\s*\{\s*op: 'pairing',/u);
	// The old command constructed a throwaway exposure and printed a token the
	// running server never registered. Nothing may bring that path back.
	assert.doesNotMatch(
		pairingCommand.slice(0, pairingCommand.indexOf('\n}\n')),
		/remote\.start\(/u,
	);
	assert.doesNotMatch(source, /command === 'pairing'\)\s*\{\s*const handoff = remote\.start/u);
});

test('standalone mcp entry fails closed without an inherited local control socket', () => {
	const result = spawnSync(process.execPath, [cli, 'mcp'], {
		encoding: 'utf8',
		env: {
			...process.env,
			TERMINAY_CONTROL_SOCKET: '',
			TERMINAY_CONTROL_TOKEN: '',
		},
	});
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /requires an absolute local control socket/);
	assert.doesNotMatch(result.stderr, /TERMINAY_CONTROL_TOKEN/);
});

test('standalone CLI applies flag-over-environment precedence without exposing configured paths in status', () => {
	const fromEnvironment = JSON.parse(
		runWithEnv(['--status'], {
			TERMINAY_SERVER_ID: 'environment-server',
			TERMINAY_DATA_ROOT: '/private/environment-data',
			TERMINAY_LOG_SINK: '/private/environment-log.jsonl',
			TERMINAY_UI_BUNDLE: '/private/environment-ui',
		}),
	);
	assert.equal(fromEnvironment.serverId, 'environment-server');
	assert.equal(fromEnvironment.dataRootConfigured, true);
	assert.equal(fromEnvironment.uiBundleConfigured, true);
	assert.equal(Object.hasOwn(fromEnvironment, 'dataRoot'), false);
	assert.equal(Object.hasOwn(fromEnvironment, 'logSink'), false);

	const fromFlag = JSON.parse(
		runWithEnv(
			[
				'--status',
				'--server-id',
				'flag-server',
				'--data-root',
				'/private/flag-data',
			],
			{
				TERMINAY_SERVER_ID: 'environment-server',
				TERMINAY_DATA_ROOT: '/private/environment-data',
			},
		),
	);
	assert.equal(fromFlag.serverId, 'flag-server');
	assert.equal(fromFlag.dataRootConfigured, true);
});

test('clean foreground startup emits bounded readiness and responds to SIGTERM', async (t) => {
	const dataRoot = await mkdtemp(join(tmpdir(), 'terminay-server-smoke-'));
	const logSink = join(dataRoot, 'server.jsonl');
	// The fixture leads the server's own process group and ends it, and removes
	// the root, after the test and whenever this runner ends.
	const { child } = spawnStandaloneServer(t, {
		root: dataRoot,
		args: [
			'--server-id',
			'clean-smoke',
			'--data-root',
			dataRoot,
			'--log-sink',
			logSink,
			'--endpoint',
			'loopback',
		],
		env: { TERMINAY_SERVER_VERSION: '1.2.3' },
		passphrase: null,
	});

	let stdout = '';
	let stderr = '';
	child.stdout.setEncoding('utf8');
	child.stderr.setEncoding('utf8');
	child.stdout.on('data', (chunk) => {
		stdout += chunk;
	});
	child.stderr.on('data', (chunk) => {
		stderr += chunk;
	});

	try {
		const ready = await new Promise((resolve, reject) => {
			let buffer = '';
			const onData = (chunk) => {
				buffer += chunk;
				const newline = buffer.indexOf('\n');
				if (newline < 0) return;
				child.stdout.off('data', onData);
				try {
					resolve(JSON.parse(buffer.slice(0, newline)));
				} catch (error) {
					reject(
						new Error(`invalid readiness JSON: ${error}; stderr=${stderr}`),
					);
				}
			};
			child.stdout.on('data', onData);
			child.once('error', reject);
			child.once('close', (code, signal) =>
				reject(
					new Error(
						`server exited before readiness code=${code} signal=${signal}; stdout=${stdout}; stderr=${stderr}`,
					),
				),
			);
		});

		assert.deepEqual(
			{
				...ready,
				protocolEndpoint: undefined,
				pairing: undefined,
			},
			{
				ready: true,
				serverId: 'clean-smoke',
				version: '1.2.3',
				endpoint: 'loopback',
				protocolEndpoint: undefined,
				dataRoot,
				logSink,
				healthEndpoint: null,
				pairing: undefined,
				exposure: [],
				handoffs: [],
			},
		);
		const protocolEndpoint = new URL(ready.protocolEndpoint);
		assert.equal(protocolEndpoint.hostname, '127.0.0.1');
		assert.equal(protocolEndpoint.protocol, 'http:');
		const pairingUrl = new URL(ready.pairing.pairingUrl);
		assert.equal(pairingUrl.origin, protocolEndpoint.origin);
		const bootstrap = new URLSearchParams(pairingUrl.hash.slice(1));
		assert.equal(
			bootstrap.get('pairingSessionId'),
			ready.pairing.pairingSessionId,
		);
		assert.ok((bootstrap.get('pairingToken') ?? '').length >= 16);
		assert.equal(ready.pairing.requiresApproval, true);
		assert.ok(
			ready.pairing.expiresInSeconds > 0 &&
				ready.pairing.expiresInSeconds <= 300,
		);
		// Startup is otherwise silent on stderr. The only lines allowed are the
		// Git service's own observation reports (fdba1d73b), which name
		// repositories by process-local id and must carry no path.
		for (const line of stderr.split('\n').filter(Boolean)) {
			assert.match(line, /^\[terminay-server\] git observation \{.*\}$/u);
			assert.equal(line.includes(dataRoot), false);
			assert.equal(line.includes(process.cwd()), false);
		}
	} finally {
		child.kill('SIGTERM');
		await new Promise((resolve) => {
			const timer = setTimeout(() => {
				child.kill('SIGKILL');
				resolve();
			}, 1_000);
			child.once('close', () => {
				clearTimeout(timer);
				resolve();
			});
		});
		// The server desktop outlives its server by design, where the host
		// starts one; end it the way an uninstall does.
		spawnSync(process.execPath, [cli, 'end-sessions', '--data-root', dataRoot], {
			encoding: 'utf8',
		});
		await rm(dataRoot, { recursive: true, force: true });
	}
});
