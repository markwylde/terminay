import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * The connection button, its menu and the status bar's remote access item on
 * a fresh local workspace (#1329).
 *
 * They say the same thing about the server, in words (design-system rules 7
 * and 9): the button never calls "not exposed" Offline, a warning badge is
 * explained in the menu, the normal not-exposed state is not red and has a
 * word, and no internal capability id reaches the screen (rule 43).
 */

const connectionButton = (page: Page) =>
	page.getByRole('button', { name: /Open connection menu/u });
const connectionMenu = (page: Page) =>
	page.getByRole('menu', { name: 'Connection menu' });
const statusBar = (page: Page) => page.getByTestId('workspace-status-bar');
const remoteItem = (page: Page) =>
	statusBar(page).locator('.workspace-status-bar__remote');
/** A versioned capability id such as `server-desktop.v1`. */
const CAPABILITY_ID = /\b[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.v\d+\b/u;

async function resize(
	page: Page,
	electronApp: ElectronApplication,
	width: number,
	height: number,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate(
		(window, size) => {
			window.setBounds({ x: 0, y: 0, ...size });
		},
		{ width, height },
	);
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBeGreaterThan(width - 64);
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBeLessThanOrEqual(width);
}

function isRed(colour: string): boolean {
	const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(colour);
	if (!match) return false;
	const [red, green, blue] = match.slice(1).map(Number) as [
		number,
		number,
		number,
	];
	return red > 180 && green < 130 && blue < 130;
}

// @covers connections-and-client-hosts: Header server control presentation
// @covers connections-and-client-hosts: Connection diagnostics in the menu
// @covers workspace-status-bar: Remote access indicator
test('a fresh local workspace says its connection state in words', async ({
	electronApp,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	await resize(mainWindow, electronApp, 1280, 873);
	const button = connectionButton(mainWindow);
	await expect(button).toBeVisible();

	// The menu says Local is connected; the button must agree, and say that
	// the server is not exposed rather than calling it Offline.
	await button.click();
	const menu = connectionMenu(mainWindow);
	await expect(menu).toBeVisible();
	await expect(menu.getByText('Connected', { exact: true })).toBeVisible();
	// The remote access status arrives on its own; wait for it before reading
	// the name or looking for a badge.
	await expect
		.soft(button, 'button name says not exposed')
		.toHaveAttribute('aria-label', /not exposed/iu, { timeout: 10_000 });
	const name = (await button.getAttribute('aria-label')) ?? '';
	expect.soft(name, 'button name names the server').toMatch(/, Local,/u);
	expect
		.soft(await button.getAttribute('title'), 'tooltip matches the name')
		.toBe(name);
	expect
		.soft(name, 'button name while the menu says Connected')
		.not.toMatch(/offline/iu);
	expect.soft(name, 'button name').toMatch(/not exposed/iu);

	// A warning badge on the button is explained, in words, in the menu.
	const badge = button.locator('.remote-access-button__badge');
	if ((await badge.count()) > 0) {
		const warning = menu.locator('[data-connection-warning]');
		await expect
			.soft(warning, 'the menu explains the badge')
			.toBeVisible({ timeout: 2000 });
		const heading =
			(await warning.count()) === 0
				? ''
				: (
						(await warning
							.locator('[data-connection-warning-title]')
							.textContent()) ?? ''
					).trim();
		expect.soft(heading.length, 'warning title length').toBeGreaterThan(0);
		expect
			.soft(name.toLowerCase(), 'button name names the warning')
			.toContain(heading.toLowerCase() || 'a warning title');
	}

	// No internal capability id is shown.
	const menuText = (await menu.textContent()) ?? '';
	expect.soft(menuText, 'menu text').not.toMatch(CAPABILITY_ID);
	await mainWindow.keyboard.press('Escape');
	await expect(menu).toBeHidden();

	// The status bar's normal not-exposed state is a neutral dot alone; its
	// tooltip and accessible name say it in words.
	const item = remoteItem(mainWindow);
	await expect(item).toBeVisible();
	const dotColour = await item
		.locator('.workspace-status-bar__dot')
		.evaluate((dot) => getComputedStyle(dot).backgroundColor);
	expect.soft(isRed(dotColour), `dot colour ${dotColour}`).toBe(false);
	await expect.soft(item).toHaveClass(/workspace-status-bar__remote--not-exposed/u);
	await expect.soft(item).toHaveAttribute('title', 'Remote access, not exposed');
	await expect.soft(item).toHaveAccessibleName('Remote access, not exposed');
	await expect.soft(item).toHaveText('');
});

async function toggleStatusBar(page: Page): Promise<void> {
	await page.evaluate(() => {
		window.dispatchEvent(
			new CustomEvent('terminay-app-command', {
				detail: { command: 'toggle-status-bar' },
			}),
		);
	});
}

// The workspace has one (dark) appearance, so one set of screenshots.
test('screenshots of the connection button, menu and status bar', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const shot = async (name: string) => {
		const file = testInfo.outputPath('screenshots', `${name}.png`);
		await mainWindow.screenshot({ path: file });
		await testInfo.attach(name, { path: file, contentType: 'image/png' });
	};
	await resize(mainWindow, electronApp, 1280, 873);
	await expect(remoteItem(mainWindow)).toBeVisible();
	await shot('connection-1280');
	await connectionButton(mainWindow).click();
	await expect(connectionMenu(mainWindow)).toBeVisible();
	await shot('connection-1280-menu');
	await mainWindow.keyboard.press('Escape');
	await expect(connectionMenu(mainWindow)).toBeHidden();

	// A phone shows no header connection button; its status bar, once shown,
	// carries the same remote access dot and tooltip.
	await resize(mainWindow, electronApp, 390, 780);
	await expect(mainWindow.locator('[data-compact-chrome="true"]')).toBeVisible();
	await toggleStatusBar(mainWindow);
	await expect(remoteItem(mainWindow)).toBeVisible();
	await expect(remoteItem(mainWindow)).toHaveAttribute('title', 'Remote access, not exposed');
	await expect(remoteItem(mainWindow)).toHaveText('');
	await shot('connection-390');
});
