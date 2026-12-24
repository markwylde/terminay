import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createDialogController } from './support/dialogs';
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
	await expect(status(settings)).toHaveText('Saved', { timeout: 60_000 });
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
	await expect(status(settings)).toHaveText('Saved', { timeout: 60_000 });
	await expectNoSaveButtons(settings);

	await settings.reload();
	await settingsBackToList(settings, 'Workflows');
	await expect(item(settings, 'Saves itself')).toBeVisible();
});

// @covers terminal-workflows: Workflow templates save as they change
test('a step prompt is stored once it is left, and removing the step then asks', async ({ appHarness, mainWindow }) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'workflows');
	await settings.getByRole('button', { name: 'New workflow', exact: true }).click();
	await settings.getByLabel('Workflow name').fill('Prompted');
	await settings.getByLabel('Step 1 title').fill('First');
	await settings.getByRole('button', { name: '+ Add step at the end', exact: true }).click();
	await settings.getByLabel('Step 2 title').fill('Second');
	await expect(status(settings)).toHaveText('Saved');

	await settings.getByRole('button', { name: 'Step 1 prompt', exact: true }).click();
	await settings.getByLabel('Step 1 prompt text', { exact: true }).fill('half a pro');
	await expect(status(settings)).toHaveText('Not saved yet');
	// Past the second after which other text saves.
	await settings.waitForTimeout(1_500);
	await expect(status(settings)).toHaveText('Not saved yet');
	// Closing the prompt leaves it.
	await settings.keyboard.press('Escape');
	await expect(status(settings)).toHaveText('Saved');

	// A step with no prompt goes at once; one with a prompt asks first.
	const dialogs = createDialogController(settings);
	const questions = async () => (await dialogs.getCalls()).map((call) => call.message.split('\n')[0]);
	await settings.getByRole('button', { name: 'Remove step 2', exact: true }).click();
	await expect(settings.getByLabel('Step 2 title')).toHaveCount(0);
	expect(await questions()).toEqual([]);
	await settings.getByRole('button', { name: '+ Add step at the end', exact: true }).click();
	await settings.getByLabel('Step 2 title').fill('Last');
	await dialogs.queueConfirm(false);
	await settings.getByRole('button', { name: 'Remove step 1', exact: true }).click();
	await expect.poll(questions).toEqual(['Remove First?']);
	await expect(settings.getByLabel('Step 1 title')).toHaveValue('First');
	await settings.getByRole('button', { name: 'Remove step 1', exact: true }).click();
	await expect(settings.getByLabel('Step 1 title')).toHaveValue('Last');
	await expect(status(settings)).toHaveText('Saved');

	await settings.reload();
	await settingsBackToList(settings, 'Workflows');
	await item(settings, 'Prompted').getByRole('button').click();
	await expect(settings.getByLabel('Step 1 title')).toHaveValue('Last');
	await expect(settings.getByLabel('Step 2 title')).toHaveCount(0);
});
