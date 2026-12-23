import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'smol-toml';

const { inspectCodexRegistration, installCodex, uninstallCodex } = await import(
	'../dist/mcp/codex.js'
);
const { inspectGrokRegistration, installGrok, uninstallGrok } = await import(
	'../dist/mcp/grok.js'
);
const { renderCodexBlock, renderGrokBlock } = await import(
	'../dist/mcp/tomlEntry.js'
);

const server = {
	command: '/Apps/Terminay',
	args: ['/Apps/dist-electron/serverMcpEntry.js'],
	env: { ELECTRON_RUN_AS_NODE: '1' },
};

const clients = [
	{
		name: 'Codex',
		dir: '.codex',
		inspect: inspectCodexRegistration,
		install: installCodex,
		uninstall: uninstallCodex,
		render: renderCodexBlock,
	},
	{
		name: 'Grok',
		dir: '.grok',
		inspect: inspectGrokRegistration,
		install: installGrok,
		uninstall: uninstallGrok,
		render: renderGrokBlock,
	},
];

/** Run `action` against a temporary home holding `content`; return its result and the file. */
async function withConfig(client, content, action) {
	const home = await mkdtemp(join(tmpdir(), 'terminay-toml-test-'));
	const path = join(home, client.dir, 'config.toml');
	try {
		await mkdir(join(home, client.dir), { recursive: true });
		await writeFile(path, content, 'utf8');
		const result = await action(home);
		return { result, content: await readFile(path, 'utf8') };
	} finally {
		await rm(home, { recursive: true, force: true });
	}
}

const headers = (content) =>
	content.split('\n').filter((line) => /^\s*\[.*terminay/.test(line));

for (const client of clients) {
	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} uninstall removes the entry's sub-tables`, async () => {
		const other = '[mcp_servers.other]\ncommand = "x"\n';
		const tool =
			'[mcp_servers.terminay.tools.list_terminals]\napproval_mode = "approve"\n';
		const before = `${client.render(server)}\n\n${tool}\n${other}`;
		const { result, content } = await withConfig(client, before, (home) =>
			client.uninstall(server, home),
		);
		assert.equal(result.ok, true);
		assert.equal(content, other);
	});

	for (const [label, header] of [
		['a commented header', '[mcp_servers.terminay] # added by hand'],
		['a quoted header', '[mcp_servers."terminay"]'],
	]) {
		// @covers mcp-server: TOML registration keeps the client configuration loadable
		test(`${client.name} install does not duplicate a table with ${label}`, async () => {
			const before = `${client.render(server).replace('[mcp_servers.terminay]', header)}\n`;
			const { content } = await withConfig(client, before, (home) =>
				client.install(server, home, { replace: true }),
			);
			assert.equal(headers(content).length, 1, content);
			assert.doesNotThrow(() => parse(content));
		});
	}

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} install refuses to write a result that is not TOML`, async () => {
		const before = '[broken\nkey = \n';
		const { result, content } = await withConfig(client, before, (home) =>
			client.install(server, home),
		);
		assert.equal(result.ok, false);
		assert.equal(content, before);
	});
}

for (const client of clients) {
	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} uninstall finds sub-tables anywhere, however they are written`, async () => {
		const before = [
			'[ mcp_servers . "terminay" . tools.a ]',
			'approval_mode = "approve"',
			'',
			'[other]',
			'matrix = [',
			'  [1],',
			'] # [',
			'note = """',
			'[mcp_servers.terminay]',
			'\\""" still the string',
			'"""',
			'big = 9223372036854775807',
			'',
			"[mcp_servers.'terminay'] # mine",
			...client.render(server).split('\n').slice(1),
			'',
			'# about the next table',
			'[[mcp_servers.terminay.extra]]',
			'x = 1',
			'',
		].join('\n');
		const { result, content } = await withConfig(client, before, (home) =>
			client.uninstall(server, home),
		);
		assert.equal(result.ok, true, result.error);
		const after = parse(content, { integersAsBigInt: true });
		assert.equal(after.mcp_servers, undefined);
		assert.equal(
			after.other.note,
			'[mcp_servers.terminay]\n""" still the string\n',
		);
		assert.match(content, /# about the next table/);
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} uninstall clears sub-tables left without their entry`, async () => {
		const before = '[a]\nk = 1\n\n[mcp_servers.terminay.tools.b]\nx = 1\n';
		const { content } = await withConfig(client, before, (home) =>
			client.uninstall(server, home),
		);
		assert.equal(content, '[a]\nk = 1\n');
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} uninstall removes a duplicated entry`, async () => {
		const block = client.render(server);
		const { content } = await withConfig(
			client,
			`${block}\n\n${block}\n`,
			(home) => client.uninstall(server, home),
		);
		assert.equal(content, '');
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} replace leaves one definition of env`, async () => {
		const before =
			'[mcp_servers.terminay]\ncommand = "old"\n\n[mcp_servers.terminay.env]\nA = "1"\n\n[mcp_servers.terminay.tools.b]\nx = 1\n';
		const { result, content } = await withConfig(client, before, (home) =>
			client.install(server, home, { replace: true }),
		);
		assert.equal(result.ok, true, result.error);
		const entry = parse(content).mcp_servers.terminay;
		assert.deepEqual({ ...entry.env }, server.env);
		assert.equal(entry.tools.b.x, 1);
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} treats a re-spelled header as the same entry`, async () => {
		const before = `${client.render(server).replace('[mcp_servers.terminay]', '[mcp_servers."terminay"] # mine')}\r\n`;
		const { result, content } = await withConfig(client, before, (home) =>
			client.install(server, home),
		);
		assert.equal(result.ok, true, result.error);
		assert.equal(content, before);
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} install refuses to add a table beside an inline entry`, async () => {
		const before = '[mcp_servers]\nterminay = { command = "x" }\n';
		const { result, content } = await withConfig(client, before, (home) =>
			client.install(server, home),
		);
		assert.equal(result.ok, false);
		assert.match(result.error, /defined without a/);
		assert.equal(content, before);
	});
}

for (const client of clients) {
	for (const [label, before] of [
		['a file that is not TOML', 'token = "s3cret"\n[broken\n'],
		['an inline entry', '[mcp_servers]\nterminay = { command = "s3cret" }\n'],
		['a dotted key', 'mcp_servers.terminay.command = "s3cret"\n'],
		[
			'a dotted key that launches nothing',
			'mcp_servers.terminay.enabled = false\n',
		],
		[
			'a dotted key beside a sub-table',
			'mcp_servers.terminay.enabled = false\n[mcp_servers.terminay.tools.a]\nx = 1\n',
		],
		['an array of tables', '[[mcp_servers.terminay]]\ncommand = "x"\n'],
	]) {
		// @covers mcp-server: An unreadable TOML registration is reported, not rewritten
		test(`${client.name} reports ${label} as unavailable`, async () => {
			const { result, content } = await withConfig(client, before, (home) =>
				client.inspect(server, home),
			);
			assert.equal(result.state, 'unavailable');
			assert.doesNotMatch(result.message, /s3cret/);
			assert.equal(content, before);
		});
	}

	// @covers mcp-server: An unreadable TOML registration is reported, not rewritten
	test(`${client.name} uninstall does not claim an inline entry is gone`, async () => {
		const before = '[mcp_servers]\nterminay = { command = "x" }\n';
		const { result, content } = await withConfig(client, before, (home) =>
			client.uninstall(undefined, home),
		);
		assert.equal(result.ok, false);
		assert.equal(content, before);
	});
}

for (const client of clients) {
	// @covers mcp-server: An unreadable TOML registration is reported, not rewritten
	test(`${client.name} uninstall leaves a file that is not TOML alone`, async () => {
		const before = `${client.render(server)}\n\n[broken\n`;
		const { result, content } = await withConfig(client, before, (home) =>
			client.uninstall(server, home),
		);
		assert.equal(result.ok, false);
		assert.match(result.error, /not valid TOML \(line \d+, column \d+/);
		assert.equal(content, before);
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} offers to repair a duplicated table, and only replace rewrites a custom one`, async () => {
		const custom = '[mcp_servers.terminay]\ncommand = "/custom"\n';
		const before = `${client.render(server)}\n\n${custom}`;
		const status = await withConfig(client, before, (home) =>
			client.inspect(server, home),
		);
		assert.equal(status.result.state, 'changed');
		for (const action of [client.install, client.uninstall]) {
			const { result, content } = await withConfig(client, before, (home) =>
				action(server, home),
			);
			assert.equal(result.ok, false);
			assert.equal(content, before);
		}
		const { result, content } = await withConfig(client, before, (home) =>
			client.install(server, home, { replace: true }),
		);
		assert.equal(result.ok, true, result.error);
		assert.equal(headers(content).length, 1, content);
		assert.doesNotThrow(() => parse(content));
	});

	// @covers mcp-server: TOML registration keeps the client configuration loadable
	test(`${client.name} reports a re-spelled header as installed`, async () => {
		const before = `${client.render(server).replace('[mcp_servers.terminay]', '[ mcp_servers."terminay" ] # mine')}\n`;
		const { result } = await withConfig(client, before, (home) =>
			client.inspect(server, home),
		);
		assert.equal(result.state, 'installed');
	});
}
