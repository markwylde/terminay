import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pickOption, settingsChoice } from './support/settings';

type UpdateStatus = { channel: string; checkedAt: string | null };

/** The updater's status, as a renderer reads it after asking for a check. */
async function checkForUpdate(page: Page): Promise<UpdateStatus> {
	return await page.evaluate(async () => {
		const host = window.terminayHost;
		if (!host) throw new Error('canonical Terminay host is unavailable');
		const context = await host.getContext();
		const result = (await host.requestAction({
			bridgeVersion: context.hostBridgeVersion,
			profileId: context.profileId,
			schemaVersion: context.schemaVersion,
			serverId: context.serverId,
			sourceId: context.sourceId,
			userGesture: true,
			windowId: context.windowId,
			action: { type: 'updater.check' },
		})) as { channel: string; checkedAt: string | null };
		return { channel: result.channel, checkedAt: result.checkedAt };
	});
}

// @covers settings-shortcuts-and-desktop-integration: Update channel setting
test('selecting each update channel starts a check on that channel', async ({
	appHarness,
	mainWindow,
}) => {
	const settingsWindow = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'update-channel',
	});
	const choice = settingsChoice(settingsWindow, 'Update channel');
	await expect(settingsWindow.locator('.settings-status')).toHaveText('Saved');
	await expect(choice).toHaveAttribute('data-value', 'stable');
	await choice.click();
	await expect(settingsWindow.getByRole('listbox').getByRole('option')).toHaveText([
		'Stable',
		'Nightly',
		'Canary',
	]);
	await settingsWindow.keyboard.press('Escape');
	await expect(settingsWindow.getByRole('listbox')).toHaveCount(0);

	let previous = (await checkForUpdate(mainWindow)).checkedAt;
	for (const channel of ['canary', 'nightly', 'stable']) {
		await pickOption(choice, channel);
		await expect(settingsWindow.locator('.settings-status')).toHaveText(
			'Saved',
		);
		// Switching channel restarts the check on the new one; a development
		// build reads no network, so the check completes at once.
		let status: UpdateStatus = { channel: '', checkedAt: null };
		await expect
			.poll(
				async () => {
					status = await checkForUpdate(mainWindow);
					return status.channel === channel && status.checkedAt !== previous;
				},
				{ message: `a check should start on the ${channel} channel` },
			)
			.toBe(true);
		previous = status.checkedAt;
	}
	await settingsWindow.close();
});

// @covers settings-shortcuts-and-desktop-integration: Install the latest build on the selected channel
test('a development build shows Install latest disabled, and the host refuses it', async ({
	appHarness,
	mainWindow,
}) => {
	const settingsWindow = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'update-channel',
	});
	const row = settingsWindow.locator('[data-install-latest]');
	await expect(row).toHaveAttribute('data-install-latest', 'disabled');
	await expect(row.locator('.tds-row-title')).toHaveText(
		'Install latest on Stable',
	);
	await expect(row).toContainText('A development build has no release version.');
	await expect(row.getByRole('button', { name: 'Install latest…' })).toBeDisabled();

	// The host resolves the build itself, so even a well-formed request from
	// the renderer installs nothing on a build that cannot update in place.
	const refusal = await mainWindow.evaluate(async () => {
		const host = window.terminayHost;
		if (!host) throw new Error('canonical Terminay host is unavailable');
		const context = await host.getContext();
		try {
			await host.requestAction({
				bridgeVersion: context.hostBridgeVersion,
				profileId: context.profileId,
				schemaVersion: context.schemaVersion,
				serverId: context.serverId,
				sourceId: context.sourceId,
				userGesture: true,
				windowId: context.windowId,
				action: { type: 'updater.install-latest', version: '1.0.0' },
			});
			return null;
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	});
	expect(refusal).toMatch(/cannot install updates in place|development build/u);
	await settingsWindow.close();
});
