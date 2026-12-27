import { expect, OWN_APP, test } from './fixtures';
import { openChildWindow, presentNativeRoute } from './support/app';
import { afterRendererTasks } from './support/renderer-clock';

const ROUTE = '/?auxiliary=performance-log';

// @covers local-desktop-diagnostics: Performance Log window
test('opens the Performance log window and shows the startup breakdown', async ({
	electronApp,
	mainWindow,
}) => {
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});

	await expect(
		performanceWindow.getByRole('heading', { name: 'Startup' }),
	).toBeVisible();
	await expect(
		performanceWindow.getByRole('heading', { name: 'This application' }),
	).toBeVisible();
	await expect(
		performanceWindow.getByRole('heading', { name: 'Terminals' }),
	).toBeVisible();

	// Every startup phase Desktop recorded is present with a duration, and the
	// slowest one is named so a slow launch is identifiable without a log file.
	const phases = performanceWindow.locator('.perf-phase-row');
	await expect(phases.first()).toBeVisible();
	expect(await phases.count()).toBeGreaterThan(1);
	await expect(
		performanceWindow.locator('.perf-summary-stat--slow'),
	).toBeVisible();

	// The dominant phase is called out rather than left for the reader to find.
	await expect(
		performanceWindow.locator('.perf-phase-row--dominant'),
	).toHaveCount(1);
});

test('the Performance log window is reused rather than duplicated', async ({
	electronApp,
	mainWindow,
}) => {
	const first = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});
	await expect(first.getByRole('heading', { name: 'Startup' })).toBeVisible();

	const windowCount = () =>
		electronApp.evaluate(
			({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
		);
	const before = await windowCount();
	// The request is answered once the host has presented the route, so a
	// window it made for it is there by the time it returns.
	await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	expect(await windowCount()).toBe(before);
});

test('a startup sub-phase expands to its recorded detail', async ({
	electronApp,
	mainWindow,
}) => {
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});

	const expandable = performanceWindow
		.locator('.perf-phase-row[aria-expanded="false"]')
		.first();
	if ((await expandable.count()) === 0) {
		// Sub-phases are recorded opportunistically; nothing to expand is valid.
		return;
	}
	await expandable.click();
	await expect(
		performanceWindow.locator('.perf-subphases').first(),
	).toBeVisible();
});

// It counts the application's processes, and one an earlier test started may
// still be ending.
test('live samples arrive without enabling the opt-in collector', { tag: OWN_APP }, async ({
	electronApp,
	mainWindow,
}) => {
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});

	// The process table is populated from the lightweight collector, which runs
	// only while this window is open and never writes an artifact.
	const processRows = performanceWindow
		.locator('.perf-section')
		.filter({ hasText: 'This application' })
		.locator('tbody tr');
	await expect(processRows.first()).toBeVisible({ timeout: 10_000 });

	// A second sample must replace the first rather than accumulate. The
	// window is sent each sample as it is taken; once two more have come and
	// been drawn, the table is the latest one's.
	const firstCount = await processRows.count();
	await performanceWindow.evaluate(() => {
		const state = window as unknown as { samplesSeen: number };
		state.samplesSeen = 0;
		(
			window.terminayHost as unknown as {
				subscribeEvent(
					listener: (message: { event: { type: string } }) => void,
				): void;
			}
		).subscribeEvent((message) => {
			if (message.event.type === 'diagnostics.performance-snapshot.changed')
				state.samplesSeen += 1;
		});
	});
	await expect
		.poll(() =>
			performanceWindow.evaluate(
				() => (window as unknown as { samplesSeen: number }).samplesSeen,
			),
		)
		.toBeGreaterThanOrEqual(2);
	await afterRendererTasks(performanceWindow);
	expect(await processRows.count()).toBe(firstCount);
});

test('a terminal without local usage states why instead of showing zero', async ({
	electronApp,
	mainWindow,
}) => {
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});

	// By its name: the Startup section's text can mention terminals too.
	const terminals = performanceWindow.getByRole('region', {
		name: 'Terminals',
		exact: true,
	});
	await expect(terminals).toBeVisible();

	// Whatever the state, the section never presents an unmeasured terminal as
	// zero: an unavailable row states its reason and shows an em dash, never 0.
	const unavailable = terminals.locator('.perf-sub.perf-unavailable');
	for (let index = 0; index < (await unavailable.count()); index += 1) {
		const row = terminals.locator('tbody tr').filter({
			has: unavailable.nth(index),
		});
		await expect(row.locator('.perf-numeric').first()).toHaveText('—');
		await expect(unavailable.nth(index)).toContainText('·');
	}
});

test('a phase row with no sub-phases stays flat under the pointer', async ({
	electronApp,
	mainWindow,
}) => {
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});
	await expect(
		performanceWindow.locator('.perf-phase-row').first(),
	).toBeVisible();

	// The shared stylesheet paints a dark background on `button:hover` without
	// guarding against disabled buttons, so a row with nothing to expand must
	// explicitly stay transparent.
	const inert = performanceWindow.locator('.perf-phase-row:disabled').first();
	await inert.hover();
	await expect(inert).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

/** macOS draws the traffic lights over a native auxiliary window's content at
 * (14, 12); Settings keeps a 28px band clear for them. */
const MAC_TRAFFIC_LIGHT_BAND_PX = 28;

/** The Performance window's own document root, which the renderer stamps with
 * the native title bar it draws under. Linux and Windows auxiliary windows have
 * an ordinary frame and no stamp. */
async function stampNativeTitlebar(
	page: import('@playwright/test').Page,
	kind: 'mac' | null,
): Promise<void> {
	await page.evaluate((value) => {
		const root = document.querySelector('.connected-web-native-auxiliary');
		if (root === null) throw new Error('native auxiliary root is missing');
		if (value === null) root.removeAttribute('data-native-titlebar');
		else root.setAttribute('data-native-titlebar', value);
		// Linux cannot draw the real traffic lights, so screenshots show
		// stand-ins where macOS puts them (trafficLightPosition 14, 12).
		document.querySelector('[data-e2e-traffic-lights]')?.remove();
		if (value !== 'mac') return;
		const lights = document.createElement('div');
		lights.dataset.e2eTrafficLights = '';
		lights.style.cssText =
			'position:fixed;left:14px;top:12px;display:flex;gap:8px;z-index:2147483647;pointer-events:none';
		for (const color of ['#ff5f57', '#febc2e', '#28c840']) {
			const light = document.createElement('span');
			light.style.cssText = `width:12px;height:12px;border-radius:50%;background:${color}`;
			lights.append(light);
		}
		document.body.append(lights);
	}, kind);
}

// @covers settings-shortcuts-and-desktop-integration: Auxiliary windows reserve the macOS traffic-light band only while it is shown
test('the Performance header sits below the macOS traffic lights and nowhere else', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	test.setTimeout(90_000);
	const performanceWindow = await openChildWindow(electronApp, async () => {
		await presentNativeRoute(mainWindow, ROUTE, 'performance-log');
	});
	const header = performanceWindow.locator('.perf-window .tds-hd').first();
	const title = header.locator('.tds-hd-title');
	await expect(title).toHaveText('Performance');

	// macOS: the traffic lights are drawn over the top-left of the page, so the
	// title must start below their band, and the band must move the window.
	await stampNativeTitlebar(performanceWindow, 'mac');
	await afterRendererTasks(performanceWindow);
	for (const colorScheme of ['dark', 'light'] as const) {
		await performanceWindow.emulateMedia({ colorScheme });
		await performanceWindow.screenshot({
			path: testInfo.outputPath(`performance-header-mac-${colorScheme}.png`),
			clip: { x: 0, y: 0, width: 640, height: 160 },
		});
	}
	const macTitle = await title.boundingBox();
	const macHeaderRegion = await header.evaluate((element) =>
		getComputedStyle(element).getPropertyValue('-webkit-app-region'),
	);

	// Linux and Windows: a framed window has no controls over the page, so no
	// band is reserved and the header keeps its place at the top.
	await stampNativeTitlebar(performanceWindow, null);
	await afterRendererTasks(performanceWindow);
	for (const colorScheme of ['dark', 'light'] as const) {
		await performanceWindow.emulateMedia({ colorScheme });
		await performanceWindow.screenshot({
			path: testInfo.outputPath(`performance-header-framed-${colorScheme}.png`),
			clip: { x: 0, y: 0, width: 640, height: 160 },
		});
	}
	const framedHeader = await header.boundingBox();
	const framedTitle = await title.boundingBox();

	// Assert only once both layouts are captured, so a failure still leaves
	// the screenshots of each.
	expect(macTitle?.y ?? 0).toBeGreaterThanOrEqual(MAC_TRAFFIC_LIGHT_BAND_PX);
	expect(macHeaderRegion).toBe('drag');
	expect(framedHeader?.y ?? -1).toBe(0);
	expect(framedTitle?.y ?? MAC_TRAFFIC_LIGHT_BAND_PX).toBeLessThan(
		MAC_TRAFFIC_LIGHT_BAND_PX,
	);
});
