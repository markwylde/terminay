import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settingsBackToList } from './support/settings';

// Macros and Workflows save as they change, like every other Settings page
// (rule 33): the header says "Saved" and there is nothing to press.

const header = (settings: Page) => settings.locator('.settings-shell .tds-hd-actions');
// The header's one status that says something.
const status = (settings: Page) => header(settings).getByRole('status').filter({ hasText: /\S/u });
const item = (settings: Page, title: string) => settings.locator('.macro-nav-item', { hasText: title });

async function expectNoSaveButtons(settings: Page): Promise<void> {
	await expect.soft(header(settings).getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
	await expect.soft(header(settings).getByRole('button', { name: 'Discard', exact: true })).toHaveCount(0);
}

// @covers macros: Macros save as they change
test('an edited macro saves on its own, with no Save or Discard', async ({ appHarness, mainWindow }) => {
	const settings = await appHarness.openMacrosSettings(mainWindow);
	await item(settings, 'Update OS').getByRole('button').click();
	await expectNoSaveButtons(settings);
	await expect.soft(status(settings)).toHaveText('Saved');

	await settings.getByLabel('Description').fill('Saved without a button.');
	await expect(status(settings)).toHaveText('Saved', { timeout: 10_000 });
	await expectNoSaveButtons(settings);

	// What is shown after a reload is what the server stored.
	await settings.reload();
	await settingsBackToList(settings, 'Macros');
	await item(settings, 'Update OS').getByRole('button').click();
	await expect(settings.getByLabel('Description')).toHaveValue('Saved without a button.');
});

// @covers terminal-workflows: Workflow templates save as they change
test('an edited workflow saves on its own, with no Save or Discard', async ({ appHarness, mainWindow }) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'workflows');
	await settings.getByRole('button', { name: 'New workflow', exact: true }).click();
	await expectNoSaveButtons(settings);

	await settings.getByLabel('Workflow name').fill('Saves itself');
	await expect(status(settings)).toHaveText('Saved', { timeout: 10_000 });
	await expectNoSaveButtons(settings);

	await settings.reload();
	await settingsBackToList(settings, 'Workflows');
	await expect(item(settings, 'Saves itself')).toBeVisible();
});
