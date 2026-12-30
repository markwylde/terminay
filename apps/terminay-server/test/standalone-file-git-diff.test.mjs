import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
	mkdir,
	mkdtemp,
	readFile,
	realpath,
	rm,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
	FILE_VIEWER_OPERATIONS,
	FileViewerClient,
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
	WorkspaceClient,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// The file viewer's Git diff, mutation revision and sparse save are served by
// the standalone server as by the Desktop-embedded one (issue #1004): a
// standalone server that left them unregistered disabled Diff for every file.

const run = promisify(execFile);

async function git(cwd, ...args) {
	await run('git', args, {
		cwd,
		env: {
			...process.env,
			GIT_AUTHOR_NAME: 'Terminay Test',
			GIT_AUTHOR_EMAIL: 'test@example.invalid',
			GIT_COMMITTER_NAME: 'Terminay Test',
			GIT_COMMITTER_EMAIL: 'test@example.invalid',
		},
	});
}

async function startServer(t, root, projectRoot) {
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'file-git-diff-test',
			root,
			projectRoot,
		}),
	});
	try {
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
			clientId: 'file-git-diff-test',
			reconnect: false,
		});
		await client.connect();
		const facade = new TerminayClientFacade(client);
		return { client, facade, stop, files: new FileViewerClient(facade) };
	} catch (error) {
		await stop();
		throw error;
	}
}

// @covers file-viewer: Server-generated diff contract
test('the standalone server answers file Git diff, mutation revision and sparse save', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-file-git-diff-'));
	let server;
	try {
		const projectRoot = join(root, 'repo');
		await mkdir(projectRoot);
		await git(projectRoot, 'init', '--quiet', '--initial-branch=main');
		await writeFile(join(projectRoot, 'tracked.txt'), 'one\ntwo\nthree\n');
		await git(projectRoot, 'add', 'tracked.txt');
		await git(projectRoot, 'commit', '--quiet', '-m', 'initial');
		await writeFile(join(projectRoot, 'tracked.txt'), 'one\nTWO\nthree\n');
		await writeFile(join(projectRoot, 'new.ts'), 'export const untracked = true;\n');

		server = await startServer(t, root, projectRoot);
		const canonicalRoot = await realpath(projectRoot);

		const diff = await server.files.getGitDiff('tracked.txt', 'default');
		assert.equal(diff.isTracked, true, 'a modified tracked file is tracked');
		assert.equal(diff.hasDiff, true);
		assert.equal(diff.gitAvailable, true);
		assert.equal(diff.relativePath, 'tracked.txt');
		assert.equal(diff.repoRoot, canonicalRoot);
		assert.equal(diff.hunks.length, 1);

		const untracked = await server.files.getGitDiff('new.ts', 'default');
		assert.equal(untracked.gitAvailable, true);
		assert.equal(untracked.isTracked, false);
		assert.equal(untracked.hasDiff, false);
		assert.deepEqual(untracked.hunks, []);

		await assert.rejects(
			server.files.getGitDiff(join(root, 'outside.txt'), 'default'),
			'a path outside the project is refused',
		);

		const revision = await server.files.getMutationRevision(
			'tracked.txt',
			'default',
		);
		assert.equal(revision.size, 14);

		await server.files.saveSparseFile(
			{
				edits: [
					{
						start: 4,
						end: 7,
						dataBase64: Buffer.from('two').toString('base64'),
					},
				],
				expectedIno: revision.ino,
				expectedMtimeMs: revision.mtimeMs,
				expectedSize: revision.size,
				path: join(canonicalRoot, 'tracked.txt'),
				projectRoot: canonicalRoot,
			},
			'default',
		);
		assert.equal(
			await readFile(join(projectRoot, 'tracked.txt'), 'utf8'),
			'one\ntwo\nthree\n',
		);
		// A stale revision, a save that names no project, and a root other than
		// the project's are refused, and the file is left as it was.
		const stale = {
			edits: [
				{ start: 0, end: 3, dataBase64: Buffer.from('ONE').toString('base64') },
			],
			expectedIno: revision.ino,
			expectedMtimeMs: revision.mtimeMs,
			expectedSize: revision.size,
			path: join(canonicalRoot, 'tracked.txt'),
			projectRoot: canonicalRoot,
		};
		const codeOf = (promise) =>
			promise.then(
				() => 'ok',
				(error) => error.code ?? error.cause?.code,
			);
		assert.equal(
			await codeOf(
				server.facade.command('file.save-sparse', {
					...stale,
					projectId: 'default',
				}),
			),
			'conflict',
		);
		assert.equal(
			await codeOf(server.facade.command('file.save-sparse', stale)),
			'validation',
		);
		assert.equal(
			await codeOf(
				server.facade.command('file.save-sparse', {
					...stale,
					projectId: 'default',
					projectRoot: root,
				}),
			),
			'forbidden',
		);
		assert.equal(
			await readFile(join(projectRoot, 'tracked.txt'), 'utf8'),
			'one\ntwo\nthree\n',
		);
		const clean = await server.files.getGitDiff('tracked.txt', 'default');
		assert.equal(clean.isTracked, true);
		assert.equal(clean.hasDiff, false);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
		await rm(root, { recursive: true, force: true });
	}
});

// @covers file-viewer: Server file surface registration
test('the standalone server diffs a linked folder of a subfolder project', {
	timeout: 90000,
}, async (t) => {
	const root = await realpath(
		await mkdtemp(join(tmpdir(), 'terminay-linked-diff-')),
	);
	let server;
	try {
		const repository = join(root, 'repo');
		const projectRoot = join(repository, 'packages', 'app');
		const worktreeRoot = join(root, 'linked');
		const file = 'packages/app/a.txt';
		await mkdir(projectRoot, { recursive: true });
		await git(repository, 'init', '--quiet', '--initial-branch=main');
		await writeFile(join(repository, file), 'base\n');
		await git(repository, 'add', '--', file);
		await git(repository, 'commit', '--quiet', '-m', 'initial');
		await git(repository, 'worktree', 'add', '-b', 'linked', worktreeRoot);
		await writeFile(join(worktreeRoot, file), 'linked change\n');

		server = await startServer(t, root, projectRoot);
		const workspace = new WorkspaceClient(server.client);
		let folder;
		const deadline = Date.now() + 10_000;
		while (Date.now() < deadline && folder === undefined) {
			const snapshot = await workspace.snapshot();
			folder = Object.values(snapshot.folders ?? {}).find(
				(candidate) =>
					candidate.projectId === 'default' &&
					candidate.worktree?.path === worktreeRoot,
			);
			if (folder === undefined) await delay(50);
		}
		assert.ok(folder, 'the linked worktree is presented as a project folder');

		const diff = await server.files
			.forFolder(folder.id)
			.getGitDiff(file, 'default');
		assert.equal(diff.isTracked, true);
		assert.equal(
			diff.hasDiff,
			true,
			'the modified linked-folder file has a diff',
		);
		assert.equal(diff.hunks.length, 1);
		assert.equal(
			diff.hunks[0].lines.find(({ type }) => type === 'add')?.value,
			'linked change',
		);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
		await rm(root, { recursive: true, force: true, maxRetries: 5 });
	}
});

// @covers file-viewer: Server file surface registration
test('the standalone server registers every operation the file viewer client calls', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-file-surface-'));
	let server;
	try {
		const projectRoot = join(root, 'repo');
		await mkdir(projectRoot);
		server = await startServer(t, root, projectRoot);
		const unregistered = [];
		for (const operation of new Set(Object.values(FILE_VIEWER_OPERATIONS))) {
			// An empty payload is refused by a registered handler; only an
			// unregistered operation answers not_found as both query and command.
			const codes = [];
			for (const send of [server.facade.query, server.facade.command]) {
				try {
					await send.call(server.facade, operation, {});
					codes.push('ok');
				} catch (error) {
					codes.push(error?.code);
				}
			}
			if (codes.every((code) => code === 'not_found'))
				unregistered.push(operation);
		}
		assert.deepEqual(unregistered, []);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
		await rm(root, { recursive: true, force: true });
	}
});
