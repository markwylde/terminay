import assert from 'node:assert/strict';
import {
	mkdtempSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BOT_RUNNER_LIMIT,
	BOT_TRANSCRIPT_LIMIT,
	BotSessionStore,
	parseBotSessionRecord,
} from '../dist/botService/index.js';
import { botId, fakeClock } from './fixtures/bot-driver.mjs';
export const snapshot = {
	agentId: 'fake.agent',
	modelId: null,
	signIn: { kind: 'none' },
	approvalMode: 'autonomous',
	instructions: '',
	context: '',
};
const unstamped = ({ receivedAt: _, ...rest }) => rest;
/** Sessions written straight to disk, as an earlier server version left
 * them: the next store builds its index from the directories. */
function forgetIndex(root) {
	for (const suffix of ['', '-wal', '-shm'])
		rmSync(join(root, `index.sqlite${suffix}`), { force: true });
}
function setup(t, now) {
	const root = mkdtempSync(join(tmpdir(), 'bots-sessions-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const clock = fakeClock();
	return { root, clock, store: new BotSessionStore(root, clock, now) };
}
test('a stored session holding the old turn limit still loads, without it', (t) => {
	const { root, store } = setup(t);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	const path = join(root, s.id, 'session.json');
	const stored = JSON.parse(readFileSync(path, 'utf8'));
	stored.snapshot.maxTurnMs = 1_800_000;
	writeFileSync(path, JSON.stringify(stored));
	const loaded = new BotSessionStore(root).get(s.id);
	assert.equal(loaded.id, s.id);
	assert.equal('maxTurnMs' in loaded.snapshot, false);
});
test("a host's closing turn is stored and read back, and a damaged one is refused", (t) => {
	const { root, store } = setup(t);
	const origin = {
		kind: 'mention-replies',
		messageId: 'a'.repeat(24),
		threadId: 'b'.repeat(24),
	};
	const s = store.create(botId, origin, snapshot);
	assert.deepEqual(new BotSessionStore(root).get(s.id).origin, origin);
	const stored = JSON.parse(
		readFileSync(join(root, s.id, 'session.json'), 'utf8'),
	);
	assert.throws(
		() =>
			parseBotSessionRecord({ ...stored, origin: { ...origin, threadId: 1 } }),
		/invalid mention replies origin/,
	);
});
// @covers terminay-bots: Session storage bounds and redaction
test('5.5 uncounted segment from a crash is preserved; only committed updates recover', (t) => {
	const { root, store } = setup(t);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	store.append(s.id, { text: 'committed' });
	store.patch(s.id, { state: 'running' });
	store.append(s.id, { text: 'not committed' });
	writeFileSync(
		join(root, s.id, 'segment-1.json'),
		JSON.stringify([{ text: 'crashed before metadata' }]),
	);
	const recovered = new BotSessionStore(root);
	assert.deepEqual(recovered.get(s.id).updates.map(unstamped), [
		{ text: 'committed' },
	]);
	assert.equal(recovered.get(s.id).recoveryMayHaveLostUpdates, true);
	assert.ok(
		readdirSync(join(root, s.id)).some((n) =>
			n.startsWith('segment-1.json.corrupt-'),
		),
	);
});
// @covers terminay-bots: Session storage bounds and redaction
test('5.5 damping deadline, 256 updates, permission/status and turn boundaries commit without repeating timers', (t) => {
	const { root, clock, store } = setup(t);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	store.append(s.id, { text: 'one' });
	clock.tick(1999);
	assert.equal(
		JSON.parse(readFileSync(join(root, s.id, 'session.json'))).segments,
		0,
	);
	store.append(s.id, { text: 'two' });
	assert.equal(clock.timers.size, 1);
	clock.tick(1);
	assert.equal(
		JSON.parse(readFileSync(join(root, s.id, 'session.json'))).segments,
		1,
	);
	assert.equal(clock.timers.size, 0);
	for (let n = 0; n < 256; n++) store.append(s.id, { n });
	assert.equal(store.get(s.id).segments, 2);
	assert.equal(clock.timers.size, 0);
	store.append(s.id, { text: 'permission' });
	store.patch(s.id, {
		state: 'needs-you',
		permission: { id: 'p', options: [], toolCall: null },
	});
	assert.equal(store.get(s.id).segments, 3);
	store.append(s.id, { text: 'turn ended' });
	store.commit(s.id);
	assert.equal(new BotSessionStore(root).get(s.id).segments, 4);
});
test('5.5 transcript never exceeds 8 MiB and runner retains at most its last 256 KiB', (t) => {
	const { store } = setup(t);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	for (let n = 0; n < 300; n++) store.append(s.id, { text: 'x'.repeat(32768) });
	store.runner(s.id, `prefix${'x'.repeat(BOT_RUNNER_LIMIT)}`);
	store.commit(s.id);
	const r = store.get(s.id);
	assert.ok(r.transcriptBytes <= BOT_TRANSCRIPT_LIMIT);
	assert.equal(r.truncated, true);
	assert.deepEqual(unstamped(r.updates.at(-1)), { kind: 'truncated' });
	assert.equal(typeof r.updates.at(-1).receivedAt, 'number');
	assert.equal(Buffer.byteLength(r.runnerOutput), BOT_RUNNER_LIMIT);
	assert.ok(!r.runnerOutput.includes('prefix'));
});
test('5.5 retention keeps newest 200 or all from last 30 days, whichever is more', (t) => {
	let now = 0;
	const { root, store: initial } = setup(t, () => now);
	// Derive the on-disk fixture from a real completed session, then load it
	// normally. Retention exercises real removal without 404 setup fsyncs.
	const seed = initial.create(botId, { kind: 'chat' }, snapshot);
	initial.patch(seed.id, { open: false, state: 'completed', endedAt: now });
	const record = JSON.parse(readFileSync(join(root, seed.id, 'session.json'), 'utf8'));
	rmSync(join(root, seed.id), { recursive: true });
	const ids = [];
	for (let n = 0; n < 202; n++) {
		const id = n.toString(16).padStart(24, '0');
		mkdirSync(join(root, id));
		writeFileSync(join(root, id, 'session.json'), JSON.stringify({
			...record, id, startedAt: n, endedAt: n,
		}));
		ids.push(id);
	}
	now = 202;
	forgetIndex(root);
	const store = new BotSessionStore(root, undefined, () => now);
	assert.equal([...store.each(botId)].length, 202, 'recent sessions exceed the 200-session floor');
	store.retain(botId);
	assert.equal([...store.each(botId)].length, 202, 'all sessions from the last 30 days survive');
	now = 31 * 24 * 60 * 60_000;
	const fresh = store.create(botId, { kind: 'chat' }, snapshot);
	store.patch(fresh.id, { open: false, state: 'completed' });
	store.retain(botId);
	assert.equal([...store.each(botId)].length, 200);
	for (const id of ids.slice(0, 3)) assert.throws(() => store.get(id));
	assert.deepEqual(new Set([...store.each(botId)].map((record) => record.id)), new Set([...ids.slice(3), fresh.id]));
	assert.ok(store.get(fresh.id));
	assert.equal([...new BotSessionStore(root).each(botId)].length, 200);
});

test('opaque trigger attachment metadata survives session persistence', (t) => {
	const { root, store } = setup(t);
	const session = store.create(botId, { kind: 'chat' }, snapshot);
	const attachments = [
		{
			id: 'a'.repeat(24),
			name: 'logs.zip',
			mime: 'application/octet-stream',
			size: 3 * 1024 * 1024,
		},
	];
	store.patch(session.id, {
		runtime: {
			revision: 1,
			order: 0,
			epoch: 'b'.repeat(32),
			revoked: false,
			triggerMessageId: null,
			supersededBy: null,
			inbox: [],
			keys: {},
			triggerAttachments: attachments,
		},
	});
	store.commit(session.id);
	assert.deepEqual(
		new BotSessionStore(root).get(session.id).runtime.triggerAttachments,
		attachments,
	);
});

// @covers terminay-bots: Session transcript entries record when they happened
test('every stored object update carries the server admission time, overriding the agent', (t) => {
	let time = 1_764_000_000_000;
	const { root, store } = setup(t, () => time);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	time += 1000;
	store.append(s.id, { kind: 'user', text: 'hi' });
	time += 1000;
	store.append(s.id, {
		sessionUpdate: 'agent_message_chunk',
		receivedAt: 1,
		content: { type: 'text', text: 'hello' },
	});
	time += 1000;
	store.append(s.id, { kind: 'permission-request', permission: {} });
	store.append(s.id, 'not an object');
	store.commit(s.id);
	const times = [1_764_000_001_000, 1_764_000_002_000, 1_764_000_003_000];
	const updates = store.get(s.id).updates;
	assert.deepEqual(
		updates.slice(0, 3).map((u) => u.receivedAt),
		times,
	);
	assert.equal(updates[3], 'not an object');
	const segment = JSON.parse(
		readFileSync(join(root, s.id, 'segment-0.json'), 'utf8'),
	);
	assert.deepEqual(
		segment.slice(0, 3).map((u) => u.receivedAt),
		times,
	);
	time += 60_000;
	const reopened = new BotSessionStore(root, undefined, () => time);
	assert.deepEqual(
		reopened
			.get(s.id)
			.updates.slice(0, 3)
			.map((u) => u.receivedAt),
		times,
	);
});
test('the truncation marker is stamped and the stamped transcript stays within its cap', (t) => {
	const { store } = setup(t, () => 1_764_000_000_000);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	for (let n = 0; n < 300; n++) store.append(s.id, { text: 'x'.repeat(32768) });
	store.commit(s.id);
	const r = store.get(s.id);
	const stored = r.updates.reduce(
		(sum, u) => sum + Buffer.byteLength(JSON.stringify(u)) + 2,
		0,
	);
	assert.equal(stored, r.transcriptBytes);
	assert.ok(r.transcriptBytes <= BOT_TRANSCRIPT_LIMIT);
	assert.deepEqual(r.updates.at(-1), {
		kind: 'truncated',
		receivedAt: 1_764_000_000_000,
	});
});
test('transcript search ignores the top-level admission time only', (t) => {
	const { store } = setup(t, () => 1_764_000_123_456);
	const s = store.create(botId, { kind: 'chat' }, snapshot);
	store.append(s.id, { kind: 'user', text: 'deploy the docs' });
	store.append(s.id, {
		sessionUpdate: 'tool_call',
		toolCallId: 't1',
		rawInput: { receivedAt: 'nested-987654' },
	});
	const found = (search) => store.page(botId, { search }, 50).sessions;
	// Active: searched in memory, uncommitted updates included.
	assert.deepEqual(found('123456'), []);
	assert.equal(found('deploy the').length, 1);
	assert.equal(found('nested-987654').length, 1);
	// Ended: searched through the index.
	store.patch(s.id, { state: 'completed', endedAt: 1_764_000_123_456 });
	assert.deepEqual(found('123456'), []);
	assert.equal(found('deploy the').length, 1);
	assert.equal(found('DEPLOY THE').length, 1);
	assert.equal(found('nested-987654').length, 1);
});

test('a remember origin and its recording marker load; malformed ones are refused', () => {
	const base = (overrides) => ({
		id: 'a'.repeat(24),
		botId,
		origin: { kind: 'remember', messageId: 'b'.repeat(24) },
		snapshot,
		state: 'completed',
		startedAt: 1,
		endedAt: 2,
		durationMs: 1,
		open: false,
		acpSessionId: null,
		canLoad: false,
		segments: 0,
		transcriptBytes: 0,
		truncated: false,
		runnerOutput: '',
		permission: null,
		permissions: [],
		queuedMessage: null,
		firing: null,
		reason: null,
		recoveryMayHaveLostUpdates: false,
		...overrides,
	});
	const marker = {
		line: '- When you start a workflow: add a trigger that checks it every 15 minutes.',
		preexisting: false,
		epoch: 'c'.repeat(32),
		step: 'marked',
		attempts: 0,
	};
	assert.deepEqual(parseBotSessionRecord(base({})).origin, {
		kind: 'remember',
		messageId: 'b'.repeat(24),
	});
	for (const step of ['marked', 'appended', 'done', 'dropped'])
		assert.equal(
			parseBotSessionRecord(base({ remember: { ...marker, step } })).remember
				.step,
			step,
		);
	// A record from before `dropped` existed: done at the last failed append
	// means dropped. A line appended after failed attempts stays done.
	const read = (m) =>
		parseBotSessionRecord(base({ remember: { ...marker, ...m } })).remember;
	assert.equal(read({ unread: true }).unread, true);
	assert.equal('unread' in read({}), false);
	assert.equal(read({ step: 'done', attempts: 3 }).step, 'dropped');
	assert.equal(read({ step: 'done', attempts: 2 }).step, 'done');
	assert.equal(
		read({ step: 'done', attempts: 3, preexisting: true }).step,
		'done',
	);
	for (const origin of [
		{ kind: 'remember' },
		{ kind: 'remember', messageId: 'not-a-message' },
		{ kind: 'remember', messageId: 'B'.repeat(24) },
		{ kind: 'remembered', messageId: 'b'.repeat(24) },
	])
		assert.throws(() => parseBotSessionRecord(base({ origin })));
	for (const bad of [
		null,
		'line',
		{ ...marker, line: '' },
		{ ...marker, line: 'two\nlines' },
		{ ...marker, line: `- When x: ${'é'.repeat(250)}` },
		{ ...marker, preexisting: 'no' },
		{ ...marker, epoch: 'short' },
		{ ...marker, step: 'appending' },
		{ ...marker, attempts: 4 },
		{ ...marker, attempts: -1 },
		{ ...marker, attempts: 1.5 },
		{ ...marker, extra: true },
		{ ...marker, unread: false },
		{ ...marker, unread: 'yes' },
	])
		assert.throws(() => parseBotSessionRecord(base({ remember: bad })));
});
/** Write ended session records straight to disk, as a restart would find them. */
function seedRecords(root, template, specs) {
	const ids = [];
	for (const [n, spec] of specs.entries()) {
		const id = `${spec.prefix}${n.toString(16).padStart(24 - spec.prefix.length, '0')}`;
		mkdirSync(join(root, id));
		writeFileSync(
			join(root, id, 'session.json'),
			JSON.stringify({
				...template,
				id,
				origin: spec.origin,
				firing: spec.origin.kind === 'chat' ? null : 'sent',
				state: 'completed',
				open: false,
				startedAt: spec.at,
				endedAt: spec.at,
			}),
		);
		ids.push(id);
	}
	forgetIndex(root);
	return ids;
}
const DAY = 24 * 60 * 60_000;
const rememberOrigin = { kind: 'remember', messageId: 'a'.repeat(24) };
// @covers terminay-bots: Session storage bounds and redaction
test('remember sessions are retained under their own bound and never crowd out chat sessions', (t) => {
	const { root, store: seeder } = setup(t);
	const seed = seeder.create(botId, { kind: 'chat' }, snapshot);
	const template = JSON.parse(readFileSync(join(root, seed.id, 'session.json'), 'utf8'));
	rmSync(join(root, seed.id), { recursive: true });
	const now = 100 * DAY;
	const old = seedRecords(
		root,
		template,
		Array.from({ length: 200 }, (_, n) => ({ prefix: 'a', origin: { kind: 'chat' }, at: now - 40 * DAY + n })),
	);
	const recent = seedRecords(
		root,
		template,
		Array.from({ length: 300 }, (_, n) => ({ prefix: 'b', origin: { kind: 'chat' }, at: now - 3_600_000 + n })),
	);
	const remember = seedRecords(
		root,
		template,
		Array.from({ length: 300 }, (_, n) => ({ prefix: 'c', origin: rememberOrigin, at: now - 3_600_000 + n })),
	);
	const store = new BotSessionStore(root, undefined, () => now);
	store.retain(botId);
	const kept = new Set([...store.each(botId)].map((r) => r.id));
	assert.equal(kept.size, 600);
	assert.ok(recent.every((id) => kept.has(id)), 'the 300 recent chat sessions are kept');
	assert.ok(old.every((id) => !kept.has(id)), 'the 200 old chat sessions are removed');
	assert.ok(remember.every((id) => kept.has(id)), 'all 300 remember sessions from today are kept');
});
test('when every remember session is older than 7 days the newest 50 are kept', (t) => {
	const { root, store: seeder } = setup(t);
	const seed = seeder.create(botId, { kind: 'chat' }, snapshot);
	const template = JSON.parse(readFileSync(join(root, seed.id, 'session.json'), 'utf8'));
	rmSync(join(root, seed.id), { recursive: true });
	const now = 100 * DAY;
	const ids = seedRecords(
		root,
		template,
		Array.from({ length: 60 }, (_, n) => ({ prefix: 'c', origin: rememberOrigin, at: now - 10 * DAY + n })),
	);
	const store = new BotSessionStore(root, undefined, () => now);
	store.retain(botId);
	const kept = new Set([...store.each(botId)].map((r) => r.id));
	assert.equal(kept.size, 50);
	assert.ok(ids.slice(0, 10).every((id) => !kept.has(id)), 'the 10 oldest are removed');
	assert.ok(ids.slice(10).every((id) => kept.has(id)));
});
