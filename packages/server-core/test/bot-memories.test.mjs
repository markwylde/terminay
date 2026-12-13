import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	BOT_ENVIRONMENT_NOTE,
	BotMemories,
	BotStore,
	boundedMemoryIndex,
	memoryIndexLine,
	memoryIndexReferences,
} from '../dist/botService/index.js';
import { memoryHelper } from './fixtures/bot-test-runtime.mjs';

// @covers terminay-bots: Bot instructions describe desktop application launch
// @covers terminay-bots: Memories
test('5.7 helper CRUD/watch/pins work while stopped; pinned context is newest first, bounded and writes no instruction file', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-memory-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const store = new BotStore(join(root, 'bots.json'));
	const bot = store.save({
		name: 'Bird',
		agentId: 'fake.agent',
		instructions: 'instructions',
	});
	const helper = memoryHelper();
	const memories = new BotMemories(helper, store);
	helper.files.set('old.md', { text: '# Old\nolder', at: 1 });
	helper.files.set('new.md', { text: `# New\n${'🦜'.repeat(10000)}`, at: 2 });
	memories.pin(bot.id, 'old.md', true);
	memories.pin(bot.id, 'new.md', true);
	const context = await memories.context(store.get(bot.id));
	assert.match(context, /terminay-app launch gridcraft/);
	assert.match(context, /terminay-browser open/);
	assert.match(context, /Launch acceptance does not prove a window appeared/);
	assert.match(context, /survive execution completion and Stop/);
	assert.match(context, /terminay-app\/<executable>\.log/);
	const block = context.split('and add a line for each to MEMORY.md.\n')[1];
	assert.ok(Buffer.byteLength(block) <= 16384);
	assert.match(block, /new.md/);
	assert.ok(!block.includes('old.md'));
	assert.ok(!context.endsWith('\uFFFD'));
	assert.equal((await memories.list(bot.id, 'Old')).memories[0].title, 'Old');
	let changed = 0;
	const close = await memories.watch(bot.id, () => changed++);
	await memories.write(bot.id, 'made.md', '# Made');
	// The new memory, then its line appended to the index.
	assert.equal(changed, 2);
	assert.deepEqual(helper.appends, ['memories/MEMORY.md']);
	assert.equal(await memories.read(bot.id, 'made.md'), '# Made');
	await memories.remove(bot.id, 'old.md');
	assert.ok(!store.get(bot.id).pinnedMemories.includes('old.md'));
	close();
	close();
	assert.equal(helper.references, 0);
	assert.deepEqual(helper.writes, ['memories/made.md']);
	assert.ok(helper.writes.every((p) => p.startsWith('memories/')));
	await assert.rejects(memories.read(bot.id, '../auth.json'));
	assert.throws(() => memories.pin(bot.id, '../../etc.md', true));
});

function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bots-memory-index-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const store = new BotStore(join(root, 'bots.json'));
	const bot = store.save({ name: 'Bird', agentId: 'fake.agent' });
	const helper = memoryHelper();
	return { store, bot, helper, memories: new BotMemories(helper, store) };
}
const index = (helper) => helper.files.get('MEMORY.md')?.text;

// @covers terminay-bots: Memory index
test('a bot with 35 memories and no index gets 35 lines, one per file', async (t) => {
	const { bot, helper, memories } = setup(t);
	for (let i = 0; i < 35; i++)
		helper.files.set(`note-${String(i).padStart(2, '0')}.md`, {
			text: `# Note ${i}\nbody`,
			at: i,
		});
	await memories.reconcileIndex(bot.id);
	const lines = index(helper).split('\n');
	assert.equal(lines.pop(), '');
	assert.equal(lines.length, 35);
	assert.equal(lines[0], '- [Note 0](note-00.md)');
	for (let i = 0; i < 35; i++)
		assert.ok(memoryIndexReferences(index(helper), `note-${String(i).padStart(2, '0')}.md`));
	// Nothing is missing any more, so a second pass appends nothing.
	const before = index(helper);
	await memories.reconcileIndex(bot.id);
	assert.equal(index(helper), before);
	// The index was created by appending; no file was replaced.
	assert.deepEqual(helper.writes, []);
});

test('reconciliation appends the missing line in the frontmatter form and keeps every earlier line', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '- [Deploy](deploy.md): how we deploy\n- my own note\n', at: 1 });
	helper.files.set('deploy.md', { text: '# Deploy', at: 1 });
	helper.files.set('release-steps.md', {
		text: '---\nname: Release steps\ndescription: how to cut a release\n---\n# Ignored heading\n',
		at: 2,
	});
	await memories.reconcileIndex(bot.id);
	assert.equal(
		index(helper),
		'- [Deploy](deploy.md): how we deploy\n- my own note\n- [Release steps](release-steps.md): how to cut a release\n',
	);
	assert.deepEqual(helper.writes, []);
});

// @covers terminay-bots: Memory index
test('a longer name does not hide a memory, and user-edited lines are kept', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('release-notes.md', { text: '# Release notes', at: 1 });
	helper.files.set('notes.md', { text: '# Notes', at: 1 });
	helper.files.set('a.md', { text: '# A', at: 1 });
	helper.files.set('b.md', { text: '# B', at: 1 });
	// The user rewrote a's line and deleted b's.
	helper.files.set('MEMORY.md', {
		text: '- see a.md for the alphabet, rewritten by hand\n- [Release notes](release-notes.md)\n',
		at: 1,
	});
	assert.equal(memoryIndexReferences('- [R](release-notes.md)', 'notes.md'), false);
	assert.equal(memoryIndexReferences('- [R](./notes.md)', 'notes.md'), true);
	assert.equal(memoryIndexReferences('notes.md.bak', 'notes.md'), false);
	assert.equal(memoryIndexReferences('my_notes.md', 'notes.md'), false);
	assert.equal(memoryIndexReferences('(notes.md)', 'notes.md'), true);
	await memories.reconcileIndex(bot.id);
	assert.equal(
		index(helper),
		'- see a.md for the alphabet, rewritten by hand\n- [Release notes](release-notes.md)\n- [B](b.md)\n- [Notes](notes.md)\n',
	);
});

test('an index without a trailing line break gets the new line on a line of its own', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '- [Deploy](deploy.md)', at: 1 });
	helper.files.set('deploy.md', { text: '# Deploy', at: 1 });
	helper.files.set('extra.md', { text: 'no heading', at: 1 });
	await memories.reconcileIndex(bot.id);
	assert.equal(index(helper), '- [Deploy](deploy.md)\n- [Extra](extra.md)\n');
});

test('index lines are one line, escaped, and at most 500 bytes with the whole reference', () => {
	const line = memoryIndexLine(
		'deploy.md',
		'---\nname: Deploy\ndescription: >-\n  first line\n  second line\n  third line\n---\nbody',
	);
	assert.equal(line, '- [Deploy](deploy.md): first line second line third line');
	const plain = memoryIndexLine(
		'deploy.md',
		'---\nname: "Deploy"\ndescription: first\n  second\n\tthird\n---\n',
	);
	assert.equal(plain, '- [Deploy](deploy.md): first second third');
	assert.equal(
		memoryIndexLine('x.md', '# A [link] \\ thing\n'),
		'- [A \\[link\\] \\\\ thing](x.md)',
	);
	const long = memoryIndexLine(
		'long-title.md',
		`---\nname: ${'é'.repeat(300)}\ndescription: a\n  b\n  c\n---\n`,
	);
	assert.ok(Buffer.byteLength(long) <= 500, String(Buffer.byteLength(long)));
	assert.ok(long.endsWith('](long-title.md)'));
	assert.ok(!long.includes('\n'));
	assert.ok(!long.includes('\uFFFD'));
	// A cut never leaves a dangling escape before the reference.
	const brackets = memoryIndexLine('b.md', `# ${'['.repeat(400)}\n`);
	assert.ok(Buffer.byteLength(brackets) <= 500);
	assert.match(brackets, /^- \[(\\\[)+\]\(b\.md\)$/);
	// A long description is cut before the title.
	const description = memoryIndexLine(
		'd.md',
		`---\nname: Short\ndescription: ${'word '.repeat(200)}\n---\n`,
	);
	assert.ok(Buffer.byteLength(description) <= 500);
	assert.match(description, /^- \[Short\]\(d\.md\): word/);
});

test('concurrent appends do not interleave', async (t) => {
	const { bot, helper, memories } = setup(t);
	const acquire = helper.acquire.bind(helper);
	let active = 0;
	let overlapped = false;
	helper.acquire = async (id) => {
		const files = await acquire(id);
		const append = files.appendText.bind(files);
		files.appendText = async (path, text) => {
			active++;
			if (active > 1) overlapped = true;
			await new Promise((resolve) => setTimeout(resolve, 5));
			await append(path, text);
			active--;
		};
		return files;
	};
	helper.files.set('one.md', { text: '# One', at: 1 });
	await Promise.all([
		memories.appendIndex(bot.id, '- When a: b.'),
		memories.reconcileIndex(bot.id),
		memories.appendIndex(bot.id, '- When c: d.'),
		memories.appendIndex(bot.id, '- When e: f.'),
	]);
	assert.equal(overlapped, false);
	assert.equal(
		index(helper),
		'- When a: b.\n- [One](one.md)\n- When c: d.\n- When e: f.\n',
	);
	await assert.rejects(memories.appendIndex(bot.id, 'two\nlines'), /one line/);
});

test('a read failure during reconciliation is logged and not thrown', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '- x\n', at: 1 });
	helper.files.set('a.md', { text: '# A', at: 1 });
	const acquire = helper.acquire.bind(helper);
	helper.acquire = async (id) => {
		const files = await acquire(id);
		files.readText = async () => {
			throw new Error('read failed');
		};
		files.readHead = async () => {
			throw new Error('read failed');
		};
		return files;
	};
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	await memories.reconcileIndex(bot.id);
	assert.match(logged[0], /memory index not reconciled: bot=\w+:.*read failed/);
	assert.equal(index(helper), '- x\n');
	assert.equal(await memories.indexContext(bot.id), '');
	assert.match(logged[1], /memory index not read/);
	assert.equal(helper.references, 0);
});

test('a memory that cannot be read still gets a line, and the others are indexed', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '', at: 1 });
	helper.files.set('a.md', { text: '# A', at: 1 });
	helper.files.set('big-notes.md', { text: '# Big', at: 1 });
	helper.files.set('c.md', { text: '# C', at: 1 });
	const acquire = helper.acquire.bind(helper);
	helper.acquire = async (id) => {
		const files = await acquire(id);
		const readHead = files.readHead.bind(files);
		files.readHead = async (path, max) => {
			if (path === 'memories/big-notes.md') throw new Error('memory exceeds limit');
			return readHead(path, max);
		};
		return files;
	};
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	await memories.reconcileIndex(bot.id);
	assert.equal(
		index(helper),
		'- [A](a.md)\n- [Big notes](big-notes.md)\n- [C](c.md)\n',
	);
	assert.match(logged[0], /memory=big-notes\.md:.*exceeds limit/);
});

test('a memory is titled by its first heading after the frontmatter, never a comment inside it', () => {
	assert.equal(
		memoryIndexLine(
			'deploy.md',
			'---\n# generated by a tool\ndescription: How we ship\n---\n# Deploy steps\n',
		),
		'- [Deploy steps](deploy.md): How we ship',
	);
	assert.equal(
		memoryIndexLine('plain.md', '---\n# only a comment\n---\nbody\n'),
		'- [Plain](plain.md)',
	);
});

test('the listing keeps the index apart; it cannot be pinned or deleted; a created memory is indexed', async (t) => {
	const { store, bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '- [A](a.md)\n', at: 5 });
	helper.files.set('a.md', { text: '# A', at: 1 });
	helper.files.set('b.md', { text: '# B', at: 2 });
	const listing = await memories.list(bot.id);
	assert.deepEqual(listing.index, {
		modifiedAt: 5,
		lines: 1,
		bytes: 12,
		overLimit: false,
	});
	assert.deepEqual(
		listing.memories.map((m) => m.path),
		['b.md', 'a.md'],
	);
	assert.throws(() => memories.pin(bot.id, 'MEMORY.md', true), /cannot be pinned/);
	assert.deepEqual(store.get(bot.id).pinnedMemories, []);
	await assert.rejects(memories.remove(bot.id, 'MEMORY.md'), /cannot be deleted/);
	assert.ok(helper.files.has('MEMORY.md'));
	// Editing the index is allowed, and is not a create.
	await memories.write(bot.id, 'MEMORY.md', '- [A](a.md)\n- mine\n');
	assert.equal(index(helper), '- [A](a.md)\n- mine\n');
	// Editing an existing memory does not reconcile; creating one does.
	await memories.write(bot.id, 'a.md', '# A again');
	assert.equal(index(helper), '- [A](a.md)\n- mine\n');
	await memories.write(bot.id, 'c.md', '---\nname: Cee\ndescription: the third\n---\n');
	assert.equal(index(helper), '- [A](a.md)\n- mine\n- [B](b.md)\n- [Cee](c.md): the third\n');
	const none = setup(t);
	assert.equal((await none.memories.list(none.bot.id)).index, null);
});

test('the index is over the load limit past 200 lines or 25 KB', async (t) => {
	const { bot, helper, memories } = setup(t);
	const listed = async (text) => {
		helper.files.set('MEMORY.md', { text, at: 1 });
		return (await memories.list(bot.id)).index;
	};
	assert.equal((await listed('- x\n'.repeat(200))).overLimit, false);
	const over = await listed('- x\n'.repeat(201));
	assert.equal(over.lines, 201);
	assert.equal(over.overLimit, true);
	assert.equal((await listed('- x\n'.repeat(200).slice(0, -1))).lines, 200);
	const exact = `${'x'.repeat(25 * 1024 - 1)}\n`;
	assert.equal((await listed(exact)).overLimit, false);
	assert.equal((await listed(`${exact}y`)).bytes, 25 * 1024 + 1);
	assert.equal((await listed(`${exact}y`)).overLimit, true);
	assert.equal((await listed('')).lines, 0);
	// What reaches a session stops at a line boundary within both limits.
	assert.equal(boundedMemoryIndex('- x\n'.repeat(240)).split('\n').length - 1, 200);
	const bounded = boundedMemoryIndex(`${'a'.repeat(20000)}\n${'b'.repeat(6000)}\nc\n`);
	assert.equal(bounded, `${'a'.repeat(20000)}\n`);
});

// @covers terminay-bots: What a session is told about its memories
test('the environment note says the index is already loaded and where durable notes go', () => {
	const last = BOT_ENVIRONMENT_NOTE.trimEnd().split('\n').at(-1);
	assert.equal(
		last,
		'Your memory index, /home/bot/memories/MEMORY.md, is already in your context: one line per memory. When a line is relevant to your task, read that memory file before acting. Write durable notes as Markdown files in /home/bot/memories, and add a line for each to MEMORY.md.',
	);
	assert.ok(
		!BOT_ENVIRONMENT_NOTE.includes(
			'Memories are Markdown notes in /home/bot/memories.',
		),
	);
});

test('a bot with no memories and no index gets an empty index, created only if it is still absent', async (t) => {
	const { bot, helper, memories } = setup(t);
	await memories.reconcileIndex(bot.id);
	assert.equal(index(helper), '');
	assert.deepEqual(helper.writes, []);
	// Someone creates the index between the server's absence check and its
	// create: their content is kept, never replaced by an empty file.
	const race = setup(t);
	const acquire = race.helper.acquire.bind(race.helper);
	let lists = 0;
	race.helper.acquire = async (id) => {
		const files = await acquire(id);
		const list = files.list.bind(files);
		files.list = async (path) => {
			const entries = await list(path);
			// The second listing is the index's absence check.
			if (++lists === 2)
				race.helper.files.set('MEMORY.md', {
					text: '- When deploying: use the staging stack first.\n',
					at: 1,
				});
			return entries;
		};
		return files;
	};
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	await race.memories.reconcileIndex(race.bot.id);
	assert.equal(lists, 2);
	assert.equal(
		index(race.helper),
		'- When deploying: use the staging stack first.\n',
	);
	assert.deepEqual(race.helper.writes, []);
	assert.deepEqual(logged, []);
});

/** An index past the 1 MiB that is ever read whole: 1,050,034 bytes. */
function oversizedIndex() {
	const head = Array.from(
		{ length: 240 },
		(_, i) => `- [Note ${i}](note-${i}.md)\n`,
	).join('');
	return head + '- filler line\n'.repeat(
		Math.ceil((1_050_034 - Buffer.byteLength(head)) / 14),
	);
}

// @covers terminay-bots: Memory index
test('an index over 1 MiB still loads its first 200 lines, lists, and is never rewritten', async (t) => {
	const { bot, helper, memories } = setup(t);
	const text = oversizedIndex();
	assert.ok(Buffer.byteLength(text) > 1024 * 1024);
	helper.files.set('MEMORY.md', { text, at: 7 });
	helper.files.set('note-3.md', { text: '# Note 3', at: 1 });
	helper.files.set('unindexed.md', { text: '# Unindexed', at: 1 });
	const logged = [];
	t.mock.method(console, 'error', (...args) => logged.push(args.join(' ')));
	// The context fallback carries the bounded prefix.
	const context = await memories.indexContext(bot.id);
	assert.match(context, /^\n## Memory index \(\/home\/bot\/memories\/MEMORY\.md\)\n- \[Note 0\]\(note-0\.md\)\n/);
	assert.equal(context.split('\n').filter((l) => l.startsWith('- ')).length, 200);
	assert.ok(!context.includes('Note 200'));
	// The listing counts what it reads and says there is more.
	const listing = await memories.list(bot.id);
	assert.equal(listing.index.bytes, Buffer.byteLength(text));
	assert.equal(listing.index.modifiedAt, 7);
	assert.equal(listing.index.overLimit, true);
	assert.equal(listing.index.linesCapped, true);
	const counted = Buffer.from(text).subarray(0, 1024 * 1024).toString().split('\n').length - 1;
	assert.equal(listing.index.lines, counted);
	assert.deepEqual(
		listing.memories.map((m) => m.path).sort(),
		['note-3.md', 'unindexed.md'],
	);
	// The remember pass's view: the bounded prefix, and the exact text it can see.
	const seen = await memories.withIndex(bot.id, (i) => i.read());
	assert.equal(seen.complete, false);
	assert.ok(Buffer.byteLength(seen.text) <= 1024 * 1024);
	assert.ok(seen.text.endsWith('\n'));
	assert.ok(text.startsWith(seen.text));
	const head = await memories.withIndex(bot.id, (i) => i.head());
	assert.equal(head.split('\n').length - 1, 200);
	// Reconciliation cannot tell what the unread part references: it appends
	// nothing, logs it, and never fails or rewrites the file.
	await memories.reconcileIndex(bot.id);
	assert.equal(index(helper), text);
	assert.deepEqual(helper.writes, []);
	assert.deepEqual(helper.appends, []);
	assert.equal(logged.length, 1);
	assert.match(logged[0], /memory index not reconciled: bot=\w+: the index is larger than 1 MiB/);
	// An append still works.
	await memories.appendIndex(bot.id, '- When a: b.');
	assert.ok(index(helper).endsWith('- filler line\n- When a: b.\n'));
	assert.equal(helper.references, 0);
});

// @covers bot-environment: Root in the bot's own container
test('the environment note tells the agent it has passwordless sudo in its own container', () => {
	const first = BOT_ENVIRONMENT_NOTE.split('\n')[0];
	assert.match(first, /passwordless sudo/);
	assert.match(first, /sudo apt-get install/);
});

// @covers terminay-bots: Creating a memory never replaces another
test('a create-only write refuses an existing memory or index and leaves it unchanged; a new one is created and indexed (#1062)', async (t) => {
	const { bot, helper, memories } = setup(t);
	helper.files.set('MEMORY.md', { text: '- [Deploy notes](deploy-notes.md)\n', at: 1 });
	helper.files.set('deploy-notes.md', { text: '# Deploy notes\n\nDeploy on Fridays.\n', at: 2 });
	let changed = 0;
	const close = await memories.watch(bot.id, () => changed++);
	t.after(close);
	await assert.rejects(
		memories.write(bot.id, 'deploy-notes.md', '# Deploy notes\n\nNever deploy.\n', { create: true }),
		(error) =>
			error.code === 'conflict' &&
			error.reason === 'memory-exists' &&
			/A memory named deploy-notes\.md already exists/.test(error.message),
	);
	assert.equal(
		helper.files.get('deploy-notes.md').text,
		'# Deploy notes\n\nDeploy on Fridays.\n',
	);
	await assert.rejects(
		memories.write(bot.id, 'MEMORY.md', '', { create: true }),
		(error) => error.code === 'conflict',
	);
	assert.equal(index(helper), '- [Deploy notes](deploy-notes.md)\n');
	assert.equal(changed, 0);
	assert.deepEqual(helper.writes, []);
	// Any text up to 1 MiB, with no final line break and past the helper's
	// 64 KiB exclusive-create limit, is created whole and indexed.
	const big = `# Deploy checklist\n\n${'x'.repeat(100 * 1024)}`;
	await memories.write(bot.id, 'deploy-checklist.md', big, { create: true });
	assert.equal(helper.files.get('deploy-checklist.md').text, big);
	assert.equal(
		index(helper),
		'- [Deploy notes](deploy-notes.md)\n- [Deploy checklist](deploy-checklist.md)\n',
	);
	assert.deepEqual(helper.writes, ['memories/deploy-checklist.md']);
	// Without the flag, saving an existing memory writes it in place.
	await memories.write(bot.id, 'deploy-notes.md', '# Deploy notes\n\nTuesdays.\n');
	assert.equal(helper.files.get('deploy-notes.md').text, '# Deploy notes\n\nTuesdays.\n');
});

test('a create whose text cannot be written removes the name it claimed (#1062)', async (t) => {
	const { bot, helper, memories } = setup(t);
	const acquire = helper.acquire.bind(helper);
	helper.acquire = async (id) => ({
		...(await acquire(id)),
		writeText: async () => {
			throw new Error('disk full');
		},
	});
	await assert.rejects(
		memories.write(bot.id, 'fresh.md', '# Fresh', { create: true }),
		/disk full/,
	);
	assert.ok(!helper.files.has('fresh.md'));
	assert.equal(index(helper), undefined);
});

test('reconciliation never indexes a created memory before its text is written (#1062)', async (t) => {
	const { bot, helper, memories } = setup(t);
	const acquire = helper.acquire.bind(helper);
	let reconciling;
	helper.acquire = async (id) => {
		const files = await acquire(id);
		return {
			...files,
			async createText(path, text) {
				const created = await files.createText(path, text);
				// An execution's preparation reconciles while the claim is empty.
				if (path === 'memories/c.md') reconciling = memories.reconcileIndex(bot.id);
				return created;
			},
			async writeText(path, contents) {
				await new Promise((resolve) => setTimeout(resolve, 20));
				return files.writeText(path, contents);
			},
		};
	};
	await memories.write(
		bot.id,
		'c.md',
		'---\nname: Cee\ndescription: the third\n---\n',
		{ create: true },
	);
	await reconciling;
	assert.equal(index(helper), '- [Cee](c.md): the third\n');
});

// @covers bot-container-engine: Bots browse the web in the desktop browser
test('every work session is told to browse the web in the desktop browser, keeping built-in web tools for edge cases', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'bots-browse-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const store = new BotStore(join(root, 'bots.json'));
	const bot = store.save({
		name: 'Browser',
		agentId: 'fake.agent',
		instructions: 'instructions',
	});
	const context = await new BotMemories(memoryHelper(), store).context(
		store.get(bot.id),
	);
	for (const text of [BOT_ENVIRONMENT_NOTE, context]) {
		// The desktop browser is the main way to use the web, for every kind of browsing.
		assert.match(
			text,
			/Use the desktop's Chromium as your main way to use the web: search \(open a search engine in it\), read pages, sign in and fill forms there\./,
		);
		// It names the tools that drive that visible browser.
		assert.match(text, /`terminay-browser open <url>`/);
		assert.match(text, /`terminay_browser` tools/);
		assert.match(text, /`terminay_desktop` tools/);
		// The reason: the user can watch, sign in and take over.
		assert.match(
			text,
			/the user watches this desktop live, can sign in for you, and can pick up where you left off/,
		);
		// A sign-in or human check goes to the user, not to a fallback tool.
		assert.match(text, /ask the user in chat to do it on the desktop/);
		// Built-in web search and fetch stay available, but only for edge cases.
		assert.match(
			text,
			/Prefer the desktop browser over your built-in web search and web fetch tools; use those only for edge cases/,
		);
		// Another execution on the desktop leaves quick lookups to built-in tools.
		assert.match(
			text,
			/while another execution is using it, your built-in web tools are fine for a quick lookup/,
		);
		// A page read through the browser tools confirms navigation; a screenshot is not required.
		assert.match(
			text,
			/AFTER the navigation request, confirm the page: read it with the `terminay_browser` tools, or capture/,
		);
		// Browsing is the default, and the browser tools are real.
		assert.doesNotMatch(text, /another explicit website request/);
		assert.doesNotMatch(text, /do not invent browser MCP capabilities/);
	}
});
