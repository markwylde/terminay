import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';

/**
 * Rule 54: each person arranges the status bar. Items sit in the bar, in the
 * popup at its end, or are not used; the arrangement saves as it changes on
 * this device, survives a reload, and Reset puts the defaults back.
 */

type Harness = {
	openSettingsWindow: (options: { page: Page; sectionId: string }) => Promise<Page>;
};

const bar = (page: Page) => page.getByTestId('workspace-status-bar');

/** The classes of the bar's own children, in the order they are drawn. */
async function barOrder(page: Page): Promise<string[]> {
	return bar(page).evaluate((footer) =>
		// The popup's button sits in a wrapper that only holds it to dark colours.
		Array.from(footer.querySelectorAll(':scope > :not(.tds-dark), :scope > .tds-dark > *')).map(
			(child) =>
				(child as HTMLElement).dataset.statusItem ??
				((child as HTMLElement).dataset.statusFiller === undefined ? undefined : 'filler') ??
				/workspace-status-bar__(focused|host|pixel|remote|more)/u.exec(child.className)?.[1] ??
				child.className,
		),
	);
}

function itemRow(settings: Page, id: string): Locator {
	return settings.locator(`[data-status-bar-item="${id}"]`);
}

async function choose(settings: Page, id: string, name: string, action: string): Promise<void> {
	await itemRow(settings, id).getByRole('button', { name }).click();
	await settings.getByRole('menuitem', { name: action, exact: true }).click();
}

async function placeOf(settings: Page, id: string): Promise<string | null> {
	return itemRow(settings, id).evaluate(
		(row) => row.closest('[data-status-bar-place]')?.getAttribute('data-status-bar-place') ?? null,
	);
}

// @covers workspace-status-bar: Items are arranged in Settings
// @covers workspace-status-bar: The popup opens from the end of the bar
// @covers workspace-status-bar: The status bar is made of items
test('status bar items are arranged in Settings, persist across a reload, and reset to the defaults', async ({
	appHarness,
	mainWindow,
}) => {
	test.setTimeout(120_000);
	const harness = appHarness as unknown as Harness;
	await expect(bar(mainWindow)).toBeVisible();

	// Nothing saved: the bar as it has always been, with no popup button.
	const untouched = await barOrder(mainWindow);
	expect(untouched[0]).toBe('focused');
	expect(untouched.at(-1)).toBe('remote');
	await expect(mainWindow.getByTestId('workspace-status-bar-more')).toHaveCount(0);

	const settings = await harness.openSettingsWindow({ page: mainWindow, sectionId: 'status-bar' });
	await expect(itemRow(settings, 'focused')).toBeVisible();
	await expect.poll(() => placeOf(settings, 'focused')).toBe('bar');
	await expect.poll(() => placeOf(settings, 'separator')).toBe('away');

	// Order: Devices moves to the start of the bar, one step at a time.
	for (let step = 0; step < 3; step += 1) {
		await choose(settings, 'remote', 'Devices', 'Move left');
	}
	await expect.poll(async () => (await barOrder(mainWindow))[0]).toBe('remote');
	// At the start there is no further left to go.
	await itemRow(settings, 'remote').getByRole('button', { name: 'Devices' }).click();
	await expect(settings.getByRole('menuitem', { name: 'Move left', exact: true })).toHaveCount(0);
	await settings.keyboard.press('Escape');

	// Placement: a Separator joins the bar, and the focused summary goes to the popup.
	await choose(settings, 'separator', 'Separator', 'Move to bar');
	await choose(settings, 'focused', 'Terminal or file', 'Move to popup');
	await expect.poll(() => placeOf(settings, 'focused')).toBe('popup');
	// Space pushes what follows to the end, and never goes to the popup.
	await itemRow(settings, 'space').getByRole('button', { name: 'Space' }).click();
	await expect(settings.getByRole('menuitem', { name: 'Move to popup', exact: true })).toHaveCount(0);
	await settings.keyboard.press('Escape');
	await expect(settings.locator('.settings-status')).toContainText('Saved');

	await expect
		.poll(() => barOrder(mainWindow))
		// Nothing in the bar takes the spare width, so a filler keeps the button at the end.
		.toEqual(['remote', 'pixel', 'separator', 'filler', 'more']);
	await expect(bar(mainWindow).locator('.workspace-status-bar__focused')).toHaveCount(0);

	// The popup opens from the button at the end of the bar and holds the item.
	const more = mainWindow.getByTestId('workspace-status-bar-more');
	const barBox = await bar(mainWindow).boundingBox();
	const moreBox = await more.boundingBox();
	expect(Math.round((moreBox?.x ?? 0) + (moreBox?.width ?? 0))).toBe(
		Math.round((barBox?.x ?? 0) + (barBox?.width ?? 0)),
	);
	await more.click();
	const popup = mainWindow.getByTestId('workspace-status-bar-popup');
	await expect(popup).toBeVisible();
	await expect(more).toHaveAttribute('aria-expanded', 'true');
	await expect(popup.locator('[data-status-item="focused"]')).toContainText('Terminal or file');
	await expect(popup.locator('.workspace-status-bar-popup__item')).toHaveCount(1);
	await expect(popup.locator('.workspace-status-bar__tab-title')).not.toBeEmpty();
	await mainWindow.keyboard.press('Escape');
	await expect(popup).toHaveCount(0);

	// The arrangement is this device's, and a reload keeps it.
	await settings.close();
	await mainWindow.reload();
	await expect(bar(mainWindow)).toBeVisible();
	await expect.poll(async () => (await barOrder(mainWindow))[0]).toBe('remote');
	await expect(mainWindow.getByTestId('workspace-status-bar-more')).toBeVisible();
	await expect(bar(mainWindow).locator('[data-status-item="separator"]')).toHaveCount(1);

	// Reset puts every item back where it was.
	const again = await harness.openSettingsWindow({ page: mainWindow, sectionId: 'status-bar' });
	await expect.poll(() => placeOf(again, 'focused')).toBe('popup');
	await again.getByRole('button', { name: 'Reset status bar' }).click();
	await expect.poll(() => placeOf(again, 'focused')).toBe('bar');
	await expect.poll(() => placeOf(again, 'separator')).toBe('away');
	await expect.poll(() => barOrder(mainWindow)).toEqual(untouched);
	await expect(mainWindow.getByTestId('workspace-status-bar-more')).toHaveCount(0);
	await again.close();
});

// @covers workspace-status-bar: Items are arranged in Settings
test('an item is dragged from the bar to the popup', async ({ appHarness, mainWindow }) => {
	const harness = appHarness as unknown as Harness;
	await expect(bar(mainWindow)).toBeVisible();
	const settings = await harness.openSettingsWindow({ page: mainWindow, sectionId: 'status-bar' });
	await itemRow(settings, 'remote').dragTo(
		settings.locator('[data-status-bar-place="popup"] .tds-card-part'),
	);
	await expect.poll(() => placeOf(settings, 'remote')).toBe('popup');
	await expect(mainWindow.getByTestId('workspace-status-bar-more')).toBeVisible();
	await expect(bar(mainWindow).locator('.workspace-status-bar__remote')).toHaveCount(0);
	// Dropped on an item, it goes before that item.
	await itemRow(settings, 'remote').dragTo(itemRow(settings, 'focused'));
	await expect.poll(async () => (await barOrder(mainWindow))[0]).toBe('remote');
	await settings.close();
});
