import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';
import { BOT_CHAT_FOLLOW_UP } from '../dist/botService/native.js';

// #800: a chat session that ends without posting is asked once whether the
// user expects a reply.

async function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bots-follow-up-'));
	const input = join(root, 'input.jsonl');
	const r = await runtime(root, { env: { FAKE_RECORD_INPUT: input } });
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	const record = (id) => r.sessions.get(id);
	const ended = (id) =>
		until(
			r.service,
			'changed',
			() =>
				!['queued', 'running', 'needs-you'].includes(record(id).state) &&
				!r.service.queue.active(bot.id).some((i) => i.sessionId === id),
		);
	/** The follow-up turns the agent received on its input. */
	const followUps = () =>
		existsSync(input)
			? readFileSync(input, 'utf8')
					.split('\n')
					.filter(Boolean)
					.map((line) => JSON.parse(line))
					.filter(
						(e) =>
							e.type === 'user' &&
							typeof e.message.content === 'string' &&
							e.message.content.startsWith('Just checking:'),
					)
					.map((e) => e.message.content)
			: [];
	const posts = (id) =>
		r.service.messages
			.list(bot.id)
			.items.filter((m) => m.author === 'bot' && m.executionId === id);
	return { ...r, bot, record, ended, followUps, posts };
}
const trigger = {
	kind: 'trigger',
	triggerId: 'a'.repeat(24),
	triggerName: 'Nightly',
	fireTime: 1,
};

// @covers bot-message-log: A chat execution that posted nothing is asked once
test('a chat session that ends without posting gets one calm follow-up', async (t) => {
	const s = await setup(t);
	const { sessionId } = await s.service.send(s.bot.id, 'silent');
	await s.ended(sessionId);
	assert.equal(s.record(sessionId).state, 'completed');
	const sent = s.followUps();
	assert.equal(sent.length, 1, 'exactly one follow-up reaches the agent');
	assert.match(sent[0], /didn't post anything to chat/);
	assert.match(sent[0], /only sees chat/);
	assert.match(sent[0], /chat_post/);
	assert.match(sent[0], /that's fine/);
	assert.doesNotMatch(sent[0], /\bmust\b|failure|warning/i);
	assert.ok(
		s
			.record(sessionId)
			.updates.some((u) => u.kind === 'user' && u.text === sent[0]),
		'the follow-up is in the transcript',
	);
	assert.equal(s.posts(sessionId).length, 0);
});

// @covers bot-message-log: A chat execution that posted nothing is asked once
test('an agent that replies to the follow-up posts once and the session completes', async (t) => {
	const s = await setup(t);
	const { sessionId } = await s.service.send(s.bot.id, 'silent-reply');
	await s.ended(sessionId);
	assert.equal(s.record(sessionId).state, 'completed');
	assert.equal(s.followUps().length, 1);
	assert.equal(s.posts(sessionId).length, 1);
});

test("a turn's last words are recorded before the follow-up, not joined onto the next turn", async (t) => {
	const s = await setup(t);
	const { sessionId } = await s.service.send(s.bot.id, 'silent-tail');
	await s.ended(sessionId);
	const updates = s.record(sessionId).updates;
	const at = updates.findIndex(
		(u) => u.kind === 'user' && u.text.startsWith('Just checking:'),
	);
	assert.ok(at > 0, 'the follow-up is in the transcript');
	const said = (list) =>
		list
			.filter((u) => u.sessionUpdate === 'agent_message_chunk')
			.map((u) => u.content.text)
			.join('');
	assert.equal(
		said(updates.slice(0, at)),
		'Nothing for me here, and that is the end.',
	);
	assert.equal(said(updates.slice(at + 1)), 'Still nothing to post.');
});

// @covers bot-message-log: A chat execution that posted nothing is asked once
test('no follow-up once the session has posted', async (t) => {
	const s = await setup(t);
	const { sessionId } = await s.service.send(s.bot.id, 'hello');
	await s.ended(sessionId);
	assert.equal(s.record(sessionId).state, 'completed');
	assert.equal(s.posts(sessionId).length, 1);
	assert.equal(s.followUps().length, 0);
});

// @covers bot-message-log: A chat execution that posted nothing is asked once
test('no follow-up for a non-chat trigger that ends silently', async (t) => {
	const s = await setup(t);
	const { sessionId } = await s.service.send(
		s.bot.id,
		'silent',
		undefined,
		trigger,
	);
	await s.ended(sessionId);
	assert.equal(s.record(sessionId).state, 'completed');
	assert.equal(s.followUps().length, 0);
});

// @covers bot-message-log: Follow-ups post in the request's thread
test('the follow-up says to reply in the thread of the message being answered (#817)', () => {
	assert.match(BOT_CHAT_FOLLOW_UP, /^Just checking:/);
	assert.match(BOT_CHAT_FOLLOW_UP, /post it with chat_post now, in the thread of the message you're answering/);
});
