import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';

// A bot whose own startup cleanup is unconfirmed says so.
const UNCONFIRMED = /could not be cleaned up in the bot container/;
// The server-wide gate: the engine itself is unavailable.
const NOT_STARTED = /could not start/;

async function setup(t, extra = {}) {
	const root = mkdtempSync(join(tmpdir(), 'bots-per-bot-reconcile-'));
	const execs = [];
	const failing = new Set();
	// A test may override how the engine reports one bot container: a
	// function of the default container, returning another or undefined
	// (removed), or throwing (unreadable).
	const containers = new Map();
	const options = {
		...extra,
		execs,
		inspect: (name, container) =>
			containers.has(name) ? containers.get(name)(container) : container,
		// Bot B's startup cleanup fails, as when its container hits its pids
		// limit or the exec outlives its deadline.
		execFailure: (args, container) =>
			args[1] === '--kill-all' && failing.has(container)
				? new Error('pids limit reached')
				: undefined,
	};
	const r = await runtime(root, options);
	t.after(async () => {
		await r.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const save = (name) =>
		r.service.save({
			name,
			agentId: 'fake.agent',
			signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
		});
	const a = await save('Alpha');
	const b = await save('Beta');
	const killAlls = (bot) =>
		execs.filter(
			(e) =>
				e.container === `terminay-bot-${bot.id}` && e.args[1] === '--kill-all',
		).length;
	const name = (bot) => `terminay-bot-${bot.id}`;
	return { ...r, a, b, execs, failing, killAlls, options, containers, name };
}
const completed = (r, id) =>
	until(r.service, 'changed', () => r.sessions.get(id).state === 'completed');

// @covers terminay-bots: Startup cleanup is confirmed per bot
test("one bot's failed startup cleanup refuses only that bot and never re-cleans another", async (t) => {
	const r = await setup(t);
	r.failing.add(`terminay-bot-${r.b.id}`);
	r.execs.length = 0;
	// A server restart: every running container's leftover processes are ended.
	await r.service.reconcile();
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.killAlls(r.b), 1);

	// Bot A is unaffected by bot B's failure.
	const first = await r.service.send(r.a.id, 'normal');
	await completed(r, first.sessionId);

	// Bot B is refused, and each refused message retries only B's cleanup.
	await assert.rejects(r.service.send(r.b.id, 'normal'), UNCONFIRMED);
	await assert.rejects(r.service.send(r.b.id, 'normal'), UNCONFIRMED);
	assert.equal(r.killAlls(r.b), 3);

	// A's container (where a Shell or sign-in session may now be open) is
	// never swept again, and A keeps admitting work.
	const second = await r.service.send(r.a.id, 'normal');
	await completed(r, second.sessionId);
	assert.equal(r.killAlls(r.a), 1);

	// Once B's cleanup is confirmed, B admits new executions.
	r.failing.clear();
	const recovered = await r.service.send(r.b.id, 'normal');
	await completed(r, recovered.sessionId);
	assert.equal(r.killAlls(r.b), 4);
	assert.equal(r.killAlls(r.a), 1);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('an engine unavailable at startup refuses every bot until a retry sweeps each unconfirmed bot once', async (t) => {
	const r = await setup(t);
	r.options.engineAvailable = false;
	r.execs.length = 0;
	await r.service.reconcile();
	assert.equal(r.killAlls(r.a), 0);
	await assert.rejects(r.service.send(r.a.id, 'normal'), NOT_STARTED);
	await assert.rejects(r.service.send(r.b.id, 'normal'), NOT_STARTED);

	r.options.engineAvailable = true;
	const first = await r.service.send(r.a.id, 'normal');
	await completed(r, first.sessionId);
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.killAlls(r.b), 1);
	const second = await r.service.send(r.b.id, 'normal');
	await completed(r, second.sessionId);
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.killAlls(r.b), 1);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('a confirmed bot is not swept again by server-wide retries after helper removal fails', async (t) => {
	const r = await setup(t);
	const removeHelpers = r.hooks.removeHelpers;
	let helpersFail = true;
	r.hooks.removeHelpers = async () => {
		if (helpersFail) throw new Error('helper removal failed');
		return removeHelpers();
	};
	r.execs.length = 0;
	await r.service.reconcile();
	assert.equal(r.killAlls(r.a), 1);
	// Every bot is refused while helpers remain.
	await assert.rejects(r.service.send(r.a.id, 'normal'), NOT_STARTED);
	// A retry while the engine is unavailable un-confirms nobody.
	r.options.engineAvailable = false;
	await assert.rejects(r.service.send(r.b.id, 'normal'), NOT_STARTED);
	r.options.engineAvailable = true;
	helpersFail = false;
	const sent = await r.service.send(r.a.id, 'normal');
	await completed(r, sent.sessionId);
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.killAlls(r.b), 1);
});

const state = (State) => (c) => ({ ...c, State });
const PAUSED = state({ Running: true, Paused: true, Status: 'paused' });
const EXITED = state({ Running: false, Status: 'exited' });
const REMOVED = () => undefined;
const UNREADABLE = () => {
	throw new Error('engine timed out');
};
const ANOTHER_BOTS = (c) => ({
	...c,
	Config: { Labels: { ...c.Config.Labels, 'terminay.bot': 'someone-else' } },
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test("a retry reads the bot's container live and fails closed", async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	r.execs.length = 0;
	for (const refused of [PAUSED, UNREADABLE, ANOTHER_BOTS]) {
		r.containers.set(r.name(r.b), refused);
		await assert.rejects(r.service.send(r.b.id, 'normal'), UNCONFIRMED);
	}
	assert.equal(r.execs.length, 0);
	for (const gone of [REMOVED, EXITED]) {
		r.failing.add(r.name(r.b));
		r.service.startupUncleaned.add(r.b.id);
		r.containers.set(r.name(r.b), gone);
		// Confirmed without running anything in a container.
		const sent = await r.service.send(r.b.id, 'normal');
		assert.equal(r.killAlls(r.b), 0);
		r.containers.clear();
		await completed(r, sent.sessionId);
	}
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('a server-wide retry reads an unconfirmed container live and fails closed', async (t) => {
	const r = await setup(t);
	const removeHelpers = r.hooks.removeHelpers;
	let helpersFail = true;
	r.hooks.removeHelpers = async () => {
		if (helpersFail) throw new Error('helper removal failed');
		return removeHelpers();
	};
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	r.failing.clear();
	r.execs.length = 0;
	helpersFail = false;
	// The gate's retry finds B paused: B stays refused, A is admitted.
	r.containers.set(r.name(r.b), PAUSED);
	const sent = await r.service.send(r.a.id, 'normal');
	await completed(r, sent.sessionId);
	assert.equal(r.killAlls(r.b), 0);
	assert.equal(r.killAlls(r.a), 0);
	await assert.rejects(r.service.send(r.b.id, 'normal'), UNCONFIRMED);
	r.containers.clear();
	const recovered = await r.service.send(r.b.id, 'normal');
	await completed(r, recovered.sessionId);
	assert.equal(r.killAlls(r.b), 1);
});

/** Hold bot B's `--kill-all` until the returned release is called. */
async function holdKillAll(t, r) {
	const driver = await r.hooks.driver();
	const exec = driver.exec;
	let release;
	const held = new Promise((resolve) => {
		release = resolve;
	});
	let reached;
	const started = new Promise((resolve) => {
		reached = resolve;
	});
	driver.exec = async (container, args, options) => {
		if (container === r.name(r.b) && args[1] === '--kill-all') {
			reached();
			await held;
		}
		return exec.call(driver, container, args, options);
	};
	t.after(() => {
		driver.exec = exec;
	});
	return { release, started };
}

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('concurrent messages to an unconfirmed bot share one cleanup retry', async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	r.failing.clear();
	r.execs.length = 0;
	const hold = await holdKillAll(t, r);
	const first = r.service.send(r.b.id, 'normal');
	await hold.started;
	const second = r.service.send(r.b.id, 'normal');
	await new Promise((resolve) => setTimeout(resolve, 20));
	hold.release();
	const sent = await Promise.all([first, second]);
	assert.equal(r.killAlls(r.b), 1);
	for (const s of sent) await completed(r, s.sessionId);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test("a trigger firing on an unconfirmed bot is refused with the cleanup reason while another bot's runs", async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	const origin = (n) => ({
		kind: 'trigger',
		triggerId: 't',
		firingId: `f${n}`,
	});
	await assert.rejects(
		r.service.send(r.b.id, 'normal', undefined, origin(1)),
		(error) =>
			UNCONFIRMED.test(error.message) && error.failureCause === 'engine',
	);
	const fired = await r.service.send(r.a.id, 'normal', undefined, origin(2));
	await completed(r, fired.sessionId);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('failure follow-ups resume for a confirmed bot at startup and for another once its cleanup is confirmed', async (t) => {
	const r = await setup(t);
	const resumed = [];
	const followUps = r.service.failureFollowUps;
	const reconcile = followUps.reconcile.bind(followUps);
	followUps.reconcile = (ids) => {
		resumed.push([...ids]);
		return reconcile(ids);
	};
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	assert.deepEqual(resumed, [[r.a.id]]);
	r.failing.clear();
	const sent = await r.service.send(r.b.id, 'normal');
	assert.deepEqual(resumed, [[r.a.id], [r.b.id]]);
	await completed(r, sent.sessionId);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('deleting a bot whose startup cleanup is unconfirmed drops it', async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	await r.service.remove(r.b.id, false, true);
	assert.equal(r.service.startupUncleaned.has(r.b.id), false);
	const sent = await r.service.send(r.a.id, 'normal');
	await completed(r, sent.sessionId);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('a message dispatched before startup reconciliation has run sweeps every container', async (t) => {
	const r = await setup(t);
	// As at a server start, before the startup reconciliation runs.
	r.service.initialized = false;
	r.service.startupMarked = false;
	r.execs.length = 0;
	const sent = await r.service.send(r.a.id, 'normal');
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.killAlls(r.b), 1);
	await completed(r, sent.sessionId);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('a bot deleted while its cleanup retry runs keeps no state', async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	r.failing.clear();
	const hold = await holdKillAll(t, r);
	const refused = r.service.send(r.b.id, 'normal').catch((error) => error);
	await hold.started;
	await r.service.remove(r.b.id, false, true);
	const before = r.activity.length;
	hold.release();
	await refused;
	assert.equal(
		r.activity.slice(before).some(([id]) => id === r.b.id),
		false,
	);
	assert.equal(r.service.startupUncleaned.has(r.b.id), false);
});

// @covers terminay-bots: Startup cleanup is confirmed per bot
test('a full reconciliation waits out a running per-bot retry and then sweeps every container', async (t) => {
	const r = await setup(t);
	r.failing.add(r.name(r.b));
	await r.service.reconcile();
	r.failing.clear();
	r.execs.length = 0;
	const hold = await holdKillAll(t, r);
	const retried = r.service.send(r.b.id, 'normal');
	await hold.started;
	const restart = r.service.reconcile();
	await new Promise((resolve) => setTimeout(resolve, 20));
	hold.release();
	await restart;
	const sent = await retried.catch(() => undefined);
	// The retry's sweep, then the full pass's sweep of both containers.
	assert.equal(r.killAlls(r.b), 2);
	assert.equal(r.killAlls(r.a), 1);
	assert.equal(r.service.startupUncleaned.size, 0);
	if (sent) await completed(r, sent.sessionId).catch(() => undefined);
});
