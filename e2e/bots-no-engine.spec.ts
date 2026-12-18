import { expect, test } from './fixtures';
import { prepareWindow, presentNativeRoute } from './support/app';

/**
 * Settings › Bots where the server has no container engine. Only bots.spec.ts
 * is given the fake engine, and the suite's container has no real one.
 */

// @covers terminay-bots: An unavailable engine is explained once
// @covers terminay-bots: The Engine row names what an unavailable engine needs
test('with no container engine, the Bots settings say so once and mark the engine as needing you', async ({
	mainWindow,
}, testInfo) => {
	await prepareWindow(mainWindow);
	const next = mainWindow.context().waitForEvent('page');
	await presentNativeRoute(
		mainWindow,
		`/?${new URLSearchParams({ auxiliary: 'settings', section: 'bots' })}`,
		'settings',
	);
	const settings = await next;
	await settings.waitForURL(
		(url) => url.protocol !== 'data:' && url.protocol !== 'about:',
	);
	await prepareWindow(settings);
	const engine = settings.locator('[data-terminay-settings-bots]');
	const note = engine.locator(
		'[data-terminay-bots-engine-reason="not-installed"]',
	);
	await expect(note).toBeVisible({ timeout: 20_000 });

	for (const [name, width, height] of [
		['1280', 1280, 873],
		['390', 390, 780],
	] as const) {
		await settings.setViewportSize({ width, height });
		await expect(note).toBeVisible();
		await settings.screenshot({
			path: testInfo.outputPath(`settings-bots-no-engine-${name}.png`),
		});
		await expect
			.soft(note)
			.toHaveText(
				'No container engine was found. Install Docker or Podman, then check again.',
			);
		const status = engine.locator('.tds-status').first();
		await expect.soft(status).toHaveText('Needs you, install an engine');
		await expect.soft(engine.getByText('None found')).toBeVisible();
		const mark = await status.locator('.tds-dot').boundingBox();
		expect.soft(mark?.height, 'the mark is a bare dash').toBeGreaterThanOrEqual(6);
		expect.soft(mark?.width).toBeGreaterThanOrEqual(6);
		expect(
			await settings.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).toBe(true);
	}
	await settings.close();
});
