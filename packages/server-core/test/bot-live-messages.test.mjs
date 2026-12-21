import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MessageMdxCompiler } from '../dist/botService/messageMdx.js';
import { compileMessageMdx } from '../dist/botService/messageMdxCompile.js';
import { createBotMessageOperations } from '../dist/botService/messageProtocol.js';
import { BotMessageStore } from '../dist/botService/messages.js';
import { BOT_MESSAGE_MDX_EXAMPLE, BOT_RUNTIME_TOOLS, BotExecutionRuntime } from '../dist/botService/runtime.js';
import { BotService } from '../dist/botService/service.js';
import { BotSessionStore } from '../dist/botService/sessions.js';

const bot = 'abc123def456',
	guest = 'abc123def457',
	exec = 'a'.repeat(24),
	mdx = "import { useState } from 'react'\n\n# Hello\n\n<b style={{ color: 'red' }}>there</b>";

function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-live-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const messages = new BotMessageStore(join(root, 'messages'));
	const sessions = new BotSessionStore(join(root, 'sessions'));
	t.after(() => sessions.close());
	let runtime;
	const service = {
		messages,
		sessions,
		now: () => Date.now(),
		triggers: { list: () => ({ revision: 1, triggers: [] }) },
		queue: { promote: () => true, active: () => [] },
		redactMessage: async (_bot, text) => text.replaceAll('secret-token', '[redacted]'),
		serialize: async (_bot, work) => work(),
		// The real service paths, over this test's stores.
		messageMdx: new MessageMdxCompiler(),
		checkedMdx: BotService.prototype.checkedMdx,
		postBotMessage: BotService.prototype.postBotMessage,
		editBotMessage: BotService.prototype.editBotMessage,
		get runtime() {
			return runtime;
		},
	};
	runtime = new BotExecutionRuntime(
		service,
		async () => {
			throw Error('no engine access');
		},
		'server',
	);
	const run = () => {
		const record = sessions.create(
			bot,
			{ kind: 'trigger', triggerId: 't'.repeat(24), triggerName: 'Check', fireTime: Date.now() },
			{ agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' },
		);
		runtime.register(record.id);
		sessions.patch(record.id, { state: 'running' });
		return { id: record.id, call: (name, args) => runtime.call(record.id, name, args) };
	};
	const rows = (id) =>
		JSON.parse(
			readFileSync(join(root, 'messages', bot, 'messages.json'), 'utf8'),
		).rows.filter((r) => r.id === id);
	return { root, service, messages, sessions, runtime, run, rows };
}

// @covers bot-live-messages: A bot edits its own messages
test('a later run updates a message an earlier run posted', async (t) => {
	const r = setup(t), first = r.run(), later = r.run();
	const posted = await first.call('chat_post', { text: '#12 Login', key: 'k', mdx });
	const reply = r.messages.post(bot, 'user', 'How is it?', null, 'r', [], [], posted.messageId);
	const before = r.messages.get(bot, posted.messageId);
	const edited = await later.call('chat_edit', {
		messageId: posted.messageId,
		revision: posted.revision,
		text: '#12 Login, merged',
	});
	assert.equal(edited.revision, 2);
	const after = r.messages.get(bot, posted.messageId);
	assert.equal(after.text, '#12 Login, merged');
	assert.equal(after.mdxRevision, 1, 'what an edit leaves out stays');
	assert.equal(r.messages.mdx(bot, posted.messageId).source, mdx);
	for (const field of ['sequence', 'createdAt', 'executionId', 'author'])
		assert.equal(after[field], before[field], field);
	assert.deepEqual(after.thread, before.thread);
	assert.equal(r.messages.get(bot, reply.id).text, 'How is it?');
});

// @covers bot-live-messages: A bot edits its own messages
test('a stale revision and a message that is not its own post are refused', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'two' });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'three' }),
		{ code: 'conflict' },
	);
	assert.equal(r.messages.get(bot, own.messageId).text, 'two');
	const foreign = [
		r.messages.post(bot, 'user', 'mine', null, 'u'),
		r.messages.recordActivity(bot, exec, { text: 'Opened', tool: 'open_terminal', outcome: 'done' }),
		r.messages.post(bot, 'bot', 'from a guest', exec, 'g', [], [], undefined, { authorBotId: guest }),
	];
	for (const message of foreign) {
		await assert.rejects(
			me.call('chat_edit', { messageId: message.id, revision: message.revision, text: 'x' }),
			{ code: 'forbidden' },
		);
		assert.deepEqual(r.messages.get(bot, message.id), message);
	}
	const elsewhere = r.messages.post(guest, 'bot', 'theirs', exec, 'e');
	await assert.rejects(
		me.call('chat_edit', { messageId: elsewhere.id, revision: 1, text: 'x' }),
		{ code: 'not_found' },
	);
});

// @covers bot-live-messages: A bot edits its own messages
test('an edit is redacted, and refused once the execution may not post', async (t) => {
	const r = setup(t), me = r.run(), other = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	await me.call('chat_edit', {
		messageId: own.messageId,
		revision: 1,
		text: 'has secret-token',
		mdx: '<p>secret-token</p>',
	});
	const stored = r.messages.get(bot, own.messageId);
	assert.equal(stored.text, 'has [redacted]');
	assert.equal(r.messages.mdx(bot, stored.id).source, '<p>[redacted]</p>');
	await other.call('sessions_post', { sessionId: me.id, text: 'Wait', key: 'i' });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 2, text: 'late' }),
		/inbox/,
	);
	r.runtime.revoke(other.id);
	await assert.rejects(
		other.call('chat_edit', { messageId: own.messageId, revision: 2, text: 'late' }),
		/active/,
	);
	assert.equal(r.messages.get(bot, own.messageId).text, 'has [redacted]');
});

// @covers bot-live-messages: Repeating an edit is safe
test('a retried edit succeeds and changes the message once', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	const edit = { messageId: own.messageId, revision: 1, text: 'two', mdx };
	assert.equal((await me.call('chat_edit', edit)).revision, 2);
	const cursor = r.messages.eventCursor(bot);
	assert.equal((await me.call('chat_edit', edit)).revision, 2);
	assert.deepEqual(r.messages.events(bot, cursor, 25).items, []);
});

// @covers bot-live-messages: A bot's edit is quiet
test('editing a read message raises nothing, and clients are told of the edit', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'one', key: 'k' });
	r.messages.acknowledge(bot, own.sequence);
	const cursor = r.messages.eventCursor(bot);
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'two', mdx });
	assert.equal(r.messages.unacknowledged(bot), undefined);
	assert.deepEqual(
		r.messages.events(bot, cursor, 25).items.map((e) => [e.type, e.subjectId]),
		[['message.edited', own.messageId]],
	);
});

// @covers bot-live-messages: Many edits stay small
test('500 edits keep at most 8 rows and the latest text', (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', 'start', exec, 'k');
	for (let i = 1; i <= 500; i++) r.messages.editOwn(bot, own.id, i, { text: `step ${i}` });
	assert.equal(r.rows(own.id).length, 8);
	assert.equal(r.messages.get(bot, own.id).text, 'step 500');
	assert.equal(r.messages.get(bot, own.id).revision, 501);
});

// @covers bot-live-messages: Many edits stay small
test('a page begun before 20 edits still shows the message once', (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', 'start', exec, 'k');
	for (let i = 0; i < 3; i++) r.messages.post(bot, 'bot', `news ${i}`, exec, `n${i}`);
	const first = r.messages.list(bot, { limit: 2 });
	for (let i = 1; i <= 20; i++) r.messages.editOwn(bot, own.id, i, { text: `step ${i}` });
	const second = r.messages.list(bot, { limit: 25, cursor: first.nextCursor });
	const ids = [...first.items, ...second.items].map((m) => m.id);
	assert.equal(ids.filter((id) => id === own.id).length, 1);
	assert.equal(ids.length, 4);
});

async function source(me, messageId) {
	let text = '', cursor, pages = 0;
	do {
		const page = await me.call('chat_get', { messageId, part: 'mdx', ...(cursor ? { cursor } : {}) });
		assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 8192);
		text += page.text;
		cursor = page.nextCursor;
		pages += 1;
	} while (cursor);
	return { text, pages };
}

// @covers bot-live-messages: A message can carry MDX
test('mdx is read back in slices, and other reads only say that it is there', async (t) => {
	const r = setup(t), me = r.run();
	const long = `# Hello\n\n${'<p>"quoted" and £</p>\n\n'.repeat(850)}`.trim();
	assert.ok(Buffer.byteLength(long) > 20_000);
	const own = await me.call('chat_post', { text: '#12 Login', key: 'k', mdx: long });
	const detail = await me.call('chat_get', { messageId: own.messageId });
	assert.equal(detail.text, '#12 Login');
	assert.equal(detail.message.mdxRevision, 1);
	assert.equal('mdx' in detail.message, false);
	const read = await source(me, own.messageId);
	assert.equal(read.text, long);
	assert.ok(read.pages > 1);
	const item = (await me.call('chat_list')).items[0];
	assert.equal(item.excerpt, '#12 Login');
	assert.equal(item.mdxRevision, 1);
	assert.equal('mdx' in item, false);

	const retried = await me.call('chat_post', { text: '#12 Login', key: 'k', mdx: long });
	assert.equal(retried.messageId, own.messageId);
	await assert.rejects(
		me.call('chat_post', { text: '#12 Login', key: 'k', mdx: 'other' }),
		{ code: 'conflict' },
	);
	// Only a change of the MDX moves its revision.
	await me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'new words' });
	assert.equal(r.messages.get(bot, own.messageId).mdxRevision, 1);
	const { nextCursor } = await me.call('chat_get', { messageId: own.messageId, part: 'mdx' });
	await me.call('chat_edit', { messageId: own.messageId, revision: 2, mdx });
	assert.equal(r.messages.get(bot, own.messageId).mdxRevision, 3);
	await assert.rejects(
		me.call('chat_get', { messageId: own.messageId, part: 'mdx', cursor: nextCursor }),
		{ code: 'conflict' },
	);
	await me.call('chat_edit', { messageId: own.messageId, revision: 3, mdx: null });
	assert.equal(r.messages.get(bot, own.messageId).mdxRevision, undefined);
	assert.equal(r.messages.get(bot, own.messageId).text, 'new words');
	await assert.rejects(me.call('chat_get', { messageId: own.messageId, part: 'mdx' }), { code: 'not_found' });
	await assert.rejects(
		me.call('chat_get', { messageId: own.messageId, part: 'mdx', botId: guest }),
		{ code: 'forbidden' },
	);
});

// @covers bot-live-messages: A message can carry MDX
test('mdx needs text, a size and plain characters, and its own channel', async (t) => {
	const r = setup(t), me = r.run();
	const post = (args) => me.call('chat_post', { key: 'k', ...args });
	await assert.rejects(post({ text: ' ', mdx }), /needs text/);
	await assert.rejects(post({ text: 'x', mdx: ' \n' }), /not blank/);
	await assert.rejects(post({ text: 'x', mdx: 'y'.repeat(32 * 1024 + 1) }), /over 32768 bytes/);
	await assert.rejects(post({ text: 'x', mdx: 'a\u0000b' }), /control character/);
	await assert.rejects(post({ text: 'x', mdx, botId: guest }), { code: 'forbidden' });
	assert.throws(
		() => r.messages.post(bot, 'bot', 'x', exec, 'g', [], [], undefined, { authorBotId: guest, mdx }),
		/own channel/,
	);
	assert.equal(r.messages.list(bot).total, 0);
	// A bot that still sends a widget is told what it can send.
	await assert.rejects(post({ text: 'x', widget: '<p>x</p>' }), /Accepted: .*mdx/);
	const own = await post({ text: 'x', mdx: 'y'.repeat(32 * 1024) });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, text: ' ' }),
		/needs text/,
	);
	assert.equal(r.messages.get(bot, own.messageId).revision, 1);
});

// @covers bot-live-messages: A message can carry MDX
test("only a message's latest row holds its mdx, and a delete leaves none", (t) => {
	const r = setup(t);
	const post = (key, thread) => r.messages.post(bot, 'bot', 'x', exec, key, [], [], thread, { mdx: `${key} SECRET` });
	const own = post('k');
	assert.equal(r.messages.edit(bot, own.id, 1, 'y').mdxRevision, 1);
	assert.equal(r.messages.mdx(bot, own.id).source, 'k SECRET');
	for (let i = 2; i < 12; i += 1) r.messages.editOwn(bot, own.id, i, { text: `step ${i}` });
	assert.deepEqual(
		r.rows(own.id).filter((row) => row.mdx !== undefined).map((row) => row.revision),
		[12],
	);
	const reply = post('reply', own.id);
	r.messages.edit(bot, own.id, 12, null);
	for (const id of [own.id, reply.id]) {
		assert.ok(r.rows(id).length > 0);
		assert.equal(JSON.stringify(r.rows(id)).includes('SECRET'), false);
	}
	// What a notification says is the text.
	r.messages.acknowledge(bot, r.messages.post(bot, 'user', 'hi', null, 'u').sequence);
	post('news');
	assert.equal(r.messages.unacknowledged(bot).body, 'x');
});

test('a stored widget is dropped and its message shows its text', (t) => {
	const r = setup(t);
	const own = r.messages.post(bot, 'bot', '#12 Login', exec, 'k');
	const file = join(r.root, 'messages', bot, 'messages.json');
	const stored = JSON.parse(readFileSync(file, 'utf8'));
	stored.rows[0].widget = '<p>old</p>';
	writeFileSync(file, JSON.stringify(stored));
	const reopened = new BotMessageStore(join(r.root, 'messages'));
	assert.equal(reopened.get(bot, own.id).text, '#12 Login');
	assert.equal('widget' in reopened.get(bot, own.id), false);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('mdx that does not compile is refused with its place, and nothing changes', async (t) => {
	const r = setup(t), me = r.run();
	const refused = (source, why) =>
		assert.rejects(me.call('chat_post', { text: 'x', key: 'k', mdx: source }), why);
	await refused('# One\n\n<div>\n\ntwo', /closing tag for `<div>` \(3:1/);
	await refused("import _ from 'lodash'\n\nhi", /cannot import "lodash"; only react/);
	await refused("export { useState } from 'react'", /cannot re-export from "react"/);
	await refused("export * from 'x'", /cannot re-export from "x"/);
	await refused("{import('https://x.test/a.js')}", /import\(\)/);
	await refused('{import.meta.url}', /import\.meta/);
	await refused('<Chart />', /<Chart> at line 1, which it does not define/);
	await refused('export const Card = () => <Chart />\n\n<Card />', /<Chart> at line 1, which it does not define/);
	await refused('\n<Charts.Line />', /<Charts> at line 2, which it does not define/);
	assert.equal(r.messages.list(bot).total, 0);

	const own = await me.call('chat_post', { text: 'x', key: 'k', mdx });
	await assert.rejects(
		me.call('chat_edit', { messageId: own.messageId, revision: 1, text: 'new', mdx: '<b>' }),
		/does not compile/,
	);
	const kept = r.messages.get(bot, own.messageId);
	assert.deepEqual([kept.text, kept.revision, kept.mdxRevision], ['x', 1, 1]);
	assert.equal(r.messages.mdx(bot, own.messageId).source, mdx);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('react imports read the frame’s React, and a style element holds CSS', async () => {
	const code = await compileMessageMdx(
		"import React, { useState as s, useRef } from 'react'\nimport * as R from 'react'\n\n<style>\nh1 { color: red; content: '`${x}\\\\' }\n</style>\n\n```html\n<style>a { b }</style>\n```\n",
	);
	assert.match(code, /const React = terminayReact;/);
	assert.match(code, /const s = terminayReact\["useState"\];/);
	assert.match(code, /const R = terminayReact;/);
	assert.doesNotMatch(code, /await import/);
	// The code runs here only to read what it built.
	const jsx = (type, props) => ({ type, props });
	const run = new Function('terminayReact', `return (function(){${code}\n})`)({});
	const root = run({ Fragment: 'f', jsx, jsxs: jsx }).default({});
	const parts = [root.props.children].flat(3);
	assert.equal(parts.find((part) => part.type === 'style').props.children, "\nh1 { color: red; content: '`${x}\\\\' }\n");
	const fence = parts.find((part) => part.type === 'pre').props.children;
	assert.equal(fence.props.children, '<style>a { b }</style>\n');
	// An error below a style element still names its own line.
	await assert.rejects(compileMessageMdx('<style>\na { b }\n</style>\n\n<i>'), /\(5:1/);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('components defined anywhere in the message are accepted', async () => {
	for (const source of [
		"import { createContext } from 'react'\n\nexport const Ctx = createContext(0)\n\n<Ctx.Provider value={1}>hi</Ctx.Provider>",
		"import * as React from 'react'\n\n<React.Fragment>hi</React.Fragment>",
		'export const Card = { Title: () => <b>t</b> }\n\n<Card.Title />',
		'export const List = ({ as: Tag = "ul", ...rest }) => <Tag {...rest} />\n\n<List />',
		'export function Row() { const Cell = "td"; return <Cell /> }\n\n{[1].map((n) => <Row key={n} />)}',
		'<my-element>custom</my-element>',
	])
		await compileMessageMdx(source);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('a style element is found by its place, not by a mention of it', async () => {
	for (const source of [
		'Use `<style>` for CSS.\n\n<style>h1 { color: red }</style>',
		'- a list\n\n  ```html\n  <style>\n  ```\n\n<style>h1 { color: red }</style>',
		'<style media="print" />\n\n<style>h1 { color: red }</style>',
	])
		assert.match(await compileMessageMdx(source), /"h1 \{ color: red \}"|`h1 \{ color: red \}`/);
	assert.doesNotMatch(await compileMessageMdx('Write `<style>a{}</style>` so.'), /\{`/);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('mdx that takes too long is refused while the server keeps running', async () => {
	const compiler = new MessageMdxCompiler(700);
	let ticks = 0;
	const timer = setInterval(() => (ticks += 1), 20);
	try {
		await assert.rejects(compiler.compile('_a*'.repeat(10_900)), (error) => {
			assert.equal(error.code, 'validation');
			assert.match(error.message, /too long to compile/);
			return true;
		});
	} finally {
		clearInterval(timer);
	}
	assert.ok(ticks > 10, `${ticks} ticks`);
	// The next message gets a thread of its own.
	assert.match(await new MessageMdxCompiler().compile('# Hi'), /Hi/);
	const again = new MessageMdxCompiler();
	assert.equal(await again.compile('# Hi'), await again.compile('# Hi'));
});

test('an execution revoked while its mdx compiles posts nothing', async (t) => {
	const r = setup(t), me = r.run();
	const compile = r.service.messageMdx.compile.bind(r.service.messageMdx);
	r.service.messageMdx.compile = async (value) => {
		const code = await compile(value);
		r.sessions.patch(me.id, { state: 'stopped' });
		return code;
	};
	const own = r.messages.post(bot, 'bot', 'mine', me.id, 'own');
	await assert.rejects(me.call('chat_edit', { messageId: own.id, revision: 1, mdx }));
	assert.equal(r.messages.get(bot, own.id).revision, 1);
	r.sessions.patch(me.id, { state: 'running' });
	await assert.rejects(me.call('chat_post', { text: 'x', key: 'k', mdx }));
	assert.equal(r.messages.list(bot).total, 1);
});

// @covers bot-live-messages: A message can carry MDX
test('mdx that redaction makes too long is refused', async (t) => {
	const r = setup(t), me = r.run();
	r.service.redactMessage = async (_bot, value) => value.replaceAll('tok', '[redacted]');
	await assert.rejects(
		me.call('chat_post', { text: 'x', key: 'k', mdx: 'tok '.repeat(8000) }),
		/over 32768 bytes/,
	);
	assert.equal(r.messages.list(bot).total, 0);
});

// @covers bot-live-messages: MDX is checked when it is posted
test('text that only mentions what is refused is accepted', async () => {
	await compileMessageMdx('Called _importMetaUrl, and `import()`.\n\n{"_missingMdxReference(\\"Foo\\")"}');
	await assert.rejects(compileMessageMdx(`{"${'x'.repeat(530_000)}"}`), /compiles to over/);
});

// @covers bot-live-messages: Reading message MDX follows bot authority
test('a client reads compiled mdx only with bot authority', async (t) => {
	const r = setup(t), me = r.run();
	const own = await me.call('chat_post', { text: 'x', key: 'k', mdx });
	const plain = await me.call('chat_post', { text: 'y', key: 'k2' });
	r.service.bots = { get: () => ({ id: bot }) };
	const { queries } = createBotMessageOperations(r.service);
	const allowed = { connectionId: 'c', clientId: 'c', authScope: 'write', signal: new AbortController().signal };
	const denied = { ...allowed, authScope: 'read' };
	const read = (context, messageId) =>
		queries['bots.messages.mdx']({ context, envelope: { payload: { botId: bot, messageId } } });
	const got = await read(allowed, own.messageId);
	assert.equal(got.mdxRevision, 1);
	assert.equal(got.code, await compileMessageMdx(mdx));
	await assert.rejects(read(allowed, plain.messageId), { code: 'not_found' });
	const reasons = [];
	for (const id of [own.messageId, plain.messageId])
		await assert.rejects(read(denied, id), (error) => reasons.push(error.message) > 0);
	assert.equal(reasons[0], reasons[1]);
});

// @covers bot-live-messages: Briefings ask for one live message
// @covers bot-message-log: Top-level is for news not tied to a message
test('the briefing and the tools ask for one message kept current', async (t) => {
	const r = setup(t);
	const briefing = r.runtime.briefing(r.run().id);
	assert.match(briefing, /ONE message per piece of work, showing its workflow/);
	assert.match(briefing, /Use chat_edit when the words themselves must change/);
	assert.match(briefing, /a problem you cannot fix, a question, or something to review/);
	assert.match(briefing, /Record the message ID where later runs will find it/);
	assert.match(briefing, /Work you started yourself gets one top-level message that later runs keep current with chat_edit, showing its workflow, not one for each step/);
	assert.match(briefing, /A message may carry mdx/);
	assert.match(briefing, /React components with state/);
	assert.match(briefing, /sandbox with no network/);
	assert.match(briefing, /It cannot post, or act on Terminay/);
	assert.match(briefing, /keep scripts light/);
	assert.match(briefing, /must make sense on its own/);
	assert.doesNotMatch(briefing, /widget/);
	assert.ok(briefing.includes(JSON.stringify(BOT_MESSAGE_MDX_EXAMPLE)));
	await compileMessageMdx(BOT_MESSAGE_MDX_EXAMPLE);
	const about = (name) => BOT_RUNTIME_TOOLS.find((tool) => tool.name === name).description;
	assert.match(about('chat_post'), /update that message with chat_edit instead of posting again/);
	assert.match(about('chat_edit'), /notifies nobody, so news the user must see is a chat_post reply/);
});
