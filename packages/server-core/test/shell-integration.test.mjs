import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
	chmod,
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { ShellIntegration, shellIntegrationPlan } from '../dist/index.js';
import { SHELL_INTEGRATION_SCRIPTS } from '../dist/terminalService/shellIntegrationScripts.js';

const run = promisify(execFile);
const HOSTILE = '--x=$(touch PWNED) `touch PWNED` \'q\' "d";z & | > <';
const DEFAULTS = [{ command: 'codex', args: ['--no-daemon', HOSTILE] }];

function which(name) {
	for (const dir of [
		'/bin',
		'/usr/bin',
		'/usr/local/bin',
		'/opt/homebrew/bin',
	]) {
		const path = join(dir, name);
		if (existsSync(path)) return path;
	}
	return undefined;
}

async function sandbox(t) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-shell-integration-'));
	t.after(() => rm(root, { recursive: true, force: true }));
	const home = join(root, 'home');
	const bin = join(root, 'bin');
	await mkdir(home, { recursive: true });
	await mkdir(bin, { recursive: true });
	await writeFile(
		join(bin, 'codex'),
		'#!/bin/sh\nprintf "ARGS:"; for a in "$@"; do printf "[%s]" "$a"; done; echo\n',
	);
	await chmod(join(bin, 'codex'), 0o755);
	return {
		root,
		home,
		bin,
		directory: join(root, 'data', 'shell-integration'),
	};
}

function integration(directory, defaults = DEFAULTS, enabled = true) {
	return new ShellIntegration({
		directory,
		enabled: () => enabled,
		commandDefaults: () => defaults,
		platform: 'linux',
	});
}

/** Run a shell as Terminay would, with integration's arguments and environment, and a command. */
async function shell(box, shellPath, args, commandArgs, extraEnv = {}) {
	const injected = await integration(box.directory).inject({
		shellPath,
		args,
		env: extraEnv,
	});
	assert.ok(injected, `${shellPath} is integrated`);
	const env = {
		HOME: box.home,
		PATH: `${box.bin}:/usr/bin:/bin`,
		...extraEnv,
		...injected.env,
	};
	const { stdout } = await run(shellPath, [...injected.args, ...commandArgs], {
		env,
		cwd: box.root,
		timeout: 20_000,
	});
	assert.equal(
		existsSync(join(box.root, 'PWNED')),
		false,
		'nothing in a default is evaluated',
	);
	return stdout;
}

const EXPECTED = `ARGS:[--no-daemon][${HOSTILE}][resume][--last]`;

test('only supported shells with recognised arguments are integrated', () => {
	const cases = [
		['/bin/zsh', [], { shell: 'zsh', login: false }],
		['/bin/zsh', ['-l'], { shell: 'zsh', login: true }],
		['/bin/zsh', ['-il'], { shell: 'zsh', login: true }],
		['/bin/bash', ['--login'], { shell: 'bash', login: true }],
		['/bin/bash', ['-i'], { shell: 'bash', login: false }],
		['/usr/bin/fish', ['-l', '-i'], { shell: 'fish', login: true }],
		['/usr/bin/pwsh', ['-NoLogo'], { shell: 'powershell', login: false }],
		[
			'/usr/bin/pwsh',
			['-Login', '-NoLogo'],
			{ shell: 'powershell', login: true },
		],
		[
			'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
			[],
			{ shell: 'powershell', login: false },
			'win32',
		],
		['/bin/dash', [], undefined],
		['/usr/bin/nu', [], undefined],
		['/bin/tcsh', [], undefined],
		['/bin/bash', ['--norc'], undefined],
		['/bin/zsh', ['-f'], undefined],
		['/bin/bash', ['-l', '-c', 'x'], undefined],
		['/usr/bin/pwsh', ['-NoProfile'], undefined],
		['/bin/rbash', ['-l'], undefined],
		['C:\\Program Files\\Git\\bin\\bash.exe', [], undefined, 'win32'],
	];
	for (const [path, args, expected, platform] of cases) {
		const plan = shellIntegrationPlan(path, args, platform ?? 'linux');
		assert.deepEqual(
			plan === undefined ? undefined : { shell: plan.shell, login: plan.login },
			expected,
			`${path} ${args.join(' ')}`,
		);
	}
});

test('arguments and environment per shell', async (t) => {
	const box = await sandbox(t);
	const value = integration(box.directory);
	const zsh = await value.inject({
		shellPath: '/bin/zsh',
		args: ['-l'],
		env: { ZDOTDIR: '/u/zsh' },
	});
	assert.deepEqual(zsh.args, ['-l']);
	assert.equal(zsh.env.ZDOTDIR, join(box.directory, 'zsh'));
	assert.equal(zsh.env.TERMINAY_USER_ZDOTDIR, '/u/zsh');
	assert.equal(zsh.env.TERMINAY_SHELL_INTEGRATION, '1');
	assert.equal(
		zsh.env.TERMINAY_COMMAND_DEFAULTS,
		`codex\u001f--no-daemon\u001f${HOSTILE}`,
	);
	const bash = await value.inject({
		shellPath: '/bin/bash',
		args: ['-l'],
		env: {},
	});
	assert.deepEqual(bash.args, [
		'--init-file',
		join(box.directory, 'terminay.bash'),
	]);
	assert.equal(bash.env.TERMINAY_SHELL_LOGIN, '1');
	const fish = await value.inject({
		shellPath: '/usr/bin/fish',
		args: [],
		env: {},
	});
	assert.deepEqual(fish.args, [
		'--init-command',
		`source '${join(box.directory, 'terminay.fish')}'`,
	]);
	const pwsh = await value.inject({
		shellPath: '/usr/bin/pwsh',
		args: ['-Login', '-NoLogo'],
		env: {},
	});
	assert.deepEqual(pwsh.args, [
		'-Login',
		'-NoLogo',
		'-NoExit',
		'-Command',
		`try { . '${join(box.directory, 'terminay.ps1')}' } catch {}`,
	]);
	const none = await integration(box.directory, []).inject({
		shellPath: '/bin/bash',
		args: [],
		env: {},
	});
	assert.equal('TERMINAY_COMMAND_DEFAULTS' in none.env, false);
	assert.equal(
		await integration(box.directory, DEFAULTS, false).inject({
			shellPath: '/bin/bash',
			args: [],
			env: {},
		}),
		undefined,
	);
	assert.equal(
		await value.inject({ shellPath: '/bin/dash', args: [], env: {} }),
		undefined,
	);
});

test("a default's environment is set on the shell unless the shell already inherits it (ADR-0124)", async (t) => {
	const box = await sandbox(t);
	const defaults = [
		...DEFAULTS,
		{
			command: 'claude',
			args: [],
			environment: { CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' },
		},
	];
	const value = integration(box.directory, defaults);
	const fresh = await value.inject({
		shellPath: '/bin/bash',
		args: [],
		env: {},
	});
	assert.equal(fresh.env.CLAUDE_CODE_DISABLE_AGENT_VIEW, '1');
	// The environment-only default adds no shell function.
	assert.equal(
		fresh.env.TERMINAY_COMMAND_DEFAULTS,
		`codex\u001f--no-daemon\u001f${HOSTILE}`,
	);
	const inherited = await value.inject({
		shellPath: '/bin/zsh',
		args: [],
		env: { CLAUDE_CODE_DISABLE_AGENT_VIEW: '0' },
	});
	assert.equal('CLAUDE_CODE_DISABLE_AGENT_VIEW' in inherited.env, false);
	assert.equal(
		await integration(box.directory, defaults, false).inject({
			shellPath: '/bin/bash',
			args: [],
			env: {},
		}),
		undefined,
	);
});

test('runtime files are private to the server account, and a loosened directory is not used', async (t) => {
	const box = await sandbox(t);
	const value = integration(box.directory);
	assert.ok(await value.inject({ shellPath: '/bin/bash', args: [], env: {} }));
	for (const path of [box.directory, join(box.directory, 'zsh')])
		assert.equal((await lstat(path)).mode & 0o777, 0o700, path);
	for (const name of [
		'terminay.bash',
		'terminay.fish',
		'terminay.ps1',
		'zsh/.zshrc',
		'zsh/.zshenv',
	])
		assert.equal(
			(await stat(join(box.directory, name))).mode & 0o777,
			0o600,
			name,
		);
	await chmod(box.directory, 0o777);
	assert.equal(
		await value.inject({ shellPath: '/bin/bash', args: [], env: {} }),
		undefined,
	);
	assert.equal(
		await integration(box.directory).inject({
			shellPath: '/bin/bash',
			args: [],
			env: {},
		}),
		undefined,
	);
	await chmod(box.directory, 0o700);
	await chmod(join(box.directory, 'zsh'), 0o757);
	assert.equal(
		await integration(box.directory).inject({
			shellPath: '/bin/zsh',
			args: [],
			env: {},
		}),
		undefined,
	);
});

test('a relative or control-character directory is never used', async () => {
	for (const directory of ['relative/dir', '/tmp/a\nb'])
		assert.equal(
			await integration(directory).inject({
				shellPath: '/bin/bash',
				args: [],
				env: {},
			}),
			undefined,
		);
});

const zsh = which('zsh');
test('zsh: user files run first, in order, ZDOTDIR is handed back, and codex gets its default', {
	skip: zsh === undefined,
}, async (t) => {
	const box = await sandbox(t);
	for (const name of ['.zshenv', '.zprofile', '.zshrc', '.zlogin'])
		await writeFile(join(box.home, name), `echo ${name} >> "$HOME/order"\n`);
	// A system profile may reset PATH in a login shell; the user's puts it back.
	await writeFile(
		join(box.home, '.zprofile'),
		`echo .zprofile >> "$HOME/order"\nexport PATH="${box.bin}:$PATH"\n`,
	);
	await writeFile(
		join(box.home, '.zshrc'),
		'echo .zshrc >> "$HOME/order"\ntypeset -A user_map; user_map[a]=kept\n',
	);
	const out = await shell(
		box,
		zsh,
		['-l'],
		[
			'-i',
			'-c',
			// biome-ignore lint/suspicious/noTemplateCurlyInString: zsh parameter expansion
			'codex resume --last; print -r -- "Z=${ZDOTDIR-unset} M=$user_map[a] T=${(k)parameters[(I)TERMINAY_*]}"',
		],
	);
	assert.match(
		out,
		new RegExp(EXPECTED.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
	);
	assert.match(out, /Z=unset M=kept T=$/m);
	assert.equal(
		await readFile(join(box.home, 'order'), 'utf8'),
		'.zshenv\n.zprofile\n.zshrc\n.zlogin\n',
	);
});

test("zsh: a user's ZDOTDIR is honoured and returned, and the user's own codex wins", {
	skip: zsh === undefined,
}, async (t) => {
	const box = await sandbox(t);
	const user = join(box.home, '.config', 'zsh');
	await mkdir(user, { recursive: true });
	await writeFile(join(user, '.zshrc'), 'alias codex="echo user-alias"\n');
	const out = await shell(
		box,
		zsh,
		[],
		[
			'-i',
			'-c',
			'codex; print -r -- "Z=$ZDOTDIR"; zsh -i -c "whence -w codex"',
		],
		{ ZDOTDIR: user },
	);
	assert.match(out, /^user-alias$/m);
	assert.match(
		out,
		new RegExp(`^Z=${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'),
	);
	assert.match(out, /^codex: alias$/m);
});

const bash = which('bash');
test('bash: login start imitated, the default applies, a nested shell is plain', {
	skip: bash === undefined,
}, async (t) => {
	const box = await sandbox(t);
	await writeFile(
		join(box.home, '.bash_profile'),
		`echo profile >> "$HOME/order"\nexport PATH="${box.bin}:$PATH"\n`,
	);
	await writeFile(join(box.home, '.bashrc'), 'echo rc >> "$HOME/order"\n');
	const out = await shell(
		box,
		bash,
		['-l'],
		[
			'-i',
			'-c',
			'codex resume --last; env | grep -c "^TERMINAY_" ; bash -i -c "type -t codex"',
		],
	);
	assert.ok(out.includes(EXPECTED), out);
	assert.match(out, /^0$/m);
	assert.match(out, /^file$/m);
	assert.equal(
		await readFile(join(box.home, 'order'), 'utf8'),
		'profile\nrc\n',
	);
});

test("bash: the user's own function wins", {
	skip: bash === undefined,
}, async (t) => {
	const box = await sandbox(t);
	await writeFile(
		join(box.home, '.bashrc'),
		'codex() { echo user-function; }\n',
	);
	const out = await shell(box, bash, [], ['-i', '-c', 'codex']);
	assert.match(out, /^user-function$/m);
});

const fish = which('fish');
test("fish: the default applies after the user's config", {
	skip: fish === undefined,
}, async (t) => {
	const box = await sandbox(t);
	const out = await shell(
		box,
		fish,
		[],
		[
			'-c',
			'codex resume --last; set -q TERMINAY_COMMAND_DEFAULTS; or echo cleared',
		],
	);
	assert.ok(out.includes(EXPECTED), out);
	assert.match(out, /^cleared$/m);
});

function isFile(path) {
	return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

// PowerShell installs outside the system directories often enough to search PATH.
const pwsh =
	which('pwsh') ??
	(process.env.PATH ?? '')
		.split(delimiter)
		.map((dir) => join(dir, 'pwsh'))
		.find((path) => isAbsolute(path) && isFile(path));
test("PowerShell: the default applies after the user's profile", {
	skip: pwsh === undefined,
}, async (t) => {
	const box = await sandbox(t);
	const injected = await integration(box.directory).inject({
		shellPath: pwsh,
		args: ['-NoLogo'],
		env: {},
	});
	const args = injected.args.map((arg) =>
		arg === '-NoExit' ? '-NonInteractive' : arg,
	);
	args[args.length - 1] += '; codex resume --last';
	const { stdout } = await run(pwsh, args, {
		env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, ...injected.env },
		timeout: 30_000,
	});
	assert.ok(stdout.includes(EXPECTED), stdout);
	assert.equal(existsSync(join(box.root, 'PWNED')), false);
});

const OPENCODE_DEFAULTS = [
	{
		command: 'opencode',
		args: ['--standalone'],
		exceptFirstArguments: ['upgrade', 'serve', '--server'],
	},
];

/** Runs each line in a shell with the opencode default, and returns what the fake printed. */
async function opencodeRuns(t, shellPath, shellArgs, wrap) {
	const box = await sandbox(t);
	await writeFile(
		join(box.bin, 'opencode'),
		'#!/bin/sh\nprintf "OC:"; for a in "$@"; do printf "[%s]" "$a"; done; echo\n',
	);
	await chmod(join(box.bin, 'opencode'), 0o755);
	const injected = await integration(box.directory, OPENCODE_DEFAULTS).inject({
		shellPath,
		args: shellArgs,
		env: {},
	});
	assert.ok(injected, `${shellPath} is integrated`);
	const lines = [
		'opencode',
		'opencode -c',
		'opencode run hi',
		'opencode upgrade',
		'opencode serve --port 4096',
		'opencode --server http://x',
		'opencode --server=http://x',
		'opencode upgrades',
		'opencode UPGRADE',
		'opencode --SERVER=http://x',
	];
	const { stdout } = await run(shellPath, wrap(injected.args, lines), {
		env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, ...injected.env },
		cwd: box.root,
		timeout: 30_000,
	});
	return stdout.split('\n').filter((line) => line.startsWith('OC:'));
}

const OPENCODE_EXPECTED = [
	'OC:[--standalone]',
	'OC:[--standalone][-c]',
	'OC:[--standalone][run][hi]',
	'OC:[upgrade]',
	'OC:[serve][--port][4096]',
	'OC:[--server][http://x]',
	'OC:[--server=http://x]',
	'OC:[--standalone][upgrades]',
	// Exceptions match exactly, case included.
	'OC:[--standalone][UPGRADE]',
	'OC:[--standalone][--SERVER=http://x]',
];

// @covers shell-profiles-and-terminal-launch: Integrated shells honour command default exceptions
test('bash: a default leaves its flags out before an exception (ADR-0183)', {
	skip: bash === undefined,
}, async (t) => {
	assert.deepEqual(
		await opencodeRuns(t, bash, [], (args, lines) => [
			...args,
			'-i',
			'-c',
			// A user's nocasematch must not make exceptions case-insensitive.
			['shopt -s nocasematch', ...lines].join('; '),
		]),
		OPENCODE_EXPECTED,
	);
});

// @covers shell-profiles-and-terminal-launch: Integrated shells honour command default exceptions
test('zsh: a default leaves its flags out before an exception (ADR-0183)', {
	skip: zsh === undefined,
}, async (t) => {
	assert.deepEqual(
		await opencodeRuns(t, zsh, [], (args, lines) => [
			...args,
			'-i',
			'-c',
			lines.join('; '),
		]),
		OPENCODE_EXPECTED,
	);
});

test('fish: a default leaves its flags out before an exception (ADR-0183)', {
	skip: fish === undefined,
}, async (t) => {
	assert.deepEqual(
		await opencodeRuns(t, fish, [], (args, lines) => [
			...args,
			'-c',
			lines.join('; '),
		]),
		OPENCODE_EXPECTED,
	);
});

test('PowerShell: a default leaves its flags out before an exception (ADR-0183)', {
	skip: pwsh === undefined,
}, async (t) => {
	assert.deepEqual(
		await opencodeRuns(t, pwsh, ['-NoLogo'], (args, lines) => {
			const out = args.map((arg) =>
				arg === '-NoExit' ? '-NonInteractive' : arg,
			);
			out[out.length - 1] += `; ${lines.join('; ')}`;
			return out;
		}),
		OPENCODE_EXPECTED,
	);
});

// @covers shell-profiles-and-terminal-launch: Integrated shells pass input to a defaulted command
test('PowerShell: a defaulted command receives piped input, and otherwise the terminal input', {
	skip: pwsh === undefined,
}, async (t) => {
	const box = await sandbox(t);
	await writeFile(
		join(box.bin, 'codex'),
		'#!/bin/sh\nprintf "ARGS:"; for a in "$@"; do printf "[%s]" "$a"; done; printf " STDIN:"; cat | tr "\\n" ";"; echo\n',
	);
	await chmod(join(box.bin, 'codex'), 0o755);
	const injected = await integration(box.directory, [
		{ command: 'codex', args: ['--no-daemon'], exceptFirstArguments: ['serve'] },
	]).inject({ shellPath: pwsh, args: ['-NoLogo'], env: {} });
	const args = injected.args.map((arg) =>
		arg === '-NoExit' ? '-NonInteractive' : arg,
	);
	args[args.length - 1] += [
		'',
		"'one', 'two' | codex exec -",
		"'three' | codex serve",
		'@() | codex empty',
		"codex typed | ForEach-Object { $_ }",
	].join('; ');
	const running = run(pwsh, args, {
		env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, ...injected.env },
		cwd: box.root,
		timeout: 30_000,
	});
	// What the shell's own input holds, which only the unpiped call may read.
	running.child.stdin.end('keyboard\n');
	const { stdout } = await running;
	assert.deepEqual(
		stdout.split('\n').filter((line) => line.startsWith('ARGS:')),
		[
			'ARGS:[--no-daemon][exec][-] STDIN:one;two;',
			'ARGS:[serve] STDIN:three;',
			'ARGS:[--no-daemon][empty] STDIN:',
			'ARGS:[--no-daemon][typed] STDIN:keyboard;',
		],
	);
});

// Runs where pwsh is not installed, so the runtime test above is skipped.
test('PowerShell: the command default function forwards pipeline input', () => {
	assert.match(
		SHELL_INTEGRATION_SCRIPTS.powershell,
		/if \(\$MyInvocation\.ExpectingInput\) \{\s*\$input \| & \$application @flags @args\s*\} else \{\s*& \$application @flags @args\s*\}/u,
	);
});

// @covers shell-profiles-and-terminal-launch: Integrated shells pass input to a defaulted command
test('bash: a defaulted command receives piped input', {
	skip: bash === undefined,
}, async (t) => {
	const box = await sandbox(t);
	await writeFile(
		join(box.bin, 'codex'),
		'#!/bin/sh\nprintf "ARGS:"; for a in "$@"; do printf "[%s]" "$a"; done; printf " STDIN:"; cat\n',
	);
	const injected = await integration(box.directory).inject({
		shellPath: bash,
		args: [],
		env: {},
	});
	const { stdout } = await run(
		bash,
		[...injected.args, '-i', '-c', 'echo prompt | codex exec -'],
		{
			env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, ...injected.env },
			cwd: box.root,
			timeout: 20_000,
		},
	);
	// The flags show the function ran, not the fake found straight on PATH.
	assert.ok(
		stdout.includes(`ARGS:[--no-daemon][${HOSTILE}][exec][-] STDIN:prompt`),
		stdout,
	);
	assert.equal(existsSync(join(box.root, 'PWNED')), false);
});

const UNREADABLE_EXCEPTIONS = [
	'\u001d$(touch PWNED)',
	'\u001dupgrade\n',
	'\u001d',
];

for (const [label, shell, shellArgs, wrap] of [
	['bash', bash, [], (args, line) => [...args, '-i', '-c', line]],
	['zsh', zsh, [], (args, line) => [...args, '-i', '-c', line]],
	['fish', fish, [], (args, line) => [...args, '-c', line]],
	[
		'PowerShell',
		pwsh,
		['-NoLogo'],
		(args, line) => {
			const out = args.map((arg) => (arg === '-NoExit' ? '-NonInteractive' : arg));
			out[out.length - 1] += `; ${line}`;
			return out;
		},
	],
]) {
	test(`${label}: a record with an exception it cannot read defines no function`, {
		skip: shell === undefined,
	}, async (t) => {
		const box = await sandbox(t);
		const injected = await integration(box.directory, [
			{ command: 'codex', args: ['--no-daemon'] },
		]).inject({ shellPath: shell, args: shellArgs, env: {} });
		const probe =
			label === 'PowerShell'
				? "'KIND:' + (Get-Command codex -ErrorAction SilentlyContinue).CommandType"
				: label === 'fish'
					? 'echo KIND:(type -t codex 2>/dev/null)'
					: label === 'zsh'
						? 'echo KIND:$(whence -w codex 2>/dev/null)'
						: 'echo KIND:$(type -t codex 2>/dev/null)';
		const kind = async (exception) =>
			(
				await run(shell, wrap(injected.args, probe), {
					env: {
						HOME: box.home,
						PATH: `${box.bin}:/usr/bin:/bin`,
						...injected.env,
						TERMINAY_COMMAND_DEFAULTS: `codex\u001f--no-daemon\u001f${exception}`,
					},
					cwd: box.root,
					timeout: 30_000,
				})
			).stdout;
		// A readable exception does define it, so the check below can fail.
		assert.match(await kind('\u001dupgrade'), /KIND:.*[Ff]unction/u);
		for (const exception of UNREADABLE_EXCEPTIONS) {
			const stdout = await kind(exception);
			assert.doesNotMatch(stdout, /KIND:.*[Ff]unction/u, JSON.stringify(exception));
			assert.equal(existsSync(join(box.root, 'PWNED')), false);
		}
	});
}

test('Windows PowerShell integration also keeps the process directory in step with the location (ADR-0087)', async (t) => {
	const { directory } = await sandbox(t);
	const { POWERSHELL_LOCATION_HOOK } = await import('../dist/index.js');
	const make = (platform) =>
		new ShellIntegration({ directory, enabled: () => true, commandDefaults: () => DEFAULTS, platform });
	const windows = await make('win32').inject({ shellPath: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', args: [], env: {} });
	assert.ok(windows, 'PowerShell on Windows is integrated');
	const command = windows.args.at(-1);
	assert.ok(command.endsWith(`; ${POWERSHELL_LOCATION_HOOK}`), command);
	assert.ok(command.indexOf('terminay.ps1') < command.indexOf('__TerminayPrompt'), 'the hook wraps the prompt after the script runs');
	const linux = await make('linux').inject({ shellPath: '/usr/bin/pwsh', args: [], env: {} });
	assert.ok(linux, 'PowerShell on Linux is integrated');
	assert.doesNotMatch(linux.args.at(-1), /__TerminayPrompt/u, 'only Windows needs the hook');
});

const NOTE = '$(touch PWNED) `touch PWNED` \'q\' "d";z & | > <';
const WITH_ENVIRONMENT = [
	{
		command: 'codex',
		args: ['--no-daemon'],
		exceptFirstArguments: ['serve'],
		commandEnvironment: { HC_TERMINAL_ID: 'terminay', CODEX_NOTE: NOTE },
	},
];
const ENVIRONMENT_ONLY = [
	{ command: 'codex', args: [], commandEnvironment: { HC_TERMINAL_ID: 'only' } },
];
const POSIX_SCRIPT = [
	'codex resume',
	'codex serve',
	'echo "SHELL:${HC_TERMINAL_ID-unset}"',
	'HC_TERMINAL_ID=mine codex',
	'export HC_TERMINAL_ID=',
	'codex',
].join('; ');
const SCRIPTS = {
	bash: POSIX_SCRIPT,
	zsh: POSIX_SCRIPT,
	fish: [
		'codex resume',
		'codex serve',
		'set -q HC_TERMINAL_ID; or echo SHELL:unset',
		'set -x HC_TERMINAL_ID mine',
		'codex',
		"set -x HC_TERMINAL_ID ''",
		'codex',
	].join('; '),
	powershell: [
		'codex resume',
		'codex serve',
		'if (Test-Path Env:HC_TERMINAL_ID) { "SHELL:set" } else { "SHELL:unset" }',
		"$env:HC_TERMINAL_ID = 'mine'",
		'codex',
		'"SHELL:$env:HC_TERMINAL_ID"',
	].join('; '),
};

/** What a fake codex was run with, per line, plus what the shell itself holds. */
async function environmentRun(t, name, path, defaults, script) {
	const box = await sandbox(t);
	await writeFile(
		join(box.bin, 'codex'),
		'#!/bin/sh\nprintf "RUN:"; for a in "$@"; do printf "[%s]" "$a"; done; printf " ID=%s NOTE=%s\\n" "${HC_TERMINAL_ID-unset}" "${CODEX_NOTE-unset}"\n',
	);
	const injected = await integration(box.directory, defaults).inject({
		shellPath: path,
		args: name === 'powershell' ? ['-NoLogo'] : [],
		env: {},
	});
	const args = injected.args.map((arg) =>
		arg === '-NoExit' ? '-NonInteractive' : arg,
	);
	if (name === 'powershell') args[args.length - 1] += `; ${script}`;
	else args.push('-i', '-c', script);
	const { stdout } = await run(path, args, {
		env: { HOME: box.home, PATH: `${box.bin}:/usr/bin:/bin`, ...injected.env },
		cwd: box.root,
		timeout: 30_000,
	});
	assert.equal(existsSync(join(box.root, 'PWNED')), false);
	return stdout.split('\n').filter((line) => /^(RUN|SHELL):/u.test(line));
}

for (const [name, path] of [
	['bash', which('bash')],
	['zsh', which('zsh')],
	['fish', which('fish')],
	['powershell', pwsh],
]) {
	// @covers shell-profiles-and-terminal-launch: Integrated shells give a command default's command environment to its command
	test(`${name}: a command environment reaches its command and not the shell`, {
		skip: path === undefined,
	}, async (t) => {
		const lines = await environmentRun(
			t,
			name,
			path,
			WITH_ENVIRONMENT,
			SCRIPTS[name],
		);
		const own = `RUN:[--no-daemon] ID=mine NOTE=${NOTE}`;
		assert.deepEqual(lines.slice(0, 4), [
			`RUN:[--no-daemon][resume] ID=terminay NOTE=${NOTE}`,
			`RUN:[serve] ID=terminay NOTE=${NOTE}`,
			'SHELL:unset',
			own,
		]);
		// A value the user set, even an empty one, is theirs.
		assert.deepEqual(
			lines.slice(4),
			name === 'powershell'
				? ['SHELL:mine']
				: [`RUN:[--no-daemon] ID= NOTE=${NOTE}`],
		);
	});

	// @covers shell-profiles-and-terminal-launch: Integrated shells give a command default's command environment to its command
	test(`${name}: a command environment without flags still defines the function`, {
		skip: path === undefined,
	}, async (t) => {
		assert.deepEqual(
			await environmentRun(t, name, path, ENVIRONMENT_ONLY, 'codex x'),
			['RUN:[x] ID=only NOTE=unset'],
		);
	});
}

const UNREADABLE_VARIABLES = [
	'TERMINAY_X=1',
	'lower=1',
	'HC_TERMINAL_ID=',
	'HC_TERMINAL_ID',
	'FOO=a\nb',
	'FOO=\n',
	'$(touch PWNED)=1',
];

for (const [label, shellPath, probe] of [
	['bash', which('bash'), 'echo KIND:$(type -t codex 2>/dev/null)'],
	['zsh', which('zsh'), 'echo KIND:$(whence -w codex 2>/dev/null)'],
	['fish', which('fish'), 'echo KIND:(type -t codex 2>/dev/null)'],
	[
		'PowerShell',
		pwsh,
		"'KIND:' + (Get-Command codex -ErrorAction SilentlyContinue).CommandType",
	],
]) {
	// @covers shell-profiles-and-terminal-launch: Integrated shells give a command default's command environment to its command
	test(`${label}: a record with a variable it cannot read defines no function`, {
		skip: shellPath === undefined,
	}, async (t) => {
		const box = await sandbox(t);
		// A user's nocasematch does not let a lower-case name through.
		await writeFile(join(box.home, '.bashrc'), 'shopt -s nocasematch\n');
		const injected = await integration(box.directory).inject({
			shellPath,
			args: label === 'PowerShell' ? ['-NoLogo'] : [],
			env: {},
		});
		const args = injected.args.map((arg) =>
			arg === '-NoExit' ? '-NonInteractive' : arg,
		);
		if (label === 'PowerShell') args[args.length - 1] += `; ${probe}`;
		else args.push(...(label === 'fish' ? [] : ['-i']), '-c', probe);
		const kind = async (pair) =>
			(
				await run(shellPath, args, {
					env: {
						HOME: box.home,
						PATH: `${box.bin}:/usr/bin:/bin`,
						...injected.env,
						TERMINAY_COMMAND_DEFAULTS: `codex\u001f\u001c${pair}`,
					},
					cwd: box.root,
					timeout: 30_000,
				})
			).stdout;
		assert.match(await kind('FOO=ok'), /KIND:.*[Ff]unction/u);
		for (const pair of UNREADABLE_VARIABLES) {
			assert.doesNotMatch(
				await kind(pair),
				/KIND:.*[Ff]unction/u,
				JSON.stringify(pair),
			);
			assert.equal(existsSync(join(box.root, 'PWNED')), false);
		}
	});
}
