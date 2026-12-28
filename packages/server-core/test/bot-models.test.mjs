import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { nativeBotModels, parseBotModels } from '../dist/botService/models.js';
import { agent, runtime } from './fixtures/bot-test-runtime.mjs';

const codex = JSON.stringify({
	models: [
		{ slug: 'other', priority: 20, visibility: 'list' },
		{ slug: 'private', visibility: 'hide' },
		{
			slug: 'future',
			display_name: 'Future',
			priority: 1,
			visibility: 'list',
			instructions: 'excluded',
		},
		{ slug: 'future', priority: 2 },
		{ slug: '--help' },
	],
});
const botId = 'abc123def456';
const owned = {
	Id: 'container-id',
	Config: {
		Labels: {
			'terminay.bot': botId,
			'terminay.server': 'server',
			'terminay.managed': '1',
		},
	},
	State: { Running: true },
};

// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
test('offline catalogs share one helper per CLI and image, retry failures and never override device choices', async () => {
	let image = 'a';
	let runs = 0;
	let output = codex;
	const engine = {
		inspect: async (kind) => (kind === 'image' ? { Id: image } : owned),
		run: async (args) => {
			runs++;
			assert.ok(args.includes('terminay.purpose=model-catalog'));
			return output;
		},
		exec: async () => JSON.stringify({ models: [{ slug: 'signed-in' }] }),
	};
	const read = (id) => nativeBotModels(engine, 'codex-cli', 'server', id);
	const [first, second] = await Promise.all([read(), read()]);
	assert.deepEqual(first, second);
	assert.equal(first[0].id, 'future');
	assert.equal((await read(botId))[0].id, 'signed-in');
	assert.deepEqual(await read(), first);
	assert.equal(runs, 1);
	image = 'b';
	output = 'invalid';
	await assert.rejects(read());
	output = '{"models":[]}';
	assert.deepEqual(await read(), []);
	output = '{"models":[{"slug":"new"}]}';
	assert.equal((await read())[0].id, 'new');
	assert.equal(runs, 4);
	output = JSON.stringify({
		type: 'control_response',
		response: {
			subtype: 'success',
			request_id: 'models',
			response: { models: [{ value: 'claude' }] },
		},
	});
	assert.equal(
		(await nativeBotModels(engine, 'claude-code-cli', 'server'))[0].id,
		'claude',
	);
	assert.equal((await read())[0].id, 'new');
	assert.equal(runs, 5);
});

// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
test('Codex uses the running device bot by ID, with selectable models in priority order', async () => {
	const engine = {
		inspect: async (kind, name) => {
			assert.equal(kind, 'container');
			assert.equal(name, 'terminay-bot-' + botId);
			return owned;
		},
		exec: async (id, args, options) => {
			assert.equal(id, owned.Id);
			assert.deepEqual(args.slice(-5), [
				'codex',
				'debug',
				'models',
				'-c',
				'cli_auth_credentials_store="file"',
			]);
			assert.deepEqual(options.env, { HOME: '/home/bot' });
			assert.ok(options.deadlineMs && options.maxBytes);
			return codex;
		},
	};
	assert.deepEqual(
		await nativeBotModels(engine, 'codex-cli', 'server', botId),
		[
			{ id: 'future', displayName: 'Future' },
			{ id: 'other', displayName: 'other' },
		],
	);
	assert.deepEqual(
		await nativeBotModels(engine, 'codex-cli', 'foreign', botId),
		[],
	);
	await assert.rejects(
		nativeBotModels(engine, 'codex-cli', 'server', botId, AbortSignal.abort()),
		{ name: 'AbortError' },
	);
});

// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
test('Claude initialization selects only the matching response and never starts a turn or wakes the bot', async () => {
	const engine = {
		inspect: async (kind) =>
			kind === 'image' ? { Id: 'my-image' } : undefined,
		run: async (args, options) => {
			assert.ok(args.includes('my-image'));
			assert.equal(args[args.indexOf('--network') + 1], 'none');
			assert.ok(
				args.includes('claude') && args.includes('--no-session-persistence'),
			);
			assert.ok(!args.includes('--mount'));
			const request = JSON.parse(options.input);
			assert.equal(request.type, 'control_request');
			assert.deepEqual(request.request, { subtype: 'initialize' });
			const reply = (id, models) =>
				JSON.stringify({
					type: 'control_response',
					response: {
						subtype: 'success',
						request_id: id,
						response: { models, account: 'excluded' },
					},
				});
			return [
				reply('other', [{ value: 'unrelated' }]),
				reply(request.request_id, [
					{ value: 'default', displayName: 'Default (recommended)' },
					{ value: 'sonnet[1m]', displayName: 'Sonnet' },
					{ value: 'next', displayName: 'Next' },
				]),
			].join('\n');
		},
	};
	assert.deepEqual(
		await nativeBotModels(engine, 'claude-code-cli', 'server', botId),
		[
			{ id: 'sonnet[1m]', displayName: 'Sonnet' },
			{ id: 'next', displayName: 'Next' },
		],
	);
	assert.equal(
		parseBotModels(
			'codex-cli',
			JSON.stringify({
				models: Array.from({ length: 80 }, (_, i) => ({ slug: 'm' + i })),
			}),
		).length,
		64,
	);
});

// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
test('picker and save follow the installed CLI, tolerate failure and recover on the next read', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-models-'));
	const r = await runtime(root);
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	r.hooks.agents.botAgentContributions = () => [
		{
			extensionId: 'fake',
			contribution: {
				...agent,
				nativeDriver: 'codex-cli',
				modelSource: 'native-cli',
			},
		},
	];
	let output = codex;
	r.hooks.driver = async () => ({
		inspect: async () => ({ Id: 'image' }),
		run: async () => output,
	});
	const bot = await r.service.save({ name: 'Bird', agentId: agent.id });
	const read = () => r.service.models(bot.id, new AbortController().signal);
	assert.equal((await read()).value[0].id, 'future');
	await assert.rejects(
		r.service.save({ ...bot, modelId: 'private' }),
		/not listed/,
	);
	const saved = await r.service.save({ ...bot, modelId: 'future' });
	assert.equal(saved.modelId, 'future');
	output = 'malformed secret reply';
	assert.deepEqual(await read(), {
		agentId: agent.id,
		available: false,
		value: [],
	});
	assert.equal(
		(await r.service.save({ ...saved, name: 'Birdie' })).modelId,
		'future',
	);
	assert.equal(
		(await r.service.save({ ...saved, modelId: null })).modelId,
		null,
	);
	output = JSON.stringify({ models: [{ slug: 'new' }] });
	assert.equal((await read()).value[0].id, 'new');
});
