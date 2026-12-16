import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BotMessageStore,
	searchSnippet,
} from '../dist/botService/messages.js';

const botA = 'abc123def456',
	botB = 'abc123def457',
	exec = 'a'.repeat(24);

/** A store whose clock moves one millisecond per read, so order is known. */
function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-search-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	let now = 1_000;
	const clock = () => ++now;
	return { root, clock, store: new BotMessageStore(root, clock) };
}

// @covers bot-message-log: A message search pages newest first
test('search finds top-level messages and thread replies across every bot, newest first', (t) => {
	const { store } = setup(t);
	const rootA = store.post(botA, 'bot', 'Deployed the api', exec, 'a1');
	store.post(botA, 'user', 'Nothing here', null, 'a2');
	const reply = store.post(
		botA,
		'user',
		'Please use STAGING first',
		null,
		'a3',
		[],
		[],
		rootA.id,
	);
	const inB = store.post(botB, 'bot', 'staging is green', exec, 'b1');
	const page = store.searchAll([botA, botB], { search: '  staging ' });
	assert.deepEqual(
		page.items.map((item) => [item.botId, item.messageId, item.threadId]),
		[
			[botB, inB.id, undefined],
			[botA, reply.id, rootA.id],
		],
	);
	const [, found] = page.items;
	assert.equal(found.author, 'user');
	assert.equal(
		found.snippet.slice(found.matchStart, found.matchStart + found.matchLength),
		'STAGING',
	);
	assert.equal('text' in found, false);
	assert.equal('attachments' in found, false);
	assert.equal(page.truncated, false);
	assert.equal(page.nextCursor, null);
});

// @covers bot-message-log: A message search returns posts only
test('actions, deleted messages and cleared chats are not found', (t) => {
	const { store } = setup(t);
	store.recordActivity(botA, exec, {
		text: 'Typed “secretword” into the terminal',
		tool: 'write_terminal',
		outcome: 'done',
	});
	const gone = store.post(botA, 'user', 'secretword to delete', null, 'd');
	store.edit(botA, gone.id, 1, null);
	store.post(botB, 'user', 'secretword before clear', null, 'c');
	store.clear(botB);
	assert.deepEqual(
		store.searchAll([botA, botB], { search: 'secretword' }).items,
		[],
	);
});

// @covers bot-message-log: A message search result is a bounded snippet
test('a long message gives a short snippet around the match', (t) => {
	const { store } = setup(t);
	const body = `${'a'.repeat(3000)} needle ${'b'.repeat(3000)}`;
	store.post(botA, 'bot', body, exec, 'long');
	const [item] = store.searchAll([botA], { search: 'needle' }).items;
	assert.ok(item.snippet.length <= 160);
	assert.ok(item.snippet.startsWith('…') && item.snippet.endsWith('…'));
	assert.equal(
		item.snippet.slice(item.matchStart, item.matchStart + item.matchLength),
		'needle',
	);
});

test('snippets collapse whitespace and keep the match in view', () => {
	assert.deepEqual(searchSnippet('one\n\n two   three', 'two'), {
		snippet: 'one two three',
		matchStart: 4,
		matchLength: 3,
	});
	const late = searchSnippet(`${'x'.repeat(400)}end`, 'end');
	assert.ok(late.snippet.length <= 160);
	assert.equal(
		late.snippet.slice(late.matchStart, late.matchStart + late.matchLength),
		'end',
	);
});

// @covers bot-message-log: Message search cursors hold a snapshot of one search
test('pages continue without repeats and leave out messages posted after the first page', (t) => {
	const { store } = setup(t);
	for (let i = 0; i < 30; i++)
		store.post(i % 2 ? botA : botB, 'user', `deploy ${i}`, null, `k${i}`);
	const first = store.searchAll([botA, botB], { search: 'deploy' });
	assert.equal(first.items.length, 10);
	assert.equal(first.truncated, true);
	store.post(botA, 'user', 'deploy brand new', null, 'late');
	const seen = first.items.map((item) => item.messageId);
	let cursor = first.nextCursor;
	while (cursor) {
		const next = store.searchAll([botA, botB], { search: 'deploy', cursor });
		seen.push(...next.items.map((item) => item.messageId));
		cursor = next.nextCursor;
	}
	assert.equal(seen.length, 30);
	assert.equal(new Set(seen).size, 30);
	assert.throws(
		() =>
			store.searchAll([botA, botB], {
				search: 'staging',
				cursor: first.nextCursor,
			}),
		(error) => error.code === 'conflict' && /another search/.test(error.message),
	);
	assert.throws(
		() =>
			store.searchAll([botA], {
				search: 'deploy',
				cursor: `${first.nextCursor}x`,
			}),
		/cursor/i,
	);
	assert.throws(
		() => store.searchAll([botA], { search: 'deploy', cursor: 'e30.forged' }),
		(error) => error.code === 'validation',
	);
	assert.throws(() => store.searchAll([botA], { search: '   ' }), /search/);
	assert.throws(
		() => store.searchAll([botA], { search: 'x'.repeat(257) }),
		/search/,
	);
	assert.throws(
		() => store.searchAll([botA], { search: 'x', limit: 26 }),
		/limit/,
	);
});

// @covers bot-mentions: A bot's post in another channel names its author
test("another bot's post names it as the author", (t) => {
	const { store } = setup(t);
	store.post(botA, 'bot', 'guest says hello', exec, 'g', [], [], undefined, {
		authorBotId: botB,
	});
	const [item] = store.searchAll([botA, botB], { search: 'hello' }).items;
	assert.equal(item.botId, botA);
	assert.equal(item.authorBotId, botB);
});

test('searching creates no log for a bot without one and skips a log it cannot read', (t) => {
	const { root, clock, store } = setup(t);
	const botC = 'abc123def458';
	store.post(botA, 'user', 'findme here', null, 'a');
	mkdirSync(join(root, botB), { recursive: true });
	writeFileSync(join(root, botB, 'messages.json'), '{not json');
	const fresh = new BotMessageStore(root, clock);
	const page = fresh.searchAll([botA, botB, botC], { search: 'findme' });
	assert.equal(page.items.length, 1);
	assert.equal(page.items[0].botId, botA);
	assert.equal(existsSync(join(root, botC)), false);
});

test('a character that lower-cases longer does not lose the match', () => {
	const body = `İstanbul ${'x '.repeat(400)}rollback at the end`;
	const item = searchSnippet(body, 'rollback');
	assert.ok(item.snippet.length <= 160);
	assert.equal(
		item.snippet.slice(item.matchStart, item.matchStart + item.matchLength),
		'rollback',
	);
	const first = searchSnippet('İSTANBUL deploy', 'i̇stanbul');
	assert.equal(first.snippet.slice(first.matchStart, first.matchStart + first.matchLength), 'İSTANBUL');
});

test('a highlight covers whole characters, at a lengthened end and a cut one', () => {
	const dotted = searchSnippet('hello İ', 'hello i');
	assert.equal(dotted.snippet.slice(dotted.matchStart, dotted.matchStart + dotted.matchLength), 'hello İ');
	const whole = searchSnippet('a'.repeat(160), 'a'.repeat(160));
	assert.equal(whole.matchLength, 160);
	const cut = searchSnippet(`${'a'.repeat(200)}🚀b`, `${'a'.repeat(200)}🚀`);
	const mark = cut.snippet.slice(cut.matchStart, cut.matchStart + cut.matchLength);
	assert.ok(!/[\ud800-\udbff]$/.test(mark));
	assert.ok(cut.snippet.length <= 160);
});
