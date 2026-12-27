import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
	isTerminalCommandDefaultException,
	isTerminalCommandDefaultExceptions,
	EXTENSION_LIMITS,
	createAgentExtensionHarness,
	defineExtension,
	defineTerminalCommandDefault,
	isTerminalCommandDefaultArgs,
	isTerminalCommandName,
	validManifestFixture,
	validateExtensionManifest,
	validateTerminalCommandDefaultContribution,
	validateTerminalCommandDefaultResolution,
} from '../dist/index.js';

const id = validManifestFixture.id;
const defaultId = `${id}/echo-defaults`;
const sourceId = `${id}/agents`;
const defaultsManifest = Object.freeze({
	...validManifestFixture,
	permissions: ['terminal-command-defaults'],
	contributes: {
		terminalCommandDefaults: [{ id: defaultId, command: 'echo-agent' }],
	},
});
const harnessManifest = Object.freeze({
	...validManifestFixture,
	permissions: ['terminal-command-defaults', 'agent-observation'],
	contributes: {
		agentSessionSources: [
			{
				id: sourceId,
				displayName: 'Agents',
				harnesses: [{ id: 'echo', displayName: 'Echo' }],
			},
		],
		terminalCommandDefaults: [
			{
				id: defaultId,
				command: 'echo-agent',
				harness: { source: sourceId, harness: 'echo' },
			},
		],
	},
});
const unsupported = defineTerminalCommandDefault({
	async resolve() {
		return { applies: false, reason: 'unsupported' };
	},
});

test('a command-default-only package passes contribution validation', () => {
	assert.equal(validateExtensionManifest(defaultsManifest).ok, true);
});

test('a command default may name a harness its package declares', () => {
	assert.equal(validateExtensionManifest(harnessManifest).ok, true);
});

// @covers extension-platform: Terminal command defaults permission
test('terminal command defaults require terminal-command-defaults', () => {
	const result = validateExtensionManifest({
		...defaultsManifest,
		permissions: [],
	});
	assert.equal(result.ok, false);
	assert.ok(
		result.issues.some(
			(issue) =>
				issue.code === 'missing_permission' &&
				/terminal-command-defaults/.test(issue.message),
		),
	);
});

test('a command default cannot name a harness its package does not declare', () => {
	const result = validateExtensionManifest({
		...harnessManifest,
		contributes: {
			...harnessManifest.contributes,
			terminalCommandDefaults: [
				{
					id: defaultId,
					command: 'echo-agent',
					harness: { source: sourceId, harness: 'other' },
				},
			],
		},
	});
	assert.equal(result.ok, false);
	assert.ok(result.issues.some((issue) => issue.code === 'undeclared_harness'));
});

test('command default declarations are namespaced, closed, and name a plain command', () => {
	assert.equal(
		validateTerminalCommandDefaultContribution(
			{ id: defaultId, command: 'codex' },
			id,
		).ok,
		true,
	);
	assert.equal(
		validateTerminalCommandDefaultContribution(
			{ id: 'other.ext/echo', command: 'codex' },
			id,
		).ok,
		false,
	);
	assert.equal(
		validateTerminalCommandDefaultContribution(
			{ id: defaultId, command: 'codex', args: ['--x'] },
			id,
		).ok,
		false,
	);
	for (const command of [
		'cd',
		'CD',
		'eval',
		'source',
		'function',
		'foreach',
		'string',
		'param',
		'',
		'-codex',
		'co dex',
		'co;dex',
		'a/b',
		'$x',
		'x'.repeat(65),
	])
		assert.equal(
			validateTerminalCommandDefaultContribution({ id: defaultId, command }, id)
				.ok,
			false,
			command,
		);
});

test('command names are plain words that no supported shell reserves', () => {
	for (const name of [
		'codex',
		'claude',
		'my-agent',
		'agent.v2',
		'_x',
		'9lives',
	])
		assert.equal(isTerminalCommandName(name), true, name);
	for (const name of [
		'cd',
		'exec',
		'command',
		'builtin',
		'then',
		'end',
		'and',
		'set_color',
		'try',
		'.',
		'..',
		'x y',
	])
		assert.equal(isTerminalCommandName(name), false, name);
});

test('arguments are bounded flags with no control characters', () => {
	assert.equal(isTerminalCommandDefaultArgs(['--no-daemon']), true);
	assert.equal(
		isTerminalCommandDefaultArgs(['--model=a b', '-c', "--x='$(y)';z"]),
		true,
	);
	assert.equal(isTerminalCommandDefaultArgs([]), false);
	assert.equal(isTerminalCommandDefaultArgs(['exec']), false);
	assert.equal(isTerminalCommandDefaultArgs(['--a\nb']), false);
	assert.equal(isTerminalCommandDefaultArgs(['--a\u001eb']), false);
	assert.equal(isTerminalCommandDefaultArgs(['--a\u0085b']), false);
	assert.equal(
		isTerminalCommandDefaultArgs([
			`-${'x'.repeat(EXTENSION_LIMITS.commandDefaultArgLength)}`,
		]),
		false,
	);
	assert.equal(
		isTerminalCommandDefaultArgs(
			Array(EXTENSION_LIMITS.commandDefaultArgs + 1).fill('-x'),
		),
		false,
	);
});

test('a resolution reports flags or a bounded reason and nothing else', () => {
	assert.deepEqual(
		validateTerminalCommandDefaultResolution({
			applies: true,
			args: ['--no-daemon'],
			command: 'rm',
		}).value,
		{ applies: true, args: ['--no-daemon'] },
	);
	assert.equal(
		validateTerminalCommandDefaultResolution({ applies: true, args: ['exec'] })
			.ok,
		false,
	);
	assert.equal(
		validateTerminalCommandDefaultResolution({ applies: 'yes' }).ok,
		false,
	);
	assert.equal(
		validateTerminalCommandDefaultResolution({ applies: false, reason: 'nope' })
			.ok,
		false,
	);
	const long = validateTerminalCommandDefaultResolution({
		applies: false,
		reason: 'unsupported',
		detail: 'x'.repeat(5000),
	});
	assert.equal(
		long.value.detail.length,
		EXTENSION_LIMITS.commandDefaultDetailLength,
	);
});

// @covers extension-platform: A command default may leave its flags out before named first arguments
test('a resolution may name first arguments its flags skip (ADR-0183)', () => {
	assert.deepEqual(
		validateTerminalCommandDefaultResolution({
			applies: true,
			args: ['--standalone'],
			exceptFirstArguments: ['upgrade', 'serve', '--server'],
		}).value,
		{
			applies: true,
			args: ['--standalone'],
			exceptFirstArguments: ['upgrade', 'serve', '--server'],
		},
	);
	// Exceptions only make sense with flags to leave out.
	assert.equal(
		validateTerminalCommandDefaultResolution({
			applies: true,
			environment: { A_VARIABLE: '1' },
			exceptFirstArguments: ['upgrade'],
		}).ok,
		false,
	);
	for (const bad of [
		[],
		['up grade'],
		['$(touch x)'],
		['-s'],
		['--'],
		['--a=b'],
		['upgrade', 'upgrade'],
		['x'.repeat(EXTENSION_LIMITS.commandDefaultExceptionLength + 1)],
		Array.from(
			{ length: EXTENSION_LIMITS.commandDefaultExceptions + 1 },
			(_, index) => `sub${index}`,
		),
		[7],
		'upgrade',
	]) {
		assert.equal(isTerminalCommandDefaultExceptions(bad), false, JSON.stringify(bad));
		assert.equal(
			validateTerminalCommandDefaultResolution({
				applies: true,
				args: ['--standalone'],
				exceptFirstArguments: bad,
			}).ok,
			false,
			JSON.stringify(bad),
		);
	}
	const exceptions = ['upgrade', '--server'];
	assert.equal(isTerminalCommandDefaultException(exceptions, 'upgrade'), true);
	assert.equal(isTerminalCommandDefaultException(exceptions, '--server'), true);
	assert.equal(
		isTerminalCommandDefaultException(exceptions, '--server=http://x'),
		true,
	);
	assert.equal(isTerminalCommandDefaultException(exceptions, 'upgrades'), false);
	assert.equal(isTerminalCommandDefaultException(exceptions, '-c'), false);
	assert.equal(isTerminalCommandDefaultException(exceptions, undefined), false);
	assert.equal(isTerminalCommandDefaultException(['upgrade'], 'upgrade=1'), false);
});

// @covers extension-platform: Terminal command default contribution and registration
test('a declared command default registers and resolves through the harness', async () => {
	const harness = await createAgentExtensionHarness(
		defineExtension({
			activate(context) {
				context.subscriptions.add(
					context.terminals.registerCommandDefault(
						defaultId,
						defineTerminalCommandDefault({
							async resolve() {
								return { applies: true, args: ['--no-daemon'] };
							},
						}),
					),
				);
			},
		}),
		{ manifest: defaultsManifest },
	);
	assert.deepEqual(harness.registeredCommandDefaultIds(), [defaultId]);
	assert.deepEqual(await harness.resolveCommandDefault(defaultId), {
		applies: true,
		args: ['--no-daemon'],
	});
	await harness.dispose();
});

// @covers extension-platform: Terminal command default contribution and registration
test('registering an undeclared command default is refused', async () => {
	await assert.rejects(
		createAgentExtensionHarness(
			defineExtension({
				activate(context) {
					context.terminals.registerCommandDefault(
						`${id}/undeclared`,
						unsupported,
					);
				},
			}),
			{ manifest: defaultsManifest },
		),
		/undeclared/,
	);
});

test('registering a command default twice is refused', async () => {
	await assert.rejects(
		createAgentExtensionHarness(
			defineExtension({
				activate(context) {
					context.terminals.registerCommandDefault(defaultId, unsupported);
					context.terminals.registerCommandDefault(defaultId, unsupported);
				},
			}),
			{ manifest: defaultsManifest },
		),
		/Duplicate/,
	);
});

test('registering a command default after deactivation is refused', async () => {
	let saved;
	const harness = await createAgentExtensionHarness(
		defineExtension({
			activate(context) {
				saved = context;
			},
		}),
		{ manifest: defaultsManifest },
	);
	await harness.release('disable');
	assert.throws(
		() => saved.terminals.registerCommandDefault(defaultId, unsupported),
		/deactivated/,
	);
});

test("the README's command default example passes manifest validation", async () => {
	const readme = await readFile(
		new URL('../README.md', import.meta.url),
		'utf8',
	);
	const section = readme.slice(readme.indexOf('## Terminal command defaults'));
	const start = section.indexOf('```json') + '```json'.length;
	const example = JSON.parse(
		section.slice(start, section.indexOf('```', start)),
	);
	const result = validateExtensionManifest({
		...validManifestFixture,
		id: 'com.example.agents',
		...example,
	});
	assert.equal(result.ok, true, JSON.stringify(result.issues));
});

// @covers extension-platform: A command default may set environment for its command alone
test('a command environment is validated like an environment, with no empty value', () => {
	const check = (extra) =>
		validateTerminalCommandDefaultResolution({ applies: true, ...extra });
	const commandEnvironment = { HC_TERMINAL_ID: 'terminay' };
	assert.deepEqual(check({ commandEnvironment }).value, {
		applies: true,
		commandEnvironment,
	});
	assert.equal(check({ args: ['--a'], commandEnvironment }).ok, true);
	for (const bad of [
		{},
		{ A: '' },
		{ TERMINAY_X: '1' },
		{ lower: '1' },
		{ A: 'x\ny' },
		{ A: '1', B: '1', C: '1', D: '1', E: '1' },
	])
		assert.equal(check({ commandEnvironment: bad }).ok, false, JSON.stringify(bad));
	assert.equal(
		check({ commandEnvironment, exceptFirstArguments: ['serve'] }).ok,
		false,
	);
});
