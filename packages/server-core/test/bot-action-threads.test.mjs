import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotMessageStore } from '../dist/botService/messages.js';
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

// @covers bot-message-log: Terminay actions in the message log
test('an execution answering a top-level message records its actions in that message’s thread', async (t) => {
	const r = setup(t);
	const m = r.post('Fix the build');
	const row = await r.act(r.run({ kind: 'chat', messageId: m.id }));
	assert.equal(row.threadId, m.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Terminay actions in the message log
test('an execution answering a thread reply records its actions in that thread', async (t) => {
	const r = setup(t);
	const root = r.post('Fix the build');
	const reply = r.post('and the logs?', root.id);
	const row = await r.act(r.run({ kind: 'chat', messageId: reply.id }));
	assert.equal(row.threadId, root.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Terminay actions in the message log
test('a run of a trigger that names a thread records its actions there', async (t) => {
	const r = setup(t);
	const m = r.post('Watch issue 1374');
	const row = await r.act(r.run(triggerRun(m.id)));
	assert.equal(row.threadId, m.id);
	assert.deepEqual(r.topActions(), []);
});

// @covers bot-message-log: Terminay actions in the message log
test('a run without a thread records its actions top-level', async (t) => {
	const r = setup(t);
	const row = await r.act(r.run(triggerRun()));
	assert.equal(row.threadId, undefined);
	assert.deepEqual(
		r.topActions().map((m) => m.id),
		[row.id],
	);
});
