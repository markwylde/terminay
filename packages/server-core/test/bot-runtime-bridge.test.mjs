import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openBotRuntimeBridge } from '../dist/botService/runtimeBridge.js';

const relay = fileURLToPath(
	new URL('./fixtures/bot-relay-host.py', import.meta.url),
);
const adapter = fileURLToPath(
	new URL('../../../docker/terminay-bot/bin/terminay-bot-mcp', import.meta.url),
);
// @covers bot-message-log: Scoped runtime MCP
// @covers bot-message-log: Everyday runtime tools are loaded up front
test('private MCP relay serves only scoped tools, preserves framing, redacts token and cleans up', {
	timeout: 15000,
}, async (t) => {
	const sid = randomBytes(12).toString('hex'),
		socket = '/tmp/terminay-mcp-' + sid + '.sock';
	t.after(() => rmSync(socket, { force: true }));
	let child,
		active = true,
		unbound = false,
		calls = 0;
	const killed = [];
	const runtime = {
		bindSecret: (id, token) => {
			assert.equal(id, sid);
			assert.equal(token.length, 64);
			return () => (unbound = true);
		},
		assert: (id) => {
			assert.equal(id, sid);
			if (!active) throw Error('revoked');
		},
		call: async (id, name, args) => {
			assert.equal(id, sid);
			assert.equal(name, 'chat_list');
			calls++;
			return { items: [], echo: args };
		},
	};
	const driver = {
		execStream: (_container, command) => {
			assert.equal(command[0], 'terminay-run');
			child = spawn('python3', [relay, sid], {
				stdio: ['pipe', 'pipe', 'pipe'],
			});
			return child;
		},
		exec: async (_container, command, options) => {
			if (command[0] === '/usr/local/bin/terminay-bot-mcp') {
				const probe = spawn('python3', [adapter, '--check-runtime'], {
					env: { ...process.env, ...options.env },
					stdio: ['ignore', 'pipe', 'pipe'],
				});
				let stderr = '';
				probe.stderr.on('data', (b) => (stderr += b));
				const [code] = await once(probe, 'close');
				assert.equal(code, 0, stderr);
				return '';
			}
			killed.push(command);
			if (child.exitCode === null) {
				const close = once(child, 'close');
				child.stdin.end();
				await close;
			}
			return '';
		},
	};
	const bridge = await openBotRuntimeBridge(
		driver,
		'abc123def456',
		sid,
		runtime,
	);
	t.after(() => bridge.close());
	assert.throws(() => bridge.assertConnected(), /did not connect/);
	const environment = Object.fromEntries(
		bridge.servers[0].env.map((e) => [e.name, e.value]),
	);
	const client = spawn('python3', [adapter], {
		env: { ...process.env, ...environment },
		stdio: ['pipe', 'pipe', 'pipe'],
	});
	t.after(() => client.kill());
	const lines = createInterface({ input: client.stdout });
	const iterator = lines[Symbol.asyncIterator]();
	const request = async (id, method, params = {}) => {
		const wire = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
		client.stdin.write(wire.slice(0, 11));
		client.stdin.write(wire.slice(11));
		const response = await iterator.next();
		assert.equal(response.done, false);
		return JSON.parse(response.value);
	};
	const initialized = await request(1, 'initialize', {
		protocolVersion: '2025-03-26',
		clientInfo: { name: 'test', version: '1' },
		capabilities: {},
	});
	assert.equal(initialized.result.serverInfo.name, 'terminay-bot-runtime');
	assert.throws(() => bridge.assertConnected(), /did not connect/);
	const catalog = await request(2, 'tools/list');
	bridge.assertConnected();
	assert.ok(catalog.result.tools.some((tool) => tool.name === 'chat_post'));
	assert.deepEqual(
		catalog.result.tools
			.filter((tool) => tool._meta?.['anthropic/alwaysLoad'] === true)
			.map((tool) => tool.name)
			.sort(),
		[
			'chat_edit',
			'chat_get',
			'chat_list',
			'chat_post',
			'outcome_report',
			'triggers_create',
			'triggers_delete',
			'triggers_enable',
			'triggers_get',
			'triggers_list',
			'triggers_update',
			'workflows_create',
			'workflows_list',
			'workflows_step',
		],
	);
	assert.equal(
		catalog.result.tools.filter((tool) => tool.name.startsWith('triggers_'))
			.length,
		12,
	);
	assert.ok(
		catalog.result.tools.some((tool) => tool.name === 'triggers_create'),
	);
	assert.ok(
		!catalog.result.tools.some((tool) => /terminal|project/.test(tool.name)),
	);
	const called = await request(3, 'tools/call', {
		name: 'chat_list',
		arguments: { limit: 3 },
	});
	assert.deepEqual(JSON.parse(called.result.content[0].text), {
		items: [],
		echo: { limit: 3 },
	});
	assert.equal(calls, 1);
	const token = environment.TERMINAY_RUNTIME_TOKEN;
	const wrapped = bridge.wrapCredential({
		environment: {},
		redact: (value) => value,
		stream: () => ({ push: (value) => value, finish: () => '' }),
		release: () => {},
	});
	assert.equal(wrapped.redact('token=' + token), 'token=[redacted]');
	const redactor = wrapped.stream();
	assert.equal(
		redactor.push('🙂' + token.slice(0, 10)) +
			redactor.push(token.slice(10) + '✨') +
			redactor.finish(),
		'🙂[redacted]✨',
	);
	const guard = readFileSync(
		new URL(
			'../../../docker/terminay-bot/bin/terminay-shell-env',
			import.meta.url,
		),
		'utf8',
	).replace('/usr/local/bin/terminay-bot-mcp', `python3 '${adapter}'`);
	const shell = async () => {
		const child = spawn('/bin/bash', ['-c', guard + '\nprintf guarded-ok'], {
			env: { ...process.env, ...environment },
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let output = '';
		child.stdout.on('data', (b) => (output += b));
		child.stderr.resume();
		const [code] = await once(child, 'close');
		return { code, output };
	};
	// A live execution passes the gate without acquiring anything.
	assert.deepEqual(await shell(), { code: 0, output: 'guarded-ok' });
	// Both native tool paths must check that the capability is live before dispatching an app request.
	const launcher = fileURLToPath(
		new URL('../../../docker/terminay-bot/bin/terminay-app', import.meta.url),
	);
	const appSocket = '/tmp/terminay-app-test-' + sid + '.sock';
	const appLog = '/tmp/terminay-app-log-' + sid;
	const load = `import importlib.machinery; m=importlib.machinery.SourceFileLoader('apps',${JSON.stringify(launcher)}).load_module(); m.SOCKET=${JSON.stringify(appSocket)}; m.LOG_DIR=${JSON.stringify(appLog)}; `;
	const appServer = spawn('python3', ['-c', load + 'm.serve()'], {
		stdio: ['ignore', 'pipe', 'pipe'],
		detached: true,
	});
	t.after(() => {
		try {
			process.kill(-appServer.pid, 'SIGTERM');
		} catch {}
		rmSync(appSocket, { force: true });
		rmSync(appLog, { recursive: true, force: true });
	});
	// Wait for the socket, bounded by one deadline. Checking for it and then
	// watching for it misses a socket made between the two, so poll instead.
	const { existsSync } = await import('node:fs');
	const ready = Date.now() + 10_000;
	while (!existsSync(appSocket)) {
		if (Date.now() > ready) throw Error('app service readiness');
		if (appServer.exitCode !== null) throw Error(`app service exited ${appServer.exitCode}`);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const appClient = '/tmp/terminay-app-client-' + sid + '.py';
	writeFileSync(appClient, load + "m.request('true',[])");
	t.after(() => rmSync(appClient, { force: true }));
	const appCommand = `python3 '${appClient}'`;
	const claudeGuard = readFileSync(
		new URL(
			'../../../docker/terminay-bot/bin/terminay-tool-shell',
			import.meta.url,
		),
		'utf8',
	).replace(
		'/usr/local/bin/terminay-bot-mcp --check-work',
		`python3 '${adapter}' --check-work`,
	);
	const launch = async (kind, patch = {}) => {
		const args =
			kind === 'codex'
				? ['-c', guard + '\n' + appCommand]
				: ['-c', claudeGuard, 'tool-shell', appCommand];
		const child = spawn(kind === 'codex' ? '/bin/bash' : '/bin/sh', args, {
			env: { ...process.env, ...environment, ...patch },
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let output = '',
			stderr = '';
		child.stdout.on('data', (b) => (output += b));
		child.stderr.on('data', (b) => (stderr += b));
		const [code] = await once(child, 'close');
		return { code, output, stderr };
	};
	for (const kind of ['codex', 'claude']) {
		assert.notEqual(
			(await launch(kind, { TERMINAY_RUNTIME_TOKEN: '' })).code,
			0,
		);
		const launched = await launch(kind);
		assert.equal(launched.code, 0, kind + launched.stderr);
		assert.match(launched.output, /Launch requested/);
	}
	// Claude runs each command as `bash -c -l "<prefix> '<command>'"`, so the
	// outer bash sources BASH_ENV before the prefix gates the same command.
	// The first gate must not leave the second a socket without its token.
	const gateDir = mkdtempSync(join(tmpdir(), 'bot-gate-'));
	t.after(() => rmSync(gateDir, { recursive: true, force: true }));
	const envFile = join(gateDir, 'terminay-shell-env'),
		prefixFile = join(gateDir, 'terminay-tool-shell');
	writeFileSync(envFile, guard);
	writeFileSync(prefixFile, claudeGuard, { mode: 0o755 });
	const claudeShell = async (command) => {
		const child = spawn(
			'/bin/bash',
			['-c', '-l', `${prefixFile} '${command}'`],
			{
				env: { ...process.env, ...environment, BASH_ENV: envFile },
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		);
		let output = '',
			stderr = '';
		child.stdout.on('data', (b) => (output += b));
		child.stderr.on('data', (b) => (stderr += b));
		const [code] = await once(child, 'close');
		return { code, output, stderr };
	};
	for (const command of [
		'printf wrapped-ok',
		'bash -c "printf nested-ok"',
		'env | grep -c ^TERMINAY_RUNTIME_ || true',
	]) {
		const result = await claudeShell(command);
		assert.equal(result.code, 0, command + result.stderr);
		assert.doesNotMatch(result.stderr, /terminay-bot-mcp/);
	}
	assert.equal((await claudeShell('printf nested-ok')).output, 'nested-ok');
	assert.equal(
		(
			await claudeShell('env | grep -c ^TERMINAY_RUNTIME_ || true')
		).output.trim(),
		'0',
	);
	active = false;
	for (const kind of ['codex', 'claude'])
		assert.notEqual((await launch(kind)).code, 0);
	assert.notEqual((await claudeShell('printf revoked')).code, 0);
	const revoked = await request(4, 'tools/list');
	assert.ok(revoked.error);
	await bridge.close();
	assert.equal(unbound, true);
	assert.ok(
		killed.some(
			(command) => command[1] === '--kill' && command[2] === 'mcp-' + sid,
		),
	);
	client.stdin.end();
	lines.close();
});

test('relay startup stderr is bounded, redacted and survives cleanup failure', async () => {
	const { EventEmitter } = await import('node:events');
	const { PassThrough } = await import('node:stream');
	const stream = new EventEmitter();
	stream.stdin = new PassThrough();
	stream.stdout = new PassThrough();
	stream.stderr = new PassThrough();
	let killed = false;
	stream.kill = () => {
		killed = true;
	};
	const diagnostics = [];
	const runtime = {
		bindSecret: () => () => {},
		sanitizeSecrets: (_id, text) =>
			text.replaceAll('secret-value', '[redacted]'),
	};
	const driver = {
		execStream: () => {
			setImmediate(() => {
				stream.stderr.write('failed to bind: secret-value');
				stream.emit('close', 1);
			});
			return stream;
		},
		exec: async () => {
			throw new Error('secondary cleanup failure');
		},
	};
	await assert.rejects(
		openBotRuntimeBridge(
			driver,
			'abc123def456',
			'a'.repeat(24),
			runtime,
			(value) => diagnostics.push(value),
		),
		/relay closed before readiness: failed to bind: \[redacted\]/,
	);
	assert.equal(killed, true);
	assert.equal(diagnostics.length, 1);
	assert.ok(!diagnostics[0].includes('secret-value'));
});

test('the desktop MCP keeps the runtime pair out of everything it starts', async () => {
	const desktop = fileURLToPath(
		new URL(
			'../../../docker/terminay-bot/bin/terminay-desktop-mcp.mjs',
			import.meta.url,
		),
	);
	const child = spawn(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`await import(${JSON.stringify(desktop)}); const { execFileSync } = await import('node:child_process'); process.stdout.write(execFileSync('env', { encoding: 'utf8' }));`,
		],
		{
			env: {
				PATH: process.env.PATH,
				TERMINAY_RUNTIME_SOCKET: '/tmp/terminay-mcp-test.sock',
				TERMINAY_RUNTIME_TOKEN: 'a'.repeat(64),
			},
			stdio: ['ignore', 'pipe', 'inherit'],
		},
	);
	let output = '';
	child.stdout.on('data', (b) => (output += b));
	const [code] = await once(child, 'close');
	assert.equal(code, 0);
	assert.match(output, /^PATH=/m);
	assert.doesNotMatch(output, /TERMINAY_RUNTIME_/);
});
