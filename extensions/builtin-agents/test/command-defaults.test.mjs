import assert from 'node:assert/strict';
import {
	chmod,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	utimes,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { validateExtensionManifest } from '@terminay/extension-api';
import { createAgentExtensionHarness } from '@terminay/extension-api/testing';
import {
	CLAUDE_COMMAND_DEFAULT_ID,
	CODEX_COMMAND_DEFAULT_ID,
	createBuiltInAgentsExtension,
	OPENCODE_COMMAND_DEFAULT_ID,
	openCodeExceptions,
	readAgentViewRefusal,
	readHelp,
	readOpenCodeHelp,
} from '../dist/index.js';

const manifest = JSON.parse(
	await readFile(new URL('../package.json', import.meta.url), 'utf8'),
).terminay;

const SUPPORTED_HELP = `Codex CLI

Usage: codex [OPTIONS] [PROMPT]

Options:
  -m, --model <MODEL>
      --no-daemon
          Run the session in this process instead of the shared app server
  -h, --help
`;

async function root(t) {
	const directory = await mkdtemp(join(tmpdir(), 'builtin-agents-defaults-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	return directory;
}

/** A fake codex whose --help prints `help` and exits with `code`. */
async function codex(home, body) {
	const path = join(home, '.local', 'bin', 'codex');
	await mkdir(join(path, '..'), { recursive: true });
	await writeFile(path, `#!/bin/sh\n${body}\n`);
	await chmod(path, 0o755);
	return path;
}

function printing(help, code = 0) {
	return `cat <<'HELP'\n${help}HELP\nexit ${code}`;
}

async function harnessWith(t, home, codexCommandDefault) {
	const harness = await createAgentExtensionHarness(
		createBuiltInAgentsExtension({
			locator: {
				env: { PATH: '/nonexistent' },
				homeDirectory: home,
				loginShellPath: async () => undefined,
			},
			...(codexCommandDefault === undefined ? {} : { codexCommandDefault }),
		}),
		{ manifest },
	);
	t.after(() => harness.dispose());
	return harness;
}

test('the manifest declares the claude and codex command defaults under their harnesses, and opencode with none', () => {
	assert.equal(validateExtensionManifest(manifest).ok, true);
	assert.ok(manifest.permissions.includes('terminal-command-defaults'));
	assert.deepEqual(manifest.contributes.terminalCommandDefaults, [
		{
			id: CLAUDE_COMMAND_DEFAULT_ID,
			command: 'claude',
			harness: {
				source: 'com.terminay.builtin-agents/agents',
				harness: 'claude-code',
			},
		},
		{
			id: CODEX_COMMAND_DEFAULT_ID,
			command: 'codex',
			harness: {
				source: 'com.terminay.builtin-agents/agents',
				harness: 'codex',
			},
		},
		// opencode's guards the MCP capability boundary, so no harness switch
		// turns it off (ADR-0183).
		{ id: OPENCODE_COMMAND_DEFAULT_ID, command: 'opencode' },
	]);
});

// @covers builtin-agents-extension: Codex copies reach the viewing device
test('a Codex whose help lists --no-daemon gets --no-daemon', async (t) => {
	const home = await root(t);
	await codex(home, printing(SUPPORTED_HELP));
	const harness = await harnessWith(t, home);
	assert.deepEqual(harness.registeredCommandDefaultIds(), [
		CODEX_COMMAND_DEFAULT_ID,
		CLAUDE_COMMAND_DEFAULT_ID,
		OPENCODE_COMMAND_DEFAULT_ID,
	]);
	assert.deepEqual(
		await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID),
		{
			applies: true,
			args: ['--no-daemon'],
			commandEnvironment: { HC_TERMINAL_ID: 'terminay' },
		},
	);
});

test('a Codex without the option is left unchanged', async (t) => {
	const home = await root(t);
	await codex(
		home,
		printing(
			'Usage: codex [OPTIONS]\n  --daemon-ish\n  # --no-daemon is not an option here\n',
		),
	);
	const harness = await harnessWith(t, home);
	const result = await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID);
	assert.equal(result.applies, false);
	assert.equal(result.reason, 'unsupported');
});

test('no Codex installed means the default does not apply', async (t) => {
	const home = await root(t);
	const harness = await harnessWith(t, home);
	const result = await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID);
	assert.equal(result.applies, false);
	assert.equal(result.reason, 'not_installed');
});

test('a failing help does not apply and is asked again next time', async (t) => {
	const home = await root(t);
	await codex(home, printing(SUPPORTED_HELP, 2));
	let probes = 0;
	const harness = await harnessWith(t, home, {
		probe: async (executable, signal) => {
			probes += 1;
			return readHelp(executable, signal);
		},
	});
	assert.equal(
		(await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID)).reason,
		'unavailable',
	);
	assert.equal(
		(await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID)).reason,
		'unavailable',
	);
	assert.equal(probes, 2);
});

test('help is read once per build and again when Codex is replaced', async (t) => {
	const home = await root(t);
	const path = await codex(home, printing('Usage: codex\n'));
	let probes = 0;
	const harness = await harnessWith(t, home, {
		probe: async (executable, signal) => {
			probes += 1;
			return readHelp(executable, signal);
		},
	});
	assert.equal(
		(await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID)).applies,
		false,
	);
	assert.equal(
		(await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID)).applies,
		false,
	);
	assert.equal(probes, 1);
	await codex(home, printing(SUPPORTED_HELP));
	await utimes(path, new Date(), new Date(Date.now() + 5_000));
	assert.deepEqual(
		await harness.resolveCommandDefault(CODEX_COMMAND_DEFAULT_ID),
		{
			applies: true,
			args: ['--no-daemon'],
			commandEnvironment: { HC_TERMINAL_ID: 'terminay' },
		},
	);
	assert.equal(probes, 2);
});

test('help that runs too long or prints too much does not count', async (t) => {
	const home = await root(t);
	const slow = await codex(home, 'sleep 30');
	const started = Date.now();
	assert.equal(await readHelp(slow, new AbortController().signal), undefined);
	assert.ok(Date.now() - started < 10_000);
	const noisy = await codex(home, 'yes --no-daemon');
	assert.equal(await readHelp(noisy, new AbortController().signal), undefined);
	const aborted = new AbortController();
	const pending = readHelp(slow, aborted.signal);
	aborted.abort();
	assert.equal(await pending, undefined);
});

test('the probe passes only --help', async (t) => {
	const home = await root(t);
	const path = await codex(home, 'printf "%s\\n" "$#" "$@"');
	assert.equal(
		await readHelp(path, new AbortController().signal),
		'1\n--help\n',
	);
});

/** A fake claude at the locator's home path. */
async function claude(home, body) {
	const path = join(home, '.local', 'bin', 'claude');
	await mkdir(join(path, '..'), { recursive: true });
	await writeFile(path, `#!/bin/sh\n${body}\n`);
	await chmod(path, 0o755);
	return path;
}

const REFUSES_AGENT_VIEW = `if [ "$CLAUDE_CODE_DISABLE_AGENT_VIEW" = 1 ]; then echo "'claude $*' is disabled by CLAUDE_CODE_DISABLE_AGENT_VIEW." >&2; exit 1; fi; echo '[]'`;

test('a Claude Code that refuses agent view under the variable gets the variable (ADR-0124)', async (t) => {
	const home = await root(t);
	await claude(home, REFUSES_AGENT_VIEW);
	const harness = await harnessWith(t, home);
	assert.ok(
		harness.registeredCommandDefaultIds().includes(CLAUDE_COMMAND_DEFAULT_ID),
	);
	assert.deepEqual(
		await harness.resolveCommandDefault(CLAUDE_COMMAND_DEFAULT_ID),
		{
			applies: true,
			environment: { CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' },
		},
	);
});

test('a Claude Code that ignores the variable is left unchanged', async (t) => {
	const home = await root(t);
	await claude(home, `echo '[]'`);
	const harness = await harnessWith(t, home);
	const result = await harness.resolveCommandDefault(CLAUDE_COMMAND_DEFAULT_ID);
	assert.equal(result.applies, false);
	assert.equal(result.reason, 'unsupported');
});

test('no Claude Code installed means the claude default does not apply', async (t) => {
	const home = await root(t);
	const harness = await harnessWith(t, home);
	const result = await harness.resolveCommandDefault(CLAUDE_COMMAND_DEFAULT_ID);
	assert.equal(result.applies, false);
	assert.equal(result.reason, 'not_installed');
});

test('the agent-view probe passes only agents --json, with the variable set', async (t) => {
	const home = await root(t);
	const path = await claude(
		home,
		'printf "%s\\n" "$#" "$@" "$CLAUDE_CODE_DISABLE_AGENT_VIEW" >&2; exit 3',
	);
	assert.equal(
		await readAgentViewRefusal(path, new AbortController().signal),
		'2\nagents\n--json\n1\n',
	);
});

/** opencode 2.4.2's own --help, trimmed. */
const OPENCODE_HELP = `DESCRIPTION
  OpenCode command line interface

USAGE
  opencode <subcommand> [flags] [<directory>]

FLAGS
  --standalone            Run with a private server instead of the background service
  --server string         Connect to a server URL instead of the background service
  --continue, -c          Continue the last session

GLOBAL FLAGS
  --help, -h              Show help information

SUBCOMMANDS
  upgrade, update    Upgrade OpenCode to the latest or a specific version
  uninstall          Uninstall OpenCode, keeping session data, configuration, and state
  acp                Start an Agent Client Protocol server
  mcp                Manage MCP (Model Context Protocol) servers
  mini               Start the minimal interactive interface
  run                Run OpenCode with a message
  service            Manage the background server
  serve              Start the v2 API and web server
`;

async function opencode(home, body) {
	const path = join(home, '.opencode', 'bin', 'opencode');
	await mkdir(join(path, '..'), { recursive: true });
	await writeFile(path, `#!/bin/sh\n${body}\n`);
	await chmod(path, 0o755);
	return path;
}

// @covers builtin-agents-extension: OpenCode runs with a private server in Terminay terminals
test('an opencode whose help lists --standalone gets it, except before its subcommands (ADR-0183)', async (t) => {
	const home = await root(t);
	await opencode(home, printing(OPENCODE_HELP));
	const harness = await harnessWith(t, home);
	assert.deepEqual(
		await harness.resolveCommandDefault(OPENCODE_COMMAND_DEFAULT_ID),
		{
			applies: true,
			args: ['--standalone'],
			exceptFirstArguments: [
				'upgrade',
				'update',
				'uninstall',
				'acp',
				'debug',
				'mcp',
				'plugin',
				'service',
				'pair',
				'serve',
				'--server',
			],
		},
	);
});

const KNOWN_REFUSING = [
	'upgrade',
	'update',
	'uninstall',
	'acp',
	'debug',
	'mcp',
	'plugin',
	'service',
	'pair',
	'serve',
];

test('the opencode exceptions keep the known refusing subcommands, skip wrapped lines, and stay bounded', () => {
	assert.deepEqual(openCodeExceptions('no subcommands here'), [
		...KNOWN_REFUSING,
		'--server',
	]);
	assert.deepEqual(
		openCodeExceptions(
			'SUBCOMMANDS\n  stats    Show usage\n           statistics\n  run      Run\n',
		),
		[...KNOWN_REFUSING, 'stats', '--server'],
	);
	// An option listed where a subcommand belongs is never an exception, so
	// --server is not repeated.
	assert.deepEqual(
		openCodeExceptions('SUBCOMMANDS\n  --server    x\n  -h    x\n  stats    x\n'),
		[...KNOWN_REFUSING, 'stats', '--server'],
	);
	const many = Array.from({ length: 100 }, (_, index) => `  sub${index}    x`);
	const help = `SUBCOMMANDS\n  $(boom)    x\n  run    x\n${many.join('\n')}\n\nMORE\n  late    x\n`;
	const exceptions = openCodeExceptions(help);
	assert.equal(exceptions.length, 64);
	assert.equal(exceptions.at(-1), '--server');
	assert.ok(!exceptions.includes('$(boom)'));
	assert.ok(!exceptions.includes('run'));
	assert.ok(!exceptions.includes('late'));
});

test('an opencode whose help is coloured is still read', async (t) => {
	const home = await root(t);
	const coloured = OPENCODE_HELP.replace(
		'--standalone',
		'\u001b[1m--standalone\u001b[0m',
	).replace('SUBCOMMANDS', '\u001b[1;4mSUBCOMMANDS\u001b[0m');
	await opencode(home, printing(coloured));
	const result = await (await harnessWith(t, home)).resolveCommandDefault(
		OPENCODE_COMMAND_DEFAULT_ID,
	);
	assert.equal(result.applies, true);
	assert.equal(result.exceptFirstArguments.at(-1), '--server');
});

// @covers builtin-agents-extension: OpenCode runs with a private server in Terminay terminals
test('an opencode without --standalone, or a failed check, does not apply', async (t) => {
	const home = await root(t);
	// A longer flag that starts the same way is not --standalone.
	await opencode(home, printing('FLAGS\n  --standalone-ui\n  --continue, -c\n'));
	const harness = await harnessWith(t, home);
	const unsupported = await harness.resolveCommandDefault(
		OPENCODE_COMMAND_DEFAULT_ID,
	);
	assert.equal(unsupported.applies, false);
	assert.equal(unsupported.reason, 'unsupported');

	const failing = await root(t);
	await opencode(failing, printing(OPENCODE_HELP, 1));
	const failed = await (await harnessWith(t, failing)).resolveCommandDefault(
		OPENCODE_COMMAND_DEFAULT_ID,
	);
	assert.equal(failed.applies, false);
	assert.equal(failed.reason, 'unavailable');
});

// @covers builtin-agents-extension: OpenCode runs with a private server in Terminay terminals
test('no opencode installed means the opencode default does not apply', async (t) => {
	const harness = await harnessWith(t, await root(t));
	const result = await harness.resolveCommandDefault(OPENCODE_COMMAND_DEFAULT_ID);
	assert.equal(result.applies, false);
	assert.equal(result.reason, 'not_installed');
});

// @covers builtin-agents-extension: The opencode check writes nothing of the user's
test('the opencode probe runs --help with a throwaway home and removes it', async (t) => {
	const home = await root(t);
	const record = join(home, 'record');
	// Like opencode 2.4.2, the fake writes into its configuration directory
	// even for --help.
	const path = await opencode(
		home,
		[
			`printf "%s\\n" "$#" "$@" "$HOME" "$XDG_CONFIG_HOME" > '${record}'`,
			'mkdir -p "$XDG_CONFIG_HOME/opencode" && : > "$XDG_CONFIG_HOME/opencode/written"',
			'echo "  --standalone"',
		].join('\n'),
	);
	const help = await readOpenCodeHelp(path, new AbortController().signal);
	assert.equal(help, '  --standalone\n');
	const [count, arg, probeHome, configHome] = (
		await readFile(record, 'utf8')
	).split('\n');
	assert.equal(count, '1');
	assert.equal(arg, '--help');
	assert.notEqual(probeHome, process.env.HOME);
	assert.ok(configHome.startsWith(probeHome));
	// The throwaway home is gone, and nothing reached the real one.
	await assert.rejects(readFile(join(configHome, 'opencode', 'written')));
	await assert.rejects(readFile(join(probeHome, 'config', 'opencode', 'written')));
});

// @covers builtin-agents-extension: The opencode check writes nothing of the user's
test('a replaced opencode is checked again', async (t) => {
	const home = await root(t);
	const path = await opencode(home, printing('FLAGS\n'));
	const harness = await harnessWith(t, home);
	assert.equal(
		(await harness.resolveCommandDefault(OPENCODE_COMMAND_DEFAULT_ID)).applies,
		false,
	);
	await writeFile(path, `#!/bin/sh\n${printing(OPENCODE_HELP)}\n`);
	await utimes(path, new Date(), new Date(Date.now() + 5_000));
	assert.equal(
		(await harness.resolveCommandDefault(OPENCODE_COMMAND_DEFAULT_ID)).applies,
		true,
	);
});
