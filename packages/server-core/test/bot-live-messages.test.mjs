import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotMessageStore } from '../dist/botService/messages.js';
import { BOT_RUNTIME_TOOLS, BotExecutionRuntime } from '../dist/botService/runtime.js';
import { BotService } from '../dist/botService/service.js';
import { BotSessionStore } from '../dist/botService/sessions.js';

const bot = 'abc123def456',
	guest = 'abc123def457',
	exec = 'a'.repeat(24),
	widget = '<ul><li><input type="checkbox" checked> Reproduced</li></ul>';

function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-live-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const messages = new BotMessageStore(join(root, 'messages'));
	const sessions = new BotSessionStore(join(root, 'sessions'));
	t.after(() => sessions.close());
	let runtime;
	const service = {
		messages,
		sessions,
		now: () => Date.now(),
		triggers: { list: () => ({ revision: 1, triggers: [] }) },
		queue: { promote: () => true, active: () => [] },
		redactMessage: async (_bot, text) => text.replaceAll('secret-token', '[redacted]'),
		serialize: async (_bot, work) => work(),
		// The real service paths, over this test's stores.
		postBotMessage: BotService.prototype.postBotMessage,
		editBotMessage: BotService.prototype.editBotMessage,
		get runtime() {
			return runtime;
		},
	};
	runtime = new BotExecutionRuntime(
		service,
		async () => {
			throw Error('no engine access');
		},
		'server',
	);
	const run = () => {
		const record = sessions.create(
			bot,
			{ kind: 'trigger', triggerId: 't'.repeat(24), triggerName: 'Check', fireTime: Date.now() },
			{ agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' },
		);
		runtime.register(record.id);
		sessions.patch(record.id, { state: 'running' });
		return { id: record.id, call: (name, args) => runtime.call(record.id, name, args) };
	};
	const rows = (id) =>
		JSON.parse(
			readFileSync(join(root, 'messages', bot, 'messages.json'), 'utf8'),
		).rows.filter((r) => r.id === id);
	return { messages, sessions, runtime, run, rows };
}

// @covers bot-live-messages: A bot edits its own messages
test('a later run updates a message an earlier run posted', async (t) => {
	const r = setup(t), first = r.run(), later = r.run();
	const posted = await first.call('chat_post', { text: '#12 Login', key: 'k', widget });
	const reply = r.messages.post(bot, 'user', 'How is it?', null, 'r', [], [], posted.messageId);
	const before = r.messages.get(bot, posted.messageId);
	const edited = await later.call('chat_edit', {
		messageId: posted.messageId,
		revision: posted.revision,
		text: '#12 Login, merged',
	});
	assert.equal(edited.revision, 2);
	const after = r.messages.get(bot, posted.messageId);
	assert.equal(after.text, '#12 Login, merged');
	assert.equal(after.widget, widget, 'what an edit leaves out stays');
	for (const field of ['sequence', 'createdAt', 'executionId', 'author'])
		assert.equal(after[field], before[field], field);
	assert.deepEqual(after.thread, before.thread);
	assert.equal(r.messages.get(bot, reply.id).text, 'How is it?');
});

// @covers bot-live-messages: A bot edits its own messages
test('a stale revision and a message that is not its own post are refused', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'two' });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'three' }),
		{ code: 'conflict' },
	);
	assert.equal(r.messages.get(bot, own.messageId).text, 'two');
	const foreign = [
		r.messages.post(bot, 'user', 'mine', null, 'u'),
		r.messages.recordActivity(bot, exec, { text: 'Opened', tool: 'open_terminal', outcome: 'done' }),
		r.messages.post(bot, 'bot', 'from a guest', exec, 'g', [], [], undefined, { authorBotId: guest }),
	];
	for (const message of foreign) {
		await assert.rejects(
			me.call('chat_edit', { messageId: message.id, revision: message.revision, text: 'x' }),
			{ code: 'forbidden' },
		);
		assert.deepEqual(r.messages.get(bot, message.id), message);
	}
	const elsewhere = r.messages.post(guest, 'bot', 'theirs', exec, 'e');
	await assert.rejects(
		me.call('chat_edit', { messageId: elsewhere.id, revision: 1, text: 'x' }),
		{ code: 'not_found' },
	);
});

// @covers bot-live-messages: A bot edits its own messages
test('an edit is redacted, and refused once the execution may not post', async (t) => {
	const r = setup(t), me = r.run(), other = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	await me.call('chat_edit', {
		messageId: own.messageId,
		revision: 1,
		text: 'has secret-token',
		widget: '<p>secret-token</p>',
	});
	const stored = r.messages.get(bot, own.messageId);
	assert.equal(stored.text, 'has [redacted]');
	assert.equal(stored.widget, '<p>[redacted]</p>');
	await other.call('sessions_post', { sessionId: me.id, text: 'Wait', key: 'i' });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 2, text: 'late' }),
		/inbox/,
	);
	r.runtime.revoke(other.id);
	await assert.rejects(
		other.call('chat_edit', { messageId: own.messageId, revision: 2, text: 'late' }),
		/active/,
	);
	assert.equal(r.messages.get(bot, own.messageId).text, 'has [redacted]');
});

// @covers bot-live-messages: Repeating an edit is safe
test('a retried edit succeeds and changes the message once', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	const edit = { messageId: own.messageId, revision: 1, text: 'two', widget };
	assert.equal((await me.call('chat_edit', edit)).revision, 2);
	const cursor = r.messages.eventCursor(bot);
	assert.equal((await me.call('chat_edit', edit)).revision, 2);
	assert.deepEqual(r.messages.events(bot, cursor, 25).items, []);
});

// @covers bot-live-messages: A bot's edit is quiet
test('editing a read message raises nothing, and clients are told of the edit', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	r.messages.acknowledge(bot, own.sequence);
	const cursor = r.messages.eventCursor(bot);
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'two', widget });
	assert.equal(r.messages.unacknowledged(bot), undefined);
	assert.deepEqual(
		r.messages.events(bot, cursor, 25).items.map((e) => [e.type, e.subjectId]),
		[['message.edited', own.messageId]],
	);
});

// @covers bot-live-messages: Many edits stay small
test('500 edits keep at most 8 rows and the latest text', (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', 'start', exec, 'k');
	for (let i = 1; i <= 500; i++) r.messages.editOwn(bot, own.id, i, { text: `step ${i}` });
	assert.equal(r.rows(own.id).length, 8);
	assert.equal(r.messages.get(bot, own.id).text, 'step 500');
	assert.equal(r.messages.get(bot, own.id).revision, 501);
});

// @covers bot-live-messages: Many edits stay small
test('a page begun before 20 edits still shows the message once', (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', 'start', exec, 'k');
	for (let i = 0; i < 3; i++) r.messages.post(bot, 'bot', `news ${i}`, exec, `n${i}`);
	const first = r.messages.list(bot, { limit: 2 });
	for (let i = 1; i <= 20; i++) r.messages.editOwn(bot, own.id, i, { text: `step ${i}` });
	const second = r.messages.list(bot, { limit: 25, cursor: first.nextCursor });
	const ids = [...first.items, ...second.items].map((m) => m.id);
	assert.equal(ids.filter((id) => id === own.id).length, 1);
	assert.equal(ids.length, 4);
});

// @covers bot-live-messages: A message can carry a widget
test('a widget is returned by chat_get and only noted in lists', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: '#12 Login', key: 'k', widget });
	const detail = await me.call('chat_get', { messageId: own.messageId });
	assert.equal(detail.text, '#12 Login');
	assert.equal(detail.message.widget, widget);
	const item = (await me.call('chat_list', {})).items.find((m) => m.id === own.messageId);
	assert.equal(item.excerpt, '#12 Login');
	assert.equal(item.hasWidget, true);
	assert.equal('widget' in item, false);
	const retried = await me.call('chat_post', { text: '#12 Login', key: 'k', widget });
	assert.equal(retried.messageId, own.messageId);
	await assert.rejects(
		me.call('chat_post', { text: '#12 Login', key: 'k', widget: '<p>other</p>' }),
		{ code: 'conflict' },
	);
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, widget: null });
	assert.equal(r.messages.get(bot, own.messageId).widget, undefined);
	assert.equal(r.messages.get(bot, own.messageId).text, '#12 Login');
});

// @covers bot-live-messages: A message can carry a widget
test('a widget needs text, a size and plain characters, and its own channel', async (t) => {
	const r = setup(t), me = r.run();
	const post = (args) => me.call('chat_post', { key: JSON.stringify(args).slice(0, 60), ...args });
	await assert.rejects(post({ text: ' ', widget }), /needs text/);
	await assert.rejects(post({ text: 'x', widget: 'y'.repeat(4097) }), /over 4096 bytes/);
	await assert.rejects(post({ text: 'x', widget: 'a\u0000b' }), /control character/);
	await assert.rejects(post({ text: 'x', widget, botId: guest }), { code: 'forbidden' });
	assert.throws(
		() => r.messages.post(bot, 'bot', 'x', exec, 'g', [], [], undefined, { authorBotId: guest, widget }),
		/its own channel/,
	);
	assert.equal(r.messages.count(bot), 0);
	const own = await post({ text: 'x', widget: 'y'.repeat(4096) });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, text: '' }),
		/needs text/,
	);
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, widget: 'y'.repeat(4097) }),
		/over 4096 bytes/,
	);
	assert.equal(r.messages.get(bot, own.messageId).revision, 1);
	// The largest widget beside a long text still fits chat_get's response.
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'é"\\'.repeat(9000) });
	const detail = await me.call('chat_get', { messageId: own.messageId });
	assert.ok(detail.text.length > 0 && detail.nextCursor);
});

// @covers bot-live-messages: A message can carry a widget
test("a user's edit keeps the widget and a delete removes it", (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', 'x', exec, 'k', [], [], undefined, { widget });
	assert.equal(r.messages.edit(bot, own.id, 1, 'y').widget, widget);
	r.messages.edit(bot, own.id, 2, null);
	assert.equal(r.rows(own.id).at(-1).widget, undefined);
});

// @covers bot-live-messages: Briefings ask for one live message
// @covers bot-message-log: Top-level is for news not tied to a message
test('the briefing and the tools ask for one message kept current', (t) => {
	const r = setup(t);
	const briefing = r.runtime.briefing(r.run().id);
	assert.match(briefing, /ONE message per piece of work, showing its workflow/);
	assert.match(briefing, /Use chat_edit when the words themselves must change/);
	assert.match(briefing, /a problem you cannot fix, a question, or something to review/);
	assert.match(briefing, /Record the message ID where later runs will find it/);
	assert.match(briefing, /Work you started yourself gets one top-level message that later runs keep current with chat_edit, showing its workflow, not one for each step/);
	assert.match(briefing, /<input type="checkbox" checked> Reproduced/);
	const about = (name) => BOT_RUNTIME_TOOLS.find((tool) => tool.name === name).description;
	assert.match(about('chat_post'), /update that message with chat_edit instead of posting again/);
	assert.match(about('chat_edit'), /notifies nobody, so news the user must see is a chat_post reply/);
});
