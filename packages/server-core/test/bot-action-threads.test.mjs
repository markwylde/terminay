import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { mentionThreadContext } from '../dist/botService/runtimeInspect.js';
import {
	BOT_MAX_ACTIONS,
	BotMessageStore,
} from '../dist/botService/messages.js';
import { BotExecutionRuntime } from '../dist/botService/runtime.js';
import { BotService } from '../dist/botService/service.js';
import { BotSessionStore } from '../dist/botService/sessions.js';

const bot = 'abc123def456';
const TRIGGER = 't'.repeat(24);
const snapshot = {
	agentId: 'fake',
	modelId: null,
	signIn: { kind: 'none' },
	approvalMode: 'autonomous',
	instructions: '',
	context: '',
};
const typed = {
	params: { terminal: 'api', text: 'npm test' },
	tool: 'write_terminal',
	outcome: 'done',
};

/** The real recording path over real message and session stores. */
function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-action-threads-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const messages = new BotMessageStore(join(root, 'messages'));
	const sessions = new BotSessionStore(join(root, 'sessions'));
	t.after(() => sessions.close());
	const service = {
		messages,
		sessions,
		triggers: { list: () => ({ revision: 0, triggers: [] }) },
		now: () => Date.now(),
		queue: { promote: () => true, active: () => [] },
		redactMessage: async (_bot, text) => text,
	};
	service.runtime = new BotExecutionRuntime(
		service,
		async () => {
			throw Error('no engine access');
		},
		'server',
	);
	service.recordAction = BotService.prototype.recordAction;
	service.postGuestMessage = BotService.prototype.postGuestMessage;
	service.serialize = (_bot, work) => work();
	service.deleting = new Set();
	service.guestPosted = new Set();
	service.bots = { get: (id) => ({ id, name: 'Host' }) };
	const run = (origin) => {
		const record = sessions.create(bot, origin, snapshot);
		service.runtime.register(record.id);
		sessions.patch(record.id, { state: 'running' });
		return record.id;
	};
	const post = (text, threadId) =>
		messages.post(bot, 'user', text, null, text, [], [], threadId);
	const act = (id, action = typed) => service.recordAction(bot, id, action);
	const topActions = () =>
		messages
			.list(bot, { limit: 25 })
			.items.filter((m) => m.activity !== undefined);
	return { messages, sessions, service, run, post, act, topActions };
}
const triggerRun = (threadId) => ({
	kind: 'trigger',
	triggerId: TRIGGER,
	triggerName: 'Check issue 1374',
	fireTime: Date.now(),
	...(threadId === undefined ? {} : { threadId }),
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('an execution answering a top-level message records its actions in that message’s thread', async (t) => {
	const r = setup(t);
	const m = r.post('Fix the build');
	const row = await r.act(r.run({ kind: 'chat', messageId: m.id }));
	assert.equal(row.threadId, m.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('an execution answering a thread reply records its actions in that thread', async (t) => {
	const r = setup(t);
	const root = r.post('Fix the build');
	const reply = r.post('and the logs?', root.id);
	const row = await r.act(r.run({ kind: 'chat', messageId: reply.id }));
	assert.equal(row.threadId, root.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('a run of a trigger that names a thread records its actions there', async (t) => {
	const r = setup(t);
	const m = r.post('Watch issue 1374');
	const row = await r.act(r.run(triggerRun(m.id)));
	assert.equal(row.threadId, m.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('a run without a thread records its actions top-level', async (t) => {
	const r = setup(t);
	const row = await r.act(r.run(triggerRun()));
	assert.equal(row.threadId, undefined);
	assert.deepEqual(
		r.topActions().map((m) => m.id),
		[row.id],
	);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('a root deleted while the action is redacted leaves its entry top-level', async (t) => {
	const r = setup(t);
	const m = r.post('Fix the build');
	const id = r.run({ kind: 'chat', messageId: m.id });
	let release;
	r.service.redactMessage = (_bot, text) =>
		new Promise((resolve) => {
			release = () => resolve(text);
			setImmediate(release);
		});
	const recording = r.act(id);
	r.messages.edit(bot, m.id, 1, null);
	const row = await recording;
	assert.equal(row.threadId, undefined);
	assert.deepEqual(
		r.topActions().map((each) => each.id),
		[row.id],
	);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('a guest post is recorded in the poster’s own thread, and a check-in acts top-level', async (t) => {
	const r = setup(t);
	const m = r.post('Ask the other bot');
	const id = r.run({ kind: 'chat', messageId: m.id });
	await r.service.postGuestMessage(
		id,
		'abc123def457',
		'Hello',
		'hello',
		[],
		undefined,
		() => {},
	);
	const [entry] = r.messages.list(bot, { threadId: m.id }).items;
	assert.equal(entry.activity.tool, 'chat_post');
	const looking = await r.act(
		r.run({ kind: 'check-in', watchedSessionId: id, runningMinutes: 15 }),
	);
	assert.equal(looking.threadId, undefined);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
test('deleting a root deletes its replies and its actions', async (t) => {
	const r = setup(t);
	const m = r.post('Fix the build');
	r.post('and the logs?', m.id);
	await r.act(r.run({ kind: 'chat', messageId: m.id }));
	r.messages.edit(bot, m.id, 1, null);
	assert.equal(r.messages.list(bot, { search: 'n' }).total, 0);
	// An action leaves nothing in storage: the cap would never remove it.
	assert.equal(
		r.messages.states.get(bot).rows.some((row) => row.activity !== undefined),
		false,
	);
	assert.throws(() => r.messages.list(bot, { threadId: m.id }), {
		code: 'not_found',
	});
});

// @covers bot-message-log: Folding repeated actions
// @covers bot-message-log: Thread reads and events
test('repeats fold within their own thread, and each tells readers the root changed', async (t) => {
	const r = setup(t);
	const a = r.post('First'),
		b = r.post('Second');
	const runA = r.run({ kind: 'chat', messageId: a.id }),
		runB = r.run({ kind: 'chat', messageId: b.id });
	const first = await r.act(runA);
	await r.act(runB);
	const before = r.messages.get(bot, a.id).thread;
	assert.deepEqual(before, {
		replyCount: 0,
		lastReplyAt: null,
		lastReplySequence: null,
		lastBotReplySequence: null,
		authors: [],
		replyBots: [],
		actions: {
			count: 1,
			lastAt: first.updatedAt,
			lastSequence: first.sequence,
		},
	});
	const cursor = r.messages.eventCursor(bot);
	const again = await r.act(runA);
	assert.equal(again.id, first.id, 'B’s entry between them does not matter');
	assert.equal(again.activity.count, 2);
	assert.equal(again.sequence, first.sequence, 'it keeps its place');
	assert.equal('folded' in again, false);
	assert.deepEqual(
		r.messages.events(bot, cursor).items.map((e) => [e.type, e.subjectId]),
		[
			['action.recorded', first.id],
			['message.thread', a.id],
		],
	);
	const { actions } = r.messages.get(bot, a.id).thread;
	assert.equal(actions.count, 2);
	assert.ok(actions.lastSequence > before.actions.lastSequence);
	assert.equal(actions.lastAt, again.updatedAt);
	// A reply and actions are counted apart, and both listed, in order.
	const reply = r.post('Thanks', a.id);
	const mixed = r.messages.get(bot, a.id).thread;
	assert.equal(mixed.replyCount, 1);
	assert.equal(mixed.lastReplySequence, reply.sequence);
	assert.equal(mixed.actions.count, 2);
	assert.deepEqual(
		r.messages.list(bot, { threadId: a.id }).items.map((m) => m.id),
		[reply.id, first.id],
	);
	// It survives a restart.
	const loaded = new BotMessageStore(r.messages.root);
	assert.deepEqual(loaded.get(bot, a.id).thread, mixed);
});

// @covers bot-message-log: Thread reads and events
test('dropping a thread’s oldest actions tells readers its root changed', (t) => {
	const r = setup(t);
	const m = r.post('Busy');
	const row = (n, threadId) =>
		r.messages.recordActivity(
			bot,
			null,
			{ text: `Action ${n}`, tool: 'write_terminal', outcome: 'done' },
			threadId,
		);
	row(0, m.id);
	// Fill the log to its cap without a write for each.
	const state = r.messages.states.get(bot);
	const sample = state.rows.at(-1);
	for (let n = 1; n < BOT_MAX_ACTIONS; n++) {
		const sequence = ++state.sequence;
		const { threadId: _, ...top } = sample;
		state.rows.push({
			...top,
			id: n.toString(16).padStart(24, '0'),
			text: `Filler ${n}`,
			sequence,
			change: sequence,
		});
	}
	const cursor = r.messages.eventCursor(bot);
	row('last');
	assert.deepEqual(
		r.messages.events(bot, cursor).items.map((e) => e.type),
		['action.recorded', 'message.thread'],
	);
	assert.equal(r.messages.get(bot, m.id).thread, undefined);
});

// @covers bot-message-log: Action entries are not posts
test('a busy thread’s briefing and a mention’s context carry its replies, not its actions', async (t) => {
	const r = setup(t);
	const m = r.post('Fix the build');
	const id = r.run({ kind: 'chat', messageId: m.id });
	r.messages.post(bot, 'bot', 'On it', id, 'on-it', [], [], m.id);
	for (let n = 0; n < 6; n++)
		await r.act(id, {
			...typed,
			params: { terminal: `t${n}`, text: 'x' },
		});
	const reply = r.post('Any news?', m.id);
	const text = r.service.runtime.briefing(
		r.run({ kind: 'chat', messageId: reply.id }),
	);
	const { thread } = JSON.parse(text.split('\n').at(-1));
	assert.equal(thread.replyCount, 2);
	assert.deepEqual(
		thread.latestReplies.map((each) => each.excerpt),
		['Any news?', 'On it'],
	);
	r.service.openRedactor = async () => ({
		redact: (value) => value,
		release() {},
	});
	const page = async (args) =>
		(
			await r.service.runtime.call(id, 'chat_list', { threadId: m.id, ...args })
		).items.map((each) => each.excerpt);
	assert.deepEqual(await page({ actions: false }), ['Any news?', 'On it']);
	// Its six actions folded into one row.
	assert.equal((await page({})).length, 3);
	await assert.rejects(page({ actions: 'false' }), { code: 'validation' });
	const context = await mentionThreadContext(r.service, bot, m.id);
	assert.equal(context.replyCount, 2);
	assert.deepEqual(
		context.latestReplies.map((each) => each.excerpt),
		['Any news?', 'On it'],
	);
});
