import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validateExtensionManifest } from '@terminay/extension-api';
import { createAgentExtensionHarness } from '@terminay/extension-api/testing';
import {
	BOT_AGENT_IDS,
	createBotAgent,
	createBuiltInAgentsExtension,
} from '../dist/index.js';

const manifest = JSON.parse(
	await readFile(new URL('../package.json', import.meta.url), 'utf8'),
).terminay;
const signal = () => new AbortController().signal;

test('Claude Code declares its native memory folder and background model; Codex declares neither', async () => {
	const claude = manifest.contributes.botAgents.find(
		(a) => a.id === BOT_AGENT_IDS.claude,
	);
	const codex = manifest.contributes.botAgents.find(
		(a) => a.id === BOT_AGENT_IDS.codex,
	);
	// Claude Code keeps per-project memory under ~/.claude/projects/<cwd>,
	// where <cwd> is the session's working directory with every character
	// other than a letter or digit replaced by '-'. Bot sessions run in
	// /home/bot (bot-cli-runtime), so the folder is -home-bot.
	const cwd = '/home/bot';
	assert.equal(
		claude.nativeMemory.directory,
		`.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, '-')}/memory`,
	);
	assert.equal(claude.nativeMemory.directory, '.claude/projects/-home-bot/memory');
	assert.equal(claude.backgroundModel, 'haiku');
	const listed = await createBotAgent('claude').models(signal());
	assert.ok(listed.some((m) => m.id === claude.backgroundModel));
	assert.equal(codex.nativeMemory, undefined);
	assert.equal(codex.backgroundModel, undefined);
});

// @covers builtin-agents-extension: Built-in native CLI bot agents
test('3.1 manifest validates and README records exact adapter pins', async () => {
	const result = validateExtensionManifest(manifest);
	assert.equal(result.ok, true, JSON.stringify(result));
	const readme = await readFile(
		new URL('../README.md', import.meta.url),
		'utf8',
	);
	for (const declaration of manifest.contributes.botAgents) {
		for (const pin of declaration.imageInstall.npm)
			assert.ok(readme.includes(pin));
	}
	const codex = manifest.contributes.botAgents.find(
		(a) => a.id === BOT_AGENT_IDS.codex,
	);
	// Codex signs in per bot, inside its container; no host file is shared.
	assert.deepEqual(codex.deviceSignIn.command, {
		executable: 'codex',
		args: ['login', '--device-auth'],
	});
	assert.equal(codex.nativeDriver, 'codex-cli');
	assert.equal(codex.runtimeVersion, '0.165.0');
	assert.equal(codex.autonomousOnly, true);
	assert.match(
		codex.botConfigFiles[0].contents,
		/cli_auth_credentials_store = "ephemeral"/,
	);
	assert.match(
		codex.botConfigFiles[0].contents,
		/exclude = \["CODEX_API_KEY", "OPENAI_API_KEY"\]/,
	);
	const claude = manifest.contributes.botAgents.find(
		(a) => a.id === BOT_AGENT_IDS.claude,
	);
	assert.equal(claude.autonomousOnly, false);
	assert.equal(claude.launchEnvironment.CLAUDE_CODE_MAX_RETRIES, '0');
	assert.equal(
		claude.launchEnvironment.CLAUDE_CODE_SHELL_PREFIX,
		'/usr/local/bin/terminay-tool-shell',
	);
	assert.deepEqual(codex.deviceSignIn.signOutCommand, {
		executable: 'codex',
		args: ['logout'],
	});
	assert.match(
		codex.deviceSignIn.configFiles[0].contents,
		/cli_auth_credentials_store = "file"/,
	);
	assert.match(
		codex.deviceSignIn.configFiles[0].contents,
		/exclude = \["CODEX_API_KEY", "OPENAI_API_KEY"\]/,
	);
	assert.deepEqual(claude.deviceSignIn.command, {
		executable: 'claude',
		args: ['auth', 'login', '--claudeai'],
	});
	assert.deepEqual(claude.deviceSignIn.signOutCommand, {
		executable: 'claude',
		args: ['auth', 'logout'],
	});
	assert.equal(claude.deviceSignIn.label, 'Sign in with Claude');
	assert.match(claude.deviceSignIn.help, /paste.*authorization code/);
	assert.match(claude.credentialSecrets[0].help, /claude setup-token/);
});

for (const agent of ['claude', 'codex']) {
	// @covers builtin-agents-extension: Built-in native CLI bot agents
	test(`3.2 ${agent}: model list and launch use native configuration`, async () => {
		const runtime = createBotAgent(agent);
		const models = await runtime.models(signal());
		assert.ok(models.length > 0 && models.length <= 64);
		assert.ok(models.every((m) => typeof m.id === 'string' && m.id.length > 0));
		const first = models[0].id;
		models[0].id = 'mutated';
		assert.equal((await runtime.models(signal()))[0].id, first);
		for (const modelId of [null, first])
			assert.deepEqual(await runtime.launch({ modelId }, signal()), {
				args: [],
				env: {},
			});
		const aborted = AbortSignal.abort();
		await assert.rejects(runtime.models(aborted), { name: 'AbortError' });
		await assert.rejects(runtime.status(aborted), { name: 'AbortError' });
		await assert.rejects(runtime.launch({ modelId: null }, aborted), {
			name: 'AbortError',
		});
	});
}

for (const agent of ['claude', 'codex']) {
	test(`3.2 ${agent} bot status is independent of server account credentials`, async () => {
		assert.deepEqual(await createBotAgent(agent).status(signal()), {
			state: 'ready',
		});
	});
}

// @covers builtin-agents-extension: Built-in bot agents
test('bot agents register independently and dispose with the extension', async (t) => {
	const harness = await createAgentExtensionHarness(
		createBuiltInAgentsExtension(),
		{ manifest },
	);
	t.after(() => harness.dispose());
	assert.deepEqual(
		harness.registeredBotAgentIds(),
		Object.values(BOT_AGENT_IDS),
	);
	for (const id of Object.values(BOT_AGENT_IDS)) {
		assert.equal((await harness.botAgentModels(id)).available, true);
		assert.deepEqual(await harness.botAgentLaunch(id, { modelId: null }), {
			available: true,
			value: { args: [], env: {} },
		});
	}
	await harness.dispose();
	assert.deepEqual(harness.registeredBotAgentIds(), []);
});
