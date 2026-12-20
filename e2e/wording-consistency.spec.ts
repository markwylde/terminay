import type { ElectronApplication, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	openChildWindow,
	openMacroLauncher,
	presentNativeRoute,
	sendAppCommand,
} from './support/app';
import { settingsCategory, settingsSearch, shortcutRow } from './support/settings';

const commandBar = (page: Page) =>
	page.getByRole('dialog', { name: 'Command bar' });
const title = (page: Page, name: string) =>
	commandBar(page)
		.locator('.macro-launcher-item-title')
		.filter({ hasText: new RegExp(`^${name}$`, 'u') })
		.first();
// A Home tab stays mounted behind the one in front, so only the visible one counts.
const tabsPage = (page: Page) =>
	page.locator(
		'[data-terminay-home-active="true"] [data-terminay-home-tab-visible="true"] [data-terminay-dashboard]',
	);

async function shoot(page: Page, info: TestInfo, name: string): Promise<void> {
	for (const colorScheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme });
		await page.screenshot({
			animations: 'disabled',
			path: info.outputPath('screenshots', `${name}-${colorScheme}.png`),
		});
	}
	await page.emulateMedia({ colorScheme: null });
}

async function openSettings(
	electronApp: ElectronApplication,
	mainWindow: Page,
	category: string,
): Promise<Page> {
	const settings = await openChildWindow(electronApp, () =>
		presentNativeRoute(mainWindow, '/?auxiliary=settings', 'settings'),
	);
	await settingsCategory(settings, category).click();
	return settings;
}

/** A project in front, with Home last left on Bots rather than Tabs. */
async function leaveHomeOnBots(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Home', exact: true }).click();
	await page.locator('[data-terminay-home-section-tab="bots"]').click();
	await expect(tabsPage(page)).toHaveCount(0);
	await page.locator('.project-tab').first().click();
	await expect(page.locator('.app-shell')).not.toHaveAttribute(
		'data-terminay-selected-view',
		'home',
	);
}

// @covers settings-shortcuts-and-desktop-integration: Show tabs command
test('Show tabs opens the Tabs page by command and from the Command bar', async ({
	mainWindow,
}) => {
	await leaveHomeOnBots(mainWindow);
	await sendAppCommand(mainWindow, 'show-dashboard');
	await expect(tabsPage(mainWindow)).toBeVisible();

	await leaveHomeOnBots(mainWindow);
	await openMacroLauncher(mainWindow);
	const search = mainWindow.getByPlaceholder('Search commands…');
	// Either spelling finds a command, and so does a page's name.
	for (const [words, name] of [
		['color', 'Edit active tab'],
		['colour', 'Edit active tab'],
		['macros', 'Show macros'],
	] as const) {
		await search.fill(words);
		await expect(title(mainWindow, name)).toBeVisible();
	}
	await search.fill('');
	await title(mainWindow, 'Show tabs').click();
	await expect(commandBar(mainWindow)).toHaveCount(0);
	await expect(tabsPage(mainWindow)).toBeVisible();
	// The open tab came to the front; there is not a second one.
	await expect(mainWindow.locator('[data-terminay-home-tab="section:tabs"]')).toHaveCount(1);
});

// @covers settings-shortcuts-and-desktop-integration: Commands that open a page are named after it
test('the Command bar and View menu name pages the same way', async ({
	electronApp,
	mainWindow,
}, info) => {
	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	await openMacroLauncher(mainWindow);
	await shoot(mainWindow, info, 'command-bar-home');
	for (const name of ['Show tabs', 'Show workflows', 'Show recordings', 'Show settings'])
		await expect(title(mainWindow, name)).toHaveCount(1);
	for (const name of ['Show dashboard', 'Recordings', 'Settings'])
		await expect(title(mainWindow, name)).toHaveCount(0);

	// Someone looking for the old name still finds it.
	await mainWindow.getByPlaceholder('Search commands…').fill('dashboard');
	await expect(title(mainWindow, 'Show tabs')).toBeVisible();

	const view = await electronApp.evaluate(({ Menu }) =>
		Menu.getApplicationMenu()
			?.items.find((item) => item.label === 'View')
			?.submenu?.items.map((item) => item.label),
	);
	expect(view).toContain('Show tabs');
});

// @covers design-system: Interface text uses one spelling of colour
test('Theme settings spell it colour throughout', async ({
	electronApp,
	mainWindow,
}, info) => {
	const settings = await openSettings(electronApp, mainWindow, 'Theme');
	await expect(settings.getByText('Custom colour').first()).toBeVisible();
	await shoot(settings, info, 'settings-theme');
	const words = await settings
		.locator('[data-settings-field]')
		.evaluateAll((fields) => fields.map((field) => field.textContent ?? ''));
	expect(words.length).toBeGreaterThan(10);
	expect(words.filter((text) => /\bcolors?\b/iu.test(text))).toEqual([]);

	// The other spelling still finds them.
	await settingsSearch(settings).fill('text color');
	// Both palettes, Dark and Light, have a foreground.
	await expect(settings.getByText('Foreground', { exact: true })).toHaveCount(2);
	await expect(
		settings
			.getByRole('form', { name: 'Theme › Surface' })
			.getByText('Foreground', { exact: true }),
	).toBeVisible();
	await expect(settings.getByText('No settings match.')).toHaveCount(0);
});

// @covers settings-shortcuts-and-desktop-integration: A command with no shortcut says Not set
test('a command with no shortcut says Not set', async ({
	electronApp,
	mainWindow,
}, info) => {
	const settings = await openSettings(electronApp, mainWindow, 'Shortcuts');
	await expect(shortcutRow(settings, /^New terminal tab/u)).toBeVisible();
	await shoot(settings, info, 'settings-shortcuts');
	const unset = settings.locator('[data-shortcut=""] .tds-row-value');
	const words = await unset.allTextContents();
	expect(words.length).toBeGreaterThan(3);
	expect([...new Set(words)]).toEqual(['Not set']);
});
