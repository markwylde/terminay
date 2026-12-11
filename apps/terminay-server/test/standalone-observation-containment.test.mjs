import assert from 'node:assert/strict';
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	FileObservationClient,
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

// Issue #1019: a started standalone server observes the same root as Desktop.
// A symlink out of the project is never sized or watched, and contained
// targets are, through the server-core helper both hosts share (ADR-0192).

async function startServer(t, root, projectRoot) {
	await withoutServerDesktop(join(root, 'data'));
	const { ready, stop } = await startStandaloneServer(t, {
		root,
		args: standaloneStartArgs({
			serverId: 'observation-containment-test',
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
			clientId: 'observation-containment-test',
			reconnect: false,
		});
		await client.connect();
		return {
			client,
			stop,
			observations: new FileObservationClient(new TerminayClientFacade(client)),
		};
	} catch (error) {
		await stop();
		throw error;
	}
}

/** The terminal folder-size event for a job, or `timeout`. */
async function folderSizeOutcome(observation, handle, timeoutMs = 20_000) {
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

test('the standalone server never sizes or watches through a symlink out of the project', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-observation-containment-'));
	removeRootAfter(t, root);
	let server;
	try {
		const projectRoot = join(root, 'repo');
		const outside = join(root, 'outside');
		await mkdir(join(projectRoot, 'docs'), { recursive: true });
		await mkdir(outside);
		await writeFile(join(projectRoot, 'docs', 'guide.md'), '12345');
		await writeFile(join(outside, 'secret.txt'), 'outside the project\n');
		await symlink(outside, join(projectRoot, 'link'), 'dir');
		server = await startServer(t, root, projectRoot);
		const observations = server.observations;
		const size = async (resource) =>
			folderSizeOutcome(
				observations,
				await observations.startFolderSize('default', resource),
			);

		assert.equal((await size('link')).phase, 'failed');
		const docs = await size('docs');
		assert.deepEqual(
			{ phase: docs.phase, bytes: docs.bytes, files: docs.files },
			{ phase: 'completed', bytes: 5, files: 1 },
		);

		const watch = await observations.startWatch('default', 'link');
		await writeFile(join(outside, 'changed-outside.txt'), 'x');
		const events = [];
		for (let attempt = 0; attempt < 40; attempt += 1) {
			await new Promise((resolve) => setTimeout(resolve, 50));
			events.push(...(await observations.readWatch(watch)).events);
			if (events.some((event) => event.kind === 'unavailable')) break;
		}
		assert.deepEqual(
			events.map((event) => event.kind),
			['unavailable'],
			'a watch through an escaping symlink observes nothing',
		);
	} finally {
		await server?.client.close().catch(() => undefined);
		await server?.stop();
	}
});
