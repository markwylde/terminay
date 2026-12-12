import { realpath } from 'node:fs/promises';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { closeFrontHomeTab, homeTabChips } from './support/home-tabs';
import {
	activeStartChooser,
	chooseProjectStart,
} from './support/project-start';
import { setProjectRoot } from './support/ui';

/**
 * Issue #808: the three pages a person lands on with nothing open yet (a new
 * project's start chooser, an empty Home, an empty folder) read as one
 * launch column. In a wide window the column is centred in its pane, its
 * parts share both edges, a row's end stays within reach of its name, and
 * every page offers its actions the same way, with no lone blue button.
 */

const WIDE = { width: 1440, height: 900 } as const;
/** Rule 20's measure: prose and a row's start and end stay within it. */
const MEASURE = 640;
const READY = 20_000;

type Box = Readonly<{ left: number; right: number }>;

async function setSize(
	page: Page,
	electronApp: ElectronApplication,
	size: Readonly<{ width: number; height: number }>,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		const bounds = window.getBounds();
		window.setBounds({ x: bounds.x, y: bounds.y, ...next });
	}, size);
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBe(size.width);
}

/** The horizontal extent of every element a locator matches, together, or
 * of the nearest ancestor each one has that matches `around`. */
async function extent(locator: Locator, around?: string): Promise<Box> {
	return await locator.evaluateAll((nodes, selector) => {
		const boxes = nodes.map((node) => {
			const outer =
				selector === undefined
					? node
					: (selector
							.split('|')
							.map((one) => node.closest(one))
							.find((found) => found !== null) ?? node);
			return outer.getBoundingClientRect();
		});
		if (boxes.length === 0) throw new Error('Nothing to measure');
		return {
			left: Math.min(...boxes.map((box) => box.left)),
			right: Math.max(...boxes.map((box) => box.right)),
		};
	}, around);
}

/** The launch column a start sits in, or, on a page with none, the start's
 * own card or the start itself. */
const COLUMN = '[data-tds-launch-column]|.tds-card';

function expectCentred(name: string, column: Box, pane: Box): void {
	const before = column.left - pane.left;
	const after = pane.right - column.right;
	expect
		.soft(
			Math.abs(before - after),
			`${name} is centred in its pane (${before}px before it, ${after}px after it)`,
		)
		.toBeLessThanOrEqual(2);
	expect
		.soft(column.right - column.left, `${name} stays within the measure`)
		.toBeLessThanOrEqual(MEASURE);
}

/** How a start is drawn: a row on its card's ground, or something else. */
const drawnAs = (locator: Locator) =>
	locator.evaluate((node) => ({
		row: node.closest('.tds-row') !== null,
		filledButton: node.closest('.tds-button[data-kind="primary"]') !== null,
		ground: getComputedStyle(node.closest('.tds-card') ?? node).backgroundColor,
	}));

// @covers design-system: A launch page centres one column
// @covers design-system: A launch page's starts are rows
// @covers project-start-chooser: The start chooser is a launch page
test('the start chooser, an empty Home and an empty folder are one centred launch column with the same actions', async ({
	createWorkspace,
	electronApp,
	mainWindow,
	appHarness,
}, testInfo) => {
	test.setTimeout(150_000);
	const shot = (name: string) =>
		mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', `${name}.png`),
		});
	await setSize(mainWindow, electronApp, WIDE);

	// A few folders that were each a project's root, so the chooser has
	// recent projects to list.
	for (let index = 1; index <= 3; index += 1) {
		const folder = await realpath(
			(await createWorkspace({ name: `launch-recent-${index}` })).rootDir,
		);
		await setProjectRoot(mainWindow, folder);
		await expect(
			mainWindow.locator('.project-workspace--active'),
		).toHaveAttribute('data-terminay-project-root', folder);
	}

	// 1. A new project's start chooser.
	await mainWindow.getByLabel('Create project').click();
	const chooser = activeStartChooser(mainWindow);
	await expect(chooser).toBeVisible({ timeout: READY });
	await expect(chooser.locator('[data-terminay-recent-folder]')).toHaveCount(
		3,
		{ timeout: READY },
	);
	await shot('start-chooser');
	const chooserPane = await extent(chooser);
	const startActions = chooser.locator('[data-terminay-start-action]');
	const recentList = chooser.locator('[data-terminay-recent-folders]');
	// The starts' card (or, without one, the starts) and the recent
	// projects' card share both edges.
	const startCard = await extent(startActions, '.tds-card');
	const recentCard = await extent(recentList, '.tds-card');
	expect
		.soft(startCard, 'the starts and the recent projects share one column')
		.toEqual(recentCard);
	expectCentred(
		'the start chooser column',
		await extent(startActions, COLUMN),
		chooserPane,
	);
	const firstRow = chooser.locator('[data-terminay-recent-folder]').first();
	const name = await extent(firstRow.locator('.project-start__recent-name'));
	const forget = await extent(
		firstRow.locator('[data-terminay-recent-forget]'),
	);
	expect
		.soft(
			forget.right - name.left,
			'a recent project’s Forget stays within the measure of its name',
		)
		.toBeLessThanOrEqual(MEASURE);
	// A focus ring on a card's top or bottom part follows the card's
	// corners instead of being clipped square by them.
	const search = chooser.locator('input[data-terminay-recent-search]');
	await search.focus();
	const corners = await search.evaluate((node) => {
		const part = node.closest('.tds-find');
		const card = node.closest('.tds-card');
		if (part === null || card === null) return null;
		return {
			part: getComputedStyle(part).borderTopLeftRadius,
			card: getComputedStyle(card).borderTopLeftRadius,
		};
	});
	expect
		.soft(corners, 'the focused search takes its card’s top corners')
		.not.toBeNull();
	expect
		.soft(corners?.part, 'the focused search takes its card’s top corners')
		.toBe(corners?.card);
	const start = await drawnAs(
		chooser.locator('[data-terminay-start-action="home"]'),
	);
	expect
		.soft(start, 'a start is a row on its card, not a tile or a button')
		.toMatchObject({ row: true, filledButton: false });

	// 2. An empty folder: the new project, started, with its terminal closed.
	await chooseProjectStart(mainWindow, 'home');
	await appHarness.sendAppCommand('close-active');
	const folderEmpty = mainWindow.locator(
		'.project-workspace--active [data-terminay-folder-empty="true"]',
	);
	await expect(folderEmpty).toBeVisible({ timeout: READY });
	await shot('empty-folder');
	const newTerminal = folderEmpty.locator(
		'[data-terminay-folder-empty-new-terminal]',
	);
	expectCentred(
		'the empty folder column',
		await extent(newTerminal, COLUMN),
		await extent(folderEmpty),
	);
	expect
		.soft(
			await drawnAs(newTerminal),
			'New terminal is drawn like the start chooser’s starts, not as a lone blue button',
		)
		.toEqual(start);

	// 3. Home with every tab closed.
	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	while ((await homeTabChips(mainWindow).count()) > 0) {
		await closeFrontHomeTab(mainWindow);
	}
	const homeEmpty = mainWindow.locator('[data-terminay-home-empty]');
	await expect(homeEmpty).toBeVisible({ timeout: READY });
	await shot('empty-home');
	const sections = homeEmpty.locator('[data-terminay-home-empty-section]');
	expectCentred(
		'the empty Home column',
		await extent(sections, COLUMN),
		await extent(homeEmpty),
	);
	expect
		.soft(
			await drawnAs(sections.first()),
			'Home’s sections are drawn like the start chooser’s starts',
		)
		.toEqual(start);
});

// @covers design-system: A launch page centres one column
test('on a phone the start chooser is one column on the 16px edge and does not scroll sideways', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	test.setTimeout(90_000);
	await setSize(mainWindow, electronApp, { width: 390, height: 844 });
	await expect(mainWindow.locator('[data-compact-chrome="true"]')).toBeVisible({
		timeout: READY,
	});
	// The compact chrome has no tab strip; its switcher creates the project.
	await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
	await mainWindow
		.getByRole('dialog', { name: 'Switch terminal' })
		.getByRole('button', { name: 'New project' })
		.first()
		.click();
	const chooser = activeStartChooser(mainWindow);
	await expect(chooser).toBeVisible({ timeout: READY });
	await expect(chooser.getByText('Loading recent projects…')).toHaveCount(0, {
		timeout: READY,
	});
	await mainWindow.screenshot({
		path: testInfo.outputPath('screenshots', 'start-chooser-phone.png'),
	});
	const pane = await extent(chooser);
	// The start's mark slot holds the 16px edge, as every row's does.
	const slot = await chooser
		.locator('[data-terminay-start-action="folder"]')
		.evaluate((node) => {
			const mark = node
				.closest('.tds-row')
				?.querySelector(':scope > .tds-slot');
			return mark === null || mark === undefined
				? null
				: mark.getBoundingClientRect().left;
		});
	expect(slot, 'Open a folder is a row with a mark').not.toBeNull();
	expect(Math.round((slot ?? 0) - pane.left)).toBe(16);
	const overflow = await chooser.evaluate((node) => {
		const scroller = node.querySelector('.tds-page-in') ?? node;
		return scroller.scrollWidth - scroller.clientWidth;
	});
	expect(overflow, 'the chooser does not scroll sideways').toBeLessThanOrEqual(
		0,
	);
});
