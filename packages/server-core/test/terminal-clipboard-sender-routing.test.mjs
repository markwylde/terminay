import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { launcherCommandLine, ShellIntegration } from '../dist/index.js';

const run = promisify(execFile);

// How Codex CLI 0.180.0 routes a copy (tui/src/terminal_capabilities.rs,
// ClipboardCapabilities::detect). "native-first" emits OSC 52 only when the
// native copy fails, so with a working DISPLAY the viewing device gets nothing.
const FAKE_CODEX = `#!/bin/sh
if [ -n "\${SSH_TTY+x}\${SSH_CONNECTION+x}\${TMUX+x}\${TMUX_PANE+x}" ] ||
	[ "\${HERDR_ENV-}" = 1 ] || [ -n "\${HC_TERMINAL_ID-}" ]; then
	echo "COPY:osc52 DISPLAY=$DISPLAY"
else
	echo "COPY:native-first DISPLAY=$DISPLAY"
fi
`;

// What the built-in Codex command default reports (its own tests hold it to it).
const CODEX_DEFAULT = {
	command: 'codex',
	args: ['--no-daemon'],
	commandEnvironment: { HC_TERMINAL_ID: 'terminay' },
};

async function sandbox(t) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-clipboard-routing-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	await mkdir(join(root, 'bin'));
	const codex = join(root, 'bin', 'codex');
	await writeFile(codex, FAKE_CODEX);
	await chmod(codex, 0o755);
	return {
		root,
		codex,
		env: { HOME: root, PATH: `${root}/bin:/usr/bin:/bin`, DISPLAY: ':786' },
	};
}

// @covers builtin-agents-extension: Codex copies reach the viewing device
test('a Codex-like sender typed in a Terminay shell with a working DISPLAY emits OSC 52', async (t) => {
	const box = await sandbox(t);
	const injected = await new ShellIntegration({
		directory: join(box.root, 'integration'),
		enabled: () => true,
		commandDefaults: () => [CODEX_DEFAULT],
		platform: 'linux',
	}).inject({ shellPath: '/bin/bash', args: [], env: box.env });
	const { stdout } = await run(
		'/bin/bash',
		[...injected.args, '-i', '-c', 'codex'],
		{ env: { ...box.env, ...injected.env }, timeout: 20_000 },
	);
	assert.equal(stdout.trim(), 'COPY:osc52 DISPLAY=:786');
});

test('a Codex-like sender started by the launcher line emits OSC 52', async (t) => {
	const box = await sandbox(t);
	const line = launcherCommandLine(
		box.codex,
		'/bin/bash',
		CODEX_DEFAULT.args,
		undefined,
		CODEX_DEFAULT.commandEnvironment,
	);
	const { stdout } = await run('/bin/bash', ['-c', line.trim()], {
		env: box.env,
		timeout: 20_000,
	});
	assert.equal(stdout.trim(), 'COPY:osc52 DISPLAY=:786');
});
