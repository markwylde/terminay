import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BOT_CLEANUP_FAILURE_LIMIT } from '../dist/botService/queue.js';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';

// The engine fails the agent's kill while `failing.agentKills` > 0.
async function setup(
	t,
	failing,
	execs = [],
	inspect = undefined,
	list = undefined,
) {
	t.mock.method(console, 'error', () => {});
	const root = mkdtempSync(join(tmpdir(), 'bots-cleanup-recovery-'));
	const r = await runtime(root, {
		execs,
		inspect,
		list,
		execFailure: (args) => {
			if (args[1] !== '--kill' || args[2].startsWith('mcp-')) return;
			// A kill run in a stopped container fails for good.
			if (failing.sessions?.has(args[2]))
				return new Error('container is not running');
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
	});
	return { ...r, bot };
}
const ended = (r, id) =>
	until(
		r.service,
		'changed',
		() =>
			!['queued', 'running', 'needs-you'].includes(r.sessions.get(id).state) &&
			r.service.queue.active(r.bot.id).length === 0,
	);
async function block(r) {
	const ids = [];
	for (let n = 0; n < BOT_CLEANUP_FAILURE_LIMIT; n++) {
		const run = await r.service.send(r.bot.id, 'normal');
		await ended(r, run.sessionId);
		ids.push(run.sessionId);
	}
	assert.equal(r.service.queue.blocked(r.bot.id), true);
	return ids;
}

test('a bot blocked by unconfirmed cleanup retries it on the next message and runs it', async (t) => {
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT };
	const execs = [];
	const r = await setup(t, failing, execs);
	const ids = await block(r);

	const posted = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	assert.equal(posted.error, undefined);
	await ended(r, posted.sessionId);
	assert.equal(r.sessions.get(posted.sessionId).state, 'completed');
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	for (const id of ids) {
		assert.equal(
			execs.filter((e) => e.args[1] === '--kill' && e.args[2] === id).length,
			2,
			'each unconfirmed session is killed again',
		);
		assert.match(r.sessions.get(id).runnerOutput, /cleanup confirmed on retry/);
	}
});

test('while the retried cleanup fails the message names it, not sign-in, and a later message recovers', async (t) => {
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT + 1 };
	const r = await setup(t, failing);
	await block(r);

	const posted = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	assert.match(posted.error, /could not be cleaned up/);
	assert.doesNotMatch(posted.error, /sign-in/i);

	const retry = await r.service.postUserMessage(r.bot.id, 'normal', 'again');
	assert.equal(retry.error, undefined);
	await ended(r, retry.sessionId);
	assert.equal(r.sessions.get(retry.sessionId).state, 'completed');
});

test('re-enabling a blocked bot does not fail, and its next execution recovers', async (t) => {
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT };
	const r = await setup(t, failing);
	await block(r);
	r.service.enableBot(r.bot.id, false);
	r.service.enableBot(r.bot.id, true);
	const next = await r.service.send(r.bot.id, 'normal');
	await ended(r, next.sessionId);
	assert.equal(r.sessions.get(next.sessionId).state, 'completed');
});

test('a remember execution whose cleanup is unconfirmed counts toward the block, and the next message is refused until a retry confirms it', async (t) => {
	// Two work cleanups, the remember pass's cleanup, and the first retry fail.
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT + 1 };
	const r = await setup(t, failing);
	for (let n = 0; n < BOT_CLEANUP_FAILURE_LIMIT - 1; n++) {
		const run = await r.service.send(r.bot.id, 'normal');
		await ended(r, run.sessionId);
	}
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	await r.service.save({ ...r.bots.get(r.bot.id), rememberRules: true });
	const rule = '- When a release is cut: tag it.';
	const message = r.service.messages.post(
		r.bot.id,
		'user',
		`remember: ${rule}`,
		null,
		'rule',
	);
	const pass = await r.service.send(r.bot.id, 'check', undefined, {
		kind: 'remember',
		messageId: message.id,
	});
	await ended(r, pass.sessionId);
	assert.equal(r.service.queue.blocked(r.bot.id), true);
	assert.match(
		r.sessions.get(pass.sessionId).reason,
		/consecutive cleanup failures/,
	);
	// A pass whose cleanup failed records nothing, though it answered a rule.
	await r.service.remember.idle();
	assert.equal(r.sessions.get(pass.sessionId).remember, undefined);
	assert.ok(!(r.helper.files.get('MEMORY.md')?.text ?? '').includes(rule));
	assert.equal(
		r.service.messages
			.list(r.bot.id, { limit: 25 })
			.items.filter((m) => m.activity?.tool === 'remember').length,
		0,
	);

	const refused = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	assert.match(refused.error, /could not be cleaned up/);
	assert.doesNotMatch(refused.error, /sign-in/i);

	const retry = await r.service.postUserMessage(r.bot.id, 'normal', 'again');
	assert.equal(retry.error, undefined);
	await ended(r, retry.sessionId);
	assert.equal(r.sessions.get(retry.sessionId).state, 'completed');
	assert.match(
		r.sessions.get(pass.sessionId).runnerOutput,
		/cleanup confirmed on retry/,
	);
});

// The engine is back, but the bot's container may have stopped or been
// removed while its cleanup was unconfirmed: nothing can run inside it then.
const managed = (owned, labels) => ({
	...owned,
	Config: { Labels: { ...owned.Config.Labels, ...labels } },
});
const stopped = { Running: false, Status: 'exited' };
const containers = {
	running: (owned) => owned,
	stopped: (owned) => ({ ...owned, State: stopped }),
	missing: () => undefined,
	unreachable: () => {
		throw new Error('engine socket unavailable');
	},
	'created, never started': (owned) => ({
		...owned,
		State: { Running: false, Status: 'created' },
	}),
	dead: (owned) => ({ ...owned, State: { Running: false, Status: 'dead' } }),
	'paused on Docker': (owned) => ({
		...owned,
		State: { Running: true, Paused: true, Status: 'paused' },
	}),
	restarting: (owned) => ({
		...owned,
		State: { Running: true, Restarting: true, Status: 'restarting' },
	}),
	'being removed': (owned) => ({
		...owned,
		State: { Running: false, Status: 'removing' },
	}),
	paused: (owned) => ({
		...owned,
		State: { Running: false, Paused: true, Status: 'paused' },
	}),
	'without a state': (owned) => ({ ...owned, State: undefined }),
	'running, not managed': (owned) => ({ ...owned, Config: { Labels: {} } }),
	'stopped, not managed': (owned) => ({
		...owned,
		State: stopped,
		Config: { Labels: {} },
	}),
	"another server's": (owned) => ({
		...managed(owned, { 'terminay.server': 'elsewhere' }),
		State: stopped,
	}),
	"another bot's": (owned) => ({
		...managed(owned, { 'terminay.bot': 'other' }),
		State: stopped,
	}),
};
async function setupContainer(t) {
	const failing = { agentKills: BOT_CLEANUP_FAILURE_LIMIT };
	const container = { mode: 'running' };
	const execs = [];
	const lists = [];
	const r = await setup(
		t,
		failing,
		execs,
		(_name, owned) =>
			container.mode === 'renamed'
				? undefined
				: containers[container.mode](owned),
		(args) => {
			lists.push(args);
			return container.mode === 'renamed' ? 'f00d\n' : '';
		},
	);
	const ids = await block(r);
	// Any further kill of those sessions fails, as it would in a stopped
	// container; later executions clean up normally.
	failing.sessions = new Set(ids);
	const before = execs.length;
	const execsSince = () => execs.slice(before);
	return { r, ids, container, execsSince, lists };
}

for (const mode of ['stopped', 'missing', 'created, never started', 'dead']) {
	test(`a blocked bot whose container is ${mode} confirms its cleanup without a kill and runs the next message`, async (t) => {
		const { r, ids, container, execsSince } = await setupContainer(t);
		container.mode = mode;

		const posted = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
		assert.equal(posted.error, undefined);
		assert.equal(r.service.queue.blocked(r.bot.id), false);
		assert.deepEqual(r.service.queue.uncleaned(r.bot.id), []);
		for (const id of ids) {
			assert.equal(
				execsSince().filter((e) => e.args[2] === id).length,
				0,
				'nothing is run in the container for a confirmed session',
			);
			assert.match(
				r.sessions.get(id).runnerOutput,
				/cleanup confirmed on retry: the bot container was not running/,
			);
		}
		await ended(r, posted.sessionId);
		assert.equal(r.sessions.get(posted.sessionId).state, 'completed');
	});
}

test('Retry recovers a message refused while the container was running, once it has stopped', async (t) => {
	const { r, container } = await setupContainer(t);
	const refused = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	assert.match(refused.error, /could not be cleaned up/);

	container.mode = 'stopped';
	const failed = r.service.messages.get(r.bot.id, refused.message.id);
	assert.equal(failed.dispatch.state, 'failed');
	const retried = await r.service.retryUserMessage(
		r.bot.id,
		failed.id,
		failed.revision,
		failed.dispatch.attempt ?? 1,
	);
	assert.equal(retried.error, undefined);
	assert.equal(r.service.queue.blocked(r.bot.id), false);
	await ended(r, retried.sessionId);
	assert.equal(r.sessions.get(retried.sessionId).state, 'completed');
});

for (const mode of [
	'unreachable',
	'renamed',
	'paused',
	'paused on Docker',
	'restarting',
	'being removed',
	'without a state',
	'running, not managed',
	'stopped, not managed',
	"another server's",
	"another bot's",
]) {
	test(`a blocked bot stays blocked when its container is ${mode}, and nothing is run in it`, async (t) => {
		const { r, ids, container, execsSince } = await setupContainer(t);
		container.mode = mode;

		const posted = await r.service.postUserMessage(r.bot.id, 'normal', 'next');
		assert.match(posted.error, /could not be cleaned up/);
		assert.equal(r.service.queue.blocked(r.bot.id), true);
		assert.deepEqual(
			r.service.queue.uncleaned(r.bot.id).sort(),
			[...ids].sort(),
		);
		assert.deepEqual(execsSince(), []);
	});
}

test('the label lookup for a renamed bot container skips its workloads and helpers', async (t) => {
	const { r, container, lists } = await setupContainer(t);
	container.mode = 'stopped';
	await r.service.postUserMessage(r.bot.id, 'normal', 'next');
	const args = lists.at(-1);
	assert.ok(args, 'running containers are listed by label');
	assert.ok(!args.includes('-a') && !args.includes('-aq'), 'only running ones');
	for (const filter of [
		'label=terminay.server=server',
		`label=terminay.bot=${r.bot.id}`,
		'label=terminay.managed=1',
		'label!=terminay.workload=1',
		'label!=terminay.helper',
	])
		assert.ok(args.includes(filter), filter);
});
