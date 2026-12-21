import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_ACTION_TARGET_KINDS, botActionTarget } from '@terminay/protocol';
import { BotMessagesClient } from '../dist/index.js';

const base = {
	id: 'a'.repeat(24),
	botId: 'abc123def456',
	sequence: 1,
	revision: 1,
	author: 'bot',
	executionId: 'b'.repeat(24),
	createdAt: 1,
	updatedAt: 1,
	excerpt: 'Opened a terminal',
	textBytes: 17,
	attachmentCount: 0,
};
const client = (value) =>
	new BotMessagesClient({
		query: async () => value,
		command: async () => value,
	});

test('list keeps valid actions and plain posts, and drops malformed actions', async () => {
	const valid = {
		...base,
		activity: {
			tool: 'open_terminal',
			outcome: 'done',
			count: 2,
			target: { kind: 'terminal', projectId: 'project-a', sessionId: 's-1' },
		},
	};
	const malformed = {
		...base,
		id: 'c'.repeat(24),
		activity: { tool: 'open_terminal', outcome: 'maybe', count: 1 },
	};
	const badTarget = {
		...base,
		id: 'd'.repeat(24),
		activity: {
			tool: 'x',
			outcome: 'done',
			count: 1,
			target: { kind: 'project', projectId: '../etc' },
		},
	};
	const post = { ...base, id: 'e'.repeat(24) };
	const page = await client({
		items: [valid, malformed, badTarget, post],
		nextCursor: null,
		eventsCursor: 'c',
		total: 4,
		truncated: false,
	}).list(base.botId);
	assert.deepEqual(
		page.items.map((m) => m.id),
		[valid.id, post.id],
	);
	assert.deepEqual(page.items[0].activity, valid.activity);
	assert.equal(page.items[1].activity, undefined);
});

test('detail refuses a malformed action rather than showing it as a post', async () => {
	const detail = (activity) => ({
		message: { ...base, attachments: [], activity },
		text: 'x',
		nextCursor: null,
		truncated: false,
	});
	await assert.rejects(
		client(detail({ tool: 'x', outcome: 'done', count: 0 })).get(
			base.botId,
			base.id,
		),
		/action/,
	);
	const ok = await client(
		detail({ tool: 'x', outcome: 'failed', reason: 'nope', count: 1 }),
	).get(base.botId, base.id);
	assert.equal(ok.message.activity.reason, 'nope');
});

test('a Remembered entry targets the memory index, and a malformed memory target is dropped', async () => {
	const remembered = {
		...base,
		excerpt: 'Remembered: - When you start a workflow: add a trigger.',
		activity: {
			tool: 'remember',
			outcome: 'done',
			count: 1,
			target: { kind: 'memory' },
		},
	};
	const unknown = {
		...base,
		id: 'f'.repeat(24),
		activity: { ...remembered.activity, target: { kind: 'memories' } },
	};
	const page = await client({
		items: [remembered, unknown],
		nextCursor: null,
		eventsCursor: 'c',
		total: 2,
		truncated: false,
	}).list(base.botId);
	assert.deepEqual(
		page.items.map((m) => m.id),
		[remembered.id],
	);
	assert.deepEqual(page.items[0].activity.target, { kind: 'memory' });
	assert.ok(BOT_ACTION_TARGET_KINDS.includes('memory'));
	assert.deepEqual(botActionTarget({ kind: 'memory', path: '../x' }), {
		kind: 'memory',
	});
	assert.equal(botActionTarget({ kind: 'memory' }).kind, 'memory');
	assert.equal(botActionTarget('memory'), undefined);
});

test('a message’s compiled MDX is asked for by its message, and checked', async () => {
	const asked = [];
	const reading = (value) =>
		new BotMessagesClient({
			query: async (...args) => {
				asked.push(args.slice(0, 2));
				return value;
			},
			command: async () => null,
		}).mdx(base.botId, base.id);
	assert.deepEqual(await reading({ mdxRevision: 3, code: 'x', more: 1 }), { mdxRevision: 3, code: 'x' });
	assert.deepEqual(asked, [['bots.messages.mdx', { botId: base.botId, messageId: base.id }]]);
	for (const bad of [{ mdxRevision: '3', code: 'x' }, { mdxRevision: 3 }])
		await assert.rejects(reading(bad), TypeError);
});
