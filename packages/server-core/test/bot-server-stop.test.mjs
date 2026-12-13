import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BOT_SERVER_STOPPED_REASON,
	BotStartupError,
} from '../dist/botService/index.js';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';
import { processEnded } from './fixtures/process-ended.mjs';

const TRIGGER = {
	kind: 'trigger',
	triggerId: 'a'.repeat(24),
	triggerName: 'Nightly',
	fireTime: 1,
};
const CHAT = { kind: 'chat', messageId: 'c'.repeat(24) };
const SNAPSHOT = {
	agentId: 'fake.agent',
	modelId: null,
	signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	approvalMode: 'autonomous',
	instructions: '',
	context: '',
};
async function setup(t, options = {}, draft = {}) {
	const root = mkdtempSync(join(tmpdir(), 'bot-server-stop-'));
	const started = [];
	const start = async (next = options) => {
		const r = await runtime(root, next);
		started.push(r);
		return r;
	};
	t.after(async () => {
		for (const r of started) {
			await r.service.shutdown().catch(() => undefined);
			await r.kill();
		}
		rmSync(root, { recursive: true, force: true });
	});
	const r = await start();
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
		...draft,
	});
	return { ...r, root, bot, start };
}
async function hold(r, origin) {
	const { sessionId } = await r.service.send(
		r.bot.id,
		'hold',
		undefined,
		origin,
	);
	await until(r.service, 'changed', () =>
		r.sessions.get(sessionId).updates.some((u) => u.sessionUpdate === 'plan'),
	);
	return sessionId;
}
const notices = (r, botId, id) =>
	r.service.messages
		.list(botId, { limit: 25 })
		.items.filter(
			(m) =>
				m.executionId === id &&
				/The server stopped while session/.test(
					r.service.messages.get(botId, m.id).text,
				),
		);
function interrupted(r, id) {
	const record = r.sessions.get(id);
	assert.equal(record.state, 'interrupted');
	assert.equal(record.reason, BOT_SERVER_STOPPED_REASON);
	assert.equal(record.open, false);
	assert.equal(record.permission, null);
	return record;
}
/** A record a killed server left behind. */
function leftRunning(r, origin, changes = {}) {
	const record = r.sessions.create(r.bot.id, origin, SNAPSHOT);
	r.sessions.patch(record.id, {
		state: 'running',
		// As run() records when an execution starts.
		firing: record.firing === 'pending' ? 'sent' : record.firing,
		...changes,
	});
	return record.id;
}
const idle = (r) =>
	until(
		r.service,
		'changed',
		() => r.service.queue.active(r.bot.id).length === 0,
	);

// @covers terminay-bots: Sessions survive a server restart as records
test('an orderly shutdown records a running execution as interrupted, ends its process and tells the user once', async (t) => {
	const r = await setup(t);
	const id = await hold(r);
	const { pid } = r.children.get(id);
	await r.service.shutdown();
	interrupted(r, id);
	assert.equal(await processEnded(pid), true);
	// Told by the next start, not during the shutdown.
	assert.equal(notices(r, r.bot.id, id).length, 0);

	const second = await r.start();
	interrupted(second, id);
	assert.equal(notices(second, r.bot.id, id).length, 1);
	assert.equal([...second.sessions.each(r.bot.id)].length, 1);
	await second.service.shutdown();
	const third = await r.start();
	assert.equal(notices(third, r.bot.id, id).length, 1);
});

test('an execution waiting on the user at shutdown is interrupted and its request cancelled', async (t) => {
	const r = await setup(t, {}, { approvalMode: 'ask' });
	const { sessionId } = await r.service.send(r.bot.id, 'permission');
	await until(
		r.service,
		'changed',
		() => r.sessions.get(sessionId).state === 'needs-you',
	);
	await r.service.shutdown();
	interrupted(r, sessionId);
	assert.deepEqual(r.sessions.get(sessionId).permissions, []);
});

for (const outcome of ['succeeds', 'rejects'])
	test(`preparation that ${outcome} after shutdown began leaves the execution interrupted and unstarted`, async (t) => {
		const r = await setup(t);
		let settle;
		const preparing = new Promise((resolve) => {
			r.environment.prepareSession = () => {
				resolve();
				return new Promise((ok, fail) => {
					settle = () =>
						outcome === 'succeeds' ? ok() : fail(new Error('engine gone'));
				});
			};
		});
		const { sessionId } = await r.service.send(
			r.bot.id,
			'hold',
			undefined,
			TRIGGER,
		);
		await preparing;
		await r.service.shutdown();
		interrupted(r, sessionId);
		const run = r.service.activeRuns.get(sessionId).task;
		settle();
		await run;
		assert.equal(interrupted(r, sessionId).dispatchedAt ?? null, null);
		assert.equal(r.children.has(sessionId), false);
		const second = await r.start();
		interrupted(second, sessionId);
		assert.equal(notices(second, r.bot.id, sessionId).length, 0);
	});

test('an execution waiting to retry its start is interrupted at shutdown', async (t) => {
	const r = await setup(t);
	r.environment.prepareSession = async () => {
		throw new BotStartupError('prepare', 'engine-deadline', true, 'slow');
	};
	const { sessionId } = await r.service.send(
		r.bot.id,
		'hold',
		undefined,
		TRIGGER,
	);
	await until(
		r.service,
		'changed',
		() => r.sessions.get(sessionId).retryAt != null,
	);
	const run = r.service.activeRuns.get(sessionId).task;
	await r.service.shutdown();
	await run;
	interrupted(r, sessionId);
	assert.equal(r.sessions.get(sessionId).retryAt, null);
});

test('a task is not handed over when the execution is closed while its memory index is read', async (t) => {
	const r = await setup(t);
	let settle;
	const reading = new Promise((resolve) => {
		r.memories.indexContext = () => {
			resolve();
			return new Promise((ok) => {
				settle = () => ok('');
			});
		};
	});
	const { sessionId } = await r.service.send(
		r.bot.id,
		'hold',
		undefined,
		TRIGGER,
	);
	await reading;
	const run = r.service.activeRuns.get(sessionId).task;
	await r.service.shutdown();
	settle();
	await run;
	const record = interrupted(r, sessionId);
	assert.equal(record.dispatchedAt ?? null, null);
	assert.equal(record.updates.length, 0);
});

test('work queued at shutdown is stopped because the server restarted', async (t) => {
	const r = await setup(t);
	for (let n = 0; n < 4; n++) await hold(r);
	const { sessionId } = await r.service.send(
		r.bot.id,
		'hold',
		undefined,
		TRIGGER,
	);
	assert.equal(r.sessions.get(sessionId).state, 'queued');
	await r.service.shutdown();
	const record = r.sessions.get(sessionId);
	assert.equal(record.state, 'stopped');
	assert.equal(record.firing, 'skipped');
	assert.equal(record.reason, 'server restarted');
});

test('a user stop that is still finishing at shutdown stays stopped and is not told', async (t) => {
	const r = await setup(t);
	const id = await hold(r);
	const stop = r.service.stop(r.bot.id, id);
	await r.service.shutdown();
	await stop;
	assert.equal(r.sessions.get(id).state, 'stopped');
	const second = await r.start();
	assert.equal(second.sessions.get(id).state, 'stopped');
	assert.equal(notices(second, r.bot.id, id).length, 0);
});

test('shutdown cancels queued work even when the bot is disabled', async (t) => {
	const r = await setup(t);
	for (let n = 0; n < 4; n++) await hold(r);
	const { sessionId } = await r.service.send(
		r.bot.id,
		'hold',
		undefined,
		TRIGGER,
	);
	r.service.enableBot(r.bot.id, false);
	await r.service.shutdown();
	const record = r.sessions.get(sessionId);
	assert.equal(record.state, 'stopped');
	assert.equal(record.firing, 'skipped');
	assert.equal(record.reason, 'server restarted');
});

for (const temporary of [true, false])
	test(`shutdown during ${temporary ? 'temporary' : 'permanent'} startup error redaction preserves interruption`, async (t) => {
		const r = await setup(t);
		r.environment.prepareSession = async () => {
			throw new BotStartupError(
				'prepare',
				'engine-deadline',
				temporary,
				'slow',
			);
		};
		let settle;
		const redacting = new Promise((resolve) => {
			r.service.redactMessage = async (_botId, value) => {
				resolve();
				if (!settle)
					await new Promise((ok) => {
						settle = ok;
					});
				return value;
			};
		});
		const { sessionId } = await r.service.send(
			r.bot.id,
			'hold',
			undefined,
			TRIGGER,
		);
		await redacting;
		const run = r.service.activeRuns.get(sessionId).task;
		await r.service.shutdown();
		settle();
		// Let the pending redaction settle and check before any retry delay expires.
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(interrupted(r, sessionId).retryAt ?? null, null);
		assert.equal(r.service.retryWaits.has(sessionId), false);
		await run;
		interrupted(r, sessionId);
	});

test('stopping the bot while the server runs records stopped', async (t) => {
	const r = await setup(t);
	const id = await hold(r);
	await r.service.stopBot(r.bot.id);
	assert.equal(r.sessions.get(id).state, 'stopped');
	assert.equal(r.sessions.get(id).reason, null);
});

test('an unconfirmed cleanup at shutdown keeps interrupted and does not skip other executions', async (t) => {
	t.mock.method(console, 'error', () => {});
	const failing = new Set();
	const r = await setup(t, {
		execFailure: (args) =>
			args[1] === '--kill' && failing.has(args[2])
				? new Error('engine operation deadline exceeded')
				: undefined,
	});
	const ids = [await hold(r), await hold(r)];
	for (const id of ids) failing.add(id);
	await assert.rejects(r.service.shutdown());
	await idle(r);
	for (const id of ids) {
		interrupted(r, id);
		assert.match(r.sessions.get(id).runnerOutput, /Cleanup failed/);
	}
});

test('a cleanup failure that blocks the bot at shutdown is recorded as failed', async (t) => {
	t.mock.method(console, 'error', () => {});
	const r = await setup(t, {
		execFailure: (args) =>
			args[1] === '--kill' && !args[2].startsWith('mcp-')
				? new Error('engine operation deadline exceeded')
				: undefined,
	});
	const ids = [await hold(r), await hold(r), await hold(r)];
	await assert.rejects(r.service.shutdown());
	await idle(r);
	const records = ids.map((id) => r.sessions.get(id));
	assert.deepEqual(records.map((s) => s.state).sort(), [
		'failed',
		'interrupted',
		'interrupted',
	]);
	const failed = records.find((s) => s.state === 'failed');
	assert.equal(failed.cause, 'engine');
	assert.match(failed.reason, /consecutive cleanup failures/);
});

// @covers bot-failure-follow-up: The user is told when the server stopped during an execution
test('each interrupted chat and trigger execution of a bot gets its own notice, and none is resumed', async (t) => {
	const r = await setup(t);
	const ids = [await hold(r), await hold(r, TRIGGER)];
	await r.service.shutdown();
	const second = await r.start();
	for (const id of ids) {
		interrupted(second, id);
		assert.equal(notices(second, r.bot.id, id).length, 1);
	}
	await second.service.failureFollowUps.idle(r.bot.id);
	assert.equal([...second.sessions.each(r.bot.id)].length, 2);
});

test('a killed server leaves records that the next start interrupts with the same reason and notice', async (t) => {
	const r = await setup(t);
	const dispatched = { dispatchedAt: Date.now() };
	const chat = leftRunning(r, CHAT, dispatched);
	const unanswered = leftRunning(r, CHAT);
	const trigger = leftRunning(r, TRIGGER, dispatched);
	const early = leftRunning(r, TRIGGER);
	const checkIn = leftRunning(
		r,
		{ kind: 'check-in', watchedSessionId: chat, runningMinutes: 15 },
		dispatched,
	);
	const remember = leftRunning(
		r,
		{ kind: 'remember', messageId: 'd'.repeat(24) },
		dispatched,
	);
	await r.service.reconcileNow();
	await r.service.reconcileNow();
	for (const [id, count] of [
		[chat, 1],
		[unanswered, 1],
		[trigger, 1],
		[early, 0],
		[checkIn, 0],
		[remember, 0],
	]) {
		interrupted(r, id);
		assert.equal(notices(r, r.bot.id, id).length, count);
	}
});

test('an interrupted record without the reason gets no notice', async (t) => {
	const r = await setup(t);
	const id = leftRunning(r, CHAT, { dispatchedAt: Date.now() });
	r.sessions.patch(id, { state: 'interrupted', endedAt: Date.now() });
	await r.service.reconcileNow();
	assert.equal(notices(r, r.bot.id, id).length, 0);
});

// @covers bot-failure-follow-up: The user is told when the server stopped during an execution
test('a lost notice is posted at the next reconciliation, and not after the chat is cleared', async (t) => {
	t.mock.method(console, 'error', () => {});
	const r = await setup(t);
	const loseNotice = async (id) => {
		const post = r.service.messages.post;
		r.service.messages.post = () => {
			throw new Error('disk full');
		};
		await r.service.reconcileNow();
		r.service.messages.post = post;
		interrupted(r, id);
		assert.equal(notices(r, r.bot.id, id).length, 0);
	};
	const first = leftRunning(r, CHAT, { dispatchedAt: Date.now() });
	await loseNotice(first);
	await r.service.reconcileNow();
	assert.equal(notices(r, r.bot.id, first).length, 1);

	const second = leftRunning(r, CHAT, { dispatchedAt: Date.now() });
	await loseNotice(second);
	await r.service.clearMessages(r.bot.id);
	await r.service.reconcileNow();
	assert.equal(notices(r, r.bot.id, second).length, 0);
});

test('the notice is posted when the engine is unavailable at startup', async (t) => {
	const r = await setup(t);
	const id = await hold(r);
	await r.service.shutdown();
	const second = await r.start({ engineAvailable: false });
	interrupted(second, id);
	assert.equal(notices(second, r.bot.id, id).length, 1);
});

for (const how of ['shutdown', 'crash'])
	test(`an old execution beyond the retained count is told before its record may go (${how})`, async (t) => {
		const r = await setup(t);
		const old = Date.now() - 40 * 24 * 60 * 60_000;
		let id;
		if (how === 'shutdown') {
			id = await hold(r);
			r.sessions.patch(id, { startedAt: old });
		} else id = leftRunning(r, CHAT, { dispatchedAt: old, startedAt: old });
		for (let n = 0; n < 200; n++) {
			const s = r.sessions.create(r.bot.id, { kind: 'chat' }, SNAPSHOT);
			r.sessions.patch(s.id, { state: 'completed', endedAt: Date.now() });
		}
		let next = r;
		if (how === 'shutdown') {
			const run = r.service.activeRuns.get(id).task;
			await r.service.shutdown();
			await run;
			interrupted(r, id);
			next = await r.start();
		} else await r.service.reconcileNow();
		assert.equal(notices(next, r.bot.id, id).length, 1);
		assert.throws(() => next.sessions.get(id), /not found/);
	});

for (const how of ['shutdown', 'crash'])
	for (const open of [true, false])
		// @covers bot-failure-follow-up: The user is told when the server stopped during an execution
		test(`an interruption wakes nothing and leaves ${open ? 'an open' : 'no'} failure episode (${how})`, async (t) => {
			const r = await setup(t, {}, { investigateFailures: true });
			const followUps = r.service.failureFollowUps;
			if (open) {
				// A failed execution of the trigger opens its episode.
				const { sessionId } = await r.service.send(
					r.bot.id,
					'background-stopped',
					undefined,
					TRIGGER,
				);
				await until(
					r.service,
					'changed',
					() => r.sessions.get(sessionId).state === 'failed',
				);
				await followUps.idle(r.bot.id);
				await idle(r);
				await followUps.idle(r.bot.id);
			}
			const runs = () =>
				[...r.sessions.each(r.bot.id)].filter((s) => s.origin.kind === 'failure')
					.length;
			const before = runs();
			const id =
				how === 'shutdown'
					? await hold(r, TRIGGER)
					: leftRunning(r, TRIGGER, { dispatchedAt: Date.now() });
			const calls = [];
			for (const name of ['accept', 'closeEpisode']) {
				const original = followUps[name];
				followUps[name] = function (...args) {
					calls.push(name);
					return original.apply(this, args);
				};
			}
			if (how === 'shutdown') await r.service.shutdown();
			else await r.service.reconcileNow();
			interrupted(r, id);
			await followUps.idle(r.bot.id);
			assert.deepEqual(calls, []);
			assert.equal(runs(), before);
		});

test('reconciliation keeps the interruption reason when a firing is still pending', async (t) => {
	const r = await setup(t);
	const id = leftRunning(r, TRIGGER, {
		firing: 'pending',
		dispatchedAt: Date.now(),
	});
	await r.service.reconcileNow();
	interrupted(r, id);
	assert.equal(r.sessions.get(id).firing, 'skipped');
	assert.equal(notices(r, r.bot.id, id).length, 1);
});
