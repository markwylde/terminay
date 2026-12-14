import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotMemories, BotStore } from '../dist/botService/index.js';
import { memoryHelper, runtime, until } from './fixtures/bot-test-runtime.mjs';

// #1051: one memory over 1 MiB, or one that cannot be read, must not break
// the Memories list, nor every execution of a bot with a pinned memory.

const MiB = 1024 * 1024;
const big = `# Build log\nneedle-near-start\n${'x'.repeat(1.2 * MiB)}\nneedle-past-limit\n`;

/**
 * A memory helper that records every read and fails reads of `broken`.
 */
function setup(t, broken = []) {
	const root = mkdtempSync(join(tmpdir(), 'bots-memory-oversized-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const store = new BotStore(join(root, 'bots.json'));
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	const helper = memoryHelper();
	const reads = [];
	const acquire = helper.acquire.bind(helper);
	helper.acquire = async (id) => {
		const files = await acquire(id);
		return {
			...files,
			async readHead(path, max) {
				reads.push(['head', path, max]);
				if (broken.includes(path)) throw new Error('EIO');
				return files.readHead(path, max);
			},
			async readText(path, max) {
				reads.push(['text', path, max]);
				if (broken.includes(path)) throw new Error('EIO');
				return files.readText(path, max);
			},
		};
	};
	const errors = [];
	t.mock.method(console, 'error', (...args) => errors.push(args.join(' ')));
	return {
		store,
		bot,
		helper,
		reads,
		errors,
		memories: new BotMemories(helper, store),
	};
}
const block = (context) =>
	context.split('and add a line for each to MEMORY.md.\n')[1];

// @covers terminay-bots: One memory never hides the others
test('a memory over 1 MiB is listed by its heading and the other memories still list (#1051)', async (t) => {
	const { bot, helper, reads, memories } = setup(t);
	helper.files.set('log.md', { text: big, at: 3 });
	helper.files.set('deploy.md', { text: '# Deploy\nhow we deploy', at: 2 });
	helper.files.set('notes.md', { text: '# Notes\nmisc', at: 1 });
	const listing = await memories.list(bot.id);
	assert.deepEqual(
		listing.memories.map((m) => [m.path, m.title]),
		[
			['log.md', 'Build log'],
			['deploy.md', 'Deploy'],
			['notes.md', 'Notes'],
		],
	);
	// Without a search only a 64 KiB head of each memory is read.
	assert.ok(reads.length === 3);
	assert.ok(
		reads.every(([kind, , max]) => kind === 'head' && max === 64 * 1024),
	);
});

// @covers terminay-bots: One memory never hides the others
test('a search reads at most 1 MiB of each memory and still finds the others (#1051)', async (t) => {
	const { bot, helper, reads, memories } = setup(t);
	helper.files.set('log.md', { text: big, at: 3 });
	helper.files.set('deploy.md', { text: '# Deploy\nhow we deploy', at: 2 });
	const found = async (search) =>
		(await memories.list(bot.id, search)).memories.map((m) => m.path);
	assert.deepEqual(await found('needle-near-start'), ['log.md']);
	assert.deepEqual(await found('how we deploy'), ['deploy.md']);
	// Text past the first 1 MiB is not searched, and nothing fails.
	assert.deepEqual(await found('needle-past-limit'), []);
	assert.ok(reads.every(([kind, , max]) => kind === 'head' && max === MiB));
	// A blank search is no search: heads stay small.
	reads.length = 0;
	assert.deepEqual(await found('   '), ['log.md', 'deploy.md']);
	assert.equal(reads.length, 2);
	assert.ok(reads.every(([, , max]) => max === 64 * 1024));
	// The query is trimmed before it is matched.
	assert.deepEqual(await found('  how we deploy '), ['deploy.md']);
});

// @covers terminay-bots: One memory never hides the others
test('a memory that cannot be read is listed by its file name and the others still list (#1051)', async (t) => {
	const { bot, helper, errors, memories } = setup(t, [
		'memories/broken-file.md',
	]);
	helper.files.set('broken-file.md', { text: '# Hidden title', at: 2 });
	helper.files.set('deploy.md', { text: '# Deploy', at: 1 });
	const listing = await memories.list(bot.id);
	assert.deepEqual(
		listing.memories.map((m) => [m.path, m.title]),
		[
			['broken-file.md', 'Broken file'],
			['deploy.md', 'Deploy'],
		],
	);
	assert.ok(
		errors.some(
			(e) => e.includes('memory=broken-file.md') && e.includes('EIO'),
		),
	);
	// It is matched against its file-name title alone.
	assert.deepEqual(
		(await memories.list(bot.id, 'broken')).memories.map((m) => m.path),
		['broken-file.md'],
	);
	assert.deepEqual((await memories.list(bot.id, 'hidden')).memories, []);
});

// @covers terminay-bots: One memory never hides the others
test('an index that cannot be read is left out and the memories still list (#1051)', async (t) => {
	const { bot, helper, errors, memories } = setup(t, ['memories/MEMORY.md']);
	helper.files.set('MEMORY.md', { text: '- [Deploy](deploy.md)\n', at: 2 });
	helper.files.set('deploy.md', { text: '# Deploy', at: 1 });
	const listing = await memories.list(bot.id);
	assert.equal(listing.index, null);
	assert.deepEqual(
		listing.memories.map((m) => m.path),
		['deploy.md'],
	);
	assert.ok(errors.some((e) => e.includes('index not read for the listing')));
});

// @covers terminay-bots: One memory never stops an execution
test('context reads only pinned memories, so an unpinned memory over 1 MiB is never read (#1051)', async (t) => {
	const { store, bot, helper, reads, memories } = setup(t);
	helper.files.set('log.md', { text: big, at: 3 });
	helper.files.set('rules.md', { text: '# Rules\nalways be kind', at: 1 });
	memories.pin(bot.id, 'rules.md', true);
	const context = await memories.context(store.get(bot.id));
	assert.match(block(context), /^\n## rules\.md\n# Rules\nalways be kind\n$/);
	assert.deepEqual(
		reads.map(([, path]) => path),
		['memories/rules.md'],
	);
});

// @covers terminay-bots: One memory never stops an execution
test('a pinned memory over 1 MiB reaches the context cut to the 16 KiB budget (#1051)', async (t) => {
	const { store, bot, helper, reads, memories } = setup(t);
	helper.files.set('log.md', { text: big, at: 3 });
	helper.files.set('rules.md', { text: '# Rules\nalways be kind', at: 1 });
	memories.pin(bot.id, 'rules.md', true);
	memories.pin(bot.id, 'log.md', true);
	const pinned = block(await memories.context(store.get(bot.id)));
	assert.match(pinned, /^\n## log\.md\n# Build log\nneedle-near-start\nxxx/);
	assert.ok(Buffer.byteLength(pinned) <= 16 * 1024);
	// The large memory filled the budget, so the older one was never read.
	assert.deepEqual(
		reads.map(([, path]) => path),
		['memories/log.md'],
	);
	assert.ok(reads[0][2] < 16 * 1024);
});

// @covers terminay-bots: One memory never stops an execution
test('a tight budget never reads a memory with no room left and never passes 16 KiB (#1051)', async (t) => {
	const { store, bot, helper, reads, memories } = setup(t);
	const heading = Buffer.byteLength('\n## first.md\n');
	// Leaves 9 bytes: less than the next memory's heading.
	helper.files.set('first.md', {
		text: 'a'.repeat(16 * 1024 - heading - 1 - 9),
		at: 2,
	});
	helper.files.set('second.md', { text: 'second', at: 1 });
	memories.pin(bot.id, 'first.md', true);
	memories.pin(bot.id, 'second.md', true);
	const pinned = block(await memories.context(store.get(bot.id)));
	assert.equal(Buffer.byteLength(pinned), 16 * 1024 - 9);
	assert.doesNotMatch(pinned, /second/);
	assert.deepEqual(
		reads.map(([, path]) => path),
		['memories/first.md'],
	);
	assert.ok(reads.every(([, , max]) => max >= 1));
});

// @covers terminay-bots: One memory never stops an execution
test('a pinned memory that is gone is skipped silently; one that cannot be read is skipped and logged (#1051)', async (t) => {
	const { store, bot, helper, errors, memories } = setup(t, [
		'memories/broken.md',
	]);
	helper.files.set('rules.md', { text: '# Rules\nalways be kind', at: 2 });
	helper.files.set('broken.md', { text: '# Broken', at: 3 });
	memories.pin(bot.id, 'rules.md', true);
	memories.pin(bot.id, 'broken.md', true);
	memories.pin(bot.id, 'gone.md', true);
	const pinned = block(await memories.context(store.get(bot.id)));
	assert.equal(pinned, '\n## rules.md\n# Rules\nalways be kind\n');
	assert.ok(
		errors.some((e) => e.includes('memory=broken.md') && e.includes('EIO')),
	);
	assert.ok(!errors.some((e) => e.includes('gone.md')));
});

// @covers terminay-bots: One memory never stops an execution
test('a bot with a pin and a memory over 1 MiB still runs a chat message (#1051)', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-memory-oversized-run-'));
	const r = await runtime(root);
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
	r.helper.files.set('log.md', { text: big, at: 3 });
	r.helper.files.set('rules.md', { text: '# Rules\nalways be kind', at: 1 });
	r.memories.pin(bot.id, 'rules.md', true);
	const { sessionId } = await r.service.send(bot.id, 'hello');
	const record = r.sessions.get(sessionId);
	assert.match(record.snapshot.context, /always be kind/);
	await until(
		r.service,
		'changed',
		() =>
			!['queued', 'running', 'needs-you'].includes(
				r.sessions.get(sessionId).state,
			),
	);
	assert.equal(r.sessions.get(sessionId).state, 'completed');
});
