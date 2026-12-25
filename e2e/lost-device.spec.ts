import { generateKeyPairSync } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { createDialogController } from './support/dialogs';
import { setDeviceAppearance, settingsCategory } from './support/settings';
import { startStandaloneServer } from './support/standalone-server';

/**
 * A server's files with two devices already paired by hand, under one name:
 * the one that will be lost and one that must stay.
 */
async function seedServer(root: string) {
	const dataRoot = path.join(root, 'standalone-data');
	await mkdir(dataRoot, { recursive: true });
	const { createRemoteDevicePersistence } = await import(
		'../apps/terminay-server/dist/standaloneStateFiles.js'
	);
	const device = (deviceId: string, day: number) => ({
		deviceId,
		deviceName: 'Old laptop',
		publicKeyPem: generateKeyPairSync('rsa', { modulusLength: 2048 })
			.publicKey.export({ type: 'spki', format: 'pem' })
			.toString(),
		createdAt: Date.UTC(2026, 0, day),
		lastSeenAt: Date.UTC(2026, 1, day),
		revokedAt: null,
	});
	createRemoteDevicePersistence(dataRoot).save([
		device('seed-device-lost01', 2),
		device('seed-device-kept02', 1),
	]);
	return async () =>
		Object.fromEntries(
			(
				JSON.parse(
					await readFile(path.join(dataRoot, 'remote-devices.v1.json'), 'utf8'),
				) as { deviceId: string; revokedAt: string | number | null }[]
			).map((entry) => [entry.deviceId, entry.revokedAt !== null]),
		);
}

async function openMenu(window: Page) {
	await window.locator('.project-tabbar').waitFor({ state: 'visible' });
	const menu = window
		.locator('[role="menu"][aria-label="Connection menu"]:visible')
		.first();
	if (!(await menu.isVisible().catch(() => false)))
		await window.getByRole('button', { name: /Open connection menu/ }).click();
	await expect(menu).toBeVisible();
	return menu;
}

async function expectShowing(window: Page, label: string) {
	await expect(async () => {
		const menu = await openMenu(window);
		await expect(
			menu.getByRole('menuitemradio', { name: label, exact: true }),
		).toHaveAttribute('aria-checked', 'true', { timeout: 2_000 });
	}).toPass({ timeout: 45_000 });
	await window.keyboard.press('Escape');
}

async function shoot(
	page: Page,
	testInfo: TestInfo,
	name: string,
	size: { width: number; height: number },
	target: Locator,
) {
	await page.setViewportSize(size);
	await target.scrollIntoViewIfNeeded();
	const file = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path: file });
	await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

// @covers lost-device-response: A lost device has a guided checklist
// @covers lost-device-response: Each known server lists its own trusted devices
// @covers lost-device-response: Revocation is one device on one server
// @covers lost-device-response: Outcomes are per server and truthful
test('a lost device is revoked on one server while another is offline, then retried', async ({
	appHarness,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const roots = [path.join(tempDir, 'a'), path.join(tempDir, 'b')] as const;
	await seedServer(roots[0]);
	const trustOfB = await seedServer(roots[1]);
	let a = await startStandaloneServer(roots[0], { serverId: 'server-a' });
	let b = await startStandaloneServer(roots[1], { serverId: 'server-b' });
	try {
		const addresses = [a, b].map((server) => new URL(server.pairingUrl));
		const [hostA, hostB] = addresses.map((address) => address.host) as [
			string,
			string,
		];
		for (const [server, host] of [
			[a, hostA],
			[b, hostB],
		] as const) {
			const manager = await appHarness.openChildWindow(async () => {
				const menu = await openMenu(mainWindow);
				await expect(menu).toBeVisible();
				await mainWindow
					.getByRole('button', { name: 'Manage connections' })
					.click();
			});
			await manager.getByRole('button', { name: 'Add server…' }).click();
			await manager.getByLabel('Pairing URL').fill(server.pairingUrl);
			await manager
				.getByRole('button', { name: 'Continue pairing', exact: true })
				.click();
			await expectShowing(mainWindow, host);
			await manager.close();
		}
		const menu = await openMenu(mainWindow);
		await menu
			.getByRole('menuitemradio', { name: 'Local', exact: true })
			.click();
		await expectShowing(mainWindow, 'Local');
		await a.stop();

		const settings = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'sync',
		});
		await expect(settingsCategory(settings, 'Sync')).toHaveAttribute(
			'aria-current',
			'true',
		);
		await settings.getByRole('button', { name: 'Open checklist' }).click();
		const onServer = (label: string) =>
			settings.locator(`[data-lost-device-server="${label}"]`);
		const offline = onServer(hostA);
		const reachable = onServer(hostB);
		await expect(offline.locator('[data-outcome="offline"]')).toContainText(
			'nothing revoked here',
			{ timeout: 90_000 },
		);
		// Both seeded devices share a name; this computer's own is not offered.
		await expect(reachable.locator('[data-device]')).toHaveCount(3, {
			timeout: 90_000,
		});
		await expect(reachable).toContainText('(this device)');
		await expect(
			reachable.getByRole('button', { name: /^Revoke / }),
		).toHaveCount(2);
		await expect(onServer('Local')).toContainText('No trusted devices');

		const revoke = reachable.getByRole('button', {
			name: `Revoke Old laptop …lost01 on ${hostB}…`,
		});
		// The harness answers confirmations: no first, then yes.
		const dialogs = createDialogController(settings);
		await dialogs.queueConfirm(false);
		await revoke.click();
		await expect.poll(async () => (await dialogs.getCalls()).length).toBe(1);
		await expect(reachable.locator('[data-device]')).toHaveCount(3);
		await revoke.click();
		await expect.poll(async () => (await dialogs.getCalls()).length).toBe(2);
		expect((await dialogs.getCalls())[1]?.message).toContain(
			`Revoke Old laptop on ${hostB}?`,
		);
		await expect(reachable.locator('[data-outcome="revoked"]')).toContainText(
			'Revoked Old laptop …lost01',
			{ timeout: 90_000 },
		);
		await expect(reachable.locator('[data-device]')).toHaveCount(2);
		await expect(offline.locator('[data-outcome="offline"]')).toBeVisible();

		const checklist = settings.locator('[data-lost-device-checklist]');
		for (const appearance of ['dark', 'light'] as const) {
			await setDeviceAppearance(settings, appearance);
			await shoot(
				settings,
				testInfo,
				`lost-device-${appearance}-desktop`,
				{ width: 1100, height: 900 },
				checklist,
			);
			await shoot(
				settings,
				testInfo,
				`lost-device-${appearance}-desktop-servers`,
				{ width: 1100, height: 900 },
				reachable,
			);
			await shoot(
				settings,
				testInfo,
				`lost-device-${appearance}-mobile`,
				{ width: 390, height: 844 },
				checklist,
			);
			await shoot(
				settings,
				testInfo,
				`lost-device-${appearance}-mobile-servers`,
				{ width: 390, height: 844 },
				reachable,
			);
		}
		await settings.setViewportSize({ width: 1100, height: 900 });

		// Restarted, the server still refuses it and keeps the other pairing.
		await b.stop();
		expect(await trustOfB()).toMatchObject({
			'seed-device-lost01': true,
			'seed-device-kept02': false,
		});
		b = await startStandaloneServer(roots[1], {
			serverId: 'server-b',
			httpPort: Number(addresses[1]?.port),
		});

		// The other server returns, and Retry reads it.
		a = await startStandaloneServer(roots[0], {
			serverId: 'server-a',
			httpPort: Number(addresses[0]?.port),
		});
		await offline
			.getByRole('button', { name: `Retry reading ${hostA}` })
			.click();
		await expect(offline.locator('[data-device]')).toHaveCount(3, {
			timeout: 90_000,
		});
		expect(await trustOfB()).toMatchObject({ 'seed-device-lost01': true });
	} finally {
		await a.stop();
		await b.stop();
	}
});
