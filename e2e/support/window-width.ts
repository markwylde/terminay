import type { ElectronApplication, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Runs `body` with the window `width` pixels wide, then puts the window back
 * at the size it had. The page has laid out at the new width before `body`.
 */
export async function atWindowWidth<T>(
	electronApp: ElectronApplication,
	page: Page,
	width: number,
	body: () => Promise<T>,
): Promise<T> {
	const nativeWindow = await electronApp.browserWindow(page);
	const before = await nativeWindow.evaluate((window) => window.getBounds());
	const innerBefore = await page.evaluate(() => window.innerWidth);
	await nativeWindow.evaluate((window, next) => window.setBounds(next), { ...before, width });
	await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(width);
	try {
		return await body();
	} finally {
		await nativeWindow.evaluate((window, next) => window.setBounds(next), before);
		await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(innerBefore);
	}
}
