import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { noBotCredentials } from '../dist/botService/credentials.js';
import {
	BOT_REMEMBER_UNAVAILABLE_REASON,
	BotNativeClient,
	botAgentRememberFact,
	canDisableAllTools,
	launchLoadsNativeMemory,
	nativeApiKeyLaunch,
	nativeArguments,
} from '../dist/botService/native.js';

function fixture(
	mode = 'ask',
	driver = 'claude-code-cli',
	credential = noBotCredentials(),
	purpose = 'work',
) {
	const process = new EventEmitter();
	Object.assign(process, {
		stdin: new PassThrough(),
		stdout: new PassThrough(),
		stderr: new PassThrough(),
		kill: () => true,
	});
	const sent = [];
	let input = '';
	process.stdin.on('data', (chunk) => {
		input += chunk;
		let i = input.indexOf('\n');
		while (i >= 0) {
			const line = input.slice(0, i);
			input = input.slice(i + 1);
			if (driver === 'claude-code-cli') sent.push(JSON.parse(line));
			i = input.indexOf('\n');
		}
	});
	const client = new BotNativeClient(
		process,
		credential,
		driver,
		mode,
		undefined,
		undefined,
		purpose,
	);
	const receive = (e) => process.stdout.write(`${JSON.stringify(e)}\n`);
	return { process, sent, client, receive };
}
async function start(f) {
	const init = f.client.initialize();
	if (f.sent.length)
		f.receive({
			type: 'control_response',
			response: { request_id: 'initialize', subtype: 'success' },
		});
	await init;
	await f.client.open(null, null);
	const turn = f.client.prompt('check');
	turn.catch(() => {});
	return { turn };
}
const request = {
	type: 'control_request',
	request_id: 'tool-1',
	request: {
		subtype: 'can_use_tool',
		tool_name: 'Bash',
		input: { command: 'echo hello' },
	},
};
for (const answer of ['allow', 'deny'])
	// @covers bot-cli-runtime: Approvals are enforced by the selected runtime
	// @covers terminay-bots: Permission requests from a bot
	test(`Claude native ${answer}, first answer wins`, async () => {
		const f = fixture();
		const { turn } = await start(f);
		f.receive(request);
		const p = f.client.permissions[0];
		assert.equal(p.toolCall.title, 'Bash');
		f.client.answer(p.id, answer);
		assert.equal(f.sent.at(-1).response.response.behavior, answer);
		assert.throws(() => f.client.answer(p.id, answer), /already answered/);
		f.receive({
			type: 'result',
			subtype: 'success',
			is_error: false,
			result: 'done',
		});
		f.process.emit('close', 0);
		await turn;
	});
// @covers bot-cli-runtime: Approvals are enforced by the selected runtime
test('cancellation denies and rejects pending permissions', async () => {
	const f = fixture();
	const { turn } = await start(f);
	f.receive(request);
	const cancelled = f.client.cancel();
	cancelled.catch(() => {});
	assert.equal(
		f.sent.find((m) => m.type === 'control_response').response.response
			.behavior,
		'deny',
	);
	assert.equal(f.client.permissions.length, 0);
	f.process.emit('close', 0);
	await assert.rejects(cancelled);
	await assert.rejects(turn);
});
const STOPPED_LINE =
	'Background tasks still running 10m after the last turn (monitor "CI"); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.\n';
const success = { type: 'result', subtype: 'success', is_error: false };
const tick = () => new Promise((resolve) => setImmediate(resolve));
// @covers bot-failure-follow-up: Stopped background work is a failure
test('a clean exit after Claude stops background work is not a success', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(success);
	f.process.stderr.write(STOPPED_LINE);
	await tick();
	f.process.emit('close', 0);
	await assert.rejects(turn, { name: 'BotBackgroundStoppedError' });
});
test('the background-stop line is recognised across stderr chunks', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(success);
	f.process.stderr.write(STOPPED_LINE.slice(0, 30));
	await tick();
	f.process.stderr.write(STOPPED_LINE.slice(30));
	await tick();
	f.process.emit('close', 0);
	await assert.rejects(turn, { name: 'BotBackgroundStoppedError' });
});
test('the same words in a reply or inside another stderr line do not fail a turn', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ ...success, result: STOPPED_LINE });
	f.process.stderr.write(`tool said: ${STOPPED_LINE}`);
	await tick();
	f.process.emit('close', 0);
	await turn;
});
const backgroundTasks = (...ids) => ({
	type: 'system',
	subtype: 'background_tasks_changed',
	tasks: ids.map((task_id) => ({ task_id })),
});
test('a turn survives a long quiet wait after its first result', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const f = fixture('autonomous');
	const { turn } = await start(f);
	let settled = false;
	turn.then(
		() => (settled = true),
		() => (settled = true),
	);
	f.receive(backgroundTasks('monitor'));
	f.receive(success);
	t.mock.timers.tick(6 * 60 * 60_000);
	await Promise.resolve();
	assert.equal(settled, false);
	f.receive(backgroundTasks());
	// Drain the check turns queued during the quiet wait before exiting.
	const checks = f.sent.filter(
		(frame) =>
			frame.type === 'user' &&
			String(frame.message.content).startsWith('Terminay check'),
	);
	assert.ok(checks.length > 0);
	for (const _check of checks) {
		f.receive({ type: 'system', subtype: 'init' });
		f.receive({ ...success, result: 'monitor finished' });
	}
	f.process.emit('close', 0);
	await turn;
});
// @covers terminay-bots: Claude bot approvals survive background work
test('Autonomous approvals survive multiple background results through final exit', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(backgroundTasks('batch', 'monitor'));
	f.receive(success);
	f.receive(backgroundTasks('monitor'));
	f.receive(success);
	f.receive(backgroundTasks());
	assert.equal(f.process.stdin.writableEnded, false);
	f.receive(request);
	assert.equal(f.sent.at(-1).response.response.behavior, 'allow');

	f.receive(backgroundTasks('new-job'));
	f.receive(success);
	f.receive(backgroundTasks());
	f.receive({
		...request,
		request_id: 'report',
		request: {
			...request.request,
			tool_name: 'mcp__terminay_bot__outcome_report',
		},
	});
	assert.equal(f.sent.at(-1).response.request_id, 'report');
	assert.equal(f.sent.at(-1).response.response.behavior, 'allow');
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
test('Claude drains each queued wake-up before closing the approval stream', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(backgroundTasks('batch', 'monitor'));
	for (const status of ['completed', 'failed']) {
		f.receive({ type: 'system', subtype: 'task_notification', status });
	}
	f.receive(backgroundTasks());
	f.receive(success);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, false);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(request);
	assert.equal(f.sent.at(-1).response.response.behavior, 'allow');
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
test('a task stopped by Claude does not reserve a wake-up', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(backgroundTasks('batch'));
	f.receive({ type: 'system', subtype: 'task_notification', status: 'stopped' });
	f.receive(backgroundTasks());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
// @covers terminay-bots: Claude bot approvals survive background work
test('an interim result alone cannot complete an execution', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(backgroundTasks('monitor'));
	f.receive(success);
	f.receive(backgroundTasks());
	f.process.emit('close', 0);
	await assert.rejects(turn);
});
test('Stop can interrupt Claude while background work is still active', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive(backgroundTasks('monitor'));
	f.receive(success);
	const cancelled = f.client.cancel();
	cancelled.catch(() => {});
	assert.equal(f.sent.at(-1).request.subtype, 'interrupt');
	f.process.emit('close', 0);
	await assert.rejects(cancelled);
	await assert.rejects(turn);
});
// @covers terminay-bots: Claude bot approvals survive background work
test('Ask me answers a wake-up request and Stop denies another pending request', async () => {
	const f = fixture();
	const { turn } = await start(f);
	f.receive(backgroundTasks('monitor'));
	f.receive(success);
	f.receive(backgroundTasks());
	f.receive(request);
	f.client.answer(f.client.permissions[0].id, 'allow');
	assert.equal(f.sent.at(-1).response.response.behavior, 'allow');
	f.receive({ ...request, request_id: 'pending' });
	const cancelled = f.client.cancel();
	cancelled.catch(() => {});
	assert.equal(f.sent.at(-2).response.response.behavior, 'deny');
	assert.equal(f.sent.at(-1).request.subtype, 'interrupt');
	assert.deepEqual(f.client.permissions, []);
	f.process.emit('close', 0);
	await assert.rejects(cancelled);
	await assert.rejects(turn);
});
test('ordinary Claude completion closes input without a background snapshot', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ ...backgroundTasks(), tasks: null });
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
const closedApprovalStream =
	'Tool permission request failed: AbortError: Stream closed';
for (const fromProvider of [true, false]) {
	test(`approval stream closure from ${fromProvider ? 'Claude fails' : 'tool output preserves'} the execution`, async () => {
		const f = fixture('autonomous');
		const { turn } = await start(f);
		const updates = [];
		f.client.on('update', (update) => updates.push(update));
		f.receive({
			type: 'user',
			tool_result_meta: [
				{
					id: fromProvider ? 'report' : 'different-tool',
					non_execution_kind: 'permission-rule',
				},
			],
			message: {
				content: [
					{
						type: 'tool_result',
						tool_use_id: 'report',
						is_error: true,
						content: closedApprovalStream,
					},
				],
			},
		});
		assert.equal(updates.at(-1).rawOutput, closedApprovalStream);
		f.receive(success);
		f.process.emit('close', 0);
		if (fromProvider) await assert.rejects(turn, /lost its approval channel/);
		else await turn;
	});
}
// @covers bot-cli-runtime: Native execution termination confirms process cleanup
test('native success waits for zero exit and valid terminal event', async () => {
	for (const [terminal, code] of [
		[false, 0],
		[true, 1],
		[true, 0],
	]) {
		const f = fixture('autonomous', 'codex-cli');
		const { turn } = await start(f);
		if (terminal) f.receive({ type: 'turn.completed' });
		let done = false;
		turn.then(
			() => (done = true),
			() => {},
		);
		await Promise.resolve();
		assert.equal(done, false);
		f.process.emit('close', code);
		if (terminal && code === 0) await turn;
		else await assert.rejects(turn);
	}
});
test('fragmented, malformed and oversized records stay bounded', async () => {
	const f = fixture();
	const { turn } = await start(f);
	const events = [];
	f.client.on('update', (v) => events.push(v));
	const line = `${JSON.stringify({
		type: 'stream_event',
		event: { type: 'content_block_delta', delta: { text: 'hello' } },
	})}\n`;
	f.process.stdout.write(line.slice(0, 17));
	f.process.stdout.write(line.slice(17));
	assert.equal(events[0].content.text, 'hello');
	f.process.stdout.write('{bad}\n');
	await assert.rejects(turn);
	f.client.dispose();
	const large = fixture();
	const t = await start(large);
	large.process.stdout.write('a'.repeat(16 * 1024 * 1024 + 1));
	await assert.rejects(t.turn);
	large.client.dispose();
});
// @covers bot-cli-runtime: Approvals are enforced by the selected runtime
test('Ask me uses native host permission channel, never a bypass flag', () => {
	const args = nativeArguments('claude-code-cli', null, 'ask', [], false);
	assert.ok(args.includes('--permission-prompt-tool'));
	assert.ok(args.includes('stdio'));
	assert.equal(
		args.some(
			(a) => a.includes('skip-permissions') || a === 'bypassPermissions',
		),
		false,
	);
	assert.throws(
		() => nativeArguments('codex-cli', null, 'ask', [], false),
		/Autonomous/,
	);
});

test('large screenshot results keep bounded metadata in diagnostics', async () => {
	const f = fixture();
	const { turn } = await start(f);
	const updates = [];
	f.client.on('update', (v) => updates.push(v));
	f.receive({
		type: 'user',
		message: {
			content: [
				{
					type: 'tool_result',
					tool_use_id: 'shot',
					content: [
						{
							type: 'image',
							source: {
								type: 'base64',
								media_type: 'image/png',
								data: 'a'.repeat(3 * 1024 * 1024),
							},
						},
					],
				},
			],
		},
	});
	assert.match(updates[0].rawOutput, /binary result omitted/);
	assert.ok(updates[0].rawOutput.length < 1024);
	f.receive({ type: 'result', subtype: 'success', is_error: false });
	f.process.emit('close', 0);
	await turn;
});

test('Codex cancellation asks the owned supervisor to interrupt before awaiting exit', async () => {
	const f = fixture('autonomous', 'codex-cli');
	let interrupts = 0;
	// Driver contract: the privileged host provides this callback, never the renderer.
	const client = new BotNativeClient(
		f.process,
		noBotCredentials(),
		'codex-cli',
		'autonomous',
		async () => {
			interrupts++;
		},
	);
	await client.initialize();
	const turn = client.prompt('check');
	turn.catch(() => {});
	const cancelled = client.cancel();
	cancelled.catch(() => {});
	await Promise.resolve();
	assert.equal(interrupts, 1);
	f.process.emit('close', 130);
	await assert.rejects(turn);
	await assert.rejects(cancelled);
});
test('Claude receives message images as base64 content blocks after the text', async () => {
	const f = fixture();
	const init = f.client.initialize();
	f.receive({
		type: 'control_response',
		response: { request_id: 'initialize', subtype: 'success' },
	});
	await init;
	await f.client.open(null, null);
	const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
	const turn = f.client.prompt('look', [
		{ mime: 'image/png', bytes: png },
		{ mime: 'image/webp', bytes: new Uint8Array([1]) },
	]);
	turn.catch(() => {});
	const user = f.sent.find((m) => m.type === 'user');
	assert.deepEqual(user.message.content[0], { type: 'text', text: 'look' });
	assert.deepEqual(user.message.content[1], {
		type: 'image',
		source: {
			type: 'base64',
			media_type: 'image/png',
			data: Buffer.from(png).toString('base64'),
		},
	});
	assert.equal(user.message.content[2].source.media_type, 'image/webp');
	f.client.dispose();
});
test('a prompt without images keeps plain string content', async () => {
	const f = fixture();
	await start(f);
	assert.equal(f.sent.find((m) => m.type === 'user').message.content, 'check');
	f.client.dispose();
});
test('Codex receives message images as --image arguments before the stdin prompt', () => {
	const none = nativeArguments('codex-cli', null, 'autonomous', [], false);
	assert.equal(none.includes('--image'), false);
	assert.equal(none.at(-1), '-');
	const one = nativeArguments('codex-cli', null, 'autonomous', [], false, [
		'/tmp/terminay-attachments/x/1.png',
	]);
	assert.deepEqual(one.slice(-3), [
		'--image',
		'/tmp/terminay-attachments/x/1.png',
		'-',
	]);
	const paths = [1, 2, 3, 4].map((n) => `/tmp/terminay-attachments/x/${n}.png`);
	const four = nativeArguments('codex-cli', 'gpt', 'autonomous', [], false, paths);
	assert.deepEqual(four.slice(-9), [...paths.flatMap((p) => ['--image', p]), '-']);
	assert.equal(
		nativeArguments('claude-code-cli', null, 'ask', [], false, paths).includes('--image'),
		false,
	);
});

test('a work launch loads native memory with a declared folder and a placed link, whatever the sign-in', () => {
	const NATIVE = '.claude/projects/-home-bot/memory';
	const token = { CLAUDE_CODE_OAUTH_TOKEN: 'sign-in-token' };
	const apiKey = { ANTHROPIC_API_KEY: 'api-key' };
	// A sign-in token leaves auto-memory on.
	assert.equal(
		launchLoadsNativeMemory(NATIVE, 'linked'),
		true,
	);
	assert.equal(
		launchLoadsNativeMemory(NATIVE, 'unchanged'),
		true,
	);
	assert.equal(
		nativeArguments(
			'claude-code-cli',
			null,
			'autonomous',
			[],
			nativeApiKeyLaunch('claude-code-cli', token),
		).includes('--bare'),
		false,
	);
	// An API key no longer means --bare for a work launch (ADR-0172), so
	// auto-memory stays on; only a remember launch still runs --bare.
	assert.equal(nativeApiKeyLaunch('claude-code-cli', apiKey), true);
	assert.ok(
		!nativeArguments(
			'claude-code-cli',
			null,
			'autonomous',
			[],
			nativeApiKeyLaunch('claude-code-cli', apiKey),
		).includes('--bare'),
	);
	assert.ok(
		nativeArguments(
			'claude-code-cli',
			null,
			'autonomous',
			[],
			nativeApiKeyLaunch('claude-code-cli', apiKey),
			[],
			'remember',
		).includes('--bare'),
	);
	assert.equal(
		launchLoadsNativeMemory(NATIVE, 'linked'),
		true,
	);
	// Codex declares no native memory folder.
	assert.equal(
		launchLoadsNativeMemory(undefined, null),
		false,
	);
	// A link that could not be placed.
	for (const link of ['refused:foreign-link', 'refused:exec-failed', null])
		assert.equal(
			launchLoadsNativeMemory(NATIVE, link),
			false,
		);
});

// ADR-0152: remember executions.
test('only a driver that can turn every tool off can remember', () => {
	assert.equal(canDisableAllTools('claude-code-cli'), true);
	assert.equal(canDisableAllTools('codex-cli'), false);
	assert.deepEqual(botAgentRememberFact('claude-code-cli'), { available: true });
	assert.deepEqual(botAgentRememberFact('codex-cli'), {
		available: false,
		reason: BOT_REMEMBER_UNAVAILABLE_REASON,
	});
	assert.throws(
		() => nativeArguments('codex-cli', null, 'autonomous', [], false, [], 'remember'),
		/cannot run without tools/,
	);
});
// @covers bot-cli-runtime: Remember executions are launched without tools
test('a Claude remember launch has every tool off, no MCP servers and its own model', () => {
	const server = {
		name: 'terminay_bot',
		command: 'terminay-bot-mcp',
		args: [],
		env: [{ name: 'TERMINAY_RUNTIME_SOCKET', value: '/x' }],
	};
	const args = nativeArguments(
		'claude-code-cli',
		'haiku',
		'autonomous',
		[server],
		false,
		[],
		'remember',
	);
	const tools = args.indexOf('--tools');
	assert.ok(tools > 0);
	assert.equal(args[tools + 1], '');
	const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
	assert.deepEqual(config, { mcpServers: {} });
	assert.ok(args.includes('--strict-mcp-config'));
	assert.deepEqual(args.slice(args.indexOf('--model'), args.indexOf('--model') + 2), ['--model', 'haiku']);
	// A work launch is unchanged: tools on, its servers given.
	const work = nativeArguments('claude-code-cli', null, 'autonomous', [server], false);
	assert.ok(!work.includes('--tools'));
	assert.ok(JSON.parse(work[work.indexOf('--mcp-config') + 1]).mcpServers.terminay_bot);
});
// @covers bot-cli-runtime: Remember executions are launched without tools
test('a remember execution denies a permission request at once, with no permission record', async () => {
	const f = fixture('ask', 'claude-code-cli', noBotCredentials(), 'remember');
	const events = [];
	for (const name of ['permission', 'permission-request', 'permission-answered'])
		f.client.on(name, () => events.push(name));
	const { turn } = await start(f);
	f.receive(request);
	await tick();
	const response = f.sent.find((m) => m.type === 'control_response');
	assert.equal(response.response.request_id, 'tool-1');
	assert.equal(response.response.response.behavior, 'deny');
	assert.deepEqual(f.client.permissions, []);
	assert.deepEqual(events, []);
	f.receive({ ...success, result: 'NONE' });
	f.process.emit('close', 0);
	await turn;
	assert.equal(f.client.finalAnswer, 'NONE');
});

// Issue #827: a bot runs in its own container, so its sessions load the
// container user's Claude Code config beside Terminay's servers. Only the
// remember pass stays locked down (ADR-0152).
// @covers bot-cli-runtime: Claude Code work executions load the bot's own configuration
test('a Claude work launch loads the container config beside Terminay servers', () => {
	const server = {
		name: 'terminay_bot',
		command: 'terminay-bot-mcp',
		args: [],
		env: [{ name: 'TERMINAY_RUNTIME_SOCKET', value: '/x' }],
	};
	for (const apiKey of [false, true]) {
		const args = nativeArguments('claude-code-cli', null, 'autonomous', [server], apiKey);
		assert.ok(!args.includes('--strict-mcp-config'), `strict MCP (apiKey=${apiKey})`);
		assert.ok(!args.includes('--setting-sources'), `setting sources (apiKey=${apiKey})`);
		// --bare skips user MCP servers, hooks and CLAUDE.md even without the flags above.
		assert.ok(!args.includes('--bare'), `bare (apiKey=${apiKey})`);
		const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
		assert.deepEqual(Object.keys(config.mcpServers), ['terminay_bot']);
		assert.equal(config.mcpServers.terminay_bot.command, 'terminay-bot-mcp');
	}
});
test('a Claude remember launch keeps the full lockdown', () => {
	for (const apiKey of [false, true]) {
		const args = nativeArguments('claude-code-cli', null, 'autonomous', [], apiKey, [], 'remember');
		assert.ok(args.includes('--strict-mcp-config'));
		assert.equal(args[args.indexOf('--setting-sources') + 1], '');
		assert.equal(args[args.indexOf('--tools') + 1], '');
		assert.deepEqual(JSON.parse(args[args.indexOf('--mcp-config') + 1]), { mcpServers: {} });
		assert.equal(args.includes('--bare'), apiKey);
	}
});
// @covers bot-cli-runtime: Codex work executions load the bot's own configuration
test('a Codex launch adds Terminay servers as overrides on the container config', () => {
	const server = { name: 'terminay_bot', command: 'terminay-bot-mcp', args: [], env: [] };
	const args = nativeArguments('codex-cli', null, 'autonomous', [server], false);
	// Nothing tells Codex to skip ~/.codex/config.toml; Terminay's servers are -c overrides.
	assert.ok(!args.some((a) => /ignore|profile|^--config-file|CODEX_HOME/.test(a)));
	assert.ok(args.includes('mcp_servers.terminay_bot.command="terminay-bot-mcp"'));
});

// @covers bot-cli-runtime: Terminay's launch settings take precedence over the bot's configuration
test('a Claude work launch pins Terminay settings over the bot settings, with no secret', () => {
	const pinned = {
		environment: {
			CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
			TERMINAY_CREDENTIAL_VARIABLES: 'ANTHROPIC_API_KEY',
		},
		nativeMemory: '.claude/projects/-home-bot/memory',
	};
	const args = nativeArguments('claude-code-cli', null, 'ask', [], true, [], 'work', pinned);
	const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
	assert.deepEqual(settings, {
		autoMemoryEnabled: true,
		autoMemoryDirectory: '/home/bot/.claude/projects/-home-bot/memory',
		env: {
			CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
			TERMINAY_CREDENTIAL_VARIABLES: 'ANTHROPIC_API_KEY',
			CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0',
		},
	});
	// Without a declared memory folder only the environment is pinned.
	const plain = nativeArguments('claude-code-cli', null, 'ask', [], false, [], 'work', {
		environment: pinned.environment,
	});
	assert.deepEqual(JSON.parse(plain[plain.indexOf('--settings') + 1]), {
		env: pinned.environment,
	});
	// A remember launch takes no settings at all.
	const remember = nativeArguments('claude-code-cli', null, 'autonomous', [], true, [], 'remember', pinned);
	assert.ok(!remember.includes('--settings'));
});

// @covers bot-cli-runtime: Claude Code work executions offer the Artifact tool by default
test('only a Claude Code work launch defaults its Artifact tool on (issue #107)', async () => {
	const { nativeDefaultEnvironment } = await import('../dist/botService/native.js');
	assert.deepEqual(nativeDefaultEnvironment('claude-code-cli', 'work'), {
		CLAUDE_CODE_ARTIFACT: '1',
	});
	assert.deepEqual(nativeDefaultEnvironment('claude-code-cli', 'remember'), {});
	assert.deepEqual(nativeDefaultEnvironment('codex-cli', 'work'), {});
});
// openspec/adr/evidence/claude-code-absorbed-task-notifications.md
const notification = (status = 'completed') => ({
	type: 'system',
	subtype: 'task_notification',
	status,
});
const toolResult = (parent = null) => ({
	type: 'user',
	parent_tool_use_id: parent,
	message: {
		role: 'user',
		content: [{ type: 'tool_result', tool_use_id: 'tool', content: 'ok' }],
	},
});
const modelResponse = (parent = null, type = 'text') => ({
	type: 'assistant',
	parent_tool_use_id: parent,
	message: { role: 'assistant', content: [{ type, text: '' }] },
});
for (const status of ['completed', 'failed'])
	// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
	test(`a ${status} notification a tool result and model call carry ends with the turn`, async () => {
		const f = fixture('autonomous');
		const { turn } = await start(f);
		f.receive({ type: 'system', subtype: 'init' });
		f.receive(backgroundTasks('sleep'));
		f.receive(toolResult());
		f.receive(modelResponse(null, 'tool_use'));
		f.receive(notification(status));
		f.receive(backgroundTasks());
		f.receive(toolResult());
		f.receive(modelResponse());
		f.receive(success);
		assert.equal(f.process.stdin.writableEnded, true);
		f.process.emit('close', 0);
		await turn;
	});
// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
test('a foreground command notification ends with the turn', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(modelResponse(null, 'tool_use'));
	f.receive(notification());
	f.receive(toolResult());
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
test('a subagent and the work it waited on end with the turn', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(backgroundTasks('sleep'));
	f.receive(toolResult());
	f.receive(modelResponse(null, 'tool_use'));
	f.receive(toolResult('agent'));
	f.receive(modelResponse('agent', 'tool_use'));
	f.receive(notification());
	f.receive(backgroundTasks());
	f.receive(notification());
	f.receive(toolResult('agent'));
	f.receive(notification());
	f.receive(toolResult());
	f.receive(modelResponse(null, 'thinking'));
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
test('a notification during the last model call still waits for its turn', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(backgroundTasks('sleep'));
	f.receive(toolResult());
	f.receive(modelResponse(null, 'thinking'));
	f.receive(notification());
	f.receive(backgroundTasks());
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, false);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});
// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
for (const [name, carrier] of [
	['only a tool result', [toolResult()]],
	['only a subagent', [toolResult('agent'), modelResponse('agent')]],
	[
		'an errored model call',
		[toolResult(), { ...modelResponse(), error: 'rate_limit' }],
	],
])
	test(`a notification followed by ${name} still waits for its turn`, async () => {
		const f = fixture('autonomous');
		const { turn } = await start(f);
		f.receive({ type: 'system', subtype: 'init' });
		f.receive(backgroundTasks('sleep'));
		f.receive(notification());
		f.receive(backgroundTasks());
		for (const event of carrier) f.receive(event);
		f.receive(success);
		assert.equal(f.process.stdin.writableEnded, false);
		f.receive({ type: 'system', subtype: 'init' });
		f.receive(success);
		assert.equal(f.process.stdin.writableEnded, true);
		f.process.emit('close', 0);
		await turn.catch(() => {});
	});
// @covers terminay-bots: Only a notification that starts a turn holds a Claude bot open
test('a carried notification does not discount one the last model call got', async () => {
	const f = fixture('autonomous');
	const { turn } = await start(f);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(backgroundTasks('first', 'second'));
	f.receive(notification());
	f.receive(backgroundTasks('second'));
	f.receive(toolResult());
	// The second lands as the last model call starts, before any of its output.
	f.receive(notification());
	f.receive(backgroundTasks());
	f.receive(modelResponse(null, 'thinking'));
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, false);
	f.receive({ type: 'system', subtype: 'init' });
	f.receive(modelResponse());
	f.receive(success);
	assert.equal(f.process.stdin.writableEnded, true);
	f.process.emit('close', 0);
	await turn;
});

// @covers bot-container-engine: Bots browse the web in the desktop browser
test('work launches leave built-in web search and fetch enabled; only a remember launch turns tools off', () => {
	const webTools = /WebSearch|WebFetch|web_search|web_fetch/i;
	for (const args of [
		nativeArguments('claude-code-cli', null, 'ask', [], false),
		nativeArguments('claude-code-cli', null, 'ask', [], true),
		nativeArguments('claude-code-cli', null, 'autonomous', [], false),
		nativeArguments('claude-code-cli', 'opus', 'autonomous', [], true, [], 'work', {
			nativeMemory: 'memories',
			environment: { A: '1' },
		}),
		nativeArguments('codex-cli', null, 'autonomous', [], false),
		nativeArguments('codex-cli', null, 'autonomous', [], true),
	]) {
		assert.equal(
			args.some((a) => /^--(?:tools|(?:dis)?allowed-?tools)(?:=|$)/i.test(a)),
			false,
		);
		assert.equal(
			args.some((a) => webTools.test(a)),
			false,
		);
	}
	const remember = nativeArguments(
		'claude-code-cli',
		null,
		'ask',
		[],
		false,
		[],
		'remember',
	);
	assert.deepEqual(
		remember.slice(
			remember.indexOf('--tools'),
			remember.indexOf('--tools') + 2,
		),
		['--tools', ''],
	);
});

// @covers bot-cli-runtime: Communication and coordination remain independent of CLI output
for (const driver of ['claude-code-cli', 'codex-cli'])
	test(`${driver} keeps private reasoning frames out of diagnostics`, async () => {
		const f = fixture('autonomous', driver);
		const updates = [];
		f.client.on('update', (update) => updates.push(update));
		const { turn } = await start(f);
		if (driver === 'claude-code-cli') {
			f.receive({
				type: 'stream_event',
				event: {
					type: 'content_block_delta',
					delta: {
						type: 'thinking_delta',
						thinking: 'synthetic-private-marker',
					},
				},
			});
			f.receive({
				type: 'assistant',
				message: { content: [{ type: 'text', text: 'Normal message' }] },
			});
			f.receive(success);
		} else {
			f.receive({
				type: 'item.completed',
				item: { type: 'reasoning', text: 'synthetic-private-marker' },
			});
			f.receive({
				type: 'item.completed',
				item: { type: 'agent_message', text: 'Normal message' },
			});
			f.receive({ type: 'turn.completed' });
		}
		f.process.emit('close', 0);
		await turn;
		assert.ok(
			updates.some((update) => update.content?.text === 'Normal message'),
		);
		assert.ok(
			!updates.some((update) => update.sessionUpdate === 'agent_thought_chunk'),
		);
		assert.ok(!JSON.stringify(updates).includes('synthetic-private-marker'));
	});

// @covers bot-cli-runtime: Native work launches apply supported reasoning levels
test('work launches apply only a driver-supported explicit reasoning level', () => {
	const claude = (model, effort, pinned = {}, purpose = 'work') =>
		nativeArguments('claude-code-cli', model, 'ask', [], false, [], purpose, pinned, effort);
	const codex = (model, effort) =>
		nativeArguments('codex-cli', model, 'autonomous', [], false, [], 'work', {}, effort);
	assert.deepEqual(claude('sonnet', 'xhigh').slice(-2), ['--effort', 'xhigh']);
	assert.ok(codex('gpt', 'high').includes('model_reasoning_effort="high"'));
	assert.equal(codex('gpt').some((arg) => arg.startsWith('model_reasoning_effort=')), false);
	assert.equal(claude('sonnet', 'ultra').includes('--effort'), false);
	assert.equal(claude('sonnet', 'high', { provider: 'https://api.example' }).includes('--effort'), false);
	assert.equal(claude('sonnet', 'high', {}, 'remember').includes('--effort'), false);
	assert.equal(claude(null, 'high').includes('--effort'), false);
});
