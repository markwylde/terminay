import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const launcher = new URL(
	'../../../docker/terminay-bot/bin/terminay-run',
	import.meta.url,
).pathname;
function python(code) {
	const result = spawnSync(
		'python3',
		[
			'-c',
			`import importlib.machinery, importlib.util, os, tempfile, json, signal, stat, sys\nsys.dont_write_bytecode=True\nloader=importlib.machinery.SourceFileLoader('runner',${JSON.stringify(launcher)})\nspec=importlib.util.spec_from_loader(loader.name,loader)\nm=importlib.util.module_from_spec(spec)\nloader.exec_module(m)\n${code}`,
		],
		{ encoding: 'utf8' },
	);
	assert.equal(result.status, 0, result.stderr);
}
test('5.3 supervisor signals a matching leader group; stale group reuse signals only nonce members, and records survive failed cleanup', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.SESSIONS=d
    m.write_record('owned',{'pgid':100,'start':10,'nonce':'owned'})
    assert stat.S_IMODE(os.stat(d+'/owned').st_mode)==0o600
    m.start_time=lambda pid:10
    m.pgid_of=lambda pid:100
    m.sid_of=lambda pid:100
    m.running=lambda pid:True
    groups=[]
    m.os.killpg=lambda group,sig:groups.append((group,sig))
    m.wait_empty=lambda fn,seconds:True
    assert m.kill_session('owned')==0
    assert groups==[(100,signal.SIGTERM)]
    assert not os.path.exists(d+'/owned')
    m.write_record('stale',{'pgid':100,'start':9,'nonce':'owned'})
    m.session_members=lambda group:[100,101,102]
    m.has_nonce=lambda pid,nonce:pid==101
    hits=[]
    m.signal_pids=lambda fn,sig:hits.extend((pid,sig) for pid in fn())
    assert m.kill_session('stale')==0
    assert hits==[(101,signal.SIGTERM)] # reused leader and unrelated member survive
    m.write_record('stuck',{'pgid':100,'start':9,'nonce':'owned'})
    m.wait_empty=lambda fn,seconds:False
    assert m.kill_session('stuck')==1
    assert os.path.exists(d+'/stuck')
`);
});
test('5.3 ending a session survives a process being reaped as it is looked up', () => {
	// The kernel answers EINVAL in that instant, and ESRCH once it is over.
	python(`
import errno
def reaping(pid):
    raise OSError(errno.EINVAL,'Invalid argument')
m.os.pidfd_open=reaping
m.signal_pids(lambda:[100],signal.SIGTERM)
looks=iter([[100],[]])
assert m.wait_empty(lambda:next(looks),1)
def denied(pid):
    raise PermissionError(errno.EPERM,'Operation not permitted')
m.os.pidfd_open=denied
try:
    m.signal_pids(lambda:[100],signal.SIGTERM)
    raise AssertionError('another error must not be hidden')
except PermissionError:
    pass
`);
});
test('5.3 shipped supervisor has event-driven exit waits with no polling sleeps', async () => {
	const source = await readFile(launcher, 'utf8');
	assert.doesNotMatch(source, /time\.sleep|setInterval/);
	assert.match(source, /pidfd_open/);
	assert.match(source, /watcher\.select\(remaining\)/);
});
const realEngine = process.env.TERMINAY_BOT_INTEGRATION_ENGINE;
test('5.3 real engine: killing a supervised agent also removes its lingering tool child', {
	skip: !realEngine,
	timeout: 45000,
}, async (t) => {
	assert.ok(['docker', 'podman'].includes(realEngine));
	const name = `terminay-session-test-${process.pid}`;
	const run = (args, options = {}) => {
		const result = spawnSync(realEngine, args, {
			encoding: 'utf8',
			timeout: 25000,
			...options,
		});
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	};
	t.after(() => spawnSync(realEngine, ['rm', '-f', name], { timeout: 10000 }));
	run([
		'run',
		'-d',
		// A reaper as PID 1, as terminay-init is in a real bot; otherwise a
		// killed orphan stays visible as a zombie.
		'--init',
		'--pull',
		'never',
		'--network',
		'none',
		'--name',
		name,
		'--entrypoint',
		'tail',
		'terminay-bot:local',
		'-f',
		'/dev/null',
	]);
	run(['cp', launcher, `${name}:/usr/local/bin/terminay-run`]);
	const child = spawn(realEngine, [
		'exec',
		'-i',
		'-u',
		'root',
		name,
		'terminay-run',
		'testsid',
		'--',
		'python3',
		'-u',
		'-c',
		"import os,subprocess,sys; p=subprocess.Popen(['sleep','300']); print(p.pid,flush=True);sys.stdin.read()",
	]);
	t.after(() => child.kill('SIGKILL'));
	const [output] = await once(child.stdout, 'data');
	const toolPid = output.toString().trim();
	assert.match(toolPid, /^\d+$/);
	run(['exec', '-u', 'root', name, 'terminay-run', '--kill', 'testsid']);
	assert.equal(
		run([
			'exec',
			'-u',
			'root',
			name,
			'python3',
			'-c',
			`import os; print(os.path.exists('/proc/${toolPid}'))`,
		]),
		'False',
	);
	assert.equal(
		run([
			'exec',
			'-u',
			'root',
			name,
			'python3',
			'-c',
			"import os; print(os.path.exists('/run/terminay/sessions/testsid'))",
		]),
		'False',
	);
});
// @covers bot-cli-runtime: Native execution termination confirms process cleanup
test('5.3 credential lease is released exactly once and only after supervisor confirmation', async (t) => {
	const { BotAgentProcess } = await import('../dist/botService/index.js');
	const { agent, credential, until } = await import(
		'./fixtures/bot-test-runtime.mjs'
	);
	const { EventEmitter } = await import('node:events');
	let released = 0,
		confirm;
	const events = new EventEmitter();
	let child;
	const owner = new BotAgentProcess({
		botId: 'abc123def456',
		sessionId: '123456789012345678901234',
		snapshot: {
			agentId: agent.id,
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			instructions: '',
			context: '',
		},
		agent,
		credential: credential('secret', () => released++),
		loadId: null,
		launch: async () => ({ args: [], env: {} }),
		onClient() {},
		driver: {
			async exec() {
				await new Promise((resolve) => {
					confirm = resolve;
					events.emit('kill');
				});
			},
		},
		spawn() {
			child = spawn(
				process.execPath,
				[new URL('./fixtures/bot-native.mjs', import.meta.url).pathname],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			);
			return child;
		},
	});
	t.after(() => child?.kill('SIGKILL'));
	await owner.open();
	const pending = until(events, 'kill', () => !!confirm);
	const closing = owner.close('end');
	await pending;
	assert.equal(released, 0);
	confirm();
	await closing;
	assert.equal(released, 1);
	await owner.close('end');
	assert.equal(released, 1);
});

test('the background ceiling setting reaches the launched agent', async (t) => {
	const { BotAgentProcess } = await import('../dist/botService/index.js');
	const { agent, credential } = await import('./fixtures/bot-test-runtime.mjs');
	let child;
	let launched;
	const owner = new BotAgentProcess({
		botId: 'abc123def456',
		sessionId: '123456789012345678901234',
		snapshot: {
			agentId: agent.id,
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			instructions: '',
			context: '',
		},
		agent: {
			...agent,
			launchEnvironment: { CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0' },
		},
		credential: credential('secret', () => {}),
		loadId: null,
		launch: async () => ({ args: [], env: {} }),
		onClient() {},
		driver: { exec: async () => {} },
		spawn(_command, environment) {
			launched = environment;
			child = spawn(
				process.execPath,
				[new URL('./fixtures/bot-native.mjs', import.meta.url).pathname],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			);
			return child;
		},
	});
	t.after(() => child?.kill('SIGKILL'));
	await owner.open();
	assert.equal(launched.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, '0');
	await owner.close('end');
});

// @covers bot-cli-runtime: Claude Code work executions offer the Artifact tool by default
test('a remember process launches Claude with every tool off, no MCP servers and its own model', async (t) => {
	const { BotAgentProcess } = await import('../dist/botService/index.js');
	const { agent, credential } = await import('./fixtures/bot-test-runtime.mjs');
	let child;
	const commands = [];
	const environments = [];
	const options = (purpose) => ({
		botId: 'abc123def456',
		sessionId: '123456789012345678901234',
		snapshot: {
			agentId: agent.id,
			modelId: 'opus',
			signIn: { kind: 'none' },
			approvalMode: 'ask',
			instructions: '',
			context: '',
		},
		agent,
		credential: credential('secret', () => {}),
		mcpServers: [
			{ name: 'terminay_bot', command: 'terminay-bot-mcp', args: [], env: [] },
		],
		...(purpose ? { purpose, modelId: 'haiku' } : {}),
		loadId: null,
		launch: async () => ({ args: [], env: {} }),
		onClient() {},
		driver: { exec: async () => {} },
		spawn(command, environment) {
			commands.push(command);
			environments.push(environment);
			child = spawn(
				process.execPath,
				[new URL('./fixtures/bot-native.mjs', import.meta.url).pathname],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			);
			return child;
		},
	});
	t.after(() => child?.kill('SIGKILL'));
	for (const purpose of ['remember', undefined]) {
		const owner = new BotAgentProcess(options(purpose));
		await owner.open();
		await owner.close('end');
	}
	const [remember, work] = commands;
	const value = (args, flag) => args[args.indexOf(flag) + 1];
	assert.equal(value(remember, '--tools'), '');
	assert.deepEqual(JSON.parse(value(remember, '--mcp-config')), {
		mcpServers: {},
	});
	assert.equal(value(remember, '--model'), 'haiku');
	// The same process for work keeps its tools, its server and the bot model.
	assert.ok(!work.includes('--tools'));
	assert.ok(JSON.parse(value(work, '--mcp-config')).mcpServers.terminay_bot);
	assert.equal(value(work, '--model'), 'opus');
	// Issue #107: a work launch turns Claude Code's Artifact tool on, as a
	// default in its environment the bot's own settings can override, never
	// pinned in --settings; a remember launch does not.
	const [rememberEnv, workEnv] = environments;
	assert.equal(workEnv.CLAUDE_CODE_ARTIFACT, '1');
	assert.equal(rememberEnv.CLAUDE_CODE_ARTIFACT, undefined);
	assert.equal(
		JSON.parse(value(work, '--settings')).env?.CLAUDE_CODE_ARTIFACT,
		undefined,
	);
});

// Issue #827 / ADR-0172: a work launch pins Terminay's public launch
// environment and native memory over the bot's own settings, and never puts a
// secret in argv.
test('a work process pins the declared launch environment, never a secret', async (t) => {
	const { BotAgentProcess } = await import('../dist/botService/index.js');
	const { agent, credential } = await import('./fixtures/bot-test-runtime.mjs');
	let child;
	let command;
	const owner = new BotAgentProcess({
		botId: 'abc123def456',
		sessionId: '123456789012345678901234',
		snapshot: {
			agentId: agent.id,
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'ask',
			instructions: '',
			context: '',
		},
		agent: {
			...agent,
			launchEnvironment: {
				CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
			},
			nativeMemory: { directory: '.claude/projects/-home-bot/memory' },
		},
		credential: credential('credential-secret', () => {}),
		sessionEnvironment: { TERMINAY_RUNTIME_TOKEN: 'runtime-secret' },
		loadId: null,
		launch: async () => ({ args: [], env: {} }),
		onClient() {},
		driver: { exec: async () => {} },
		spawn(launched) {
			command = launched;
			child = spawn(
				process.execPath,
				[new URL('./fixtures/bot-native.mjs', import.meta.url).pathname],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			);
			return child;
		},
	});
	t.after(() => child?.kill('SIGKILL'));
	await owner.open();
	await owner.close('end');
	const argv = command.join('\n');
	assert.ok(!argv.includes('credential-secret'));
	assert.ok(!argv.includes('runtime-secret'));
	assert.ok(!command.includes('--strict-mcp-config'));
	assert.ok(!command.includes('--setting-sources'));
	const settings = JSON.parse(command[command.indexOf('--settings') + 1]);
	assert.deepEqual(settings.env, {
		TERMINAY_CREDENTIAL_VARIABLES: 'FAKE_KEY',
		CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
		CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0',
	});
	assert.equal(
		settings.autoMemoryDirectory,
		'/home/bot/.claude/projects/-home-bot/memory',
	);
});

test('native interrupt targets owned children and preserves the supervisor record', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.SESSIONS=d
    m.write_record('owned',{'pgid':100,'start':10,'nonce':'owned'})
    m.start_time=lambda pid:10
    m.pgid_of=lambda pid:100
    m.sid_of=lambda pid:100
    m.running=lambda pid:True
    m.session_members=lambda pgid,exclude=():[pid for pid in [100,101,102] if pid not in exclude]
    hits=[]
    m.signal_pids=lambda fn,sig:hits.extend((pid,sig) for pid in fn())
    assert m.interrupt_session('owned')==0
    assert hits==[(101,signal.SIGINT),(102,signal.SIGINT)]
    assert os.path.exists(d+'/owned')
    m.start_time=lambda pid:99
    m.has_nonce=lambda pid,nonce:pid==101
    hits.clear()
    assert m.interrupt_session('owned')==0
    assert hits==[(101,signal.SIGINT)]
    assert os.path.exists(d+'/owned')
`);
});

test('a session counts every process in the supervisor’s kernel session, whatever its process group', () => {
	python(`
stat={100:(100,100),101:(101,100),102:(102,100),103:(100,300),104:(104,104)}
m.all_pids=lambda:list(stat)
m.pgid_of=lambda pid:stat[pid][0]
m.sid_of=lambda pid:stat[pid][1]
m.running=lambda pid:True
# 101 and 102 are jobs an interactive shell moved into groups of their own;
# 103 shares the leader's group number but not its session; 104 left with setsid.
assert m.session_members(100)==[100,101,102]
assert m.session_members(100,exclude=(100,))==[101,102]
`);
});
test('the supervisor hands the exec terminal to its own session instead of forcing it', async () => {
	const source = await readFile(launcher, 'utf8');
	const released = source.indexOf('termios.TIOCNOTTY');
	assert.ok(released > 0);
	assert.ok(released < source.indexOf('pid = os.fork()'));
	assert.ok(
		source.indexOf('os.setsid()') < source.indexOf('termios.TIOCSCTTY, force'),
	);
});

// @covers extension-platform: The host runs bot agents through native CLI drivers
test('a bot agent starts only inside its container, under the session supervisor, with its declared model', async (t) => {
	const { BotAgentProcess } = await import('../dist/botService/index.js');
	const { agent, credential } = await import('./fixtures/bot-test-runtime.mjs');
	const streams = [];
	const execs = [];
	let child;
	const driver = {
		// Stands in for the engine's exec into the container; the fixture plays
		// the agent at the other end of it.
		execStream(container, command, options) {
			streams.push({ container, command, options });
			child = spawn(
				process.execPath,
				[new URL('./fixtures/bot-native.mjs', import.meta.url).pathname],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			);
			return child;
		},
		exec: async (container, command, options) => {
			execs.push({ container, command, options });
		},
	};
	const owner = new BotAgentProcess({
		botId: 'abc123def456',
		sessionId: '123456789012345678901234',
		snapshot: {
			agentId: agent.id,
			modelId: 'opus',
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			instructions: '',
			context: '',
		},
		agent,
		credential: credential('credential-secret', () => {}),
		loadId: null,
		launch: async () => ({ args: [], env: {} }),
		onClient() {},
		driver,
	});
	t.after(() => child?.kill('SIGKILL'));
	await owner.open();
	await owner.close('end');

	assert.equal(streams.length, 1, 'the agent was started once, through the engine');
	const [{ container, command, options }] = streams;
	assert.equal(container, 'terminay-bot-abc123def456');
	// The in-container session supervisor runs the CLI itself, as `bot`.
	assert.deepEqual(command.slice(0, 4), ['terminay-run', '123456789012345678901234', '--', 'claude']);
	for (const shell of ['sh', 'bash', '-c', '/bin/sh'])
		assert.equal(command.includes(shell), false, `no shell: ${shell}`);
	assert.equal(command[command.indexOf('--model') + 1], 'opus');
	assert.equal(command.join('\n').includes('credential-secret'), false);
	assert.equal(options.env.FAKE_KEY, 'credential-secret', 'the credential travels only in the exec request');
	// Ending it asks the same supervisor to confirm the session's processes are gone.
	assert.ok(
		execs.some(
			(exec) =>
				exec.container === 'terminay-bot-abc123def456' &&
				exec.command.join(' ') === 'terminay-run --kill 123456789012345678901234',
		),
	);
});
