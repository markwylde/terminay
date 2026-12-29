import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BotBannerStore,
	bannerValues,
	fillBannerMessage,
} from '../dist/botService/banner.js';
import { BotMessageStore } from '../dist/botService/messages.js';
import {
	BOT_BANNER_NOTE,
	BOT_RUNTIME_TOOLS,
	BotExecutionRuntime,
} from '../dist/botService/runtime.js';
import { BotSessionStore } from '../dist/botService/sessions.js';
import { BotError } from '../dist/botService/store.js';
import {
	BOT_BANNER_GUIDE,
	BOT_BANNER_KIT_CLASSES,
	BOT_BANNER_KIT_CSS,
	BOT_BANNER_TOKENS,
} from '@terminay/protocol';
import {
	observeUserDispatches,
	runtime as botRuntime,
	until,
} from './fixtures/bot-test-runtime.mjs';

const bot = 'abc123def456';
const page = '<!doctype html><p>Next train 07:42</p>';
const KiB = 1024;
/** A token value Terminay injected into the bot, which nothing may store. */
const SECRET = 'sk-live-0123456789abcdef';

function stores(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-banner-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const messages = new BotMessageStore(join(root, 'messages'));
	const open = () =>
		new BotBannerStore(join(root, 'messages'), (botId, revision) =>
			messages.recordEvent(botId, 'banner.changed', botId, revision),
		);
	return { root, messages, banners: open(), open };
}
const set = (banners, revision, key, extra = {}) =>
	banners.set(bot, { content: page, summary: '<b>07:42</b>', ...extra }, revision, key);

// @covers bot-banner: A bot has at most one banner
// @covers bot-banner: The banner is stored durably
test('a banner is set, read, reloaded after a restart, and kept when chat is cleared', (t) => {
	const s = stores(t);
	assert.deepEqual(s.banners.get(bot), { banner: null, revision: 0 });
	const first = set(s.banners, 0, 'a', {
		data: { next: '07:42' },
		actions: [{ id: 'solve', label: 'Solve', message: 'Solve issue #{issue}' }],
	});
	assert.deepEqual(first, { revision: 1, contentRevision: 1 });
	const reopened = s.open().get(bot).banner;
	assert.equal(reopened.content, page);
	assert.equal(reopened.summary, '<b>07:42</b>');
	assert.deepEqual(reopened.data, { next: '07:42' });
	assert.equal(reopened.actions[0].id, 'solve');
	s.messages.clear(bot);
	assert.equal(s.open().get(bot).banner.revision, 1);
	const events = s.messages.events(bot).items;
	assert.ok(events.every((e) => e.type !== 'banner.changed'), 'clear history resets the event log');
});

test('a change records banner.changed in the message events', (t) => {
	const s = stores(t);
	const cursor = s.messages.eventCursor(bot);
	set(s.banners, 0, 'a');
	const event = s.messages.events(bot, cursor).items.find((e) => e.type === 'banner.changed');
	assert.equal(event.subjectId, bot);
	assert.equal(event.revision, 1);
});

// @covers bot-banner: A bot has at most one banner
// @covers bot-banner: Banner revisions only increase
// @covers bot-banner: Updating the banner's data and summary
test('data and summary change the revision but not the content revision', (t) => {
	const s = stores(t);
	set(s.banners, 0, 'a');
	set(s.banners, 1, 'b');
	set(s.banners, 2, 'c');
	assert.deepEqual(s.banners.data(bot, { data: { n: 1 } }, 3, 'd'), {
		revision: 4,
		contentRevision: 3,
	});
	s.banners.data(bot, { summary: 'new' }, 4, 'e');
	const b = s.banners.get(bot).banner;
	assert.equal(b.summary, 'new');
	assert.deepEqual(b.data, { n: 1 });
	assert.equal(b.contentRevision, 3);
	assert.throws(() => s.banners.data(bot, {}, 5, 'f'), (e) => e.code === 'validation');
});

// @covers bot-banner: Banner revisions only increase
test('revisions keep increasing across a clear', (t) => {
	const s = stores(t);
	for (let r = 0; r < 7; r++) set(s.banners, r, `k${r}`);
	assert.deepEqual(s.banners.clear(bot, 7, 'clear'), {
		revision: 8,
		contentRevision: 7,
		cleared: true,
	});
	assert.deepEqual(s.open().get(bot), { banner: null, revision: 8 });
	assert.equal(set(s.banners, 8, 'again').revision, 9);
});

// @covers bot-banner: Banner writes are revision-checked and idempotent
test('writes check the key first, then the revision', (t) => {
	const s = stores(t);
	const first = set(s.banners, 0, 'a');
	// A retry of a write that succeeded returns its result, though revision 0 is now stale.
	assert.deepEqual(set(s.banners, 0, 'a'), first);
	assert.equal(s.banners.get(bot).banner.revision, 1);
	// Two executions that read revision 1.
	assert.equal(s.banners.data(bot, { data: 1 }, 1, 'x').revision, 2);
	assert.throws(() => s.banners.data(bot, { data: 2 }, 1, 'y'), (e) => e.code === 'conflict');
	// A reused key with different arguments.
	assert.throws(() => s.banners.data(bot, { data: 3 }, 2, 'x'), (e) => e.code === 'conflict');
	assert.deepEqual(s.banners.get(bot).banner.data, 1);
});

// @covers bot-banner: Updating the banner's data and summary
test('data and clear need a banner', (t) => {
	const s = stores(t);
	assert.throws(() => s.banners.data(bot, { data: 1 }, 0, 'a'), (e) => e.code === 'not_found');
	assert.throws(() => s.banners.clear(bot, 0, 'b'), (e) => e.code === 'not_found');
});

// @covers bot-banner: Banner size limits
// @covers bot-banner: Declared actions
test('limits are refused and leave the banner unchanged', (t) => {
	const s = stores(t);
	set(s.banners, 0, 'a');
	const refused = (extra, key) =>
		assert.throws(() => set(s.banners, 1, key, extra), (e) => e.code === 'validation', key);
	refused({ content: 'x'.repeat(256 * KiB + 1) }, 'content');
	refused({ summary: 'x'.repeat(2 * KiB + 1) }, 'summary');
	refused({ data: 'x'.repeat(32 * KiB) }, 'data');
	refused({ actions: [{ id: 'solve now!', label: 'L', message: 'm' }] }, 'id');
	refused(
		{
			actions: [
				{ id: 'a', label: 'L', message: 'm' },
				{ id: 'a', label: 'L', message: 'm' },
			],
		},
		'duplicate',
	);
	refused({ actions: [{ id: 'a', label: 'x'.repeat(81), message: 'm' }] }, 'label');
	refused({ actions: [{ id: 'a', label: 'L', message: 'x'.repeat(2 * KiB + 1) }] }, 'message');
	refused(
		{ actions: Array.from({ length: 17 }, (_, i) => ({ id: `a${i}`, label: 'L', message: 'm' })) },
		'count',
	);
	assert.equal(s.banners.get(bot).banner.revision, 1);
});

test('the banner stands when its event cannot be recorded', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-banner-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const banners = new BotBannerStore(root, () => {
		throw new Error('Bot communication storage is full');
	});
	assert.equal(set(banners, 0, 'a').revision, 1);
	assert.equal(banners.get(bot).banner.revision, 1);
});

// @covers bot-banner: The server keeps fit reports in memory
test('fit reports are kept per layout in memory, and dropped with a new page', (t) => {
	const s = stores(t);
	set(s.banners, 0, 'a');
	const before = s.messages.events(bot).items.length;
	s.banners.fit(bot, 1, 390, 420);
	s.banners.fit(bot, 1, 1180, 260);
	const fits = Object.fromEntries(s.banners.fitReports(bot).map((f) => [f.layout, f]));
	assert.equal(fits.narrow.overflow, 120);
	assert.equal(fits.narrow.contentHeight, 420);
	assert.equal(fits.wide.overflow, 0);
	assert.equal(s.banners.get(bot).banner.revision, 1, 'a report changes no revision');
	assert.equal(s.messages.events(bot).items.length, before, 'a report records no event');
	// A report for an old page is ignored.
	s.banners.fit(bot, 0, 390, 999);
	assert.equal(s.banners.fitReports(bot).length, 2);
	set(s.banners, 1, 'b');
	assert.deepEqual(s.banners.fitReports(bot), []);
	// banner_data keeps the page, so it keeps the reports.
	s.banners.fit(bot, 2, 390, 100);
	s.banners.data(bot, { data: 1 }, 2, 'c');
	assert.equal(s.banners.fitReports(bot).length, 1);
});

// @covers bot-banner: The banner is stored durably
test('deleting the bot removes its banner', (t) => {
	const s = stores(t);
	set(s.banners, 0, 'a');
	s.banners.removeBot(bot);
	s.messages.removeBot(bot);
	assert.equal(existsSync(join(s.root, 'messages', bot, 'banner.json')), false);
	assert.equal(s.open().get(bot).banner, null);
});

// @covers bot-banner: Declared actions
// @covers bot-banner: Action values are filled in as text
test('placeholders are filled once, and other braces stay as written', () => {
	assert.equal(fillBannerMessage('Solve {issue}', { issue: '{other}' }), 'Solve {other}');
	assert.equal(fillBannerMessage('Solve #{issue}', { issue: 879 }), 'Solve #879');
	assert.equal(fillBannerMessage('Use {} for {x}', { x: 'y' }), 'Use {} for y');
	assert.equal(fillBannerMessage('{ spaced } {a-b}', {}), '{ spaced } {a-b}');
	assert.throws(() => fillBannerMessage('Solve {issue}', {}), (e) => e.code === 'validation');
});

// @covers bot-banner: Banner actions post messages as the user
test('a banner post acknowledges its message while startup reconciliation is still running', async (t) => {
	const { r, s, bot, quiet } = await serviceSetup(t);
	const cleanup = Promise.withResolvers();
	const cleaning = Promise.withResolvers();
	r.hooks.removeHelpers = () => {
		cleaning.resolve();
		return cleanup.promise;
	};
	const reconciliation = s.reconcile();
	await cleaning.promise;

	const dispatches = observeUserDispatches(s, bot.id);
	let messageId;
	try {
		({ messageId } = await s.postBannerAction(bot.id, {
			contentRevision: 1,
			actionId: 'solve',
			values: { issue: 1477 },
			key: 'startup-click',
		}));
		assert.equal(s.messages.get(bot.id, messageId).dispatch.state, 'pending');
	} finally {
		cleanup.resolve();
		await reconciliation;
	}
	await until(
		s,
		'changed',
		() => s.messages.get(bot.id, messageId).dispatch.state !== 'pending',
	);
	await quiet();
	assert.deepEqual(
		dispatches.map(({ state }) => state),
		['pending', 'started'],
	);
});

// @covers bot-banner: The server checks every banner action
test('values are short text or numbers without control characters', () => {
	assert.deepEqual(bannerValues({ a: 'x', b: 2 }), { a: 'x', b: 2 });
	for (const bad of [
		{ a: 'line\nbreak' },
		{ a: 'x'.repeat(257) },
		{ a: Number.NaN },
		{ a: {} },
		{ 'bad name': 'x' },
		Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`v${i}`, i])),
		[],
	])
		assert.throws(() => bannerValues(bad), (e) => e.code === 'validation');
});

/** The runtime with real stores, and a container driver that serves files from a map. */
function runtimeSetup(t) {
	const s = stores(t);
	const sessions = new BotSessionStore(join(s.root, 'sessions'));
	t.after(() => sessions.close());
	const files = new Map();
	const driver = {
		inspect: async () => ({
			State: { Running: true },
			Config: {
				Labels: {
					'terminay.server': 'server',
					'terminay.bot': bot,
					'terminay.managed': '1',
				},
			},
		}),
		exec: async (_name, args) => {
			const bytes = files.get(args[3]);
			if (!bytes) return `${JSON.stringify({ error: 'missing' })}\n`;
			return `${JSON.stringify({ size: bytes.length })}\n${bytes.toString('base64')}`;
		},
	};
	const service = {
		messages: s.messages,
		banners: s.banners,
		sessions,
		now: () => Date.now(),
		queue: { promote: () => true, active: () => [] },
		redactMessage: async (_bot, text) => text.split(SECRET).join('[redacted]'),
		// As BotService.openRedactor: execution secrets, then the bot's lease.
		openRedactor: async (botId) => {
			leases.acquired++;
			await leases.before?.();
			if (leases.refuse)
				throw new BotError('unavailable', "Unable to safely read this bot's content with its current sign-in");
			return {
				redact: (text) => runtime.sanitizeSecrets(botId, text).split(leases.token).join('[redacted]'),
				release: () => leases.released++,
			};
		},
	};
	const leases = { acquired: 0, released: 0, refuse: false, before: undefined, token: SECRET };
	const runtime = new BotExecutionRuntime(service, async () => driver, 'server');
	const create = () => {
		const message = s.messages.post(bot, 'user', 'go', null, Math.random().toString());
		const record = sessions.create(
			bot,
			{ kind: 'chat', messageId: message.id },
			{
				agentId: 'fake',
				modelId: null,
				signIn: { kind: 'none' },
				approvalMode: 'autonomous',
				instructions: '',
				context: '',
			},
		);
		runtime.register(record.id);
		sessions.patch(record.id, { state: 'running' });
		return sessions.get(record.id);
	};
	return { ...s, runtime, files, create, sessions, leases };
}

test('the banner tools are offered', () => {
	const names = BOT_RUNTIME_TOOLS.map((tool) => tool.name);
	for (const name of ['banner_get', 'banner_set', 'banner_data', 'banner_clear'])
		assert.ok(names.includes(name), name);
});

// @covers bot-banner: Setting the banner
// @covers bot-banner: Reading the banner
test('banner_set reads the page from a file in the container', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.files.set('/tmp/banner.html', Buffer.from(page));
	assert.deepEqual(await r.runtime.call(me.id, 'banner_get', {}), { banner: null, revision: 0 });
	const result = await r.runtime.call(me.id, 'banner_set', {
		path: '/tmp/banner.html',
		summary: 'Next 07:42',
		revision: 0,
		key: 'one',
		actions: [{ id: 'solve', label: 'Solve', message: 'Solve #{issue}' }],
	});
	assert.equal(result.revision, 1);
	assert.equal(r.banners.get(bot).banner.content, page);
	const overview = await r.runtime.call(me.id, 'banner_get', {});
	assert.deepEqual(overview.actions, [{ id: 'solve', label: 'Solve' }]);
	assert.equal(overview.contentBytes, Buffer.byteLength(page));
	assert.deepEqual(await r.runtime.call(me.id, 'banner_get', { actionId: 'solve' }), {
		id: 'solve',
		label: 'Solve',
		message: 'Solve #{issue}',
	});
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', {
			path: '/etc/passwd',
			summary: 's',
			revision: 1,
			key: 'two',
		}),
		(e) => e.code === 'validation',
	);
	r.files.set('/tmp/bad.html', Buffer.from([0xff, 0xfe, 0x00]));
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', { path: '/tmp/bad.html', summary: 's', revision: 1, key: 'three' }),
		(e) => e.code === 'validation',
	);
	assert.equal(r.banners.get(bot).banner.revision, 1);
});

// @covers bot-banner: Reading the banner
// @covers bot-banner: Reading the banner in parts
test('the largest legal banner reads back under the 8 KiB response bound', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	// Quotes and newlines grow under JSON escaping; multi-byte text tests boundaries.
	const unit = '<p class="x">"é"\n</p>';
	const content = unit.repeat(Math.floor((256 * KiB) / Buffer.byteLength(unit)));
	const data = { text: 'é'.repeat(16 * KiB - 20) };
	r.banners.set(
		bot,
		{
			content,
			summary: 'x'.repeat(2 * KiB),
			data,
			actions: Array.from({ length: 16 }, (_, i) => ({
				id: `action${i}`,
				label: 'L'.repeat(80),
				message: '"'.repeat(2 * KiB),
			})),
		},
		0,
		'big',
	);
	await r.runtime.call(me.id, 'banner_get', {});
	for (let i = 0; i < 16; i++) await r.runtime.call(me.id, 'banner_get', { actionId: `action${i}` });
	for (const [part, whole] of [
		['content', content],
		['data', JSON.stringify(data)],
	]) {
		let text = '',
			cursor;
		do {
			const slice = await r.runtime.call(me.id, 'banner_get', {
				part,
				...(cursor ? { cursor } : {}),
			});
			assert.ok(Buffer.byteLength(slice.text) <= 6 * KiB);
			text += slice.text;
			cursor = slice.nextCursor;
		} while (cursor);
		assert.equal(text, whole, part);
	}
});

// @covers bot-banner: Updating the banner's data and summary
// @covers bot-banner: Banner writes are revision-checked and idempotent
test('banner tools refuse a stopped execution and a missing banner', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	await assert.rejects(
		r.runtime.call(me.id, 'banner_data', { data: 1, revision: 0, key: 'a' }),
		(e) => e.code === 'not_found',
	);
	await assert.rejects(
		r.runtime.call(me.id, 'banner_clear', { revision: 0, key: 'b' }),
		(e) => e.code === 'not_found',
	);
	r.runtime.revoke?.(me.id);
	r.sessions.patch(me.id, { state: 'stopped', endedAt: Date.now() });
	r.files.set('/tmp/banner.html', Buffer.from(page));
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', { path: '/tmp/banner.html', summary: 's', revision: 0, key: 'c' }),
	);
	assert.equal(r.banners.get(bot).banner, null);
});

// @covers bot-banner: Briefings explain the banner
// @covers bot-banner: Briefings explain banner updates and actions
// @covers bot-banner: The bot can read a style guide for its banner
test('the briefing note covers the space, summary, data, actions and fit', () => {
	for (const part of [
		'400 px',
		'300 px',
		'never scrolls',
		'100vh',
		'summary',
		'data-tone',
		'no network',
		'banner_data',
		'terminay.onData',
		'terminay.act',
		'as the user',
		'overflow',
		'banner_clear',
		'part "guide"',
	])
		assert.ok(BOT_BANNER_NOTE.includes(part), part);
});

// @covers bot-banner: The bot can read a style guide for its banner
// @covers bot-banner: Every banner page starts with Terminay's kit
test('banner_get gives the style guide, with or without a banner, naming every kit class', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	const { guide } = await r.runtime.call(me.id, 'banner_get', { part: 'guide' });
	assert.equal(guide, BOT_BANNER_GUIDE);
	assert.ok(Buffer.byteLength(JSON.stringify({ guide })) < 7800, 'one tool response');
	for (const name of BOT_BANNER_KIT_CLASSES) {
		assert.ok(guide.includes(name), `the guide names ${name}`);
		assert.ok(BOT_BANNER_KIT_CSS.includes(`.${name}`), `the kit styles ${name}`);
	}
	for (const token of BOT_BANNER_TOKENS) assert.ok(BOT_BANNER_KIT_CSS.includes(`${token}:`), token);
	// Every kit rule weighs nothing, so the bot's own CSS always wins.
	for (const rule of BOT_BANNER_KIT_CSS.split('}').filter(Boolean).slice(1))
		assert.match(rule, /^:where\(/u, rule);
});

/** A real bot service, as the remember tests build it. */
async function serviceSetup(t) {
	t.mock.method(console, 'error', () => {});
	const root = mkdtempSync(join(tmpdir(), 'bots-banner-service-'));
	const r = await botRuntime(root, { remember: true });
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const contribution = { ...(await import('./fixtures/bot-test-runtime.mjs')).agent };
	r.hooks.agents.botAgentContributions = () => [{ extensionId: 'fake', contribution }];
	const prompts = [];
	const make = r.hooks.process;
	r.hooks.process = (o) => {
		const process = make(o);
		const open = process.open.bind(process);
		process.open = async () => {
			const client = await open();
			const prompt = client.prompt.bind(client);
			client.prompt = (text, images) => {
				prompts.push({ purpose: o.purpose, text });
				return prompt(text, images);
			};
			return client;
		};
		return process;
	};
	const created = await r.service.save({
		name: 'Quackie',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	const s = r.service;
	s.banners.set(
		created.id,
		{
			content: page,
			summary: 'two running',
			actions: [{ id: 'solve', label: 'Solve', message: 'Solve issue #{issue}' }],
		},
		0,
		'setup',
	);
	const quiet = () =>
		until(
			s,
			'changed',
			() =>
				s.queue.active(created.id).length === 0 &&
				s.queue.list(created.id).length === 0 &&
				s.queue.remembering(created.id).length === 0,
		);
	const userMessages = () =>
		s.messages.list(created.id, { limit: 25 }).items.filter((m) => m.author === 'user');
	return { r, s, bot: created, prompts, quiet, userMessages };
}

// @covers bot-banner: Banner actions post messages as the user
// @covers bot-banner: Briefings explain the banner
// @covers bot-message-log: A banner action's message records its origin
test('a banner action posts its message as the user, starts a session, and is not remembered', async (t) => {
	const { s, bot: b, prompts, quiet, userMessages } = await serviceSetup(t);
	const { messageId } = await s.postBannerAction(b.id, {
		contentRevision: 1,
		actionId: 'solve',
		values: { issue: 879 },
		key: 'click-1',
	});
	// The reply starts without the page waiting for it.
	await until(s, 'changed', () => s.messages.get(b.id, messageId).dispatch.state !== 'pending');
	await quiet();
	const message = s.messages.get(b.id, messageId);
	assert.equal(message.author, 'user');
	assert.equal(message.text, 'Solve issue #879');
	assert.deepEqual(message.origin, {
		kind: 'banner',
		actionId: 'solve',
		label: 'Solve',
		values: { issue: 879 },
	});
	assert.ok(message.dispatch.executionId, `a session started for it: ${JSON.stringify(message.dispatch)}`);
	assert.equal(
		[...s.sessions.each(b.id, { origin: 'remember' })].length,
		0,
		'no remember execution for a banner action',
	);
	const briefing = prompts.find((p) => p.purpose !== 'remember');
	assert.ok(briefing?.text.includes('banner_set'), 'the briefing explains the banner');
	assert.ok(briefing?.text.includes('"banner":{"revision":1'), 'the briefing names the revision');
	assert.equal(userMessages().length, 1);
});

// @covers bot-banner: The server checks every banner action
test('refused banner actions post nothing', async (t) => {
	const { s, bot: b, userMessages } = await serviceSetup(t);
	const act = (input) =>
		s.postBannerAction(b.id, {
			contentRevision: 1,
			actionId: 'solve',
			values: { issue: 1 },
			key: Math.random().toString(),
			...input,
		});
	await assert.rejects(act({ actionId: 'other' }), (e) => e.code === 'not_found');
	await assert.rejects(act({ contentRevision: 0 }), (e) => e.code === 'conflict');
	await assert.rejects(act({ values: {} }), (e) => e.code === 'validation');
	await assert.rejects(act({ values: { issue: 'a\nb' } }), (e) => e.code === 'validation');
	assert.equal(userMessages().length, 0);
	s.enableBot(b.id, false);
	await assert.rejects(act({}));
	assert.equal(userMessages().length, 0);
});

// @covers bot-banner: The server checks every banner action
test('an action after banner_data is accepted; one after banner_set is stale', async (t) => {
	const { s, bot: b, quiet } = await serviceSetup(t);
	s.banners.data(b.id, { data: { n: 2 } }, 1, 'data');
	await s.postBannerAction(b.id, {
		contentRevision: 1,
		actionId: 'solve',
		values: { issue: 2 },
		key: 'k1',
	});
	await quiet();
	s.banners.set(
		b.id,
		{ content: page, summary: 's', actions: [{ id: 'solve', label: 'S', message: 'm' }] },
		2,
		'new',
	);
	await assert.rejects(
		s.postBannerAction(b.id, { contentRevision: 1, actionId: 'solve', values: {}, key: 'k2' }),
		(e) => e.code === 'conflict',
	);
});

// @covers bot-banner: Banner access follows bot authority
// @covers bot-banner: The workspace reports how the banner fits
// @covers bot-message-log: A banner action's message records its origin
test('banner operations follow bot authority, and a post cannot carry an origin', async (t) => {
	const { s, bot: b, quiet } = await serviceSetup(t);
	const { createBotMessageOperations } = await import('../dist/botService/messageProtocol.js');
	const registry = createBotMessageOperations(s);
	const context = {
		connectionId: 'connection',
		clientId: 'client',
		authScope: 'write',
		signal: new AbortController().signal,
	};
	const state = await registry.queries['bots.banner.get']({
		context,
		envelope: { payload: { botId: b.id } },
	});
	assert.equal(state.banner.summary, 'two running');
	assert.equal(typeof state.eventsCursor, 'string');
	for (const denied of [
		{ ...context, authScope: 'read' },
		{ ...context, claims: { sessionId: 's' } },
	]) {
		await assert.rejects(
			registry.queries['bots.banner.get']({ context: denied, envelope: { payload: { botId: b.id } } }),
			(e) => e.code === 'forbidden',
		);
		// The same refusal for a bot that does not exist: nothing is revealed.
		await assert.rejects(
			registry.queries['bots.banner.get']({
				context: denied,
				envelope: { payload: { botId: 'z'.repeat(12) } },
			}),
			(e) => e.code === 'forbidden',
		);
	}
	await registry.commands['bots.banner.fit']({
		context,
		envelope: { payload: { botId: b.id, contentRevision: 1, width: 390, contentHeight: 420 } },
	});
	assert.equal(s.banners.fitReports(b.id)[0].overflow, 120);
	const posted = await registry.commands['bots.messages.post']({
		context,
		envelope: {
			payload: {
				botId: b.id,
				text: 'typed',
				key: 'typed',
				origin: { kind: 'banner', actionId: 'solve', label: 'Solve', values: {} },
			},
		},
	});
	await quiet();
	assert.equal(s.messages.get(b.id, posted.result.message.id).origin, undefined);
	const acted = await registry.commands['bots.banner.act']({
		context,
		envelope: {
			payload: { botId: b.id, contentRevision: 1, actionId: 'solve', values: { issue: 5 }, key: 'w' },
		},
	});
	await quiet();
	const summary = s.messages
		.list(b.id, { limit: 25 })
		.items.find((m) => m.id === acted.result.messageId);
	assert.equal(summary.origin.actionId, 'solve', 'chat_list summaries carry the origin');
});

// @covers bot-banner: The server checks every banner action
test('a banner_set that lands while an action waits on redaction refuses the action', async (t) => {
	const { s, bot: b, userMessages } = await serviceSetup(t);
	const redact = s.redactMessage.bind(s);
	let during = () => {
		during = () => {};
		s.banners.set(
			b.id,
			{
				content: page,
				summary: 'new',
				actions: [{ id: 'solve', label: 'Solve', message: 'Solve issue #{issue}' }],
			},
			1,
			'replace',
		);
	};
	s.redactMessage = async (botId, value) => {
		during();
		return redact(botId, value);
	};
	await assert.rejects(
		s.postBannerAction(b.id, {
			contentRevision: 1,
			actionId: 'solve',
			values: { issue: 3 },
			key: 'race',
		}),
		(e) => e.code === 'conflict',
	);
	assert.equal(userMessages().length, 0);
});

// @covers bot-message-log: A banner action's message records its origin
test('an action labelled in emoji posts, and its origin reaches the briefing', async (t) => {
	const { s, bot: b, prompts, quiet } = await serviceSetup(t);
	const label = '🛒'.repeat(80);
	s.banners.set(
		b.id,
		{ content: page, summary: 's', actions: [{ id: 'shop', label, message: 'Shop {v}' }] },
		1,
		'emoji',
	);
	const { messageId } = await s.postBannerAction(b.id, {
		contentRevision: 2,
		actionId: 'shop',
		values: { v: 'secret' },
		key: 'emoji-click',
	});
	await until(s, 'changed', () => s.messages.get(b.id, messageId).dispatch.state !== 'pending');
	await quiet();
	const message = s.messages.get(b.id, messageId);
	assert.equal(message.origin.label, label);
	// Values are redacted as the body is.
	assert.equal(message.text, `Shop ${message.origin.values.v}`);
	const briefing = prompts.find((p) => p.purpose !== 'remember');
	assert.ok(briefing.text.includes('"origin":{"kind":"banner","actionId":"shop"'));
});

// @covers bot-banner: Banner size limits
// @covers bot-banner: Declared actions
test('summaries, labels and messages refuse control characters', (t) => {
	const s = stores(t);
	for (const [extra, key] of [
		[{ summary: 'two\nlines' }, 'summary'],
		[{ actions: [{ id: 'a', label: 'L\u0001', message: 'm' }] }, 'label'],
		[{ actions: [{ id: 'a', label: 'L', message: 'm\u0001' }] }, 'message'],
	])
		assert.throws(() => set(s.banners, 0, key, extra), (e) => e.code === 'validation', key);
	const ok = set(s.banners, 0, 'ok', {
		actions: [{ id: 'a', label: 'L', message: 'line\n\tnext' }],
	});
	assert.equal(ok.revision, 1);
});

// @covers bot-banner: Reading the banner in parts
test('the overview of the widest legal banner fits, and its summary is read in parts', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	const summary = '"'.repeat(2 * KiB);
	r.banners.set(
		bot,
		{
			content: page,
			summary,
			actions: Array.from({ length: 16 }, (_, i) => ({
				id: `${'a'.repeat(38)}${String(i).padStart(2, '0')}`,
				label: '🛒'.repeat(80),
				message: '"'.repeat(2 * KiB),
			})),
		},
		0,
		'wide',
	);
	const overview = await r.runtime.call(me.id, 'banner_get', {});
	assert.equal(overview.summary, null);
	assert.equal(overview.summaryBytes, 2 * KiB);
	const part = await r.runtime.call(me.id, 'banner_get', { part: 'summary' });
	assert.equal(part.text, summary);
	assert.equal(part.nextCursor, null);
});

// @covers bot-banner: Banner writes are revision-checked and idempotent
test('a retried banner_set returns its result after the file is gone', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.files.set('/tmp/banner.html', Buffer.from(page));
	const args = { path: '/tmp/banner.html', summary: 's', revision: 0, key: 'once' };
	const first = await r.runtime.call(me.id, 'banner_set', args);
	r.files.delete('/tmp/banner.html');
	assert.deepEqual(await r.runtime.call(me.id, 'banner_set', args), first);
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', { ...args, summary: 'other' }),
		(e) => e.code === 'conflict',
	);
});

// @covers bot-banner: Banner writes are revision-checked and idempotent
test('a stopped execution cannot change data or clear the banner', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	set(r.banners, 0, 'a');
	r.runtime.revoke?.(me.id);
	r.sessions.patch(me.id, { state: 'stopped', endedAt: Date.now() });
	await assert.rejects(r.runtime.call(me.id, 'banner_data', { data: 1, revision: 1, key: 'd' }));
	await assert.rejects(r.runtime.call(me.id, 'banner_clear', { revision: 1, key: 'c' }));
	assert.equal(r.banners.get(bot).banner.revision, 1);
});

// @covers bot-banner: Banner access follows bot authority
test('act and fit are refused without bot authority', async (t) => {
	const { s, bot: b, userMessages } = await serviceSetup(t);
	const { createBotMessageOperations } = await import('../dist/botService/messageProtocol.js');
	const registry = createBotMessageOperations(s);
	const denied = {
		connectionId: 'connection',
		clientId: 'client',
		authScope: 'read',
		signal: new AbortController().signal,
	};
	await assert.rejects(
		registry.commands['bots.banner.act']({
			context: denied,
			envelope: {
				payload: { botId: b.id, contentRevision: 1, actionId: 'solve', values: { issue: 1 }, key: 'x' },
			},
		}),
		(e) => e.code === 'forbidden',
	);
	await assert.rejects(
		registry.commands['bots.banner.fit']({
			context: { ...denied, authScope: 'write', claims: { sessionId: 's' } },
			envelope: { payload: { botId: b.id, contentRevision: 1, width: 390, contentHeight: 10 } },
		}),
		(e) => e.code === 'forbidden',
	);
	assert.equal(userMessages().length, 0);
	assert.deepEqual(s.banners.fitReports(b.id), []);
});

// @covers bot-banner: Banner actions post messages as the user
test('a banner action that names another bot hands nothing over to it', async (t) => {
	const { r, s, bot: b, quiet } = await serviceSetup(t);
	await r.service.save({
		name: 'Newsy',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	s.banners.set(
		b.id,
		{
			content: page,
			summary: 's',
			actions: [{ id: 'ask', label: 'Ask', message: '@Newsy what is new?' }],
		},
		1,
		'mention',
	);
	const typed = await s.postUserMessage(b.id, '@Newsy what is new?', 'typed-mention');
	assert.equal(typed.message.mentions?.length, 1, 'a typed mention resolves');
	await quiet();
	const { messageId } = await s.postBannerAction(b.id, {
		contentRevision: 2,
		actionId: 'ask',
		values: {},
		key: 'banner-mention',
	});
	assert.equal(s.messages.get(b.id, messageId).mentions, undefined);
});

// @covers bot-banner: Banner writes are redacted
// @covers bot-banner: Redacted banner writes keep their idempotency
test('banner_set and banner_data redact injected token values before storing the banner (#1018)', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	const leaked = `<!doctype html><pre>FAKE_KEY=${SECRET}</pre>`;
	r.files.set('/tmp/banner.html', Buffer.from(leaked));
	const args = {
		path: '/tmp/banner.html',
		summary: `key ${SECRET}`,
		revision: 0,
		key: `set-${SECRET}`,
		data: { env: { FAKE_KEY: SECRET }, list: [SECRET, 1], [SECRET]: true },
		actions: [
			{ id: 'rotate', label: `Rotate ${SECRET}`, message: `Rotate ${SECRET} now` },
		],
	};
	const first = await r.runtime.call(me.id, 'banner_set', args);
	assert.equal(first.revision, 1);
	const stored = r.banners.get(bot).banner;
	assert.equal(stored.content, '<!doctype html><pre>FAKE_KEY=[redacted]</pre>');
	assert.equal(stored.summary, 'key [redacted]');
	assert.deepEqual(stored.data, {
		env: { FAKE_KEY: '[redacted]' },
		list: ['[redacted]', 1],
		'[redacted]': true,
	});
	assert.deepEqual(stored.actions, [
		{ id: 'rotate', label: 'Rotate [redacted]', message: 'Rotate [redacted] now' },
	]);
	// A retry with the same arguments is still answered from its key.
	r.files.delete('/tmp/banner.html');
	assert.deepEqual(await r.runtime.call(me.id, 'banner_set', args), first);
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', { ...args, summary: 'other' }),
		(e) => e.code === 'conflict',
	);

	await r.runtime.call(me.id, 'banner_data', {
		data: { token: SECRET },
		summary: `now ${SECRET}`,
		revision: 1,
		key: `data-${SECRET}`,
	});
	const changed = r.banners.get(bot).banner;
	assert.deepEqual(changed.data, { token: '[redacted]' });
	assert.equal(changed.summary, 'now [redacted]');
	const overview = await r.runtime.call(me.id, 'banner_get', {});
	assert.ok(!JSON.stringify(overview).includes(SECRET), 'banner_get shows no token');
	const file = () => readFileSync(join(r.root, 'messages', bot, 'banner.json'), 'utf8');
	assert.ok(!file().includes(SECRET), 'banner.json holds no token value');
	for (const part of ['content', 'data', 'summary'])
		assert.ok(
			!JSON.stringify(await r.runtime.call(me.id, 'banner_get', { part })).includes(SECRET),
			`banner_get ${part} shows no token`,
		);
	assert.ok(
		!JSON.stringify(await r.runtime.call(me.id, 'banner_get', { actionId: 'rotate' })).includes(SECRET),
		'banner_get of an action shows no token',
	);
	assert.deepEqual(
		await r.runtime.call(me.id, 'banner_clear', { revision: 2, key: `clear-${SECRET}` }),
		{ revision: 3, contentRevision: 1, cleared: true },
	);
	assert.ok(!file().includes(SECRET), 'a cleared banner keeps no token in its keys');
	// Five writes (set, retry, refused retry, data, clear): one lease each, all released.
	assert.equal(r.leases.acquired, 5);
	assert.equal(r.leases.released, 5);
});

// @covers bot-banner: Banner size limits
test('a banner page over the cap is refused before it is decoded or redacted', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.files.set('/tmp/big.html', Buffer.alloc(256 * KiB + 1, 0xff));
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', { path: '/tmp/big.html', summary: 's', revision: 0, key: 'a' }),
		(e) => e.code === 'validation' && /over \d+ bytes/.test(e.message),
	);
	assert.deepEqual(r.banners.get(bot), { banner: null, revision: 0 });
});

test('a stopped execution queued behind a banner write takes no lease', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.runtime.revoke(me.id);
	await assert.rejects(
		r.runtime.call(me.id, 'banner_data', { summary: 'x', revision: 0, key: 'a' }),
		(e) => e.code === 'forbidden',
	);
	assert.equal(r.leases.acquired, 0);
});

// @covers bot-banner: Banner writes are redacted
test('a banner action whose id is an injected token is refused without storing it', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.leases.token = 'tok_0123456789';
	r.files.set('/tmp/banner.html', Buffer.from(page));
	await assert.rejects(
		r.runtime.call(me.id, 'banner_set', {
			path: '/tmp/banner.html',
			summary: 's',
			revision: 0,
			key: 'a',
			actions: [{ id: 'tok_0123456789', label: 'Go', message: 'go' }],
		}),
		(e) => e.code === 'validation' && !e.message.includes('tok_0123456789'),
	);
	assert.deepEqual(r.banners.get(bot), { banner: null, revision: 0 });
	assert.equal(r.leases.acquired, 1);
	assert.equal(r.leases.released, 1, 'a refused write releases its lease');
});

// @covers bot-banner: Banner writes are redacted
test('a secret bound to the execution is redacted from the banner', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	const relay = 'relay-9f8e7d6c5b4a';
	r.runtime.bindSecret(me.id, relay);
	r.files.set('/tmp/banner.html', Buffer.from(`<p>${relay}</p>`));
	await r.runtime.call(me.id, 'banner_set', {
		path: '/tmp/banner.html',
		summary: `relay ${relay}`,
		revision: 0,
		key: 'a',
	});
	const stored = r.banners.get(bot).banner;
	assert.equal(stored.summary, 'relay [redacted]');
	assert.equal(stored.content, '<p>[redacted]</p>');
});

// @covers bot-banner: A banner write that cannot be redacted is refused
test('banner writes are refused when the sign-in cannot be read to redact', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.files.set('/tmp/banner.html', Buffer.from(page));
	await r.runtime.call(me.id, 'banner_set', { path: '/tmp/banner.html', summary: 's', revision: 0, key: 'a' });
	r.leases.refuse = true;
	for (const [name, args] of [
		['banner_set', { path: '/tmp/banner.html', summary: 't', revision: 1, key: 'b' }],
		['banner_data', { summary: 't', revision: 1, key: 'c' }],
		['banner_clear', { revision: 1, key: 'd' }],
	])
		await assert.rejects(
			r.runtime.call(me.id, name, args),
			(e) =>
				e.code === 'unavailable' &&
				e.message === 'Unable to safely store the banner with the current sign-in',
			name,
		);
	const banner = r.banners.get(bot).banner;
	assert.equal(banner.revision, 1);
	assert.equal(banner.summary, 's');
});

// @covers bot-banner: A banner write that cannot be redacted is refused
test('an execution stopped while its banner write waits for redaction writes nothing', async (t) => {
	const r = runtimeSetup(t);
	const me = r.create();
	r.files.set('/tmp/banner.html', Buffer.from(page));
	await r.runtime.call(me.id, 'banner_set', { path: '/tmp/banner.html', summary: 's', revision: 0, key: 'a' });
	let open;
	const opened = new Promise((resolve) => {
		r.leases.before = () => new Promise((go) => { open = go; resolve(); });
	});
	const write = r.runtime.call(me.id, 'banner_data', { summary: 'late', revision: 1, key: 'b' });
	await opened;
	r.runtime.revoke(me.id);
	open();
	await assert.rejects(write, (e) => e.code === 'forbidden');
	assert.equal(r.banners.get(bot).banner.summary, 's');
	assert.equal(r.leases.acquired, r.leases.released);
});

test('banner data is redacted without recursion, and a __proto__ key stays a key', async () => {
	const { redactBannerJson } = await import('../dist/botService/banner.js');
	const redact = (v) => v.split('k').join('[redacted]');
	let deep = 'k';
	for (let i = 0; i < 50_000; i++) deep = [deep];
	let out = redactBannerJson(deep, redact);
	for (let i = 0; i < 50_000; i++) out = out[0];
	assert.equal(out, '[redacted]');
	const parsed = JSON.parse('{"__proto__":{"k":1},"n":[true,null,2]}');
	const copy = redactBannerJson(parsed, redact);
	assert.equal(Object.getPrototypeOf(copy), Object.prototype);
	assert.deepEqual(Object.keys(copy), ['__proto__', 'n']);
	assert.deepEqual(JSON.parse(JSON.stringify(copy)), JSON.parse('{"__proto__":{"[redacted]":1},"n":[true,null,2]}'));
	const bare = Object.create(null);
	bare.value = 'k';
	assert.deepEqual(redactBannerJson({ bare }, redact), { bare: { value: '[redacted]' } });
});
