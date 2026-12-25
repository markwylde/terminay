import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import { TerminayClient, TerminayClientFacade } from '@terminay/client-core';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import { build } from 'esbuild';

/** The embedded server telling paired devices that another one joined through
 * sync (ADR-0230), over the protocol those devices use. */

const {
	ServerPortTransport,
	ServerScopedMessagePort,
	ServerTerminalAuthority,
	TerminalService,
} = await importAuthority();

// @covers account-sync: Joining through sync is announced
test('a device never sees its own arrival, and cannot answer for it', async (t) => {
	const serverId = 'joined-notice';
	const invites = new ServerInviteAuthority();
	const proof = 'A'.repeat(43);
	invites.allow(proof);
	invites.redeem(invites.start({ proof }).inviteId, {
		deviceId: 'device-phone',
		deviceName: 'Phone',
	});
	const asked = [];
	// The whole notice list, as Desktop's exposure gives it to this server.
	const status = () => ({
		joinedDevices: invites
			.joinedDevices()
			.map(({ deviceId, deviceName, joinedAt }) => ({
				deviceId,
				joinedAt: new Date(joinedAt).toISOString(),
				name: deviceName,
			})),
	});
	const authority = new ServerTerminalAuthority({
		serverId,
		terminalService: new TerminalService({
			serverId,
			ptyFactory: {
				spawn: () => {
					throw new Error('no terminal is opened here');
				},
			},
		}),
		applicationFeatures: {
			remoteAccess: {
				getStatus: status,
				command: async (operation, value, readerDeviceId) => {
					asked.push([operation, value, readerDeviceId]);
					if (operation === 'keep-device') invites.keep(value, readerDeviceId);
					return status();
				},
			},
		},
	});
	const clients = [];
	t.after(async () => {
		for (const { channel, protocol } of clients) {
			await protocol.close().catch(() => undefined);
			channel.port1.close();
			channel.port2.close();
		}
		await authority.shutdown();
	});
	await authority.initializeWorkspace();
	const connect = async (deviceId) => {
		const channel = new MessageChannel();
		const end = (port) =>
			new ServerPortTransport(new ServerScopedMessagePort(port, serverId));
		const clientId = `client-${deviceId ?? 'local'}`;
		const connection = authority.composition.core.accept(end(channel.port1), {
			authenticatedClient: {
				clientId,
				...(deviceId === undefined ? {} : { deviceId }),
				authScope: 'admin',
				permissions: ['workspace:write'],
			},
		});
		void connection.start().catch(() => undefined);
		const protocol = new TerminayClient({
			clientId,
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: end(channel.port2),
		});
		clients.push({ channel, protocol });
		await protocol.connect();
		return new TerminayClientFacade(protocol);
	};
	const phone = await connect('device-phone');
	const laptop = await connect('device-laptop');
	const local = await connect(undefined);
	const seen = async (client) =>
		(await client.query('remote-access.status', {})).joinedDevices.map(
			(device) => device.name,
		);
	assert.deepEqual(await seen(phone), []);
	assert.deepEqual(await seen(laptop), ['Phone']);
	assert.deepEqual(await seen(local), ['Phone']);

	const keep = (client) =>
		client.command('remote-access.keep-device', { deviceId: 'device-phone' });
	await assert.rejects(keep(phone));
	assert.deepEqual(asked.at(-1), [
		'keep-device',
		'device-phone',
		'device-phone',
	]);
	assert.deepEqual(await seen(laptop), ['Phone']);

	// Nor does the answer to any other request tell it.
	const denied = await phone.command('remote-access.deny-device', {
		approvalId: 'approval-1',
	});
	assert.deepEqual(denied.joinedDevices, []);

	assert.deepEqual((await keep(laptop)).joinedDevices, []);
	assert.deepEqual(asked.at(-1), [
		'keep-device',
		'device-phone',
		'device-laptop',
	]);
	assert.deepEqual(await seen(local), []);
});

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-joined-device-notice-'),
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
