import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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
	removeRootAfter,
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1024: a text file over the 64 KB frame-header limit could not be
// saved, because the draft travelled in the command header. A started
// standalone server must accept the draft in the command body and save it.

async function startServer(t, root, projectRoot) {
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'large-file-save-test',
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
			clientId: 'large-file-save-test',
			reconnect: false,
		});
		await client.connect();
		return {
			client,
			stop,
			files: new FileViewerClient(new TerminayClientFacade(client)),
		};
	} catch (error) {
		await stop();
		throw error;
	}
}

test('the standalone server edits and saves a file larger than the frame header limit', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-large-file-save-'));
	// Removed with retries after the server's processes have exited.
	removeRootAfter(t, root);
	let server;
	try {
		const projectRoot = join(root, 'repo');
		await mkdir(projectRoot);
		await writeFile(join(projectRoot, 'big.ts'), 'export {};\n');
		server = await startServer(t, root, projectRoot);

		const line = 'export const label = "ünïcödé ✓ 🚀"; // padding to grow the file\n';
		const draft = line.repeat(Math.ceil((70 * 1024) / Buffer.byteLength(line)));
		assert.ok(Buffer.byteLength(draft) > 64 * 1024);

		const session = await server.files.openFile('big.ts', 'default');
		const edited = await server.files.editSession(
			session.sessionId,
			draft,
			session.metadata.draftRevision,
		);
		assert.equal(edited.ok, true);
		const saved = await server.files.saveSession(
			session.sessionId,
			edited.value.diskRevision,
			edited.value.draftRevision,
		);
		assert.equal(saved.ok, true);
		assert.deepEqual(
			await readFile(join(projectRoot, 'big.ts')),
			Buffer.from(draft, 'utf8'),
		);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
	}
});
