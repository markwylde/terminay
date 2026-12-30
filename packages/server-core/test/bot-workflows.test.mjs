import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BotMessageStore } from '../dist/botService/messages.js';
import { BotExecutionRuntime } from '../dist/botService/runtime.js';
import { BotService } from '../dist/botService/service.js';
import { BotSessionStore } from '../dist/botService/sessions.js';
import {
	createMemoryWorkflowTemplateBackend,
	WorkflowStore,
	WorkflowTemplateRepository,
} from '../dist/index.js';

const bot = 'abc123def456',
	other = 'abc123def457';

function setup(t) {
	const root = mkdtempSync(join(tmpdir(), 'bot-workflows-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const sessions = new BotSessionStore(join(root, 'sessions'));
	t.after(() => sessions.close());
	const store = new WorkflowStore();
	const templates = new WorkflowTemplateRepository(
		createMemoryWorkflowTemplateBackend(),
	);
	const messages = new BotMessageStore(join(root, 'messages'));
	let runtime;
	const service = {
		messages,
		sessions,
		now: () => Date.now(),
		triggers: { list: () => ({ revision: 1, triggers: [] }) },
		queue: { promote: () => true, active: () => [] },
		redactMessage: async (_bot, text) =>
			text.replaceAll('secret-token', '[redacted]'),
		serialize: async (_bot, work) => work(),
		postBotMessage: BotService.prototype.postBotMessage,
		workflows: { store, templates },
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
	const run = (botId = bot) => {
		const record = sessions.create(
			botId,
			{ kind: 'trigger', triggerId: 't'.repeat(24), triggerName: 'Check', fireTime: Date.now() },
			{ agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' },
		);
		runtime.register(record.id);
		sessions.patch(record.id, { state: 'running' });
		return { id: record.id, call: (name, args = {}) => runtime.call(record.id, name, args) };
	};
	return { store, templates, messages, runtime, service, run };
}
const steps = [{ title: 'Reproduce' }, { title: 'Fix' }];

// @covers bot-workflows: A bot manages its own workflows
test('one run makes a workflow and a later run continues it, with no terminal', async (t) => {
	const r = setup(t);
	const made = await r.run().call('workflows_create', { title: '#35 Login', steps, key: 'k' });
	assert.equal(made.tag, `<workflow id="${made.id}">`);
	assert.deepEqual(r.store.get(made.id).owner, { kind: 'bot', botId: bot });
	const later = r.run();
	const { workflows } = await later.call('workflows_list');
	assert.deepEqual(workflows.map((each) => [each.id, each.title, each.done, each.total]), [[made.id, '#35 Login', 0, 2]]);
	await later.call('workflows_step', { stepId: made.steps[0].id, status: 'done', note: 'seen secret-token' });
	const read = await later.call('workflows_get', { workflowId: made.id });
	assert.deepEqual([read.done, read.steps[0].note], [1, 'seen [redacted]']);
	assert.deepEqual(read.readyStepIds, [made.steps[1].id]);
	// The same key is the same workflow.
	const again = await later.call('workflows_create', { title: 'Other', steps, key: 'k' });
	assert.equal(again.id, made.id);
	assert.equal(r.store.list().length, 1);
	const url = 'https://git.example.test/app/pulls/7';
	const changed = await later.call('workflows_update', {
		workflowId: made.id,
		pullRequestUrl: url,
		steps: [...made.steps.map(({ id }) => ({ id })), { title: 'Docs' }],
	});
	assert.deepEqual(changed.steps.map((step) => [step.title, step.status]), [['Reproduce', 'done'], ['Fix', 'not_started'], ['Docs', 'not_started']]);
	assert.equal(changed.pullRequestUrl, url);
	await later.call('workflows_delete', { workflowId: made.id });
	await assert.rejects(later.call('workflows_get', { workflowId: made.id }), { code: 'not_found' });
});

// @covers bot-workflows: A bot manages its own workflows
test("another owner's workflow is not found, and nothing changes", async (t) => {
	const r = setup(t);
	const theirs = await r.run(other).call('workflows_create', { title: 'Theirs', steps, key: 'k' });
	const own = await r.run().call('workflows_create', { title: 'Mine', steps, key: 'k' });
	const terminal = r.store.create(
		{ kind: 'terminal', sessionId: 's1' },
		{ ...r.store.get(own.id).workflow, id: 'wf-terminal', steps: r.store.get(own.id).workflow.steps.map((step, index) => ({ ...step, id: `t-${index}`, after: [] })) },
	);
	const before = [r.store.get(theirs.id), r.store.get(terminal.id)];
	const me = r.run();
	for (const [workflowId, stepId] of [[theirs.id, theirs.steps[0].id], [terminal.id, 't-0']])
		for (const [name, args] of [
			['workflows_get', { workflowId }],
			['workflows_update', { workflowId, title: 'x' }],
			['workflows_delete', { workflowId }],
			['workflows_step', { stepId, status: 'done' }],
		])
			await assert.rejects(me.call(name, args), { code: 'not_found' }, name);
	assert.deepEqual([r.store.get(theirs.id), r.store.get(terminal.id)], before);
	assert.deepEqual((await me.call('workflows_list')).workflows.map((each) => each.id), [own.id]);
});

// @covers bot-workflows: A bot manages its own workflows
test('a template is copied, and bad input and a revoked run are refused', async (t) => {
	const r = setup(t), me = r.run();
	await r.templates.apply({
		command: {
			type: 'upsert',
			template: { id: 'tpl-1', name: 'Ship', description: '', category: '', openingPrompt: 'Go.', steps: [{ title: 'Plan', prompt: 'Write it.', icon: '' }, { title: 'Build', prompt: '', icon: '' }] },
		},
	});
	assert.deepEqual((await me.call('workflows_templates')).templates.map((each) => [each.id, each.stepCount]), [['tpl-1', 2]]);
	assert.equal((await me.call('workflows_templates', { templateId: 'tpl-1' })).steps[0].title, 'Plan');
	const made = await me.call('workflows_create', { title: 'One', templateId: 'tpl-1', key: 'a' });
	assert.deepEqual(made.steps.map((step) => [step.title, step.status]), [['Plan', 'not_started'], ['Build', 'not_started']]);
	for (const bad of [
		{ title: 'x', key: 'b' },
		{ title: 'x', key: 'b', steps, templateId: 'tpl-1' },
		{ title: 'x', key: 'b', steps: [{ title: 'a', after: ['nowhere'] }] },
		{ title: 'x', key: 'b', steps, pullRequestUrl: 'javascript:alert(1)' },
	])
		await assert.rejects(me.call('workflows_create', bad), { code: 'validation' });
	await assert.rejects(me.call('workflows_step', { stepId: made.steps[1].id, status: 'running' }), { code: 'conflict' });
	r.runtime.revoke(me.id);
	await assert.rejects(me.call('workflows_create', { title: 'x', steps, key: 'c' }));
	assert.equal(r.store.list().length, 1);
});

// @covers bot-workflows: Runtime workflow answers fit their bound
test('the largest workflow is read step by step, and no answer is over the bound', async (t) => {
	const r = setup(t), me = r.run();
	const wide = '\u{1F600}'.repeat(120);
	const made = await me.call('workflows_create', {
		title: wide,
		key: 'k',
		steps: Array.from({ length: 50 }, (_, index) => ({ id: `s${index}`, title: wide, prompt: 'p"'.repeat(60), after: Array.from({ length: Math.min(index, 4) }, (_x, back) => `s${index - back - 1}`) })),
	});
	for (const step of r.store.get(made.id).workflow.steps)
		r.store.updateStep(made.id, step.id, 'skipped', '\u{1F600}'.repeat(200));
	const seen = [];
	let cursor;
	do {
		const page = await me.call('workflows_get', { workflowId: made.id, ...(cursor ? { cursor } : {}) });
		assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 8 * 1024);
		seen.push(...page.steps.map((step) => step.id));
		cursor = page.nextCursor;
	} while (cursor);
	assert.deepEqual(seen, r.store.get(made.id).workflow.steps.map((step) => step.id));
	const prompt = await me.call('workflows_get', { workflowId: made.id, stepId: seen[3] });
	assert.equal(prompt.text, 'p"'.repeat(60));
});

// @covers bot-workflows: Briefings ask for a workflow
test('a briefing names the tools and the tag, and keeps mdx for the rest', (t) => {
	const r = setup(t);
	const briefing = r.runtime.briefing(r.run().id);
	assert.match(briefing, /workflows_create/);
	assert.match(briefing, /workflows_step/);
	assert.match(briefing, /<workflow id="ID">/);
	assert.match(briefing, /never write progress as text/);
	assert.match(briefing, /The tag works only in the text; keep mdx for what is not a set of steps/);
	assert.match(briefing, /show steps with a workflow tag in the text, not in mdx/);
});

// @covers bot-workflows: The tag is never read out as text
test('a notification, an excerpt and a bookmark leave the tag out', async (t) => {
	const r = setup(t), me = r.run();
	const before = r.messages.post(bot, 'user', 'Please fix it', null, 'u');
	r.messages.acknowledge(bot, before.sequence);
	const text = 'Working on it\n<workflow id="wf-1">';
	const posted = await me.call('chat_post', { text, key: 'k' });
	assert.equal(r.messages.get(bot, posted.messageId).text, text, 'the message itself keeps it');
	assert.equal(r.messages.unacknowledged(bot).body, 'Working on it');
	const { items } = await me.call('chat_list');
	const mine = items.find((each) => each.id === posted.messageId);
	assert.equal(mine.excerpt, 'Working on it');
	await me.call('chat_post', { text: '<workflow id="wf-1">', key: 'k2' });
	assert.equal(r.messages.unacknowledged(bot).body, 'Workflow progress');
});

test('a terminal-only reply keeps its tag in the message and uses words for its notice and excerpt', async (t) => {
	const r = setup(t);
	const me = r.run();
	const root = r.messages.post(bot, 'user', 'Where is the build?', null, 'terminal-root');
	r.messages.acknowledge(bot, root.sequence);
	const text = '<terminal id="server:session:7@12345"/>';
	const { messageId } = await me.call('chat_post', { text, threadId: root.id, key: 'terminal-reply' });
	assert.equal(r.messages.get(bot, messageId).text, text);
	assert.equal(r.messages.unacknowledged(bot).body, 'Terminal link');
	const { items } = await me.call('chat_list', { threadId: root.id });
	assert.equal(items.find((row) => row.id === messageId).excerpt, 'Terminal link');
	const detail = await me.call('chat_get', { messageId });
	assert.equal(JSON.stringify(detail).includes('chat_reference'), false);
});
