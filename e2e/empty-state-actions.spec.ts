import type {
	ElectronApplication,
	Locator,
	Page,
	TestInfo,
} from '@playwright/test';
import { expect, test } from './fixtures';
import { activeHome, expectHomeSection, frontHomeTab } from './support/home-tabs';
import { openChildWindow } from './support/app';
import { settingsPageTitle } from './support/settings';

/**
 * Home's empty pages and widgets (#1338). Each says what is empty in one
 * sentence and offers exactly one action (design-system rule 41), on a wide
 * window and on a phone.
 */

const READY = 20_000;
const SIZES = {
	wide: { width: 1280, height: 873 },
	phone: { width: 390, height: 780 },
} as const;
type Size = keyof typeof SIZES;
type Section = 'home' | 'bots' | 'workflows' | 'recordings';

async function resize(
	page: Page,
	electronApp: ElectronApplication,
	size: Size,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds({ x: 0, y: 0, ...next });
	}, SIZES[size]);
	await expect(page.locator('[data-compact-chrome="true"]')).toHaveCount(
		size === 'phone' ? 1 : 0,
		{ timeout: READY },
	);
}

/** Opens a Home section from the wide sidebar, then takes the size asked for. */
async function openSection(
	page: Page,
	electronApp: ElectronApplication,
	section: Section,
	size: Size,
): Promise<Locator> {
	await resize(page, electronApp, 'wide');
	await page.getByRole('button', { name: 'Home', exact: true }).click();
	await expect(activeHome(page)).toBeVisible();
	await page
		.locator(`[data-terminay-home-section-tab="${section}"]`)
		.click();
	await expectHomeSection(page, section);
	await resize(page, electronApp, size);
	return frontHomeTab(page);
}

/** The empty state's one action, by its exact name. */
async function expectOneAction(empty: Locator, name: string): Promise<Locator> {
	await expect.soft(empty.getByRole('button')).toHaveCount(1);
	const action = empty.getByRole('button', { name, exact: true });
	await expect(action).toHaveCount(1);
	return action;
}

/** The shared empty state: the card's on a wide page, the phone page's own. */
const emptyState = (scope: Locator) =>
	scope.locator('.tds-empty, [data-compact-empty="true"]');

async function shot(page: Page, testInfo: TestInfo, name: string) {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

const recordSwitch = (page: Page) =>
	page.locator('[data-settings-field="recording.recordNewTerminals"]');

for (const size of ['wide', 'phone'] as const) {
	const width = SIZES[size].width;

	test.describe(`empty pages at ${width}px`, () => {
		// @covers workspace-dashboard: Workflows section loading and empty states
		test(`Workflows offers one action at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			const page = await openSection(mainWindow, electronApp, 'workflows', size);
			const empty = emptyState(page);
			await expect(empty).toContainText('No workflows yet');
			await shot(mainWindow, testInfo, `workflows-${width}`);
			const action = await expectOneAction(empty, 'Open Settings › Workflows');
			const settings = await openChildWindow(electronApp, () => action.click());
			await expect(settingsPageTitle(settings)).toHaveText('Workflows');
		});

		// @covers recording: An empty timeline offers Settings
		// @covers recording: Recordings screens are built from shared parts in cards
		test(`Recordings offers Settings › Recording and nothing to search at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			const page = await openSection(
				mainWindow,
				electronApp,
				'recordings',
				size,
			);
			const empty = emptyState(page);
			await expect(empty).toContainText('No recordings yet');
			await shot(mainWindow, testInfo, `recordings-${width}`);
			await expect.soft(page.getByPlaceholder('Search recordings')).toHaveCount(0);
			await expect
				.soft(page.getByRole('button', { name: 'Search', exact: true }))
				.toHaveCount(0);
			await expect.soft(page.getByText(/\d+ recordings?/u)).toHaveCount(0);
			await expect.soft(page.getByText(/^Updated/u)).toHaveCount(0);
			await expect.soft(page.getByRole('button', { name: /Refresh/u })).toHaveCount(0);
			// A phone keeps its updated time and Refresh in View options.
			await expect
				.soft(page.locator('[data-compact-view-options]'))
				.toHaveCount(0);
			const action = await expectOneAction(empty, 'Open Settings › Recording');
			const settings = await openChildWindow(electronApp, () => action.click());
			await expect(recordSwitch(settings)).toBeVisible();
		});

		// @covers terminay-bots: The empty Bots page offers one New bot
		test(`Bots offers New bot once at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			const page = await openSection(mainWindow, electronApp, 'bots', size);
			const empty = emptyState(page);
			await expect(empty).toContainText('No bots yet');
			await shot(mainWindow, testInfo, `bots-${width}`);
			const create = page.getByRole('button', { name: 'New bot', exact: true });
			await expect(create).toHaveCount(1);
			// Wide, it is the header's primary; on a phone, the empty state's.
			await expect(
				empty.getByRole('button', { name: 'New bot', exact: true }),
			).toHaveCount(size === 'wide' ? 0 : 1);
			await create.click();
			await expect(
				mainWindow.locator('[data-terminay-bots-new-dialog]'),
			).toBeVisible();
		});

		// @covers workspace-dashboard: Empty Home widgets offer one action
		test(`Home's empty widgets offer one action each at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			const page = await openSection(mainWindow, electronApp, 'home', size);
			const widget = (id: string) =>
				page.locator(`[data-terminay-home-widget="${id}"]`);
			await expect(emptyState(widget('workflows'))).toBeVisible();
			await expect(emptyState(widget('run-history'))).toBeVisible();
			await shot(mainWindow, testInfo, `home-${width}`);
			for (const [id, name] of [
				['bots', 'Create a bot'],
				['automations', 'Create an automation'],
				['workflows', 'Open Settings › Workflows'],
				['run-history', 'Open automations'],
			] as const) {
				const empty = emptyState(widget(id));
				await expect.soft(empty.getByRole('button'), id).toHaveCount(1);
				await expect
					.soft(empty.getByRole('button', { name, exact: true }), id)
					.toHaveCount(1);
			}

			await emptyState(widget('run-history')).getByRole('button').click();
			await expectHomeSection(mainWindow, 'automations');

			await openSection(mainWindow, electronApp, 'home', size);
			const settings = await openChildWindow(electronApp, () =>
				emptyState(widget('workflows')).getByRole('button').click(),
			);
			await expect(settingsPageTitle(settings)).toHaveText('Workflows');
		});
	});
}
