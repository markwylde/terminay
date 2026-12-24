import { keepReviewImages } from './support/review-images';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { settingsBack, settingsPageTitle, settingsSidebar, settingsSaveStatus, visitSettingsCategory } from './support/settings';
import { createDialogController } from './support/dialogs';

// Servers, Macros, Workflows and Extensions are collections inside Settings.
// Settings already has a sidebar, so a collection never adds a list column and
// a detail column beside it: the list fills the section, and an item opened
// from it replaces the section with a back link (design-system rules 10, 22
// and 42). Its add action sits in the page header.

/** The pane beside the categories: everything a category draws. */
const pagePane = (settings: Page): Locator =>
	settings.locator('.settings-shell .tds-panes[data-kind="sidebar"] > .tds-pane:last-child');

/** The page header's actions, where a collection's add action belongs. */
const deleteQuestions = async (settings: Page) =>
	(await createDialogController(settings).getCalls()).filter((call) => call.message.startsWith('Delete ')).length;
const headerActions = (settings: Page): Locator =>
	pagePane(settings).locator(':scope > .tds-header .tds-hd-actions');

/** Columns a collection draws inside its section: never more than one at once. */
const collectionColumns = (settings: Page): Locator =>
	pagePane(settings).locator('.settings-list-column:visible, .settings-right-pane:visible');

/** Every visible empty message in the section, as a list's note or a whole page. */
const emptyMessages = (settings: Page): Locator =>
	pagePane(settings).locator('.tds-empty:visible, .settings-list-empty:visible');

const COLLECTIONS = [
	{ place: 'device', id: 'servers', title: 'Servers', add: 'Add server…', empty: true },
	{ place: 'Local', id: 'macros', title: 'Macros', add: 'New macro', empty: false },
	{ place: 'Local', id: 'workflows', title: 'Workflows', add: 'New workflow', empty: true },
	{ place: 'Local', id: 'extensions', title: 'Extensions', add: 'Install extension…', empty: false },
] as const;

async function expectOneLevel(settings: Page, title: string) {
	await expect(settingsPageTitle(settings)).toHaveText(title);
	// A third pane would show the list column and the detail column together.
	await settings.waitForTimeout(250);
	expect(await collectionColumns(settings).count()).toBeLessThanOrEqual(1);
}

for (const collection of COLLECTIONS) {
	// @covers settings-shortcuts-and-desktop-integration: Settings collections open one level at a time
	// @covers settings-shortcuts-and-desktop-integration: A Settings collection's actions are in the page header
	// @covers settings-shortcuts-and-desktop-integration: An empty Settings collection shows one empty state
	test(`Settings: ${collection.title} shows one level at a time with its add action in the page header`, async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
		const settings = await appHarness.openSettingsAt(collection.place, collection.id);
		await settings.setViewportSize({ width: 1280, height: 820 });
		await expect(settingsSidebar(settings)).toBeVisible();

		await expectOneLevel(settings, collection.title);
		await expect(headerActions(settings).getByRole('button', { name: collection.add, exact: true })).toBeVisible();

		if (collection.empty) {
			// One whole-page empty state, with no list column and no detail column.
			await expect(emptyMessages(settings)).toHaveCount(1);
			await expect(collectionColumns(settings)).toHaveCount(0);
		} else {
			// The list fills the section: it starts where the section starts and
			// ends where it ends.
			const list = pagePane(settings).locator('.settings-list-column');
			await expect(list).toBeVisible();
			const [listBox, paneBox] = await Promise.all([list.boundingBox(), pagePane(settings).boundingBox()]);
			expect(listBox?.width ?? 0).toBeGreaterThan((paneBox?.width ?? 0) * 0.9);
		}
		await settings.close();
	});
}

// @covers settings-shortcuts-and-desktop-integration: Settings collections open one level at a time
// @covers settings-shortcuts-and-desktop-integration: A Settings collection's actions are in the page header
test('Settings: Macros opens a macro in place of the list, with a back link to Macros', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'macros');
	await settings.setViewportSize({ width: 1280, height: 820 });
	await expectOneLevel(settings, 'Macros');

	await pagePane(settings).getByRole('button', { name: 'Update OS' }).first().click();
	await expect(settingsPageTitle(settings)).toHaveText('Update OS');
	await expect(settingsBack(settings)).toHaveText('Macros');
	await expect(pagePane(settings).locator('.settings-list-column')).toBeHidden();
	await expect(collectionColumns(settings)).toHaveCount(1);
	// The save status stays in the page header, with nothing to press.
	await expect(settingsSaveStatus(settings)).toHaveText('Saved');
	await expect(headerActions(settings).getByRole('button', { name: /^(?:Save|Discard)$/u })).toHaveCount(0);

	await settingsBack(settings).click();
	await expect(settingsPageTitle(settings)).toHaveText('Macros');
	await expect(pagePane(settings).locator('.settings-list-column')).toBeVisible();
	await expect(headerActions(settings).getByRole('button', { name: 'New macro', exact: true })).toBeVisible();
	await settings.close();
});

// @covers settings-shortcuts-and-desktop-integration: An empty Settings collection shows one empty state
// @covers settings-shortcuts-and-desktop-integration: A Settings collection's actions are in the page header
// @covers terminal-workflows: Workflows library in Settings
test('Settings: in Workflows, New workflow in the header opens the new workflow, and back shows the list', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'workflows');
	await settings.setViewportSize({ width: 1280, height: 820 });
	await expect(emptyMessages(settings)).toHaveCount(1);

	await headerActions(settings).getByRole('button', { name: 'New workflow', exact: true }).click();
	await expect(settingsBack(settings)).toHaveText('Workflows');
	await expect(pagePane(settings).locator('.settings-list-column')).toBeHidden();
	await expect(collectionColumns(settings)).toHaveCount(1);

	// Back on the list, the new workflow is there and stored; deleting it asks,
	// and leaves the one empty state again.
	await settingsBack(settings).click();
	await expect(settingsPageTitle(settings)).toHaveText('Workflows');
	await expect(pagePane(settings).locator('.settings-list-column')).toBeVisible();
	await expect(settingsSaveStatus(settings)).toHaveText('Saved');
	await pagePane(settings).locator('.macro-nav-item').getByRole('button').first().click();
	await settings.getByRole('button', { name: 'Delete…', exact: true }).click();
	// The harness answers the confirmation, and records it.
	await expect.poll(() => deleteQuestions(settings)).toBe(1);
	await expect(emptyMessages(settings)).toHaveCount(1);
	await expect(collectionColumns(settings)).toHaveCount(0);
	await expect(settingsSaveStatus(settings)).toHaveText('Saved');
	await settings.close();
});

// @covers settings-shortcuts-and-desktop-integration: A Settings collection's list keeps unsaved changes and errors in view
test('Settings: Macros keeps unsaved changes in view on its list, and deleting the open macro shows the list', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'macros');
	await settings.setViewportSize({ width: 1280, height: 820 });
	const list = pagePane(settings).locator('.settings-list-column');
	await expect(settingsSaveStatus(settings)).toHaveText('Saved');

	await list.getByRole('button', { name: 'Update OS' }).first().click();
	await settings.getByLabel('Macro name').fill('');
	await settingsBack(settings).click();
	// Back on the list, what could not be saved is marked and says why.
	await expect(list.locator('.macro-nav-item', { hasText: 'Untitled' }).locator('.macro-nav-item-unsaved')).toBeVisible();
	await expect(settingsSaveStatus(settings)).toHaveText('Not saved');
	await expect(settings.getByRole('alert')).toContainText('A macro needs a name.');

	await list.getByRole('button', { name: 'Untitled' }).first().click();
	await settings.getByLabel('Macro name').fill('Update OS now');
	await settingsBack(settings).click();
	await expect(settingsSaveStatus(settings)).toHaveText('Saved');
	await expect(list.locator('.macro-nav-item-unsaved')).toHaveCount(0);

	// Deleting the open macro asks, and returns to the list.
	await list.getByRole('button', { name: 'Update OS now' }).first().click();
	await settings.getByRole('button', { name: 'Delete…', exact: true }).click();
	// The harness answers the confirmation, and records it.
	await expect.poll(() => deleteQuestions(settings)).toBe(1);
	await expect(settingsPageTitle(settings)).toHaveText('Macros');
	await expect(list).toBeVisible();
	await expect(list.getByRole('button', { name: 'Update OS now', exact: true })).toHaveCount(0);
	await settings.close();
});

// Screenshots for review: each collection empty and with items, and an opened
// item with its back link, at 1280 and 390 wide, in both colour schemes.
async function shoot(page: Page, name: string, testInfo: TestInfo) {
	if (!keepReviewImages(testInfo)) return;
	await page.waitForTimeout(250);
	const path = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

for (const scheme of ['dark', 'light'] as const) {
	test(`Settings collections screenshots in ${scheme} mode`, async ({ appHarness, mainWindow }, testInfo) => {
		// Check every collection at both widths in one native Settings window.
		test.setTimeout(240_000);
		await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
		const settings = await appHarness.openSettingsAt('device', 'servers');
		await settings.emulateMedia({ colorScheme: scheme });
		for (const width of [1280, 390]) {
			for (const collection of COLLECTIONS) {
				await visitSettingsCategory(settings, collection.place, collection.id);
				if (width < 600) await settings.setViewportSize({ width, height: 780 });
				const category = settings.locator(`[data-settings-category="${collection.id}"]`);
				if (width < 600 && (await category.isVisible())) await category.click();
				await expect(settingsPageTitle(settings)).toHaveText(collection.title);
				await shoot(settings, `${scheme}-${collection.id}-${width}`, testInfo);
				if (collection.id === 'macros') {
					await pagePane(settings).getByRole('button', { name: 'Update OS' }).first().click();
					await expect(settingsPageTitle(settings)).toHaveText('Update OS');
					await shoot(settings, `${scheme}-macros-open-${width}`, testInfo);
					await settings.getByLabel('Macro name').fill('');
					await settings.getByLabel('Description').focus();
					await expect(settingsSaveStatus(settings)).toHaveText('Not saved');
					await shoot(settings, `${scheme}-macros-not-saved-${width}`, testInfo);
					await settingsBack(settings).click();
					await shoot(settings, `${scheme}-macros-list-not-saved-${width}`, testInfo);
					await pagePane(settings).getByRole('button', { name: 'Untitled' }).first().click();
					await settings.getByLabel('Macro name').fill('Update OS');
					await expect(settingsSaveStatus(settings)).toHaveText('Saved');
				}
				if (collection.id === 'workflows') {
					await pagePane(settings).getByRole('button', { name: 'New workflow', exact: true }).first().click();
					await expect(settingsBack(settings)).toHaveText('Workflows');
					await shoot(settings, `${scheme}-workflows-new-${width}`, testInfo);
					// A step with no title cannot be saved, which the page says.
					await settings.getByLabel('Step 1 title').fill('');
					await settings.getByLabel('Workflow name').focus();
					await expect(settingsSaveStatus(settings)).toHaveText('Not saved');
					await shoot(settings, `${scheme}-workflows-not-saved-${width}`, testInfo);
					await settingsBack(settings).click();
					await shoot(settings, `${scheme}-workflows-list-not-saved-${width}`, testInfo);
					// Closing now would ask about it, in a native dialog.
					await pagePane(settings).locator('.macro-nav-item').getByRole('button').last().click();
					await settings.getByLabel('Step 1 title').fill('Explore');
					await expect(settingsSaveStatus(settings)).toHaveText('Saved');
				}
				if (collection.id === 'extensions') {
					await pagePane(settings).getByRole('button', { name: 'GitHub' }).first().click();
					await expect(settingsPageTitle(settings)).toHaveText('GitHub');
					await shoot(settings, `${scheme}-extensions-open-${width}`, testInfo);
				}
			}
		}
		await settings.close();
	});
}
