import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { rememberPrompt } from '../dist/botService/index.js';
import {
	agent,
	credential,
	runtime,
	until,
} from './fixtures/bot-test-runtime.mjs';

const NATIVE = '.claude/projects/-home-bot/memory';
const HEADING = '## Memory index (/home/bot/memories/MEMORY.md)';

/**
 * A bot whose agent may declare native memory, whose preparation reports a
 * link status, and whose first prompt of each execution is recorded.
 */
async function setup(
	t,
	{ nativeMemory, link = 'linked', apiKey = false, remember = false } = {},
) {
	const root = mkdtempSync(join(tmpdir(), 'bots-memory-index-'));
	const r = await runtime(root, { remember });
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const contribution = {
		...agent,
		...(nativeMemory ? { nativeMemory: { directory: nativeMemory } } : {}),
	};
	r.hooks.agents.botAgentContributions = () => [
		{ extensionId: 'fake', contribution },
	];
	const prepared = [];
	const preparing = {};
	r.environment.prepareSession = async (botId) => {
		prepared.push(botId);
		await preparing.before?.();
		return { environment: {}, memoryLink: nativeMemory ? link : null };
	};
	if (apiKey)
		r.hooks.credentials.acquire = async () => {
			const lease = credential('secret');
			return { ...lease, environment: { ANTHROPIC_API_KEY: 'secret' } };
		};
	const prompts = [];
	const make = r.hooks.process;
	r.hooks.process = (o) => {
		const process = make(o);
		const open = process.open.bind(process);
		process.open = async () => {
			const client = await open();
			const prompt = client.prompt.bind(client);
			client.prompt = (text, images) => {
				prompts.push({ sessionId: o.sessionId, text });
				return prompt(text, images);
			};
			return client;
		};
		return process;
	};
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	r.helper.files.set('MEMORY.md', {
		text: '- When you start a workflow: add a trigger that checks it every 15 minutes.\n',
		at: 1,
	});
	r.helper.files.set('deploy.md', { text: '# Deploy\nsteps', at: 2 });
	return { ...r, bot, prompts, prepared, preparing };
}
const run = async (r, prompt = 'normal', origin) => {
	const { sessionId } = await r.service.send(r.bot.id, prompt, undefined, origin);
	await until(r.service, 'changed', () =>
		['completed', 'failed'].includes(r.sessions.get(sessionId).state),
	);
	assert.equal(r.sessions.get(sessionId).state, 'completed');
	return r.prompts.find((p) => p.sessionId === sessionId).text;
};
const index = (r) => r.helper.files.get('MEMORY.md').text;

test('a Claude Code bot with a sign-in token loads the index natively: no index text, but it is reconciled', async (t) => {
	const r = await setup(t, { nativeMemory: NATIVE });
	const text = await run(r);
	assert.ok(!text.includes(HEADING));
	assert.ok(!text.includes('every 15 minutes'));
	// Reconciled after preparation and before hand-over.
	assert.match(index(r), /- \[Deploy\]\(deploy\.md\)\n$/);
	assert.match(text, /Your memory index, \/home\/bot\/memories\/MEMORY\.md, is already in your context/);
});

test('an API-key launch loads the index natively, like any other sign-in (ADR-0172)', async (t) => {
	const r = await setup(t, { nativeMemory: NATIVE, apiKey: true });
	const text = await run(r);
	assert.ok(!text.includes(HEADING));
	assert.ok(!text.includes('every 15 minutes'));
	assert.match(index(r), /- \[Deploy\]\(deploy\.md\)\n$/);
});

// @covers terminay-bots: What a session is told about its memories
test('an agent that declares no native memory (Codex) gets the index, at most 25 KB', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', {
		text: `${'a'.repeat(20_000)}\n${'b'.repeat(6_000)}\n`,
		at: 1,
	});
	const text = await run(r);
	assert.ok(text.includes(`${HEADING}\n${'a'.repeat(20_000)}\n`));
	assert.ok(!text.includes('b'.repeat(6_000)));
	// The appended line for deploy.md is past the 25 KB cut as well.
	assert.ok(!text.includes('](deploy.md)'));
});

test('a link that could not be placed falls back to the bounded index in the context block', async (t) => {
	const r = await setup(t, { nativeMemory: NATIVE, link: 'refused:foreign-link' });
	r.helper.files.set('MEMORY.md', {
		text: Array.from({ length: 240 }, (_, i) => `- line ${i}\n`).join(''),
		at: 1,
	});
	const text = await run(r);
	const block = text.slice(text.indexOf(HEADING));
	assert.ok(text.indexOf(HEADING) > 0);
	assert.ok(block.includes('- line 0\n'));
	assert.ok(block.includes('- line 199\n'));
	assert.ok(!block.includes('- line 200\n'));
	// The index comes after the context block's notes and before the briefing.
	assert.ok(text.indexOf(HEADING) > text.indexOf('Your memory index'));
	assert.ok(text.indexOf(HEADING) < text.indexOf('You are the bot described above.'));
});

test('the index text reflects a line appended while the execution waited', async (t) => {
	const r = await setup(t);
	r.preparing.before = async () => {
		await r.memories.appendIndex(r.bot.id, '- When asked for a report: post it in a thread.');
	};
	const text = await run(r);
	assert.ok(text.includes('- When asked for a report: post it in a thread.\n'));
	assert.ok(text.includes('every 15 minutes'));
});

test('a remember execution neither reconciles nor carries the index, and its first message holds only its prompt', async (t) => {
	const r = await setup(t, { remember: true });
	const before = index(r);
	// Posted without a reply execution, so only the remember execution runs.
	const message = r.service.messages.post(
		r.bot.id,
		'user',
		'deploy on Fridays only',
		null,
		'remember-only',
	);
	const text = await run(r, 'Check this message', {
		kind: 'remember',
		messageId: message.id,
	});
	assert.ok(!text.includes(HEADING));
	assert.equal(index(r), before);
	assert.ok(r.prepared.length > 0);
	// No context block, no briefing, no instructions: the prompt alone.
	assert.equal(
		text,
		rememberPrompt({ message: 'deploy on Fridays only', earlier: [], index: before }),
	);
	assert.ok(!text.includes('"executionId"'));
	assert.ok(!text.includes('You run in your own Linux container'));
});
