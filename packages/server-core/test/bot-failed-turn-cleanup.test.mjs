import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BOT_CLEANUP_FAILURE_LIMIT } from '../dist/botService/queue.js';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';

// A failed turn whose agent kill is unconfirmed once counts toward the
// cleanup-failure limit like any other execution (issue #1050).
async function setup(t, failing) {
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	const root = mkdtempSync(join(tmpdir(), 'bots-failed-turn-cleanup-'));
	const r = await runtime(root, {
		execFailure: (args) => {
			if (args[1] !== '--kill' || args[2].startsWith('mcp-')) return;
			if (failing.agentKills > 0) {
				failing.agentKills--;
				return new Error('engine operation deadline exceeded');
			}
		},
	});
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
		// A failure investigation is an execution too; keep the count to the
		// turns under test.
		investigateFailures: false,
	});
	return { ...r, bot, logged };
}
const reported = (r, id) =>
	until(r.service, 'changed', () =>
		/Cleanup failed:/.test(r.sessions.get(id).runnerOutput),
	);
const settled = (r, id) =>
	until(
		r.service,
		'changed',
		() =>
			!['queued', 'running', 'needs-you'].includes(r.sessions.get(id).state),
	);

// @covers terminay-bots: Stopping a turn and closing an agent
test('a failed turn whose cleanup fails once keeps its reason, counts toward the limit and does not block the bot', async (t) => {
	const failing = { agentKills: 1 };
	const r = await setup(t, failing);
	// Four held turns fill the work slots, the failing turn takes the chat
	// reserve, and the next message waits behind it.
	for (let n = 0; n < 4; n++) await r.service.send(r.bot.id, 'hold');
	const failed = await r.service.send(r.bot.id, 'eagain');
	const waiting = await r.service.send(r.bot.id, 'normal');
	assert.equal(r.sessions.get(waiting.sessionId).state, 'queued');
	await settled(r, failed.sessionId);
	await settled(r, waiting.sessionId);
	// The queue reports the cleanup failure after the turn has ended.
	await reported(r, failed.sessionId);

	assert.equal(failing.agentKills, 0, 'the agent kill failed once');
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	const record = r.sessions.get(failed.sessionId);
	assert.equal(record.state, 'failed');
	assert.equal(record.reason, 'The agent could not start a process (EAGAIN).');
	assert.doesNotMatch(record.reason, /cleanup/);
	assert.match(record.runnerOutput, /Cleanup failed: .*deadline exceeded/);
	assert.ok(
		r.logged.some(
			(l) => l.includes('bot cleanup failed') && l.includes(failed.sessionId),
		),
		'the cleanup failure is logged',
	);
	assert.throws(
		() => r.service.runtime.assert(failed.sessionId),
		/no longer active/,
	);
	assert.equal(
		r.sessions.get(waiting.sessionId).state,
		'completed',
		'waiting work is not cancelled',
	);
});

// @covers terminay-bots: Stopping a turn and closing an agent
test('failed turns whose cleanup fails block the bot only at the limit, and the next message recovers them', async (t) => {
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT };
	const r = await setup(t, failing);
	const ids = [];
	for (let n = 0; n < BOT_CLEANUP_FAILURE_LIMIT; n++) {
		const run = await r.service.send(r.bot.id, 'eagain');
		await settled(r, run.sessionId);
		await reported(r, run.sessionId);
		await until(
			r.service,
			'changed',
			() => r.service.queue.active(r.bot.id).length === 0,
		);
		ids.push(run.sessionId);
		const last = n === BOT_CLEANUP_FAILURE_LIMIT - 1;
		assert.equal(
			r.service.queue.blocked(r.bot.id),
			last,
			`after turn ${n + 1}`,
		);
		const record = r.sessions.get(run.sessionId);
		assert.equal(record.state, 'failed');
		if (last) {
			assert.equal(record.cause, 'engine');
			assert.match(record.reason, /consecutive cleanup failures/);
		} else
			assert.equal(
				record.reason,
				'The agent could not start a process (EAGAIN).',
			);
	}

	const posted = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	assert.equal(posted.error, undefined);
	await settled(r, posted.sessionId);
	assert.equal(r.sessions.get(posted.sessionId).state, 'completed');
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	for (const id of ids)
		assert.match(r.sessions.get(id).runnerOutput, /cleanup confirmed on retry/);
});
