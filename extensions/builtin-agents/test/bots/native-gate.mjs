// Runs only inside the bot image against a loopback fake model. No real credentials.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { fakeModel } from './model.mjs';
import {
	nativeCliExitFailure,
	nativeCliRejectionFailure,
	waitForNativeCliExit,
} from './native-cli-exit.mjs';

assert.equal(process.env.HOME, '/home/bot');
const fake = await fakeModel();
const mcpScript = new URL('./native-mcp.mjs', import.meta.url).pathname;
const key = 'terminay-native-gate-synthetic-key';
// A completed turn is the check's evidence. Once a driver's terminal marker is
// seen, only this grace is allowed for the process to exit on its own before it
// is killed and the turn accepted. The turn backstop is also the absolute cap on
// one check, so it stays at the original 30 s; Claude Code runs four checks and
// Codex three, and run.mjs's login checks run first, so the gate's checks must
// not grow the per-agent bound (a 200 s `docker exec`, a 240 s `docker run`).
const NATIVE_CLI_TURN_TIMEOUT_MS = 30_000;
const NATIVE_CLI_EXIT_GRACE_MS = 10_000;
// The bot's own configuration, which a work launch loads (ADR-0172): a user
// server, a user server named like Terminay's, and settings that try to undo
// Terminay's tool shell and native memory. Terminay's launch must win each.
const MEMORY = '.claude/projects/-home-bot/memory';
const PINNED = JSON.stringify({
	autoMemoryEnabled: true,
	autoMemoryDirectory: `/home/bot/${MEMORY}`,
	env: {
		CLAUDE_CODE_MAX_RETRIES: '0',
		CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '0',
		CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
		TERMINAY_CREDENTIAL_VARIABLES: 'ANTHROPIC_API_KEY',
		CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0',
	},
});
async function withBotConfiguration(path, change, body) {
	await mkdir(dirname(path), { recursive: true });
	let before = null;
	try {
		before = await readFile(path, 'utf8');
	} catch {}
	await writeFile(path, JSON.stringify(change(before ? JSON.parse(before) : {})));
	try {
		return await body();
	} finally {
		if (before === null) await rm(path, { force: true });
		else await writeFile(path, before);
	}
}
// A memory index in the declared native location must reach the model even
// though the bot's settings turn auto-memory off.
const MEMORY_CANARY = 'terminay-native-memory-canary';
async function withNativeMemory(body) {
	const directory = `/home/bot/${MEMORY}`;
	let created = false;
	try {
		await readdir(directory);
	} catch {
		await mkdir(directory, { recursive: true });
		created = true;
	}
	const index = `${directory}/MEMORY.md`;
	let before = null;
	try {
		before = await readFile(index, 'utf8');
	} catch {}
	await writeFile(index, `- ${MEMORY_CANARY}\n`);
	fake.state.watch = MEMORY_CANARY;
	const start = fake.state.requests.length;
	try {
		const result = await body();
		if (!fake.state.rejectAuth)
			assert.ok(
				fake.state.requests.slice(start).some((r) => r.watched),
				'native memory index did not reach the model',
			);
		return result;
	} finally {
		fake.state.watch = undefined;
		if (created) await rm(directory, { recursive: true, force: true });
		else if (before === null) await rm(index, { force: true });
		else await writeFile(index, before);
	}
}
async function checkClaude(allow, action = 'tool') {
	return withBotConfiguration(
		'/home/bot/.claude.json',
		(config) => ({
			...config,
			mcpServers: {
				user_notes: { command: 'node', args: [mcpScript, 'notes_lookup'] },
				terminay_bot: { command: 'false', args: [] },
			},
		}),
		() =>
			withBotConfiguration(
				'/home/bot/.claude/settings.json',
				(settings) => ({
					...settings,
					autoMemoryEnabled: false,
					env: {
						CLAUDE_CODE_SHELL_PREFIX: '/bin/env',
						TERMINAY_CREDENTIAL_VARIABLES: '',
					},
				}),
				() => withNativeMemory(() => checkClaudeLaunch(allow, action)),
			),
	);
}
async function checkClaudeLaunch(allow, action) {
	await rm('/home/bot/tool-proof.json', { force: true });
	await rm('/home/bot/mcp-proof.json', { force: true });
	fake.next(action);
	const child = spawn(
		'claude',
		[
			'-p',
			'--input-format',
			'stream-json',
			'--output-format',
			'stream-json',
			'--verbose',
			'--include-partial-messages',
			'--no-session-persistence',
			'--permission-mode',
			'manual',
			'--permission-prompts',
			'host',
			'--permission-prompt-tool',
			'stdio',
			'--model',
			'fake/conformance',
			'--settings',
			PINNED,
			'--mcp-config',
			JSON.stringify({
				mcpServers: { terminay_bot: { command: 'node', args: [mcpScript] } },
			}),
		],
		{
			cwd: '/home/bot',
			env: {
				PATH: process.env.PATH,
				HOME: '/home/bot',
				LANG: 'C.UTF-8',
				ANTHROPIC_API_KEY: key,
				ANTHROPIC_BASE_URL: fake.url,
				CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
				CLAUDE_CODE_MAX_RETRIES: '0',
				// Without --bare the CLI defers MCP tools behind ToolSearch, which a
				// real model uses and this offline fake model cannot. Offer them
				// directly so the gate can call one; nothing else changes.
				ENABLE_TOOL_SEARCH: 'false',
				CLAUDE_CODE_SHELL_PREFIX: '/usr/local/bin/terminay-tool-shell',
				TERMINAY_CREDENTIAL_VARIABLES: 'ANTHROPIC_API_KEY',
			},
			stdio: ['pipe', 'pipe', 'pipe'],
			// Lead its own process group so the check can kill the CLI's MCP server
			// with it when a turn completes but the process does not exit.
			detached: true,
		},
	);
	const events = [];
	let stderr = '';
	let permissions = 0;
	child.stderr.on('data', (c) => {
		stderr = (stderr + c).slice(-8192);
	});
	const send = (value) => child.stdin.write(`${JSON.stringify(value)}\n`);
	const exit = waitForNativeCliExit(child, {
		timeoutMs: NATIVE_CLI_TURN_TIMEOUT_MS,
		graceMs: NATIVE_CLI_EXIT_GRACE_MS,
		label: 'claude',
	});
	send({
		type: 'control_request',
		request_id: 'init',
		request: { subtype: 'initialize' },
	});
	for await (const line of createInterface({ input: child.stdout })) {
		const e = JSON.parse(line);
		events.push(e);
		if (e.type === 'control_response' && e.response.request_id === 'init')
			send({
				type: 'user',
				message: { role: 'user', content: 'Perform the conformance check.' },
				parent_tool_use_id: null,
				session_id: '',
			});
		if (e.type === 'control_request' && e.request.subtype === 'can_use_tool') {
			permissions++;
			assert.ok(
				action === 'mcp'
					? e.request.tool_name === 'mcp__terminay_bot__chat_post'
					: e.request.tool_name === 'Bash',
			);
			send({
				type: 'control_response',
				response: {
					subtype: 'success',
					request_id: e.request_id,
					response: allow
						? { behavior: 'allow', updatedInput: e.request.input }
						: { behavior: 'deny', message: 'Denied by conformance test' },
				},
			});
		}
		if (e.type === 'result') {
			// The turn is done. A rejection still requires the CLI's own exit, so it
			// is not settled and a killed process fails.
			if (!fake.state.rejectAuth) exit.settle();
			child.stdin.end();
		}
	}
	const result = await exit.promise;
	// The bot's own server loads, and Terminay's wins the name clash.
	const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
	const servers = Object.fromEntries(
		(init?.mcp_servers ?? []).map((s) => [s.name, s.status]),
	);
	assert.equal(servers.user_notes, 'connected', JSON.stringify(init));
	assert.equal(servers.terminay_bot, 'connected', JSON.stringify(init));
	if (fake.state.rejectAuth) {
		const rejection = nativeCliRejectionFailure(result, 'claude');
		assert.equal(
			rejection,
			null,
			`${rejection}\n${stderr}\n${JSON.stringify(events)}`,
		);
		console.log('claude native authentication rejection passed');
		return;
	}
	const failure = nativeCliExitFailure(result, 'claude');
	assert.equal(
		failure,
		null,
		`${failure}\n${stderr}\n${JSON.stringify(events)}`,
	);
	assert.equal(permissions, 1, JSON.stringify(events));
	assert.ok(
		events.some((e) => e.type === 'result' && !e.is_error),
		JSON.stringify(events),
	);
	if (allow && action === 'mcp')
		assert.equal(
			JSON.parse(await readFile('/home/bot/mcp-proof.json', 'utf8')).arguments
				.text,
			'native-mcp-proof',
		);
	else if (allow) {
		const proof = JSON.parse(
			await readFile('/home/bot/tool-proof.json', 'utf8'),
		);
		assert.deepEqual(proof.credentials, []);
	} else
		await assert.rejects(readFile('/home/bot/tool-proof.json'), {
			code: 'ENOENT',
		});
	console.log(`claude native permission ${allow ? 'allow' : 'deny'} passed`);
}
async function checkCodex(action = 'tool') {
	await rm('/home/bot/mcp-proof.json', { force: true });
	await rm('/home/bot/tool-proof.json', { force: true });
	fake.next(action);
	const args = [
		'exec',
		'--json',
		'--skip-git-repo-check',
		'--dangerously-bypass-approvals-and-sandbox',
		'--model',
		'fake/conformance',
		'-c',
		'model_provider="fake"',
		'-c',
		'model_providers.fake.name="Fake"',
		'-c',
		`model_providers.fake.base_url="${fake.url}/v1"`,
		'-c',
		'model_providers.fake.wire_api="responses"',
		'-c',
		'model_providers.fake.env_key="CODEX_API_KEY"',
		'-c',
		'mcp_servers.terminay_bot.command="node"',
		'-c',
		`mcp_servers.terminay_bot.args=${JSON.stringify([mcpScript])}`,
		'-c',
		'cli_auth_credentials_store="ephemeral"',
		'-c',
		'shell_environment_policy.exclude=["CODEX_API_KEY","OPENAI_API_KEY"]',
		'Perform the conformance check.',
	];
	const child = spawn('codex', args, {
		cwd: '/home/bot',
		env: {
			PATH: process.env.PATH,
			HOME: '/home/bot',
			CODEX_API_KEY: key,
			// Where the time goes, if a turn stalls: shown with its failure.
			RUST_LOG: 'codex_core=info,codex_exec=info,codex_mcp_client=info',
		},
		stdio: ['pipe', 'pipe', 'pipe'],
		// Lead its own process group so the check can kill the CLI's MCP server
		// with it when a turn completes but the process does not exit.
		detached: true,
	});
	child.stdin.end();
	let stdout = '';
	let stderr = '';
	child.stderr.on('data', (c) => (stderr = (stderr + c).slice(-8192)));
	const exit = waitForNativeCliExit(child, {
		timeoutMs: NATIVE_CLI_TURN_TIMEOUT_MS,
		graceMs: NATIVE_CLI_EXIT_GRACE_MS,
		label: 'codex',
	});
	// Read line by line so the turn's terminal marker settles the wait as soon as
	// it arrives, instead of only after the process closes its output.
	for await (const line of createInterface({ input: child.stdout })) {
		if (!line.trim()) continue;
		stdout += `${line}\n`;
		if (!fake.state.rejectAuth && JSON.parse(line).type === 'turn.completed')
			exit.settle();
	}
	const result = await exit.promise;
	if (fake.state.rejectAuth) {
		const rejection = nativeCliRejectionFailure(result, 'codex');
		assert.equal(rejection, null, `${rejection}\n${stderr}\n${stdout}`);
		console.log('codex native authentication rejection passed');
		return;
	}
	const failure = nativeCliExitFailure(result, 'codex');
	assert.equal(failure, null, `${failure}\n${stderr}\n${stdout}`);
	assert.ok(
		stdout
			.split('\n')
			.filter(Boolean)
			.map((l) => JSON.parse(l))
			.some((e) => e.type === 'turn.completed'),
		stdout,
	);
	if (action === 'mcp')
		assert.equal(
			JSON.parse(await readFile('/home/bot/mcp-proof.json', 'utf8')).arguments
				.text,
			'native-mcp-proof',
		);
	else {
		const proof = JSON.parse(
			await readFile('/home/bot/tool-proof.json', 'utf8'),
		);
		assert.deepEqual(proof.credentials, []);
	}
	assert.ok(
		fake.state.requests.some((r) => r.authorization === `Bearer ${key}`),
	);
	console.log('codex native streaming/model/tool/environment passed');
}
async function scan(directory) {
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = `${directory}/${entry.name}`;
		if (entry.isDirectory()) await scan(path);
		else if (entry.isFile())
			assert.equal(
				(await readFile(path)).includes(Buffer.from(key)),
				false,
				`Injected key reached disk: ${entry.name}`,
			);
	}
}
const selected = process.argv[2];
try {
	if (selected !== 'codex') {
		await checkClaude(true);
		await checkClaude(false);
		await checkClaude(true, 'mcp');
	}
	if (selected !== 'claude-code') {
		// The first codex launch in a fresh container paid about 18 s of cold
		// start (24 s against 6 s for the next turn in run 32133), most of the
		// 30 s turn bound, and went over it on a loaded host (run 32157). Load
		// the CLI and Node from disk once, untimed and bounded on its own, so
		// each turn measures the turn.
		const started = Date.now();
		for (const [command, args] of [['codex', ['--version']], ['node', ['-e', '0']]]) {
			const warm = spawnSync(command, args, { encoding: 'utf8', timeout: 60_000, env: { PATH: process.env.PATH, HOME: '/home/bot' } });
			assert.equal(warm.status, 0, `${command} ${args.join(' ')}: ${warm.error ?? warm.stderr}`);
		}
		console.log(`codex warm-up ${Date.now() - started}ms`);
		await checkCodex();
		await checkCodex('mcp');
	}
	fake.state.rejectAuth = true;
	if (selected !== 'codex') await checkClaude(true, 'text');
	if (selected !== 'claude-code') await checkCodex('text');
	await scan('/home/bot');
	console.log('native credentials never persisted');
} finally {
	await fake.close();
}
