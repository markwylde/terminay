import test from 'node:test';
import assert from 'node:assert/strict';
import {
	TerminalCommandDefaultRegistry,
	commandDefaultEnvironment,
	decodeCommandDefaults,
	encodeCommandDefaults,
	launcherCommandLine,
} from '../dist/index.js';

const BUILT_IN = 'com.terminay.builtin-agents';
const SOURCE = `${BUILT_IN}/agents`;

function entry(extensionId, local, command, extra = {}) {
	return {
		extensionId,
		contribution: { id: `${extensionId}/${local}`, command, ...extra },
	};
}

/** A stand-in for the extension host manager. */
function fakeSource(entries, resolutions) {
	const listeners = new Set();
	const calls = [];
	return {
		calls,
		entries,
		terminalCommandDefaultContributions: () => entries,
		async resolveTerminalCommandDefault(id) {
			calls.push(id);
			const answer = resolutions[id];
			if (answer instanceof Error) throw answer;
			if (typeof answer === 'function') return answer();
			return answer ?? { applies: false, reason: 'unsupported' };
		},
		onContributionsChanged(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		async changed() {
			for (const listener of listeners) await listener();
		},
	};
}

const codex = entry(BUILT_IN, 'codex-no-daemon', 'codex', {
	harness: { source: SOURCE, harness: 'codex' },
});
const applies = { applies: true, args: ['--no-daemon'] };

test('applies a default once its extension answers with flags', async () => {
	const source = fakeSource([codex], { [codex.contribution.id]: applies });
	const registry = new TerminalCommandDefaultRegistry();
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{ command: 'codex', args: ['--no-daemon'], environment: {} },
	]);
	assert.deepEqual(registry.argsForExecutable('/Users/me/.local/bin/codex'), [
		'--no-daemon',
	]);
	assert.deepEqual(
		registry.argsForExecutable('/Users/me/.local/bin/claude'),
		[],
	);
});

test('a launch never waits: an unanswered default is simply absent', async () => {
	let release;
	const source = fakeSource([codex], {
		[codex.contribution.id]: () =>
			new Promise((resolve) => {
				release = () => resolve(applies);
			}),
	});
	const registry = new TerminalCommandDefaultRegistry();
	registry.attach(source);
	assert.deepEqual(registry.current(), []);
	release();
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{ command: 'codex', args: ['--no-daemon'], environment: {} },
	]);
});

test('a default whose harness is off is neither applied nor asked', async () => {
	const source = fakeSource([codex], { [codex.contribution.id]: applies });
	const registry = new TerminalCommandDefaultRegistry({
		harnessSwitches: { [`${SOURCE}/codex`]: false },
	});
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), []);
	assert.deepEqual(source.calls, []);
	registry.setHarnessSwitches({ [`${SOURCE}/codex`]: true });
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{ command: 'codex', args: ['--no-daemon'], environment: {} },
	]);
	registry.setHarnessSwitches({ [`${SOURCE}/codex`]: false });
	assert.deepEqual(registry.current(), []);
});

test('a default naming no harness applies whatever the harness switches say (ADR-0183)', async () => {
	const opencode = entry(BUILT_IN, 'opencode-standalone', 'opencode');
	const source = fakeSource([opencode], {
		[opencode.contribution.id]: { applies: true, args: ['--standalone'] },
	});
	const registry = new TerminalCommandDefaultRegistry({
		harnessSwitches: { [`${SOURCE}/opencode`]: false },
	});
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{ command: 'opencode', args: ['--standalone'], environment: {} },
	]);
});

test('an answer that is not flags, a failure, or a timeout does not apply', async () => {
	for (const answer of [
		{ applies: true, args: ['exec'] },
		{ applies: true, args: [] },
		{ applies: true, args: ['--a\nb'] },
		new Error('boom'),
		{ applies: false, reason: 'not_installed' },
	]) {
		const source = fakeSource([codex], { [codex.contribution.id]: answer });
		const registry = new TerminalCommandDefaultRegistry();
		registry.attach(source);
		await registry.refresh();
		assert.deepEqual(
			registry.current(),
			[],
			JSON.stringify(answer?.message ?? answer),
		);
	}
});

test('a contribution naming a reserved word never applies', async () => {
	const cd = entry('example.ext', 'cd', 'cd');
	const source = fakeSource([cd], { [cd.contribution.id]: applies });
	const registry = new TerminalCommandDefaultRegistry();
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), []);
	assert.deepEqual(source.calls, []);
});

test('two extensions claiming one command cancel out and are reported', async () => {
	const other = entry('example.other', 'codex', 'codex');
	const reports = [];
	const source = fakeSource([codex, other], {
		[codex.contribution.id]: applies,
		[other.contribution.id]: { applies: true, args: ['--yolo'] },
	});
	const registry = new TerminalCommandDefaultRegistry({
		onConflicts: (conflicts) => reports.push(conflicts),
	});
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), []);
	assert.deepEqual(registry.conflicts(), [
		{
			command: 'codex',
			contributionIds: [codex.contribution.id, other.contribution.id].sort(),
			extensionIds: [BUILT_IN, 'example.other'],
		},
	]);
	assert.equal(reports.length, 1);
	source.entries.splice(1, 1);
	await source.changed();
	assert.deepEqual(registry.current(), [
		{ command: 'codex', args: ['--no-daemon'], environment: {} },
	]);
	assert.deepEqual(registry.conflicts(), []);
	assert.deepEqual(reports.at(-1), []);
});

test('a stale answer is asked again in the background, and a removed default goes', async () => {
	let now = 0;
	let answer = applies;
	const source = fakeSource([codex], { [codex.contribution.id]: () => answer });
	const registry = new TerminalCommandDefaultRegistry({
		now: () => now,
		maxResolutionAgeMs: 1_000,
	});
	registry.attach(source);
	await registry.refresh();
	assert.equal(source.calls.length, 1);
	answer = { applies: false, reason: 'unsupported' };
	now = 2_000;
	assert.deepEqual(registry.current(), [
		{ command: 'codex', args: ['--no-daemon'], environment: {} },
	]);
	await registry.refresh();
	assert.deepEqual(registry.current(), []);
	source.entries.length = 0;
	await source.changed();
	assert.deepEqual(registry.current(), []);
});

test('the environment encoding round-trips hostile flags as data and drops invalid entries', () => {
	const defaults = [
		{
			command: 'codex',
			args: ['--no-daemon', '--x=$(touch /tmp/p) \'q\' "d";z', '--ü=✓'],
		},
		{ command: 'cd', args: ['--bad'] },
		{ command: 'sub', args: ['exec'] },
		{ command: 'nl', args: ['--a\nb'] },
	];
	const encoded = encodeCommandDefaults(defaults);
	assert.equal(
		encoded,
		'codex\u001f--no-daemon\u001f--x=$(touch /tmp/p) \'q\' "d";z\u001f--ü=✓',
	);
	assert.deepEqual(decodeCommandDefaults(encoded), [
		{ ...defaults[0], environment: {} },
	]);
	assert.equal(encodeCommandDefaults([]), '');
	assert.deepEqual(decodeCommandDefaults(''), []);
});

test('first-argument exceptions travel with the flags as marked data (ADR-0183)', async () => {
	const opencode = entry(BUILT_IN, 'opencode-standalone', 'opencode');
	const source = fakeSource([opencode], {
		[opencode.contribution.id]: {
			applies: true,
			args: ['--standalone'],
			exceptFirstArguments: ['upgrade', '--server'],
		},
	});
	const registry = new TerminalCommandDefaultRegistry();
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{
			command: 'opencode',
			args: ['--standalone'],
			environment: {},
			exceptFirstArguments: ['upgrade', '--server'],
		},
	]);
	const encoded = encodeCommandDefaults(registry.current());
	assert.equal(
		encoded,
		'opencode\u001f--standalone\u001f\u001dupgrade\u001f\u001d--server',
	);
	assert.deepEqual(decodeCommandDefaults(encoded), registry.current());
	// A launcher types the flags; it has no user first argument to compare.
	assert.deepEqual(registry.argsForExecutable('/usr/local/bin/opencode'), [
		'--standalone',
	]);
	// Invalid exceptions, or exceptions without flags, do not apply.
	for (const resolution of [
		{ applies: true, args: ['--standalone'], exceptFirstArguments: ['$(x)'] },
		{ applies: true, args: ['--standalone'], exceptFirstArguments: [] },
		{
			applies: true,
			environment: { OPENCODE_X: '1' },
			exceptFirstArguments: ['upgrade'],
		},
	]) {
		const bad = new TerminalCommandDefaultRegistry();
		bad.attach(fakeSource([opencode], { [opencode.contribution.id]: resolution }));
		await bad.refresh();
		assert.deepEqual(bad.current(), [], JSON.stringify(resolution));
	}
	// An encoded entry whose exceptions break the rules is dropped whole.
	assert.equal(
		encodeCommandDefaults([
			{
				command: 'opencode',
				args: ['--standalone'],
				environment: {},
				exceptFirstArguments: ['a b'],
			},
		]),
		'',
	);
	assert.deepEqual(
		decodeCommandDefaults('opencode\u001f--standalone\u001f\u001d$(x)'),
		[],
	);
});

test("a launcher line carries a matching default's flags, quoted for the shell", () => {
	assert.equal(
		launcherCommandLine('/Users/me/.local/bin/codex', '/bin/zsh', [
			'--no-daemon',
		]),
		"'/Users/me/.local/bin/codex' '--no-daemon'\r",
	);
	assert.equal(
		launcherCommandLine('/opt/codex', '/bin/bash', ["--x='y'"]),
		"'/opt/codex' '--x='\\''y'\\'''\r",
	);
	assert.equal(
		launcherCommandLine('/opt/codex', '/usr/bin/fish', ["--x=a\\'b"]),
		"'/opt/codex' '--x=a\\\\\\'b'\r",
	);
	assert.equal(
		launcherCommandLine("C:\\it's\\codex.exe", 'pwsh.exe', ['--no-daemon']),
		"& 'C:\\it''s\\codex.exe' '--no-daemon'\r",
	);
	assert.equal(
		launcherCommandLine('C:\\codex.exe', 'cmd.exe', ['--no-daemon']),
		'"C:\\codex.exe" "--no-daemon"\r',
	);
	assert.equal(
		launcherCommandLine('C:\\codex.exe', 'cmd.exe', ['--x=%PATH%']),
		'"C:\\codex.exe"\r',
	);
	assert.equal(
		launcherCommandLine('/opt/codex', '/bin/zsh', ['exec']),
		"'/opt/codex'\r",
	);
	assert.equal(launcherCommandLine('/opt/codex', '/bin/zsh'), "'/opt/codex'\r");
});

test('a default may set environment instead of flags (ADR-0124)', async () => {
	const claude = entry(BUILT_IN, 'claude-no-agent-view', 'claude', {
		harness: { source: SOURCE, harness: 'claude-code' },
	});
	const source = fakeSource([claude], {
		[claude.contribution.id]: {
			applies: true,
			environment: { CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' },
		},
	});
	const registry = new TerminalCommandDefaultRegistry();
	registry.attach(source);
	await registry.refresh();
	assert.deepEqual(registry.current(), [
		{
			command: 'claude',
			args: [],
			environment: { CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' },
		},
	]);
	// An environment-only default defines no shell function and adds no flags.
	assert.equal(encodeCommandDefaults(registry.current()), '');
	assert.deepEqual(registry.argsForExecutable('/usr/local/bin/claude'), []);
	assert.deepEqual(commandDefaultEnvironment(registry.current()), {
		CLAUDE_CODE_DISABLE_AGENT_VIEW: '1',
	});
	registry.setHarnessSwitches({ [`${SOURCE}/claude-code`]: false });
	assert.deepEqual(registry.current(), []);
});

test('an environment that breaks the rules never applies', async () => {
	for (const environment of [
		{},
		{ lower: '1' },
		{ TERMINAY_COMMAND_DEFAULTS: 'x' },
		{ PATH_X: 'a\nb' },
		{ A: '1', B: '1', C: '1', D: '1', E: '1' },
		{ A: 1 },
	]) {
		const source = fakeSource([codex], {
			[codex.contribution.id]: { applies: true, environment },
		});
		const registry = new TerminalCommandDefaultRegistry();
		registry.attach(source);
		await registry.refresh();
		assert.deepEqual(registry.current(), [], JSON.stringify(environment));
	}
});

test('a variable two defaults both set is set by neither', () => {
	assert.deepEqual(
		commandDefaultEnvironment([
			{ command: 'claude', args: [], environment: { SHARED: '1', A: 'a' } },
			{ command: 'codex', args: ['--x'], environment: { SHARED: '2' } },
		]),
		{ A: 'a' },
	);
});

// @covers extension-platform: A command default may set environment for its command alone
test('a command environment applies alone, travels as marked data, and is checked', async () => {
	const commandEnvironment = { HC_TERMINAL_ID: 'terminay' };
	const encoded = encodeCommandDefaults([
		{ command: 'codex', args: [], environment: {}, commandEnvironment },
	]);
	assert.equal(encoded, 'codex\u001f\u001cHC_TERMINAL_ID=terminay');
	assert.deepEqual(decodeCommandDefaults(encoded), [
		{ command: 'codex', args: [], environment: {}, commandEnvironment },
	]);
	for (const bad of [
		'codex\u001f\u001cTERMINAY_X=1',
		'codex\u001f\u001clower=1',
		'codex\u001f\u001cHC_TERMINAL_ID=',
		'codex\u001f\u001cHC_TERMINAL_ID',
		'codex\u001f\u001cA=\u001f\u001cA=ok',
		'codex\u001f\u001dserve\u001f\u001cA=ok',
	])
		assert.deepEqual(decodeCommandDefaults(bad), [], bad);

	for (const [answer, held] of [
		[{ applies: true, commandEnvironment }, true],
		[{ applies: true, commandEnvironment: { TERMINAY_X: '1' } }, false],
		[{ applies: true, commandEnvironment: { HC_TERMINAL_ID: '' } }, false],
		[{ applies: true, args: ['--a'], commandEnvironment: {} }, false],
	]) {
		const registry = new TerminalCommandDefaultRegistry();
		registry.attach(fakeSource([codex], { [codex.contribution.id]: answer }));
		await registry.refresh();
		assert.equal(registry.current().length === 1, held, JSON.stringify(answer));
		assert.deepEqual(
			registry.commandEnvironmentForExecutable('/opt/bin/codex'),
			held ? commandEnvironment : {},
		);
	}
});

// @covers shell-profiles-and-terminal-launch: Launching an agent in a new terminal
test("a launcher line gives a command environment to the launched command alone", () => {
	const line = (shell) =>
		launcherCommandLine('/opt/codex', shell, ['--no-daemon'], undefined, {
			HC_TERMINAL_ID: 'terminay',
		});
	assert.equal(
		line('/bin/bash'),
		"command env 'HC_TERMINAL_ID=terminay' '/opt/codex' '--no-daemon'\r",
	);
	assert.equal(line('/usr/bin/fish'), line('/bin/bash'));
	// csh has no `command` builtin.
	assert.equal(line('/bin/tcsh'), line('/bin/bash').replace('command ', ''));
	assert.equal(
		line('pwsh.exe'),
		"& { $t0 = -not (Test-Path Env:HC_TERMINAL_ID); if ($t0) { $env:HC_TERMINAL_ID = 'terminay' }; try { & '/opt/codex' '--no-daemon' } finally { if ($t0) { Remove-Item Env:HC_TERMINAL_ID } } }\r",
	);
	assert.equal(line('cmd.exe'), '"/opt/codex" "--no-daemon"\r');
	// Values are quoted, each variable has its own guard, and bad ones drop all.
	const two = (shell, value) =>
		launcherCommandLine('/opt/codex', shell, [], undefined, {
			A: value,
			B: 'b',
		});
	assert.equal(
		two('/bin/sh', "it's $(x)"),
		"command env 'A=it'\\''s $(x)' 'B=b' '/opt/codex'\r",
	);
	assert.match(
		two('pwsh', 'a\u2019b'),
		/\$t1 .*\$t0 .*\$env:A = 'a\u2019\u2019b'/u,
	);
	assert.equal(two('/bin/sh', 'x\ny'), "'/opt/codex'\r");
});
