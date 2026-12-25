import assert from 'node:assert/strict';
import test from 'node:test';
import {
	highestSequence,
	needsSignIn,
	type Outbox,
	outboxAdd,
	outboxDiscard,
	outboxFail,
	outboxForget,
	outboxNext,
	outboxRetry,
	outboxSeen,
	outboxShown,
	outboxStart,
	outboxSucceed,
} from './outboxModel.ts';

const send = (outbox: Outbox, key: string, text: string, threadId?: string) =>
	outboxAdd(outbox, {
		key,
		text,
		files: [],
		sentAt: 0,
		...(threadId ? { threadId } : {}),
	});
const user = (id: string, sequence: number, threadId?: string) => ({
	id,
	sequence,
	author: 'user' as const,
	...(threadId ? { threadId } : {}),
});

test('messages are posted one at a time, in the order sent', () => {
	let box = send(send([], 'a', 'first'), 'b', 'second');
	assert.equal(outboxNext(box)?.key, 'a');
	box = outboxStart(box, 'a', 10);
	assert.equal(outboxNext(box), undefined);
	box = outboxSucceed(box, 'a');
	assert.equal(outboxNext(box)?.key, 'b');
	assert.deepEqual(
		box.map((e) => e.text),
		['second'],
	);
});

test('each message keeps its own text and key', () => {
	const box = send(send([], 'a', 'first'), 'b', 'second');
	assert.deepEqual(
		box.map((e) => [e.key, e.text]),
		[
			['a', 'first'],
			['b', 'second'],
		],
	);
});

test('a failed message does not hold up the ones behind it', () => {
	let box = send(send([], 'a', 'first'), 'b', 'second');
	box = outboxFail(outboxStart(box, 'a', 1), 'a', 'Unreachable');
	assert.equal(box[0]?.state, 'failed');
	assert.equal(box[0]?.error, 'Unreachable');
	assert.equal(outboxNext(box)?.key, 'b');
});

test('Retry puts a failed message behind those waiting, with its key', () => {
	let box = send(send([], 'a', 'first'), 'b', 'second');
	box = outboxFail(outboxStart(box, 'a', 1), 'a', 'Unreachable');
	box = outboxRetry(box, 'a');
	assert.deepEqual(
		box.map((e) => [e.key, e.state]),
		[
			['b', 'waiting'],
			['a', 'waiting'],
		],
	);
	assert.equal(box[1]?.error, undefined);
	assert.equal(box[1]?.postKey, 'a');
	// Only a failed message can be retried.
	assert.equal(outboxRetry(box, 'b'), box);
});

test('Discard removes only a failed message', () => {
	let box = send(send([], 'a', 'first'), 'b', 'second');
	box = outboxStart(box, 'a', 1);
	assert.equal(outboxDiscard(box, 'a').length, 2);
	box = outboxFail(box, 'a', 'x');
	assert.deepEqual(
		outboxDiscard(box, 'a').map((e) => e.key),
		['b'],
	);
});

// @covers bot-message-log: A sent message shows once
test('a stored message seen before the answer hides its sending row', () => {
	let box = outboxStart(send([], 'a', 'first'), 'a', 5);
	// Older user messages, bot messages and other places do not match.
	const unchanged = outboxSeen(box, [
		user('old', 5),
		{ id: 'bot', sequence: 6, author: 'bot' },
		user('reply', 7, 'root'),
	]);
	assert.equal(unchanged, box);
	box = outboxSeen(box, [user('old', 5), user('m8', 8), user('m9', 9)]);
	assert.equal(box[0]?.storedId, 'm8');
	assert.deepEqual(outboxShown(box, undefined), []);
});

test('a reply is matched only in its own thread', () => {
	let box = outboxStart(send([], 'a', 'one', 'root'), 'a', 5);
	box = outboxSeen(box, [user('top', 6), user('reply', 7, 'root')]);
	assert.equal(box[0]?.storedId, 'reply');
});

test('only the message being sent is matched, and only once', () => {
	let box = send(send([], 'a', 'first'), 'b', 'second');
	box = outboxStart(box, 'a', 5);
	box = outboxSeen(box, [user('m6', 6)]);
	const again = outboxSeen(box, [user('m6', 6), user('m7', 7)]);
	assert.equal(again, box);
	assert.equal(box[1]?.storedId, undefined);
});

test('a failure whose uploads must be made again renews the post key', () => {
	let box = outboxStart(send([], 'a', 'first'), 'a', 5);
	box = outboxFail(box, 'a', 'Upload no longer available', 'fresh');
	assert.equal(box[0]?.postKey, 'fresh');
	assert.equal(box[0]?.key, 'a');
});

test('a failure after a stored copy was matched still shows as not sent', () => {
	let box = outboxStart(send([], 'a', 'first'), 'a', 5);
	box = outboxSeen(box, [user('m6', 6)]);
	box = outboxFail(box, 'a', 'Answer lost');
	assert.equal(box[0]?.state, 'failed');
	assert.equal(box[0]?.storedId, undefined);
	assert.deepEqual(
		outboxShown(box, undefined).map((e) => e.key),
		['a'],
	);
});

test('a message a banner action posted is never matched', () => {
	const box = outboxStart(send([], 'a', 'first'), 'a', 5);
	assert.equal(
		outboxSeen(box, [{ ...user('banner', 6), origin: { kind: 'banner' } }]),
		box,
	);
});

test('clearing the chat forgets every message; one being posted leaves when answered', () => {
	let box = send(
		send(send([], 'a', 'first'), 'b', 'reply', 'root'),
		'c',
		'third',
	);
	box = outboxStart(box, 'a', 1);
	box = outboxForget(box, undefined, 0);
	assert.deepEqual(
		box.map((e) => e.key),
		['a'],
	);
	assert.deepEqual(outboxShown(box, undefined), []);
	assert.equal(outboxNext(box), undefined);
	assert.deepEqual(outboxFail(box, 'a', 'Gone'), []);
});

// @covers bot-message-log: Unsent messages follow the log
test('a deleted root forgets only its thread', () => {
	let box = send(send([], 'a', 'top'), 'b', 'reply', 'root');
	box = outboxForget(box, 'root', 0);
	assert.deepEqual(
		box.map((e) => e.key),
		['a'],
	);
	assert.equal(outboxForget(box, 'other', 0), box);
});

test('a place shows its own entries, in the order sent', () => {
	const box = send(
		send(send([], 'a', 'top'), 'b', 'reply', 'root'),
		'c',
		'top 2',
	);
	assert.deepEqual(
		outboxShown(box, undefined).map((e) => e.key),
		['a', 'c'],
	);
	assert.deepEqual(
		outboxShown(box, 'root').map((e) => e.key),
		['b'],
	);
});

test('the highest sequence counts the replies of each root', () => {
	assert.equal(
		highestSequence([
			{ ...user('a', 3), thread: { lastReplySequence: 12 } },
			user('b', 7),
		]),
		12,
	);
	assert.equal(highestSequence([], 4), 4);
});

test('a refusal names sign-in', () => {
	assert.equal(needsSignIn('This bot is not signed in.'), true);
	assert.equal(
		needsSignIn(
			'This bot has no model chosen. Choose one under Configure › Agent › Sign-in.',
		),
		true,
	);
	assert.equal(needsSignIn('Unreachable'), false);
	assert.equal(needsSignIn(undefined), false);
});

test('a message sent after the clear is kept', () => {
	let box = outboxAdd([], { key: 'old', text: 'old', files: [], sentAt: 10 });
	box = outboxAdd(box, { key: 'new', text: 'new', files: [], sentAt: 30 });
	box = outboxForget(box, undefined, 20);
	assert.deepEqual(
		box.map((e) => e.key),
		['new'],
	);
	// A second report of the same clear changes nothing.
	assert.equal(outboxForget(box, undefined, 20), box);
});

test('a post begun before its place loaded matches no stored copy', () => {
	const box = outboxStart(send([], 'a', 'first'), 'a', undefined);
	assert.equal(outboxSeen(box, [user('m40', 40)]), box);
});
