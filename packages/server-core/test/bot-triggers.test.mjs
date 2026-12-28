import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotCleanupError } from '../dist/botService/agentProcess.js';
import { EngineCommandError } from '../dist/botService/index.js';
import { BOT_RUNTIME_TOOLS } from '../dist/botService/runtime.js';
import { adapterCheckFailure } from '../dist/botService/runtimeBridge.js';
import {
	containerSourceRunner,
	SourceRunError,
} from '../dist/botService/sourceRunner.js';
import { BotError } from '../dist/botService/store.js';
import {
	AutomationRepository,
	AutomationRunLog,
	AutomationScheduler,
	BotImageBuildError,
	BotMemories,
	BotService,
	BotSessionStore,
	BotStore,
	createBotOperations,
	EventFanout,
	eventBlock,
	ScheduleEngine,
} from '../dist/index.js';
import { relayDriver } from './fixtures/bot-runtime-relay.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const start = Date.parse('2026-01-05T08:00:00Z');
const flush = () => new Promise((resolve) => setImmediate(resolve));
function source() {
	const listeners = new Set();
	return {
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		},
		emit(value) {
			for (const fn of listeners) fn(value);
		},
	};
}
function clock(initial = start) {
	let now = initial,
		sequence = 0;
	const timers = new Map();
	return {
		get now() {
			return now;
		},
		timers,
		clock: {
			now: () => now,
			setTimeout(fn, delay) {
				const id = ++sequence;
				timers.set(id, { fn, at: now + delay });
				return id;
			},
			clearTimeout(id) {
				timers.delete(id);
			},
		},
		async advance(to, engine) {
			for (;;) {
				const due = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
				if (!due || due[1].at > to) break;
				now = due[1].at;
				timers.delete(due[0]);
				due[1].fn();
				await engine.idle();
				await flush();
			}
			now = to;
		},
		async wake(to, engine) {
			now = to;
			await engine.wake();
			await flush();
		},
	};
}
const draft = (
	condition = { kind: 'every', intervalMs: 5 * MINUTE },
	extra = {},
) => ({
	name: 'Nightly',
	enabled: true,
	prompt: 'Check the nightly build and summarise failures',
	condition,
	...extra,
});
const agent = {
	id: 'fake.agent',
	displayName: 'Fake',
	autonomousOnly: false,
	runtimeProtocol: 'native-cli-v1',
	nativeDriver: 'claude-code-cli',
	runtimeVersion: '2.1.312',
};
async function setup(t, options = {}) {
	const root = options.root ?? mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	const time = clock(options.at ?? start);
	const errors = [];
	const engine = new ScheduleEngine({
		clock: time.clock,
		timeZone: options.zone ?? 'UTC',
		onError: (e) => errors.push(e),
	});
	const agents = source(),
		activity = source(),
		journal = source();
	const fanout = new EventFanout({
		serverId: 'server',
		agents,
		activity,
		eventJournal: journal,
		now: () => time.now,
		describeTerminal: (id) =>
			id.startsWith('project-')
				? {
						projectId: id,
						title: 'Build terminal',
						projectTitle: 'Project A',
						sessionCreatedAt: 1,
					}
				: undefined,
		onError: (e) => errors.push(e),
	});
	const bots = new BotStore(join(root, 'bots.json'), () => time.now);
	const sessions = new BotSessionStore(
		join(root, 'sessions'),
		time.clock,
		() => time.now,
	);
	const memories = new BotMemories(
		{
			async acquire() {
				return {
					async list() {
						return [];
					},
					release() {},
				};
			},
		},
		bots,
	);
	const turns = [],
		closed = [],
		runtimeCleanups = [],
		clients = new Map();
	const failures = { engine: false, image: false, agent: false, kill: 0 };
	const driver = relayDriver();
	const service = new BotService(bots, sessions, memories, {
		now: () => time.now,
		sources: options.sources,
		...(options.hooks ?? {}),
		agents: {
			botAgentContributions: () => [
				{ extensionId: 'fake', contribution: agent },
			],
			botAgentModels: async () => ({ available: true, value: [] }),
			botAgentStatus: async () =>
				failures.agent
					? { available: false }
					: { available: true, value: { state: 'ready' } },
			botAgentLaunch: async () => ({
				available: true,
				value: { args: [], env: {} },
			}),
		},
		environment: {
			register() {},
			async prepareSession() {
				if (failures.prepare) throw failures.prepare;
				if (failures.image) throw new BotImageBuildError();
			},
			async reconcileAll() {},
			async remove() {},
			async stop() {},
			state: () => 'stopped',
		},
		driver: async () => {
			if (failures.engine) throw new Error('engine not running');
			return driver;
		},
		credentials: {
			async acquire() {
				return { redact: (v) => v, release() {} };
			},
		},
		removeHelpers: async () => {},
		activity() {},
		process(o) {
			const client = new EventEmitter();
			client.session = `acp-${o.sessionId}`;
			client.canLoad = true;
			client.offerChatFollowUp = () => {};
			client.permissions = [];
			client.prompt = async (text) => {
				turns.push({
					sessionId: o.sessionId,
					text,
					snapshot: o.snapshot,
					loadId: o.loadId,
				});
				if (!options.autoComplete)
					await new Promise((resolve) => {
						client.finish = resolve;
					});
			};
			client.finish = () => {};
			clients.set(o.sessionId, client);
			return {
				client,
				async open() {
					driver.connect(o.sessionId, o.mcpServers);
					o.onClient(client);
					return client;
				},
				async close(reason) {
					closed.push({ id: o.sessionId, reason });
					client.finish();
					// BotAgentProcess.close: when the agent's `terminay-run --kill`
					// exec fails, the relays are still closed and the close
					// rejects with BotCleanupError.
					if (failures.kill > 0) {
						failures.kill--;
						await o.cleanupRuntime?.();
						throw new BotCleanupError(
							new Error(failures.killMessage ?? 'container process failed'),
						);
					}
					await o.cleanupRuntime?.();
					runtimeCleanups.push(o.sessionId);
				},
			};
		},
	});
	await service.reconcile();
	const bot =
		bots.list()[0] ??
		bots.save({
			name: 'Bird',
			agentId: agent.id,
			signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
		});
	if (!options.deferStart)
		await service.triggers.start(engine, fanout, options.zone ?? 'UTC');
	t.after(async () => {
		service.triggers.stop();
		engine.stop();
		fanout.stop();
		for (const c of clients.values()) c.finish();
		await flush();
		await service.shutdown();
		if (!options.keepRoot) rmSync(root, { recursive: true, force: true });
		assert.deepEqual(errors, []);
	});
	return {
		root,
		time,
		engine,
		fanout,
		agents,
		activity,
		journal,
		bots,
		sessions,
		service,
		triggers: service.triggers,
		bot,
		turns,
		closed,
		runtimeCleanups,
		clients,
		failures,
		driver,
	};
}
async function finish(r, id) {
	// Startup (preparation, memory index reconciliation) takes a few turns.
	for (let i = 0; i < 50 && !r.clients.has(id); i++) await flush();
	r.clients.get(id).finish();
	await flush();
}

// @covers bot-message-log: Scoped trigger management
test('runtime trigger CRUD shares UI persistence, validation and events', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage my triggers');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const initial = await call('triggers_list');
	assert.equal(
		'ownsWork' in (await call('sessions_get', { sessionId })),
		false,
	);
	assert.equal('revision' in initial, false);
	const created = await call('triggers_create', { draft: draft() });
	const id = created.trigger.id;
	assert.equal(created.trigger.prompt, undefined);
	assert.equal(
		(await call('triggers_get', { triggerId: id })).text,
		draft().prompt,
	);
	await assert.rejects(
		call('triggers_create', { draft: draft(undefined, { name: ' Nightly ' }) }),
		(e) => e.code === 'conflict' && e.message.includes(id),
	);
	assert.equal(r.triggers.list(r.bot.id).triggers.length, 1);
	const changed = await call('triggers_update', {
		triggerId: id,
		revision: created.trigger.revision,
		draft: draft(
			{ kind: 'cron', cron: '0 9 * * 1-5' },
			{ name: 'Weekday review', prompt: 'Review this morning' },
		),
	});
	const restored = new BotStore(join(r.root, 'bots.json')).trigger(
		r.bot.id,
		id,
	);
	assert.equal(restored.name, 'Weekday review');
	assert.equal(restored.prompt, 'Review this morning');
	const disabled = await call('triggers_enable', {
		triggerId: id,
		revision: changed.trigger.revision,
		enabled: false,
	});
	assert.equal(disabled.trigger.enabled, false);
	assert.equal(r.triggers.list(r.bot.id).triggers[0].prompt, restored.prompt);
	await assert.rejects(
		call('triggers_delete', {
			triggerId: id,
			revision: changed.trigger.revision,
		}),
		/revision changed/,
	);
	const deleted = await call('triggers_delete', {
		triggerId: id,
		revision: disabled.trigger.revision,
	});
	assert.equal(deleted.deleted, id);
	assert.equal(
		new BotStore(join(r.root, 'bots.json')).triggers(r.bot.id).length,
		0,
	);
	// More than one page: each recorded action also updates its thread.
	const events = { items: [] };
	for (let cursor = initial.eventsCursor, more = true; more; ) {
		const page = await call('events_next', { cursor });
		events.items.push(...page.items);
		cursor = page.nextCursor;
		more = page.hasMore;
	}
	assert.deepEqual(
		events.items
			.filter((e) => e.type.startsWith('trigger.'))
			.map((e) => e.type),
		[
			'trigger.created',
			'trigger.updated',
			'trigger.updated',
			'trigger.deleted',
		],
	);
	assert.ok(!JSON.stringify(events).includes(restored.prompt));
});

test('runtime trigger reads paginate metadata, slice escaped UTF-8 prompts and reject stale/cross-scope cursors', async (t) => {
	const r = await setup(t);
	for (let i = 0; i < 31; i++)
		r.triggers.create(
			r.bot.id,
			draft(undefined, {
				name: `Task ${i}`,
				prompt: `${'😀\n"\\'.repeat(3000)}\uFFFD`,
			}),
		);
	const { sessionId } = await r.service.send(r.bot.id, 'Inspect my triggers');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const first = await call('triggers_list');
	assert.equal(first.items.length, 10);
	assert.ok(first.items.every((item) => item.prompt === undefined));
	const seen = [...first.items];
	let cursor = first.nextCursor;
	while (cursor) {
		const page = await call('triggers_list', { cursor, limit: 25 });
		assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 8192);
		seen.push(...page.items);
		cursor = page.nextCursor;
	}
	assert.equal(new Set(seen.map((item) => item.id)).size, 31);
	await assert.rejects(call('triggers_list', { limit: 26 }), /limit/);
	await assert.rejects(
		call('triggers_list', { cursor: first.nextCursor, search: 'different' }),
		/query/,
	);
	const id = first.items[0].id;
	let prompt = '',
		detailCursor;
	do {
		const detail = await call('triggers_get', {
			triggerId: id,
			cursor: detailCursor,
		});
		assert.ok(Buffer.byteLength(JSON.stringify(detail)) <= 8192);
		assert.ok(!detail.text.slice(0, -1).includes('\uFFFD'));
		prompt += detail.text;
		detailCursor = detail.nextCursor;
	} while (detailCursor);
	assert.equal(prompt, r.bots.trigger(r.bot.id, id).prompt);
	const detail = await call('triggers_get', { triggerId: id });
	const waiting = call('events_next', {
		cursor: first.eventsCursor,
		waitMs: 2000,
	});
	r.triggers.update(
		r.bot.id,
		id,
		draft(undefined, { name: 'Edited through UI' }),
	);
	assert.equal((await waiting).items[0].type, 'trigger.updated');
	await assert.rejects(
		call('triggers_list', { cursor: first.nextCursor }),
		/query/,
	);
	await assert.rejects(
		call('triggers_get', { triggerId: id, cursor: detail.nextCursor }),
		/query/,
	);
	const other = r.bots.save({
		name: 'Other',
		agentId: agent.id,
		signIn: r.bot.signIn,
	});
	const outside = r.triggers.create(other.id, draft());
	const { sessionId: otherSession } = await r.service.send(
		other.id,
		'Inspect own triggers',
	);
	await assert.rejects(
		r.service.runtime.call(otherSession, 'triggers_list', {
			cursor: first.nextCursor,
		}),
		/cursor/i,
	);
	for (const [name, args] of [
		['triggers_get', {}],
		['triggers_update', { revision: r.bots.revision, draft: draft() }],
		['triggers_delete', { revision: r.bots.revision }],
		['triggers_enable', { revision: r.bots.revision, enabled: false }],
		['triggers_run', { revision: r.bots.revision }],
		['triggers_reset', { revision: r.bots.revision, confirmed: true }],
		['triggers_retry', { revision: r.bots.revision }],
		['triggers_memory', {}],
	])
		await assert.rejects(
			call(name, { triggerId: outside.id, ...args }),
			/not found/i,
		);
	assert.equal(r.bots.trigger(other.id, outside.id).enabled, true);
	r.service.runtime.revoke(sessionId);
	for (const name of [
		'triggers_list',
		'triggers_create',
		'triggers_delete',
		'triggers_run',
	])
		await assert.rejects(
			call(name, { triggerId: id, revision: r.bots.revision, draft: draft() }),
			/active/,
		);
});

test('runtime trigger preview, Run now and scheduled firing use the shared scheduler', async (t) => {
	const r = await setup(t, { zone: 'Europe/London' });
	const { sessionId } = await r.service.send(r.bot.id, 'Schedule a check');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const preview = await call('triggers_preview', {
		condition: { kind: 'cron', cron: '0 9 * * 1-5' },
	});
	assert.equal(preview.timeZone, 'Europe/London');
	assert.equal(preview.next.length, 5);
	assert.equal(
		new Date(preview.next[0]).toISOString(),
		'2026-01-05T09:00:00.000Z',
	);
	assert.deepEqual(
		(
			await call('triggers_preview', {
				condition: { kind: 'event', event: 'agent.finished' },
			})
		).next,
		[],
	);
	await assert.rejects(
		call('triggers_preview', {
			condition: { kind: 'every', intervalMs: 30000 },
		}),
		/1 minutes/,
	);
	const created = await call('triggers_create', {
		draft: draft({ kind: 'once', at: start + MINUTE }, { enabled: false }),
	});
	const run = await call('triggers_run', {
		triggerId: created.trigger.id,
		revision: created.trigger.revision,
	});
	assert.notEqual(run.firing.sessionId, sessionId);
	assert.equal(r.sessions.get(run.firing.sessionId).origin.kind, 'run-now');
	assert.equal(r.bots.trigger(r.bot.id, created.trigger.id).enabled, false);
	await assert.rejects(
		call('triggers_run', {
			triggerId: created.trigger.id,
			revision: created.trigger.revision,
		}),
		/revision changed/,
	);
	assert.equal(r.triggers.firings(r.bot.id).length, 1);
	await finish(r, run.firing.sessionId);
	await call('triggers_enable', {
		triggerId: created.trigger.id,
		revision: run.trigger.revision,
		enabled: true,
	});
	const cursor = r.service.messages.eventCursor(r.bot.id);
	await r.time.advance(start + MINUTE, r.engine);
	assert.equal(r.bots.trigger(r.bot.id, created.trigger.id).enabled, false);
	assert.equal(
		[...r.sessions.each(r.bot.id)].filter((s) => s.origin.kind === 'trigger').length,
		1,
	);
	assert.ok(
		r.service.messages
			.events(r.bot.id, cursor)
			.items.some((e) => e.type === 'trigger.updated'),
	);
});

// @covers bot-message-log: Scoped trigger management
test('runtime trigger mutation guards reject invalid drafts, forged scope, limits and stale writes', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	for (const bad of [
		draft(undefined, { prompt: '' }),
		draft(undefined, { prompt: 'x'.repeat(32769) }),
		draft({ kind: 'every', intervalMs: 30000 }),
		draft({ kind: 'event', event: 'invented' }),
		draft(undefined, { botId: 'forged' }),
		draft({ kind: 'every', intervalMs: 300000, anchor: 0 }),
	])
		await assert.rejects(call('triggers_create', { draft: bad }));
	await assert.rejects(
		call('triggers_create', { revision: 0, draft: draft() }),
		/unexpected "revision"/,
	);
	await assert.rejects(call('triggers_list', { botId: 'forged' }), /argument/);
	assert.equal(r.bots.triggers(r.bot.id).length, 0);
	const racing = await Promise.allSettled([
		call('triggers_create', { draft: draft() }),
		call('triggers_create', { draft: draft() }),
	]);
	assert.equal(
		racing.filter((result) => result.status === 'fulfilled').length,
		1,
	);
	assert.equal(
		racing.filter((result) => result.status === 'rejected').length,
		1,
	);
	assert.equal(r.bots.triggers(r.bot.id).length, 1);
	r.triggers.remove(r.bot.id, r.bots.triggers(r.bot.id)[0].id);
	for (let i = 0; i < 50; i++) r.triggers.create(r.bot.id, draft());
	await assert.rejects(
		call('triggers_create', { draft: draft(undefined, { name: 'New' }) }),
		/50 triggers/,
	);
});

test('a trigger revision counts definition and blocker changes, never bookkeeping (ADR-0153)', async (t) => {
	const r = await setup(t);
	const made = r.triggers.create(r.bot.id, draft());
	assert.equal(made.revision, 0);
	const revision = () => r.bots.trigger(r.bot.id, made.id).revision;
	const put = (patch) =>
		r.bots.putTrigger({ ...r.bots.trigger(r.bot.id, made.id), ...patch });
	put({ evaluatedThrough: start + MINUTE });
	put({ missedCount: 4, missedLatest: start });
	put({ revision: 99 });
	r.bots.putFiring({
		id: 'a'.repeat(24),
		botId: r.bot.id,
		triggerId: made.id,
		triggerName: made.name,
		firedAt: start,
		origin: 'trigger',
		sessionId: null,
		outcome: 'skipped',
		reason: 'x',
	});
	assert.equal(revision(), 0);
	let expected = 0;
	for (const patch of [
		{ name: 'Other' },
		{ prompt: 'Other' },
		{ enabled: false },
		{ condition: { kind: 'cron', cron: '0 0 * * *' } },
		{ recovery: 'once' },
		{ startupRetries: 1 },
		{ onNeedsHuman: 'keep-running' },
		{ gate: '/home/bot/gate' },
	]) {
		put(patch);
		assert.equal(revision(), ++expected, JSON.stringify(patch));
	}
	r.triggers.block(r.bot.id, made.id, 'Login', 'Add it', 'c'.repeat(24));
	// The notice is posted in the same call and is bookkeeping.
	assert.equal(revision(), ++expected);
	r.triggers.unblock(r.bot.id, made.id);
	assert.equal(revision(), ++expected);
	// Naming the expected revision always advances it.
	r.bots.putTrigger(r.bots.trigger(r.bot.id, made.id), undefined, expected);
	assert.equal(revision(), ++expected);
	const path = join(r.root, 'bots.json');
	assert.equal(
		new BotStore(path).trigger(r.bot.id, made.id).revision,
		expected,
	);
	const saved = JSON.parse(readFileSync(path, 'utf8'));
	delete saved.triggers[0].revision;
	const other = join(r.root, 'older.json');
	writeFileSync(other, JSON.stringify(saved));
	assert.equal(new BotStore(other).trigger(r.bot.id, made.id).revision, 0);
	const { storedTrigger } = await import('../dist/botService/triggerState.js');
	for (const invalid of [null, -1, 0.5, '0', Number.MAX_SAFE_INTEGER + 1])
		assert.throws(
			() => storedTrigger({ ...made, revision: invalid }),
			/invalid trigger revision/,
		);
});

test('a bot write survives unrelated work and yields to a user edit', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const { trigger: mine } = await call('triggers_create', { draft: draft() });
	const { trigger: second } = await call('triggers_create', {
		draft: draft({ kind: 'cron', cron: '0 0 * * *' }, { name: 'Second' }),
	});
	const other = r.bots.save({
		name: 'Other',
		agentId: agent.id,
		signIn: r.bot.signIn,
	});
	const before = r.bots.revision;
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const fired = [...r.sessions.each(r.bot.id)]
		.find((s) => s.origin.kind === 'trigger');
	await finish(r, fired.id);
	r.triggers.create(other.id, draft());
	r.triggers.enable(r.bot.id, second.id, false);
	assert.ok(r.bots.revision > before);
	const updated = await call('triggers_update', {
		triggerId: mine.id,
		revision: mine.revision,
		draft: draft(),
	});
	assert.equal(updated.trigger.revision, mine.revision + 1);
	// An unchanged update and a repeated disable are stale too.
	await assert.rejects(
		call('triggers_update', {
			triggerId: mine.id,
			revision: mine.revision,
			draft: draft(),
		}),
		/revision changed/,
	);
	const disable = {
		triggerId: mine.id,
		revision: updated.trigger.revision,
		enabled: false,
	};
	await call('triggers_enable', disable);
	await assert.rejects(call('triggers_enable', disable), /revision changed/);
	const read = (await call('triggers_get', { triggerId: mine.id })).trigger;
	r.triggers.update(r.bot.id, mine.id, draft(undefined, { prompt: 'Edited' }));
	const pending = {
		id: 'b'.repeat(24),
		botId: r.bot.id,
		triggerId: mine.id,
		triggerName: mine.name,
		firedAt: start,
		origin: 'trigger',
		sessionId: null,
		outcome: 'pending',
		reason: null,
	};
	r.bots.putFiring(pending);
	for (const [name, args] of [
		['triggers_update', { draft: draft() }],
		['triggers_delete', {}],
		['triggers_enable', { enabled: false }],
		['triggers_run', {}],
		['triggers_reset', { confirmed: true }],
		['triggers_retry', {}],
	])
		await assert.rejects(
			call(name, { triggerId: mine.id, revision: read.revision, ...args }),
			(e) => e.code === 'conflict',
			name,
		);
	assert.equal(r.bots.trigger(r.bot.id, mine.id).prompt, 'Edited');
	assert.equal(
		r.bots.firings(r.bot.id).find((f) => f.id === pending.id).outcome,
		'pending',
	);
});

test('creation is guarded by name while a trigger has it', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const create = (name) =>
		call('triggers_create', { draft: draft(undefined, { name }) });
	const [a, b] = await Promise.all([create('One'), create('Two')]);
	await call('triggers_update', {
		triggerId: a.trigger.id,
		revision: a.trigger.revision,
		draft: draft(undefined, { name: 'Renamed' }),
	});
	await create('One');
	await call('triggers_delete', {
		triggerId: b.trigger.id,
		revision: b.trigger.revision,
	});
	await create('Two');
	const same = [1, 2].map(
		() => r.triggers.create(r.bot.id, draft(undefined, { name: 'Same' })).id,
	);
	await assert.rejects(
		create('Same'),
		(e) => e.code === 'conflict' && e.message.includes(same.sort()[0]),
	);
});

test('a refused run or reset leaves the trigger and its memory alone', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const { trigger } = await call('triggers_create', { draft: draft() });
	const at = { triggerId: trigger.id, revision: trigger.revision };
	await assert.rejects(
		call('triggers_reset', { ...at, confirmed: false }),
		/Confirm/,
	);
	const enabled = r.service.assertEnabled;
	r.service.assertEnabled = () => {
		throw new Error('bot is disabled');
	};
	await assert.rejects(call('triggers_run', at), /disabled/);
	await assert.rejects(call('triggers_retry', at), /disabled/);
	r.service.assertEnabled = enabled;
	assert.equal(r.bots.trigger(r.bot.id, trigger.id).revision, trigger.revision);
	assert.equal(r.triggers.firings(r.bot.id).length, 0);
	const reset = await call('triggers_reset', { ...at, confirmed: true });
	assert.equal(reset.trigger.revision, trigger.revision + 1);
	await assert.rejects(
		call('triggers_reset', { ...at, confirmed: true }),
		/revision changed/,
	);
});

test('timed Run now admits before effects and checks backlog limits before admission', async (t) => {
	const r = await setup(t);
	const trigger = r.triggers.create(r.bot.id, draft());
	const observations = r.triggers.observations;
	const checkpoint = observations.checkpoint(trigger);
	await assert.rejects(
		r.triggers.runNow(r.bot.id, trigger.id, () => {
			throw new Error('Admission refused');
		}),
		/Admission refused/,
	);
	assert.deepEqual(observations.checkpoint(trigger), checkpoint);
	assert.deepEqual(observations.pending(r.bot.id), []);
	assert.deepEqual(r.triggers.firings(r.bot.id), []);
	observations.commit(trigger, checkpoint, Array(1000).fill({}), start, start);
	const full = observations.checkpoint(trigger);
	let admitted = false;
	await assert.rejects(
		r.triggers.runNow(r.bot.id, trigger.id, () => {
			admitted = true;
		}),
		/Pending source event limit/,
	);
	assert.equal(admitted, false);
	assert.deepEqual(observations.checkpoint(trigger), full);
	assert.equal(observations.pending(r.bot.id).length, 1000);
});

// @covers bot-message-log: Runtime tool refusals explain the arguments
test('runtime refusals name the wrong arguments and the accepted ones', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const refusal = async (name, args) => {
		try {
			await call(name, args);
		} catch (error) {
			assert.equal(error.code, 'validation');
			return error.message;
		}
		assert.fail(`${name} was accepted`);
	};
	assert.equal(
		await refusal('triggers_get', { id: 'x' }),
		'Invalid arguments for triggers_get: unexpected "id"; missing "triggerId". Accepted: triggerId, part, cursor. Required: triggerId.',
	);
	assert.match(
		await refusal('chat_post', { text: 'hi' }),
		/missing "key"\. Accepted: text, key, threadId, botId, mdx, attachments\. Required: text, key\./,
	);
	const { prompt: _prompt, ...rest } = draft();
	assert.match(
		await refusal('triggers_create', { draft: { ...rest, text: 'x' } }),
		/Invalid draft: unexpected "text"; missing "prompt"\. Accepted: .*prompt/,
	);
	assert.match(
		await refusal('triggers_create', { draft: 'x' }),
		/it must be an object, not a string/,
	);
	for (const args of [[], 'wrong', 42])
		assert.match(
			await refusal('chat_post', args),
			/it must be an object.*Accepted: text, key/,
		);
	const conditions = [
		[
			{ kind: 'every', minutes: 5 },
			/unexpected "minutes"; missing "intervalMs"/,
		],
		[{ kind: 'once' }, /missing "at"/],
		[{ kind: 'cron', expression: '* * * * *' }, /missing "cron"/],
		[{ kind: 'command', command: 'ls' }, /missing "intervalMs", "match"/],
		[{ kind: 'http', url: 'https://x.test' }, /missing "intervalMs"/],
		[{ kind: 'sse', url: 'https://x.test', match: {} }, /unexpected "match"/],
		[{ kind: 'files' }, /missing "path"/],
		[{ kind: 'weekly' }, /kind must be one of: once, every, cron/],
		[{}, /kind must be one of/],
		['{"kind":"every"}', /an object, not a string; kind must be one of/],
	];
	for (const [condition, expected] of conditions) {
		assert.match(await refusal('triggers_preview', { condition }), expected);
		assert.match(await refusal('triggers_test', { condition }), expected);
		assert.match(
			await refusal('triggers_create', { draft: draft(condition) }),
			expected,
		);
	}
	const many = Object.fromEntries(
		Array.from({ length: 500 }, (_, i) => [`${i}${'x'.repeat(5000)}`, 1]),
	);
	const bounded = await refusal('chat_list', many);
	assert.match(bounded, /and 492 more/);
	// The bridge cuts errors at 1,024 characters; the accepted list must survive.
	const escapes = Object.fromEntries(
		Array.from({ length: 20 }, (_, i) => [`${'\u0001'.repeat(100)}${i}`, 1]),
	);
	for (const message of [
		bounded,
		await refusal('chat_list', escapes),
		await refusal('triggers_create', { draft: escapes }),
	]) {
		assert.ok(message.length <= 1024, String(message.length));
		assert.match(message, /Required: .*\.$/);
	}
	// An inspect tool without permission is refused before its arguments.
	await assert.rejects(
		call('bots_list', { nonsense: 1 }),
		(e) => !/nonsense|Accepted/.test(e.message),
	);
	for (const args of [[], 'wrong', 42])
		await assert.rejects(
			call('bots_list', args),
			(e) => e.code === 'forbidden',
		);
	assert.equal(r.bots.triggers(r.bot.id).length, 0);
});

test('revocation during source protection prevents trigger creates and updates', async (t) => {
	for (const update of [false, true]) {
		let release;
		let entered;
		const protecting = new Promise((resolve) => {
			entered = resolve;
		});
		const r = await setup(t, {
			sources: {
				async protect(_botId, _triggerId, condition) {
					entered();
					await new Promise((resolve) => {
						release = resolve;
					});
					return condition;
				},
				async run() {},
			},
		});
		const original = update ? r.triggers.create(r.bot.id, draft()) : undefined;
		const before = r.bots.triggers(r.bot.id);
		const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
		const result = r.service.runtime.call(
			sessionId,
			update ? 'triggers_update' : 'triggers_create',
			{
				draft: draft({
					kind: 'http',
					url: 'https://example.test',
					intervalMs: MINUTE,
				}),
				...(original
					? { triggerId: original.id, revision: original.revision }
					: {}),
			},
		);
		await protecting;
		r.service.runtime.revoke(sessionId);
		release();
		await assert.rejects(result, /active/);
		assert.deepEqual(r.bots.triggers(r.bot.id), before);
	}
});

test('a run refused because its source is running consumes no revision', async (t) => {
	let release;
	const sources = {
		protect: async (_b, _t, s) => s,
		run: () =>
			new Promise((resolve) => {
				release = resolve;
			}),
	};
	const r = await setup(t, { sources });
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const { trigger } = await call('triggers_create', {
		draft: draft({
			kind: 'command',
			command: 'check',
			intervalMs: 5 * MINUTE,
			match: { kind: 'changed' },
		}),
	});
	const at = (revision) => ({ triggerId: trigger.id, revision });
	const running = call('triggers_run', at(trigger.revision));
	await flush();
	const held = r.bots.trigger(r.bot.id, trigger.id).revision;
	assert.equal(held, trigger.revision + 1);
	await assert.rejects(call('triggers_run', at(held)), /already running/);
	assert.equal(r.bots.trigger(r.bot.id, trigger.id).revision, held);
	release();
	await running;
});

test('listed source tools reach the trigger service and reset and retry are recorded', async (t) => {
	const r = await setup(t);
	const { sessionId, message } = await r.service.postUserMessage(
		r.bot.id,
		'Manage schedules',
		'manage',
	);
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const { trigger } = await call('triggers_create', { draft: draft() });
	const tested = await call('triggers_test', { condition: draft().condition });
	assert.match(tested.diagnostics, /Time source/);
	assert.deepEqual(await call('triggers_memory', { triggerId: trigger.id }), {
		total: 0,
		ids: [],
		next: null,
	});
	const reset = await call('triggers_reset', {
		triggerId: trigger.id,
		revision: trigger.revision,
		confirmed: true,
	});
	const retried = await call('triggers_retry', {
		triggerId: trigger.id,
		revision: reset.trigger.revision,
	});
	assert.equal(retried.trigger.revision, trigger.revision + 2);
	for (let i = 0; i < 5; i++) await flush();
	const tools = r.service.messages
		.list(r.bot.id, { threadId: message.id, limit: 25 })
		.items.map((m) => m.activity?.tool);
	assert.ok(tools.includes('triggers_reset'));
	assert.ok(tools.includes('triggers_retry'));
});

test('an oversized source test or memory page is cut, and an abort stops the test', async (t) => {
	let observed;
	let aborted = false;
	const sources = {
		protect: async (_b, _t, s) => s,
		run: async (_b, _s, options, observe) => {
			if (observed) return observe(observed);
			await new Promise((resolve) =>
				options.signal.addEventListener('abort', resolve, { once: true }),
			);
			aborted = true;
			throw new Error('Source cancelled');
		},
	};
	const r = await setup(t, { sources });
	const { sessionId } = await r.service.send(r.bot.id, 'Manage schedules');
	const condition = {
		kind: 'command',
		command: 'check',
		intervalMs: 5 * MINUTE,
		match: { kind: 'contains', text: 'x' },
	};
	const stop = new AbortController();
	const testing = r.service.runtime.call(
		sessionId,
		'triggers_test',
		{ condition },
		stop.signal,
	);
	await flush();
	stop.abort();
	await assert.rejects(testing);
	assert.equal(aborted, true);
	observed = { stdout: 'x"\\\n'.repeat(2000), stderr: '', exitCode: 0 };
	const cut = await r.service.runtime.call(sessionId, 'triggers_test', {
		condition,
	});
	assert.equal(cut.truncated, true);
	assert.ok(cut.diagnostics.length > 0);
	assert.ok(Buffer.byteLength(JSON.stringify(cut)) <= 8192);
	const { trigger } = await r.service.runtime.call(
		sessionId,
		'triggers_create',
		{ draft: draft() },
	);
	const stored = r.bots.trigger(r.bot.id, trigger.id);
	const ids = Array.from(
		{ length: 30 },
		(_, i) => `${i}-${'"'.repeat(i === 5 ? 4000 : 500)}`,
	);
	r.triggers.observations.commit(
		stored,
		{ ...r.triggers.observations.checkpoint(stored), ids },
		[],
		start,
		start,
	);
	const seen = [];
	let offset = 0;
	while (offset !== null) {
		const page = await r.service.runtime.call(sessionId, 'triggers_memory', {
			triggerId: trigger.id,
			offset,
		});
		seen.push(...page.ids.map((id) => Number.parseInt(id, 10)));
		offset = page.next;
	}
	assert.deepEqual(
		seen,
		ids.map((_, i) => i),
	);
});

test('no runtime tool or briefing speaks of a server revision', async (t) => {
	const r = await setup(t);
	const { sessionId } = await r.service.send(r.bot.id, 'Hello');
	const { BOT_RUNTIME_TOOLS } = await import('../dist/botService/runtime.js');
	assert.doesNotMatch(JSON.stringify(BOT_RUNTIME_TOOLS), /server revision/i);
	assert.doesNotMatch(
		r.service.runtime.briefing(sessionId),
		/server revision/i,
	);
});

// @covers bot-triggers: Bot trigger definition
test('6.1 idle trigger starts a new session through send; disabled trigger never fires; once stays queued after automatic disable', async (t) => {
	const r = await setup(t);
	const original = r.service.send.bind(r.service),
		sent = [];
	r.service.send = (...args) => {
		sent.push(args);
		return original(...args);
	};
	const trigger = r.triggers.create(
		r.bot.id,
		draft({ kind: 'once', at: start + MINUTE }),
	);
	r.triggers.create(
		r.bot.id,
		draft({ kind: 'every', intervalMs: 5 * MINUTE }, { enabled: false }),
	);
	await r.time.advance(start + MINUTE, r.engine);
	assert.equal(sent.length, 1);
	const session = [...r.sessions.each(r.bot.id)][0];
	assert.equal(session.origin.kind, 'trigger');
	assert.equal(session.origin.triggerId, trigger.id);
	assert.ok(r.turns[0].text.includes(trigger.prompt));
	assert.equal(
		r.triggers.list(r.bot.id).triggers.find((t) => t.id === trigger.id).enabled,
		false,
	);
	await finish(r, session.id);
	assert.equal(r.triggers.firings(r.bot.id)[0].outcome, 'completed');
	assert.equal(r.time.timers.size, 0);
});

// @covers bot-triggers: Bot trigger definition
test('6.1 validation rejects empty/oversize prompts, short intervals, malformed/never-matching cron, caps 50 per bot and confines ownership', async (t) => {
	const r = await setup(t);
	for (const [d, reason] of [
		[draft(undefined, { prompt: '' }), /prompt/],
		[draft(undefined, { prompt: '🦜'.repeat(8193) }), /prompt/],
		[draft({ kind: 'every', intervalMs: MINUTE / 2 }), /1 minutes/],
		[draft({ kind: 'cron', cron: '61 * * * *' }), /minute/i],
		[draft({ kind: 'cron', cron: '0 0 30 2 *' }), /never/],
	])
		assert.throws(() => r.triggers.create(r.bot.id, d), reason);
	for (let n = 0; n < 50; n++)
		r.triggers.create(r.bot.id, draft(undefined, { name: `trigger ${n}` }));
	assert.throws(() => r.triggers.create(r.bot.id, draft()), /50 triggers/);
	const another = r.bots.save({
		name: 'Other',
		agentId: agent.id,
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	const trigger = r.triggers.create(another.id, draft());
	assert.throws(
		() => r.triggers.update(r.bot.id, trigger.id, draft()),
		/not found/,
	);
	assert.throws(() => r.triggers.remove(r.bot.id, trigger.id), /not found/);
	assert.throws(
		() => r.triggers.enable(r.bot.id, trigger.id, true),
		/not found/,
	);
});

// @covers bot-triggers: Busy, overlapping, and missed firings
test('distinct firings from one busy trigger wait instead of being skipped and retain prompt snapshots', async (t) => {
	const r = await setup(t);
	const active = [];
	for (let n = 0; n < 4; n++)
		active.push(await r.service.send(r.bot.id, 'hold'));
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.time.advance(start + 5 * MINUTE, r.engine);
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(undefined, { prompt: 'new prompt' }),
	);
	await r.time.advance(start + 10 * MINUTE, r.engine);
	assert.equal(r.service.queue.list(r.bot.id).length, 2);
	assert.ok(r.triggers.firings(r.bot.id).every((f) => f.outcome === 'pending'));
	for (let n = 0; n < 19; n++) await r.triggers.runNow(r.bot.id, trigger.id);
	assert.equal(r.service.queue.list(r.bot.id).length, 20);
	assert.equal(
		r.triggers.observations
			.pending(r.bot.id)
			.filter(
				(e) => ![...r.sessions.each(r.bot.id)].some((s) => s.id === e.sessionId),
			).length,
		1,
	);
	await finish(r, active[0].sessionId);
	await flush();
	assert.ok(r.turns[4].text.includes(trigger.prompt));
	assert.equal(
		r.triggers.observations
			.pending(r.bot.id)
			.filter(
				(e) => ![...r.sessions.each(r.bot.id)].some((s) => s.id === e.sessionId),
			).length,
		0,
	);
});

test('6.1 trigger and subsequent user messages use fresh executions', async (t) => {
	const r = await setup(t);
	const chat = await r.service.send(r.bot.id, 'chat');
	await flush();
	await finish(r, chat.sessionId);
	const trigger = r.triggers.create(
		r.bot.id,
		draft({ kind: 'every', intervalMs: 60000 }),
	);
	const firing = await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	assert.equal(r.sessions.get(chat.sessionId).state, 'completed');
	await finish(r, firing.sessionId);
	const resumed = await r.service.send(r.bot.id, 'continue');
	await flush();
	assert.notEqual(resumed.sessionId, chat.sessionId);
	assert.equal(r.turns.at(-1).loadId, null);
});

// @covers bot-triggers: Busy, overlapping, and missed firings
test('6.1 disabling/deleting removes pending work; a queued once firing survives its automatic disable', async (t) => {
	const r = await setup(t);
	await r.service.send(r.bot.id, 'hold');
	for (let n = 0; n < 3; n++) await r.service.send(r.bot.id, 'hold');
	await flush();
	const a = r.triggers.create(r.bot.id, draft()),
		b = r.triggers.create(r.bot.id, draft());
	await r.triggers.runNow(r.bot.id, a.id);
	await r.triggers.runNow(r.bot.id, b.id);
	r.triggers.enable(r.bot.id, a.id, false);
	r.triggers.remove(r.bot.id, b.id);
	assert.equal(r.service.queue.list(r.bot.id).length, 0);
	assert.equal(r.triggers.firings(r.bot.id, a.id)[0].outcome, 'skipped');
	const once = r.triggers.create(
		r.bot.id,
		draft({ kind: 'once', at: start + MINUTE }),
	);
	await r.time.advance(start + MINUTE, r.engine);
	assert.equal(
		r.triggers.list(r.bot.id).triggers.find((t) => t.id === once.id).enabled,
		false,
	);
	assert.equal(r.service.queue.list(r.bot.id).length, 1);
});

// @covers bot-triggers: Triggers tab
test('6.1 Run now starts disabled triggers with run-now origin and leaves them disabled', async (t) => {
	const r = await setup(t);
	const trigger = r.triggers.create(
		r.bot.id,
		draft(undefined, { enabled: false }),
	);
	const firing = await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	assert.equal(r.sessions.get(firing.sessionId).origin.kind, 'run-now');
	assert.ok(r.turns[0].text.includes(trigger.prompt));
	assert.equal(r.triggers.list(r.bot.id).triggers[0].enabled, false);
});

for (const [failure, reason] of [
	['engine', 'container engine unavailable'],
	[
		'agent',
		'The bot agent did not answer its readiness check. The next run asks again.',
	],
	[
		'image',
		'The bot image could not be built. Open Build image to inspect the build log and retry.',
	],
])
	test(`6.1 startup failure is recorded: ${failure}`, async (t) => {
		const r = await setup(t);
		r.failures[failure] = true;
		const trigger = r.triggers.create(r.bot.id, draft());
		await r.triggers.runNow(r.bot.id, trigger.id);
		await flush();
		const firing = r.triggers.firings(r.bot.id)[0];
		assert.equal(firing.outcome, 'failed');
		assert.equal(firing.reason, reason);
	});

// @covers bot-triggers: Busy, overlapping, and missed firings
test('6.1 engine unavailable during startup produces a durable failed firing without a session', async (t) => {
	const r = await setup(t);
	r.failures.engine = true;
	await r.service.reconcile();
	const trigger = r.triggers.create(r.bot.id, draft());
	const result = await r.triggers.runNow(r.bot.id, trigger.id);
	assert.equal(result.sessionId, null);
	assert.equal(result.outcome, 'failed');
	assert.equal(result.reason, 'container engine unavailable');
	assert.equal(
		new BotStore(join(r.root, 'bots.json')).firings(r.bot.id)[0].reason,
		result.reason,
	);
});

// @covers bot-triggers: Schedule triggers
test('6.1 cron preview uses automation parser/zone, upcoming merges seven days and paginates equal timestamps', async (t) => {
	const r = await setup(t, { zone: 'Europe/London' });
	const cron = r.triggers.create(
		r.bot.id,
		draft({ kind: 'cron', cron: '0 9 * * 1-5' }),
	);
	assert.deepEqual(
		r.triggers.preview(cron.condition),
		[5, 6, 7, 8, 9].map((day) => Date.parse(`2026-01-0${day}T09:00:00Z`)),
	);
	r.triggers.create(
		r.bot.id,
		draft({ kind: 'every', intervalMs: HOUR }, { name: 'Hourly' }),
	);
	r.triggers.create(
		r.bot.id,
		draft({ kind: 'cron', cron: '0 9 * * *' }, { name: 'Daily' }),
	);
	const all = r.triggers.upcoming(r.bot.id, start, start + 7 * 24 * HOUR);
	assert.equal(all.next, null);
	assert.ok(all.firings.length > 168);
	assert.deepEqual(
		all.firings.map((f) => f.at),
		all.firings.map((f) => f.at).sort((a, b) => a - b),
	);
	const paged = [];
	let after;
	do {
		const page = r.triggers.upcoming(
			r.bot.id,
			start,
			start + 7 * 24 * HOUR,
			3,
			after,
		);
		paged.push(...page.firings);
		after = page.next ?? undefined;
	} while (after);
	assert.deepEqual(paged, all.firings);
});

for (const [label, at] of [
	['spring forward', '2026-03-29T00:30:00Z'],
	['fall back', '2026-10-25T00:30:00Z'],
])
	// @covers bot-triggers: Schedule semantics
	test(`6.1 every is elapsed through ${label}; save and enable reset anchor`, async (t) => {
		const r = await setup(t, {
			at: Date.parse(at),
			zone: 'Europe/London',
			autoComplete: true,
		});
		const anchor = r.time.now,
			trigger = r.triggers.create(
				r.bot.id,
				draft({ kind: 'every', intervalMs: HOUR }),
			);
		await r.time.advance(anchor + 2 * HOUR, r.engine);
		assert.deepEqual(
			r.triggers
				.firings(r.bot.id)
				.map((f) => f.firedAt)
				.sort((a, b) => a - b),
			[anchor + HOUR, anchor + 2 * HOUR],
		);
		await r.time.advance(anchor + 2 * HOUR + MINUTE, r.engine);
		r.triggers.update(
			r.bot.id,
			trigger.id,
			draft({ kind: 'every', intervalMs: HOUR }),
		);
		assert.equal(r.engine.armedFor, anchor + 3 * HOUR);
		r.triggers.enable(r.bot.id, trigger.id, false);
		assert.equal(r.time.timers.size, 0);
		await r.time.advance(anchor + 3 * HOUR, r.engine);
		r.triggers.enable(r.bot.id, trigger.id, true);
		assert.equal(r.engine.armedFor, anchor + 4 * HOUR);
	});

// @covers bot-triggers: Schedule semantics
test('6.1 restart keeps interval anchor, records missed firings until dismissed, disables missed once, never catches up', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-restart-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	const interval = first.triggers.create(
		first.bot.id,
		draft({ kind: 'every', intervalMs: 6 * HOUR }),
	);
	const once = first.triggers.create(
		first.bot.id,
		draft({ kind: 'once', at: start + HOUR }),
	);
	first.triggers.stop();
	first.engine.stop();
	const second = await setup(t, { root, keepRoot: true, at: start + 4 * HOUR });
	assert.equal(second.engine.armedFor, start + 6 * HOUR);
	assert.equal(second.turns.length, 0);
	assert.equal(second.bots.trigger(second.bot.id, once.id).missedCount, 1);
	assert.equal(second.bots.trigger(second.bot.id, once.id).enabled, false);
	second.triggers.stop();
	second.engine.stop();
	const third = await setup(t, { root, keepRoot: true, at: start + 19 * HOUR });
	assert.equal(
		third.bots.trigger(third.bot.id, interval.id).condition.anchor,
		start,
	);
	assert.equal(third.bots.trigger(third.bot.id, interval.id).missedCount, 3);
	assert.equal(third.bots.trigger(third.bot.id, once.id).missedCount, 1);
	assert.equal(third.turns.length, 0);
	assert.equal(third.engine.armedFor, start + 24 * HOUR);
	third.triggers.dismissMissed(third.bot.id, interval.id);
	assert.equal(
		new BotStore(join(root, 'bots.json')).trigger(third.bot.id, interval.id)
			.missedCount,
		0,
	);
});

// Recovery defaults to "skip", so this measures the count path only; a
// trigger set to replay its window still replays it one firing at a time.
// @covers bot-triggers: Missed firings are counted within a bound
test('6.1 recovering a per-minute cron after a long outage does not walk every missed firing', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-cron-cost-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	const trigger = first.triggers.create(
		first.bot.id,
		draft({ kind: 'cron', cron: '* * * * *' }),
	);
	first.triggers.stop();
	first.engine.stop();
	let calls = 0;
	const original = Intl.DateTimeFormat.prototype.formatToParts;
	Intl.DateTimeFormat.prototype.formatToParts = function (...args) {
		calls += 1;
		return original.apply(this, args);
	};
	let second;
	try {
		second = await setup(t, { root, keepRoot: true, at: start + 24 * HOUR });
	} finally {
		Intl.DateTimeFormat.prototype.formatToParts = original;
	}
	const recovered = second.bots.trigger(second.bot.id, trigger.id);
	assert.equal(
		recovered.missedCount,
		1_000,
		'a day of per-minute misses is capped at the bound',
	);
	assert.equal(recovered.missedLatest, start + 24 * HOUR);
	assert.ok(
		calls < 200_000,
		`cron recovery made ${calls} Intl calls; it must not enumerate every missed firing`,
	);
	second.triggers.stop();
	second.engine.stop();
});

test('6.1 sleep skips late bot ticks without changing the next deadline', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.time.wake(start + 16 * MINUTE + 1, r.engine);
	assert.equal(r.turns.length, 0);
	assert.equal(r.bots.trigger(r.bot.id, trigger.id).missedCount, 3);
	await r.time.wake(start + 30 * MINUTE + 500, r.engine);
	assert.equal(r.turns.length, 1);
	assert.equal(r.bots.trigger(r.bot.id, trigger.id).missedCount, 5);
	assert.equal(r.time.timers.size, 1);
	assert.equal(r.engine.armedFor, start + 35 * MINUTE);
});

const agentEntry = (id, state) => ({
	entryId: id,
	kind: 'root',
	provider: 'Fake',
	harness: 'Fake ACP',
	terminalSessionId: id,
	state,
});
const snapshot = (entries) => ({
	entries: Object.fromEntries(entries.map((e) => [e.entryId, e])),
});
test('project events are refused for new triggers and do not subscribe bots to workspace events', async (t) => {
	const r = await setup(t);
	assert.throws(
		() =>
			r.triggers.create(
				r.bot.id,
				draft({ kind: 'event', event: 'agent.needsInput' }),
			),
		/unsupported/,
	);
	assert.equal([...r.sessions.each(r.bot.id)].length, 0);
	const condition = {
		kind: 'files',
		path: '/home/bot/watch',
		debounceMs: 5000,
	};
	assert.deepEqual(r.triggers.preview(condition), []);
});

function backend() {
	let state;
	return {
		load: async () => state,
		commit: async (s) => {
			state = structuredClone(s);
		},
		backup: async () => {},
	};
}
// @covers bot-triggers: Automations keep their behaviour on the shared scheduler
test('6.1 bot and automation share one deadline and each fire once with unchanged automation log', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const repository = new AutomationRepository(backend(), {
		now: () => r.time.now,
	});
	await repository.load();
	await repository.upsert({
		id: 'hourly',
		name: 'Hourly',
		trigger: { kind: 'schedule', cron: '0 * * * *' },
		action: { kind: 'runCommand', command: 'true' },
	});
	const runLog = new AutomationRunLog(backend(), { now: () => r.time.now });
	const scheduler = new AutomationScheduler({
		engine: r.engine,
		repository,
		runLog,
		timeZone: 'UTC',
		clock: r.time.clock,
		controller: () => ({
			async start(request) {
				return runLog.record({
					runId: 'automation-run',
					automationId: 'hourly',
					triggerKind: 'schedule',
					firedAt: request.firedAt,
					startedBy: 'trigger',
					status: 'finished',
					outcome: 'succeeded',
					startedAt: request.firedAt,
					finishedAt: request.firedAt,
					durationMs: 0,
					suppressedEvents: 0,
				});
			},
		}),
	});
	await scheduler.start();
	t.after(() => scheduler.stop());
	r.triggers.create(r.bot.id, draft({ kind: 'cron', cron: '0 * * * *' }));
	assert.equal(r.time.timers.size, 1);
	await r.time.advance(start + HOUR, r.engine);
	assert.equal(r.turns.length, 1);
	assert.equal(runLog.get('automation-run').outcome, 'succeeded');
	assert.equal(runLog.get('automation-run').firedAt, start + HOUR);
	assert.equal(runLog.get('automation-run').suppressedEvents, 0);
});

test('6.1 bot deletion removes its triggers and firings; durable store recovers the previous committed trigger state', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(undefined, { prompt: 'changed' }),
	);
	const path = join(r.root, 'bots.json');
	writeFileSync(path, 'broken');
	const recovered = new BotStore(path);
	assert.equal(recovered.trigger(r.bot.id, trigger.id).prompt, trigger.prompt);
	assert.ok(readdirSync(r.root).some((n) => n.includes('.corrupt-')));
	// Continue using the in-memory canonical state after verifying recovery.
	r.triggers.enable(r.bot.id, trigger.id, false);
	await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	await r.service.remove(r.bot.id, false, true);
	const disk = JSON.parse(readFileSync(path, 'utf8'));
	assert.deepEqual(disk.triggers, []);
	assert.deepEqual(disk.firings, []);
});

test('6.1 new trigger protocol handlers reject unauthorized and capability-bound callers', async (t) => {
	const r = await setup(t);
	const registry = createBotOperations(r.service);
	for (const [operation, handler] of Object.entries({
		...registry.queries,
		...registry.commands,
	}).filter(([name]) => name.startsWith('bots.triggers.')))
		for (const context of [
			{ authScope: 'read' },
			{ authScope: 'write', claims: { capabilityId: 'token' } },
		])
			await assert.rejects(
				async () =>
					handler({
						envelope: { payload: { botId: r.bot.id } },
						context: {
							connectionId: 'conn',
							clientId: 'client',
							signal: new AbortController().signal,
							...context,
						},
					}),
				(e) => e.code === 'forbidden',
				operation,
			);
});

for (const action of ['disable', 'delete'])
	test(`6.1 ${action} while send awaits context cancels the firing before it can acquire a turn`, async (t) => {
		const r = await setup(t);
		const trigger = r.triggers.create(r.bot.id, draft());
		const original = r.service.memories.context.bind(r.service.memories);
		let entered, release;
		const started = new Promise((resolve) => {
			entered = resolve;
		});
		const gate = new Promise((resolve) => {
			release = resolve;
		});
		r.service.memories.context = async (bot) => {
			entered();
			await gate;
			return original(bot);
		};
		const sending = r.triggers.runNow(r.bot.id, trigger.id);
		await started;
		if (action === 'disable') r.triggers.enable(r.bot.id, trigger.id, false);
		else r.triggers.remove(r.bot.id, trigger.id);
		release();
		const firing = await sending;
		await flush();
		assert.equal(firing.outcome, 'skipped');
		assert.equal(firing.reason, 'cancelled');
		assert.equal(r.turns.length, 0);
		assert.equal(r.service.queue.list(r.bot.id).length, 0);
	});

test('restart restores queued accepted events with the same session and skips only orphan legacy firings', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-trigger-pending-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	await first.service.send(first.bot.id, 'hold');
	for (let n = 0; n < 3; n++) await first.service.send(first.bot.id, 'hold');
	await flush();
	const trigger = first.triggers.create(first.bot.id, draft());
	const pending = await first.triggers.runNow(first.bot.id, trigger.id);
	first.bots.putFiring({ ...pending, id: 'a'.repeat(24), sessionId: null });
	first.triggers.stop();
	first.engine.stop();
	const second = await setup(t, { root, keepRoot: true, at: start + MINUTE });
	await flush();
	const firings = second.triggers.firings(second.bot.id);
	assert.equal(firings.length, 2);
	assert.equal(firings.find((f) => f.id === 'a'.repeat(24)).outcome, 'skipped');
	const restored = firings.find((f) => f.id === pending.id);
	assert.equal(restored.sessionId, pending.sessionId);
	assert.equal(
		[...second.sessions.each(second.bot.id)]
			.filter((s) => s.id === pending.sessionId).length,
		1,
	);
	assert.equal(second.turns.length, 1);
});

test('all legacy project event kinds are rejected and stored definitions are retained disabled', async (t) => {
	const r = await setup(t);
	for (const event of [
		'agent.finished',
		'agent.needsInput',
		'agent.blocked',
		'terminal.needsAttention',
		'terminal.commandFinished',
		'terminal.idle',
		'project.opened',
		'project.closed',
		'device.connected',
	])
		assert.throws(
			() => r.triggers.create(r.bot.id, draft({ kind: 'event', event })),
			/unsupported/,
		);
	const trigger = r.triggers.create(r.bot.id, draft());
	r.bots.putTrigger({
		...trigger,
		condition: { kind: 'event', event: 'project.opened' },
	});
	const stored = new BotStore(join(r.root, 'bots.json')).triggers(r.bot.id)[0];
	assert.equal(stored.enabled, false);
	assert.match(stored.unsupported, /unsupported/);
});

test('generic command checks do not wake AI on nonmatches; tests leave memory unchanged and new items start independent sessions', async (t) => {
	let items = [{ id: 1 }, { id: 2 }];
	const calls = [];
	const sources = {
		protect: async (_b, _t, s) => s,
		async run(botId, source, options, observe) {
			calls.push({ botId, source, options });
			await observe({ stdout: JSON.stringify(items), stderr: '', exitCode: 0 });
		},
	};
	const r = await setup(t, { sources });
	const trigger = r.triggers.create(
		r.bot.id,
		draft({
			kind: 'command',
			command: 'list --json',
			intervalMs: 60000,
			match: { kind: 'items', items: '', identity: '/id' },
		}),
	);
	const test = await r.triggers.test(r.bot.id, trigger.condition, trigger.id);
	assert.equal(test.wouldFire, 2);
	assert.equal(r.triggers.memory(r.bot.id, trigger.id).total, 0);
	assert.equal(r.turns.length, 0);
	await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	assert.equal([...r.sessions.each(r.bot.id)].length, 2);
	assert.equal(r.triggers.memory(r.bot.id, trigger.id).total, 2);
	await r.time.advance(start + MINUTE, r.engine);
	await flush();
	assert.equal([...r.sessions.each(r.bot.id)].length, 2);
	items = [{ id: 1 }, { id: 3 }];
	await r.time.advance(start + 2 * MINUTE, r.engine);
	await flush();
	assert.equal([...r.sessions.each(r.bot.id)].length, 3);
	assert.ok(calls.every((c) => c.botId === r.bot.id));
	assert.equal(
		r.triggers.list(r.bot.id).triggers[0].health.lastSuccess,
		start + 2 * MINUTE,
	);
});

for (const [policy, checks] of [
	['skip', 0],
	['once', 1],
	['replay', 3],
])
	test(`source recovery ${policy} after server downtime`, async (t) => {
		let count = 0;
		const sources = {
			protect: async (_b, _t, s) => s,
			async run(_bot, _source, _options, observe) {
				count++;
				await observe({ stdout: 'unchanged', stderr: '', exitCode: 0 });
			},
		};
		const r = await setup(t, { sources });
		r.triggers.create(
			r.bot.id,
			draft(
				{
					kind: 'command',
					command: 'status',
					intervalMs: 60000,
					match: { kind: 'changed' },
				},
				{ recovery: policy },
			),
		);
		await r.time.wake(start + 3 * MINUTE + 10000, r.engine);
		await flush();
		await flush();
		await r.triggers.idle();
		assert.equal(count, checks);
		assert.equal(r.turns.length, 0);
	});

test('bot Disable persists, pauses checks and manual operations; Enable skips disabled-period work', async (t) => {
	let count = 0;
	const sources = {
		protect: async (_b, _t, s) => s,
		async run(_bot, _source, _options, observe) {
			count++;
			await observe({ stdout: 'ready', stderr: '', exitCode: 0 });
		},
	};
	const r = await setup(t, { sources });
	const trigger = r.triggers.create(
		r.bot.id,
		draft(
			{
				kind: 'command',
				command: 'check',
				intervalMs: 60000,
				match: { kind: 'contains', text: 'ready' },
			},
			{ recovery: 'replay' },
		),
	);
	r.service.enableBot(r.bot.id, false);
	assert.equal(
		new BotStore(join(r.root, 'bots.json')).get(r.bot.id).enabled,
		false,
	);
	await r.time.wake(start + 10 * MINUTE, r.engine);
	assert.equal(count, 0);
	await assert.rejects(r.triggers.runNow(r.bot.id, trigger.id), /disabled/);
	await assert.rejects(
		r.triggers.test(r.bot.id, trigger.condition),
		/disabled/,
	);
	await assert.rejects(r.service.send(r.bot.id, 'hello'), /disabled/);
	r.service.enableBot(r.bot.id, true);
	await r.time.advance(start + 11 * MINUTE, r.engine);
	await r.triggers.idle();
	assert.equal(count, 1);
	assert.equal(r.turns.length, 0);
});

test('a source disabled during asynchronous redaction cannot accept a late result; disabled-trigger Run now remains explicit', async (t) => {
	const sources = {
		protect: async (_b, _t, s) => s,
		run: async (_b, _s, _o, observe) =>
			observe({ stdout: 'ready', exitCode: 0 }),
	};
	const r = await setup(t, { sources });
	const trigger = r.triggers.create(
		r.bot.id,
		draft({
			kind: 'command',
			command: 'check',
			intervalMs: 60000,
			match: { kind: 'contains', text: 'ready' },
		}),
	);
	const original = r.service.redactMessage.bind(r.service);
	let release, entered;
	const arrived = new Promise((resolve) => (entered = resolve));
	const paused = new Promise((resolve) => (release = resolve));
	r.service.redactMessage = async (...args) => {
		entered();
		await paused;
		return original(...args);
	};
	const work = r.time.advance(start + MINUTE, r.engine);
	await arrived;
	r.triggers.enable(r.bot.id, trigger.id, false);
	release();
	await work;
	await r.triggers.idle();
	assert.equal(r.triggers.memory(r.bot.id, trigger.id).total, 0);
	assert.equal([...r.sessions.each(r.bot.id)].length, 0);
	r.service.redactMessage = original;
	await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	assert.equal([...r.sessions.each(r.bot.id)].length, 1);
	assert.equal(r.bots.trigger(r.bot.id, trigger.id).enabled, false);
});

test('continuous restart exposes its gap and resumes an SSE cursor without duplicate sessions', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-source-resume-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const cursors = [];
	const sources = {
		protect: async (_b, _t, s) => s,
		async run(_b, _s, options, observe) {
			cursors.push(options.cursor);
			await observe({ status: 'connected' });
			await observe({ eventId: 'stable-1', data: { id: 1 } });
			await new Promise((resolve) => {
				if (options.signal.aborted) resolve();
				else options.signal.addEventListener('abort', resolve, { once: true });
			});
		},
	};
	const first = await setup(t, { root, keepRoot: true, sources });
	first.triggers.create(
		first.bot.id,
		draft(
			{ kind: 'sse', url: 'https://fixture.invalid/events' },
			{ recovery: 'recover-available' },
		),
	);
	await flush();
	await flush();
	const trigger = first.bots.triggers(first.bot.id)[0];
	assert.equal(first.triggers.memory(first.bot.id, trigger.id).total, 1);
	first.triggers.stop();
	first.engine.stop();
	await first.triggers.idle();
	const second = await setup(t, {
		root,
		keepRoot: true,
		sources,
		at: start + MINUTE,
	});
	await flush();
	await flush();
	assert.equal(cursors.at(-1), 'stable-1');
	assert.match(
		second.triggers.list(second.bot.id).triggers[0].health.gap,
		/Server restarted/,
	);
	assert.equal(second.triggers.memory(second.bot.id, trigger.id).total, 1);
	assert.equal(second.triggers.firings(second.bot.id).length, 1);
});

const commandDraft = () =>
	draft({
		kind: 'command',
		command: 'poll.sh',
		intervalMs: 60000,
		match: { kind: 'items', items: '', identity: '/id' },
	});
for (const [label, stats, error, cause] of [
	[
		'at the process limit',
		{ PIDs: 1020, PidsLimit: 1024 },
		'The bot container has run out of processes (1020 of 1024). Restart the bot container.',
		'processes',
	],
	[
		'below the process limit',
		{ PIDs: 10, PidsLimit: 1024 },
		'The agent could not start a process (EAGAIN).',
		null,
	],
	[
		'without engine stats',
		new Error('stats down'),
		'The agent could not start a process (EAGAIN).',
		null,
	],
])
	// @covers bot-container-engine: EAGAIN without engine evidence is reported neutrally
	test(`a condition command that cannot spawn ${label} records the classified health error and cause`, async (t) => {
		const sources = {
			protect: async (_b, _t, s) => s,
			async run() {
				throw new Error(
					'OCI runtime exec failed: exec failed: unable to start container process: resource temporarily unavailable',
				);
			},
		};
		const r = await setup(t, { sources });
		r.driver.stats = stats;
		const trigger = r.triggers.create(r.bot.id, commandDraft());
		await r.time.advance(start + MINUTE, r.engine);
		await flush();
		const health = r.triggers
			.list(r.bot.id)
			.triggers.find((x) => x.id === trigger.id).health;
		assert.equal(health.state, 'failed');
		assert.equal(health.error, error);
		assert.equal(health.cause ?? null, cause);
	});

test('a condition that fails for an ordinary reason has no cause', async (t) => {
	const sources = {
		protect: async (_b, _t, s) => s,
		async run() {
			throw new Error('poll.sh exited 1');
		},
	};
	const r = await setup(t, { sources });
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await flush();
	const health = r.triggers
		.list(r.bot.id)
		.triggers.find((x) => x.id === trigger.id).health;
	assert.equal(health.error, 'poll.sh exited 1');
	assert.equal(health.cause ?? null, null);
});

test('a firing that cannot start records the structured cause on the firing and health', async (t) => {
	const r = await setup(t);
	const trigger = r.triggers.create(r.bot.id, draft());
	r.service.enableBot(r.bot.id, false);
	r.service.enableBot(r.bot.id, true);
	r.failures.agent = true;
	r.bots.save({ ...r.bots.get(r.bot.id), signIn: { kind: 'none' } });
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await flush();
	const firing = r.triggers
		.firings(r.bot.id)
		.find((f) => f.triggerId === trigger.id);
	assert.equal(firing.outcome, 'failed');
	assert.equal(firing.cause, 'agent');
	assert.equal(
		r.triggers.list(r.bot.id).triggers.find((x) => x.id === trigger.id).health
			.cause,
		'agent',
	);
});

const investigations = (r) =>
	[...r.sessions.each(r.bot.id)].filter((s) => s.origin.kind === 'failure');
async function settle(r) {
	for (let i = 0; i < 5; i++) {
		await r.service.failureFollowUps.idle(r.bot.id);
		await flush();
	}
}
// @covers bot-triggers: A firing's reason is bounded
test('a startup failure reason over 1 KiB fails the firing instead of wedging the bot (#1049)', async (t) => {
	const r = await setup(t);
	// The adapter check appends up to 1 KiB of stderr after its own prefix.
	const failure = adapterCheckFailure(
		new Error('adapter exited'),
		`Traceback (most recent call last):\n${'  File "adapter.py", line 1\n'.repeat(40)}`.slice(
			0,
			1024,
		),
	);
	assert.ok(Buffer.byteLength(failure.message) > 1024);
	r.failures.prepare = failure;
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.triggers.runNow(r.bot.id, trigger.id);
	await settle(r);
	const firing = r.triggers
		.firings(r.bot.id)
		.find((f) => f.origin === 'run-now');
	const execution = r.sessions.get(firing.sessionId);
	assert.equal(execution.state, 'failed');
	assert.equal(execution.reason, failure.message);
	assert.equal(firing.outcome, 'failed');
	assert.equal(
		firing.reason,
		Buffer.from(failure.message).subarray(0, 1024).toString('utf8'),
	);
	assert.equal(
		new BotStore(join(r.root, 'bots.json')).firings(r.bot.id)[0].reason,
		firing.reason,
	);
	assert.equal(investigations(r).length, 1);
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	// The bot is not blocked: the next firing starts an execution.
	r.failures.prepare = undefined;
	const next = await r.triggers.runNow(r.bot.id, trigger.id);
	await finish(r, next.sessionId);
	assert.ok(r.turns.some((turn) => turn.sessionId === next.sessionId));
});

// @covers bot-triggers: A firing's reason is bounded
test('every firing write bounds its reason; a stored oversized reason is still refused (#1049)', async (t) => {
	const r = await setup(t, { keepRoot: true });
	t.after(() => rmSync(r.root, { recursive: true, force: true }));
	const trigger = r.triggers.create(r.bot.id, draft());
	const firing = (id, reason) => ({
		id,
		botId: r.bot.id,
		triggerId: trigger.id,
		triggerName: trigger.name,
		firedAt: start,
		origin: 'trigger',
		outcome: 'failed',
		sessionId: null,
		reason,
	});
	// '€' is three bytes and '😀' four: each starts just before the 1 KiB boundary.
	const cases = [
		['y'.repeat(2048), 'y'.repeat(1024)],
		[`${'x'.repeat(1023)}€tail`, 'x'.repeat(1023)],
		[`${'x'.repeat(1022)}😀tail`, 'x'.repeat(1022)],
		['   \n\t', null],
		['', null],
		['\0\0', null],
		[`${' '.repeat(1024)}tail`, null],
		['bad\0reason', 'badreason'],
	];
	const ids = cases.map((_, i) => String(i).padStart(24, '0'));
	for (const [i, [reason]] of cases.entries())
		r.bots.putFiring(firing(ids[i], reason));
	const stored = new BotStore(join(r.root, 'bots.json')).firings(r.bot.id);
	cases.forEach(([, expected], i) => {
		const f = stored.find((x) => x.id === ids[i]);
		assert.equal(f.reason, expected);
		if (f.reason) {
			assert.ok(Buffer.byteLength(f.reason) <= 1024);
			assert.ok(!f.reason.includes('\uFFFD'));
		}
	});
	assert.throws(
		() => r.bots.putFiring(firing(ids[0], 42)),
		/invalid firing reason/,
	);
	// Loading is not bounded: a stored oversized reason is a corrupt file.
	const path = join(r.root, 'bots.json');
	const data = JSON.parse(readFileSync(path, 'utf8'));
	data.firings[0].reason = 'z'.repeat(2048);
	writeFileSync(path, JSON.stringify(data));
	rmSync(`${path}.previous`, { force: true });
	assert.throws(() => new BotStore(path));
});

test('a running execution with a long reason rewrites its firing once (#1049)', async (t) => {
	const r = await setup(t);
	const trigger = r.triggers.create(r.bot.id, draft());
	const started = await r.triggers.runNow(r.bot.id, trigger.id);
	for (let i = 0; i < 50 && !r.clients.has(started.sessionId); i++)
		await flush();
	assert.equal(r.sessions.get(started.sessionId).state, 'running');
	const writes = [];
	const put = r.bots.putFiring.bind(r.bots);
	r.bots.putFiring = (f) => {
		writes.push(f);
		return put(f);
	};
	const reason = 'w'.repeat(2048);
	r.sessions.patch(started.sessionId, { reason });
	r.sessions.patch(started.sessionId, { reason });
	await flush();
	const mine = writes.filter((f) => f.id === started.id);
	assert.equal(mine.length, 1);
	const firing = r.triggers.firings(r.bot.id).find((f) => f.id === started.id);
	assert.equal(firing.outcome, 'running');
	assert.equal(firing.reason, 'w'.repeat(1024));
});

// @covers bot-triggers: Firing bookkeeping does not fail its execution
test('a firing update that fails is logged and does not fail its execution (#1049)', async (t) => {
	const r = await setup(t);
	const first = r.triggers.create(r.bot.id, draft());
	const second = r.triggers.create(r.bot.id, { ...draft(), name: 'Second' });
	const a = await r.triggers.runNow(r.bot.id, first.id);
	const b = await r.triggers.runNow(r.bot.id, second.id);
	for (let i = 0; i < 50 && !r.clients.has(a.sessionId); i++) await flush();
	const firingOf = (id) =>
		r.triggers.firings(r.bot.id).find((f) => f.id === id);
	const before = firingOf(a.id);
	const logged = [];
	t.mock.method(console, 'error', (line) => logged.push(String(line)));
	const unhandled = [];
	const onUnhandled = (e) => unhandled.push(e);
	process.on('unhandledRejection', onUnhandled);
	t.after(() => process.off('unhandledRejection', onUnhandled));
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const put = r.bots.putFiring.bind(r.bots);
	const broken = new Set([a.id, b.id]);
	r.bots.putFiring = (f) => {
		if (broken.has(f.id)) throw new Error('disk full');
		return put(f);
	};
	// The second firing falls behind, then is caught up by the same sync in
	// which the first firing's write fails.
	r.sessions.patch(b.sessionId, { reason: 'second reason' });
	broken.delete(b.id);
	r.sessions.patch(a.sessionId, {
		state: 'failed',
		reason: 'agent crashed',
		endedAt: r.time.now,
	});
	await r.triggers.drain(r.bot.id);
	await flush();
	const execution = r.sessions.get(a.sessionId);
	assert.equal(execution.state, 'failed');
	assert.equal(execution.reason, 'agent crashed');
	assert.deepEqual(firingOf(a.id), before);
	assert.equal(firingOf(b.id).reason, 'second reason');
	assert.ok(
		logged.some(
			(l) =>
				l.includes('bot trigger firing update failed') &&
				l.includes(`bot=${r.bot.id}`) &&
				l.includes(`firing=${a.id}`) &&
				l.includes('disk full'),
		),
	);
	assert.deepEqual(unhandled, []);
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	// The ended execution never changes again; the retry catches the firing up.
	broken.clear();
	t.mock.timers.tick(30_000);
	assert.equal(firingOf(a.id).outcome, 'failed');
	assert.equal(firingOf(a.id).reason, 'agent crashed');
});

test('a firing a failed sync left behind is caught up at start (#1049)', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const r = await setup(t, { root, keepRoot: true, autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	t.mock.method(console, 'error', () => {});
	const put = r.bots.putFiring.bind(r.bots);
	let failures = 0;
	r.bots.putFiring = (f) => {
		if (f.triggerId === trigger.id && f.outcome === 'completed') {
			failures++;
			throw new Error('disk full');
		}
		return put(f);
	};
	const started = await r.triggers.runNow(r.bot.id, trigger.id);
	for (
		let i = 0;
		i < 50 && r.sessions.get(started.sessionId).state !== 'completed';
		i++
	)
		await flush();
	assert.equal(r.sessions.get(started.sessionId).state, 'completed');
	assert.ok(failures > 0);
	assert.equal(
		r.triggers.firings(r.bot.id).find((f) => f.id === started.id).outcome,
		'running',
	);
	r.triggers.stop();
	const again = await setup(t, { root, keepRoot: true });
	const firing = again.triggers
		.firings(again.bot.id)
		.find((f) => f.id === started.id);
	assert.equal(firing.outcome, 'completed');
});

function switchable() {
	const state = { fail: true, error: 'poll.sh exited 1' };
	return {
		state,
		sources: {
			protect: async (_b, _t, s) => s,
			async run(_bot, _source, _options, observe) {
				if (state.fail) throw new Error(state.error);
				await observe({ stdout: '[]', stderr: '', exitCode: 0 });
			},
		},
	};
}
const healthOf = (r, trigger) =>
	r.triggers.list(r.bot.id).triggers.find((x) => x.id === trigger.id).health;

test('a condition failure episode wakes the bot once until a check succeeds', async (t) => {
	const s = switchable();
	const r = await setup(t, { sources: s.sources });
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	assert.equal(investigations(r).length, 1);
	const [ref] = investigations(r)[0].origin.failures;
	assert.deepEqual(
		{
			kind: ref.kind,
			triggerId: ref.triggerId,
			triggerName: ref.triggerName,
			reason: ref.reason,
		},
		{
			kind: 'condition',
			triggerId: trigger.id,
			triggerName: 'Nightly',
			reason: 'poll.sh exited 1',
		},
	);
	await finish(r, investigations(r)[0].id);
	// failed → checking → failed is one episode.
	await r.time.advance(start + 2 * MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, trigger).state, 'failed');
	assert.equal(investigations(r).length, 1);
	// Recovery ends the episode; the next failure starts a new one.
	s.state.fail = false;
	await r.time.advance(start + 3 * MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, trigger).state, 'healthy');
	s.state.fail = true;
	await r.time.advance(start + 4 * MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, trigger).state, 'failed');
	assert.equal(investigations(r).length, 2);
});

test('a restart during a condition failure episode does not wake the bot again', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-episode-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const s = switchable();
	const first = await setup(t, {
		root,
		keepRoot: true,
		sources: s.sources,
		autoComplete: true,
	});
	const trigger = first.triggers.create(first.bot.id, commandDraft());
	await first.time.advance(start + MINUTE, first.engine);
	await settle(first);
	assert.equal(investigations(first).length, 1);
	first.triggers.stop();
	first.engine.stop();
	await first.service.shutdown();
	const second = await setup(t, {
		root,
		keepRoot: true,
		sources: s.sources,
		at: start + 2 * MINUTE,
		autoComplete: true,
	});
	await second.time.advance(start + 4 * MINUTE, second.engine);
	await settle(second);
	assert.equal(healthOf(second, trigger).state, 'failed');
	assert.equal(investigations(second).length, 1);
});

test('a condition check that fails because the container is out of processes does not wake the bot', async (t) => {
	const s = switchable();
	s.state.error =
		'OCI runtime exec failed: exec failed: unable to start container process: resource temporarily unavailable';
	const r = await setup(t, { sources: s.sources });
	r.driver.stats = { PIDs: 1020, PidsLimit: 1024 };
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, trigger).cause, 'processes');
	assert.equal(investigations(r).length, 0);
});

test('a firing that cannot start a session is reported exactly once', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	const original = r.service.send.bind(r.service);
	let failNext = true;
	r.service.send = async (...args) => {
		if (failNext && args[3]?.kind === 'trigger') {
			failNext = false;
			throw new Error('The bot queue rejected this firing.');
		}
		return original(...args);
	};
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, trigger).state, 'failed');
	const listed = investigations(r).flatMap((s) => s.origin.failures);
	assert.equal(listed.length, 1);
	assert.equal(listed[0].kind, 'firing');
	assert.equal(listed[0].sessionId, null);
	assert.equal(listed[0].triggerId, trigger.id);
	assert.match(listed[0].firingId, /^[a-z0-9]{24}$/);
});

test('a failed trigger execution wakes the bot once, naming the execution and trigger', async (t) => {
	const r = await setup(t);
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await flush();
	const run = [...r.sessions.each(r.bot.id)]
		.find((s) => s.origin.kind === 'trigger');
	r.sessions.patch(run.id, {
		state: 'failed',
		reason: 'script.sh: line 3: jq: not found',
		endedAt: r.time.now,
		open: false,
	});
	await settle(r);
	const listed = investigations(r).flatMap((s) => s.origin.failures);
	assert.equal(listed.length, 1);
	assert.equal(listed[0].kind, 'execution');
	assert.equal(listed[0].sessionId, run.id);
	assert.equal(listed[0].triggerId, trigger.id);
	assert.equal(listed[0].reason, 'script.sh: line 3: jq: not found');
});

const triggerRuns = (r) =>
	[...r.sessions.each(r.bot.id)]
		.filter((s) => s.origin.kind === 'trigger')
		.sort((a, b) => a.startedAt - b.startedAt);
const captureErrors = (t) => {
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	return logged;
};
test('an engine error while ending a completed trigger turn does not block later firings', async (t) => {
	const logged = captureErrors(t);
	const r = await setup(t, { keepRoot: true });
	t.after(() => rmSync(r.root, { recursive: true, force: true }));
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 1;
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [first] = triggerRuns(r);
	assert.ok(first, 'the first firing started a session');
	await finish(r, first.id);
	await flush();
	// The agent answered; only the post-turn kill exec failed.
	assert.equal(r.sessions.get(first.id).state, 'completed');
	const stored = new BotSessionStore(
		join(r.root, 'sessions'),
		r.time.clock,
		() => r.time.now,
	).get(first.id);
	assert.match(
		stored.runnerOutput,
		/Cleanup failed: .*container process failed/,
	);
	assert.equal(stored.state, 'completed');
	assert.ok(
		logged.some(
			(l) => l.includes('bot cleanup failed') && l.includes(first.id),
		),
	);
	await r.time.advance(start + 10 * MINUTE, r.engine);
	await flush();
	assert.equal(triggerRuns(r).length, 2, 'the next firing started a session');
	assert.equal(r.turns.length, 2, 'the next firing reached the agent');
});

test('a turn that fails cleanup is revoked and the next turn can use the shell', async (t) => {
	captureErrors(t);
	const r = await setup(t);
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 1;
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [first] = triggerRuns(r);
	r.service.runtime.assert(first.id);
	await finish(r, first.id);
	await flush();
	assert.throws(() => r.service.runtime.assert(first.id), /no longer active/);
	await r.time.advance(start + 10 * MINUTE, r.engine);
	await flush();
	const second = triggerRuns(r)[1];
	r.service.runtime.assert(second.id);
});

test('stopped turns keep their outcome when cleanup fails', async (t) => {
	captureErrors(t);
	const r = await setup(t);
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 2;
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [first] = triggerRuns(r);
	await assert.rejects(r.service.stop(r.bot.id, first.id), /cleanup failed/);
	await flush();
	assert.equal(r.sessions.get(first.id).state, 'stopped');
	assert.match(r.sessions.get(first.id).runnerOutput, /Cleanup failed:/);
	await r.time.advance(start + 10 * MINUTE, r.engine);
	const second = triggerRuns(r)[1];
	await assert.rejects(r.service.stop(r.bot.id, second.id), /cleanup failed/);
	await flush();
	assert.equal(r.sessions.get(second.id).state, 'stopped');
	// Two failures: the bot still admits work.
	await r.time.advance(start + 15 * MINUTE, r.engine);
	assert.equal(triggerRuns(r).length, 3);
});

test('three consecutive cleanup failures block the bot without waking a failure investigation', async (t) => {
	captureErrors(t);
	const r = await setup(t);
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 3;
	for (const n of [1, 2, 3]) {
		await r.time.advance(start + n * 5 * MINUTE, r.engine);
		await finish(r, triggerRuns(r).at(-1).id);
		await flush();
	}
	await settle(r);
	const [a, b, c] = triggerRuns(r);
	assert.equal(r.sessions.get(a.id).state, 'completed');
	assert.equal(r.sessions.get(b.id).state, 'completed');
	const blocked = r.sessions.get(c.id);
	assert.equal(blocked.state, 'failed');
	assert.equal(blocked.cause, 'engine');
	assert.equal(
		blocked.reason,
		'bot blocked after 3 consecutive cleanup failures',
	);
	assert.equal(investigations(r).length, 0);
	// The engine still cannot end those process groups: work stays refused.
	const exec = r.driver.exec;
	r.driver.exec = async (container, args, options) => {
		if (args[0] === 'terminay-run' && args[1] === '--kill')
			throw new Error('container process failed');
		return exec.call(r.driver, container, args, options);
	};
	await r.time.advance(start + 20 * MINUTE, r.engine);
	await flush();
	assert.equal(r.turns.length, 3, 'the fourth firing never reached the agent');
	await assert.rejects(
		r.service.send(r.bot.id, 'hello?'),
		/could not be cleaned up/,
	);
	assert.equal(r.turns.length, 3, 'a chat message never reached the agent');
	// The engine recovers: the next message retries the cleanup and runs.
	r.driver.exec = exec;
	await r.service.send(r.bot.id, 'hello?');
	await flush();
	// The chat message runs; the trigger's missed firing may also recover.
	assert.ok(r.turns.length >= 4, 'the bot recovered without a restart');
});

test('a cleanup error is redacted with the bot secrets in runner output and logs', async (t) => {
	const logged = captureErrors(t);
	const r = await setup(t);
	r.service.redactMessage = async (_bot, v) =>
		v.split('s3cret').join('[redacted]');
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 1;
	r.failures.killMessage = 'exec failed with token s3cret';
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [first] = triggerRuns(r);
	await finish(r, first.id);
	await flush();
	const output = r.sessions.get(first.id).runnerOutput;
	assert.match(output, /Cleanup failed: .*\[redacted\]/);
	assert.doesNotMatch(output, /s3cret/);
	assert.ok(logged.some((l) => l.includes('[redacted]')));
	assert.ok(logged.every((l) => !l.includes('s3cret')));
});

test('reconciliation unblocks a blocked bot only after ending every session process group', async (t) => {
	captureErrors(t);
	const r = await setup(t);
	r.triggers.create(r.bot.id, draft());
	r.failures.kill = 3;
	for (const n of [1, 2, 3]) {
		await r.time.advance(start + n * 5 * MINUTE, r.engine);
		await finish(r, triggerRuns(r).at(-1).id);
		await flush();
	}
	r.service.hooks.environment.state = () => 'running';
	const exec = r.driver.exec.bind(r.driver);
	const killAll = [];
	let failKillAll = true;
	r.driver.exec = async (container, args, options) => {
		if (args[1] === '--kill-all') {
			killAll.push(options);
			if (failKillAll) throw new Error('engine operation deadline exceeded');
		}
		return exec(container, args, options);
	};
	await r.service.reconcile();
	await assert.rejects(r.service.send(r.bot.id, 'still blocked?'));
	failKillAll = false;
	await r.service.reconcile();
	await r.service.send(r.bot.id, 'unblocked');
	assert.ok(killAll.every((o) => o.deadlineMs === 5 * MINUTE));
	assert.ok(killAll.length >= 2);
});

test('a condition check that cannot reach the engine records the engine cause and does not wake the bot', async (t) => {
	const { EngineCommandError } = await import('../dist/botService/index.js');
	const sources = {
		protect: async (_b, _t, s) => s,
		async run() {
			throw new EngineCommandError('not-running', 'bot engine unavailable');
		},
	};
	const r = await setup(t, { sources });
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	const health = healthOf(r, trigger);
	assert.equal(health.state, 'failed');
	assert.equal(health.error, 'bot engine unavailable');
	assert.equal(health.cause, 'engine');
	assert.equal(investigations(r).length, 0);
});

// ── Interrupted polled checks are retried once ──────────────────────────────
function interrupted(stderr = '', exitCode = 1, cleaned = true) {
	const error = new SourceRunError(
		'interrupted',
		'Source check was interrupted before it reported',
		{ exitCode, stderr },
	);
	error.cleaned = cleaned;
	return error;
}
const ended = (outcome, message, exitCode = null) =>
	Object.assign(
		new SourceRunError(outcome, message, { exitCode, stderr: '' }),
		{
			cleaned: true,
		},
	);
// Each check takes the next planned outcome: an Error to throw, a function to
// await, or (when the plan is empty) a successful empty observation.
function planned(outcomes) {
	const state = { runs: 0, active: 0, maxActive: 0, plan: [...outcomes] };
	return {
		state,
		sources: {
			protect: async (_b, _t, s) => s,
			async run(_bot, _source, options, observe) {
				state.runs++;
				state.active++;
				state.maxActive = Math.max(state.maxActive, state.active);
				try {
					const next = state.plan.length ? state.plan.shift() : 'ok';
					if (typeof next === 'function') await next(options);
					else if (next instanceof Error) throw next;
					await observe({ stdout: '[]', stderr: '', exitCode: 0 });
				} finally {
					state.active--;
				}
			},
		},
	};
}
async function retrySetup(t, outcomes, delay = 0) {
	const p = planned(outcomes);
	const r = await setup(t, { sources: p.sources });
	r.triggers.sourceRetryDelayMs = delay;
	return { r, p };
}
const waitFor = async (fn) => {
	for (let i = 0; i < 200 && !fn(); i++)
		await new Promise((resolve) => setTimeout(resolve, 5));
};

// @covers bot-failure-follow-up: A recovered interruption does not wake the bot
// @covers bot-triggers: An interrupted polled check is retried once
test('an interrupted command check that recovers on retry is healthy and wakes nobody', async (t) => {
	const { r, p } = await retrySetup(t, [interrupted('vm frozen')]);
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(
		() => p.state.runs === 2 && healthOf(r, trigger).state === 'healthy',
	);
	await settle(r);
	assert.equal(p.state.runs, 2);
	assert.equal(healthOf(r, trigger).state, 'healthy');
	assert.equal(investigations(r).length, 0);
});

test('an interrupted HTTP check is retried once too', async (t) => {
	const { r, p } = await retrySetup(t, [interrupted()]);
	const trigger = r.triggers.create(
		r.bot.id,
		draft({
			kind: 'http',
			url: 'https://example.test',
			intervalMs: 60000,
			match: { kind: 'changed' },
		}),
	);
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => p.state.runs === 2);
	await settle(r);
	assert.equal(p.state.runs, 2);
	assert.notEqual(healthOf(r, trigger).state, 'failed');
	assert.equal(investigations(r).length, 0);
});

// @covers bot-failure-follow-up: A recovered interruption does not wake the bot
// @covers bot-triggers: An interrupted polled check is retried once
test('a check interrupted twice fails with the second reason and wakes the bot once', async (t) => {
	const { r, p } = await retrySetup(t, [
		interrupted('first'),
		interrupted('second', 137),
	]);
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => healthOf(r, trigger).state === 'failed');
	await settle(r);
	assert.equal(p.state.runs, 2);
	const health = healthOf(r, trigger);
	assert.equal(health.state, 'failed');
	assert.equal(
		health.error,
		'Source check was interrupted before it reported (exit 137): second',
	);
	assert.doesNotMatch(health.error, /recreate/i);
	assert.equal(investigations(r).length, 1);
	const [ref] = investigations(r)[0].origin.failures;
	assert.equal(ref.triggerId, trigger.id);
	assert.match(ref.reason, /interrupted before it reported/);
});

for (const [label, error] of [
	['deadline', ended('deadline', 'Source check exceeded its 55 s limit')],
	[
		'not-executable worker',
		ended('not-executable', 'The source worker could not be executed', 127),
	],
	['uncleaned interruption', interrupted('', 1, false)],
	['ordinary failure', new Error('poll.sh exited 1')],
])
	test(`a ${label} is not retried`, async (t) => {
		const { r, p } = await retrySetup(t, [error]);
		const trigger = r.triggers.create(r.bot.id, commandDraft());
		await r.time.advance(start + MINUTE, r.engine);
		await waitFor(() => healthOf(r, trigger).state === 'failed');
		await settle(r);
		assert.equal(p.state.runs, 1);
		assert.equal(healthOf(r, trigger).state, 'failed');
	});

test('a trigger test is never retried', async (t) => {
	const { r, p } = await retrySetup(t, [interrupted()]);
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.triggers
		.test(r.bot.id, trigger.condition, trigger.id)
		.catch(() => {});
	assert.equal(p.state.runs, 1);
});

for (const [label, act] of [
	[
		'the trigger is disabled',
		(r, id) => r.triggers.enable(r.bot.id, id, false),
	],
	['the trigger is deleted', (r, id) => r.triggers.remove(r.bot.id, id)],
	['the bot is disabled', (r) => r.service.enableBot(r.bot.id, false)],
	[
		'the trigger is edited',
		(r, id) => r.triggers.update(r.bot.id, id, commandDraft()),
	],
])
	// @covers bot-triggers: A pending retry is cancelled with its trigger
	test(`a pending retry is cancelled when ${label}`, async (t) => {
		const { r, p } = await retrySetup(t, [interrupted()], 60_000);
		const trigger = r.triggers.create(r.bot.id, commandDraft());
		await r.time.advance(start + MINUTE, r.engine);
		await waitFor(() => healthOf(r, trigger)?.state === 'retrying');
		assert.equal(healthOf(r, trigger).state, 'retrying');
		assert.ok(healthOf(r, trigger).nextRetry > r.time.now);
		act(r, trigger.id);
		await new Promise((resolve) => setTimeout(resolve, 50));
		await settle(r);
		assert.equal(p.state.runs, 1);
		assert.equal(investigations(r).length, 0);
	});

// @covers bot-triggers: A pending retry is cancelled with its trigger
test('a scheduled check due during the retry never overlaps it', async (t) => {
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const { r, p } = await retrySetup(t, [interrupted(), () => gate]);
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => p.state.runs === 2);
	await r.time.advance(start + 3 * MINUTE, r.engine);
	await flush();
	assert.equal(p.state.maxActive, 1);
	release();
	await waitFor(() => healthOf(r, trigger).state === 'healthy');
	await settle(r);
	assert.equal(p.state.maxActive, 1);
});

// @covers bot-triggers: Source run reasons include bounded redacted diagnostics
test('stderr in a failed check reason is redacted with the bot secrets before it is stored', async (t) => {
	const { r } = await retrySetup(t, [
		interrupted('token s3cret leaked'),
		interrupted('again s3cret'),
	]);
	r.service.redactMessage = async (_bot, v) =>
		v.split('s3cret').join('[redacted]');
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => healthOf(r, trigger).state === 'failed');
	await settle(r);
	assert.equal(
		healthOf(r, trigger).error,
		'Source check was interrupted before it reported (exit 1): again [redacted]',
	);
	assert.match(investigations(r)[0].origin.failures[0].reason, /\[redacted\]/);
	assert.doesNotMatch(JSON.stringify(investigations(r)[0].origin), /s3cret/);
});

test('stderr is omitted when redaction is unavailable', async (t) => {
	const { r } = await retrySetup(t, [
		interrupted('secret'),
		interrupted('secret'),
	]);
	const redact = r.service.redactMessage.bind(r.service);
	r.service.redactMessage = async (bot, v) => {
		if (v.includes('secret')) throw new Error('no lease');
		return redact(bot, v);
	};
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => healthOf(r, trigger).state === 'failed');
	assert.equal(
		healthOf(r, trigger).error,
		'Source check was interrupted before it reported (exit 1)',
	);
});

test('an interruption with process-limit evidence keeps the processes cause and is not retried', async (t) => {
	const { r, p } = await retrySetup(t, [
		interrupted('bash: fork: Resource temporarily unavailable'),
	]);
	r.driver.stats = { PIDs: 1020, PidsLimit: 1024 };
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await waitFor(() => healthOf(r, trigger).state === 'failed');
	await settle(r);
	assert.equal(p.state.runs, 1);
	assert.equal(healthOf(r, trigger).cause, 'processes');
	assert.equal(investigations(r).length, 0);
});

// @covers bot-failure-follow-up: A recovered interruption does not wake the bot
test('during an open failure episode, a recovered interruption ends the episode without a new wake', async (t) => {
	const { r, p } = await retrySetup(t, [
		new Error('poll.sh exited 1'),
		interrupted(),
	]);
	const trigger = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	assert.equal(investigations(r).length, 1);
	await finish(r, investigations(r)[0].id);
	await r.time.advance(start + 2 * MINUTE, r.engine);
	await waitFor(
		() => p.state.runs === 3 && healthOf(r, trigger).state === 'healthy',
	);
	await settle(r);
	assert.equal(healthOf(r, trigger).state, 'healthy');
	assert.equal(investigations(r).length, 1);
	// The episode ended, so a later failure starts a new one.
	p.state.plan.push(new Error('poll.sh exited 1'));
	await r.time.advance(start + 3 * MINUTE, r.engine);
	await settle(r);
	assert.equal(investigations(r).length, 2);
});

// @covers bot-triggers: Trigger health agrees with whether the trigger can fire
test('an enabled trigger never reports disabled health, before or after it is toggled', async (t) => {
	const r = await setup(t, { sources: switchable().sources });
	const interval = r.triggers.create(r.bot.id, draft());
	const command = r.triggers.create(r.bot.id, commandDraft());
	// Freshly created and enabled, before anything has been checked or fired.
	assert.equal(healthOf(r, interval).state, 'waiting');
	assert.equal(healthOf(r, command).state, 'waiting');
	for (const trigger of [interval, command]) {
		r.triggers.enable(r.bot.id, trigger.id, false);
		assert.equal(healthOf(r, trigger).state, 'disabled');
		r.triggers.enable(r.bot.id, trigger.id, true);
		assert.equal(healthOf(r, trigger).state, 'waiting');
	}
	// Disabling the bot disables its triggers' health; enabling it restores it.
	r.service.enableBot(r.bot.id, false);
	assert.equal(healthOf(r, interval).state, 'disabled');
	r.service.enableBot(r.bot.id, true);
	assert.equal(healthOf(r, interval).state, 'waiting');
	// An interval trigger that has fired is still not reported as disabled.
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await settle(r);
	assert.notEqual(healthOf(r, interval).state, 'disabled');
});

// @covers bot-triggers: Trigger health agrees with whether the trigger can fire
test('disabled health follows the trigger and bot switches, and specific states survive', async (t) => {
	const s = switchable();
	const r = await setup(t, { sources: s.sources });
	// Created disabled.
	const off = r.triggers.create(r.bot.id, draft(undefined, { enabled: false }));
	assert.equal(healthOf(r, off).state, 'disabled');
	// A checkpoint stored as `disabled` for an active trigger lists as waiting.
	const interval = r.triggers.create(r.bot.id, draft());
	r.triggers.observations.update(interval, (c) => {
		c.health = { ...c.health, state: 'disabled' };
	});
	assert.equal(healthOf(r, interval).state, 'waiting');
	// Retrying a schedule trigger, which runs no check, leaves it waiting.
	r.triggers.retry(r.bot.id, interval.id);
	assert.equal(healthOf(r, interval).state, 'waiting');
	// A failed command trigger stays failed in listings and across a bot pause.
	const failing = r.triggers.create(r.bot.id, commandDraft());
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, failing).state, 'failed');
	r.service.enableBot(r.bot.id, false);
	assert.equal(healthOf(r, failing).state, 'disabled');
	// Enabling a trigger while its bot is off keeps it disabled.
	r.triggers.enable(r.bot.id, off.id, true);
	assert.equal(healthOf(r, off).state, 'disabled');
	r.service.enableBot(r.bot.id, true);
	assert.equal(healthOf(r, failing).state, 'failed');
	assert.equal(healthOf(r, off).state, 'waiting');
	// A healthy state likewise survives listing and a bot pause.
	s.state.fail = false;
	await r.time.advance(start + 3 * MINUTE, r.engine);
	await settle(r);
	assert.equal(healthOf(r, failing).state, 'healthy');
	r.service.enableBot(r.bot.id, false);
	r.service.enableBot(r.bot.id, true);
	assert.equal(healthOf(r, failing).state, 'healthy');
	// Retrying a source trigger never passes through disabled.
	r.triggers.retry(r.bot.id, failing.id);
	assert.notEqual(healthOf(r, failing).state, 'disabled');
	await settle(r);
	assert.notEqual(healthOf(r, failing).state, 'disabled');
});

// @covers bot-triggers: Trigger health agrees with whether the trigger can fire
test('a once trigger reports disabled health after it fires', async (t) => {
	const r = await setup(t);
	const once = r.triggers.create(
		r.bot.id,
		draft({ kind: 'once', at: start + MINUTE }),
	);
	assert.equal(healthOf(r, once).state, 'waiting');
	await r.time.advance(start + MINUTE, r.engine);
	await settle(r);
	assert.equal(r.bots.trigger(r.bot.id, once.id).enabled, false);
	assert.equal(healthOf(r, once).state, 'disabled');
});

// --- bot-failure-resilience (ADR-0109) ---

/** Makes the terminay_bot adapter check fail with an engine deadline `times` times. */
function slowAdapter(r, times = Infinity) {
	const exec = r.driver.exec.bind(r.driver);
	const state = { checks: 0, failures: times };
	r.driver.exec = async (container, args, options) => {
		if (args[0] === '/usr/local/bin/terminay-bot-mcp') {
			state.checks++;
			if (state.failures-- > 0)
				throw new EngineCommandError('deadline', 'engine command timed out');
		}
		return exec(container, args, options);
	};
	return state;
}
const settled = async (r, id, states = ['failed', 'stopped', 'completed']) => {
	for (let i = 0; i < 400 && !states.includes(r.sessions.get(id).state); i++)
		await new Promise((resolve) => setTimeout(resolve, 5));
	return r.sessions.get(id);
};
const handedOver = async (r, id) => {
	for (let i = 0; i < 400 && r.sessions.get(id).dispatchedAt == null; i++)
		await new Promise((resolve) => setTimeout(resolve, 5));
	return r.sessions.get(id);
};
const fast = { startupRetryDelays: [1, 1, 1], random: () => 0.5 };
const BLOCKER_SESSION = 'f'.repeat(24);

// @covers bot-triggers: Trigger failure settings
test('failure settings default to 3 retries and pause, and refuse values out of range', async (t) => {
	const r = await setup(t);
	const plain = r.triggers.create(r.bot.id, draft());
	assert.equal(r.triggers.retryLimit(r.bot.id, plain.id), 3);
	assert.equal(r.triggers.paused({ ...plain, blocker: { id: 'x' } }), true);
	const set = r.triggers.create(
		r.bot.id,
		draft(undefined, { startupRetries: 0, onNeedsHuman: 'keep-running' }),
	);
	assert.equal(r.triggers.retryLimit(r.bot.id, set.id), 0);
	assert.equal(set.onNeedsHuman, 'keep-running');
	assert.throws(
		() => r.triggers.create(r.bot.id, draft(undefined, { startupRetries: 5 })),
		/Startup retries must be a whole number from 0 to 3/,
	);
	assert.throws(
		() =>
			r.triggers.create(r.bot.id, draft(undefined, { onNeedsHuman: 'ignore' })),
		/When the bot needs you/,
	);
});

test('the next due time is the schedule, and null for sources without one', async (t) => {
	const r = await setup(t);
	const every = r.triggers.create(r.bot.id, draft());
	assert.equal(r.triggers.nextDue(every.id), start + 5 * MINUTE);
	const cron = r.triggers.create(
		r.bot.id,
		draft({ kind: 'cron', cron: '0 * * * *' }),
	);
	assert.equal(r.triggers.nextDue(cron.id), start + HOUR);
	const once = r.triggers.create(
		r.bot.id,
		draft({ kind: 'once', at: start + MINUTE }),
	);
	assert.equal(r.triggers.nextDue(once.id), start + MINUTE);
	await r.time.advance(start + MINUTE, r.engine);
	assert.equal(r.triggers.nextDue(once.id), null);
	const off = r.triggers.create(r.bot.id, draft(undefined, { enabled: false }));
	assert.equal(r.triggers.nextDue(off.id), null);
	assert.equal(r.triggers.nextDue('z'.repeat(24)), null);
});

// @covers bot-triggers: A trigger can wait for the user
test('a paused trigger skips due firings, posts once, and resumes without catching up', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	assert.equal(
		r.triggers.block(
			r.bot.id,
			trigger.id,
			'Login refused',
			'Add the portal password',
			BLOCKER_SESSION,
		),
		true,
	);
	// A second report updates the wording without a second post.
	assert.equal(
		r.triggers.block(
			r.bot.id,
			trigger.id,
			'Login still refused',
			'Add the portal password',
			BLOCKER_SESSION,
		),
		false,
	);
	const posts = () =>
		r.service.messages
			.list(r.bot.id, { limit: 25 })
			.items.filter((m) => m.author === 'bot');
	assert.equal(posts().length, 1);
	const stored = r.triggers.list(r.bot.id).triggers[0];
	assert.equal(stored.blocker.reason, 'Login still refused');
	assert.equal(stored.blocker.notice, 'posted');
	// Nothing is coming up while it waits.
	const upcoming = () =>
		r.triggers.upcoming(r.bot.id, r.time.now, r.time.now + 60 * MINUTE).firings
			.length;
	assert.equal(upcoming(), 0);
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await r.time.advance(start + 10 * MINUTE, r.engine);
	assert.equal(r.turns.length, 0);
	assert.deepEqual(
		r.triggers.firings(r.bot.id, trigger.id).map((f) => [f.outcome, f.reason]),
		[
			['skipped', 'waiting for you'],
			['skipped', 'waiting for you'],
		],
	);
	// Run now still works and keeps the blocker.
	await r.triggers.runNow(r.bot.id, trigger.id);
	await flush();
	assert.equal(r.turns.length, 1);
	assert.ok(r.triggers.list(r.bot.id).triggers[0].blocker);
	await r.time.advance(start + 12 * MINUTE, r.engine);
	r.triggers.resume(r.bot.id, trigger.id);
	assert.equal(r.triggers.list(r.bot.id).triggers[0].blocker ?? null, null);
	assert.ok(upcoming() > 0);
	await r.time.advance(start + 15 * MINUTE, r.engine);
	await flush();
	assert.equal(r.turns.length, 2);
	assert.equal(posts().length, 1);
});

// @covers bot-triggers: A trigger can wait for the user
test('a firing queued when the blocker is recorded is skipped and never starts', async (t) => {
	const r = await setup(t);
	for (let n = 0; n < 4; n++) await r.service.send(r.bot.id, 'hold');
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.time.advance(start + 5 * MINUTE, r.engine);
	assert.equal(r.service.queue.list(r.bot.id).length, 1);
	r.triggers.block(
		r.bot.id,
		trigger.id,
		'Login refused',
		'Add the password',
		BLOCKER_SESSION,
	);
	assert.equal(r.service.queue.list(r.bot.id).length, 0);
	const [firing] = r.triggers.firings(r.bot.id, trigger.id);
	assert.equal(firing.outcome, 'skipped');
	assert.equal(firing.reason, 'waiting for you');
});

// @covers bot-triggers: A trigger can wait for the user
test('Keep running fires while waiting, read live; Disable keeps the blocker', async (t) => {
	const r = await setup(t, { autoComplete: true });
	const trigger = r.triggers.create(r.bot.id, draft());
	r.triggers.block(
		r.bot.id,
		trigger.id,
		'Login refused',
		'Add the password',
		BLOCKER_SESSION,
	);
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(undefined, { onNeedsHuman: 'keep-running' }),
	);
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await flush();
	assert.equal(r.turns.length, 1);
	r.triggers.enable(r.bot.id, trigger.id, false);
	r.triggers.enable(r.bot.id, trigger.id, true);
	assert.ok(r.triggers.list(r.bot.id).triggers[0].blocker);
});

// @covers bot-execution-resilience: Needing a human is reported once per block
// @covers bot-triggers: A trigger can wait for the user
test('a blocker survives restart and a notice pending at a crash is posted exactly once', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	const trigger = first.triggers.create(first.bot.id, draft());
	// The crash: the blocker is durable but its message was never posted.
	first.bots.putTrigger({
		...first.bots.trigger(first.bot.id, trigger.id),
		blocker: {
			id: 'b'.repeat(24),
			reason: 'Login refused',
			action: 'Add the password',
			sessionId: BLOCKER_SESSION,
			at: start,
			notice: 'pending',
		},
	});
	first.triggers.stop();
	for (let n = 0; n < 2; n++) {
		const again = await setup(t, { root, keepRoot: true });
		const posts = again.service.messages
			.list(again.bot.id, { limit: 25 })
			.items.filter((m) => m.author === 'bot');
		assert.equal(posts.length, 1, `start ${n + 1}`);
		const kept = again.triggers.list(again.bot.id).triggers[0].blocker;
		assert.equal(kept.reason, 'Login refused');
		assert.equal(kept.notice, 'posted');
		again.triggers.stop();
	}
});

// @covers bot-execution-resilience: Attempt history is separate from the final failure
// @covers bot-execution-resilience: Temporary startup failures are retried within the execution
test('a temporary adapter-check failure is retried and the second attempt starts work', async (t) => {
	const r = await setup(t, { hooks: fast });
	const adapter = slowAdapter(r, 1);
	const { sessionId } = await r.service.send(r.bot.id, 'hello');
	const s = await handedOver(r, sessionId);
	assert.equal(adapter.checks, 2);
	assert.equal(s.attempts.length, 1);
	assert.equal(s.attempts[0].stage, 'adapter-check');
	assert.equal(s.attempts[0].temporary, true);
	assert.equal(s.startupFailure, null);
	assert.match(
		s.runnerOutput,
		/Startup attempt 1 failed while checking the terminay_bot adapter: .*Retrying in 0s\./,
	);
	await finish(r, sessionId);
	assert.equal((await settled(r, sessionId)).state, 'completed');
});

// @covers bot-execution-resilience: Retry limit
// @covers bot-execution-resilience: Task hand-over is recorded before the agent receives it
test('retries are exhausted after four attempts and the failure stays temporary, with no cause', async (t) => {
	const r = await setup(t, { hooks: fast });
	const adapter = slowAdapter(r);
	const { sessionId } = await r.service.send(r.bot.id, 'hello');
	const s = await settled(r, sessionId);
	assert.equal(s.state, 'failed');
	assert.equal(adapter.checks, 4);
	assert.equal(s.attempts.length, 4);
	assert.equal(s.dispatchedAt ?? null, null);
	assert.deepEqual(s.startupFailure, {
		stage: 'adapter-check',
		temporary: true,
		code: 'adapter-timeout',
	});
	assert.equal(s.cause ?? null, null);
	assert.match(s.reason, /timed out.*overloaded/);
	assert.doesNotMatch(s.reason, /[Rr]ebuild/);
});

// @covers bot-execution-resilience: Retry limit
test('a trigger with Startup retries 0 fails on its first temporary failure, snapshotted at creation', async (t) => {
	const r = await setup(t, { hooks: fast });
	const adapter = slowAdapter(r);
	const trigger = r.triggers.create(
		r.bot.id,
		draft(undefined, { startupRetries: 0 }),
	);
	const firing = await r.triggers.runNow(r.bot.id, trigger.id);
	// Editing the setting later does not change this execution.
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(undefined, { startupRetries: 3 }),
	);
	const s = await settled(r, firing.sessionId);
	assert.equal(s.state, 'failed');
	assert.equal(s.retryLimit, 0);
	assert.equal(adapter.checks, 1);
});

// @covers bot-execution-resilience: Temporary startup failures are retried within the execution
test('stopping an execution that waits for a retry ends it as stopped with no further attempt', async (t) => {
	const r = await setup(t, {
		hooks: { startupRetryDelays: [60_000], random: () => 0.5 },
	});
	const adapter = slowAdapter(r);
	const { sessionId } = await r.service.send(r.bot.id, 'hello');
	for (let i = 0; i < 400 && !r.sessions.get(sessionId).retryAt; i++)
		await new Promise((resolve) => setTimeout(resolve, 5));
	assert.ok(r.sessions.get(sessionId).retryAt);
	await r.service.stop(r.bot.id, sessionId);
	const s = await settled(r, sessionId);
	assert.equal(s.state, 'stopped');
	assert.equal(adapter.checks, 1);
});

// @covers bot-execution-resilience: The next firing replaces an execution that has not started work
// @covers bot-triggers: Busy, overlapping, and missed firings
test('the next firing replaces an execution waiting for a retry', async (t) => {
	const r = await setup(t, {
		hooks: { startupRetryDelays: [60_000], random: () => 0.5 },
	});
	const adapter = slowAdapter(r, 1);
	const trigger = r.triggers.create(r.bot.id, draft());
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [first] = r.triggers.firings(r.bot.id, trigger.id);
	for (let i = 0; i < 400 && !r.sessions.get(first.sessionId).retryAt; i++)
		await new Promise((resolve) => setTimeout(resolve, 5));
	await r.time.advance(start + 10 * MINUTE, r.engine);
	const old = await settled(r, first.sessionId);
	assert.equal(old.state, 'failed');
	assert.match(old.reason, /[Rr]eplaced by the next firing/);
	const second = r.triggers
		.firings(r.bot.id, trigger.id)
		.find((f) => f.id !== first.id);
	assert.ok(second.sessionId);
	await handedOver(r, second.sessionId);
	assert.equal(adapter.checks, 2);
});

// @covers bot-execution-resilience: Machine-wide startup budget
test('a startup slot is held until hand-over, and a waiting execution says so', async (t) => {
	const r = await setup(t, { hooks: { ...fast, startupPermits: 1 } });
	const exec = r.driver.exec.bind(r.driver);
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	let checks = 0;
	r.driver.exec = async (container, args, options) => {
		if (args[0] === '/usr/local/bin/terminay-bot-mcp' && checks++ === 0)
			await gate;
		return exec(container, args, options);
	};
	const a = await r.service.send(r.bot.id, 'one');
	const b = await r.service.send(r.bot.id, 'two');
	for (
		let i = 0;
		i < 400 &&
		!/Waiting for another bot execution/.test(
			r.sessions.get(b.sessionId).runnerOutput,
		);
		i++
	)
		await new Promise((resolve) => setTimeout(resolve, 5));
	assert.match(
		r.sessions.get(b.sessionId).runnerOutput,
		/Waiting for another bot execution to finish starting/,
	);
	assert.equal(checks, 1);
	release();
	await handedOver(r, a.sessionId);
	await handedOver(r, b.sessionId);
	assert.equal(checks, 2);
});

test('a restart ends an execution waiting for a startup retry as interrupted and does not resume it', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	const s = first.sessions.create(
		first.bot.id,
		{ kind: 'chat' },
		{
			agentId: agent.id,
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			instructions: '',
			context: '',
		},
	);
	first.sessions.patch(s.id, {
		state: 'running',
		retryLimit: 3,
		retryAt: start + 30_000,
		attempts: [
			{
				stage: 'adapter-check',
				temporary: true,
				code: 'adapter-timeout',
				at: start,
				cause: 'timed out',
			},
		],
	});
	first.sessions.commit(s.id);
	first.triggers.stop();
	const again = await setup(t, { root, keepRoot: true });
	const after = again.sessions.get(s.id);
	assert.equal(after.state, 'interrupted');
	assert.equal(after.retryAt, null);
	assert.equal(after.attempts.length, 1);
});

test('runtime trigger changes are recorded as actions in the chat (ADR-0134)', async (t) => {
	const r = await setup(t);
	const { sessionId, message } = await r.service.postUserMessage(
		r.bot.id,
		'Manage my triggers',
		'manage',
	);
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const settle = async () => {
		for (let i = 0; i < 5; i++) await flush();
	};
	const actions = () =>
		r.service.messages
			.list(r.bot.id, { threadId: message.id, limit: 25 })
			.items.filter((m) => m.activity !== undefined);
	await call('triggers_preview', { condition: draft().condition });
	await settle();
	assert.equal(actions().length, 0, 'reads and previews record nothing');
	const created = await call('triggers_create', { draft: draft() });
	await settle();
	const [create] = actions();
	assert.equal(create.activity.tool, 'triggers_create');
	assert.equal(create.activity.outcome, 'done');
	assert.deepEqual(create.activity.target, {
		kind: 'trigger',
		triggerId: created.trigger.id,
	});
	assert.equal(create.executionId, sessionId);
	assert.equal(create.excerpt, 'Created the trigger “Nightly”');
	await assert.rejects(
		call('triggers_update', {
			triggerId: 'f'.repeat(24),
			revision: created.trigger.revision,
			draft: draft(),
		}),
	);
	await settle();
	const failed = actions()[0];
	assert.equal(failed.activity.outcome, 'failed');
	assert.equal(
		failed.activity.target,
		undefined,
		'unknown trigger is not linked',
	);
	assert.match(failed.excerpt, /^Couldn't change a trigger/);
	await call('triggers_delete', {
		triggerId: created.trigger.id,
		revision: created.trigger.revision,
	});
	await settle();
	const deleted = actions()[0];
	assert.equal(deleted.activity.tool, 'triggers_delete');
	assert.equal(deleted.activity.target, undefined);
	assert.equal(r.service.messages.unacknowledged(r.bot.id), undefined);
	const opened = {
		params: {},
		tool: 'open_terminal',
		outcome: 'done',
	};
	// Briefings leave actions out of their recent messages.
	assert.ok(await r.service.recordAction(r.bot.id, sessionId, opened));
	assert.ok(
		!r.service.runtime.briefing(sessionId).includes('Opened a terminal'),
	);
	// A foreign bot, or a log cleared since the call began, records nothing.
	assert.equal(
		await r.service.recordAction('fedcba987654', sessionId, opened),
		undefined,
	);
	const epoch = r.service.messages.epoch(r.bot.id);
	r.service.messages.clear(r.bot.id);
	assert.equal(
		await r.service.recordAction(r.bot.id, sessionId, opened, epoch),
		undefined,
	);
	assert.equal(r.service.messages.list(r.bot.id).total, 0);
	await finish(r, sessionId);
});

const posted = (r, text, threadId) =>
	r.service.messages.post(
		r.bot.id,
		'user',
		text,
		null,
		text,
		[],
		[],
		threadId,
	);
const typed = {
	params: { terminal: 'api', text: 'npm test' },
	tool: 'write_terminal',
	outcome: 'done',
};

// @covers bot-triggers: A trigger can name a thread
// @covers bot-message-log: Follow-up triggers name the request's thread
test('a trigger keeps the root of the thread it names, and refuses what is not a message of its bot', async (t) => {
	const r = await setup(t);
	const root = posted(r, 'Watch issue 1374');
	const reply = posted(r, 'and the pull request', root.id);
	const { sessionId } = await r.service.send(r.bot.id, 'Watch it');
	const call = (name, args = {}) =>
		r.service.runtime.call(sessionId, name, args);
	const created = await call('triggers_create', {
		draft: draft(undefined, { threadId: reply.id }),
	});
	const triggerId = created.trigger.id;
	assert.equal(created.trigger.threadId, root.id, 'a reply names its root');
	assert.equal(
		(await call('triggers_get', { triggerId })).trigger.threadId,
		root.id,
	);
	assert.equal((await call('triggers_list')).items[0].threadId, root.id);
	assert.equal(
		new BotStore(join(r.root, 'bots.json')).trigger(r.bot.id, triggerId)
			.threadId,
		root.id,
	);
	const action = await r.service.recordAction(r.bot.id, sessionId, typed);
	const other = r.bots.save({
		name: 'Owl',
		agentId: agent.id,
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	const foreign = r.service.messages.post(other.id, 'user', 'Hi', null, 'hi');
	for (const [threadId, code] of [
		['f'.repeat(24), 'not_found'],
		[foreign.id, 'not_found'],
		[action.id, 'validation'],
		['nope', 'validation'],
		[7, 'validation'],
	])
		await assert.rejects(
			call('triggers_create', {
				draft: draft(undefined, { name: 'Refused', threadId }),
			}),
			(error) => error.code === code,
			String(threadId),
		);
	assert.equal(r.triggers.list(r.bot.id).triggers.length, 1);

	const update = async (extra) => {
		const { revision } = r.triggers.list(r.bot.id).triggers[0];
		const { trigger } = await call('triggers_update', {
			triggerId,
			revision,
			draft: draft(undefined, extra),
		});
		assert.equal(trigger.revision, revision + 1);
		return trigger;
	};
	// Enabling keeps it; a draft without it, or with an empty one, removes it.
	r.triggers.enable(r.bot.id, triggerId, false);
	assert.equal(r.bots.trigger(r.bot.id, triggerId).threadId, root.id);
	assert.equal('threadId' in (await update({})), false);
	assert.equal((await update({ threadId: root.id })).threadId, root.id);
	assert.equal('threadId' in (await update({ threadId: '' })), false);
	// A thread deleted since is kept while the rest is edited, not named anew.
	await update({ threadId: root.id });
	r.service.messages.edit(r.bot.id, root.id, 1, null);
	assert.equal(
		(await update({ threadId: root.id, prompt: 'Look again' })).threadId,
		root.id,
	);
	await assert.rejects(
		call('triggers_create', {
			draft: draft(undefined, { name: 'Late', threadId: root.id }),
		}),
		(error) => error.code === 'not_found',
	);
	const tools = (name) => BOT_RUNTIME_TOOLS.find((each) => each.name === name);
	assert.match(tools('triggers_create').description, /draft\.threadId/);
	assert.match(
		tools('triggers_update').description,
		/replaces the gate and the threadId too/,
	);
	await finish(r, sessionId);
});

// @covers bot-triggers: A trigger can name a thread
test('a refused thread stores no header secret, and asking creates no message log', async (t) => {
	let stored = 0;
	const r = await setup(t, {
		sources: {
			protect: async (_b, _t, s) => {
				stored++;
				return s;
			},
		},
	});
	await assert.rejects(
		r.triggers.prepare(
			r.bot.id,
			undefined,
			draft(
				{
					kind: 'http',
					url: 'https://example.com',
					headers: { authorization: 'x' },
					intervalMs: 5 * MINUTE,
				},
				{ threadId: 'a'.repeat(24) },
			),
		),
		(error) => error.code === 'not_found',
	);
	assert.equal(stored, 0);
	assert.equal(r.service.messages.hasState(r.bot.id), false);
});

// @covers bot-message-log: Actions are recorded in the execution's thread
// @covers bot-message-log: A trigger's runs post in its thread
// @covers bot-triggers: A trigger can name a thread
test('every run of a 5-minute trigger that names a thread types in that thread, never top-level', async (t) => {
	const r = await setup(t, { autoComplete: false });
	const m = posted(r, 'Watch issue 1374'),
		n = posted(r, 'Another request');
	const trigger = r.triggers.create(
		r.bot.id,
		draft(undefined, { threadId: m.id }),
	);
	const inThread = (threadId) =>
		r.service.messages
			.list(r.bot.id, { threadId, limit: 25 })
			.items.filter((each) => each.activity !== undefined);
	const act = async (n) => {
		for (let i = 0; i < 50 && r.turns.length < n; i++) await flush();
		const { sessionId } = r.turns[n - 1];
		await r.service.recordAction(r.bot.id, sessionId, typed);
		await finish(r, sessionId);
	};
	for (let run = 1; run <= 3; run++) {
		await r.time.advance(start + run * 5 * MINUTE, r.engine);
		await act(run);
	}
	assert.equal(inThread(m.id).length, 3);
	// Run now works there too.
	await r.triggers.runNow(r.bot.id, trigger.id);
	await act(4);
	assert.equal(inThread(m.id).length, 4);
	assert.equal(r.service.messages.get(r.bot.id, m.id).thread.actions.count, 4);
	assert.ok(
		r.service.messages
			.list(r.bot.id, { limit: 25 })
			.items.every((each) => each.activity === undefined),
	);
	assert.equal(inThread(n.id).length, 0);
});

// @covers bot-triggers: A trigger can name a thread
// @covers bot-message-log: Actions are recorded in the execution's thread
test('a run that deletes its own trigger records that in the thread, and one fired after the root is gone acts top-level', async (t) => {
	const r = await setup(t, { autoComplete: false });
	const m = posted(r, 'Watch issue 1374');
	const make = (name) =>
		r.triggers.create(r.bot.id, draft(undefined, { name, threadId: m.id }));
	const run = async (id, turn) => {
		await r.triggers.runNow(r.bot.id, id);
		for (let i = 0; i < 50 && r.turns.length < turn; i++) await flush();
		return r.turns[turn - 1].sessionId;
	};
	const doomed = make('Closing'),
		kept = make('Kept');
	const first = await run(doomed.id, 1);
	r.triggers.remove(r.bot.id, doomed.id);
	const entry = await r.service.recordAction(r.bot.id, first, {
		params: { triggerId: doomed.id },
		tool: 'triggers_delete',
		outcome: 'done',
	});
	assert.equal(entry.threadId, m.id);
	await finish(r, first);
	r.service.messages.edit(r.bot.id, m.id, 1, null);
	const second = await run(kept.id, 2);
	const loose = await r.service.recordAction(r.bot.id, second, typed);
	assert.equal(loose.threadId, undefined);
	await finish(r, second);
});

// @covers bot-triggers: A trigger can name a thread
test('a firing keeps the thread its trigger named when it fired, across a restart', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	const r = await setup(t, { root, keepRoot: true });
	const m = posted(r, 'First'),
		n = posted(r, 'Second');
	for (let i = 0; i < 4; i++) await r.service.send(r.bot.id, 'hold');
	const trigger = r.triggers.create(
		r.bot.id,
		draft(undefined, { threadId: m.id }),
	);
	await r.time.advance(start + 5 * MINUTE, r.engine);
	const [queued] = r.service.queue.list(r.bot.id);
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(undefined, { threadId: n.id }),
	);
	assert.equal(queued.origin.threadId, m.id);
	assert.equal(r.triggers.list(r.bot.id).triggers[0].threadId, n.id);
	const { sessionId } = r.service.queue.list(r.bot.id)[0];
	r.sessions.commit(sessionId);
	r.triggers.stop();
	const again = await setup(t, { root, keepRoot: true });
	// After both services have shut down: hooks run in the order they are added.
	t.after(() => rmSync(root, { recursive: true, force: true }));
	assert.equal(again.sessions.get(sessionId).origin.threadId, m.id);
	assert.equal(again.triggers.list(again.bot.id).triggers[0].threadId, n.id);
});

// @covers bot-execution-resilience: Needing a human is reported once per block
// @covers bot-message-log: A trigger's runs post in its thread
test('a blocker is posted in its trigger’s thread, or top-level once that is deleted', async (t) => {
	const r = await setup(t);
	const m = posted(r, 'Watch issue 1374');
	const block = (name) => {
		const { id } = r.triggers.create(
			r.bot.id,
			draft(undefined, { name, enabled: false }),
		);
		r.bots.putTrigger({ ...r.bots.trigger(r.bot.id, id), threadId: m.id });
		r.triggers.block(r.bot.id, id, 'Login', 'Add it', BLOCKER_SESSION);
		return r.bots.trigger(r.bot.id, id);
	};
	const botPosts = (options = {}) =>
		r.service.messages
			.list(r.bot.id, { limit: 25, ...options })
			.items.filter((each) => each.author === 'bot');
	assert.equal(block('One').blocker.notice, 'posted');
	assert.equal(botPosts({ threadId: m.id }).length, 1);
	assert.equal(botPosts().length, 0);
	r.service.messages.edit(r.bot.id, m.id, 1, null);
	assert.equal(block('Two').blocker.notice, 'posted');
	assert.equal(botPosts().length, 1);
});

// @covers bot-execution-resilience: Needing a human is reported once per block
test('a blocker pending at a crash is posted once, top-level, when its thread was deleted', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bot-triggers-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const first = await setup(t, { root, keepRoot: true });
	const m = posted(first, 'Watch issue 1374');
	const { id } = first.triggers.create(
		first.bot.id,
		draft(undefined, { threadId: m.id }),
	);
	first.bots.putTrigger({
		...first.bots.trigger(first.bot.id, id),
		blocker: {
			id: 'b'.repeat(24),
			reason: 'Login refused',
			action: 'Add the password',
			sessionId: BLOCKER_SESSION,
			at: start,
			notice: 'pending',
		},
	});
	first.service.messages.edit(first.bot.id, m.id, 1, null);
	first.triggers.stop();
	for (let n = 0; n < 2; n++) {
		const again = await setup(t, { root, keepRoot: true });
		const posts = again.service.messages
			.list(again.bot.id, { limit: 25 })
			.items.filter((each) => each.author === 'bot');
		assert.equal(posts.length, 1, `start ${n + 1}`);
		assert.equal(
			again.triggers.list(again.bot.id).triggers[0].blocker.notice,
			'posted',
		);
		again.triggers.stop();
	}
});

// @covers bot-triggers: Triggers are listed by name
test('switching a trigger on or off never moves it in the list (#1392)', async (t) => {
	const r = await setup(t);
	const names = () => r.triggers.list(r.bot.id).triggers.map((x) => x.name);
	const made = {};
	for (const name of ['alpha', 'Bravo', 'charlie', 'delta'])
		made[name] = r.triggers.create(r.bot.id, draft(undefined, { name }));
	const listed = ['alpha', 'Bravo', 'charlie', 'delta'];
	assert.deepEqual(names(), listed);
	r.triggers.enable(r.bot.id, made.alpha.id, false);
	assert.deepEqual(names(), listed);
	r.triggers.enable(r.bot.id, made.Bravo.id, false);
	r.triggers.enable(r.bot.id, made.alpha.id, true);
	assert.deepEqual(names(), listed);
});

// @covers bot-triggers: Triggers are listed by name
test('triggers list by name, ignoring case; an edit keeps its place and a rename moves it', async (t) => {
	const r = await setup(t);
	const names = () => r.triggers.list(r.bot.id).triggers.map((x) => x.name);
	const made = {};
	for (const name of ['charlie', 'Bravo', 'alpha'])
		made[name] = r.triggers.create(r.bot.id, draft(undefined, { name }));
	assert.deepEqual(names(), ['alpha', 'Bravo', 'charlie']);
	r.triggers.update(
		r.bot.id,
		made.alpha.id,
		draft(undefined, { name: 'alpha', prompt: 'Something else entirely' }),
	);
	assert.deepEqual(names(), ['alpha', 'Bravo', 'charlie']);
	r.triggers.update(
		r.bot.id,
		made.alpha.id,
		draft(undefined, { name: 'zulu' }),
	);
	assert.deepEqual(names(), ['Bravo', 'charlie', 'zulu']);
});

// @covers bot-triggers: Triggers are listed by name
test('triggers whose names differ only by case list in id order', async (t) => {
	const r = await setup(t);
	const ids = ['nightly', 'Nightly', 'NIGHTLY']
		.map((name) => r.triggers.create(r.bot.id, draft(undefined, { name })).id)
		.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	for (let i = 0; i < 2; i++) {
		assert.deepEqual(
			r.triggers.list(r.bot.id).triggers.map((x) => x.id),
			ids,
		);
		r.triggers.enable(r.bot.id, ids[0], i === 1);
	}
});

/**
 * An SSE source under the test's control. Retry delays run 100 times faster.
 * `connects` says whether a run reports `connected` before the test ends it.
 */
async function sseRuns(t, { connects = true, cleanupMs = 0 } = {}) {
	const realSetTimeout = globalThis.setTimeout;
	const delays = [];
	globalThis.setTimeout = (fn, delay = 0, ...args) => {
		delays.push(delay);
		return realSetTimeout(fn, delay / 100, ...args);
	};
	t.after(() => {
		globalThis.setTimeout = realSetTimeout;
	});
	const runs = [];
	const r = await setup(t, {
		sources: {
			protect: async (_bot, _trigger, value) => value,
			async run(_bot, _source, { signal, ended }, observe) {
				if (connects) await observe({ status: 'connected' });
				await new Promise((end) => {
					runs.push({ end, observe, failure: null });
					if (signal.aborted) end();
					else signal.addEventListener('abort', end, { once: true });
				});
				const failure = runs.at(-1).failure;
				ended();
				// Container cleanup takes this long after the stream has closed.
				await r.time.advance(r.time.now + cleanupMs, r.engine);
				// How the worker reports a stream that ended.
				throw (
					failure ??
					new BotError(
						'unavailable',
						'SSE stream ended; history may require replay',
					)
				);
			},
		},
	});
	const { id } = r.triggers.create(
		r.bot.id,
		draft({ kind: 'sse', url: 'https://example.test/events' }),
	);
	const health = () =>
		r.triggers.list(r.bot.id).triggers.find((x) => x.id === id).health;
	const pause = () => new Promise((resolve) => realSetTimeout(resolve, 5));
	// Creating the trigger replaces its first run; wait for the one that stays.
	for (let i = 0; runs.length < 2 && i < 500; i++) await pause();
	assert.equal(runs.length, 2);
	/** Keeps the live run open for `openMs`, ends it and waits for what follows. */
	const end = async (openMs, { event, failure } = {}) => {
		const count = runs.length;
		const run = runs[count - 1];
		if (event) await run.observe({ eventId: event, data: event });
		await r.time.advance(r.time.now + openMs, r.engine);
		run.failure = failure;
		run.end();
		for (let i = 0; i < 500; i++) {
			await pause();
			const { state } = health();
			if (runs.length > count || state === 'failed' || state === 'blocked')
				return;
		}
		assert.fail('the run was not followed by a retry or a failure');
	};
	/** The reconnect delays scheduled so far. */
	const retries = () =>
		delays.filter((delay) => [1000, 2000, 4000, 8000, 16000].includes(delay));
	return { health, end, retries };
}

// @covers bot-triggers: A connected event stream starts a new retry budget
test('a quiet SSE stream that is closed and reconnected many times never fails', async (t) => {
	const sse = await sseRuns(t);
	for (let n = 1; n <= 12; n++) {
		await sse.end(MINUTE);
		const { state, nextRetry } = sse.health();
		assert.notEqual(
			state,
			'failed',
			`failed, nextRetry ${nextRetry}, after ${n} successful connections`,
		);
	}
	assert.equal(sse.health().state, 'connected');
});

/** The next six runs end alike: five are retried and the sixth fails. */
async function failsAfterFiveRetries(sse, openMs) {
	for (let n = 1; n <= 5; n++) {
		await sse.end(openMs);
		assert.notEqual(sse.health().state, 'failed', `failed on run ${n}`);
	}
	await sse.end(openMs);
	assert.equal(sse.health().state, 'failed');
	assert.equal(sse.health().nextRetry, null);
}

// @covers bot-triggers: A connected event stream starts a new retry budget
test('an SSE source that never connects fails after five retries', async (t) => {
	await failsAfterFiveRetries(await sseRuns(t, { connects: false }), MINUTE);
});

// @covers bot-triggers: A connected event stream starts a new retry budget
test('an SSE stream that drops within 10 seconds of connecting fails after five retries', async (t) => {
	await failsAfterFiveRetries(await sseRuns(t), 9_999);
});

// @covers bot-triggers: A connected event stream starts a new retry budget
test('an SSE stream that stayed connected for 10 seconds has five retries again', async (t) => {
	const sse = await sseRuns(t);
	for (let n = 1; n <= 4; n++) await sse.end(0);
	// This run is the first of the new budget, so four more are retried.
	await sse.end(10_000);
	for (let n = 1; n <= 4; n++) await sse.end(0);
	assert.notEqual(sse.health().state, 'failed');
	await sse.end(0);
	assert.equal(sse.health().state, 'failed');
	assert.deepEqual(
		sse.retries(),
		[1000, 2000, 4000, 8000, 1000, 2000, 4000, 8000, 16000],
	);
});

// @covers bot-triggers: A connected event stream starts a new retry budget
test('slow cleanup after a dropped SSE stream does not count as time connected', async (t) => {
	await failsAfterFiveRetries(await sseRuns(t, { cleanupMs: 15_000 }), 0);
});

// @covers bot-triggers: A connected event stream starts a new retry budget
test('an SSE event starts a new retry budget before 10 seconds', async (t) => {
	const sse = await sseRuns(t);
	for (let n = 1; n <= 4; n++) await sse.end(0);
	// The run that delivered the event is the first of the new budget.
	await sse.end(2000, { event: 'one' });
	for (let n = 1; n <= 4; n++) await sse.end(0);
	assert.notEqual(sse.health().state, 'failed');
	await sse.end(0);
	assert.equal(sse.health().state, 'failed');
});

// @covers bot-triggers: A connected event stream starts a new retry budget
test('a resource-blocked SSE stream is not retried however long it was connected', async (t) => {
	const sse = await sseRuns(t);
	await sse.end(MINUTE, {
		failure: new BotError('resource', 'Source frame exceeds limit'),
	});
	assert.equal(sse.health().state, 'blocked');
	assert.equal(sse.health().nextRetry, null);
	assert.deepEqual(sse.retries(), []);
});

// A trigger whose condition is far larger than one tool response (#1475).
const largeDraft = (name, bytes) =>
	draft(
		{
			kind: 'command',
			command: 'x'.repeat(bytes),
			intervalMs: 5 * MINUTE,
			match: { kind: 'changed' },
		},
		{ name, enabled: false },
	);
async function runtimeCalls(r) {
	const { sessionId } = await r.service.send(r.bot.id, 'Manage my triggers');
	return (name, args = {}) => r.service.runtime.call(sessionId, name, args);
}

// @covers bot-message-log: Scoped trigger management
test('a trigger with a large command hides no trigger from the list', async (t) => {
	const r = await setup(t);
	for (let i = 0; i < 5; i++)
		r.triggers.create(r.bot.id, draft(undefined, { name: `Small ${i}` }));
	r.triggers.create(r.bot.id, largeDraft('Large', 7000));
	const call = await runtimeCalls(r);
	const seen = [];
	let cursor;
	do {
		const page = await call('triggers_list', { cursor });
		assert.ok(!page.truncated || page.nextCursor, 'a cut page continues');
		seen.push(...page.items.map((item) => item.name));
		cursor = page.nextCursor;
	} while (cursor);
	assert.equal(seen.length, 6);
});

// @covers bot-message-log: Scoped trigger management
test('a trigger with a large command can be read', async (t) => {
	const r = await setup(t);
	const { id } = r.triggers.create(r.bot.id, largeDraft('Large', 9000));
	const call = await runtimeCalls(r);
	const detail = await call('triggers_get', { triggerId: id });
	assert.equal(detail.trigger.name, 'Large');
});

// @covers bot-message-log: Scoped trigger management
test('creating and updating a trigger with a large command succeeds', async (t) => {
	const r = await setup(t);
	const call = await runtimeCalls(r);
	const { trigger } = await call('triggers_create', {
		draft: largeDraft('Large', 9000),
	});
	await call('triggers_update', {
		triggerId: trigger.id,
		revision: trigger.revision,
		draft: largeDraft('Larger', 32768),
	});
	assert.equal(r.triggers.list(r.bot.id).triggers.length, 1);
});

const within = (answer) => {
	assert.ok(Buffer.byteLength(JSON.stringify(answer)) <= 8192);
	return answer;
};
async function readPart(call, triggerId, part) {
	let read = '',
		cursor;
	do {
		const slice = within(
			await call('triggers_get', { triggerId, part, cursor }),
		);
		read += slice.text;
		cursor = slice.nextCursor;
	} while (cursor);
	return read;
}

// @covers bot-message-log: Scoped trigger management
test('cut condition, headers and gate are read in full by part', async (t) => {
	const secrets = new Set();
	const sources = containerSourceRunner({
		vault: {
			status: () => ({ entries: [...secrets].map((id) => ({ id })) }),
			put: async (entry) => secrets.add(entry.id),
			remove: async (id) => secrets.delete(id),
		},
	});
	const r = await setup(t, { sources });
	const call = await runtimeCalls(r);
	const gate = `/home/bot/${'g'.repeat(4000)}`;
	const condition = {
		kind: 'http',
		url: `https://feeds.example/${'u'.repeat(8000)}`,
		headers: Object.fromEntries(
			Array.from({ length: 32 }, (_, i) => [`X-${i}`, '"é\u0001'.repeat(900)]),
		),
		intervalMs: 5 * MINUTE,
		match: { kind: 'contains', text: '\u0001'.repeat(4096) },
	};
	const { trigger } = within(
		await call('triggers_create', {
			draft: draft(condition, {
				name: '\u0001'.repeat(256),
				enabled: false,
				gate,
			}),
		}),
	);
	assert.ok(Buffer.byteLength(JSON.stringify(trigger)) <= 4096);
	assert.equal(trigger.name, '\u0001'.repeat(256));
	assert.equal(trigger.id.length, 24);
	assert.equal(trigger.gateBytes, Buffer.byteLength(gate));
	assert.equal(trigger.condition.urlBytes, Buffer.byteLength(condition.url));
	assert.equal(trigger.condition.headers, undefined);
	assert.ok(trigger.condition.headersBytes > 1024);
	within(await call('triggers_list'));
	const stored = r.bots.trigger(r.bot.id, trigger.id);
	assert.deepEqual(
		JSON.parse(await readPart(call, trigger.id, 'condition')),
		stored.condition,
	);
	assert.equal(await readPart(call, trigger.id, 'gate'), gate);
	assert.equal(await readPart(call, trigger.id, 'prompt'), stored.prompt);
	await assert.rejects(
		call('triggers_get', { triggerId: trigger.id, part: 'name' }),
		/part must be one of/,
	);
	await assert.rejects(
		call('triggers_get', { triggerId: trigger.id, part: null }),
		/part must be one of/,
	);
	const first = await call('triggers_get', {
		triggerId: trigger.id,
		part: 'condition',
	});
	const next = { triggerId: trigger.id, cursor: first.nextCursor };
	await assert.rejects(call('triggers_get', next), /cursor|query/i);
	await assert.rejects(
		call('triggers_update', {
			triggerId: trigger.id,
			revision: trigger.revision,
			draft: draft(trigger.condition, { enabled: false }),
		}),
		/urlBytes.*part condition/,
	);
	const { textBytes: _, ...match } = trigger.condition.match;
	await assert.rejects(
		call('triggers_update', {
			triggerId: trigger.id,
			revision: trigger.revision,
			draft: draft(
				{ ...stored.condition, match: { ...match, textBytes: 4096 } },
				{ enabled: false },
			),
		}),
		/textBytes marks a value cut/,
	);
	const status = JSON.parse(await readPart(call, trigger.id, 'status'));
	assert.equal(status.health.state, 'disabled');
	// A change only past what the summary shows still ends the read.
	r.triggers.update(
		r.bot.id,
		trigger.id,
		draft(
			{ ...stored.condition, url: `${condition.url.slice(0, -1)}v` },
			{ enabled: false, gate },
		),
	);
	await assert.rejects(
		call('triggers_get', { ...next, part: 'condition' }),
		/query|changed/i,
	);
	const plain = r.triggers.create(
		r.bot.id,
		draft(undefined, { name: 'Plain' }),
	);
	assert.equal(await readPart(call, plain.id, 'gate'), '');
});

// @covers bot-message-log: Scoped trigger management
test('every write to a large trigger answers within the budget', async (t) => {
	const r = await setup(t, {
		sources: { protect: async (_b, _t, source) => source, run: async () => {} },
	});
	const call = await runtimeCalls(r);
	let { trigger } = await call('triggers_create', {
		draft: largeDraft('Large', 32768),
	});
	for (const [name, args] of [
		['triggers_enable', { enabled: true }],
		['triggers_reset', { confirmed: true }],
		['triggers_retry', {}],
		['triggers_run', {}],
	]) {
		const answer = within(
			await call(name, {
				triggerId: trigger.id,
				revision: trigger.revision,
				...args,
			}),
		);
		trigger = answer.trigger;
		assert.equal(trigger.condition.commandBytes, 32768);
	}
});

// @covers bot-message-log: Bounded context and paginated tools
test('a row too large for a page is named and paged past', async (t) => {
	const r = await setup(t);
	const rows = [3, 2, 1].map((order) => ({
		id: `row${order}`,
		order,
		body: order === 1 ? 'small' : 'x'.repeat(9000),
	}));
	// An executions page only holds rows up to the log's sequence.
	for (const { id } of rows)
		r.service.messages.emitEvent(r.bot.id, 'test.row', id, 1);
	for (const kind of ['inbox', 'executions']) {
		const seen = [];
		let cursor;
		do {
			const page = r.service.messages.pageRecords(
				r.bot.id,
				kind,
				'',
				rows,
				cursor,
				1,
			);
			assert.equal(page.items.length, 1);
			seen.push(page.items[0]);
			cursor = page.nextCursor;
		} while (cursor);
		assert.deepEqual(
			seen.map((row) => [row.id, row.omitted ?? false]),
			[
				['row3', true],
				['row2', true],
				['row1', false],
			],
		);
		assert.ok(seen[0].bytes > 9000);
	}
});

// @covers bot-message-log: Scoped trigger management
test('a health error cut in the summary is read in full by the status part', async (t) => {
	const stderr = `${'e'.repeat(1000)} last line`;
	const sources = {
		protect: async (_b, _t, source) => source,
		async run() {
			throw new SourceRunError('not-executable', 'Source check failed', {
				exitCode: 1,
				stderr,
			});
		},
	};
	const r = await setup(t, { sources });
	const { id } = r.triggers.create(
		r.bot.id,
		draft(largeDraft('', 16).condition),
	);
	await r.time.advance(start + 5 * MINUTE, r.engine);
	await flush();
	const call = await runtimeCalls(r);
	const { trigger } = await call('triggers_get', { triggerId: id });
	assert.ok(trigger.health.errorBytes > 1024);
	const status = JSON.parse(await readPart(call, id, 'status'));
	assert.ok(status.health.error.endsWith('last line'));
});

// @covers bot-message-log: Scoped trigger management
test('summaries cut on character boundaries and bound a run firing', async (t) => {
	const r = await setup(t);
	const call = await runtimeCalls(r);
	const name = '\u0001'.repeat(256);
	const command = largeDraft('', 16);
	command.condition.command = `x${'😀'.repeat(2000)}`;
	const cut = within(
		await call('triggers_create', { draft: { ...command, name: 'Emoji' } }),
	).trigger.condition;
	assert.equal(cut.command, `x${'😀'.repeat(255)}`);
	assert.equal(cut.commandBytes, 8001);
	const { trigger } = await call('triggers_create', {
		draft: draft(undefined, { name, enabled: false }),
	});
	const run = within(
		await call('triggers_run', {
			triggerId: trigger.id,
			revision: trigger.revision,
		}),
	);
	assert.equal(run.firing.triggerName, name);
	assert.equal(run.firing.id.length, 24);
});
