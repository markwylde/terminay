import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	createAgentExtensionHarness,
	fixtureMcpServerCommand,
} from '@terminay/extension-api/testing';
import { createBuiltInAgentsExtension } from '../dist/index.js';

const manifest = JSON.parse(
	await readFile(new URL('../package.json', import.meta.url), 'utf8'),
).terminay;
const target = (id) => `com.terminay.builtin-agents/${id}`;

async function harnessIn(t) {
	const home = await mkdtemp(join(tmpdir(), 'builtin-agents-mcp-'));
	t.after(() => rm(home, { recursive: true, force: true }));
	const harness = await createAgentExtensionHarness(
		createBuiltInAgentsExtension({ mcp: { homeDirectory: home } }),
		{ manifest },
	);
	t.after(() => harness.dispose());
	return { harness, home };
}

// @covers builtin-agents-extension: Built-in MCP install targets
test('each target installs, detects, and removes exactly the host-supplied command', async (t) => {
	const { harness, home } = await harnessIn(t);
	const paths = {
		'claude-code': join(home, '.claude.json'),
		codex: join(home, '.codex', 'config.toml'),
		cursor: join(home, '.cursor', 'mcp.json'),
		antigravity: join(home, '.gemini', 'config', 'mcp_config.json'),
		grok: join(home, '.grok', 'config.toml'),
		opencode: join(home, '.config', 'opencode', 'opencode.json'),
	};
	for (const [id, configPath] of Object.entries(paths)) {
		assert.deepEqual(
			await harness.mcpStatus(target(id)),
			{ state: 'not-installed', configPath },
			id,
		);
		const installed = await harness.mcpInstall(target(id));
		assert.equal(installed.ok, true, id);
		assert.equal(installed.installed, true, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'installed', id);
		assert.equal(
			(
				await harness.mcpStatus(target(id), {
					...fixtureMcpServerCommand,
					args: ['/elsewhere/serverMcpEntry.js'],
				})
			).state,
			'changed',
			id,
		);
		const removed = await harness.mcpUninstall(target(id));
		assert.equal(removed.ok, true, id);
		assert.equal(removed.installed, false, id);
		assert.equal(
			(await harness.mcpStatus(target(id))).state,
			'not-installed',
			id,
		);
	}
});

// @covers mcp-server: Terminay-owned registration entry
test('the Claude Code target writes the host command and nothing else', async (t) => {
	const { harness, home } = await harnessIn(t);
	await harness.mcpInstall(target('claude-code'));
	const config = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8'));
	assert.deepEqual(config.mcpServers.terminay, fixtureMcpServerCommand);
});

/** Every file under `root`, keyed by its path relative to it. */
async function filesUnder(root) {
	const files = {};
	for (const entry of await readdir(root, { recursive: true, withFileTypes: true }))
		if (entry.isFile()) {
			const path = join(entry.parentPath, entry.name);
			files[path.slice(root.length + 1)] = await readFile(path, 'utf8');
		}
	return files;
}

// @covers mcp-server: MCP is independent of agent status observation
test('installing, replacing, and removing every target leaves provider hook configuration untouched', async (t) => {
	const { harness, home } = await harnessIn(t);
	// Hook and agent-status configuration a person or another tool set up.
	const hooks = {
		'.claude/settings.json': JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify' }] }] } }),
		'.codex/hooks.json': JSON.stringify({ hooks: { stop: ['notify'] } }),
		'.cursor/hooks.json': JSON.stringify({ version: 1, hooks: { stop: [{ command: 'notify' }] } }),
		'.gemini/settings.json': JSON.stringify({ hooks: { AfterAgent: [{ command: 'notify' }] } }),
		'.omp/agent/settings.json': JSON.stringify({ hooks: ['notify'] }),
	};
	for (const [path, content] of Object.entries(hooks)) {
		await mkdir(join(home, path, '..'), { recursive: true });
		await writeFile(join(home, path), content);
	}
	const mcpConfig = new Set([
		'.claude.json',
		'.codex/config.toml',
		'.cursor/mcp.json',
		'.gemini/config/mcp_config.json',
		'.grok/config.toml',
		'.config/opencode/opencode.json',
	]);
	const ids = ['claude-code', 'codex', 'cursor', 'antigravity', 'grok', 'opencode'];
	const check = async (step) => {
		const files = await filesUnder(home);
		for (const [path, content] of Object.entries(hooks))
			assert.equal(files[path], content, `${step}: ${path} is untouched`);
		for (const path of Object.keys(files))
			assert.ok(path in hooks || mcpConfig.has(path), `${step}: only MCP configuration was written, not ${path}`);
	};
	for (const id of ids) assert.equal((await harness.mcpInstall(target(id))).installed, true, id);
	await check('install');
	for (const id of ids) assert.equal((await harness.mcpReplace(target(id))).ok, true, id);
	await check('replace');
	for (const id of ids) assert.equal((await harness.mcpUninstall(target(id))).installed, false, id);
	await check('uninstall');
});

// @covers builtin-agents-extension: Built-in MCP install targets
test('targets work while every harness is switched off', async (t) => {
	const { harness } = await harnessIn(t);
	await harness.start(undefined, { enabledHarnesses: [] });
	for (const id of ['codex', 'antigravity']) {
		assert.equal((await harness.mcpInstall(target(id))).installed, true, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'installed', id);
		assert.equal((await harness.mcpUninstall(target(id))).installed, false, id);
	}
});

test('replace writes the host command over a changed entry; install still refuses', async (t) => {
	const { harness, home } = await harnessIn(t);
	const stale = {
		...fixtureMcpServerCommand,
		command: '/opt/terminay/versions/canary-old/bin/node',
		args: ['/opt/terminay/versions/canary-old/server/dist/mcpEntry.js'],
	};
	for (const id of ['claude-code', 'codex', 'cursor', 'antigravity', 'grok', 'opencode']) {
		assert.equal((await harness.mcpInstall(target(id), stale)).ok, true, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'changed', id);
		assert.equal((await harness.mcpInstall(target(id))).ok, false, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'changed', id);
		const replaced = await harness.mcpReplace(target(id));
		assert.equal(replaced.ok, true, id);
		assert.equal(replaced.installed, true, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'installed', id);
		assert.equal((await harness.mcpReplace(target(id))).ok, true, id);
		assert.equal((await harness.mcpStatus(target(id))).state, 'installed', id);
	}
	const claude = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8'));
	assert.deepEqual(claude.mcpServers.terminay, fixtureMcpServerCommand);
	const codex = await readFile(join(home, '.codex', 'config.toml'), 'utf8');
	assert.doesNotMatch(codex, /canary-old/u);
	assert.equal(codex.match(/\[mcp_servers\.terminay\]/gu)?.length, 1);
});

test('replace preserves other configuration and never rewrites an unparsable file', async (t) => {
	const { harness, home } = await harnessIn(t);
	const path = join(home, '.claude.json');
	await writeFile(
		path,
		JSON.stringify({
			theme: 'dark',
			mcpServers: {
				other: { command: 'other' },
				terminay: { command: '/stale/node', args: ['/stale/entry.js'] },
			},
		}),
	);
	assert.equal((await harness.mcpReplace(target('claude-code'))).ok, true);
	const config = JSON.parse(await readFile(path, 'utf8'));
	assert.equal(config.theme, 'dark');
	assert.deepEqual(config.mcpServers.other, { command: 'other' });
	assert.deepEqual(config.mcpServers.terminay, fixtureMcpServerCommand);

	await writeFile(path, '{ not json');
	assert.equal((await harness.mcpReplace(target('claude-code'))).ok, false);
	assert.equal(await readFile(path, 'utf8'), '{ not json');
});
