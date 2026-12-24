import { keepReviewImages } from './support/review-images';
import type { ElectronApplication, Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { createStartedProject } from './support/project-start';
import { setDeviceAppearance } from './support/settings';

/**
 * Screenshots of Home, a project with terminals, a menu and Settings in each
 * appearance, at 1280 and 390 wide, for review. Each state is asserted before
 * it is captured.
 */

test.describe.configure({ timeout: 180_000 });

async function resize(page: Page, electronApp: ElectronApplication, width: number): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds({ x: 40, y: 40, width: next, height: next < 600 ? 844 : 820 });
	}, width);
	await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(width);
}

async function settle(page: Page): Promise<void> {
	await page.evaluate(() =>
		Promise.allSettled(
			document
				.getAnimations()
				.filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
				.map((animation) => animation.finished),
		),
	);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!keepReviewImages(testInfo)) return;
	await settle(page);
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function ground(locator: Locator): Promise<string> {
	return locator.first().evaluate((element) => getComputedStyle(element).backgroundColor);
}

/** Whether the first opaque ground at or above an element is light. */
async function isLightGround(locator: Locator): Promise<boolean> {
	return locator.first().evaluate((element) => {
		for (let node: Element | null = element; node; node = node.parentElement) {
			const [r, g, b, a = 1] = (getComputedStyle(node).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
			if (r === undefined || a < 0.9) continue;
			return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
		}
		return false;
	});
}

const DARK_APP = 'rgb(13, 16, 20)';
const LIGHT_APP = 'rgb(236, 238, 242)';

for (const scheme of ['dark', 'light'] as const) {
	// @covers appearance: Every screen follows the appearance
	test(`the app in the ${scheme} appearance at 1280 and 390`, async ({
		appHarness,
		electronApp,
		mainWindow,
	}, testInfo) => {
		// The system says the opposite, so only the appearance can be at work.
		await mainWindow.emulateMedia({ colorScheme: scheme === 'dark' ? 'light' : 'dark' });
		await setDeviceAppearance(mainWindow, scheme);
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-workspace--active .terminal-panel:visible')).toBeVisible();

		// 1280: a project with a terminal, a menu from its tab, Home and Settings.
		await resize(mainWindow, electronApp, 1280);
		await expect.poll(() => ground(mainWindow.locator('.app-shell'))).toBe(scheme === 'dark' ? DARK_APP : LIGHT_APP);
		await shot(mainWindow, testInfo, `${scheme}-1280-project`);

		await mainWindow.locator('.project-workspace--active .terminal-tab-title').first().click({ button: 'right' });
		const menu = mainWindow.locator('.context-menu').first();
		await expect(menu).toBeVisible();
		await expect.poll(() => isLightGround(menu)).toBe(scheme === 'light');
		await shot(mainWindow, testInfo, `${scheme}-1280-menu`);
		// A newly attached terminal can regain focus while its tab menu is
		// open. The menu gets the first Escape and the terminal gets the next.
		const input = mainWindow.locator('.project-workspace--active .xterm-helper-textarea').first();
		await input.focus();
		await expect(input).toBeFocused();
		await input.evaluate((element) => {
			element.addEventListener('keydown', (event) => {
				if (event instanceof KeyboardEvent && event.key === 'Escape')
					element.setAttribute('data-received-escape', 'true');
			}, { capture: true, once: true });
		});
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(input).not.toHaveAttribute('data-received-escape', 'true');
		await mainWindow.keyboard.press('Escape');
		await expect(input).toHaveAttribute('data-received-escape', 'true');

		await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
		await expect(mainWindow.locator('.home-view:not(.home-view--hidden)').first()).toBeVisible();
		await shot(mainWindow, testInfo, `${scheme}-1280-home`);

		const settings = await appHarness.openSettingsAt('device', 'appearance');
		await settings.emulateMedia({ colorScheme: scheme === 'dark' ? 'light' : 'dark' });
		await expect(settings.locator('html')).toHaveAttribute('data-tds-theme', scheme);
		await settings.setViewportSize({ width: 1280, height: 820 });
		await expect(settings.locator('.settings-shell')).toBeVisible();
		await expect(settings.getByRole('combobox', { name: 'Appearance', exact: true })).toHaveAttribute('data-value', scheme);
		await shot(settings, testInfo, `${scheme}-1280-settings`);
		await settings.setViewportSize({ width: 390, height: 844 });
		await shot(settings, testInfo, `${scheme}-390-settings`);
		await settings.close();

		// 390: the compact layout, its drawer and Home.
		await resize(mainWindow, electronApp, 390);
		const breadcrumb = mainWindow.locator('[data-compact-breadcrumb="true"]');
		await expect(breadcrumb).toBeVisible();
		await shot(mainWindow, testInfo, `${scheme}-390-home`);
		await breadcrumb.click();
		const drawer = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
		await expect(drawer).toBeVisible();
		await expect.poll(() => isLightGround(drawer)).toBe(scheme === 'light');
		await shot(mainWindow, testInfo, `${scheme}-390-drawer`);
		await drawer.locator('[data-compact-switcher-project]').first().click();
		await drawer.getByText('Terminal 1', { exact: true }).first().click();
		await expect(drawer).toBeHidden();
		await expect(mainWindow.locator('.project-workspace--active .terminal-panel:visible')).toBeVisible();
		await shot(mainWindow, testInfo, `${scheme}-390-project`);
	});
}
