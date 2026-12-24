import type { Locator, Page, TestInfo } from '@playwright/test';

// These galleries are for human inspection. Assertions that read pixels and
// Playwright's on-failure capture are independent of gallery retention.
export function keepReviewImages(info: Pick<TestInfo, 'config'>): boolean {
	return info.config.preserveOutput === 'always';
}

export async function reviewImage(target: Page | Locator, info: TestInfo, name: string) {
	if (!keepReviewImages(info)) return;
	const path = info.outputPath('screenshots', `${name}.png`);
	await target.screenshot({ path });
	await info.attach(name, { path, contentType: 'image/png' });
}

export async function saveReviewImage(page: Page, info: TestInfo, ...path: string[]) {
	if (keepReviewImages(info)) await page.screenshot({ path: info.outputPath(...path) });
}
