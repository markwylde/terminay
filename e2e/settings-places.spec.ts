import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	settingsBack,
	settingsCategory,
	settingsSearch,
	settingsSidebar,
	settingsSwitch,
} from './support/settings';

const DEVICE_NAME = /^This (Mac|PC)$/u;

const deviceTile = (settings: Page) => settings.locator('[data-settings-place="device"]');
const serverTile = (settings: Page, name: string) =>
	settings.locator(`[data-settings-place-name="${name}"]`);
const scopeLine = (settings: Page) => settings.locator('.settings-scope-line');
const navItem = settingsCategory;

// @covers settings-shortcuts-and-desktop-integration: Settings and Extensions surfaces select a server
test('the rail lists this device, then each attached server, then Connect a server', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('device', 'appearance');
	const rail = settings.getByRole('navigation', { name: 'Where settings are saved' });
	const tiles = rail.locator('button');
	await expect(tiles.first()).toHaveAccessibleName(DEVICE_NAME);
	await expect(tiles.nth(1)).toHaveAttribute('data-settings-place-name', 'Local');
	await expect(tiles.last()).toHaveAccessibleName('Connect a server');
	await expect(rail.locator('[aria-pressed="true"]')).toHaveCount(1);
	await expect(deviceTile(settings)).toHaveAttribute('aria-pressed', 'true');
});

// @covers settings-shortcuts-and-desktop-integration: Settings and Extensions surfaces select a server
test('each place shows only what it stores, with its scope line', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('device', 'appearance');
	await expect(scopeLine(settings)).toHaveText(
		/^On this (Mac|PC) · whichever server is connected$/u,
	);
	// Tab indicators are the server's; the device never lists them.
	await expect(settings.getByText('Show indicator for active tabs')).toHaveCount(0);
	// Server-only categories are absent from the device.
	await expect(navItem(settings, 'Macros')).toHaveCount(0);

	await serverTile(settings, 'Local').click();
	await expect(serverTile(settings, 'Local')).toHaveAttribute('aria-pressed', 'true');
	await expect(scopeLine(settings)).toHaveText('On Local · every device connected to it');
	await expect(navItem(settings, 'Macros')).toHaveCount(1);
	await expect(navItem(settings, 'Servers')).toHaveCount(0);
	await navItem(settings, 'Interaction').click();
	await expect(settings.getByText('Show indicator for active tabs')).toHaveCount(1);
});

// @covers settings-shortcuts-and-desktop-integration: Settings behaviour and validation
test('search looks only in the selected place and keeps its query across places', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('device', 'appearance');
	const search = settingsSearch(settings);
	await search.fill('indicator for active tabs');
	await expect(settings.getByText('Show indicator for active tabs')).toHaveCount(0);

	await serverTile(settings, 'Local').click();
	await expect(search).toHaveValue('indicator for active tabs');
	await expect(settings.getByText('Show indicator for active tabs')).toHaveCount(1);
});

test('This device Updates says what its channel reaches; Local follows it', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('device', 'updates');
	await expect(navItem(settings, 'Updates')).toHaveAttribute('aria-current', 'true');
	await expect(settings.locator('.settings-updates-reach')).toContainText(
		'Local server built into it. It does not change any other server',
	);
	await expect(settings.locator('[data-version-line="Running"]')).toBeVisible();

	await serverTile(settings, 'Local').click();
	await expect(navItem(settings, 'Updates')).toHaveAttribute('aria-current', 'true');
	await expect(
		settings.getByText('The Local server is built into Terminay Desktop and follows its update channel.'),
	).toBeVisible();
	await expect(settings.getByText(/terminay daemon upgrade/u)).toHaveCount(0);
	await settings.getByRole('button', { name: 'Open Terminay Desktop updates' }).click();
	await expect(deviceTile(settings)).toHaveAttribute('aria-pressed', 'true');
	await expect(settings.locator('.settings-updates-reach')).toBeVisible();
});

// @covers settings-shortcuts-and-desktop-integration: Leaving a server or closing Settings saves first
test('leaving a server saves what is waiting, and asks only about what cannot be saved', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openMacrosSettings(mainWindow);
	await settings.getByRole('button', { name: 'New macro', exact: true }).click();
	await settings.getByLabel('Macro name').fill('Pending Place Macro');
	await settings.getByLabel('Text to type').first().fill('typed and left');

	// The script had not been left: it is stored, without a question.
	await deviceTile(settings).click();
	await expect(deviceTile(settings)).toHaveAttribute('aria-pressed', 'true');
	const prompt = settings.getByRole('alertdialog');
	await expect(prompt).toHaveCount(0);
	await serverTile(settings, 'Local').click();
	await navItem(settings, 'Macros').click();
	await settings.locator('.macro-nav-item', { hasText: 'Pending Place Macro' }).getByRole('button').click();
	await expect(settings.getByLabel('Text to type').first()).toHaveValue('typed and left');

	await settings.getByLabel('Macro name').fill('');
	await deviceTile(settings).click();
	await expect(prompt).toContainText('Discard changes to your macros?');
	await expect(prompt).toContainText('A macro needs a name.');
	await expect(prompt.getByRole('button')).toHaveText(['Keep editing', 'Discard']);
	await prompt.getByRole('button', { name: 'Keep editing' }).click();
	await expect(serverTile(settings, 'Local')).toHaveAttribute('aria-pressed', 'true');
	await expect(navItem(settings, 'Macros')).toHaveAttribute('aria-current', 'true');
	await expect(settings.getByLabel('Macro name')).toHaveValue('');

	await deviceTile(settings).click();
	await prompt.getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(deviceTile(settings)).toHaveAttribute('aria-pressed', 'true');

	// Workflows are asked about the same way.
	await serverTile(settings, 'Local').click();
	await navItem(settings, 'Workflows').click();
	await settings.getByRole('button', { name: 'New workflow', exact: true }).click();
	await settings.getByLabel('Workflow name').fill('');
	await deviceTile(settings).click();
	await expect(prompt).toContainText('Discard changes to your workflows?');
	await prompt.getByRole('button', { name: 'Discard', exact: true }).click();
	await expect(deviceTile(settings)).toHaveAttribute('aria-pressed', 'true');
});

test('a narrow Settings window shows the rail as a row above the categories', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('device', 'appearance');
	await settings.setViewportSize({ width: 560, height: 820 });
	const shell = settings.locator('.settings-shell');
	await expect(shell).toHaveAttribute('data-settings-layout', 'narrow');
	// A narrow window opens on the page; going back shows the places and categories.
	await expect(settings.locator('.settings-rail')).toBeHidden();
	await expect(settingsBack(settings)).toHaveText(DEVICE_NAME);
	await settingsBack(settings).click();
	const rail = settings.locator('.settings-rail');
	await expect(rail).toBeVisible();
	// One row of tiles, above the search field and the categories.
	const tiles = await rail.locator('button').evaluateAll((buttons) =>
		buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
	);
	expect(new Set(tiles).size).toBe(1);
	const railBox = await rail.boundingBox();
	const searchBox = await settingsSearch(settings).boundingBox();
	const firstCategory = await settings.locator('[data-settings-category]').first().boundingBox();
	expect(railBox && searchBox && railBox.y + railBox.height <= searchBox.y + 1).toBe(true);
	expect(searchBox && firstCategory && searchBox.y + searchBox.height <= firstCategory.y + 1).toBe(true);
	await serverTile(settings, 'Local').click();
	await navItem(settings, 'Macros').click();
	await expect(settingsSidebar(settings)).toBeHidden();
});

// @covers settings-shortcuts-and-desktop-integration: Desktop diagnostics category
// @covers server-diagnostics: One diagnostics switch per server
test('a server has one diagnostics switch, off by default, and records where its page says', async ({
	appHarness,
	mainWindow,
}, testInfo) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'diagnostics');
	const record = settingsSwitch(settings, 'Record diagnostics');
	await expect(record).not.toBeChecked();
	const note = settings.getByText(/^This server writes its records to /u);
	await expect(note).toBeVisible();
	const folder = (await note.innerText()).replace('This server writes its records to ', '').trim();
	const recorded = async () => {
		const names = await readdir(folder).catch(() => []);
		const files = await Promise.all(
			names
				.filter((name) => name.endsWith('.jsonl'))
				.map((name) => readFile(join(folder, name), 'utf8').catch(() => '')),
		);
		return files.join('\n');
	};
	expect(await recorded()).not.toContain('local-server.diagnostics.started');

	await record.click();
	await expect(record).toBeChecked();
	await expect.poll(recorded).toContain('local-server.diagnostics.started');
	// Terminay Desktop follows its server: there is no second switch.
	await expect.poll(recorded).toContain('diagnostics.performance.enabled');
	for (const width of [960, 390]) {
		await settings.setViewportSize({ width, height: 844 });
		await settings.screenshot({ path: testInfo.outputPath(`diagnostics-${width}.png`) });
	}
	await settings.setViewportSize({ width: 1280, height: 873 });

	await record.click();
	await expect(record).not.toBeChecked();
	await expect.poll(recorded).toContain('local-server.diagnostics.stopped');
});
