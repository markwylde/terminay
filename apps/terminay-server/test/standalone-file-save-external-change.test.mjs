import assert from 'node:assert/strict';
import {
	mkdir,
	mkdtemp,
	readFile,
	rename,
	stat,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	FileObservationClient,
	FileViewerClient,
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1028: a save overwrote a file that another program had rewritten
// since the client read it, and reported success. A started standalone server
// must refuse that save, and its own file watches must mark an open session.

async function startServer(t, root, projectRoot) {
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'save-external-change-test',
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
			clientId: 'save-external-change-test',
			reconnect: false,
		});
		await client.connect();
		const facade = new TerminayClientFacade(client);
		return {
			client,
			facade,
			stop,
			files: new FileViewerClient(facade),
			observations: new FileObservationClient(facade),
		};
	} catch (error) {
		await stop();
		throw error;
	}
}

async function rewriteExternally(path, text) {
	await writeFile(`${path}.external`, text);
	await rename(`${path}.external`, path);
}

test('the standalone server refuses a save over a file rewritten since the client read it', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-save-external-'));
	removeRootAfter(t, root);
	let server;
	try {
		const projectRoot = join(root, 'repo');
		await mkdir(projectRoot);
		const filePath = join(projectRoot, 'notes.txt');
		await writeFile(filePath, 'what the client read\n');
		server = await startServer(t, root, projectRoot);

		const read = await stat(filePath);
		const base = { size: read.size, mtimeMs: read.mtimeMs };
		await rewriteExternally(filePath, "an agent's rewrite\n");

		const session = await server.files.openFile('notes.txt', 'default');
		// The host's file identity reaches the client only as an opaque token.
		assert.match(session.metadata.diskIdentity ?? '', /^[A-Za-z0-9_-]{22}$/);
		const edited = await server.files.editSession(
			session.sessionId,
			'client draft\n',
			0,
		);
		assert.equal(edited.ok, true);
		const refused = await server.files.saveSession(
			session.sessionId,
			undefined,
			undefined,
			base,
		);
		assert.equal(refused.ok, false);
		assert.equal(refused.error.code, 'save_precondition');
		assert.equal(await readFile(filePath, 'utf8'), "an agent's rewrite\n");

		// Keep local edits: the client now declares the disk it sees.
		const current = await stat(filePath);
		const saved = await server.files.saveSession(
			session.sessionId,
			undefined,
			undefined,
			{
				size: current.size,
				mtimeMs: current.mtimeMs,
			},
		);
		assert.equal(saved.ok, true);
		assert.equal(await readFile(filePath, 'utf8'), 'client draft\n');
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
	}
});

// @covers file-viewer: Server watches drive open file sessions
test('the standalone server marks an open dirty session from its own file watch', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-save-watch-'));
	removeRootAfter(t, root);
	let server;
	try {
		const projectRoot = join(root, 'repo');
		await mkdir(projectRoot);
		const filePath = join(projectRoot, 'notes.txt');
		await writeFile(filePath, 'one\n');
		server = await startServer(t, root, projectRoot);

		const session = await server.files.openFile('notes.txt', 'default');
		assert.equal(
			(await server.files.editSession(session.sessionId, 'mine\n', 0)).ok,
			true,
		);
		await server.observations.startWatch('default', 'notes.txt');
		const metadata = () =>
			server.facade.query('files.metadata', { sessionId: session.sessionId });

		await rewriteExternally(filePath, 'an external rewrite\n');
		const deadline = Date.now() + 20000;
		let latest = await metadata();
		while (!latest.conflict && Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			latest = await metadata();
		}
		assert.equal(
			latest.conflict,
			true,
			'the server watch did not reach the open session',
		);
		assert.equal(latest.dirty, true);
		assert.equal(await readFile(filePath, 'utf8'), 'an external rewrite\n');
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
	}
});
