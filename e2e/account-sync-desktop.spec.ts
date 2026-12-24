import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ElectronApplication, Page } from '@playwright/test';
import {
	deriveAccountKeys,
	sealAccountRecord,
} from '@terminay/protocol';
import { createAccountService } from '../scripts/support/accountService.mjs';
import { expect, test } from './fixtures';
import { settingsCategory } from './support/settings';
import { startStandaloneServer } from './support/standalone-server';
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

/** Sign in as a user whose other device already synced a server, "Studio".
 * Gives the settings window, at Sync. */
async function signIn({
	appHarness,
	electronApp,
	page,
	account: { service, endpoints },
}: {
	appHarness: {
		openSettingsWindow: (options: {
			page: Page;
			sectionId: string;
		}) => Promise<Page>;
	};
	electronApp: ElectronApplication;
	page: Page;
	account: Awaited<ReturnType<typeof serveAccount>>;
}): Promise<Page> {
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
		page,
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
	await exposure.getByRole('button', { name: 'Sign in…' }).click();
	const opened = () =>
		electronApp.evaluate(
			() => (globalThis as typeof globalThis & { __opened: string[] }).__opened,
		);
	await expect.poll(async () => (await opened()).length).toBe(1);
	await service.browser((await opened())[0]);
	await expect(exposure.getByText('Alex', { exact: true })).toBeVisible();
	return exposure;
}

// @covers account-sync: An account is optional
test('Desktop offers an account, and signs nobody in', async ({
	appHarness,
	mainWindow,
}) => {
	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'sync',
	});
	await expect(settingsCategory(settings, 'Sync')).toHaveAttribute(
		'aria-current',
		'true',
	);
	await expect(settings.getByRole('button', { name: 'Sign in…' })).toBeVisible();
	await expect(settings.getByText('Not signed in')).toBeVisible();
	await expect(settings.locator('[data-sync-state]')).toHaveCount(0);
});

// @covers account-sync: Desktop sign-in uses the system browser
// @covers account-sync: Synced servers appear on a signed-in device
// @covers account-sync: A rename reaches every device
test('signing in through the browser lists the account’s servers, which can be renamed and deleted', async ({
	appHarness,
	electronApp,
	mainWindow,
}) => {
	const account = await serveAccount();
	const { service, close } = account;
	try {
		const exposure = await signIn({ appHarness, electronApp, page: mainWindow, account });

		const row = (name: string) =>
			exposure.locator('[data-sync-state]').filter({ hasText: name });
		await expect(row('Local')).toContainText('Expose this server');
		await expect(row('Studio')).toHaveAttribute('data-sync-state', 'available');

		await openRemoteMenu(mainWindow);
		const studio = mainWindow.getByRole('menuitemradio', { name: 'Studio' });
		await expect(studio).toBeVisible();
		await expect(studio).toContainText('Synced');
		await mainWindow.keyboard.press('Escape');

		const [listed] = await askHost(mainWindow, [{ type: 'connections.list' }]);
		const { profiles } = (listed as { value: { profiles: { id: string; synced?: boolean }[] } })
			.value;
		const id = profiles.find((profile) => profile.synced === true)?.id;
		const [renamed] = await askHost(mainWindow, [
			{ type: 'connections.rename', profileId: id, label: 'Edit suite' },
		]);
		expect(renamed?.error).toBeUndefined();
		await expect(row('Edit suite')).toBeVisible();

		await exposure.getByRole('button', { name: 'Delete…' }).click();
		await expect.poll(() => service.records.size).toBe(0);
		expect(
			await electronApp.evaluate(
				() => (globalThis as typeof globalThis & { __asked: string[] }).__asked,
			),
		).toEqual(['Delete every server from your account?']);
		await expect(row('Edit suite')).toHaveCount(0);

		await exposure.getByRole('button', { name: 'Sign out' }).click();
		await expect(exposure.getByRole('button', { name: 'Sign in…' })).toBeVisible();
	} finally {
		close();
	}
});

type HostAnswer = Readonly<{ value?: unknown; error?: string }>;

/** Ask the host for something as a page's own script would, skipping every
 * check Terminay's code makes before it asks. */
function askHost(page: Page, actions: readonly object[]): Promise<HostAnswer[]> {
	return page.evaluate(async (requested) => {
		const host = window.terminayHost;
		if (host === undefined) throw new Error('no host');
		const { schemaVersion, hostBridgeVersion, sourceId, windowId, profileId, serverId } =
			await host.getContext();
		const answers: { value?: unknown; error?: string }[] = [];
		for (const action of requested) {
			const request = {
				schemaVersion,
				bridgeVersion: hostBridgeVersion,
				sourceId,
				windowId,
				profileId,
				serverId,
				userGesture: true,
				action,
			} as unknown as Parameters<typeof host.requestAction>[0];
			try {
				answers.push({ value: await host.requestAction(request) });
			} catch (error) {
				answers.push({ error: String(error) });
			}
		}
		return answers;
	}, actions);
}

// @covers account-sync: Only the Local bundle may use the account
// @covers connections-and-client-hosts: Bounded host bridge surface
test('a compromised server bundle cannot reach the account or a synced server', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	const account = await serveAccount();
	const server = await startStandaloneServer(tempDir);
	try {
		const settings = await signIn({ appHarness, electronApp, page: mainWindow, account });
		type Listed = { profiles: { id: string; isLocal: boolean; synced?: boolean }[] };
		// Signing in is over before the account's first sync has listed its server.
		let profiles: Listed['profiles'] = [];
		await expect
			.poll(async () => {
				const [listed] = await askHost(mainWindow, [{ type: 'connections.list' }]);
				({ profiles } = (listed as { value: Listed }).value);
				return profiles.some((profile) => profile.synced === true);
			}, { timeout: 60_000 })
			.toBe(true);
		const synced = profiles.find((profile) => profile.synced === true);
		const local = profiles.find((profile) => profile.isLocal);
		if (synced === undefined || local === undefined)
			throw new Error(`Local lists its synced server: ${JSON.stringify(profiles)}`);

		// Another server's bundle runs in a window of its own, beside Local.
		await settingsCategory(settings, 'Servers').click();
		await settings.getByRole('button', { name: 'Add server…' }).click();
		await settings.getByLabel('Pairing URL').fill(server.pairingUrl);
		await settings
			.getByRole('button', { name: 'Continue pairing', exact: true })
			.click();
		await expect
			.poll(
				async () =>
					mainWindow
						.evaluate(async () => (await window.terminayHost?.getContext())?.serverId)
						.catch(() => undefined),
				{ timeout: 60_000 },
			)
			.toBe('build-box');
		const localWindow = await appHarness.openChildWindow(async () => {
			await askHost(mainWindow, [
				{ type: 'connections.open-window', profileId: local.id },
			]);
		});
		await localWindow.locator('.project-tabbar').waitFor({ state: 'visible' });

		const context = await mainWindow.evaluate(() => window.terminayHost?.getContext());
		expect(context?.capabilities).not.toHaveProperty('account');
		expect(JSON.stringify(context)).not.toContain('Studio');
		await mainWindow.evaluate(() => {
			const heard: string[] = [];
			Object.assign(window, { __heard: heard });
			window.terminayHost?.subscribeEvent?.((message) =>
				heard.push(JSON.stringify(message)),
			);
		});

		const records = structuredClone([...account.service.records]);
		account.service.requests.length = 0;
		const accountActions = [
			{ type: 'account.read' },
			{ type: 'account.sign-in' },
			{ type: 'account.sign-in-cancel' },
			{ type: 'account.sign-out' },
			{ type: 'account.key-confirm' },
			{ type: 'account.key-decline' },
			{ type: 'account.server-add', profileId: local.id },
			{ type: 'account.records-delete' },
			{ type: 'connections.rename', profileId: synced.id, label: 'Mine' },
			{ type: 'connections.forget', profileId: synced.id },
			{ type: 'connections.select', profileId: synced.id },
			{ type: 'connections.open-window', profileId: synced.id },
			{ type: 'connections.attach', profileId: synced.id },
		];
		for (const [index, answer] of (await askHost(mainWindow, accountActions)).entries())
			expect(answer.error, JSON.stringify(accountActions[index])).toBeDefined();
		const [list, changed] = await askHost(mainWindow, [
			{ type: 'connections.list' },
			{
				type: 'device.settings.update',
				settings: { fontSize: 17 },
			},
		]);
		expect(JSON.stringify(list)).not.toMatch(/synced|Studio/u);
		expect(changed?.value).toMatchObject({ fontSize: 17 });
		expect(account.service.requests).toEqual([]);
		expect([...account.service.records]).toEqual(records);

		// What Local does with the account is not told to the other window.
		const [renamed] = await askHost(localWindow, [
			{ type: 'connections.rename', profileId: synced.id, label: 'Edit suite' },
		]);
		expect(renamed?.error).toBeUndefined();
		const [state] = await askHost(localWindow, [{ type: 'account.read' }]);
		expect(state?.value).toMatchObject({ status: 'signed-in', displayName: 'Alex' });
		const heard = await mainWindow.evaluate(() =>
			(window as unknown as { __heard: string[] }).__heard.join('\n'),
		);
		expect(heard).not.toMatch(/account\.changed|synced|Studio|Edit suite|Alex/u);

		// Its document is still there while its window changes to Local, which
		// may use the account. It gains nothing from that.
		const said: string[] = [];
		mainWindow.on('console', (message) => said.push(message.text()));
		await mainWindow.evaluate(async (localId) => {
			const host = window.terminayHost;
			if (host === undefined) throw new Error('no host');
			const { schemaVersion, hostBridgeVersion, sourceId, windowId, profileId, serverId } =
				await host.getContext();
			const ask = (action: object, from: object) =>
				host.requestAction({
					schemaVersion,
					bridgeVersion: hostBridgeVersion,
					userGesture: true,
					sourceId,
					windowId,
					profileId,
					serverId,
					...from,
					action,
				} as unknown as Parameters<typeof host.requestAction>[0]);
			host.subscribeEvent?.((message) => {
				if (/account\.changed|synced/u.test(JSON.stringify(message)))
					console.log('LEAK event');
			});
			void ask({ type: 'connections.select', profileId: localId }, {}).catch(
				(error) => console.log(`SELECT ${String(error)}`),
			);
			const tick = () => {
				console.log('TICK');
				void host
					.getContext()
					.then((next) => {
						if (JSON.stringify(next).includes('synced')) console.log('LEAK context');
						return ask({ type: 'account.read' }, {
							sourceId: next.sourceId,
							windowId: next.windowId,
							profileId: next.profileId,
							serverId: next.serverId,
						});
					})
					.then(
						() => console.log('LEAK read'),
						() => undefined,
					);
			};
			setInterval(tick, 1);
			tick();
		}, local.id);
		await expect
			.poll(
				async () =>
					mainWindow
						.evaluate(async () => (await window.terminayHost?.getContext())?.profileId)
						.catch(() => undefined),
				{ timeout: 60_000 },
			)
			.toBe(local.id);
		expect(said).toContain('TICK');
		expect(said.filter((text) => /LEAK|SELECT/u.test(text))).toEqual([]);
	} finally {
		await server.stop();
		account.close();
	}
});
