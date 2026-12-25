import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BOT_REMEMBER_TIMEOUT_MS,
	BotService,
	BotSessionStore,
} from '../dist/botService/index.js';
import {
	agent,
	credential,
	runtime,
	until,
} from './fixtures/bot-test-runtime.mjs';

const RULE =
	'- When a workflow is spawned for a task: create a bot trigger with triggers_create that checks it every 15 minutes.';

/**
 * A bot with Remember rules on unless told otherwise. Records each agent
 * process's options and each first prompt, and can make index appends fail.
 */
async function setup(
	t,
	{ driver = 'claude-code-cli', backgroundModel, rememberRules, modelId } = {},
) {
	t.mock.method(console, 'error', () => {});
	const root = mkdtempSync(join(tmpdir(), 'bots-remember-'));
	const r = await runtime(root, { remember: true });
	const state = { service: r.service, sessions: r.sessions };
	t.after(async () => {
		await state.service.shutdown();
		await r.kill();
		rmSync(root, { recursive: true, force: true });
	});
	const contribution = {
		...agent,
		nativeDriver: driver,
		...(backgroundModel ? { backgroundModel } : {}),
	};
	r.hooks.agents.botAgentContributions = () => [
		{ extensionId: 'fake', contribution },
	];
	const processes = [];
	const prompts = [];
	const firstRememberPrompt = Promise.withResolvers();
	const make = r.hooks.process;
	r.hooks.process = (o) => {
		processes.push(o);
		const process = make(o);
		const open = process.open.bind(process);
		process.open = async () => {
			const client = await open();
			const prompt = client.prompt.bind(client);
			client.prompt = (text, images) => {
				prompts.push({ sessionId: o.sessionId, text });
				if (o.purpose === 'remember') firstRememberPrompt.resolve(o.sessionId);
				if (o.purpose === 'remember' && failing.afterRememberPrompt > 0) {
					failing.rememberIndex = failing.afterRememberPrompt;
					failing.afterRememberPrompt = 0;
				}
				return prompt(text, images);
			};
			return client;
		};
		return process;
	};
	const failing = {
		appends: 0,
		acquires: 0,
		afterRememberPrompt: 0,
		rememberIndex: 0,
	};
	// The index is unavailable to the remember pass's own steps only. The
	// ordinary turn the same message starts reads the index too, in an order
	// against the pass that the scheduler decides, so a failure counted on
	// every index access would sometimes be spent on that turn instead.
	const withIndex = r.memories.withIndex.bind(r.memories);
	r.memories.withIndex = (botId, fn) => {
		if (
			failing.rememberIndex > 0 &&
			/[\\/]botService[\\/]remember\.[cm]?[jt]s:/u.test(new Error().stack ?? '')
		) {
			failing.rememberIndex--;
			return Promise.reject(new Error('Files helper unavailable'));
		}
		return withIndex(botId, fn);
	};
	const acquire = r.helper.acquire.bind(r.helper);
	r.helper.acquire = async (botId) => {
		if (failing.acquires > 0) {
			failing.acquires--;
			throw new Error('Files helper unavailable');
		}
		const files = await acquire(botId);
		return {
			...files,
			appendText: async (path, text) => {
				if (failing.appends > 0) {
					failing.appends--;
					throw new Error('Files helper unavailable');
				}
				return files.appendText(path, text);
			},
		};
	};
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
		...(modelId ? { modelId } : {}),
		...(rememberRules === undefined ? {} : { rememberRules }),
	});
	return {
		...r,
		bot,
		processes,
		prompts,
		firstRememberPrompt: firstRememberPrompt.promise,
		failing,
		root,
		state,
	};
}
const service = (r) => r.state.service;
const rememberSessions = (r) =>
	[...r.state.sessions.each(r.bot.id, { origin: 'remember' })];
// The service can emit its last change before the client receives the prompt.
async function holdRememberPass(r, text) {
	await service(r).postUserMessage(r.bot.id, text, 'hold');
	const sessionId = await r.firstRememberPrompt;
	const pass = rememberSessions(r).find((session) => session.id === sessionId);
	assert.equal(pass?.state, 'running');
	return pass;
}

/** Every execution, remember included, has finished and recorded. */
async function quiet(r) {
	const s = service(r);
	await until(
		s,
		'changed',
		() =>
			s.queue.active(r.bot.id).length === 0 &&
			s.queue.list(r.bot.id).length === 0 &&
			s.queue.remembering(r.bot.id).length === 0,
	);
	await s.remember.idle();
}
const post = async (r, text, key = text) => {
	const posted = await service(r).postUserMessage(r.bot.id, text, key);
	await quiet(r);
	return posted;
};
const index = (r) => r.helper.files.get('MEMORY.md')?.text ?? '';
const remembered = (r) =>
	service(r)
		.messages.list(r.bot.id, { limit: 25 })
		.items.filter((m) => m.activity?.tool === 'remember');
const indexAppends = (r) =>
	r.helper.appends.filter((p) => p === 'memories/MEMORY.md').length;
/** A server restart over the same state: stores reloaded, nothing in flight. */
async function restart(r) {
	await r.state.service.shutdown();
	const sessions = new BotSessionStore(join(r.root, 'sessions'));
	const next = new BotService(r.bots, sessions, r.memories, r.hooks);
	r.state.service = next;
	r.state.sessions = sessions;
	await next.reconcile();
	await next.remember.idle();
}
/** A remember execution the last server finished up to `marker`. */
function crashedAt(r, marker) {
	const s = service(r);
	const message = s.messages.post(
		r.bot.id,
		'user',
		'a rule',
		null,
		`m${Math.random()}`,
	);
	const record = r.state.sessions.create(
		r.bot.id,
		{ kind: 'remember', messageId: message.id },
		{
			agentId: 'fake.agent',
			modelId: null,
			signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
			approvalMode: 'ask',
			instructions: '',
			context: '',
		},
	);
	r.state.sessions.patch(record.id, {
		state: 'completed',
		open: false,
		endedAt: Date.now(),
		remember: {
			line: RULE,
			preexisting: false,
			epoch: s.messages.epoch(r.bot.id),
			attempts: 0,
			...marker,
		},
	});
	return record.id;
}

// 4.4 Dispatch

// @covers terminay-bots: Remembering rules
test('a standing rule is remembered beside the reply: one append and one Remembered entry', async (t) => {
	const r = await setup(t);
	const posted = await post(
		r,
		`every workflow needs a watcher\nremember: ${RULE}`,
	);
	assert.ok(posted.sessionId);
	assert.equal(r.state.sessions.get(posted.sessionId).origin.kind, 'chat');
	const [pass] = rememberSessions(r);
	assert.equal(pass.state, 'completed');
	assert.equal(pass.origin.messageId, posted.message.id);
	assert.equal(
		index(r)
			.split('\n')
			.filter((l) => l === RULE).length,
		1,
	);
	assert.equal(indexAppends(r), 1);
	const entries = remembered(r);
	assert.equal(entries.length, 1);
	assert.equal(entries[0].excerpt, `Remembered: ${RULE}`);
	assert.equal(entries[0].threadId, undefined, 'not in the message’s thread');
	assert.equal(entries[0].executionId, pass.id);
	assert.deepEqual(entries[0].activity.target, { kind: 'memory' });
	assert.equal(entries[0].activity.outcome, 'done');
	assert.equal(r.state.sessions.get(pass.id).remember.step, 'done');
	// The next message's reply session starts with the line in its index.
	const next = await post(r, 'hello');
	assert.ok(
		r.prompts.find((p) => p.sessionId === next.sessionId).text.includes(RULE),
	);
});

test('the reply is dispatched first and exactly as it is with remembering off', async (t) => {
	const shape = async (rememberRules) => {
		const r = await setup(t, { rememberRules });
		const posted = await post(r, 'move the task into in progress');
		const reply = r.processes.find((o) => o.sessionId === posted.sessionId);
		const prompt = r.prompts.find((p) => p.sessionId === posted.sessionId).text;
		return {
			r,
			posted,
			options: {
				purpose: reply.purpose,
				modelId: reply.modelId,
				servers: reply.mcpServers.map((s) => s.name),
				snapshot: reply.snapshot,
			},
			prompt: prompt
				.replace(/"executionId":"[a-z0-9]{24}"/g, '')
				// The briefing names the trigger message's ID in prose (#817).
				.replace(/\b[a-f0-9]{24}\b/g, '<id>')
				.replace(/"now":"[^"]+"/g, '')
				.replace(/"id":"[a-z0-9]{24}"/g, '')
				.replace(/"botId":"[a-z0-9]{12}"/g, '')
				.replace(
					/"(createdAt|updatedAt|sequence|order|eventsCursor)":[^,}]+/g,
					'',
				),
		};
	};
	const on = await shape(undefined);
	const off = await shape(false);
	assert.deepEqual(on.options, off.options);
	assert.equal(on.options.purpose, undefined);
	assert.equal(on.prompt, off.prompt);
	// The pass started only after the reply was queued, and never ahead of it.
	const pass = rememberSessions(on.r)[0];
	assert.ok(pass);
	assert.ok(
		pass.startedAt >= on.r.state.sessions.get(on.posted.sessionId).startedAt,
	);
	assert.deepEqual(rememberSessions(off.r), []);
});

test('a remember pass prepares after the reply beside it, so the reply alone decides a container update', async (t) => {
	const r = await setup(t);
	const calls = [];
	let release;
	const held = new Promise((resolve) => {
		release = resolve;
	});
	r.environment.prepareSession = async (botId, ...options) => {
		calls.push({ botId, options });
		// The reply's preparation is slow, as an image update is.
		if (calls.length === 1) await held;
		return { environment: {}, memoryLink: null };
	};
	const s = service(r);
	const posted = await s.postUserMessage(r.bot.id, 'keep me posted', 'k1');
	await until(s, 'changed', () =>
		s.queue.active(r.bot.id).some((i) => i.origin.kind === 'remember'),
	);
	// Both are active; the pass is only waiting, and is reported as such.
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(calls.length, 1);
	assert.deepEqual(calls[0].options, []);
	const [, running, , remembering] = r.activity.at(-1);
	assert.equal(running, 2);
	assert.equal(remembering, 1);
	release();
	await quiet(r);
	assert.equal(calls.length, 2);
	assert.deepEqual(calls[1].options, [{ remember: true }]);
	assert.equal(r.state.sessions.get(posted.sessionId).state, 'completed');
	assert.equal(rememberSessions(r)[0].state, 'completed');
	// Every report counts the remember executions among the running ones.
	for (const [, active, , pass] of r.activity) assert.ok(pass <= active);
	assert.deepEqual(r.activity.at(-1).slice(1), [0, 0, 0]);
});

// @covers terminay-bots: Remembering rules
test('nothing is remembered from a trigger, a retry, an edit, a bot post or an action entry', async (t) => {
	const r = await setup(t);
	const s = service(r);
	// A trigger firing.
	const fired = await s.send(r.bot.id, 'trigger work', undefined, {
		kind: 'trigger',
		triggerId: 'trigger-1',
		triggerName: 'Nightly',
		fireTime: Date.now(),
	});
	await quiet(r);
	assert.ok(fired.sessionId);
	// A bot post (the fake reply posts one) and an action entry.
	s.messages.post(r.bot.id, 'bot', `remember: ${RULE}`, null, 'bot-post');
	s.messages.recordActivity(r.bot.id, fired.sessionId, {
		text: 'Opened a terminal',
		tool: 'open_terminal',
		outcome: 'done',
	});
	await quiet(r);
	assert.deepEqual(rememberSessions(r), []);
	// One user message: exactly one pass, and its edit adds none.
	const posted = await post(r, 'hello');
	assert.equal(rememberSessions(r).length, 1);
	s.messages.edit(
		r.bot.id,
		posted.message.id,
		posted.message.revision,
		`remember: ${RULE}`,
	);
	await quiet(r);
	assert.equal(rememberSessions(r).length, 1);
	// A retry of a message whose start failed queues no second pass.
	await s.save({ ...r.bots.get(r.bot.id), signIn: { kind: 'none' } });
	const failed = await post(r, 'this one fails to start');
	assert.ok(failed.error);
	await s.save({
		...r.bots.get(r.bot.id),
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	const passes = rememberSessions(r).length;
	const message = s.messages.get(r.bot.id, failed.message.id);
	await s.retryUserMessage(
		r.bot.id,
		message.id,
		message.revision,
		message.dispatch.attempt ?? 1,
	);
	await quiet(r);
	assert.equal(rememberSessions(r).length, passes);
	// Posting the same message again under its key queues no second pass.
	await post(r, 'hello');
	assert.equal(rememberSessions(r).length, passes);
});

// @covers bot-cli-runtime: Remember executions are launched without tools
test('a Codex bot queues no remember execution and reports why', async (t) => {
	const r = await setup(t, { driver: 'codex-cli' });
	await post(r, `remember: ${RULE}`);
	assert.deepEqual(rememberSessions(r), []);
	const [info] = await service(r).agents();
	assert.equal(info.remember.available, false);
	assert.match(info.remember.reason, /cannot run without tools/);
});

// @covers terminay-bots: Remember executions stay in the background
test('a remember execution is never registered with the runtime and never briefed', async (t) => {
	const r = await setup(t);
	const s = service(r);
	const registered = [];
	const briefed = [];
	const register = s.runtime.register.bind(s.runtime);
	const briefing = s.runtime.briefing.bind(s.runtime);
	s.runtime.register = (id) => {
		registered.push(id);
		return register(id);
	};
	s.runtime.briefing = (id, terminay) => {
		briefed.push(id);
		return briefing(id, terminay);
	};
	const contexts = [];
	const memoriesContext = r.memories.context.bind(r.memories);
	r.memories.context = (bot) => {
		contexts.push(bot.id);
		return memoriesContext(bot);
	};
	const posted = await post(r, 'hello');
	const [pass] = rememberSessions(r);
	assert.deepEqual(registered, [posted.sessionId]);
	assert.deepEqual(briefed, [posted.sessionId]);
	assert.equal(contexts.length, 1, 'only the reply builds a context block');
	assert.equal(pass.snapshot.context, '');
	assert.equal(pass.runtime, undefined);
});

test('saving Remember rules off cancels the waiting passes, and a later message queues none', async (t) => {
	const r = await setup(t);
	const s = service(r);
	await s.postUserMessage(r.bot.id, 'remember-wait', 'first');
	await until(s, 'changed', () =>
		rememberSessions(r).some((p) => p.state === 'running'),
	);
	await s.postUserMessage(r.bot.id, 'second', 'second');
	await until(s, 'changed', () => s.queue.remembering(r.bot.id).length === 1);
	await s.save({ ...r.bots.get(r.bot.id), rememberRules: false });
	assert.equal(s.queue.remembering(r.bot.id).length, 0);
	const waited = rememberSessions(r).find((p) => p.state !== 'running');
	assert.equal(waited.state, 'stopped');
	assert.match(waited.reason, /turned off/);
	const running = rememberSessions(r).find((p) => p.state === 'running');
	await s.stop(r.bot.id, running.id);
	const before = rememberSessions(r).length;
	await post(r, 'third');
	assert.equal(rememberSessions(r).length, before);
});

test('Remember rules saved off while a pass is being dispatched cancels it before it is queued', async (t) => {
	const r = await setup(t);
	const s = service(r);
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	let held;
	const hit = new Promise((resolve) => {
		held = resolve;
	});
	const acquire = r.hooks.credentials.acquire;
	r.hooks.credentials.acquire = async (...args) => {
		// The pass's second lease, taken after its record exists and before
		// it is queued.
		if (
			rememberSessions(r).some((p) => !p.queuedMessage && p.state === 'queued')
		) {
			held();
			await gate;
		}
		return acquire(...args);
	};
	await s.postUserMessage(r.bot.id, `remember: ${RULE}`, 'rule');
	await hit;
	await s.save({ ...r.bots.get(r.bot.id), rememberRules: false });
	release();
	await quiet(r);
	const [pass] = rememberSessions(r);
	assert.equal(pass.state, 'stopped');
	assert.match(pass.reason, /off or unavailable/);
	assert.ok(!r.processes.some((o) => o.purpose === 'remember'));
	assert.ok(!index(r).includes(RULE));
	assert.equal(remembered(r).length, 0);
});

test('a 2-minute bound that fires while the background model is checked stops the pass before launch', async (t) => {
	const r = await setup(t, { backgroundModel: 'haiku' });
	const s = service(r);
	const timers = [];
	r.hooks.setTimeout = (fn, ms) => {
		if (ms === BOT_REMEMBER_TIMEOUT_MS) {
			timers.push(fn);
			return timers.length;
		}
		return setTimeout(fn, ms);
	};
	r.hooks.clearTimeout = (handle) => {
		if (typeof handle !== 'number') clearTimeout(handle);
	};
	let release;
	const listed = new Promise((resolve) => {
		release = resolve;
	});
	let asked;
	const checking = new Promise((resolve) => {
		asked = resolve;
	});
	r.hooks.agents.botAgentModels = async () => {
		asked();
		await listed;
		return { available: true, value: [{ id: 'haiku', name: 'Haiku' }] };
	};
	await s.postUserMessage(r.bot.id, `remember: ${RULE}`, 'rule');
	await checking;
	assert.equal(timers.length, 1);
	timers[0]();
	release();
	await quiet(r);
	const [pass] = rememberSessions(r);
	assert.equal(pass.state, 'stopped');
	assert.match(pass.reason, /2 minutes/);
	assert.ok(
		!r.processes.some((o) => o.sessionId === pass.id),
		'no agent process is launched for it',
	);
	assert.ok(!index(r).includes(RULE));
	assert.equal(remembered(r).length, 0);
});

// 4.5 Launch

// @covers terminay-bots: Remember executions stay in the background
test('a remember launch has no MCP servers, no runtime capability and every tool off', async (t) => {
	const r = await setup(t);
	const s = service(r);
	const pass = await holdRememberPass(r, 'remember-wait');
	const options = r.processes.find((o) => o.sessionId === pass.id);
	assert.equal(options.purpose, 'remember');
	assert.deepEqual(options.mcpServers, []);
	assert.ok(
		!Object.keys(options.sessionEnvironment ?? {}).some((k) =>
			k.startsWith('TERMINAY_RUNTIME_'),
		),
	);
	// A shell, desktop or runtime request made with its identity is refused.
	assert.throws(() => s.runtime.assert(pass.id), /no longer active/);
	await assert.rejects(
		s.runtime.call(pass.id, 'sessions_list', {}),
		/no longer active/,
	);
	await assert.rejects(
		s.postBotMessage(pass.id, 'hi', 'k'),
		/no longer active/,
	);
	await s.stop(r.bot.id, pass.id);
	await quiet(r);
});

for (const [name, models, expected] of [
	[
		'the declared background model when the runtime lists it',
		[{ id: 'selected' }, { id: 'haiku' }],
		'haiku',
	],
	[
		'the bot model when the runtime no longer lists it',
		[{ id: 'selected' }],
		'selected',
	],
	[
		'the bot model when model discovery fails',
		new Error('discovery failed'),
		'selected',
	],
])
	test(`a remember execution runs with ${name}`, async (t) => {
		const r = await setup(t, { backgroundModel: 'haiku', modelId: 'selected' });
		r.hooks.agents.botAgentModels = async () => {
			if (models instanceof Error) throw models;
			return {
				available: true,
				value: models.map((m) => ({ ...m, displayName: m.id })),
			};
		};
		const posted = await post(r, 'hello');
		const [pass] = rememberSessions(r);
		assert.equal(
			r.processes.find((o) => o.sessionId === pass.id).modelId,
			expected,
		);
		assert.equal(
			r.processes.find((o) => o.sessionId === posted.sessionId).modelId,
			undefined,
		);
		assert.ok(
			r.calls.some((c) => c[0] === 'launch' && c[2] === expected),
			'the launch asks for that model',
		);
	});

test('a Custom Provider bot remembers on its own model, not the background model', async (t) => {
	const r = await setup(t, { backgroundModel: 'haiku' });
	const s = service(r);
	s.setCustomProvider(r.bot.id, 'https://openrouter.ai/api');
	s.bots.save({ ...s.bots.get(r.bot.id), modelId: 'qwen/qwen3-coder' });
	await post(r, 'hello');
	const [pass] = rememberSessions(r);
	assert.equal(
		r.processes.find((o) => o.sessionId === pass.id).modelId,
		'qwen/qwen3-coder',
	);
	// Leaving the provider leaves its model behind.
	s.setCustomProvider(r.bot.id, null);
	assert.equal(s.bots.get(r.bot.id).modelId, null);
});

test('an agent with no background model remembers on the bot model', async (t) => {
	const r = await setup(t, { modelId: 'selected' });
	await post(r, 'hello');
	const [pass] = rememberSessions(r);
	assert.equal(
		r.processes.find((o) => o.sessionId === pass.id).modelId,
		'selected',
	);
});

test('a remember execution is stopped at 2 minutes with confirmed cleanup, records nothing, and the next pass starts', async (t) => {
	const r = await setup(t);
	const s = service(r);
	const timers = [];
	r.hooks.setTimeout = (fn, ms) => {
		if (ms === BOT_REMEMBER_TIMEOUT_MS) {
			timers.push(fn);
			return timers.length;
		}
		return setTimeout(fn, ms);
	};
	r.hooks.clearTimeout = (handle) => {
		if (typeof handle !== 'number') clearTimeout(handle);
	};
	const held = await holdRememberPass(r, `remember-wait\nremember: ${RULE}`);
	await s.postUserMessage(r.bot.id, `remember: ${RULE}`, 'next');
	assert.equal(r.state.sessions.get(held.id).state, 'running');
	assert.equal(timers.length, 1);
	timers[0]();
	await quiet(r);
	const record = r.state.sessions.get(held.id);
	assert.equal(record.state, 'stopped');
	assert.match(record.reason, /2 minutes/);
	assert.equal(record.remember, undefined);
	assert.ok(
		r.calls.some(
			(c) => c[0] === 'terminay-run' && c[1] === '--kill' && c[2] === held.id,
		),
		'its process group is ended',
	);
	// The next pass ran and recorded once; the stopped one recorded nothing.
	assert.equal(
		rememberSessions(r).filter((p) => p.state === 'completed').length,
		1,
	);
	assert.equal(remembered(r).length, 1);
	assert.equal(remembered(r)[0].executionId === held.id, false);
	assert.equal(s.queue.blocked(r.bot.id), false);
});

test('a remember execution whose output passes 16 KiB is stopped and records nothing', async (t) => {
	const r = await setup(t);
	await post(r, `remember-flood\nremember: ${RULE}`);
	const [pass] = rememberSessions(r);
	assert.equal(pass.state, 'stopped');
	assert.match(pass.reason, /16 KiB/);
	assert.equal(remembered(r).length, 0);
	assert.ok(!index(r).includes(RULE));
});

test('a remember execution that asks for a tool is denied at once and never needs the user', async (t) => {
	const r = await setup(t);
	const s = service(r);
	const states = [];
	s.sessions.on('state', ({ record }) => {
		if (record.origin.kind === 'remember') states.push(record.state);
	});
	await post(r, 'remember-tool');
	const [pass] = rememberSessions(r);
	assert.ok(!states.includes('needs-you'));
	assert.deepEqual(pass.permissions, []);
	assert.ok(
		!r.state.sessions
			.get(pass.id)
			.updates.some((u) => u.kind === 'permission-request'),
	);
	assert.equal(remembered(r).length, 0);
});

// 4.6 Completion

for (const [name, text] of [
	['NONE', 'move the task into in progress'],
	['a failure', 'remember-fail'],
	['two lines', `remember: ${RULE}\\n${RULE}`],
	['a malformed line', 'remember: always add a trigger'],
])
	test(`${name} records nothing, now or after a restart`, async (t) => {
		const r = await setup(t);
		await post(r, text);
		const [pass] = rememberSessions(r);
		assert.equal(r.state.sessions.get(pass.id).remember, undefined);
		await restart(r);
		assert.equal(indexAppends(r), 0);
		assert.equal(remembered(r).length, 0);
		assert.ok(!index(r).includes('- When'));
	});

test('a line the index already holds appends nothing and records no entry, now or after a restart', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: `${RULE}\n`, at: 1 });
	await post(r, `remember: ${RULE}`);
	const [pass] = rememberSessions(r);
	assert.equal(r.state.sessions.get(pass.id).remember.preexisting, true);
	assert.equal(r.state.sessions.get(pass.id).remember.step, 'done');
	await restart(r);
	assert.equal(index(r), `${RULE}\n`);
	assert.equal(indexAppends(r), 0);
	assert.equal(remembered(r).length, 0);
});

// @covers terminay-bots: Recording a remembered rule completes once
test('a crash after step 1 appends once and records one entry at the next startup', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: '', at: 1 });
	const id = crashedAt(r, { step: 'marked' });
	await restart(r);
	assert.equal(index(r), `${RULE}\n`);
	assert.equal(remembered(r).length, 1);
	assert.equal(remembered(r)[0].executionId, id);
	assert.equal(r.state.sessions.get(id).remember.step, 'done');
	await restart(r);
	assert.equal(indexAppends(r), 1);
	assert.equal(remembered(r).length, 1);
});

// @covers terminay-bots: Recording a remembered rule completes once
test('a crash after the append appends nothing more and records one entry at the next startup', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: `${RULE}\n`, at: 1 });
	// Appended, but the server stopped before step 2 was persisted, and
	// after it was.
	const marked = crashedAt(r, { step: 'marked' });
	const appended = crashedAt(r, { step: 'appended' });
	await restart(r);
	assert.equal(index(r), `${RULE}\n`);
	assert.equal(indexAppends(r), 0);
	assert.deepEqual(
		remembered(r)
			.map((m) => m.executionId)
			.sort(),
		[marked, appended].sort(),
	);
	await restart(r);
	assert.equal(remembered(r).length, 2);
});

test('a failed append is retried when the next execution is prepared and recorded once', async (t) => {
	const r = await setup(t);
	r.failing.appends = 1;
	await post(r, `remember: ${RULE}`);
	const [pass] = rememberSessions(r);
	assert.deepEqual(
		{ ...r.state.sessions.get(pass.id).remember, epoch: undefined },
		{
			line: RULE,
			preexisting: false,
			epoch: undefined,
			step: 'marked',
			attempts: 1,
		},
	);
	assert.ok(!index(r).includes(RULE));
	assert.equal(remembered(r).length, 0);
	await post(r, 'hello');
	assert.equal(
		index(r)
			.split('\n')
			.filter((l) => l === RULE).length,
		1,
	);
	assert.equal(remembered(r).length, 1);
	assert.equal(r.state.sessions.get(pass.id).remember.step, 'done');
	await post(r, 'again');
	assert.equal(remembered(r).length, 1);
});

test('a line whose index cannot be read at completion is marked, then appended and recorded once', async (t) => {
	const r = await setup(t);
	// The helper is unavailable for step 1 and for the first append.
	r.failing.afterRememberPrompt = 2;
	await post(r, `remember: ${RULE}`);
	const [pass] = rememberSessions(r);
	assert.deepEqual(
		{ ...r.state.sessions.get(pass.id).remember, epoch: undefined },
		{
			line: RULE,
			preexisting: false,
			unread: true,
			epoch: undefined,
			step: 'marked',
			attempts: 1,
		},
	);
	assert.equal(remembered(r).length, 0);
	await post(r, 'hello');
	assert.equal(
		index(r)
			.split('\n')
			.filter((l) => l === RULE).length,
		1,
	);
	assert.equal(remembered(r).length, 1);
	assert.equal(r.state.sessions.get(pass.id).remember.step, 'done');
	assert.equal('unread' in r.state.sessions.get(pass.id).remember, false);
});

test('a line the index already held, unread at step 1, is settled as already held with no entry', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: `${RULE}\n`, at: 1 });
	r.failing.afterRememberPrompt = 2;
	await post(r, `remember: ${RULE}`);
	const [pass] = rememberSessions(r);
	assert.equal(r.state.sessions.get(pass.id).remember.unread, true);
	await post(r, 'hello');
	const marker = r.state.sessions.get(pass.id).remember;
	assert.equal(marker.preexisting, true);
	assert.equal(marker.step, 'done');
	assert.equal('unread' in marker, false);
	assert.equal(index(r), `${RULE}\n`);
	assert.equal(indexAppends(r), 0);
	assert.equal(remembered(r).length, 0);
});

// @covers terminay-bots: Recording a remembered rule completes once
test('three failed appends drop the line with a logged reason', async (t) => {
	const r = await setup(t);
	r.failing.appends = 100;
	await post(r, `remember: ${RULE}`);
	const [pass] = rememberSessions(r);
	await restart(r);
	assert.equal(r.state.sessions.get(pass.id).remember.attempts, 2);
	await restart(r);
	const marker = r.state.sessions.get(pass.id).remember;
	assert.equal(marker.attempts, 3);
	assert.equal(marker.step, 'dropped');
	assert.ok(
		console.error.mock.calls.some((c) =>
			/dropped after 3 failed appends/.test(String(c.arguments[0])),
		),
	);
	r.failing.appends = 0;
	await restart(r);
	assert.ok(!index(r).includes(RULE));
	assert.equal(remembered(r).length, 0);
});

test('a dropped line, persisted before dropped existed, is never retried', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: '', at: 1 });
	const id = crashedAt(r, { step: 'done', attempts: 3 });
	await restart(r);
	assert.equal(r.state.sessions.get(id).remember.step, 'dropped');
	assert.ok(!index(r).includes(RULE));
	assert.equal(remembered(r).length, 0);
});

test('a Clear chat after step 1 keeps the line in the index and records no entry', async (t) => {
	const r = await setup(t);
	r.helper.files.set('MEMORY.md', { text: '', at: 1 });
	const id = crashedAt(r, { step: 'marked' });
	await service(r).clearMessages(r.bot.id);
	await restart(r);
	assert.equal(index(r), `${RULE}\n`);
	assert.equal(remembered(r).length, 0);
	assert.equal(r.state.sessions.get(id).remember.step, 'done');
});

test('a secret in the answer is redacted in both the index and the entry', async (t) => {
	const r = await setup(t);
	await post(r, 'remember-credential');
	const line = '- When deploying: sign in with [redacted].';
	assert.ok(index(r).includes(`${line}\n`));
	assert.ok(!index(r).includes('secret'));
	assert.equal(remembered(r)[0].excerpt, `Remembered: ${line}`);
});

test("an answer is redacted with its own execution's credential when the sign-in changes before it is recorded", async (t) => {
	const r = await setup(t);
	// The sign-in changes while the pass runs: every later lease holds a new
	// credential, and the pass's own lease is released before recording.
	let secret = 'secret';
	r.hooks.credentials.acquire = async () => credential(secret);
	const make = r.hooks.process;
	r.hooks.process = (o) => {
		const process = make(o);
		if (o.purpose !== 'remember') return process;
		const open = process.open.bind(process);
		process.open = async () => {
			const client = await open();
			const prompt = client.prompt.bind(client);
			client.prompt = async (text, images) => {
				await prompt(text, images);
				secret = 'rotated';
			};
			return client;
		};
		return process;
	};
	await post(r, 'remember-credential');
	const line = '- When deploying: sign in with [redacted].';
	assert.ok(index(r).includes(`${line}\n`));
	assert.ok(!index(r).includes('secret'));
	assert.equal(remembered(r)[0].excerpt, `Remembered: ${line}`);
	const [record] = rememberSessions(r);
	assert.equal(record.remember.line, line);
	assert.ok(
		!JSON.stringify(r.state.sessions.get(record.id)).includes('secret'),
	);
});
