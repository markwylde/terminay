import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const {
	getOpenCodeConfigPath,
	inspectOpenCodeRegistration,
	installOpenCode,
	isOpenCodeInstalled,
	resolveOpenCodeConfigPath,
	uninstallOpenCode,
} = await import('../dist/mcp/openCode.js');

const server = {
	command: '/Applications/Terminay.app/Contents/MacOS/Terminay',
	args: [
		'/Applications/Terminay.app/Contents/Resources/app.asar.unpacked/dist-electron/serverMcpEntry.js',
	],
	env: { ELECTRON_RUN_AS_NODE: '1' },
};

const expectedEntry = {
	type: 'local',
	command: [server.command, ...server.args],
	environment: server.env,
};

// @covers mcp-server: User-wide registration contract for each client
test('OpenCode creates a stable mcp.terminay entry and preserves unrelated configuration', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify({ model: 'kept', mcp: { existing: { type: 'remote', url: 'https://example.test/mcp' } } }, null, 2)}\n`,
		);

		assert.deepEqual(await inspectOpenCodeRegistration(server, home), {
			state: 'not-installed',
		});
		assert.deepEqual(await installOpenCode(server, home), {
			ok: true,
			installed: true,
			message: `Registered terminay in ${path}`,
		});

		const installed = JSON.parse(await readFile(path, 'utf8'));
		assert.equal(installed.model, 'kept');
		assert.deepEqual(installed.mcp.existing, {
			type: 'remote',
			url: 'https://example.test/mcp',
		});
		assert.deepEqual(installed.mcp.terminay, expectedEntry);
		assert.deepEqual(await inspectOpenCodeRegistration(server, home), {
			state: 'installed',
		});
		assert.equal(await isOpenCodeInstalled(home), true);

		const content = await readFile(path, 'utf8');
		assert.deepEqual(await installOpenCode(server, home), {
			ok: true,
			installed: true,
			message: `terminay is already registered in ${path}`,
		});
		assert.equal(await readFile(path, 'utf8'), content);

		assert.deepEqual(await uninstallOpenCode(server, home), {
			ok: true,
			installed: false,
			message: `Removed terminay from ${path}`,
		});
		const removed = JSON.parse(await readFile(path, 'utf8'));
		assert.equal('terminay' in removed.mcp, false);
		assert.deepEqual(removed.mcp.existing, installed.mcp.existing);
	});
});

test('OpenCode omits environment when the Terminay launch contract has none', async () => {
	await withHome(async (home) => {
		const noEnvironment = { command: server.command, args: server.args };
		assert.equal((await installOpenCode(noEnvironment, home)).ok, true);
		const config = JSON.parse(
			await readFile(getOpenCodeConfigPath(home), 'utf8'),
		);
		assert.deepEqual(config.mcp.terminay, {
			type: 'local',
			command: [server.command, ...server.args],
		});
	});
});

// @covers mcp-server: Ambiguous or unsupported provider configuration
test('OpenCode selects the sole .jsonc candidate but refuses JSONC syntax it cannot safely round-trip', async () => {
	await withHome(async (home) => {
		const directory = join(home, '.config', 'opencode');
		const jsoncPath = join(directory, 'opencode.jsonc');
		await mkdir(directory, { recursive: true });
		await writeFile(jsoncPath, '{"model":"kept"}\n');
		assert.equal(await resolveOpenCodeConfigPath(home), jsoncPath);
		assert.equal((await installOpenCode(server, home)).ok, true);
		assert.deepEqual(
			JSON.parse(await readFile(jsoncPath, 'utf8')).mcp.terminay,
			expectedEntry,
		);

		const unsafe = '{\n  // Keep this comment\n  "model": "kept"\n}\n';
		await writeFile(jsoncPath, unsafe);
		const inspection = await inspectOpenCodeRegistration(server, home);
		assert.equal(inspection.state, 'unavailable');
		assert.match(inspection.message, /JSONC that cannot safely round-trip/);
		const result = await installOpenCode(server, home);
		assert.equal(result.ok, false);
		assert.equal(await readFile(jsoncPath, 'utf8'), unsafe);
	});
});

// @covers mcp-server: Ambiguous or unsupported provider configuration
test('OpenCode reports two user config candidates as unavailable without mutation', async () => {
	await withHome(async (home) => {
		const directory = join(home, '.config', 'opencode');
		const jsonPath = getOpenCodeConfigPath(home);
		const jsoncPath = join(directory, 'opencode.jsonc');
		await mkdir(directory, { recursive: true });
		await writeFile(jsonPath, '{"model":"json"}\n');
		await writeFile(jsoncPath, '{"model":"jsonc"}\n');

		assert.equal(await resolveOpenCodeConfigPath(home), jsonPath);
		const inspection = await inspectOpenCodeRegistration(server, home);
		assert.equal(inspection.state, 'unavailable');
		assert.match(
			inspection.message,
			/Both .*opencode\.json and .*opencode\.jsonc exist/,
		);
		const action = await installOpenCode(server, home);
		assert.equal(action.ok, false);
		assert.equal(await readFile(jsonPath, 'utf8'), '{"model":"json"}\n');
		assert.equal(await readFile(jsoncPath, 'utf8'), '{"model":"jsonc"}\n');
	});
});

test('OpenCode refuses replacement or removal of a changed registration', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		const changed = `${JSON.stringify({ mcp: { terminay: { type: 'local', command: ['/user/terminay'] } } }, null, 2)}\n`;
		await writeFile(path, changed);

		assert.equal(
			(await inspectOpenCodeRegistration(server, home)).state,
			'changed',
		);
		for (const action of [
			installOpenCode(server, home),
			uninstallOpenCode(server, home),
		]) {
			const result = await action;
			assert.equal(result.ok, false);
			assert.equal(result.installed, true);
			assert.match(result.error, /has changed; review it before replacing it/);
			assert.equal(await readFile(path, 'utf8'), changed);
		}
	});
});

test('OpenCode refuses an existing V2 mcp.servers.terminay entry rather than creating a competing stable entry', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		const legacy = `${JSON.stringify({ mcp: { servers: { terminay: expectedEntry } } }, null, 2)}\n`;
		await writeFile(path, legacy);

		const inspection = await inspectOpenCodeRegistration(server, home);
		assert.equal(inspection.state, 'unavailable');
		assert.match(
			inspection.message,
			/incompatible mcp\.servers\.terminay layout/,
		);
		for (const action of [
			installOpenCode(server, home),
			uninstallOpenCode(server, home),
		]) {
			const result = await action;
			assert.equal(result.ok, false);
			assert.equal(result.installed, true);
			assert.match(result.error, /incompatible mcp\.servers layout/);
			assert.equal(await readFile(path, 'utf8'), legacy);
		}
	});
});

const PERSISTED_TOKEN = 'tc_persisted-terminal-capability';

// @covers mcp-server: The OpenCode registration never holds a terminal's capability
test('OpenCode reports and removes a persisted TERMINAY_CONTROL_TOKEN on install', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify(
				{
					model: 'kept',
					mcp: {
						terminay: {
							...expectedEntry,
							environment: {
								...expectedEntry.environment,
								TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN,
							},
						},
					},
				},
				null,
				2,
			)}\n`,
		);

		const status = await inspectOpenCodeRegistration(server, home);
		assert.equal(status.state, 'changed');
		assert.doesNotMatch(JSON.stringify(status), /tc_persisted/u);

		const result = await installOpenCode(server, home);
		assert.equal(result.ok, true);
		assert.doesNotMatch(JSON.stringify(result), /tc_persisted/u);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.equal(written.model, 'kept');
		assert.deepEqual(written.mcp.terminay, expectedEntry);
		assert.deepEqual(await inspectOpenCodeRegistration(server, home), {
			state: 'installed',
		});
	});
});

// @covers mcp-server: Install and repair remove a persisted terminal capability
test('OpenCode repair removes a persisted token and drops an emptied environment', async () => {
	await withHome(async (home) => {
		const bare = { command: server.command, args: server.args };
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify({ mcp: { terminay: { type: 'local', command: ['/old/terminay'], environment: { TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN } } } }, null, 2)}\n`,
		);
		assert.equal((await installOpenCode(bare, home, { replace: true })).ok, true);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.terminay, {
			type: 'local',
			command: [bare.command, ...bare.args],
		});
	});
});

// @covers mcp-server: The OpenCode registration never holds a terminal's capability
test('OpenCode reports a persisted capability in a mcp.servers.terminay entry, and repair removes it', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		// What opencode 2.4.2 was found to have written (#943).
		const legacyEntry = {
			type: 'local',
			command: ['/opt/terminay/current/bin/node', '/opt/terminay/current/server/dist/mcpEntry.js'],
			environment: {
				TERMINAY_CONTROL_SOCKET: '/var/lib/terminay/terminay-mcp-control.sock',
				TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN,
			},
		};
		await writeFile(
			path,
			`${JSON.stringify({ model: 'kept', mcp: { servers: { terminay: legacyEntry } } }, null, 2)}\n`,
		);

		const status = await inspectOpenCodeRegistration(server, home);
		assert.equal(status.state, 'changed');
		assert.doesNotMatch(JSON.stringify(status), /tc_persisted/u);

		// Settings offers Replace for a changed entry.
		const result = await installOpenCode(server, home, { replace: true });
		assert.equal(result.ok, true);
		assert.match(result.message, /incompatible mcp\.servers layout/u);
		assert.doesNotMatch(JSON.stringify(result), /tc_persisted/u);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.equal(written.model, 'kept');
		assert.equal('terminay' in (written.mcp ?? {}), false);
		assert.deepEqual(written.mcp.servers.terminay, {
			type: 'local',
			command: legacyEntry.command,
		});
		// The layout itself is still the user's to review.
		assert.equal(
			(await inspectOpenCodeRegistration(server, home)).state,
			'unavailable',
		);
		const again = await installOpenCode(server, home);
		assert.equal(again.ok, false);
		assert.match(again.error, /incompatible mcp\.servers layout/u);
	});
});

// @covers mcp-server: Install and repair remove a persisted terminal capability
test('OpenCode removes an empty or socket-only capability and keeps other environment', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify({ mcp: { terminay: { ...expectedEntry, environment: { ...expectedEntry.environment, TERMINAY_CONTROL_TOKEN: '', TERMINAY_CONTROL_SOCKET: '/s.sock' } } } }, null, 2)}\n`,
		);
		assert.equal((await inspectOpenCodeRegistration(server, home)).state, 'changed');
		assert.equal((await installOpenCode(server, home)).ok, true);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.terminay, expectedEntry);
	});
});

test('OpenCode removes a persisted token from a customised entry even when it refuses the rest', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		const custom = {
			type: 'local',
			command: ['/custom/terminay'],
			environment: { KEEP: '1', TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN },
		};
		await writeFile(path, `${JSON.stringify({ mcp: { terminay: custom } }, null, 2)}\n`);
		const result = await installOpenCode(server, home);
		assert.equal(result.ok, false);
		assert.match(result.error, /has changed/u);
		assert.doesNotMatch(JSON.stringify(result), /tc_persisted/u);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.terminay, {
			type: 'local',
			command: ['/custom/terminay'],
			environment: { KEEP: '1' },
		});
		assert.equal((await inspectOpenCodeRegistration(server, home)).state, 'changed');
	});
});

test('OpenCode removes a capability from a stable entry beside a mcp.servers entry', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify({ mcp: { servers: { terminay: { type: 'local', command: ['/x'] } }, terminay: { ...expectedEntry, environment: { ...expectedEntry.environment, TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN } } } }, null, 2)}\n`,
		);
		assert.equal((await inspectOpenCodeRegistration(server, home)).state, 'changed');
		const result = await installOpenCode(server, home);
		assert.equal(result.ok, true);
		assert.match(result.message, /incompatible mcp\.servers layout/u);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.terminay, expectedEntry);
		assert.deepEqual(written.mcp.servers.terminay, { type: 'local', command: ['/x'] });
		assert.equal(
			(await inspectOpenCodeRegistration(server, home)).state,
			'unavailable',
		);
	});
});

// @covers mcp-server: Install and repair remove a persisted terminal capability
test('OpenCode removal takes a registration that carries a capability, and never leaves one behind', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		const leaky = { ...expectedEntry, environment: { ...expectedEntry.environment, TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN } };
		await writeFile(path, `${JSON.stringify({ mcp: { terminay: leaky } }, null, 2)}\n`);
		const removed = await uninstallOpenCode(server, home);
		assert.equal(removed.ok, true);
		assert.equal('terminay' in JSON.parse(await readFile(path, 'utf8')).mcp, false);

		const custom = { type: 'local', command: ['/custom'], environment: { TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN } };
		await writeFile(path, `${JSON.stringify({ mcp: { terminay: custom } }, null, 2)}\n`);
		const refused = await uninstallOpenCode(server, home);
		assert.equal(refused.ok, false);
		assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).mcp.terminay, {
			type: 'local',
			command: ['/custom'],
		});
	});
});

test('OpenCode removal leaves a mcp.servers layout for review but takes its capability', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		await mkdir(join(home, '.config', 'opencode'), { recursive: true });
		await writeFile(
			path,
			`${JSON.stringify({ mcp: { servers: { terminay: { type: 'local', command: ['/x'], environment: { TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN } } }, terminay: { ...expectedEntry, environment: { ...expectedEntry.environment, TERMINAY_CONTROL_SOCKET: '/s.sock' } } } }, null, 2)}\n`,
		);
		const result = await uninstallOpenCode(server, home);
		assert.equal(result.ok, false);
		assert.match(result.error, /incompatible mcp\.servers layout/u);
		assert.doesNotMatch(JSON.stringify(result), /tc_persisted/u);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.servers.terminay, { type: 'local', command: ['/x'] });
		assert.deepEqual(written.mcp.terminay, expectedEntry);
	});
});

// @covers mcp-server: The OpenCode registration never holds a terminal's capability
test('OpenCode never writes a control token from the Terminay launch contract', async () => {
	await withHome(async (home) => {
		const path = getOpenCodeConfigPath(home);
		const leaky = {
			...server,
			env: {
				...server.env,
				TERMINAY_CONTROL_TOKEN: PERSISTED_TOKEN,
				TERMINAY_CONTROL_SOCKET: '/s.sock',
			},
		};
		assert.equal((await installOpenCode(leaky, home)).ok, true);
		const written = JSON.parse(await readFile(path, 'utf8'));
		assert.deepEqual(written.mcp.terminay, expectedEntry);
	});
});

async function withHome(run) {
	const home = await mkdtemp(join(tmpdir(), 'terminay-mcp-install-opencode-'));
	try {
		await run(home);
	} finally {
		await rm(home, { recursive: true, force: true });
	}
}
