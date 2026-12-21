import assert from 'node:assert/strict';
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	createInitialWorkspace,
	createMemoryWorkflowTemplateBackend,
	createServerCoreComposition,
	WorkflowStore,
	WorkflowTemplateRepository,
	workflowFileName,
	WorkspaceStore,
} from '../dist/index.js';

/** A workflow is deleted with its owner (#1428). */

const SERVER = 'workflow-owners-server';
const PROJECT = 'project-a';

function ptyFactory() {
	const ptys = [];
	return {
		ptys,
		spawn() {
			const exits = new Set();
			const pty = {
				pid: 45_000 + ptys.length,
				write() {},
				resize() {},
				kill() {
					pty.exit();
				},
				onData: () => () => {},
				onExit(listener) {
					exits.add(listener);
					return () => exits.delete(listener);
				},
				exit() {
					for (const listener of [...exits])
						listener({ exitCode: 0, signal: null });
				},
			};
			ptys.push(pty);
			return pty;
		},
	};
}

function workspaceStore() {
	const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
	apply(workspace, {
		type: 'project.create',
		projectId: PROJECT,
		viewId: workspace.state.viewOrder[0],
		root: '/repo/a',
		name: 'A',
	});
	return workspace;
}

function apply(workspace, command) {
	const outcome = workspace.apply({
		commandId: `${command.type}-${Math.random()}`,
		command,
	});
	assert.equal(outcome.ok, true, JSON.stringify(outcome));
}

const openPanel = (workspace, sessionId) =>
	apply(workspace, {
		type: 'terminal.createPanel',
		sessionId,
		projectId: PROJECT,
		panelId: `panel-${sessionId}`,
		cwd: '/repo',
		createdAt: 1,
	});
const closePanel = (workspace, sessionId) =>
	apply(workspace, { type: 'panel.close', panelId: `panel-${sessionId}` });

const terminal = (sessionId) => ({ kind: 'terminal', sessionId });
const workflow = (id, status = 'done') => ({
	id,
	name: 'Flow',
	title: '',
	openingPrompt: '',
	pullRequestUrl: '',
	templateId: null,
	createdAt: 1,
	steps: [
		{
			id: `${id}-step`,
			title: 'Ship',
			prompt: '',
			icon: '',
			after: [],
			status,
			note: '',
			startedAt: 1,
			endedAt: status === 'done' ? 2 : null,
		},
	],
});

async function composed(t, { workspace = workspaceStore(), directory } = {}) {
	const pty = ptyFactory();
	const root = directory ?? mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	const composition = createServerCoreComposition({
		allowUnresolvedTestSessions: true,
		serverId: SERVER,
		serverVersion: 'test',
		capabilities: [],
		ptyFactory: pty,
		workspace,
		workflows: {
			directory: root,
			templates: new WorkflowTemplateRepository(
				createMemoryWorkflowTemplateBackend(),
			),
		},
	});
	t.after(async () => {
		await composition.shutdown();
		rmSync(root, { recursive: true, force: true });
	});
	await composition.start();
	const open = async (sessionId) => {
		await composition.terminal.createSession({
			projectId: PROJECT,
			sessionId,
			cols: 80,
			rows: 24,
		});
		openPanel(workspace, sessionId);
		return pty.ptys.at(-1);
	};
	return { composition, workspace, open, root, store: composition.workflowStore };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
const ids = (store) =>
	store
		.list()
		.map((view) => view.id)
		.sort();

// @covers workflow-owners: A workflow is deleted with its owner
test('closing a terminal deletes its workflows, finished or not, and no other terminal\'s', async (t) => {
	const { workspace, open, store, root } = await composed(t);
	const shell = await open('s1');
	await open('s2');
	store.create(terminal('s1'), workflow('wf-done'));
	store.create(terminal('s1'), workflow('wf-running', 'running'));
	store.create(terminal('s2'), workflow('wf-other', 'running'));
	closePanel(workspace, 's1');
	shell.exit();
	await settled();
	assert.deepEqual(ids(store), ['wf-other']);
	assert.equal(
		readdirSync(join(root, 'owners')).length,
		1,
		'nothing of the closed terminal is left on disk',
	);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a start deletes the workflows of terminals that are gone', async (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	const before = new WorkflowStore({ directory });
	before.create(terminal('gone'), workflow('wf-orphan'));
	before.create(terminal('ended'), workflow('wf-ended-orphan'));
	before.endSession('ended');
	const { store, root } = await composed(t, { directory });
	assert.deepEqual(ids(store), []);
	assert.deepEqual(readdirSync(join(root, 'owners')), []);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a terminal that exits first keeps its workflow until its tab closes', async (t) => {
	const { workspace, open, store } = await composed(t);
	const shell = await open('s1');
	store.create(terminal('s1'), workflow('wf-1', 'running'));
	shell.exit();
	await settled();
	assert.notEqual(store.get('wf-1').endedAt, null, 'ended, and still there');
	closePanel(workspace, 's1');
	await settled();
	assert.deepEqual(ids(store), []);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a workflow added between the close and the exit goes too', async (t) => {
	const { workspace, open, store } = await composed(t);
	const shell = await open('s1');
	closePanel(workspace, 's1');
	if (store.openOf(terminal('s1')).length === 0)
		store.create(terminal('s1'), workflow('wf-late', 'running'));
	shell.exit();
	await settled();
	assert.deepEqual(ids(store), []);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('closing a project deletes the workflows of its terminals', async (t) => {
	const { workspace, open, store } = await composed(t);
	const shell = await open('s1');
	store.create(terminal('s1'), workflow('wf-1'));
	apply(workspace, {
		type: 'project.create',
		projectId: 'project-b',
		viewId: workspace.state.viewOrder[0],
		root: '/repo/b',
		name: 'B',
	});
	apply(workspace, { type: 'project.close', projectId: PROJECT });
	shell.exit();
	await settled();
	assert.deepEqual(ids(store), []);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a start keeps the workflows of a tab still open, and of bots on a server that runs none', async (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	const before = new WorkflowStore({ directory });
	before.create(terminal('kept'), workflow('wf-kept'));
	before.create({ kind: 'bot', botId: 'bird' }, workflow('wf-bot'));
	const workspace = workspaceStore();
	openPanel(workspace, 'kept');
	const { store } = await composed(t, { directory, workspace });
	assert.deepEqual(ids(store), ['wf-bot', 'wf-kept']);
	assert.notEqual(store.get('wf-kept').endedAt, null);
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a start deletes the workflows of bots that are gone, and sets a corrupt one aside', (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const before = new WorkflowStore({ directory });
	before.create({ kind: 'bot', botId: 'bird' }, workflow('wf-kept'));
	before.create({ kind: 'bot', botId: 'gone' }, workflow('wf-gone'));
	before.create({ kind: 'bot', botId: 'broken' }, workflow('wf-broken'));
	const folder = (botId) =>
		join(directory, 'owners', `b-${Buffer.from(botId).toString('base64url')}`);
	for (const name of readdirSync(folder('broken')))
		writeFileSync(join(folder('broken'), name), '{');
	const store = new WorkflowStore({ directory });
	store.restore([], { botExists: (botId) => botId === 'bird' });
	assert.deepEqual(ids(store), ['wf-kept']);
	assert.equal(readdirSync(join(directory, 'owners')).includes(
		`b-${Buffer.from('gone').toString('base64url')}`,
	), false);
	const left = readdirSync(folder('broken'));
	assert.ok(left.length > 0, 'the corrupt copy is kept');
	assert.equal(left.includes(workflowFileName('wf-broken')), false, 'out of the way');
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a file that cannot be deleted stops neither the bot nor its other workflows', (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const bird = { kind: 'bot', botId: 'bird' };
	const store = new WorkflowStore({ directory });
	store.create(bird, workflow('wf-stuck'));
	store.create(bird, workflow('wf-free'));
	const folder = join(
		directory,
		'owners',
		`b-${Buffer.from('bird').toString('base64url')}`,
	);
	const stuck = workflowFileName('wf-stuck');
	const stored = readFileSync(join(folder, stuck));
	// A folder in the file's place cannot be deleted as a file.
	rmSync(join(folder, stuck));
	mkdirSync(join(folder, stuck));
	assert.throws(() => store.remove('wf-stuck'), { code: 'write_failed' });
	assert.ok(store.get('wf-stuck'), 'a refused delete keeps it');
	store.removeBot('bird');
	assert.deepEqual(ids(store), []);
	assert.deepEqual(readdirSync(folder), [stuck]);
	// The next start finds no bot for it.
	rmSync(join(folder, stuck), { recursive: true });
	writeFileSync(join(folder, stuck), stored);
	const next = new WorkflowStore({ directory });
	next.restore([], { botExists: () => false });
	assert.deepEqual(ids(next), []);
	assert.deepEqual(readdirSync(join(directory, 'owners')), []);
});

// @covers terminal-workflows: A terminal's workflow is open while its session is
test('an unreadable workflow of an open tab ended when it was last written, however often the server starts', (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	new WorkflowStore({ directory }).create(terminal('s1'), workflow('wf-1'));
	const folder = join(
		directory,
		'owners',
		`t-${Buffer.from('s1').toString('base64url')}`,
	);
	for (const name of readdirSync(folder)) {
		writeFileSync(join(folder, name), '{');
		utimesSync(join(folder, name), 1_000, 1_000);
	}
	for (let start = 0; start < 2; start += 1) {
		const store = new WorkflowStore({ directory });
		store.restore([], { terminalExists: () => true });
		const view = store.get('wf-1');
		assert.deepEqual([view.state, view.endedAt], ['unrestorable', 1_000_000]);
	}
});

// @covers workflow-owners: A workflow is deleted with its owner
test('a start sets aside a file that is not what its path says, and leaves one it cannot read', (t) => {
	const directory = mkdtempSync(join(tmpdir(), 'workflow-owners-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const gone = { kind: 'bot', botId: 'gone' };
	const before = new WorkflowStore({ directory });
	before.create(gone, workflow('wf-real'));
	before.create(gone, workflow('wf-unread'));
	const folder = join(directory, 'owners', `b-${Buffer.from('gone').toString('base64url')}`);
	const [real, unread, wrong] = ['wf-real', 'wf-unread', 'wf-wrong'].map(workflowFileName);
	const stored = readFileSync(join(folder, real));
	writeFileSync(join(folder, wrong), stored);
	// A folder in the file's place fails the read, as a disk error would.
	rmSync(join(folder, unread));
	mkdirSync(join(folder, unread));
	const store = new WorkflowStore({ directory });
	store.restore([], { botExists: () => false });
	assert.deepEqual(ids(store), []);
	const left = readdirSync(folder);
	assert.equal(left.includes(real), false, 'deleted');
	assert.equal(left.includes(unread), true, 'left where it is');
	assert.equal(left.includes(wrong), false, 'out of the way');
	const aside = left.filter((name) => name !== unread);
	assert.equal(aside.length, 1);
	assert.deepEqual(readFileSync(join(folder, aside[0])), stored);
});
