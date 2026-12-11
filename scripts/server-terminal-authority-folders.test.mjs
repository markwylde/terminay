import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { MessageChannel } from 'node:worker_threads';
import {
	FileObservationClient,
	TerminayClient,
	TerminayClientFacade,
	WorkspaceClient,
} from '@terminay/client-core';
import { build } from 'esbuild';

/**
 * The embedded server's folder wiring, driven the way a renderer drives it:
 * over a framed port, against a real repository with real worktrees.
 */

const {
	ServerPortTransport,
	ServerScopedMessagePort,
	ServerTerminalAuthority,
	TerminalService,
} = await importAuthority();

const run = promisify(execFile);

async function git(cwd, ...args) {
	await run(
		'git',
		[
			'-c',
			'user.name=Terminay Test',
			'-c',
			'user.email=test@terminay.invalid',
			'-c',
			'commit.gpgsign=false',
			...args,
		],
		{ cwd },
	);
}

/** A repository with one commit, and a sibling directory for its worktrees. */
async function repository(t) {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-desktop-folders-')),
	);
	t.after(() => rm(base, { recursive: true, force: true }));
	const root = join(base, 'main');
	await mkdir(root);
	await git(root, 'init', '-b', 'main');
	await writeFile(join(root, 'README.md'), '# Main checkout\n');
	await git(root, 'add', '.');
	await git(root, 'commit', '-m', 'initial');
	return {
		base,
		root,
		async addWorktree(name) {
			const path = join(base, name);
			await git(root, 'worktree', 'add', '-b', name, path);
			return path;
		},
	};
}

function createPtyFactory() {
	const processes = [];
	return {
		processes,
		spawn(options) {
			const process = {
				pid: 7_000 + processes.length,
				options,
				write() {},
				resize() {},
				kill() {},
				onData: () => () => {},
				onExit: () => () => {},
			};
			processes.push(process);
			return process;
		},
	};
}

function systemShellProfiles() {
	const definition = {
		id: 'system',
		name: 'System default',
		target: { kind: 'system' },
		args: [],
		startupMode: 'login',
		environment: {},
	};
	const profile = {
		...definition,
		kind: 'system',
		readOnly: true,
		source: 'system',
		availability: { available: true },
		projectReferences: [],
		environmentEntryCount: 0,
		hasEnvironmentOverlay: false,
	};
	return {
		async catalogue() {
			return {
				settingsRevision: 1,
				defaultProfileId: 'system',
				cwdPolicy: 'current',
				entries: [profile],
			};
		},
		async resolveProfile(_id, catalogue) {
			return {
				profile,
				definition,
				settingsRevision: catalogue.settingsRevision,
				target: { kind: 'executable', executable: '/bin/zsh' },
			};
		},
	};
}

/** An embedded server with one connected renderer. */
async function embeddedServer(t, serverId, options = {}) {
	const pty = createPtyFactory();
	const authority = new ServerTerminalAuthority({
		serverId,
		terminalService: new TerminalService({ serverId, ptyFactory: pty }),
		...options,
	});
	const channel = new MessageChannel();
	let serverMessage;
	let serverMessageError;
	channel.port1.on('message', (data) => serverMessage?.({ data }));
	channel.port1.on('messageerror', () => serverMessageError?.());
	authority.acceptRendererPort({
		get onmessage() {
			return serverMessage;
		},
		set onmessage(listener) {
			serverMessage = listener;
		},
		get onmessageerror() {
			return serverMessageError;
		},
		set onmessageerror(listener) {
			serverMessageError = listener;
		},
		postMessage: (data) => channel.port1.postMessage(data),
		start: () => channel.port1.start(),
		close: () => channel.port1.close(),
	});
	const protocol = new TerminayClient({
		clientId: `embedded-renderer-${serverId}`,
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace', 'git'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, serverId),
		),
	});
	t.after(async () => {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
	});
	await authority.initializeWorkspace();
	await protocol.connect();
	const facade = new TerminayClientFacade(protocol);
	const workspace = new WorkspaceClient(protocol);
	const viewId = (await workspace.snapshot()).viewOrder[0];
	return {
		authority,
		pty,
		protocol,
		facade,
		workspace,
		createProject: (projectId, root) =>
			workspace.createProject({ projectId, viewId, root }),
	};
}

const linkedFolders = (authority, projectId) =>
	(authority.workspace.state.projects[projectId]?.folderIds ?? [])
		.map((folderId) => authority.workspace.state.folders[folderId])
		.filter((folder) => folder.kind === 'linked');

/** Wait for something the server does to its workspace on its own, after an
 * event: `read` is asked now and again on every workspace commit, and the
 * first value it gives is the answer. */
function whenWorkspace(authority, read, timeoutMs = 20_000) {
	return new Promise((resolve, reject) => {
		let found = false;
		// A server that cannot watch (EMFILE on a crowded host) never commits
		// the change; fail with that rather than holding the run open.
		const timer = setTimeout(() => {
			found = true;
			stop?.();
			reject(new Error(`the workspace did not change within ${timeoutMs} ms`));
		}, timeoutMs);
		const check = () => {
			const value = read();
			if (found || value === undefined || value === false || value === null)
				return;
			found = true;
			clearTimeout(timer);
			stop?.();
			resolve(value);
		};
		const stop = authority.workspace.subscribe(check);
		check();
	});
}

const folderFor = (authority, projectId, path) =>
	whenWorkspace(authority, () =>
		linkedFolders(authority, projectId).find(
			(folder) => folder.worktree.path === path,
		),
	);

const listedNames = async (facade, payload) =>
	(await facade.query('files.list', { path: '.', ...payload })).entries
		.map((entry) => entry.name)
		.sort();

test('a bound project gets one linked folder per worktree, and loses it when the worktree goes', async (t) => {
	const repo = await repository(t);
	const existing = await repo.addWorktree('existing');
	const { authority, createProject } = await embeddedServer(
		t,
		'folders-reconcile',
	);
	await createProject('repo', repo.root);

	// Binding the project reconciles it: the worktree that was already there.
	const first = await folderFor(authority, 'repo', existing);
	assert.equal(first.projectId, 'repo');
	assert.equal(first.name, 'existing');
	assert.equal(linkedFolders(authority, 'repo').length, 1);

	// A worktree added behind Terminay's back arrives through the Git
	// service's own registry watch.
	const later = await repo.addWorktree('later');
	await folderFor(authority, 'repo', later);
	assert.equal(linkedFolders(authority, 'repo').length, 2);

	// Let the passes asked for so far finish. The reconciler starts no timer
	// of its own, so from here only the Git service reporting a change can run
	// the pass that removes the folder.
	await authority.folders.reconciler.reconcile('repo');
	await git(repo.root, 'worktree', 'remove', '--force', later);
	await whenWorkspace(
		authority,
		() => linkedFolders(authority, 'repo').length === 1,
	);
	assert.deepEqual(
		linkedFolders(authority, 'repo').map((folder) => folder.worktree.path),
		[existing],
	);
});

test('a project outside any repository keeps only its General folder', async (t) => {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-desktop-folders-plain-')),
	);
	t.after(() => rm(root, { recursive: true, force: true }));
	const { authority, createProject } = await embeddedServer(
		t,
		'folders-no-repository',
	);
	await createProject('plain', root);
	await authority.folders.reconciler.reconcile('plain');
	assert.equal(authority.workspace.state.projects.plain.folderIds.length, 1);
});

test('a folder is revealed by id: General and a plain folder outside a repository, and a linked folder at its worktree', async (t) => {
	const plainRoot = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-desktop-folders-reveal-')),
	);
	t.after(() => rm(plainRoot, { recursive: true, force: true }));
	const repo = await repository(t);
	const feature = await repo.addWorktree('feature');
	const revealed = [];
	const { authority, facade, workspace, createProject } = await embeddedServer(
		t,
		'folders-reveal',
		{ revealPathOnHost: (path) => void revealed.push(path) },
	);
	await createProject('notes', plainRoot);
	await createProject('repo', repo.root);
	const general = (projectId) =>
		authority.workspace.state.projects[projectId].folderIds[0];

	// The listing tells a client at the host that it may ask, repository or not.
	assert.equal(
		(await facade.query('git.worktrees.list', { projectId: 'notes' }))
			.folderRevealAvailable,
		true,
	);

	await workspace.createFolder({ projectId: 'notes', name: 'Servers' });
	const plain = authority.workspace.state.projects.notes.folderIds
		.map((folderId) => authority.workspace.state.folders[folderId])
		.find((folder) => folder.kind === 'plain');
	const linked = await folderFor(authority, 'repo', feature);
	const reveal = (projectId, folderId, extra = {}) =>
		facade.command('git.folder.reveal', { projectId, folderId, ...extra });

	assert.deepEqual(await reveal('notes', general('notes')), { revealed: true });
	assert.deepEqual(await reveal('notes', plain.id), { revealed: true });
	assert.deepEqual(await reveal('repo', general('repo')), { revealed: true });
	// A path sent with the request decides nothing.
	assert.deepEqual(await reveal('repo', linked.id, { path: '/etc' }), {
		revealed: true,
	});
	assert.deepEqual(revealed, [plainRoot, plainRoot, repo.root, feature]);

	// A folder of another project is refused before anything is shown.
	await assert.rejects(reveal('notes', linked.id));
	await assert.rejects(reveal('repo', 'no-such-folder'));
	assert.equal(revealed.length, 4);
});

/** The terminal folder-size event for a job, or `timeout`. */
async function folderSizeOutcome(observation, handle, timeoutMs = 10_000) {
	let unsubscribe;
	let timer;
	let settled = false;
	try {
		return await new Promise((resolve, reject) => {
			timer = setTimeout(() => resolve({ phase: 'timeout' }), timeoutMs);
			observation
				.subscribeFolderSize(handle, (event) => {
					if (event.phase !== 'progress') resolve(event);
				})
				.then((stop) => {
					// A replayed terminal event can settle the outcome before the
					// subscription resolves; end it either way.
					if (settled) stop();
					else unsubscribe = stop;
				}, reject);
		});
	} finally {
		settled = true;
		clearTimeout(timer);
		unsubscribe?.();
	}
}

test('folder size and watch in a linked folder never leave that folder’s root (#1019)', async (t) => {
	const repo = await repository(t);
	const worktree = await repo.addWorktree('escape');
	const outside = await mkdtemp(join(tmpdir(), 'terminay-desktop-folders-outside-'));
	t.after(() => rm(outside, { recursive: true, force: true }));
	await writeFile(join(outside, 'secret.txt'), 'outside the folder\n');
	await symlink(outside, join(worktree, 'link'), 'dir');
	await writeFile(join(worktree, 'inside.txt'), '1234');
	const { authority, facade, createProject } = await embeddedServer(
		t,
		'folders-observation-containment',
	);
	await createProject('repo', repo.root);
	const folder = await folderFor(authority, 'repo', worktree);
	const observation = new FileObservationClient(facade).forFolder(folder.id);
	const size = async (resource) =>
		folderSizeOutcome(
			observation,
			await observation.startFolderSize('repo', resource),
		);

	assert.equal((await size('link')).phase, 'failed');
	const watch = await observation.startWatch('repo', 'link');
	await writeFile(join(outside, 'changed-outside.txt'), 'x');
	const events = [];
	for (let attempt = 0; attempt < 20; attempt += 1) {
		await new Promise((resolve) => setTimeout(resolve, 50));
		events.push(...(await observation.readWatch(watch)).events);
		if (events.some((event) => event.kind === 'unavailable')) break;
	}
	assert.deepEqual(
		events.map((event) => event.kind),
		['unavailable'],
		'a watch on an escaping symlink in a linked folder observes nothing',
	);
	const inside = await size('inside.txt');
	assert.deepEqual(
		{ phase: inside.phase, bytes: inside.bytes, files: inside.files },
		{ phase: 'completed', bytes: 4, files: 1 },
	);
});

test('file operations naming a folder run in that folder’s worktree', async (t) => {
	const repo = await repository(t);
	const worktree = await repo.addWorktree('feature');
	await writeFile(join(worktree, 'feature.ts'), 'export const feature = 1;\n');
	const { authority, protocol, facade, createProject } = await embeddedServer(
		t,
		'folders-files',
	);
	await createProject('repo', repo.root);
	const folder = await folderFor(authority, 'repo', worktree);
	const general = authority.workspace.state.projects.repo.folderIds[0];
	const inFolder = { projectId: 'repo', folderId: folder.id };

	// Catalog.
	assert.deepEqual(await listedNames(facade, inFolder), [
		'README.md',
		'feature.ts',
	]);
	assert.deepEqual(await listedNames(facade, { projectId: 'repo' }), [
		'README.md',
	]);
	// General is the project's own context, not a second set of services.
	assert.deepEqual(
		await listedNames(facade, { projectId: 'repo', folderId: general }),
		['README.md'],
	);
	assert.equal(authority.folders.catalog.size, 1);
	assert.equal(
		await authority.folders.catalog.resolve('repo', general),
		authority.fileCatalogProjects.get('repo'),
	);

	// Content.
	const range = { path: 'feature.ts', offset: 0, length: 1024 };
	const text = await facade.query('files.content-text', {
		...inFolder,
		...range,
	});
	assert.equal(text.text, 'export const feature = 1;\n');
	await assert.rejects(
		facade.query('files.content-text', { projectId: 'repo', ...range }),
	);

	// Editing sessions.
	const opened = await facade.query('files.open', {
		...inFolder,
		path: 'feature.ts',
	});
	assert.equal(opened.folderId, folder.id);
	await assert.rejects(
		facade.query('files.open', { projectId: 'repo', path: 'feature.ts' }),
	);

	// Observation: a watch on the folder sees a change in the worktree.
	const watch = await facade.command('files.watch.start', {
		...inFolder,
		resource: '',
	});
	assert.equal(watch.folderId, folder.id);
	// The server announces each watch event, and the read then holds it.
	const announcements = await protocol.subscribe('files.watch');
	const announced = new Promise((resolve) => {
		const stop = announcements.onEvent(({ payload }) => {
			if (payload?.subscriptionId !== watch.subscriptionId) return;
			stop();
			resolve(payload);
		});
	});
	await writeFile(join(worktree, 'watched.ts'), 'export {};\n');
	assert.equal((await announced).folderId, folder.id);
	const { events } = await facade.query('files.watch.read', {
		subscriptionId: watch.subscriptionId,
	});
	assert.ok(events.length > 0, 'the announced event is there to read');
	assert.equal(events[0].folderId, folder.id);
	await announcements.unsubscribe();
	await facade.command('files.watch.stop', {
		subscriptionId: watch.subscriptionId,
	});

	// A folder of another project, or one that does not exist, is refused.
	await assert.rejects(
		listedNames(facade, { projectId: 'repo', folderId: 'folder:missing' }),
	);
});

test('a diff and a revision check naming a folder read that folder’s worktree', async (t) => {
	const repo = await repository(t);
	const worktree = await repo.addWorktree('feature');
	// The same tracked file, changed only in the worktree.
	await writeFile(join(worktree, 'README.md'), '# Changed in the worktree\n');
	const { authority, facade, createProject } = await embeddedServer(
		t,
		'folders-diff',
	);
	await createProject('repo', repo.root);
	const folder = await folderFor(authority, 'repo', worktree);
	const inFolder = { projectId: 'repo', folderId: folder.id };
	/** The diff answer is JSON carried in the response body. */
	const diffOf = async (payload) => {
		const answer = await facade.queryWithBody('file.get-git-diff', payload);
		const body = answer?.body ?? answer?.bytes;
		return body === undefined
			? answer
			: JSON.parse(new TextDecoder().decode(body));
	};

	const inWorktree = await diffOf({ ...inFolder, path: 'README.md' });
	assert.equal(inWorktree.hasDiff, true);
	assert.equal(inWorktree.repoRoot, worktree);
	assert.equal(inWorktree.path, join(worktree, 'README.md'));
	// Without the folder the same relative path is the main checkout's file,
	// which has not changed.
	const inProject = await diffOf({ projectId: 'repo', path: 'README.md' });
	assert.equal(inProject.hasDiff, false);
	assert.equal(inProject.repoRoot, repo.root);

	const folderRevision = await facade.query('file.mutation-revision', {
		...inFolder,
		path: 'README.md',
	});
	const projectRevision = await facade.query('file.mutation-revision', {
		projectId: 'repo',
		path: 'README.md',
	});
	assert.notEqual(folderRevision.ino, projectRevision.ino);
	assert.equal(folderRevision.size, '# Changed in the worktree\n'.length);

	// A path outside the folder's worktree, and an unknown folder, are refused.
	await assert.rejects(
		diffOf({ ...inFolder, path: join(repo.root, 'README.md') }),
	);
	await assert.rejects(
		facade.query('file.mutation-revision', {
			projectId: 'repo',
			folderId: 'folder:missing',
			path: 'README.md',
		}),
	);
});

test('folder services are dropped when the folder goes and when the project is closed', async (t) => {
	const repo = await repository(t);
	const kept = await repo.addWorktree('kept');
	const dropped = await repo.addWorktree('dropped');
	const { authority, facade, workspace, createProject } = await embeddedServer(
		t,
		'folders-release',
	);
	await createProject('repo', repo.root);
	const keptFolder = await folderFor(authority, 'repo', kept);
	const droppedFolder = await folderFor(authority, 'repo', dropped);
	for (const folder of [keptFolder, droppedFolder])
		await listedNames(facade, { projectId: 'repo', folderId: folder.id });
	assert.equal(authority.folders.catalog.size, 2);

	await git(repo.root, 'worktree', 'remove', '--force', dropped);
	await whenWorkspace(
		authority,
		() => authority.workspace.state.folders[droppedFolder.id] === undefined,
	);
	// The workspace change that deleted the folder pruned its services.
	assert.equal(authority.folders.catalog.size, 1);
	await assert.rejects(
		listedNames(facade, { projectId: 'repo', folderId: droppedFolder.id }),
	);

	await workspace.closeProject('repo');
	for (const cache of ['catalog', 'content', 'session', 'observation'])
		assert.equal(
			authority.folders[cache].size,
			0,
			`${cache} still holds a folder`,
		);
});

test('a worktree renamed through Terminay keeps its folder', async (t) => {
	const repo = await repository(t);
	const before = await repo.addWorktree('before');
	const server = await embeddedServer(t, 'folders-move');
	const { authority, createProject } = server;
	await createProject('repo', repo.root);
	const folder = await folderFor(authority, 'repo', before);

	const listing = await authority.git.worktrees('repo');
	const worktree = listing.worktrees.find(
		(candidate) => candidate.path === before,
	);
	const moved = await server.facade.command('git.worktree.move', {
		projectId: 'repo',
		repositoryId: worktree.repositoryId,
		worktreeId: worktree.id,
		name: 'after',
	});
	assert.equal(moved.applied, true);
	const after = join(repo.base, 'after');

	// The same folder, pointing at the new path, both right away and once the
	// passes the move held back have run.
	assert.equal(
		authority.workspace.state.folders[folder.id]?.worktree.path,
		after,
	);
	await authority.folders.reconciler.reconcile('repo');
	assert.deepEqual(
		linkedFolders(authority, 'repo').map((candidate) => [
			candidate.id,
			candidate.worktree.path,
		]),
		[[folder.id, after]],
	);
});

test('a terminal created in a folder starts in its worktree and its panel joins the folder', async (t) => {
	const repo = await repository(t);
	const worktree = await repo.addWorktree('agent');
	const { authority, pty, createProject } = await embeddedServer(
		t,
		'folders-terminal',
		{ shellProfiles: systemShellProfiles() },
	);
	await createProject('repo', repo.root);
	const folder = await folderFor(authority, 'repo', worktree);
	const panelOf = (session) =>
		Object.values(authority.workspace.state.panels).find(
			(panel) => panel.sessionId === session.id,
		);

	const inFolder = await authority.create({
		projectId: 'repo',
		folderId: folder.id,
		cols: 80,
		rows: 24,
	});
	assert.equal(pty.processes.at(-1).options.cwd, worktree);
	assert.equal(panelOf(inFolder).folderId, folder.id);

	// What an MCP open or split passes: the calling terminal's panel and the
	// folder that panel is in.
	const beside = await authority.create({
		projectId: 'repo',
		activePanelId: panelOf(inFolder).id,
		folderId: panelOf(inFolder).folderId,
		cols: 80,
		rows: 24,
	});
	assert.equal(pty.processes.at(-1).options.cwd, worktree);
	assert.equal(panelOf(beside).folderId, folder.id);

	// Without a folder a terminal is created in General, at the project root.
	const general = await authority.create({
		projectId: 'repo',
		cols: 80,
		rows: 24,
	});
	assert.equal(pty.processes.at(-1).options.cwd, repo.root);
	assert.equal(
		panelOf(general).folderId,
		authority.workspace.state.projects.repo.folderIds[0],
	);

	await assert.rejects(
		authority.create({
			projectId: 'repo',
			folderId: 'folder:missing',
			cols: 80,
			rows: 24,
		}),
	);
});

test('MCP open and split create the terminal in the folder of the terminal they act for', async () => {
	// The tools live in the MCP host every server composes (ADR-0108); each
	// host opens the terminal its own way and must honour the folder.
	const host = await readFile(
		new URL('../apps/terminay-server/src/mcp/host.ts', import.meta.url),
		'utf8',
	);
	const main = await readFile(
		new URL('../electron/main.ts', import.meta.url),
		'utf8',
	);
	const standalone = await readFile(
		new URL('../apps/terminay-server/src/mcp/openTerminal.ts', import.meta.url),
		'utf8',
	);
	assert.match(
		host,
		/openTerminal: async[\s\S]*?const callerPanel =\s*projectId === context\.projectId\s*\? mcpPanelFor\(context\.terminalSessionId, context\.projectId\)\s*: undefined;[\s\S]*?options\.openTerminal\(\s*projectId,\s*params\.cwd,\s*undefined,\s*callerPanel\?\.id,\s*callerPanel\?\.folderId,\s*params\.shellProfile,\s*\)/u,
	);
	assert.match(
		host,
		/splitTerminal: async[\s\S]*?const targetPanel = mcpPanelFor\(target\.id, target\.projectId\);[\s\S]*?options\.openTerminal\(\s*target\.projectId,\s*undefined,\s*undefined,\s*targetPanel\?\.id,\s*targetPanel\?\.folderId,\s*\)/u,
	);
	assert.match(main, /openTerminal: createServerOwnedTerminalSession,/u);
	assert.match(
		main,
		/async function createServerOwnedTerminalSession\([\s\S]*?folderId\?: string,[\s\S]*?\.\.\.\(folderId === undefined \? \{\} : \{ folderId \}\),/u,
	);
	assert.match(
		standalone,
		/\.\.\.\(folder === undefined \? \{\} : \{ folderId: folder \}\),/u,
	);
});

test('the folder wiring adds no timer and no filesystem watcher of its own', async () => {
	const source = await readFile(
		new URL('../electron/serverFolders.ts', import.meta.url),
		'utf8',
	);
	assert.doesNotMatch(source, /setInterval|setTimeout|\bwatch\w*\(/u);
});

test('a file resolves against the project the request names, not by root order', async (t) => {
	const base = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-desktop-nested-projects-')),
	);
	t.after(() => rm(base, { recursive: true, force: true }));
	const inner = join(base, 'inner');
	const stray = join(base, 'stray');
	await mkdir(inner, { recursive: true });
	await mkdir(stray, { recursive: true });
	await writeFile(join(base, 'outer-file.ts'), 'export const outer = 1;\n');
	await writeFile(join(stray, 'none.ts'), 'nothing\n');
	await git(inner, 'init', '-b', 'main');
	await writeFile(join(inner, 'file.ts'), 'export const inner = 1;\n');
	await git(inner, 'add', '.');
	await git(inner, 'commit', '-m', 'initial');
	// A privileged sparse writer the authority calls only after it has bound the
	// path to an open project's root.
	const saved = [];
	const { facade, createProject } = await embeddedServer(
		t,
		'nested-project-scope',
		{ saveSparseFile: async (request) => void saved.push(request) },
	);
	// The enclosing project is created first, so a first-match resolver picks it
	// for anything under `inner` and rejects the inner project's own files.
	await createProject('outer', base);
	await createProject('inner', inner);

	const diffOf = async (payload) => {
		const answer = await facade.queryWithBody('file.get-git-diff', payload);
		const body = answer?.body ?? answer?.bytes;
		return body === undefined
			? answer
			: JSON.parse(new TextDecoder().decode(body));
	};
	const save = (projectId, path, projectRoot) =>
		facade.command('file.save-sparse', {
			...(projectId === undefined ? {} : { projectId }),
			path,
			projectRoot,
		});

	// The nested project resolves and saves its own file.
	const inInner = await diffOf({ projectId: 'inner', path: 'file.ts' });
	assert.equal(inInner.repoRoot, inner);
	assert.equal(inInner.path, join(inner, 'file.ts'));
	assert.equal(inInner.relativePath, 'file.ts');
	await save('inner', join(inner, 'file.ts'), inner);

	// The enclosing project still resolves and saves the same file within its
	// own scope: matching is against the named project, never another root.
	const inOuter = await diffOf({
		projectId: 'outer',
		path: join('inner', 'file.ts'),
	});
	assert.equal(inOuter.repoRoot, base);
	assert.equal(inOuter.relativePath, join('inner', 'file.ts'));
	await save('outer', join(inner, 'file.ts'), base);

	// A path outside the named project, a save naming a root other than its
	// project's, and a save that names no project all fail closed.
	await assert.rejects(
		diffOf({ projectId: 'inner', path: join(base, 'outer-file.ts') }),
	);
	await assert.rejects(save('inner', join(base, 'outer-file.ts'), inner));
	await assert.rejects(save('inner', join(inner, 'file.ts'), stray));
	await assert.rejects(save('outer', join(inner, 'file.ts'), inner));
	await assert.rejects(save(undefined, join(inner, 'file.ts'), inner));
	// A path under no open project is refused.
	await assert.rejects(save('inner', join(stray, 'none.ts'), stray));
	assert.equal(saved.length, 2);
});

test('a project whose root is "/" resolves a file beneath it', async (t) => {
	const directory = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-desktop-root-project-')),
	);
	t.after(() => rm(directory, { recursive: true, force: true }));
	const file = join(directory, 'file.txt');
	await writeFile(file, 'x\n');
	const canonical = await realpath(file);
	const { facade, createProject } = await embeddedServer(
		t,
		'filesystem-root-project',
	);
	await createProject('root', '/');
	const answer = await facade.queryWithBody('file.get-git-diff', {
		projectId: 'root',
		path: canonical,
	});
	const body = answer?.body ?? answer?.bytes;
	const diff =
		body === undefined ? answer : JSON.parse(new TextDecoder().decode(body));
	assert.equal(diff.repoRoot, '/');
	assert.equal(diff.path, canonical);
});

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-server-terminal-authority-folders-'),
	);
	const outputPath = join(directory, 'authority.mjs');
	try {
		await build({
			absWorkingDir: process.cwd(),
			bundle: true,
			// Keep package dependencies external: several are CommonJS and must be
			// loaded through Node's ESM-to-CommonJS bridge rather than esbuild's
			// generated dynamic-require shim. Local TypeScript stays bundled.
			format: 'esm',
			packages: 'external',
			outfile: outputPath,
			platform: 'node',
			stdin: {
				contents: [
					`export { ServerTerminalAuthority } from ${JSON.stringify(new URL('../electron/serverTerminalAuthority.ts', import.meta.url).pathname)}`,
					`export { TerminalService } from ${JSON.stringify(new URL('../packages/server-core/src/terminalService/service.ts', import.meta.url).pathname)}`,
					`export { ServerPortTransport, ServerScopedMessagePort } from ${JSON.stringify(new URL('../src/shared/serverPortTransport.ts', import.meta.url).pathname)}`,
				].join('\n'),
				loader: 'ts',
				resolveDir: process.cwd(),
			},
			target: 'node24',
		});
		return await import(outputPath);
	} finally {
		// The module remains loaded after import; the generated file is no longer
		// needed and must not become a worktree artifact.
		await rm(directory, { recursive: true, force: true });
	}
}
