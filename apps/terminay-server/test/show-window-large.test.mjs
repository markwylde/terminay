import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { startStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

const mcpEntry = join(fileURLToPath(new URL('../', import.meta.url)), 'dist', 'mcpEntry.js');

// Issue #1290: an agent showing one generated 2.2 MB PNG, inlined as a ~3 MB
// page, was refused with "html_file must be at most 512 KiB". Window content
// has no size limit: a document or data of any size opens a window, and the
// call returns its handle as soon as the window exists.
// @covers mcp-server: show_window sends large content to the server in parts
// @covers mcp-server: show_window loads a document of any size from a file and carries data
// @covers mcp-server: App window tools take content of any size
test('show_window opens a window for a document and data far over the old caps', {
	skip: process.platform === 'win32',
}, async (t) => {
	const server = await startServer(t);
	const root = await mkdtemp(join(tmpdir(), 'terminay-large-window-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const env = await server.terminalEnvironment();
	const client = await connectMcp(env);
	t.after(() => client.close().catch(() => {}));

	// A ~3 MB page: a 2.2 MB image inlined as base64.
	await t.test('a ~3 MB html_file', async () => {
		const image = randomBytes(2.2 * 1024 * 1024).toString('base64');
		const page = join(root, 'image.html');
		await writeFile(page, `<!doctype html><img alt="generated" src="data:image/png;base64,${image}">`);
		// No client is connected to this server: the call answers once the
		// window exists, never waiting for anyone to load it.
		const started = performance.now();
		const shown = await client.callTool({
			name: 'show_window',
			arguments: { title: 'Generated image', html_file: page },
		});
		assert.notEqual(shown.isError, true, firstText(shown).slice(0, 300));
		assert.match(result(shown).window, /^win_/);
		assert.ok(performance.now() - started < 30_000);
	});

	await t.test('data over 64 KiB', async () => {
		const shown = await client.callTool({
			name: 'show_window',
			arguments: { title: 'Large data', html: '<p>rows</p>', data: { rows: 'd'.repeat(256 * 1024) } },
		});
		assert.notEqual(shown.isError, true, firstText(shown).slice(0, 300));
		assert.match(result(shown).window, /^win_/);
	});

	await t.test('inline html over 512 KiB', async () => {
		const shown = await client.callTool({
			name: 'show_window',
			arguments: { title: 'Large inline', html: `<!doctype html><pre>${'x'.repeat(1024 * 1024)}</pre>` },
		});
		assert.notEqual(shown.isError, true, firstText(shown).slice(0, 300));
		assert.match(result(shown).window, /^win_/);
	});

	const listed = result(await client.callTool({ name: 'list_windows', arguments: {} }));
	assert.deepEqual(
		listed.windows.map((window) => window.title).sort(),
		['Generated image', 'Large data', 'Large inline'],
	);
});

function firstText(called) {
	return called.content?.[0]?.text ?? '';
}

function result(called) {
	const text = firstText(called);
	return JSON.parse(text.slice(text.indexOf('\n') + 1));
}

async function connectMcp(env) {
	const client = new Client({ name: 'show-window-large-test', version: '1.0.0' });
	await client.connect(
		new StdioClientTransport({
			command: process.execPath,
			args: [mcpEntry],
			env: {
				PATH: process.env.PATH ?? '',
				TERMINAY_CONTROL_SOCKET: env.TERMINAY_CONTROL_SOCKET,
				TERMINAY_CONTROL_TOKEN: env.TERMINAY_CONTROL_TOKEN,
			},
		}),
	);
	return client;
}

async function startServer(t) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-large-window-server-'));
	const dataRoot = join(root, 'data');
	const envFile = join(root, 'terminal-env.json');
	const shell = join(root, 'shell.sh');
	await mkdir(dataRoot, { recursive: true });
	await writeFile(
		shell,
		`#!/bin/sh\n"${process.execPath}" -e 'require("fs").writeFileSync(process.argv[1] + ".tmp", JSON.stringify(process.env)); require("fs").renameSync(process.argv[1] + ".tmp", process.argv[1])' "${envFile}"\nexec sleep 600\n`,
	);
	await chmod(shell, 0o755);
	await writeFile(
		join(dataRoot, 'settings.v1.json'),
		JSON.stringify({ shell: { program: '/bin/sh', startupMode: 'non-login', extraArgs: shell } }),
	);
	await withoutServerDesktop(dataRoot);
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: [
			'--server-id',
			'show-window-large',
			'--data-root',
			dataRoot,
			'--project-root',
			root,
			'--endpoint',
			'disabled',
			'--agent-integration',
			'disabled',
			'--vault-unlock-fd',
			'3',
		],
	});
	assert.equal(ready.ready, true);
	t.after(async () => {
		await stop();
		await rm(root, { recursive: true, force: true });
	});
	return {
		async terminalEnvironment() {
			for (;;) {
				try {
					return JSON.parse(await readFile(envFile, 'utf8'));
				} catch {
					await new Promise((resolve) => setTimeout(resolve, 50));
				}
			}
		},
	};
}
