import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotThreadSummary } from '@terminay/protocol';
import {
	actionsThrough,
	deleteLabel,
	fullMessages,
	messageItem,
	observedThrough,
	pinExcerpt,
	replyCountLabel,
	replyFaces,
	shownThread,
	threadActionsNew,
	threadCountLabel,
	threadIsNew,
	threadLatest,
	visibleStartFailures,
} from './threadModel.ts';

const summary = (lastBotReplySequence: number | null) => ({
	replyCount: 2,
	lastReplyAt: 0,
	lastReplySequence: 9,
	lastBotReplySequence,
	authors: ['user' as const],
	replyBots: [],
});

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test("a bot's images follow its words as one paragraph, and its other files stay files", () => {
	const file = (id: string, name: string, mime: string) => ({ id: id.repeat(24), name, mime, size: 1 });
	const attachments = [
		file('a', 'one.png', 'image/png'),
		file('b', 'logs.zip', 'application/octet-stream'),
		file('c', 'two.png', 'image/png'),
	];
	const shown = (text: string) =>
		messageItem({ id: 'm', author: 'bot', text, attachments } as never) as unknown as {
			text: string;
			attachments: { name: string }[];
		};
	const [words, images, ...rest] = shown('Two charts').text.split('\n\n');
	assert.equal(words, 'Two charts');
	assert.equal(images?.match(/bot-attachment:/g)?.length, 2);
	assert.deepEqual(rest, []);
	assert.equal(shown('').text, images);
	assert.deepEqual(shown('').attachments.map(({ name }) => name), ['logs.zip']);
});

test('a pin excerpt is one line of the root without Markdown marks', () => {
	assert.equal(
		pinExcerpt(
			'## Nightly docs\n\nThe **trigger** left `main`\n  in a bad state',
		),
		'Nightly docs The trigger left main in a bad state',
	);
	assert.equal(
		pinExcerpt('- one\n- [two](https://example.com)\n> _three_'),
		'one two three',
	);
	assert.equal(pinExcerpt('snake_case_name stays'), 'snake_case_name stays');
});

test('a pin excerpt for a root with no text names what it carries', () => {
	const image = { mime: 'image/png' },
		file = { mime: 'application/pdf' };
	assert.equal(pinExcerpt('', [image]), 'Image');
	assert.equal(pinExcerpt('  ', [image, image]), '2 images');
	assert.equal(pinExcerpt('', [file]), 'File');
	assert.equal(pinExcerpt('', [image, file]), '2 files');
	assert.equal(pinExcerpt(''), '');
});

test('reply count labels', () => {
	assert.equal(replyCountLabel(1), '1 reply');
	assert.equal(replyCountLabel(3), '3 replies');
});

test('a thread is new only for a bot reply past the read position', () => {
	assert.equal(threadIsNew(summary(8), 5), true);
	assert.equal(
		threadIsNew(summary(4), 5),
		false,
		'only the user replied since',
	);
	assert.equal(threadIsNew(summary(null), 0), false, 'user-only thread');
	assert.equal(
		threadIsNew(summary(8), undefined),
		false,
		'no read position yet',
	);
	assert.equal(threadIsNew(undefined, 1), false);
});

const acting = {
	replyCount: 0,
	lastReplyAt: null,
	lastReplySequence: null,
	lastBotReplySequence: null,
	authors: [],
	replyBots: [],
	actions: { count: 5, lastAt: 20, lastSequence: 30 },
};

// @covers bot-message-log: Reply bar shows a thread's actions
test('new actions mark the actions, never the thread', () => {
	assert.equal(threadActionsNew(acting, 29), true);
	assert.equal(threadActionsNew(acting, 30), false);
	assert.equal(threadActionsNew(acting, undefined), false);
	const replies: BotThreadSummary = summary(8);
	assert.equal(threadActionsNew(replies, 1), false);
	assert.equal(threadIsNew(acting, 1), false);
});

// @covers bot-message-log: Reply bar shows a thread's actions
test('a thread shows its actions, who acted and what came last, unless tool calls are hidden', () => {
	assert.equal(threadCountLabel(3, 5), '3 replies · 5 actions');
	assert.equal(threadCountLabel(0, 1), '1 action');
	assert.equal(threadCountLabel(0, 0), 'No replies yet');
	assert.deepEqual(replyFaces(acting, 'bird'), [
		{ kind: 'bot', botId: 'bird' },
	]);
	assert.deepEqual(threadLatest(acting), { kind: 'action', at: 20 });
	const mixed = { ...summary(8), lastReplyAt: 21, actions: acting.actions };
	assert.deepEqual(threadLatest(mixed), { kind: 'reply', at: 21 });
	assert.equal(shownThread(mixed, true), mixed);
	assert.equal(shownThread(mixed, false)?.actions, undefined);
	assert.equal(shownThread(mixed, false)?.replyCount, 2);
	assert.equal(shownThread(acting, false), undefined);
	assert.equal(shownThread(undefined, true), undefined);
});

// @covers bot-message-log: Reply bar shows a thread's actions
test('actions count towards what this device has read, not what it acknowledges', () => {
	const roots = [
		{ sequence: 3, thread: { ...acting, actions: { count: 1, lastAt: 0, lastSequence: 90 } } },
		{ sequence: 22, thread: acting },
	];
	assert.equal(observedThrough(roots), 22);
	assert.equal(actionsThrough(roots, 20), 30);
	assert.equal(actionsThrough(roots), 90);
	assert.equal(actionsThrough([{ sequence: 5 }]), 0);
});

test('observed sequence covers roots and their latest replies', () => {
	assert.equal(observedThrough([]), undefined);
	assert.equal(
		observedThrough([
			{ sequence: 3 },
			{ sequence: 5, thread: { ...summary(7), lastReplySequence: 12 } },
			{ sequence: 9 },
		]),
		12,
	);
});

test('roots loaded by scrolling back do not count their newer replies', () => {
	const messages = [
		{ sequence: 3, thread: { ...summary(40), lastReplySequence: 40 } },
		{ sequence: 20 },
		{ sequence: 22, thread: { ...summary(25), lastReplySequence: 25 } },
	];
	assert.equal(observedThrough(messages, 20), 25);
	assert.equal(observedThrough(messages), 40);
});

test('start failures hide behind a later started message or a dismissal', () => {
	const failed = {
		author: 'user' as const,
		dispatch: { state: 'failed' as const, executionId: null },
	};
	const started = {
		author: 'user' as const,
		dispatch: { state: 'started' as const, executionId: 'x' },
	};
	const dismissed = {
		author: 'user' as const,
		dispatch: { state: 'failed' as const, executionId: null, dismissed: true },
	};
	const bot = { author: 'bot' as const };
	assert.deepEqual(visibleStartFailures([failed, started]), []);
	assert.deepEqual(visibleStartFailures([started, failed, bot]), [failed]);
	assert.deepEqual(visibleStartFailures([dismissed]), []);
});

test('deleting a root with replies says so', () => {
	assert.equal(
		deleteLabel({ thread: summary(1) }),
		'Delete message and replies',
	);
	assert.equal(deleteLabel({}), 'Delete message');
	assert.equal(deleteLabel({ threadId: 'a'.repeat(24) }), 'Delete message');
});

test('a page skips a message deleted since it was listed but fails on other errors', async () => {
	const fail = (code: string) => Object.assign(new Error(code), { code });
	const client = {
		get: async (_bot: string, id: string) => {
			if (id === 'gone') throw fail('not_found');
			if (id === 'down') throw fail('unavailable');
			return { message: { id }, text: id, nextCursor: null } as never;
		},
	};
	const got = await fullMessages(client, 'b', ['a', 'gone', 'c']);
	assert.deepEqual(
		got.map((m) => m.id),
		['a', 'c'],
	);
	await assert.rejects(fullMessages(client, 'b', ['a', 'down']), /unavailable/);
});

test('not found is read from the code or, across the bridge, the refusal text', async () => {
	const { isNotFound } = await import('./threadModel.ts');
	assert.equal(isNotFound({ code: 'not_found' }), true);
	assert.equal(isNotFound(new Error('Message not found')), true);
	assert.equal(
		isNotFound(new Error('Error invoking remote method: Thread not found')),
		true,
	);
	assert.equal(isNotFound(new Error('Attachment not found')), false);
	assert.equal(isNotFound(new Error('disconnected')), false);
	assert.equal(isNotFound(undefined), false);
});

// @covers bot-message-log: Reply bar shows each replier
test("reply faces show each bot that replied, not only the log's bot", () => {
	const own = 'own000000000';
	const faces = (authors: ('user' | 'bot')[], replyBots?: string[]) =>
		replyFaces({ authors, replyBots }, own);
	assert.deepEqual(faces(['bot'], ['guest1']), [
		{ kind: 'bot', botId: 'guest1' },
	]);
	assert.deepEqual(faces(['bot'], [own]), [{ kind: 'bot', botId: own }]);
	assert.deepEqual(faces(['user', 'bot'], ['guest1', own]), [
		{ kind: 'user' },
		{ kind: 'bot', botId: 'guest1' },
		{ kind: 'bot', botId: own },
	]);
	assert.deepEqual(faces(['bot', 'user'], ['a', 'b', 'c', 'd']).length, 4);
	assert.deepEqual(faces(['bot', 'user'], ['a']).at(-1), { kind: 'user' });
	assert.deepEqual(faces(['user']), [{ kind: 'user' }]);
	assert.deepEqual(
		faces(['bot']),
		[{ kind: 'bot', botId: own }],
		'older server',
	);
});
