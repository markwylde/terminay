import assert from 'node:assert/strict';
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BOT_SESSION_PAGE_BYTES,
	BotSessionStore,
} from '../dist/botService/index.js';
import { botId, fakeClock } from './fixtures/bot-driver.mjs';

const snapshot = {
	agentId: 'fake.agent',
	modelId: null,
	signIn: { kind: 'none' },
	approvalMode: 'autonomous',
	instructions: '',
	context: '',
};
const OTHER = 'otherbot0001';
function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bots-index-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	let time = 1_000;
	const now = () => time++;
	const open = () => new BotSessionStore(root, fakeClock(), now);
	return { root, open, store: open() };
}
const ended = (store, origin = { kind: 'chat' }, bot = botId, text) => {
	const s = store.create(bot, origin, snapshot);
	if (text) store.append(s.id, { kind: 'user', text });
	store.patch(s.id, { state: 'completed', open: false, endedAt: 1 });
	return s.id;
};
const running = (store, origin = { kind: 'chat' }) => {
	const s = store.create(botId, origin, snapshot);
	store.patch(s.id, { state: 'running' });
	return s.id;
};
/** Every page of a list, in order. */
function readAll(store, filter = {}, limit = 7) {
	const out = [];
	let cursor;
	for (;;) {
		const page = store.page(botId, filter, limit, cursor);
		out.push(...page.sessions.map((s) => s.id));
		if (page.cursor === null) return out;
		cursor = page.cursor;
	}
}

test('pages list active sessions first, then the rest, each newest first, without repeats or gaps', (t) => {
	const { store } = setup(t);
	const old = Array.from({ length: 20 }, () => ended(store));
	const active = [running(store), running(store)];
	const newer = Array.from({ length: 5 }, () => ended(store));
	ended(store, { kind: 'chat' }, OTHER);
	const ids = readAll(store);
	assert.deepEqual(ids, [
		...active.reverse(),
		...[...old, ...newer].reverse(),
	]);
	// A page never holds more than it was asked for.
	assert.equal(store.page(botId, {}, 3).sessions.length, 3);
});

test('a page holds summaries: no runner output, runtime or context, and stays within its byte bound', (t) => {
	const { store } = setup(t);
	for (let n = 0; n < 12; n++) {
		const s = store.create(botId, { kind: 'chat' }, {
			...snapshot,
			context: 'c'.repeat(200 * 1024),
		});
		store.runner(s.id, 'r'.repeat(200 * 1024));
		store.patch(s.id, {
			state: 'completed',
			// A large field a summary keeps, so the byte bound decides.
			reason: 'x'.repeat(100 * 1024),
		});
	}
	const page = store.page(botId, {}, 200);
	assert.ok(page.sessions.length > 0 && page.sessions.length < 12);
	assert.notEqual(page.cursor, null);
	assert.ok(
		Buffer.byteLength(JSON.stringify(page)) < BOT_SESSION_PAGE_BYTES + 4096,
	);
	for (const s of page.sessions) {
		assert.equal('runnerOutput' in s, false);
		assert.equal('runtime' in s, false);
		assert.equal('context' in s.snapshot, false);
	}
	assert.equal(readAll(store, {}, 200).length, 12);
});

test('filters apply to the whole history: origin, outcome, trigger, and remember only when asked', (t) => {
	const { store } = setup(t);
	const trigger = (id) => ({
		kind: 'trigger',
		triggerId: id,
		triggerName: id,
		fireTime: 1,
	});
	const a = ended(store, trigger('ta'));
	ended(store, trigger('tb'));
	const remember = ended(store, { kind: 'remember', messageId: 'a'.repeat(24) });
	const chat = ended(store);
	const live = running(store);
	assert.deepEqual(readAll(store, { triggerId: 'ta' }), [a]);
	assert.deepEqual(readAll(store, { origin: 'remember' }), [remember]);
	assert.equal(readAll(store, { hideRemember: true }).includes(remember), false);
	assert.equal(
		readAll(store, { hideRemember: true, include: remember }).includes(remember),
		true,
	);
	assert.deepEqual(readAll(store, { state: 'running' }), [live]);
	assert.equal(readAll(store, { state: 'completed' }).includes(live), false);
	assert.equal(readAll(store, { origin: 'chat' }).at(-1), chat);
	// Another bot's trigger id finds nothing here.
	assert.deepEqual(readAll(store, { triggerId: 'nope' }), []);
});

test('search finds the oldest session through the index, case-insensitively, and short text too', (t) => {
	const { store } = setup(t);
	const oldest = ended(store, undefined, botId, 'the Needle in history');
	for (let n = 0; n < 300; n++) ended(store, undefined, botId, `hay ${n}`);
	ended(store, undefined, OTHER, 'needle elsewhere');
	assert.deepEqual(readAll(store, { search: 'needle' }), [oldest]);
	assert.deepEqual(readAll(store, { search: 'NEEDLE IN' }), [oldest]);
	// One and two characters, below the trigram length.
	assert.equal(readAll(store, { search: 'Ne' }).length, 1);
	assert.equal(readAll(store, { search: 'y 29' }, 50).length, 11);
	assert.deepEqual(readAll(store, { search: 'no such text' }), []);
});

test('a running session is searched with its uncommitted updates', (t) => {
	const { store } = setup(t);
	const id = running(store);
	store.append(id, { kind: 'agent', text: 'fresh words' });
	assert.deepEqual(readAll(store, { search: 'fresh words' }), [id]);
});

test('a restart holds only unfinished sessions and reads an ended one from disk when asked', (t) => {
	const { root, store } = setup(t);
	const old = ended(store, undefined, botId, 'kept transcript');
	const live = running(store);
	store.close();
	const next = new BotSessionStore(root, fakeClock(), () => 5_000);
	const resident = next.entries;
	assert.deepEqual([...resident.keys()], [live]);
	const session = next.get(old);
	assert.equal(session.updates[0].text, 'kept transcript');
	assert.equal(session.recoveryMayHaveLostUpdates, true);
	assert.deepEqual(next.page(botId, {}, 10).sessions.map((s) => s.id), [
		live,
		old,
	]);
});

test('an ended session read back in the same run is not marked as possibly lost', (t) => {
	const { store } = setup(t);
	const first = ended(store, undefined, botId, 'mine');
	// Push it out of the cache of ended sessions.
	for (let n = 0; n < 20; n++) store.get(ended(store));
	assert.equal(store.entries.has(first), false);
	assert.equal(store.get(first).recoveryMayHaveLostUpdates, false);
	assert.equal(store.record(first).recoveryMayHaveLostUpdates, false);
});

test('a session whose files moved ahead of its row is re-indexed at the next start', (t) => {
	const { root, store } = setup(t);
	const id = running(store);
	store.append(id, { kind: 'agent', text: 'before crash' });
	store.commit(id);
	// As if the process died after the files were written: the row is stale.
	const record = JSON.parse(
		readFileSync(join(root, id, 'session.json'), 'utf8'),
	);
	writeFileSync(
		join(root, id, 'session.json'),
		JSON.stringify({ ...record, state: 'completed', open: false }),
	);
	const next = new BotSessionStore(root, fakeClock(), () => 5_000);
	assert.equal(next.page(botId, { state: 'completed' }, 10).sessions[0]?.id, id);
	assert.deepEqual(readAll(next, { search: 'before crash' }), [id]);
});

test('a new sessions directory gets an index and sets nothing aside', (t) => {
	const { root, store } = setup(t);
	ended(store);
	assert.deepEqual(
		readdirSync(root).filter((name) => name.includes('.corrupt-')),
		[],
	);
	assert.ok(existsSync(join(root, 'index.sqlite')));
});

test('a missing index is rebuilt from the directories, oldest first', (t) => {
	const { root, store } = setup(t);
	const ids = [
		ended(store, undefined, botId, 'one'),
		ended(store, undefined, botId, 'two'),
		running(store),
	];
	store.close();
	for (const name of readdirSync(root))
		if (name.startsWith('index.sqlite')) rmSync(join(root, name));
	const next = new BotSessionStore(root, fakeClock(), () => 5_000);
	assert.deepEqual(readAll(next), [ids[2], ids[1], ids[0]]);
	assert.deepEqual(readAll(next, { search: 'two' }), [ids[1]]);
});

test('a corrupt index is set aside and rebuilt', (t) => {
	const { root, store } = setup(t);
	const id = ended(store, undefined, botId, 'survives');
	store.close();
	for (const name of readdirSync(root))
		if (name.startsWith('index.sqlite')) rmSync(join(root, name));
	writeFileSync(join(root, 'index.sqlite'), 'not a database at all, '.repeat(100));
	const next = new BotSessionStore(root, fakeClock(), () => 5_000);
	assert.deepEqual(readAll(next, { search: 'survives' }), [id]);
	assert.ok(
		readdirSync(root).some((name) => name.startsWith('index.sqlite.corrupt-')),
	);
	assert.ok(existsSync(join(root, 'index.sqlite')));
});

test('removing a session or a bot removes its rows and transcript index', (t) => {
	const { store } = setup(t);
	const gone = ended(store, undefined, botId, 'remove me');
	const other = ended(store, undefined, OTHER, 'remove me');
	store.remove(gone);
	assert.deepEqual(readAll(store, { search: 'remove me' }), []);
	assert.throws(() => store.get(gone), /not found/);
	store.removeBot(OTHER);
	assert.throws(() => store.get(other), /not found/);
	assert.deepEqual(store.page(OTHER, {}, 10).sessions, []);
});

test('active, unfinished and lookups by origin reference use no whole-history list', (t) => {
	const { store } = setup(t);
	ended(store);
	const live = running(store);
	const messageId = 'b'.repeat(24);
	const chat = ended(store, { kind: 'chat', messageId });
	assert.deepEqual(store.active(botId).map((s) => s.id), [live]);
	assert.deepEqual(store.unfinished(botId).map((s) => s.id), [live]);
	assert.deepEqual(
		store.records(botId, { origin: 'chat', ref: messageId }, 1).map((s) => s.id),
		[chat],
	);
	assert.equal(store.exists(botId, { canLoad: true }), false);
});

test('a malformed cursor is refused', (t) => {
	const { store } = setup(t);
	assert.throws(() => store.page(botId, {}, 10, 'nope'), /invalid session cursor/);
});
