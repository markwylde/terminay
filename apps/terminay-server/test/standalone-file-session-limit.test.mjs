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

// Issue #1031: every Text save opens a file session and none was ever ended,
// so a server that stayed up refused every save of a new file after 1024
// distinct files. A started standalone server must keep saving.

const FILE_COUNT = 1025;

// @covers file-viewer: Idle file sessions do not limit saves
test('a standalone server saves more distinct files than its file session limit', {
	timeout: 240000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-session-limit-'));
	removeRootAfter(t, root);
	const projectRoot = join(root, 'repo');
	await mkdir(projectRoot);
	for (let index = 0; index < FILE_COUNT; index += 1)
		await writeFile(join(projectRoot, `file-${index}.txt`), `file ${index}\n`);
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'session-limit-test',
			root,
			projectRoot,
		}),
	});
	let client;
	try {
		const token = new URLSearchParams(
			new URL(ready.pairing.pairingUrl).hash.slice(1),
		).get('pairingToken');
		assert.ok(token);
		client = new TerminayClient({
			transport: new WebSocketByteTransport({
				origin: ready.protocolEndpoint,
				authToken: token,
				WebSocket,
			}),
			clientId: 'session-limit-test',
			reconnect: false,
		});
		await client.connect();
		const files = new FileViewerClient(new TerminayClientFacade(client));
		// Save each file the way the desktop gateway does: open, edit, save.
		for (let index = 0; index < FILE_COUNT; index += 1) {
			const session = await files.openFile(`file-${index}.txt`, 'default');
			const edited = await files.editSession(session.sessionId, `saved ${index}\n`);
			assert.equal(edited.ok, true, `edit of file-${index}.txt`);
			const saved = await files.saveSession(session.sessionId);
			assert.equal(saved.ok, true, `save of file-${index}.txt`);
		}
		assert.equal(
			await readFile(join(projectRoot, `file-${FILE_COUNT - 1}.txt`), 'utf8'),
			`saved ${FILE_COUNT - 1}\n`,
		);
	} finally {
		await client?.close().catch(() => undefined);
		await stop();
	}
});
