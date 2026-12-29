import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	FileViewerClient,
	TerminayClient,
	TerminayClientFacade,
	TerminayGitClient,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// A restored project's files stay reachable after the server restarts: the
// standalone server binds every restored project's root before the restore,
// as creating the project did (server-owned-workspace-state, "Restoring a
// non-empty repository"). Each test restarts the server on one data root;
// whether a session holder is used is the CLI's own choice, and nothing here
// depends on it.

async function startServer(t, root) {
	await withoutServerDesktop(join(root, 'data'));
	// Stopping keeps the root, so the next server restores from the same data;
	// the helper removes it, and ends any server still running, after the test.
	const { child, ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'restored-files-test',
			root,
			projectRoot: join(root, 'default'),
		}),
	});
	try {
		assert.equal(ready.ready, true);
		const token = new URLSearchParams(
			new URL(ready.pairing.pairingUrl).hash.slice(1),
		).get('pairingToken');
		assert.ok(token);
		const client = new TerminayClient({
			transport: new WebSocketByteTransport({
				origin: ready.protocolEndpoint,
				authToken: token,
				WebSocket,
			}),
			clientId: 'restored-files-test',
			// A project created without a root then awaits its start choice.
			capabilities: ['project-start-choice.v1'],
			reconnect: false,
		});
		await client.connect();
		const facade = new TerminayClientFacade(client);
		return {
			child,
			stop,
			client,
			facade,
			files: new FileViewerClient(facade),
			git: new TerminayGitClient(facade),
		};
	} catch (error) {
		await stop();
		throw error;
	}
}

async function stopServer(server) {
	if (server === undefined) return;
	await server.client.close().catch(() => undefined);
	await server.stop();
}

async function restart(t, server, root) {
	await stopServer(server);
	return startServer(t, root);
}

/** Without a root the server holds the project awaiting its start choice. */
async function createProject(facade, projectId, root) {
	const snapshot = await facade.query('workspace.snapshot');
	const viewId = snapshot.viewOrder[0];
	assert.ok(viewId, 'the workspace has a view');
	await facade.command('workspace.command', {
		command: {
			type: 'project.create',
			projectId,
			viewId,
			...(root === undefined ? {} : { root }),
			name: projectId,
		},
	});
}

function terminalPanelsIn(snapshot, projectId) {
	return Object.values(snapshot.panels ?? {}).filter(
		(panel) => panel.type === 'terminal' && panel.projectId === projectId,
	).length;
}

function names(page) {
	return page.entries.map((entry) => entry.name);
}

test('a restored project keeps its file and Git access after a standalone restart', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-restored-files-'));
	let server;
	try {
		await mkdir(join(root, 'default'));
		const projectRoot = join(root, 'kept');
		await mkdir(projectRoot);
		await writeFile(join(projectRoot, 'marker.txt'), 'kept\n');

		server = await startServer(t, root);
		await createProject(server.facade, 'project-kept', projectRoot);
		assert.ok(
			names(await server.files.listFolder('.', 'project-kept')).includes(
				'marker.txt',
			),
		);

		server = await restart(t, server, root);
		const snapshot = await server.facade.query('workspace.snapshot');
		assert.ok(snapshot.projects['project-kept'], 'the project is restored');
		assert.ok(
			names(await server.files.listFolder('.', 'project-kept')).includes(
				'marker.txt',
			),
			'the restored project lists its folder',
		);
		const content = await server.files.readContentText(
			'marker.txt',
			0,
			64,
			'project-kept',
		);
		assert.equal(content.text, 'kept\n');
		await server.git.list({ projectId: 'project-kept' });
	} finally {
		await stopServer(server);
		await rm(root, { recursive: true, force: true });
	}
});

test('a restored project whose root is gone stays refused until repaired, without stopping the restart', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-restored-missing-'));
	let server;
	try {
		await mkdir(join(root, 'default'));
		const keptRoot = join(root, 'kept');
		const goneRoot = join(root, 'gone');
		const repairedRoot = join(root, 'repaired');
		await mkdir(keptRoot);
		await mkdir(goneRoot);

		server = await startServer(t, root);
		await createProject(server.facade, 'project-kept', keptRoot);
		await createProject(server.facade, 'project-gone', goneRoot);
		await rm(goneRoot, { recursive: true, force: true });

		server = await restart(t, server, root);
		const snapshot = await server.facade.query('workspace.snapshot');
		assert.ok(
			snapshot.projects['project-gone'],
			'the project stays represented',
		);
		assert.equal(
			terminalPanelsIn(snapshot, 'project-gone'),
			0,
			'a project with a missing root gets no replacement terminal',
		);
		await assert.rejects(
			server.files.listFolder('.', 'project-gone'),
			'a project with a missing root holds no file authority',
		);
		await server.files.listFolder('.', 'project-kept');

		await mkdir(repairedRoot);
		await writeFile(join(repairedRoot, 'fixed.txt'), 'fixed\n');
		await server.facade.command('project.root.update', {
			projectId: 'project-gone',
			root: repairedRoot,
		});
		assert.ok(
			names(await server.files.listFolder('.', 'project-gone')).includes(
				'fixed.txt',
			),
			'repairing the root restores access',
		);
	} finally {
		await stopServer(server);
		await rm(root, { recursive: true, force: true });
	}
});

// @covers file-viewer: Performant text engine behaviour
test('indexed text queries follow a standalone project root change', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-text-root-update-'));
	removeRootAfter(t, root);
	const previousRoot = join(root, 'previous');
	const currentRoot = join(root, 'current');
	await mkdir(join(root, 'default'));
	await mkdir(previousRoot);
	await mkdir(currentRoot);
	await writeFile(join(previousRoot, 'shared.txt'), 'old root\n'.repeat(120_000));
	await writeFile(join(previousRoot, 'old.txt'), 'old only\n');
	await writeFile(join(currentRoot, 'shared.txt'), 'new root\nsecond line\n');
	await writeFile(join(currentRoot, 'new.txt'), 'new only\n');

	const server = await startServer(t, root);
	const { facade, files } = server;
	const projectId = 'project-text-root-update';
	try {
		await createProject(facade, projectId, previousRoot);
		const first = await files.getServerTextMetadata('shared.txt', projectId);
		const next = await files.getServerTextMetadata('shared.txt', projectId);
		assert.equal(first.isComplete, false);
		assert.ok(next.indexedByteLength > first.indexedByteLength);
		const previous = await files.readServerTextLines('shared.txt', 0, 1, projectId);
		assert.equal(previous.lines[0].text, 'old root');

		await facade.command('project.root.update', { projectId, root: currentRoot });

		const metadata = await files.getServerTextMetadata('shared.txt', projectId);
		assert.equal(metadata.lineCount, 3);
		assert.equal(metadata.isComplete, true);
		const current = await files.readServerTextLines('shared.txt', 0, 2, projectId);
		assert.deepEqual(current.lines.map((line) => line.text), ['new root', 'second line']);
		const newFile = await files.readServerTextLines('new.txt', 0, 1, projectId);
		assert.equal(newFile.lines[0].text, 'new only');
		await assert.rejects(
			files.getServerTextMetadata('old.txt', projectId),
			(error) => error.cause?.code === 'not_found',
		);
	} finally {
		await stopServer(server);
	}
});

test('a restored project awaiting its start choice survives a standalone restart', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-restored-start-'));
	let server;
	try {
		await mkdir(join(root, 'default'));
		server = await startServer(t, root);
		await createProject(server.facade, 'project-waiting');
		assert.equal(
			(await server.facade.query('workspace.snapshot')).projects[
				'project-waiting'
			]?.start,
			'awaiting-choice',
		);

		server = await restart(t, server, root);
		const project = (await server.facade.query('workspace.snapshot')).projects[
			'project-waiting'
		];
		assert.ok(project, 'the project is restored');
		assert.equal(project.start, 'awaiting-choice');
		assert.equal(project.rootOrigin, 'none');
	} finally {
		await stopServer(server);
		await rm(root, { recursive: true, force: true });
	}
});
