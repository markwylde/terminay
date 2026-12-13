import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BotsClient,
	TerminayClient,
	TerminayClientFacade,
} from '@terminay/client-core';
import { FEATURE_CAPABILITIES, BOT_OPERATIONS as op } from '@terminay/protocol';
import { createInMemoryTransportPair } from '@terminay/protocol-conformance';
import {
	BotConnectionResources,
	createBotOperations,
} from '../dist/botService/index.js';
import { capabilityOf, createServerCoreComposition } from '../dist/index.js';
import { runtime, until } from './fixtures/bot-test-runtime.mjs';

const context = {
	connectionId: 'connection',
	clientId: 'client',
	authScope: 'write',
	signal: new AbortController().signal,
};
async function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bots-protocol-'));
	const r = await runtime(root);
	const bot = await r.service.save({
		name: 'Bird',
		agentId: 'fake.agent',
		signIn: { kind: 'token', environmentVariable: 'FAKE_KEY' },
	});
	t.after(async () => {
		await r.service.shutdown();
		rmSync(root, { recursive: true, force: true });
	});
	return { ...r, bot };
}
async function connect(t, composition, identity) {
	const pair = createInMemoryTransportPair();
	const connection = composition.core.accept(pair.server, {
		authenticatedClient: identity,
	});
	const task = connection.start();
	const client = new TerminayClient({
		transport: pair.client,
		clientId: 'wire-client',
	});
	await pair.open();
	const hello = await client.connect();
	t.after(async () => {
		await client.close();
		await task;
	});
	return { client, connection, hello, task };
}
function compose(service) {
	return createServerCoreComposition({
		serverId: 'bots-test',
		serverVersion: 'test',
		capabilities: [],
		bots: service,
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
// @covers terminay-bots: Bot authority
test('5.8 every operation rechecks authority, including reads, capability-bound requests and aborted requests', async (t) => {
	const r = await setup(t);
	const registry = createBotOperations(r.service);
	for (const auth of [
		{ authScope: 'read' },
		{ claims: { projectId: 'p' } },
		{ claims: { sessionId: 's' } },
		{ claims: { capability: 'mcp' } },
		{ clientId: 'system:mcp' },
	]) {
		for (const [operation, handler] of Object.entries({
			...registry.queries,
			...registry.commands,
		})) {
			await assert.rejects(
				async () =>
					handler({
						envelope: { operation, payload: { botId: r.bot.id } },
						context: { ...context, ...auth },
					}),
				(e) => e.code === 'forbidden',
				operation,
			);
		}
	}
	const abort = new AbortController();
	abort.abort();
	await assert.rejects(
		registry.queries[op.list]({
			envelope: { payload: {} },
			context: { ...context, signal: abort.signal },
		}),
	);
});
test('openRedactor redacts under one lease, releases it and refuses an unreadable sign-in', async (t) => {
	const r = await setup(t);
	const acquire = r.hooks.credentials.acquire;
	t.after(() => {
		r.hooks.credentials.acquire = acquire;
	});
	let acquired = 0;
	let released = 0;
	r.hooks.credentials.acquire = async (...args) => {
		acquired++;
		const lease = await acquire(...args);
		return {
			...lease,
			release() {
				released++;
				lease.release();
			},
		};
	};
	const opened = await r.service.openRedactor(r.bot.id);
	assert.equal(opened.redact('a secret b').includes('secret'), false);
	assert.equal(opened.redact('c secret').includes('secret'), false);
	assert.equal(acquired, 1);
	assert.equal(released, 0);
	opened.release();
	assert.equal(released, 1);
	r.hooks.credentials.acquire = async () => {
		throw new Error('vault locked');
	};
	await assert.rejects(
		r.service.openRedactor(r.bot.id),
		(e) => e.code === 'unavailable',
	);
	r.hooks.credentials.acquire = acquire;
});
test('only an authorized client can change Other bots through a bot save', async (t) => {
	const r = await setup(t);
	const save = createBotOperations(r.service).commands[op.save];
	const request = (auth) => ({
		envelope: {
			operation: op.save,
			payload: {
				bot: {
					id: r.bot.id,
					name: 'Bird',
					agentId: 'fake.agent',
					otherBots: 'post',
				},
			},
		},
		body: new Uint8Array(),
		context: { ...context, ...auth },
	});
	for (const auth of [
		{ authScope: 'read' },
		{ clientId: 'system:mcp' },
		{ claims: { capability: 'mcp' } },
		{ claims: { projectId: 'p' } },
		{ claims: { sessionId: 's' } },
		{ claims: { botExecutionId: '0123456789abcdef01234567' } },
	]) {
		await assert.rejects(
			async () => save(request(auth)),
			(e) => e.code === 'forbidden',
		);
		assert.equal(r.bots.get(r.bot.id).otherBots, 'none');
	}
	await save(request({}));
	assert.equal(r.bots.get(r.bot.id).otherBots, 'post');
});
test('5.8 wire conformance refuses unauthorized list, get and subscribe, including capability-bound write clients', async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	for (const identity of [
		{ clientId: 'reader', authScope: 'read' },
		{
			clientId: 'bound',
			authScope: 'write',
			claims: { capabilityId: 'mcp-token' },
		},
		{ clientId: 'project', authScope: 'admin', claims: { projectId: 'p' } },
	]) {
		const { client } = await connect(t, composition, identity);
		await assert.rejects(
			client.query(op.list, {}),
			(e) => e.code === 'forbidden',
		);
		await assert.rejects(
			client.query(op.get, { botId: r.bot.id }),
			(e) => e.code === 'forbidden',
		);
		await assert.rejects(
			client.subscribe('bots.changed'),
			(e) => e.code === 'forbidden',
		);
	}
});
test('5.8 invalidations carry only bot id/revision; revocation ends subscriptions and connection-bound resources', async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const { client, connection, hello, task } = await connect(t, composition, {
		clientId: 'writer',
		authScope: 'write',
	});
	assert.ok(hello.capabilities.includes(FEATURE_CAPABILITIES.bots));
	for (const operation of Object.values(op))
		assert.ok(
			[
				FEATURE_CAPABILITIES.bots,
				FEATURE_CAPABILITIES.botSources,
				FEATURE_CAPABILITIES.botSessionPages,
				FEATURE_CAPABILITIES.botOrder,
			].includes(capabilityOf(operation)),
		);
	const sub = await client.subscribe('bots.changed');
	const events = [];
	sub.onEvent((event) => events.push(event));
	await client.command(op.watchMemories, { botId: r.bot.id });
	assert.equal(r.helper.references, 1);
	await client.command(op.writeMemory, {
		botId: r.bot.id,
		path: 'note.md',
		contents: '# Note',
	});
	await new Promise((resolve) => setImmediate(resolve));
	assert.ok(events.length > 0);
	assert.ok(
		events.every(
			(e) => Object.keys(e.payload).sort().join(',') === 'botId,revision',
		),
	);
	await connection.close({
		code: 'unauthorized',
		message: 'authority revoked',
	});
	await task;
	assert.equal(r.helper.references, 0);
	const count = events.length;
	await r.memories.write(r.bot.id, 'after.md', 'after');
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(events.length, count);
});
test('5.8 stream resources tear down once on revoke or abort, and unauthorized clients cannot bind', () => {
	const resources = new BotConnectionResources();
	let closed = 0;
	const abort = new AbortController();
	const close = resources.bind(
		{ ...context, signal: abort.signal },
		() => closed++,
	);
	resources.revoke(context.connectionId);
	close();
	abort.abort();
	assert.equal(closed, 1);
	assert.throws(
		() => resources.bind({ ...context, authScope: 'read' }, () => {}),
		(e) => e.code === 'forbidden',
	);
});

test('5.8 binary pages carry a near-cap transcript and runner output through the default 64 KiB header budget', {
	timeout: 15000,
}, async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const { client } = await connect(t, composition, {
		clientId: 'writer',
		authScope: 'write',
	});
	const facade = new BotsClient(new TerminayClientFacade(client));
	const saved = await facade.save({
		...r.bot,
		instructions: 'x'.repeat(32768),
	});
	assert.equal(saved.instructions.length, 32768);
	const sent = await facade.send(r.bot.id, 'normal');
	await until(
		r.service,
		'changed',
		() => r.sessions.get(sent.sessionId).state === 'completed',
	);
	for (let n = 0; n < 15; n++)
		r.sessions.append(sent.sessionId, { text: 'x'.repeat(512 * 1024) });
	r.sessions.runner(sent.sessionId, 'y'.repeat(256 * 1024));
	r.sessions.commit(sent.sessionId);
	const detail = await facade.session(r.bot.id, sent.sessionId);
	assert.equal(detail.runnerOutput.length, 256 * 1024);
	assert.ok(JSON.stringify(detail).length > 7 * 1024 * 1024);
	await facade.writeMemory(r.bot.id, 'large.md', 'z'.repeat(256 * 1024));
	assert.equal((await facade.memory(r.bot.id, 'large.md')).length, 256 * 1024);
});

// @covers terminay-bots: Creating a memory never replaces another
test('a create-only memory write answers conflict over an existing memory, validates its flag, and saves in place without it (#1062)', async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const { client } = await connect(t, composition, {
		clientId: 'writer',
		authScope: 'write',
	});
	const facade = new BotsClient(new TerminayClientFacade(client));
	await facade.writeMemory(r.bot.id, 'deploy-notes.md', 'Fridays', { create: true });
	await assert.rejects(
		facade.writeMemory(r.bot.id, 'deploy-notes.md', 'Never', { create: true }),
		(e) =>
			e.code === 'conflict' &&
			e.details?.reason === 'memory-exists' &&
			/deploy-notes\.md already exists/.test(e.message),
	);
	assert.equal(await facade.memory(r.bot.id, 'deploy-notes.md'), 'Fridays');
	await assert.rejects(
		client.command(op.writeMemory, {
			botId: r.bot.id,
			path: 'deploy-notes.md',
			contents: 'Never',
			create: 'true',
		}),
		(e) => e.code === 'validation',
	);
	assert.equal(await facade.memory(r.bot.id, 'deploy-notes.md'), 'Fridays');
	await facade.writeMemory(r.bot.id, 'deploy-notes.md', 'Tuesdays');
	assert.equal(await facade.memory(r.bot.id, 'deploy-notes.md'), 'Tuesdays');
});

test('6.1 trigger wire operations use binary bodies, expose firings/next times, and send only invalidations until revocation', async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const { client, connection, task } = await connect(t, composition, {
		clientId: 'writer',
		authScope: 'write',
	});
	const facade = new BotsClient(new TerminayClientFacade(client));
	const sub = await client.subscribe('bots.changed');
	const events = [];
	sub.onEvent((event) => events.push(event));
	const draft = {
		name: 'Build',
		prompt: '\x01'.repeat(32768),
		enabled: false,
		condition: { kind: 'every', intervalMs: 300000 },
	};
	let trigger = await facade.createTrigger(r.bot.id, draft);
	assert.equal(trigger.prompt, draft.prompt);
	assert.equal((await facade.triggers(r.bot.id)).triggers[0].id, trigger.id);
	trigger = await facade.updateTrigger(r.bot.id, trigger.id, {
		...draft,
		prompt: 'Check builds',
		name: 'Edited',
	});
	assert.equal(trigger.name, 'Edited');
	assert.equal(
		(
			await facade.previewTrigger(r.bot.id, {
				kind: 'cron',
				cron: '0 9 * * 1-5',
			})
		).length,
		5,
	);
	await facade.enableTrigger(r.bot.id, trigger.id, true);
	const now = Date.now();
	const upcoming = await facade.upcomingTriggers(
		r.bot.id,
		now,
		now + 7 * 24 * 3600000,
		{ limit: 3 },
	);
	assert.equal(upcoming.firings.length, 3);
	assert.ok(upcoming.next);
	await facade.enableTrigger(r.bot.id, trigger.id, false);
	const firing = await facade.runTrigger(r.bot.id, trigger.id);
	assert.ok(firing.sessionId);
	await until(
		r.service,
		'changed',
		() => r.service.triggers.firings(r.bot.id)[0].outcome === 'completed',
	);
	const history = await facade.triggerFirings(r.bot.id, trigger.id);
	assert.equal(history[0].origin, 'run-now');
	assert.equal(history[0].outcome, 'completed');
	assert.equal((await facade.triggers(r.bot.id)).triggers[0].enabled, false);
	await facade.dismissMissedTriggers(r.bot.id, trigger.id);
	// Resume clears a trigger that waits for the user, through the facade.
	r.service.triggers.block(
		r.bot.id,
		trigger.id,
		'Login refused',
		'Add the password',
		'f'.repeat(24),
	);
	assert.ok((await facade.triggers(r.bot.id)).triggers[0].blocker);
	await facade.resumeTrigger(r.bot.id, trigger.id);
	assert.equal(
		(await facade.triggers(r.bot.id)).triggers[0].blocker ?? null,
		null,
	);
	await facade.deleteTrigger(r.bot.id, trigger.id);
	assert.deepEqual((await facade.triggers(r.bot.id)).triggers, []);
	await new Promise((resolve) => setImmediate(resolve));
	assert.ok(events.length > 0);
	assert.ok(
		events.every(
			(e) => Object.keys(e.payload).sort().join(',') === 'botId,revision',
		),
	);
	await connection.close({
		code: 'unauthorized',
		message: 'authority revoked',
	});
	await task;
	const count = events.length;
	r.service.triggers.create(r.bot.id, { ...draft, prompt: 'After revocation' });
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(events.length, count);
});

test('file upload operations sniff content, enforce bounds and preserve authority', async (t) => {
	const r = await setup(t);
	const { createBotMessageOperations } = await import(
		'../dist/botService/messageProtocol.js'
	);
	const registry = createBotMessageOperations(r.service);
	const upload = (body, botId = r.bot.id, auth = context) =>
		registry.commands['bots.messages.upload']({
			context: auth,
			envelope: { payload: { botId, name: 'logs.png', mime: 'image/png' } },
			body,
		});
	const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
	bytes.write('PK\x03\x04');
	const result = await upload(bytes);
	assert.equal(result.result.attachment.mime, 'application/octet-stream');
	// Commit the staged token without starting a provider execution.
	const message = r.service.messages.post(
		r.bot.id,
		'user',
		'',
		null,
		'file-wire',
		[],
		[result.result.token],
	);
	const downloaded = await registry.queries['bots.messages.attachment']({
		context,
		envelope: {
			payload: { botId: r.bot.id, attachmentId: message.attachments[0].id },
		},
	});
	assert.equal(downloaded.result.mime, 'application/octet-stream');
	assert.deepEqual(downloaded.body, bytes);
	for (const body of [Buffer.alloc(0), Buffer.alloc(5 * 1024 * 1024 + 1)])
		await assert.rejects(upload(body), (e) => e.code === 'validation');
	await assert.rejects(
		upload(bytes, 'z'.repeat(12)),
		(e) => e.code === 'not_found',
	);
	for (const claims of [
		{ projectId: 'p' },
		{ sessionId: 's' },
		{ botExecutionId: 'e' },
	])
		await assert.rejects(
			upload(bytes, r.bot.id, { ...context, claims }),
			(e) => e.code === 'forbidden',
		);
});

test('a long session history lists while a running session changes between response pieces', async (t) => {
	const r = await setup(t);
	const composition = compose(r.service);
	await composition.start();
	t.after(() => composition.shutdown());
	const { client, hello } = await connect(t, composition, {
		clientId: 'writer',
		authScope: 'write',
	});
	assert.ok(hello.capabilities.includes(FEATURE_CAPABILITIES.botSessionPages));
	const snapshot = {
		agentId: 'fake.agent',
		modelId: null,
		signIn: { kind: 'none' },
		approvalMode: 'autonomous',
		instructions: '',
		context: 'c'.repeat(200 * 1024),
	};
	// Well over one 1 MiB response piece of runner output and context.
	for (let n = 0; n < 12; n++) {
		const s = r.sessions.create(r.bot.id, { kind: 'chat' }, snapshot);
		r.sessions.runner(s.id, 'r'.repeat(250 * 1024));
		r.sessions.patch(s.id, { state: 'completed', open: false, endedAt: 1 });
	}
	const live = r.sessions.create(r.bot.id, { kind: 'chat' }, snapshot);
	r.sessions.patch(live.id, { state: 'running' });
	// The running session moves after every piece read.
	const transport = new TerminayClientFacade(client);
	const changing = {
		...transport,
		queryWithBody: async (...args) => {
			const answer = await transport.queryWithBody(...args);
			r.sessions.runner(live.id, 'more ');
			r.sessions.append(live.id, { kind: 'agent', text: 'streaming' });
			r.sessions.patch(live.id, { durationMs: Math.random() * 1000 });
			return answer;
		},
	};
	const facade = new BotsClient(changing);
	const page = await facade.sessionPage(r.bot.id, {}, { limit: 200 });
	assert.equal(page.sessions[0].id, live.id);
	let ids = page.sessions.map((s) => s.id);
	for (let cursor = page.cursor; cursor !== null; ) {
		const next = await facade.sessionPage(r.bot.id, {}, { cursor });
		ids = [...ids, ...next.sessions.map((s) => s.id)];
		cursor = next.cursor;
	}
	assert.equal(new Set(ids).size, 13);
	assert.equal(ids.length, 13);
	// A bundle without paged lists still reads the whole of a long history.
	const legacy = await facade.sessions(r.bot.id);
	assert.equal(legacy.length, 13);
});
