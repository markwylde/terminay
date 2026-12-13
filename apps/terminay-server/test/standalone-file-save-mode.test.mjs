import assert from 'node:assert/strict';
import {
	chmod,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	FileViewerClient,
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1029: the standalone server's file writes keep a saved file's mode
// and work for every name the filesystem accepts.

/** A 240-byte name: a temporary name of the name plus 34 bytes overflows NAME_MAX. */
const LONG_NAME = `${'a'.repeat(236)}.txt`;

async function startServer(t, root, projectRoot) {
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'file-save-mode-test',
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
			clientId: 'file-save-mode-test',
			reconnect: false,
		});
		await client.connect();
		const files = new FileViewerClient(new TerminayClientFacade(client));
		return { client, stop, files };
	} catch (error) {
		await stop();
		throw error;
	}
}

async function save(files, path, text) {
	const opened = await files.openFile(path, 'default');
	const edited = await files.editSession(opened.sessionId, text, 0);
	assert.equal(edited.ok, true, JSON.stringify(edited));
	const saved = await files.saveSession(opened.sessionId);
	assert.equal(saved.ok, true, JSON.stringify(saved));
}

const modeOf = async (path) => ((await stat(path)).mode & 0o7777).toString(8);
const posix = process.platform !== 'win32';

/** A project in a temporary root, with a standalone server serving it. */
async function withServer(t, prefix, prepare, body) {
	const root = await mkdtemp(join(tmpdir(), prefix));
	let server;
	try {
		const projectRoot = join(root, 'project');
		await mkdir(projectRoot);
		await prepare(projectRoot);
		server = await startServer(t, root, projectRoot);
		await body(server.files, projectRoot);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
		await rm(root, { recursive: true, force: true });
	}
}

// @covers file-viewer: Saving keeps the file's mode
test('the standalone server keeps a saved file’s mode', {
	timeout: 90000,
	skip: posix ? false : 'POSIX file modes',
}, (t) =>
	withServer(
		t,
		'terminay-file-save-mode-',
		async (projectRoot) => {
			await writeFile(join(projectRoot, 'deploy.sh'), '#!/bin/sh\necho old\n');
			await chmod(join(projectRoot, 'deploy.sh'), 0o755);
			await writeFile(join(projectRoot, 'shared.txt'), 'old\n');
			await chmod(join(projectRoot, 'shared.txt'), 0o664);
			await writeFile(join(projectRoot, 'suid'), 'old\n');
			await chmod(join(projectRoot, 'suid'), 0o4755);
		},
		async (files, projectRoot) => {
			await save(files, 'deploy.sh', '#!/bin/sh\necho new\n');
			await save(files, 'shared.txt', 'new\n');
			await save(files, 'suid', 'new\n');
			assert.equal(
				await readFile(join(projectRoot, 'deploy.sh'), 'utf8'),
				'#!/bin/sh\necho new\n',
			);
			assert.equal(await modeOf(join(projectRoot, 'deploy.sh')), '755');
			assert.equal(await modeOf(join(projectRoot, 'shared.txt')), '664');
			assert.equal(await modeOf(join(projectRoot, 'suid')), '755');
			assert.deepEqual((await readdir(projectRoot)).sort(), [
				'deploy.sh',
				'shared.txt',
				'suid',
			]);
		},
	),
);

// @covers file-viewer: Atomic save on disk
// @covers file-explorer-and-folder-tabs: Creating a file works for every name and gets the default mode
test('the standalone server saves and creates a file with a 240-byte name', {
	timeout: 90000,
}, (t) =>
	withServer(
		t,
		'terminay-file-save-long-',
		(projectRoot) => writeFile(join(projectRoot, LONG_NAME), 'old\n'),
		async (files, projectRoot) => {
			await save(files, LONG_NAME, 'new\n');
			assert.equal(await readFile(join(projectRoot, LONG_NAME), 'utf8'), 'new\n');
			const created = `${'b'.repeat(236)}.txt`;
			await files.createFile(created, new TextEncoder().encode('fresh\n'), 'default');
			assert.equal(await readFile(join(projectRoot, created), 'utf8'), 'fresh\n');
			// The server is a child process; its umask is inherited from this one.
			if (posix)
				assert.equal(
					await modeOf(join(projectRoot, created)),
					(0o666 & ~process.umask()).toString(8),
				);
			assert.deepEqual(
				(await readdir(projectRoot)).sort(),
				[LONG_NAME, created].sort(),
				'no temporary file is left beside the saved files',
			);
		},
	),
);
