import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import { standaloneStartArgs, startStandaloneServer } from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// A real standalone server whose data root stops accepting writes: the client
// is told so, in words naming the data folder (ADR-0150).

async function startServer(t, root) {
	await withoutServerDesktop(join(root, 'data'));
	// The helper drops the running host's TERMINAY_* settings, so this child
	// owns only its temporary server state, and ends it however the test ends.
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'storage-failure-test',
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
			clientId: 'storage-failure-test',
			capabilities: ['project-start-choice.v1'],
			reconnect: false,
		});
		await client.connect();
		return {
			facade: new TerminayClientFacade(client),
			async stop() {
				await client.close().catch(() => undefined);
				await stop();
			},
		};
	} catch (error) {
		await stop();
		throw error;
	}
}

async function createProject(facade, projectId) {
	const snapshot = await facade.query('workspace.snapshot');
	await facade.command('workspace.command', {
		command: {
			type: 'project.create',
			projectId,
			viewId: snapshot.viewOrder[0],
			name: projectId,
		},
	});
}

// @covers server-runtime-and-protocol: Server storage failures are named to the client
test('a write the data root refuses is named to the client', {
	timeout: 90000,
	// Permissions do not refuse root, and Windows ignores the mode.
	skip: process.platform === 'win32' || process.getuid?.() === 0,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-storage-failure-'));
	const data = join(root, 'data');
	let server;
	try {
		await mkdir(join(root, 'default'));
		server = await startServer(t, root);
		await chmod(data, 0o500);
		await assert.rejects(
			createProject(server.facade, 'project-refused'),
			(error) => {
				assert.equal(
					error.message,
					'The server does not have permission to access its data folder',
				);
				assert.equal(error.cause.details.reason, 'storage_permission');
				assert.equal(error.cause.retryable, false);
				return true;
			},
		);
		const snapshot = await server.facade.query('workspace.snapshot');
		assert.equal(snapshot.projects['project-refused'], undefined);
		await chmod(data, 0o700);
		await createProject(server.facade, 'project-accepted');
	} finally {
		await chmod(data, 0o700).catch(() => undefined);
		await server?.stop();
		await rm(root, { recursive: true, force: true });
	}
});
