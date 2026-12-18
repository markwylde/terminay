import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { activeHome, frontHomeTab, frontHomeTabId } from './support/home-tabs';

/**
 * Home's tab strip when more tabs are open than fit (#1325).
 *
 * Tabs never scroll (design-system rules 13 and 51): the strip shows the tabs
 * that fit whole, and the rest wait in its overflow menu. Opening something
 * that already has a tab brings that tab forward instead of adding another.
 */

type Section =
	| 'home'
	| 'whatsNew'
	| 'tabs'
	| 'bots'
	| 'automations'
	| 'workflows'
	| 'recordings'
	| 'pullRequests'
	| 'issues';

const SECTIONS: readonly Section[] = [
	'home',
	'whatsNew',
	'tabs',
	'bots',
	'automations',
	'workflows',
	'recordings',
	'pullRequests',
	'issues',
];

const homeControl = (page: Page) =>
	page.getByRole('button', { name: 'Home', exact: true });
const sectionLink = (page: Page, section: Section) =>
	page.locator(`[data-terminay-home-section-tab="${section}"]`);
/** Home's tab row: the strip, not the overflow menu's copy of its chips. */
const tabRow = (page: Page) =>
	page.locator('[data-terminay-home-tabs] .dv-tabs-container').first();
const stripChips = (page: Page) =>
	page.locator(
		'[data-terminay-home-tabs] .dv-tabs-container [data-terminay-home-tab]',
	);
const overflowButton = (page: Page) =>
	page.locator('[data-terminay-home-tabs] .dv-tabs-overflow-dropdown-root');
const overflowMenu = (page: Page) =>
	page.locator('.dv-tabs-overflow-container');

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
	// The window's frame, if any, takes a little of its width.
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBeGreaterThan(width - 64);
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBeLessThanOrEqual(width);
}

/** Opens every section the sidebar offers; returns those it offered. */
async function openEverySection(page: Page): Promise<Section[]> {
	await homeControl(page).click();
	await expect(activeHome(page)).toBeVisible();
	const offered: Section[] = [];
	for (const section of SECTIONS) {
		const link = sectionLink(page, section);
		if ((await link.count()) === 0) continue;
		offered.push(section);
		await link.click();
		await expect(activeHome(page)).toHaveAttribute(
			'data-terminay-home-view',
			section,
		);
	}
	return offered;
}

type RowState = Readonly<{
	overflowX: string;
	scrollbarHeight: number;
	scrollLeft: number;
	shown: readonly string[];
	clipped: readonly string[];
	hidden: readonly string[];
}>;

/**
 * Where each of the strip's tabs is: wholly shown, cut by the row's edge, or
 * not drawn at all. A tab that is not drawn is one the overflow menu holds.
 */
function readRow(page: Page): Promise<RowState> {
	return tabRow(page).evaluate((row) => {
		const box = row.getBoundingClientRect();
		const shown: string[] = [];
		const clipped: string[] = [];
		const hidden: string[] = [];
		for (const chip of row.querySelectorAll<HTMLElement>(
			'[data-terminay-home-tab]',
		)) {
			const id = chip.getAttribute('data-terminay-home-tab') ?? '';
			const tab = chip.closest<HTMLElement>('.dv-tab') ?? chip;
			const rect = tab.getBoundingClientRect();
			const style = getComputedStyle(tab);
			if (
				rect.width === 0 ||
				style.visibility === 'hidden' ||
				style.display === 'none'
			) {
				hidden.push(id);
				continue;
			}
			const visibleLeft = Math.max(rect.left, box.left);
			const visibleRight = Math.min(rect.right, box.right);
			if (visibleRight - visibleLeft <= 0) hidden.push(id);
			else if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5)
				clipped.push(id);
			else shown.push(id);
		}
		return {
			overflowX: getComputedStyle(row).overflowX,
			// A horizontal scrollbar takes its height out of the row's client box.
			scrollbarHeight: row.offsetHeight - row.clientHeight,
			scrollLeft: row.scrollLeft,
			shown,
			clipped,
			hidden,
		};
	});
}

/** The number the overflow control shows; 0 when there is no control. */
async function menuCount(page: Page): Promise<number> {
	if ((await overflowButton(page).count()) === 0) return 0;
	const text = (await overflowButton(page).textContent()) ?? '';
	return Number(text.replace(/\D/g, '') || '0');
}

/**
 * The row once it has been fitted, a frame after its tabs change: nothing
 * scrolls or is cut, the menu counts exactly the tabs the row leaves out,
 * and `front`, when named, is one the row shows.
 */
async function expectTidyRow(page: Page, front?: string): Promise<RowState> {
	const settled = async () => {
		const row = await readRow(page);
		return (
			row.scrollbarHeight === 0 &&
			row.scrollLeft === 0 &&
			row.clipped.length === 0 &&
			(front === undefined || row.shown.includes(front)) &&
			(await menuCount(page)) === row.hidden.length
		);
	};
	await expect
		.poll(settled)
		.toBe(true)
		.catch(() => undefined);
	const state = await readRow(page);
	expect(state.scrollbarHeight, 'the tab row draws no scrollbar').toBe(0);
	expect(state.scrollLeft, 'the tab row is not scrolled').toBe(0);
	expect(state.clipped, 'no tab is cut by the row edge').toEqual([]);
	expect(state.overflowX, 'the tab row cannot scroll').toBe('hidden');
	if (front !== undefined)
		expect(state.shown, 'the tab in front is in the row').toContain(front);
	expect(await menuCount(page), 'the menu counts the tabs left out').toBe(
		state.hidden.length,
	);
	return state;
}

test.describe('Home tab strip overflow', () => {
	// @covers workspace-dashboard: Home tab strip never scrolls
	test('every section open at 1280px: no scrollbar, no cut tabs, the rest in the overflow menu', async ({
		electronApp,
		mainWindow,
	}) => {
		await resize(mainWindow, electronApp, 1280, 873);
		const offered = await openEverySection(mainWindow);
		expect(offered.length).toBeGreaterThanOrEqual(7);
		await expect(stripChips(mainWindow)).toHaveCount(offered.length);

		const state = await expectTidyRow(mainWindow);
		// More is open than fits, so some tabs wait in the menu.
		expect(state.hidden.length).toBeGreaterThan(0);
		// The tab in front is one a person can see.
		expect(state.shown).toContain(await frontHomeTabId(mainWindow));
		await expect(overflowButton(mainWindow)).toBeVisible();
		await expect(overflowButton(mainWindow)).toContainText(
			String(state.hidden.length),
		);

		// The menu holds exactly the tabs the row does not show.
		await overflowButton(mainWindow).click();
		const menuChips = overflowMenu(mainWindow).locator(
			'[data-terminay-home-tab]',
		);
		await expect(menuChips).toHaveCount(state.hidden.length);
		const menuIds = await menuChips.evaluateAll((chips) =>
			chips.map((chip) => chip.getAttribute('data-terminay-home-tab')),
		);
		expect([...menuIds].sort()).toEqual([...state.hidden].sort());

		// Choosing one brings it forward, into the row, without scrolling it.
		const chosen = state.hidden[0] ?? '';
		await menuChips.first().click();
		await expect(frontHomeTab(mainWindow)).toHaveAttribute(
			'data-terminay-home-tab-panel',
			chosen,
		);
		await expectTidyRow(mainWindow, chosen);
		await expect(stripChips(mainWindow)).toHaveCount(offered.length);

		// Room for everything: every tab is in the row and the menu is gone.
		await resize(mainWindow, electronApp, 1920, 1080);
		await expect
			.poll(async () => (await readRow(mainWindow)).hidden.length)
			.toBe(0);
		await expectTidyRow(mainWindow);
		await expect(overflowButton(mainWindow)).toHaveCount(0);
	});

	// @covers workspace-dashboard: Home sidebar sections
	// @covers workspace-dashboard: Home tab strip never scrolls
	// @covers automations: New automation reuses its open draft
	test('reopening a section or New automation brings its tab forward instead of adding one', async ({
		electronApp,
		mainWindow,
	}) => {
		await resize(mainWindow, electronApp, 1280, 873);
		const offered = await openEverySection(mainWindow);

		// A section whose tab waits in the menu comes into the row, whole.
		const waiting = (await readRow(mainWindow)).hidden.find((id) =>
			id.startsWith('section:'),
		);
		expect(waiting, 'a section tab is in the overflow menu').toBeDefined();
		await sectionLink(
			mainWindow,
			(waiting ?? '').slice('section:'.length) as Section,
		).click();
		await expect(frontHomeTab(mainWindow)).toHaveAttribute(
			'data-terminay-home-tab-panel',
			waiting ?? '',
		);
		await expectTidyRow(mainWindow, waiting);
		await expect(stripChips(mainWindow)).toHaveCount(offered.length);

		// Every section again, in reverse: still one tab each.
		for (const section of [...offered].reverse()) {
			await sectionLink(mainWindow, section).click();
			await expect(frontHomeTab(mainWindow)).toHaveAttribute(
				'data-terminay-home-tab-panel',
				`section:${section}`,
			);
		}
		await expect(stripChips(mainWindow)).toHaveCount(offered.length);
		for (const section of offered)
			await expect(
				stripChips(mainWindow).and(
					mainWindow.locator(`[data-terminay-home-tab="section:${section}"]`),
				),
			).toHaveCount(1);

		// New automation, twice: one draft, still holding what was typed.
		const newButton = () =>
			frontHomeTab(mainWindow)
				.locator('[data-terminay-automation-new]')
				.first();
		const name = () =>
			frontHomeTab(mainWindow).locator(
				'[data-terminay-automation-field="name"]',
			);
		await sectionLink(mainWindow, 'automations').click();
		await newButton().click();
		await expect(name()).toBeVisible();
		await name().fill('Half written');
		await sectionLink(mainWindow, 'automations').click();
		await newButton().click();
		expect(await frontHomeTabId(mainWindow)).toMatch(/^automation-new:/);
		await expect(name()).toHaveValue('Half written');
		await expect(
			mainWindow.locator(
				'[data-terminay-home-tabs] .dv-tabs-container [data-terminay-home-tab^="automation-new:"]',
			),
		).toHaveCount(1);
		await expect(stripChips(mainWindow)).toHaveCount(offered.length + 1);
		// Opened into a full row, the draft is in front and shown whole.
		const draftId = await frontHomeTabId(mainWindow);
		await expectTidyRow(mainWindow, draftId);

		// A longer title widens the draft's tab: the row and its menu still
		// agree on which tabs it shows, and the draft stays in the row.
		await name().fill('A much longer automation name than before');
		await expectTidyRow(mainWindow, draftId);
		await expect(name()).toBeFocused();

		// The keyboard walks only the tabs the row shows.
		const frontChip = mainWindow.locator(
			`[data-terminay-home-tabs] .dv-tabs-container .dv-tab:has([data-terminay-home-tab="${draftId}"])`,
		);
		await frontChip.focus();
		await mainWindow.keyboard.press('End');
		const focusedShown = await mainWindow.evaluate(() => {
			const tab = document.activeElement;
			return (
				tab instanceof HTMLElement &&
				tab.classList.contains('dv-tab') &&
				!tab.hasAttribute('data-terminay-home-tab-overflowed')
			);
		});
		expect(focusedShown, 'End focuses a tab the row shows').toBe(true);
	});

	for (const scheme of ['dark', 'light'] as const) {
		test(`screenshots of the overflowed tab row (${scheme})`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			await mainWindow.emulateMedia({ colorScheme: scheme });
			const shot = async (name: string) => {
				const file = testInfo.outputPath(
					'screenshots',
					`${name}-${scheme}.png`,
				);
				await mainWindow.screenshot({ path: file });
				await testInfo.attach(`${name}-${scheme}`, {
					path: file,
					contentType: 'image/png',
				});
			};
			await resize(mainWindow, electronApp, 1280, 873);
			await openEverySection(mainWindow);
			await expectTidyRow(mainWindow);
			await shot('home-tabs-1280');
			if (await overflowButton(mainWindow).isVisible()) {
				await overflowButton(mainWindow).click();
				await expect(overflowMenu(mainWindow)).toBeVisible();
				await shot('home-tabs-1280-overflow-menu');
				await mainWindow.keyboard.press('Escape');
			}
			await resize(mainWindow, electronApp, 390, 780);
			await shot('home-tabs-390');
		});
	}
});
