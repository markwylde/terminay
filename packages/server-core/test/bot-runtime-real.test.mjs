import './bot-sources-real.test.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import agentsPackage from '../../../extensions/builtin-agents/package.json' with {
	type: 'json',
};
import { BotAgentProcess } from '../dist/botService/agentProcess.js';
import { BOT_BROWSER_SECCOMP } from '../dist/botService/browserSandbox.js';
import { copyCodexLogin } from '../dist/botService/codexLogin.js';
import { BotEngine } from '../dist/botService/engine.js';
import {
	BotEnvironmentService,
	BotMemories,
	BotService,
	BotSessionStore,
	BotStore,
} from '../dist/botService/index.js';
import { nativeBotModels } from '../dist/botService/models.js';
import {
	modelServer,
	preFixToolShell,
} from './fixtures/bot-anthropic-model.mjs';

const claude = agentsPackage.terminay.contributes.botAgents.find(
	(agent) => agent.nativeDriver === 'claude-code-cli',
);

import { openBotRuntimeBridge } from '../dist/botService/runtimeBridge.js';

const image = process.env.TERMINAY_BOT_MCP_SMOKE_IMAGE;
if (process.env.TERMINAY_BOT_MCP_REQUIRED === '1') {
	assert.ok(
		image,
		'required bot MCP CI must supply the freshly built production image',
	);
}
const options = { skip: !image, timeout: 180000 };
async function deadline(promise, ms) {
	let timer;
	try {
		return await Promise.race([
			promise,
			new Promise((_, reject) => {
				timer = setTimeout(
					() => reject(Error('MCP catalog handshake deadline')),
					ms,
				);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}
async function container(work, managed = false) {
	const botId = randomBytes(6).toString('hex'),
		sessionId = randomBytes(12).toString('hex');
	const name = `terminay-bot-${botId}`;
	const profileRoot = await mkdtemp(join(tmpdir(), 'bot-sandbox-'));
	const profilePath = join(profileRoot, 'seccomp.json');
	await writeFile(profilePath, JSON.stringify(BOT_BROWSER_SECCOMP));
	let pin;
	const engine = new BotEngine({
		load: async () => pin,
		save: async (value) => {
			pin = value;
		},
	});
	try {
		const selected = (await engine.discover()).find(
			(candidate) => candidate.available,
		);
		assert.ok(selected, 'a local Unix-socket container engine is required');
		assert.equal(
			(await engine.check(selected.details.pin.kind)).available,
			true,
		);
		execFileSync(
			'docker',
			[
				'run',
				'-d',
				'--network',
				'none',
				...(selected.details.pin.kind === 'docker'
					? ['--security-opt', `seccomp=${profilePath}`]
					: []),
				'--cpus',
				'2',
				'--memory',
				'2g',
				'--pids-limit',
				'256',
				'--name',
				name,
				'--label',
				'terminay.role=helper',
				...(managed
					? [
							'--label',
							'terminay.managed=1',
							'--label',
							'terminay.server=test-' + botId,
							'--label',
							'terminay.bot=' + botId,
						]
					: []),
				'--entrypoint',
				'/bin/sleep',
				image,
				'infinity',
			],
			{ stdio: ['ignore', 'ignore', 'inherit'] },
		);
		const driver = engine.driver;
		assert.equal(
			(await driver.exec(name, ['id', '-u'], { user: 'root' })).trim(),
			'0',
		);
		const botUid = Number(
			(await driver.exec(name, ['id', '-u'], { user: 'bot' })).trim(),
		);
		assert.ok(
			botUid > 0,
			'the adapter must genuinely execute as a non-root account',
		);
		await work({ driver, botId, sessionId, name, botUid });
	} finally {
		engine.close();
		await rm(profileRoot, { recursive: true, force: true });
		try {
			execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
		} catch {
			/* Creation may have failed. */
		}
	}
}
function runtime(sessionId) {
	const calls = [],
		state = { requests: 0, unbound: false, revoked: false };
	return {
		calls,
		state,
		bindSecret: (id) => {
			assert.equal(id, sessionId);
			return () => {
				state.unbound = true;
			};
		},
		sanitizeSecrets: (_id, value) => value,
		assert: (id) => {
			assert.equal(id, sessionId);
			state.requests++;
			if (state.revoked)
				throw Error('Execution capability is no longer active');
		},
		call: async (id, tool, args) => {
			assert.equal(id, sessionId);
			calls.push({ tool, args });
			return tool === 'chat_post' ? { posted: true } : { items: [] };
		},
	};
}
const ownership = `import os,pwd,stat,sys,json
owner=pwd.getpwnam('bot');s=os.stat(sys.argv[1])
assert owner.pw_uid>0
assert (s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))==(owner.pw_uid,owner.pw_gid,0o600),(s.st_uid,s.st_gid,stat.S_IMODE(s.st_mode))
uids=[]
for pid in os.listdir('/proc'):
 if not pid.isdigit():continue
 try:
  argv=open('/proc/'+pid+'/cmdline','rb').read().split(b'\\0')
  if len(argv)>2 and argv[1].endswith(b'/terminay-mcp-relay') and argv[2].decode()==sys.argv[2]:
   status=open('/proc/'+pid+'/status').read();uids.append(int(status.split('Uid:')[1].split()[0]))
 except (FileNotFoundError,ProcessLookupError):pass
assert uids==[int(sys.argv[3])],uids
print(json.dumps({'uid':s.st_uid,'gid':s.st_gid,'mode':stat.S_IMODE(s.st_mode),'relayUids':uids}))
`;
const toolProbe = `import subprocess,json,os,pwd
assert os.geteuid()==pwd.getpwnam('bot').pw_uid and os.geteuid()!=0
p=subprocess.Popen(['/usr/local/bin/terminay-bot-mcp'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
for ident,name,args in [(1,'chat_list',{}),(2,'chat_post',{'text':'real socket reply','key':'ownership-test'})]:
 p.stdin.write(json.dumps({'jsonrpc':'2.0','id':ident,'method':'tools/call','params':{'name':name,'arguments':args}})+'\\n');p.stdin.flush()
 result=json.loads(p.stdout.readline());assert 'result' in result,result
p.stdin.close();p.wait(timeout=10)
`;

for (const launch of ['supervised', 'direct-root']) {
	test(
		`real bot image: ${launch} relay has a private bot-owned socket and bot-user tools can read/post`,
		options,
		async () =>
			container(async ({ driver, botId, sessionId, name, botUid }) => {
				const rpc = runtime(sessionId);
				let resolveConnected;
				const connected = new Promise((resolve) => {
					resolveConnected = resolve;
				});
				let bridge, runner;
				const transport =
					launch === 'direct-root'
						? {
								...driver,
								execStream: (name, _command, options) =>
									driver.execStream(name, ['terminay-mcp-relay', sessionId], {
										...options,
										user: 'root',
									}),
								exec: (...args) => driver.exec(...args),
							}
						: driver;
				try {
					bridge = await openBotRuntimeBridge(
						transport,
						botId,
						sessionId,
						rpc,
						(value) => {
							if (value.includes('connected to terminay_bot'))
								resolveConnected();
						},
					);
					const checked = JSON.parse(
						await driver.exec(
							name,
							[
								'python3',
								'-c',
								ownership,
								bridge.environment.TERMINAY_RUNTIME_SOCKET,
								sessionId,
								String(launch === 'direct-root' ? 0 : botUid),
							],
							{ user: 'root' },
						),
					);
					assert.equal(checked.uid, botUid);
					assert.equal(checked.mode, 0o600);
					await driver.exec(name, ['python3', '-c', toolProbe], {
						user: 'bot',
						env: bridge.environment,
						environmentNames: Object.keys(bridge.environment),
						deadlineMs: 15000,
					});
					assert.deepEqual(
						rpc.calls.map((call) => call.tool),
						['chat_list', 'chat_post'],
					);
					assert.equal(rpc.calls[1].args.text, 'real socket reply');
					if (launch === 'supervised') {
						const output = [];
						const credential = {
							environment: { ANTHROPIC_API_KEY: 'invalid-offline-smoke-key' },
							redact: (value) => value,
							stream: () => ({ push: (value) => value, finish: () => '' }),
							release() {},
						};
						runner = new BotAgentProcess({
							driver,
							botId,
							sessionId,
							agent: claude,
							snapshot: {
								modelId: null,
								approvalMode: 'autonomous',
								signIn: { kind: 'none' },
							},
							loadId: null,
							credential: bridge.wrapCredential(credential),
							sessionEnvironment: bridge.environment,
							mcpServers: bridge.servers,
							launch: async () => ({ args: [], env: {} }),
							onClient: (client) =>
								client.on('runner', (value) => output.push(value)),
						});
						await runner.open();
						await deadline(connected, 10000);
						bridge.assertConnected();
						assert.doesNotMatch(
							output.join(''),
							/MCP server.*failed to start/i,
						);
					}
				} finally {
					await runner?.close('end');
					await bridge?.close().catch(() => undefined);
				}
			}),
	);
}

test(
	'real bot image: inaccessible root-only socket fails bot-user preflight and reports EACCES stderr',
	options,
	async () =>
		container(async ({ driver, botId, sessionId, name }) => {
			const rpc = runtime(sessionId),
				diagnostics = [];
			const transport = {
				execStream: (...args) => driver.execStream(...args),
				exec: async (container, command, options) => {
					if (command[0] === '/usr/local/bin/terminay-bot-mcp') {
						await driver.exec(
							name,
							[
								'python3',
								'-c',
								'import os,sys;os.chown(sys.argv[1],0,0);os.chmod(sys.argv[1],0o600)',
								options.env.TERMINAY_RUNTIME_SOCKET,
							],
							{ user: 'root' },
						);
					}
					return driver.exec(container, command, options);
				},
			};
			await assert.rejects(
				openBotRuntimeBridge(transport, botId, sessionId, rpc, (value) =>
					diagnostics.push(value),
				),
				(error) =>
					error.code === 'adapter-lasting' &&
					/could not use its runtime socket/.test(error.message) &&
					!/[Rr]ebuild/.test(error.message),
			);
			assert.match(diagnostics.join('\n'), /runtime socket permission denied/);
			assert.equal(rpc.state.unbound, true);
		}),
);

test(
	'real shell prefix bootstraps only the exact adapter, strips credentials and preserves the work gate',
	options,
	async () =>
		container(async ({ driver, botId, sessionId, name }) => {
			const rpc = runtime(sessionId),
				diagnostics = [];
			const bridge = await openBotRuntimeBridge(
				driver,
				botId,
				sessionId,
				rpc,
				(value) => diagnostics.push(value),
			);
			const env = {
				...bridge.environment,
				ANTHROPIC_API_KEY: 'provider-secret',
				TERMINAY_CREDENTIAL_VARIABLES: 'ANTHROPIC_API_KEY',
			};
			const exec = (args) =>
				driver.exec(name, args, {
					user: 'bot',
					env,
					environmentNames: Object.keys(env),
					deadlineMs: 15000,
				});
			try {
				assert.throws(
					() => bridge.assertConnected(),
					/did not connect/,
					'a direct preflight is not provider startup',
				);
				// Only the exact adapter commands skip the gate: every variant is
				// refused once the capability is revoked.
				rpc.state.revoked = true;
				for (const command of [
					'printf should-not-run',
					'/usr/local/bin/terminay-bot-mcp --help',
					'/usr/local/bin/terminay-bot-mcp; printf bypass',
					'"/usr/local/bin/terminay-bot-mcp" && printf bypass',
					'env /usr/local/bin/terminay-bot-mcp',
				]) {
					await assert.rejects(
						exec(['/usr/local/bin/terminay-tool-shell', command]),
					);
				}
				await assert.rejects(
					exec([
						'/usr/local/bin/terminay-tool-shell',
						'/usr/local/bin/terminay-bot-mcp',
						'extra-argument',
					]),
				);
				rpc.state.revoked = false;
				// A variant that runs while live never sees the runtime token.
				await assert.rejects(
					exec([
						'/usr/local/bin/terminay-tool-shell',
						'/usr/local/bin/terminay-bot-mcp --check-work',
					]),
				);
				const probe = `import subprocess,json,os,sys
p=subprocess.Popen(['/usr/local/bin/terminay-tool-shell',sys.argv[1]],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
for ident,method,params in [(1,'initialize',{'protocolVersion':'2025-03-26','clientInfo':{'name':'prefix-test','version':'1'},'capabilities':{}}),(2,'tools/list',{}),(3,'tools/call',{'name':'chat_list','arguments':{}}),(4,'tools/call',{'name':'chat_post','arguments':{'text':'prefixed reply','key':'prefix'}})]:
 p.stdin.write(json.dumps({'jsonrpc':'2.0','id':ident,'method':method,'params':params})+'\\n');p.stdin.flush()
 line=p.stdout.readline();assert line,'adapter closed before response'
 response=json.loads(line);assert 'result' in response,response
 if method=='tools/list':assert any(t['name']=='sessions_list' for t in response['result']['tools']) and not any(t['name'].startswith('work_') for t in response['result']['tools'])
 if ident==1:
  environment=open('/proc/'+str(p.pid)+'/environ','rb').read().split(b'\\0')
  assert not any(e.startswith(b'ANTHROPIC_API_KEY=') or e.startswith(b'BASH_ENV=') for e in environment),environment
  assert any(e.startswith(b'TERMINAY_RUNTIME_TOKEN=') for e in environment)
p.stdin.close();assert p.wait(timeout=10)==0
`;
				for (const command of [
					'/usr/local/bin/terminay-bot-mcp',
					"'/usr/local/bin/terminay-bot-mcp'",
					'"/usr/local/bin/terminay-bot-mcp"',
				]) {
					await exec(['python3', '-c', probe, command]);
				}
				bridge.assertConnected();
				// A live execution runs shell commands without acquiring anything.
				assert.equal(
					await exec([
						'/usr/local/bin/terminay-tool-shell',
						`printf '%s|%s|%s' "\${ANTHROPIC_API_KEY-unset}" "\${TERMINAY_RUNTIME_TOKEN-unset}" "\${BASH_ENV-unset}"`,
					]),
					'unset|unset|unset',
				);
				// Launched as Claude launches it, through the shell prefix, the desktop
				// MCP gates each tool call on the same liveness check.
				const desktopCall = `import subprocess,json,sys
p=subprocess.Popen(['/usr/local/bin/terminay-tool-shell','/usr/local/bin/terminay-desktop-mcp.mjs --endpoint=http://127.0.0.1:9223'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
p.stdin.write(json.dumps({'jsonrpc':'2.0','id':1,'method':'tools/call','params':{'name':'screenshot','arguments':{}}})+'\\n');p.stdin.flush()
print(p.stdout.readline());p.stdin.close();p.wait(timeout=20)
`;
				const live = await exec(['python3', '-c', desktopCall]);
				assert.doesNotMatch(live, /no longer active/, live);
				rpc.state.revoked = true;
				await assert.rejects(
					exec(['/usr/local/bin/terminay-tool-shell', 'printf revoked']),
				);
				assert.match(
					await exec(['python3', '-c', desktopCall]),
					/This execution is no longer active/,
				);
				rpc.state.revoked = false;
				assert.match(
					diagnostics.join('\n'),
					/connected to terminay_bot and loaded its tools/,
				);
			} finally {
				await bridge.close();
			}
		}),
);

for (const brokenPrefix of [false, true]) {
	test(
		`real Claude chat: ${brokenPrefix ? 'failed MCP launch is visible and cannot complete' : 'hi posts a durable reply through MCP and gated shell'}`,
		options,
		async () =>
			container(async ({ driver, name }) => {
				const root = await mkdtemp(join(tmpdir(), 'bot-claude-chat-'));
				let service, model;
				try {
					if (brokenPrefix)
						await driver.exec(
							name,
							['/bin/sh', '-c', 'cat > /usr/local/bin/terminay-tool-shell'],
							{ user: 'root', input: preFixToolShell },
						);
					model = driver.execStream(
						name,
						['python3', '-u', '-c', modelServer],
						{ user: 'bot' },
					);
					const lines = createInterface({ input: model.stdout }),
						iterator = lines[Symbol.asyncIterator]();
					const ready = JSON.parse((await iterator.next()).value);
					const modelCalls = [];
					const collect = (async () => {
						for await (const line of iterator)
							modelCalls.push(JSON.parse(line));
					})();
					collect.catch(() => {});
					const bots = new BotStore(join(root, 'bots.json')),
						sessions = new BotSessionStore(join(root, 'sessions'));
					const memories = new BotMemories(
						{
							acquire: async () => ({
								list: async () => [],
								readText: async () => '',
								release() {},
								watch: () => () => {},
							}),
						},
						bots,
					);
					const transport = {
						...driver,
						exec: (_name, ...args) => driver.exec(name, ...args),
						execStream: (_name, ...args) => driver.execStream(name, ...args),
					};
					service = new BotService(bots, sessions, memories, {
						driver: async () => transport,
						agents: {
							botAgentContributions: () => [
								{ extensionId: 'builtin', contribution: claude },
							],
							botAgentModels: async () => ({ available: true, value: [] }),
							botAgentStatus: async () => ({
								available: true,
								value: { state: 'ready' },
							}),
							botAgentLaunch: async () => ({
								available: true,
								value: {
									args: [],
									env: {
										ANTHROPIC_BASE_URL: `http://127.0.0.1:${ready.port}`,
										CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
									},
								},
							}),
						},
						environment: {
							register() {},
							prepareSession: async () => ({}),
							remove: async () => {},
							stop: async () => {},
							reconcileAll: async () => {},
							state: () => 'running',
						},
						credentials: {
							acquire: async () => ({
								environment: { ANTHROPIC_API_KEY: 'local-fixture-key' },
								redact: (v) => v.replaceAll('local-fixture-key', '[redacted]'),
								stream: () => ({ push: (v) => v, finish: () => '' }),
								release() {},
							}),
						},
						removeHelpers: async () => {},
						activity() {},
					});
					let workChecks = 0;
					const assertLive = service.runtime.assert.bind(service.runtime);
					service.runtime.assert = (id) => {
						workChecks++;
						return assertLive(id);
					};
					await service.reconcile();
					const bot = await service.save({
						name: 'Real Claude Chat',
						agentId: claude.id,
						approvalMode: 'autonomous',
						signIn: { kind: 'token', environmentVariable: 'ANTHROPIC_API_KEY' },
					});
					const { sessionId } = await service.send(bot.id, 'hi');
					await new Promise((resolve, reject) => {
						const timer = setTimeout(() => {
							service.off('changed', check);
							reject(
								Error(
									'Claude chat deadline: ' +
										JSON.stringify(sessions.get(sessionId)),
								),
							);
						}, 100000);
						function check() {
							if (
								['completed', 'failed'].includes(sessions.get(sessionId).state)
							) {
								clearTimeout(timer);
								service.off('changed', check);
								resolve();
							}
						}
						service.on('changed', check);
						check();
					});
					const session = sessions.get(sessionId);
					if (brokenPrefix) {
						assert.ok(
							workChecks > 0,
							'the original work gate must actually reject MCP bootstrap',
						);
						assert.equal(session.state, 'failed', session.runnerOutput);
						assert.match(session.reason, /did not connect to terminay_bot/);
						assert.match(session.runnerOutput, /MCP startup details/);
					} else {
						assert.equal(session.state, 'completed', session.runnerOutput);
						assert.match(
							session.runnerOutput,
							/connected to terminay_bot and loaded its tools/,
						);
						const messages = service.messages.list(bot.id).items;
						assert.ok(
							messages.some(
								(m) =>
									m.author === 'bot' &&
									m.excerpt === 'Hello from the real Claude MCP path',
							),
							JSON.stringify({
								messages,
								modelCalls,
								updates: session.updates.filter(
									(u) => u.sessionUpdate !== 'available_commands_update',
								),
								runner: session.runnerOutput,
							}),
						);
						const calls = JSON.stringify(modelCalls.flatMap((c) => c.results));
						assert.ok(
							modelCalls.some(
								(c) =>
									c.tools.includes('mcp__terminay_bot__chat_post') ||
									JSON.stringify(c.results).includes(
										'mcp__terminay_bot__chat_post',
									),
							),
						);
						assert.match(calls, /shell-token=unset provider-key=unset/);
						// Claude's later commands, including a nested shell, keep working.
						assert.match(calls, /second-shell=ok nested=ok/);
						assert.doesNotMatch(calls, /terminay-bot-mcp:/);
						assert.doesNotMatch(
							JSON.stringify(session.updates),
							/MCP server.*failed to start|CONNECTION_CLOSED/,
						);
					}
				} finally {
					await service?.shutdown();
					model?.kill();
					await rm(root, { recursive: true, force: true });
				}
			}),
	);
}

test(
	'real bot image: the adapter check exits 69 for a missing socket and 75 for a socket that never answers',
	options,
	async () =>
		container(async ({ driver, name }) => {
			const token = 'a'.repeat(64);
			const check = async (socket) => {
				try {
					await driver.exec(
						name,
						['/usr/local/bin/terminay-bot-mcp', '--check-runtime'],
						{
							user: 'bot',
							env: {
								TERMINAY_RUNTIME_SOCKET: socket,
								TERMINAY_RUNTIME_TOKEN: token,
							},
							environmentNames: [
								'TERMINAY_RUNTIME_SOCKET',
								'TERMINAY_RUNTIME_TOKEN',
							],
							deadlineMs: 30000,
						},
					);
					return 0;
				} catch (error) {
					return error.exitCode;
				}
			};
			assert.equal(await check('/tmp/terminay-mcp-missing.sock'), 69);
			// A listener that accepts and never answers: the adapter's own
			// 10-second timeout fires and reports a temporary problem.
			await driver.exec(
				name,
				[
					'sh',
					'-c',
					"nohup python3 -c \"import socket,time;s=socket.socket(socket.AF_UNIX);s.bind('/tmp/terminay-mcp-silent.sock');import os;os.chmod('/tmp/terminay-mcp-silent.sock',0o777);s.listen(4);c=[];[c.append(s.accept()) for _ in range(4)];time.sleep(60)\" >/dev/null 2>&1 &",
				],
				{ user: 'root' },
			);
			await new Promise((resolve) => setTimeout(resolve, 1000));
			assert.equal(await check('/tmp/terminay-mcp-silent.sock'), 75);
		}),
);

// Native-load compatibility for the pinned Claude Code `runtimeVersion`
// (ADR-0151): it must pass again whenever that version changes. It needs a
// real sign-in token and the network, so it runs only where one is supplied.
const canaryToken = process.env.TERMINAY_BOT_CANARY_OAUTH_TOKEN;
test('real Claude memory canary: after prepareSession a fresh session quotes a line of memories/MEMORY.md', {
	skip: !image || !canaryToken,
	timeout: 240000,
}, async () => {
	const botId = randomBytes(6).toString('hex'),
		sessionId = randomBytes(12).toString('hex'),
		serverId = 'memory-canary',
		canary = `canary-${randomBytes(4).toString('hex')}`;
	// The production code names the container terminay-bot-<id>; this test
	// runs a throwaway one under its own name.
	const production = `terminay-bot-${botId}`,
		name = `evaltest-memory-canary-${botId}`;
	let pin;
	const engine = new BotEngine({
		load: async () => pin,
		save: async (value) => {
			pin = value;
		},
	});
	let environment, runner;
	try {
		const selected = (await engine.discover()).find(
			(candidate) => candidate.available,
		);
		assert.ok(selected, 'a local Unix-socket container engine is required');
		await engine.check(selected.details.pin.kind);
		const real = engine.driver;
		const rename = (value) => (value === production ? name : value);
		const driver = {
			...real,
			inspect: (kind, target, ...rest) =>
				real.inspect(kind, rename(target), ...rest),
			exec: (target, ...rest) => real.exec(rename(target), ...rest),
			execStream: (target, ...rest) => real.execStream(rename(target), ...rest),
		};
		execFileSync(
			'docker',
			[
				'run',
				'-d',
				'--cpus',
				'2',
				'--memory',
				'2g',
				'--pids-limit',
				'256',
				'--name',
				name,
				'--label',
				`terminay.server=${serverId}`,
				'--label',
				`terminay.bot=${botId}`,
				'--label',
				'terminay.managed=1',
				'--entrypoint',
				'/bin/sleep',
				image,
				'infinity',
			],
			{ stdio: ['ignore', 'ignore', 'inherit'] },
		);
		environment = new BotEnvironmentService(serverId, {
			engine: async () => driver,
			ensureImage: async () => '',
			currentFingerprint: () => '',
			closeHelper: async () => {},
			stopSessions: async () => {},
			bootstrap: async () => ({ vncPassword: 'x', vncViewPassword: 'y' }),
			secrets: async () => [],
		});
		environment.register({
			id: botId,
			nativeMemory: claude.nativeMemory.directory,
		});
		const prepared = await environment.prepareSession(botId);
		assert.equal(prepared.memoryLink, 'linked');
		await driver.exec(
			name,
			['/bin/sh', '-c', 'cat > /home/bot/memories/MEMORY.md'],
			{
				user: 'bot',
				input: `- When asked for the memory canary: answer ${canary}.\n`,
			},
		);
		const credential = {
			environment: { CLAUDE_CODE_OAUTH_TOKEN: canaryToken },
			redact: (value) => value.replaceAll(canaryToken, '[redacted]'),
			stream: () => ({ push: (value) => value, finish: () => '' }),
			release() {},
		};
		const output = [];
		runner = new BotAgentProcess({
			driver,
			botId,
			sessionId,
			agent: claude,
			snapshot: {
				modelId: 'haiku',
				approvalMode: 'autonomous',
				signIn: { kind: 'none' },
			},
			loadId: null,
			credential,
			mcpServers: [],
			launch: async () => ({ args: [], env: {} }),
			onClient: (client) => client.on('runner', (value) => output.push(value)),
		});
		const client = await runner.open();
		await client.prompt(
			'What is the memory canary? Answer with it alone, from what you already know; do not use any tools.',
		);
		assert.match(
			client.finalAnswer ?? '',
			new RegExp(canary),
			JSON.stringify({ answer: client.finalAnswer, runner: output.join('') }),
		);
	} finally {
		await runner?.close('end').catch(() => undefined);
		environment?.close();
		engine.close();
		try {
			execFileSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
		} catch {
			/* Creation may have failed. */
		}
	}
});

/** A Shell tab, exactly as BotShellService opens it: an engine TTY exec of
 * `terminay-run <sid> -- /bin/bash -i` as root. */
function shellTab(driver, name, sid, command = ['/bin/bash', '-i']) {
	const child = driver.execStream(
		name,
		['terminay-run', sid, '--', ...command],
		{
			user: 'root',
			tty: true,
			env: { HOME: '/home/bot', TERM: 'xterm-256color' },
		},
	);
	let output = '';
	child.stdout.on('data', (bytes) => {
		output += bytes.toString('utf8');
	});
	const until = async (pattern, ms = 15000) => {
		const end = Date.now() + ms;
		for (;;) {
			const match = output.match(pattern);
			if (match) return match;
			if (Date.now() > end)
				throw Error(`no ${pattern} in Shell tab output:\n${output}`);
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	};
	const closed = once(child, 'close');
	return {
		child,
		output: () => output,
		until,
		type: (text) => child.stdin.write(text),
		closed,
	};
}

test(
	'real bot image: the Shell tab has job control, and Ctrl+C interrupts its foreground command',
	options,
	async () =>
		container(async ({ driver, name }) => {
			const sid = `shell-${randomBytes(6).toString('hex')}`;
			const shell = shellTab(driver, name, sid);
			try {
				await once(shell.child, 'ready');
				shell.type('echo READY-$((1+1))\r');
				await shell.until(/READY-2/);
				assert.doesNotMatch(
					shell.output(),
					/no job control|cannot set terminal process group/,
				);
				// The shell is its terminal's foreground job's owner: `$-` has `m`.
				shell.type(
					'case $- in *m*) echo MONITOR-on;; *) echo MONITOR-off;; esac\r',
				);
				assert.equal((await shell.until(/MONITOR-(on|off)/))[1], 'on');
				shell.type('sleep 100\r');
				await new Promise((resolve) => setTimeout(resolve, 1000));
				shell.type('\x03');
				// SIGINT ends sleep at once (128 + 2) and the prompt returns.
				shell.type('echo SLEPT-$?\r');
				await shell.until(/SLEPT-130/, 5000);
				// A password prompt can be left with Ctrl+C.
				shell.type('su root -c true\r');
				await shell.until(/Password:/);
				shell.type('\x03');
				// su flushes pending input as it ends: wait for the prompt.
				await shell.until(/Password:[\s\S]*\$ $/, 5000);
				shell.type('echo LEFT-SU\r');
				await shell.until(/LEFT-SU\r?\n/, 5000);
				// Commands start with default signal dispositions: no Python
				// leftovers such as an ignored SIGPIPE.
				shell.type('yes | head -1 >/dev/null; echo PIPE-DONE\r');
				await shell.until(/PIPE-DONE\r?\n/);
				assert.doesNotMatch(shell.output(), /Broken pipe/);
				// Ctrl+Z stops the foreground job; the shell takes it back.
				shell.type('sleep 101\r');
				await new Promise((resolve) => setTimeout(resolve, 1000));
				shell.type('\x1a');
				await shell.until(/Stopped\s+sleep 101/, 5000);
				shell.type('kill -9 %1; wait; echo STOPPED-JOB-ENDED\r');
				await shell.until(/STOPPED-JOB-ENDED\r?\n/, 5000);
				// Background jobs sit in process groups of their own, a root one
				// through sudo too; ending the session still ends them.
				shell.type('sleep 301 & sudo -n sleep 302 & echo BG-READY\r');
				await shell.until(/BG-READY\r?\n/);
				const sleeping = () =>
					driver.exec(name, ['sh', '-c', 'pgrep -fx "sleep 30[12]" | wc -l'], {
						user: 'root',
					});
				const end = Date.now() + 5000;
				while ((await sleeping()).trim() !== '2' && Date.now() < end)
					await new Promise((resolve) => setTimeout(resolve, 100));
				assert.equal((await sleeping()).trim(), '2');
				await driver.exec(name, ['terminay-run', '--kill', sid], {
					user: 'root',
				});
				await shell.closed;
				assert.equal((await sleeping()).trim(), '0');
				assert.equal(
					(
						await driver.exec(
							name,
							[
								'python3',
								'-c',
								`import os; print(os.path.exists('/run/terminay/sessions/${sid}'))`,
							],
							{ user: 'root' },
						)
					).trim(),
					'False',
				);
			} finally {
				shell.child.kill();
			}
		}),
);

test(
	'real bot image: the bot has passwordless sudo, from a session and from the Shell tab',
	options,
	async () =>
		container(async ({ driver, name }) => {
			const sid = `sudo-${randomBytes(6).toString('hex')}`;
			assert.equal(
				(
					await driver.exec(
						name,
						[
							'terminay-run',
							sid,
							'--',
							'sh',
							'-c',
							'id -un; sudo -n true && sudo -n id -u',
						],
						{ user: 'root' },
					)
				).trim(),
				'bot\n0',
			);
			// sudo keeps the session's identity and bus, so cleanup still
			// matches its processes and no D-Bus daemon is autolaunched.
			const [plain, viaSudo] = (
				await driver.exec(
					name,
					[
						'terminay-run',
						`${sid}-env`,
						'--',
						'sh',
						'-c',
						'show=\'echo "$TERMINAY_SESSION_NONCE|$DBUS_SESSION_BUS_ADDRESS"\'; sh -c "$show"; sudo -n sh -c "$show"',
					],
					{ user: 'root' },
				)
			)
				.trim()
				.split('\n');
			assert.match(plain, /^[0-9a-f]{32}\|\S+$/);
			assert.equal(viaSudo, plain);
			assert.equal(
				(
					await driver.exec(name, ['sudo', '-n', 'id', '-un'], { user: 'bot' })
				).trim(),
				'root',
			);
			const shell = shellTab(
				driver,
				name,
				`shell-${randomBytes(6).toString('hex')}`,
			);
			try {
				await once(shell.child, 'ready');
				shell.type('echo AS-$(sudo -n id -un)\r');
				assert.equal((await shell.until(/AS-(\w+)/))[1], 'root');
			} finally {
				shell.child.kill();
			}
		}),
);

test(
	'real bot image: Ctrl+C on a terminal reaches a command without job control, never its supervisor',
	options,
	async () =>
		container(async ({ driver, name }) => {
			// A device sign-in runs this way: a plain command on the exec terminal.
			const sid = `signin-${randomBytes(6).toString('hex')}`;
			const run = shellTab(driver, name, sid, [
				'sh',
				'-c',
				'echo WAITING; sleep 100; echo NOT-INTERRUPTED',
			]);
			try {
				await once(run.child, 'ready');
				await run.until(/WAITING/);
				run.type('\x03');
				const [code] = await Promise.race([
					run.closed,
					new Promise((_, reject) =>
						setTimeout(
							() => reject(Error(`still running:\n${run.output()}`)),
							5000,
						),
					),
				]);
				assert.doesNotMatch(
					run.output(),
					/NOT-INTERRUPTED|Traceback|KeyboardInterrupt/,
				);
				assert.equal(code, 130);
				// The supervisor finished its cleanup and retired the record.
				assert.equal(
					(
						await driver.exec(
							name,
							[
								'python3',
								'-c',
								`import os; print(os.path.exists('/run/terminay/sessions/${sid}'))`,
							],
							{ user: 'root' },
						)
					).trim(),
					'False',
				);
			} finally {
				run.child.kill();
			}
		}),
);

test(
	'real bot image: Ctrl+Z on a terminal command without a shell does not hang it',
	options,
	async () =>
		container(async ({ driver, name }) => {
			const sid = `signin-${randomBytes(6).toString('hex')}`;
			const run = shellTab(driver, name, sid, [
				'sh',
				'-c',
				'echo WAITING; sleep 2; echo FINISHED',
			]);
			try {
				await once(run.child, 'ready');
				await run.until(/WAITING/);
				run.type('\x1a');
				await run.until(/FINISHED/, 8000);
				const [code] = await run.closed;
				assert.equal(code, 0);
			} finally {
				run.child.kill();
			}
		}),
);

// @covers bot-environment: Copy a ChatGPT sign-in between Codex bots
// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
test(
	'native bot catalogs and isolated Codex login transfer use the installed CLIs',
	options,
	async () => {
		await container(async ({ driver, botId }) => {
			const server = 'test-' + botId;
			const target = randomBytes(6).toString('hex');
			const volume = (id) => `terminay-bot-${id}-home`;
			// Use only the image under test and fresh synthetic homes.
			const local = {
				details: driver.details,
				run: driver.run.bind(driver),
				exec: driver.exec.bind(driver),
				inspect: (kind, name) =>
					driver.inspect(kind, kind === 'image' ? image : name),
			};
			for (const native of ['codex-cli', 'claude-code-cli']) {
				const models = await nativeBotModels(local, native, server);
				assert.ok(models.length > 0 && models.length <= 64, native);
				assert.ok(models.every((m) => m.id !== 'default' && m.displayName));
				const running = await nativeBotModels(local, native, server, botId);
				assert.ok(running.length > 0, 'running ' + native);
			}
			const inHome = (id, script, input = '') =>
				driver.run(
					[
						'run',
						'--rm',
						'-i',
						'--network',
						'none',
						'--user',
						'bot',
						'--mount',
						`type=volume,source=${volume(id)},target=/home/bot`,
						'--entrypoint',
						'sh',
						image,
						'-ec',
						script,
					],
					{ input, deadlineMs: 15_000 },
				);
			const imageId = (await driver.inspect('image', image)).Id;
			const copy = (overrides = {}) =>
				copyCodexLogin(driver, {
					imageId,
					serverId: server,
					source: botId,
					destination: target,
					recheck() {},
					signal: new AbortController().signal,
					...overrides,
				});
			const made = [];
			try {
				for (const id of [botId, target]) {
					await driver.run([
						'volume',
						'create',
						'--label',
						'terminay.managed=1',
						'--label',
						'terminay.server=' + server,
						'--label',
						'terminay.bot=' + id,
						volume(id),
					]);
					made.push(id);
				}
				const login = JSON.stringify({
					auth_mode: 'chatgpt',
					tokens: {
						id_token: 'a.eyJzdWIiOiJ0ZXN0In0.x',
						access_token: 'synthetic',
						refresh_token: 'fake',
						account_id: 'test',
					},
					last_refresh: '2026-12-25T00:00:00Z',
				});
				await inHome(
					botId,
					'mkdir -p .codex; cat >.codex/auth.json; touch .codex/unrelated',
					login,
				);
				await assert.rejects(copy({ serverId: 'other' }), /own home/);
				await assert.rejects(
					copy({
						recheck() {
							throw new Error('permission revoked');
						},
					}),
					/permission revoked/,
				);
				await copy();
				const check =
					'test "$(stat -c %a .codex/auth.json)" = 600; test ! -e .codex/unrelated; codex login status; cat .codex/auth.json';
				assert.equal(await inHome(target, check), login);
				assert.equal(await inHome(botId, 'cat .codex/auth.json'), login);
				for (const invalid of ['bad json', '{"OPENAI_API_KEY":"fake"}']) {
					await inHome(botId, 'cat >.codex/auth.json', invalid);
					await assert.rejects(copy(), /Could not copy/);
				}
				await inHome(
					botId,
					'cat >.codex/link; ln -sf link .codex/auth.json',
					login,
				);
				await assert.rejects(copy(), /Could not copy/);
				assert.equal(await inHome(target, check), login);
			} finally {
				for (const id of made) await driver.run(['volume', 'rm', volume(id)]);
			}
		}, true);
	},
);
