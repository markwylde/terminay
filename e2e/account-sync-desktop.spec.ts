import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
	deriveAccountKeys,
	sealAccountRecord,
} from '@terminay/protocol';
import { createAccountService } from '../scripts/support/accountService.mjs';
import { expect, test } from './fixtures';
import { settingsCategory } from './support/settings';
import { openRemoteMenu } from './support/ui';

/** The fake provider and records store, on loopback, as two origins. */
async function serveAccount() {
	const server = http.createServer(async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const body = Buffer.concat(chunks).toString('utf8');
		const answer: Response = await service.fetch(
			`http://${request.headers.host}${request.url}`,
			{
				method: request.method,
				headers: request.headers as Record<string, string>,
				...(body === '' ? {} : { body }),
			},
		);
		response.writeHead(answer.status, Object.fromEntries(answer.headers));
		response.end(Buffer.from(await answer.arrayBuffer()));
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	const service = createAccountService({
		appServer: `http://localhost:${port}`,
		issuer: `http://127.0.0.1:${port}`,
	});
	return {
		service,
		endpoints: {
			appServer: `http://localhost:${port}`,
			sessionServer: `http://<session>.localhost:${port}`,
		},
		close: () => {
			server.closeAllConnections();
			server.close();
		},
	};
}

// @covers account-sync: Signing in is optional
test('Desktop offers account sync off, asks nothing until it is on, and signs nobody in', async ({
	appHarness,
	mainWindow,
}) => {
	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'account-sync',
	});
	await expect(settingsCategory(settings, 'Sync')).toHaveAttribute(
		'aria-current',
		'true',
	);
	const enabled = settings.getByRole('switch', {
		name: 'Sync servers between devices',
	});
	await expect(enabled).not.toBeChecked();
	await expect(settings.getByRole('button', { name: 'Sign in…' })).toHaveCount(0);

	await enabled.click();
	await expect(enabled).toBeChecked();
	await expect(settings.getByRole('button', { name: 'Sign in…' })).toBeVisible();
	// Nothing is listed as syncable before someone signs in.
	await expect(settings.getByRole('switch')).toHaveCount(1);

	await enabled.click();
	await expect(settings.getByRole('button', { name: 'Sign in…' })).toHaveCount(0);
});

// @covers account-sync: Desktop sign-in uses the system browser
// @covers account-sync: Syncing is chosen per server
// @covers account-sync: Synced servers appear on a signed-in device
test('signing in through the browser syncs the Local server when asked and lists a synced one', async ({
	appHarness,
	electronApp,
	mainWindow,
}) => {
	const { service, endpoints, close } = await serveAccount();
	try {
		await electronApp.evaluate(({ dialog, safeStorage, shell }) => {
			const state = globalThis as typeof globalThis & {
				__opened?: string[];
				__asked?: string[];
			};
			state.__opened = [];
			state.__asked = [];
			shell.openExternal = async (url: string) => {
				state.__opened?.push(url);
			};
			// The container has no keyring, and without one there is no host key.
			Object.assign(safeStorage, {
				isEncryptionAvailable: () => true,
				getSelectedStorageBackend: () => 'gnome_libsecret',
				encryptString: (value: string) => Buffer.from(value),
				decryptString: (value: Buffer) => value.toString('utf8'),
			});
			dialog.showMessageBox = (async (...args: unknown[]) => {
				const options = args.at(-1) as Electron.MessageBoxOptions;
				state.__asked?.push(options.message);
				return { response: 1, checkboxChecked: false };
			}) as typeof dialog.showMessageBox;
		});
		// Another of the user's devices synced this server earlier.
		const elsewhere = await sealAccountRecord(
			await deriveAccountKeys(service.accountKey, service.subject),
			{
				serverId: 'server-elsewhere',
				sessionOrigin: endpoints.sessionServer.replace('<session>', 'elsewhere-0001'),
				hostPublicKey: randomBytes(32).toString('base64url'),
				displayName: 'Studio',
				invite: {
					inviteId: `invite-${randomBytes(16).toString('base64url')}`,
					privateKey: randomBytes(32).toString('base64url'),
					chainId: `chain-${randomBytes(16).toString('base64url')}`,
					expiresAt: Date.now() + 86_400_000,
				},
			},
		);
		service.records.set(elsewhere.id, {
			...elsewhere,
			revision: randomBytes(16).toString('base64url'),
		});

		const exposure = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'remote-access-host',
		});
		const section = exposure.locator('#section-remote-access-host');
		await section
			.getByLabel('Session server', { exact: true })
			.fill(endpoints.sessionServer);
		await section
			.getByLabel('App server', { exact: true })
			.fill(endpoints.appServer);
		await expect(section.getByRole('alert')).toHaveCount(0);
		await expect(exposure.locator('.settings-status')).toContainText('Saved');
		expect(service.requests).toEqual([]);

		await exposure.locator('[data-settings-place="device"]').click();
		await settingsCategory(exposure, 'Sync').click();
		await exposure
			.getByRole('switch', { name: 'Sync servers between devices' })
			.click();
		await exposure.getByRole('button', { name: 'Sign in…' }).click();
		const opened = () =>
			electronApp.evaluate(
				() => (globalThis as typeof globalThis & { __opened: string[] }).__opened,
			);
		await expect.poll(async () => (await opened()).length).toBe(1);
		await service.browser((await opened())[0]);
		await expect(exposure.getByText('Alex', { exact: true })).toBeVisible();

		const local = exposure.getByRole('switch', { name: 'Local', exact: true });
		await expect(local).not.toBeChecked();
		expect(service.records.size).toBe(1);
		await local.click();
		await expect(local).toBeChecked();
		await expect.poll(() => service.records.size).toBe(2);

		await openRemoteMenu(mainWindow);
		const studio = mainWindow.getByRole('menuitemradio', { name: 'Studio' });
		await expect(studio).toBeVisible();
		await expect(studio).toContainText('Synced');
		await mainWindow.keyboard.press('Escape');

		await exposure.getByRole('button', { name: 'Delete…' }).click();
		await expect.poll(() => service.records.size).toBe(0);
		expect(
			await electronApp.evaluate(
				() => (globalThis as typeof globalThis & { __asked: string[] }).__asked,
			),
		).toEqual(['Delete every synced server from your account?']);
		await expect(local).not.toBeChecked();

		await exposure.getByRole('button', { name: 'Sign out' }).click();
		await expect(exposure.getByRole('button', { name: 'Sign in…' })).toBeVisible();
	} finally {
		close();
	}
});
