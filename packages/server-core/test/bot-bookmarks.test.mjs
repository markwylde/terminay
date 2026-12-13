import assert from 'node:assert/strict';
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BotBookmarksClient,
	TerminayClient,
	TerminayClientFacade,
} from '@terminay/client-core';
import {
	BOT_BOOKMARK_EVENT,
	FEATURE_CAPABILITIES,
	BOT_BOOKMARK_OPERATIONS as op,
} from '@terminay/protocol';
import { createInMemoryTransportPair } from '@terminay/protocol-conformance';
import { createBotBookmarkOperations } from '../dist/botService/bookmarkProtocol.js';
import { BotMessageStore } from '../dist/botService/messages.js';
import { capabilityOf, createServerCoreComposition } from '../dist/index.js';
import { runtime } from './fixtures/bot-test-runtime.mjs';

const bot = 'abc123def456';
const exec = 'a'.repeat(24);
function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-bookmarks-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	let clock = 1000;
	const store = new BotMessageStore(root, () => ++clock);
	const fired = [];
	store.on('bookmarks', (id) => fired.push(id));
	return { root, store, fired, now: () => clock };
}

// @covers bot-bookmarks: Bookmark names
test('a message can be bookmarked, renamed, unnamed and removed', (t) => {
	const { store, fired } = setup(t);
	const post = store.post(bot, 'bot', 'Build failed on arm64', exec, 'p1');
	const made = store.setBookmark(bot, post.id, '  Cache\nbug ');
	assert.equal(made.name, 'Cache bug');
	assert.equal(made.excerpt, 'Build failed on arm64');
	assert.equal(made.author, 'bot');
	assert.equal(made.thread, false);
	assert.equal(made.createdAt, made.updatedAt);
	assert.equal(fired.length, 1);
	const renamed = store.setBookmark(bot, post.id, 'Arm cache');
	assert.equal(renamed.name, 'Arm cache');
	assert.equal(renamed.createdAt, made.createdAt);
	assert.ok(renamed.updatedAt > made.updatedAt);
	// Setting the same name again changes nothing and announces nothing.
	store.setBookmark(bot, post.id, 'Arm cache');
	assert.equal(fired.length, 2);
	assert.equal(store.setBookmark(bot, post.id, '').name, '');
	assert.equal(store.bookmarks(bot).length, 1);
	store.removeBookmark(bot, post.id);
	assert.deepEqual(store.bookmarks(bot), []);
	// Removing a bookmark that does not exist is not an error.
	store.removeBookmark(bot, post.id);
});

// @covers bot-bookmarks: Bookmarks stay behind bot authority
test('a bookmark change records no runtime event and bumps no sequence', (t) => {
	const { store } = setup(t);
	const post = store.post(bot, 'user', 'Hello', null, 'p1');
	const sequence = store.sequence(bot);
	const cursor = store.eventCursor(bot);
	let changed = 0;
	store.on('changed', () => changed++);
	store.setBookmark(bot, post.id, 'Hi');
	store.removeBookmark(bot, post.id);
	assert.equal(store.sequence(bot), sequence);
	assert.equal(store.events(bot, cursor).items.length, 0);
	assert.equal(changed, 0);
});

// @covers bot-bookmarks: Bookmarks are kept by the server
// @covers bot-bookmarks: What can be bookmarked
test('bookmarks refuse action entries, missing messages, long names and a 501st', (t) => {
	const { store } = setup(t);
	assert.throws(
		() => store.setBookmark(bot, 'b'.repeat(24), ''),
		(e) => e.code === 'not_found',
	);
	const action = store.recordActivity(bot, exec, {
		tool: 'open_terminal',
		outcome: 'done',
		text: 'Opened a terminal',
	});
	assert.throws(
		() => store.setBookmark(bot, action.id, ''),
		(e) => e.code === 'validation',
	);
	const post = store.post(bot, 'user', 'Hello', null, 'p1');
	assert.throws(
		() => store.setBookmark(bot, post.id, 'x'.repeat(81)),
		/at most 80/,
	);
	store.setBookmark(bot, post.id, 'x'.repeat(80));
	for (let i = 1; i < 500; i++) {
		const m = store.post(bot, 'user', `m${i}`, null, `k${i}`);
		store.setBookmark(bot, m.id, '');
	}
	const extra = store.post(bot, 'user', 'one more', null, 'extra');
	assert.throws(
		() => store.setBookmark(bot, extra.id, ''),
		(e) => e.code === 'resource' && /500 bookmarks/.test(e.message),
	);
	// Renaming one of the 500 still works.
	assert.equal(store.setBookmark(bot, post.id, 'Renamed').name, 'Renamed');
});

// @covers bot-bookmarks: Bookmarks are kept by the server
test('bookmarks survive a restart', (t) => {
	const { root, store } = setup(t);
	const post = store.post(bot, 'user', 'Keep me', null, 'p1');
	store.setBookmark(bot, post.id, 'Kept');
	const restored = new BotMessageStore(root);
	assert.deepEqual(
		restored.bookmarks(bot).map((b) => [b.messageId, b.name]),
		[[post.id, 'Kept']],
	);
});

// @covers bot-bookmarks: What removes a bookmark
test('deleting a message, a thread root, clearing and removing the bot remove bookmarks', (t) => {
	const { root, store, fired } = setup(t);
	const a = store.post(bot, 'user', 'A', null, 'a');
	const b = store.post(bot, 'user', 'B', null, 'b');
	const reply = store.post(bot, 'bot', 'Reply', exec, 'r', [], [], b.id);
	store.setBookmark(bot, a.id, '');
	store.setBookmark(bot, reply.id, 'In thread');
	assert.equal(store.bookmarks(bot).length, 2);
	let count = fired.length;
	store.edit(bot, a.id, 1, null);
	assert.deepEqual(
		store.bookmarks(bot).map((x) => x.messageId),
		[reply.id],
	);
	assert.equal(fired.length, count + 1);
	count = fired.length;
	// Deleting the root deletes its replies, and their bookmarks.
	store.edit(bot, b.id, store.get(bot, b.id).revision, null);
	assert.deepEqual(store.bookmarks(bot), []);
	assert.equal(fired.length, count + 1);
	const c = store.post(bot, 'user', 'C', null, 'c');
	store.setBookmark(bot, c.id, '');
	store.clear(bot);
	assert.deepEqual(store.bookmarks(bot), []);
	const saved = JSON.parse(readFileSync(join(root, bot, 'messages.json')));
	assert.deepEqual(saved.bookmarks, []);
	const d = store.post(bot, 'user', 'D', null, 'd');
	store.setBookmark(bot, d.id, '');
	count = fired.length;
	store.removeBot(bot);
	assert.equal(fired.length, count + 1);
	assert.deepEqual(new BotMessageStore(root).bookmarks(bot), []);
});

// @covers bot-bookmarks: Thread bookmarks
test('a list shows edits and thread changes live, and unrelated posts announce nothing', (t) => {
	const { store, fired } = setup(t);
	const root = store.post(bot, 'user', 'Root', null, 'root');
	store.setBookmark(bot, root.id, '');
	let count = fired.length;
	store.edit(bot, root.id, 1, 'Root, edited');
	assert.equal(store.bookmarks(bot)[0].excerpt, 'Root, edited');
	assert.equal(fired.length, ++count);
	const reply = store.post(
		bot,
		'bot',
		'First reply',
		exec,
		'r1',
		[],
		[],
		root.id,
	);
	assert.equal(store.bookmarks(bot)[0].thread, true);
	assert.equal(fired.length, ++count);
	store.post(bot, 'bot', 'Second reply', exec, 'r2', [], [], root.id);
	store.post(bot, 'user', 'Unrelated', null, 'u1');
	assert.equal(fired.length, count);
	store.edit(bot, reply.id, 1, null);
	assert.equal(store.bookmarks(bot)[0].thread, true);
	const second = store
		.list(bot, { threadId: root.id })
		.items.find((m) => m.excerpt.includes('Second'));
	store.edit(bot, second.id, second.revision, null);
	assert.equal(store.bookmarks(bot)[0].thread, false);
	assert.equal(fired.length, count + 1);
});

// @covers bot-bookmarks: Bookmark excerpts and titles
test('excerpts are one line, cut at 140 code points, and name attachments', (t) => {
	const { store } = setup(t);
	const long = store.post(bot, 'user', `${'x'.repeat(300)}\n\nmore`, null, 'l');
	store.setBookmark(bot, long.id, '');
	const excerpt = store.bookmarks(bot)[0].excerpt;
	assert.equal([...excerpt].length, 140);
	assert.ok(excerpt.endsWith('…'));
	const png = Buffer.from('89504e470d0a1a0a', 'hex');
	const image = store.putAttachment(bot, 'screen.png', png);
	const only = store.post(bot, 'bot', '', exec, 'img', [image]);
	store.setBookmark(bot, only.id, '');
	assert.equal(
		store.bookmarks(bot).find((b) => b.messageId === only.id).excerpt,
		'Sent an image',
	);
});

// @covers bot-bookmarks: What can be bookmarked
test('a guest bot post names its author', (t) => {
	const { store } = setup(t);
	const guest = 'owl000000001';
	const post = store.post(bot, 'bot', 'Hoot', exec, 'g', [], [], undefined, {
		authorBotId: guest,
	});
	store.setBookmark(bot, post.id, '');
	assert.equal(store.bookmarks(bot)[0].authorBotId, guest);
});

test('a bookmark whose message is gone is pruned on load', (t) => {
	const { root, store } = setup(t);
	const keep = store.post(bot, 'user', 'Keep', null, 'k');
	store.setBookmark(bot, keep.id, '');
	const file = join(root, bot, 'messages.json');
	const state = JSON.parse(readFileSync(file));
	state.bookmarks.push({
		messageId: 'c'.repeat(24),
		name: 'Stale',
		createdAt: 1,
		updatedAt: 1,
	});
	writeFileSync(file, JSON.stringify(state));
	const restored = new BotMessageStore(root);
	assert.deepEqual(
		restored.bookmarks(bot).map((b) => b.messageId),
		[keep.id],
	);
	assert.equal(JSON.parse(readFileSync(file)).bookmarks.length, 1);
});

test('the list across bots skips bots without state and never creates it', (t) => {
	const { root, store } = setup(t);
	const other = 'abc123def457';
	const silent = 'abc123def458';
	const a = store.post(bot, 'user', 'A', null, 'a');
	const b = store.post(other, 'user', 'B', null, 'b');
	store.setBookmark(bot, a.id, '');
	store.setBookmark(other, b.id, '');
	const fresh = new BotMessageStore(root);
	const list = fresh.allBookmarks([bot, other, silent]);
	assert.deepEqual(
		list.items.map((x) => x.botId),
		[other, bot],
	);
	assert.equal(list.truncated, false);
	assert.equal(existsSync(join(root, silent)), false);
});

const context = {
	connectionId: 'connection',
	clientId: 'client',
	authScope: 'write',
	signal: new AbortController().signal,
};
async function service(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-bookmarks-svc-'));
	const r = await runtime(root);
	const saved = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	t.after(async () => {
		await r.service.shutdown();
		rmSync(root, { recursive: true, force: true });
	});
	return { ...r, bot: saved };
}

// @covers bot-bookmarks: Bookmarks stay behind bot authority
test('bookmark operations are held to bot authority', async (t) => {
	const r = await service(t);
	const post = r.service.messages.post(r.bot.id, 'user', 'Hi', null, 'k');
	const registry = createBotBookmarkOperations(r.service);
	for (const auth of [
		{ authScope: 'read' },
		{ claims: { projectId: 'p' } },
		{ claims: { botExecutionId: 'e' } },
		{ claims: { mcp: true } },
		{ clientId: 'system:mcp' },
	])
		for (const [operation, handler] of Object.entries({
			...registry.queries,
			...registry.commands,
		}))
			await assert.rejects(
				async () =>
					handler({
						envelope: {
							operation,
							payload: { botId: r.bot.id, messageId: post.id, name: '' },
						},
						context: { ...context, ...auth },
					}),
				(e) => e.code === 'forbidden',
				operation,
			);
	await assert.rejects(
		registry.commands[op.set]({
			envelope: { payload: { botId: 'zzzzzzzzzzzz', messageId: post.id } },
			context,
		}),
		(e) => e.code === 'not_found',
	);
	for (const value of Object.values(op))
		assert.equal(capabilityOf(value), FEATURE_CAPABILITIES.botBookmarks);
});

function compose(bots) {
	return createServerCoreComposition({
		serverId: 'bookmarks-test',
		serverVersion: 'test',
		capabilities: [],
		bots,
		ptyFactory: {
			spawn() {
				return {
					pid: 1,
					write() {},
					resize() {},
					kill() {},
					onData: () => () => {},
					onExit: () => () => {},
				};
			},
		},
		allowUnresolvedTestSessions: true,
	});
}

// @covers bot-bookmarks: Bookmarks are kept by the server
test('a remote client lists, sets and removes bookmarks and hears each change', async (t) => {
	const r = await service(t);
	// The test runtime registers no extra bot operations; add these as the
	// server's bot composition does.
	r.service.additionalOperations = () => createBotBookmarkOperations(r.service);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const pair = createInMemoryTransportPair();
	const connection = composition.core.accept(pair.server, {
		authenticatedClient: { clientId: 'remote', authScope: 'write' },
	});
	const task = connection.start();
	const client = new TerminayClient({
		transport: pair.client,
		clientId: 'remote-client',
	});
	await pair.open();
	const hello = await client.connect();
	t.after(async () => {
		await client.close();
		await task;
	});
	assert.ok(hello.capabilities.includes(FEATURE_CAPABILITIES.botBookmarks));
	const bookmarks = new BotBookmarksClient(new TerminayClientFacade(client));
	const heard = [];
	const stop = bookmarks.watch((botId) => heard.push(botId));
	t.after(stop);
	const post = r.service.messages.post(
		r.bot.id,
		'bot',
		'Deploy',
		'a'.repeat(24),
		'k',
	);
	// Let the subscription settle before the first change.
	await new Promise((resolve) => setTimeout(resolve, 50));
	const made = await bookmarks.set(r.bot.id, post.id, 'Deploy notes');
	assert.equal(made?.name, 'Deploy notes');
	const all = await bookmarks.list();
	assert.deepEqual(
		all.items.map((b) => [b.botId, b.messageId, b.name]),
		[[r.bot.id, post.id, 'Deploy notes']],
	);
	assert.equal((await bookmarks.list(r.bot.id)).items.length, 1);
	await bookmarks.remove(r.bot.id, post.id);
	assert.deepEqual((await bookmarks.list()).items, []);
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.ok(heard.filter((id) => id === r.bot.id).length >= 2, `${heard}`);
	assert.equal(BOT_BOOKMARK_EVENT, 'bots.bookmarks.changed');
});

test('a malformed stored bookmark is dropped, and the chat still loads', (t) => {
	const { root, store } = setup(t);
	const keep = store.post(bot, 'user', 'Keep', null, 'k');
	store.setBookmark(bot, keep.id, 'Kept');
	const file = join(root, bot, 'messages.json');
	const state = JSON.parse(readFileSync(file));
	state.bookmarks.push({ messageId: keep.id, name: 'Trailing ', createdAt: 1, updatedAt: 1 });
	state.bookmarks.push({ messageId: 7 });
	writeFileSync(file, JSON.stringify(state));
	const restored = new BotMessageStore(root);
	assert.deepEqual(
		restored.bookmarks(bot).map((b) => [b.messageId, b.name]),
		[[keep.id, 'Kept']],
	);
	assert.equal(restored.list(bot).items.length, 1);
});

test('bookmarking or unbookmarking for a bot with no messages creates no log', (t) => {
	const { root, store } = setup(t);
	const silent = 'silent000001';
	assert.throws(() => store.setBookmark(silent, 'd'.repeat(24), ''), /Message not found/);
	store.removeBookmark(silent, 'd'.repeat(24));
	assert.equal(existsSync(join(root, silent, 'messages.json')), false);
	// A name holding a NUL is invalid, not too long.
	const post = store.post(bot, 'user', 'Hi', null, 'p');
	assert.throws(() => store.setBookmark(bot, post.id, 'a\0b'), /Invalid bookmark name/);
});
