import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import {
	advanceRendererClock,
	holdRendererClock,
	releaseRendererClock,
} from './support/renderer-clock';
import { reviewImage } from './support/review-images';

const recoveryHeading = 'Terminay couldn’t load';
const progressMessage = 'Still loading the workspace…';

test.use({ browserWorkspaceCsp: true });

// @covers connections-and-client-hosts: Startup failure recovery
test('a failed server entry request offers keyboard recovery', async ({
	browserWorkspace,
	page,
}, testInfo) => {
	await page.setViewportSize({ width: 1120, height: 780 });
	await page.emulateMedia({ colorScheme: 'dark' });
	const { url, entry } = await prepareStartup(page, browserWorkspace);

	await page.route(entry, (route) => route.abort('failed'));
	const [, response] = await Promise.all([
		page.waitForEvent('requestfailed', (request) => request.url() === entry),
		page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }),
	]);

	const heading = page.getByRole('heading', { name: recoveryHeading });
	await expect(heading).toBeVisible({
		timeout: 12_500,
	});
	expect(response?.headers()['content-security-policy']).toContain(
		"script-src 'self'",
	);
	await expect(
		page.getByText('Check your connection and reload the workspace.'),
	).toBeVisible();
	await expect(
		page.getByRole('main').locator('[aria-busy="true"]'),
	).toHaveCount(0);
	await reviewImage(page, testInfo, 'entry-recovery-desktop');
	const reload = page.getByRole('button', { name: 'Reload' });
	await page.keyboard.press('Tab');
	await expect(reload).toBeFocused();
	await expect(reload).toHaveCSS('outline-style', 'solid');

	await Promise.all([
		page.waitForEvent('domcontentloaded'),
		page.keyboard.press('Enter'),
	]);
	await expect(heading).toBeVisible();

	await page.unroute(entry);
	await page.keyboard.press('Tab');
	await expect(reload).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('.project-tabbar')).toBeVisible({
		timeout: 15_000,
	});
});

for (const outcome of ['loads', 'fails'] as const) {
	// @covers connections-and-client-hosts: Startup failure recovery
	test(`a slow server entry shows progress and then ${outcome}`, async ({
		browserWorkspace,
		page,
	}, testInfo) => {
		test.setTimeout(45_000);
		const { url, entry } = await prepareStartup(page, browserWorkspace);
		const releaseEntry = Promise.withResolvers<void>();
		await page.route(entry, async (route) => {
			await releaseEntry.promise;
			if (outcome === 'loads') await route.continue();
			else await route.abort('failed');
		});

		await holdRendererClock(page);
		const progress = page.getByRole('status');
		try {
			await page.goto(url, { waitUntil: 'commit', timeout: 15_000 });
			await expect(
				page.getByRole('progressbar', { name: 'Loading Terminay' }),
			).toBeVisible();
			await advanceRendererClock(page, 9_999);
			await expect(progress).toBeEmpty();
			await advanceRendererClock(page, 1);
			await expect(progress).toHaveText(progressMessage);
			await expect(page.getByRole('button', { name: 'Reload' })).toBeHidden();
			if (outcome === 'loads')
				await reviewImage(page, testInfo, 'slow-entry-progress');
		} finally {
			releaseEntry.resolve();
			await releaseRendererClock(page);
		}

		await expectEntryOutcome(page, outcome);
	});
}

const lateMarkupCases = [
	[
		'slow entry progress appears when the status markup arrives after the deadline',
		'fails',
	],
	['late startup progress clears when the entry loads', 'loads'],
	[
		'an early entry failure keeps late startup progress empty',
		'fails before markup',
	],
] as const;

for (const [name, outcome] of lateMarkupCases) {
	// @covers connections-and-client-hosts: Startup failure recovery
	test(name, async ({ browserWorkspace, page }) => {
		const { url, entry } = await prepareStartup(page, browserWorkspace);
		const gate = new URL('./hold-entry-markup.js', url).href;
		const releaseMarkup = Promise.withResolvers<void>();
		const releaseEntry = Promise.withResolvers<void>();
		await page.route(url, async (route) => {
			const response = await route.fetch();
			const html = await response.text();
			await route.fulfill({
				response,
				body: html.replace(
					'<body>',
					`<body><span data-testid="before-entry-markup"></span><script src="${gate}"></script>`,
				),
			});
		});
		await page.route(gate, async (route) => {
			await releaseMarkup.promise;
			await route.fulfill({ contentType: 'text/javascript', body: '' });
		});
		await page.route(entry, async (route) => {
			await releaseEntry.promise;
			if (outcome === 'loads') {
				// This case exercises the native module load event. The normal
				// document above also verifies that the workspace connects.
				await route.fulfill({
					contentType: 'text/javascript',
					body: 'export {};',
				});
			} else {
				await route.abort('failed');
			}
		});

		await holdRendererClock(page);
		const progress = page.getByRole('status');
		try {
			await page.goto(url, { waitUntil: 'commit' });
			// The observer has run. The parser is held before the loading markup.
			await expect(page.getByTestId('before-entry-markup')).toBeAttached();
			await expect(progress).toHaveCount(0);
			await advanceRendererClock(page, 10_000);
			if (outcome === 'fails before markup') {
				// Dispatch the module's load error while the parser is still held.
				await page
					.locator('#terminay-entry-observer ~ script[type="module"][src]')
					.dispatchEvent('error');
			}
			releaseMarkup.resolve();
			if (outcome === 'fails before markup') await expect(progress).toBeEmpty();
			else await expect(progress).toHaveText(progressMessage);
		} finally {
			releaseMarkup.resolve();
			releaseEntry.resolve();
			await releaseRendererClock(page);
		}

		if (outcome === 'loads') {
			await expect(progress).toBeEmpty();
			await expect(page.getByRole('button', { name: 'Reload' })).toBeHidden();
		} else {
			await expectEntryOutcome(page, 'fails');
		}
	});
}

async function expectEntryOutcome(page: Page, outcome: 'loads' | 'fails') {
	if (outcome === 'loads') {
		await expect(page.locator('.project-tabbar')).toBeVisible({
			timeout: 15_000,
		});
	} else {
		await expect(
			page.getByRole('alert').getByRole('heading', { name: recoveryHeading }),
		).toBeVisible();
		await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible();
	}
	await expect(page.getByText(progressMessage)).toBeHidden();
}

test.describe('phone entry recovery', () => {
	test.use({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 1,
		isMobile: true,
		hasTouch: true,
		colorScheme: 'dark',
	});

	// @covers connections-and-client-hosts: Startup failure recovery
	test('the recovery action fits a phone and responds to touch', async ({
		browserWorkspace,
		page,
	}, testInfo) => {
		const { url, entry } = await prepareStartup(page, browserWorkspace);
		await page.route(entry, (route) => route.abort('failed'));
		await page.goto(url, { timeout: 15_000 });

		await expect(
			page.getByRole('heading', { name: recoveryHeading }),
		).toBeVisible();
		const reload = page.getByRole('button', { name: 'Reload' });
		await expect(reload).toBeInViewport();
		expect((await reload.boundingBox())?.height).toBeGreaterThanOrEqual(44);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth),
		).toBe(390);
		await reviewImage(page, testInfo, 'entry-recovery-phone');
		await page.emulateMedia({ colorScheme: 'light' });
		await expect(page.getByRole('main')).toHaveCSS(
			'background-color',
			'rgb(245, 246, 248)',
		);
		await expect(page.locator('body')).toHaveCSS(
			'background-color',
			'rgb(245, 246, 248)',
		);
		await reviewImage(page, testInfo, 'entry-recovery-phone-light');

		await page.unroute(entry);
		await reload.tap();
		await expect(page.locator('.project-tabbar')).toBeVisible({
			timeout: 15_000,
		});
	});
});

async function prepareStartup(
	page: Page,
	workspace: { origin: string; initScript: string },
) {
	const url = new URL('/server.html', workspace.origin).href;
	const html = await readFile('dist-web/server.html', 'utf8');
	const entryPath = /<script\b[^>]*type="module"[^>]*src="([^"]+)"/u.exec(
		html,
	)?.[1];
	if (entryPath === undefined)
		throw new Error('The production server entry is missing');
	await page.addInitScript({ content: workspace.initScript });
	return { url, entry: new URL(entryPath, url).href };
}
