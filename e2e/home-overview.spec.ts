import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { activeHome, frontHomeTab } from './support/home-tabs';

/**
 * The Home overview: its widget catalogue, the quick actions, and edit mode.
 * The layout is a server setting (ADR-0101), so a change outlives a reload.
 */

const homeControl = (page: Page) =>
	page.getByRole('button', { name: 'Home', exact: true });
const overview = (page: Page) =>
	frontHomeTab(page).locator('[data-terminay-home-overview]');
const widgets = (page: Page) =>
	overview(page).locator('.home-overview__grid [data-terminay-home-widget]');
const widget = (page: Page, id: string): Locator =>
	overview(page).locator(`[data-terminay-home-widget="${id}"]`);
const tools = (page: Page, id: string): Locator =>
	overview(page).locator(`[data-terminay-home-widget-tools="${id}"]`);

const DEFAULT_ORDER = [
	'quick-actions',
	'needs-you',
	'agents',
	'workflows',
	'bots',
	'run-history',
	'pull-requests',
	'notifications',
	'projects',
	'bot-sessions',
	'bookmarks',
	'automations',
	'recordings',
];

async function widgetOrder(page: Page): Promise<string[]> {
	return widgets(page).evaluateAll((nodes) =>
		nodes.map((node) => node.getAttribute('data-terminay-home-widget') ?? ''),
	);
}

async function openOverview(page: Page): Promise<void> {
	await homeControl(page).click();
	await expect(activeHome(page)).toHaveAttribute(
		'data-terminay-home-view',
		'home',
	);
	await expect(overview(page)).toBeVisible();
}

/** Bring the Home section's tab back to the front from another Home tab. */
async function backToOverview(page: Page): Promise<void> {
	await page.locator('[data-terminay-home-section-tab="home"]').click();
	await expect(overview(page)).toBeVisible();
}

/** How many columns the overview's grid is drawn in. */
async function columnCount(page: Page): Promise<number> {
	return overview(page)
		.locator('.home-overview__grid')
		.evaluate(
			(grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length,
		);
}

/** Size the window's contents, and wait for the overview to have that many columns. */
async function resizeWindow(
	electronApp: ElectronApplication,
	page: Page,
	width: number,
	height: number,
	columns: number,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate(
		(target, size) => {
			target.setMinimumSize(1, 1);
			target.setContentSize(size.width, size.height);
		},
		{ width, height },
	);
	await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
	await expect.poll(() => columnCount(page)).toBe(columns);
}

/**
 * The grid's cells that no widget covers, each named by the widget it is
 * beside. A cell is sampled at its centre, from the tracks the browser laid
 * out, so this reads what is drawn and not how it was asked for.
 */
async function emptyCells(page: Page): Promise<string[]> {
	return overview(page)
		.locator('.home-overview__grid')
		.evaluate((grid) => {
			const style = getComputedStyle(grid);
			const box = grid.getBoundingClientRect();
			const centres = (tracks: string, gap: string, start: number) => {
				let at = start;
				return tracks.split(' ').map((track) => {
					const size = Number.parseFloat(track);
					const centre = at + size / 2;
					at += size + Number.parseFloat(gap);
					return centre;
				});
			};
			const xs = centres(
				style.gridTemplateColumns,
				style.columnGap,
				box.left + Number.parseFloat(style.paddingLeft),
			);
			const ys = centres(
				style.gridTemplateRows,
				style.rowGap,
				box.top + Number.parseFloat(style.paddingTop),
			);
			const tiles = [
				...grid.querySelectorAll('[data-terminay-home-widget]'),
			].map((node) => ({
				id: node.getAttribute('data-terminay-home-widget'),
				box: node.getBoundingClientRect(),
			}));
			const empty: string[] = [];
			ys.forEach((y, row) => {
				const inRow = tiles.filter(
					(tile) => tile.box.top <= y && tile.box.bottom >= y,
				);
				xs.forEach((x, column) => {
					if (inRow.some((tile) => tile.box.left <= x && tile.box.right >= x))
						return;
					const beside = inRow.filter((tile) => tile.box.right < x).at(-1);
					empty.push(
						`row ${row + 1} column ${column + 1}, beside ${beside?.id ?? 'nothing'}`,
					);
				});
			});
			return empty;
		});
}

/** The quick actions' ids, one list for each line they are drawn on. */
async function quickActionLines(page: Page): Promise<string[][]> {
	return widget(page, 'quick-actions')
		.locator('[data-terminay-home-quick-action]')
		.evaluateAll((buttons) => {
			const lines = new Map<number, string[]>();
			for (const button of buttons) {
				const top = Math.round(button.getBoundingClientRect().top);
				const id = button.getAttribute('data-terminay-home-quick-action') ?? '';
				lines.set(top, [...(lines.get(top) ?? []), id]);
			}
			return [...lines.values()];
		});
}

test.describe('Home overview', () => {
	test('shows the default widgets in order, with Tabs and Connections hidden', async ({
		mainWindow,
	}, testInfo) => {
		await openOverview(mainWindow);
		await expect.poll(() => widgetOrder(mainWindow)).toEqual(DEFAULT_ORDER);
		await expect(widget(mainWindow, 'quick-actions')).toHaveAttribute(
			'data-terminay-home-widget-size',
			'wide',
		);
		await expect(widget(mainWindow, 'needs-you')).toContainText(
			'Nothing needs you',
		);
		await expect(widget(mainWindow, 'recordings')).toContainText(
			'No recordings yet',
		);
		await expect(
			widget(mainWindow, 'agents').locator('[data-terminay-home-agent-group]'),
		).toHaveCount(4);

		// Strict order: with wide and small widgets mixed, no later widget is
		// placed before an earlier one to fill a gap.
		const boxes = await widgets(mainWindow).evaluateAll((nodes) =>
			nodes.map((node) => {
				const box = node.getBoundingClientRect();
				return { top: Math.round(box.top), left: Math.round(box.left) };
			}),
		);
		for (let index = 1; index < boxes.length; index += 1) {
			const before = boxes[index - 1];
			const after = boxes[index];
			expect(
				after.top > before.top ||
					(after.top === before.top && after.left > before.left),
			).toBe(true);
		}
		await mainWindow.setViewportSize({ width: 1440, height: 1000 });
		await mainWindow.screenshot({
			path: testInfo.outputPath('home-overview.png'),
			fullPage: true,
		});
	});

	// @covers workspace-dashboard: Home overview grid order
	// @covers workspace-dashboard: Quick actions leaves no button alone
	test('leaves no empty cells beside a widget at 1280px, and takes one column at 390px', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		await openOverview(mainWindow);
		const capture = async (name: string) => {
			await testInfo.attach(name, {
				body: await mainWindow.screenshot(),
				contentType: 'image/png',
			});
		};

		await resizeWindow(electronApp, mainWindow, 1280, 873, 3);
		await capture('home-overview-1280');
		expect.soft(await emptyCells(mainWindow), 'empty cells at 1280px').toEqual([]);
		expect
			.soft(await quickActionLines(mainWindow), 'quick action lines at 1280px')
			.toEqual([
				['new-project', 'new-bot', 'new-automation', 'command-bar', 'settings'],
			]);

		// Four columns: Quick actions stays two wide, beside Needs you.
		await resizeWindow(electronApp, mainWindow, 1440, 873, 4);
		expect.soft(await emptyCells(mainWindow), 'empty cells at 1440px').toEqual([]);
		const shared = await quickActionLines(mainWindow);
		expect.soft(shared.length, 'quick action lines at 1440px').toBe(2);
		expect
			.soft(shared.at(-1)?.length, 'buttons on the last line at 1440px')
			.toBeGreaterThan(1);

		await resizeWindow(electronApp, mainWindow, 390, 780, 1);
		await capture('home-overview-390');
		expect.soft(await emptyCells(mainWindow), 'empty cells at 390px').toEqual([]);
		const narrow = await quickActionLines(mainWindow);
		expect
			.soft(narrow.at(-1)?.length, 'buttons on the last line at 390px')
			.toBeGreaterThan(1);
		const lefts = await widgets(mainWindow).evaluateAll((nodes) =>
			nodes.map((node) => Math.round(node.getBoundingClientRect().left)),
		);
		expect(new Set(lefts).size).toBe(1);
		expect(
			await overview(mainWindow).evaluate(
				(node) => node.scrollWidth - node.clientWidth,
			),
		).toBeLessThanOrEqual(0);
		expect(await widgetOrder(mainWindow)).toEqual(DEFAULT_ORDER);
	});

	// @covers workspace-dashboard: Customising the Home overview
	test('edit mode hides, adds back, reorders, resizes, and resets, and the layout survives a reload', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		await openOverview(mainWindow);
		await overview(mainWindow).locator('[data-terminay-home-customise]').click();
		await expect(overview(mainWindow)).toHaveAttribute(
			'data-terminay-home-overview-editing',
			'true',
		);
		const tray = overview(mainWindow).locator(
			'[data-terminay-home-hidden-widgets]',
		);
		await expect(
			tray.locator('[data-terminay-home-widget-add="connections"]'),
		).toBeVisible();
		await mainWindow.screenshot({
			path: testInfo.outputPath('home-overview-editing.png'),
			fullPage: true,
		});

		// Hide Recordings: it leaves the grid for the tray.
		await tools(mainWindow, 'recordings')
			.locator('[data-terminay-home-widget-hide]')
			.click();
		await expect(widget(mainWindow, 'recordings')).toHaveCount(0);
		await expect(
			tray.locator('[data-terminay-home-widget-add="recordings"]'),
		).toBeVisible();

		// Add Connections back: it joins after the last shown widget.
		await tray.locator('[data-terminay-home-widget-add="connections"]').click();
		await expect
			.poll(async () => (await widgetOrder(mainWindow)).at(-1))
			.toBe('connections');

		// Move Bots earlier: it swaps with Workflows.
		await tools(mainWindow, 'bots')
			.locator('[data-terminay-home-widget-move="earlier"]')
			.click();
		await expect
			.poll(async () => (await widgetOrder(mainWindow)).slice(2, 5))
			.toEqual(['agents', 'bots', 'workflows']);

		// Make Bots wide; Quick actions offers no tall size.
		await tools(mainWindow, 'bots')
			.locator('[data-terminay-home-widget-resize="wide"]')
			.click();
		await expect(widget(mainWindow, 'bots')).toHaveAttribute(
			'data-terminay-home-widget-size',
			'wide',
		);
		await expect
			.poll(() =>
				widget(mainWindow, 'bots').evaluate((node) => {
					const grid = node.parentElement as Element;
					const column = getComputedStyle(grid).gridTemplateColumns;
					return (
						node.getBoundingClientRect().width / Number.parseFloat(column)
					);
				}),
			)
			.toBeGreaterThanOrEqual(2);
		// Widgets grow to fill their rows while editing too, at the size chosen.
		await resizeWindow(electronApp, mainWindow, 1280, 873, 3);
		expect(await emptyCells(mainWindow)).toEqual([]);
		const grown = await widget(mainWindow, 'quick-actions').evaluate((node) => {
			const column = getComputedStyle(node.parentElement as Element);
			return (
				node.getBoundingClientRect().width /
				Number.parseFloat(column.gridTemplateColumns)
			);
		});
		expect(grown).toBeGreaterThanOrEqual(3);
		await expect(
			tools(mainWindow, 'quick-actions').locator(
				'[data-terminay-home-widget-resize="wide"]',
			),
		).toHaveAttribute('aria-pressed', 'true');
		await expect(
			tools(mainWindow, 'quick-actions').locator(
				'[data-terminay-home-widget-resize="tall"]',
			),
		).toHaveCount(0);

		// While editing, a widget's contents do not navigate.
		await expect(
			widget(mainWindow, 'quick-actions').locator('.home-widget__body'),
		).toHaveAttribute('inert', '');

		await overview(mainWindow).locator('[data-terminay-home-layout-done]').click();
		const edited = await widgetOrder(mainWindow);

		// The layout is the server's, so a reload shows it unchanged.
		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await openOverview(mainWindow);
		await expect.poll(() => widgetOrder(mainWindow)).toEqual(edited);
		await expect(widget(mainWindow, 'bots')).toHaveAttribute(
			'data-terminay-home-widget-size',
			'wide',
		);

		// Reset returns every widget to its default.
		await overview(mainWindow).locator('[data-terminay-home-customise]').click();
		await overview(mainWindow)
			.getByRole('button', { name: 'More for the Home layout', exact: true })
			.click();
		// The menu opens in the window's overlay layer.
		await mainWindow.locator('[data-terminay-home-layout-reset]').click();
		await expect.poll(() => widgetOrder(mainWindow)).toEqual(DEFAULT_ORDER);
		await expect(widget(mainWindow, 'bots')).toHaveAttribute(
			'data-terminay-home-widget-size',
			'small',
		);
	});

	test('quick actions reach their destinations', async ({ mainWindow }) => {
		await openOverview(mainWindow);
		const action = (id: string) =>
			widget(mainWindow, 'quick-actions').locator(
				`[data-terminay-home-quick-action="${id}"]`,
			);

		await action('new-automation').click();
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-automation-editor]'),
		).toBeVisible();

		await backToOverview(mainWindow);
		await action('new-bot').click();
		await expect(activeHome(mainWindow)).toHaveAttribute(
			'data-terminay-home-view',
			'bots',
		);

		await backToOverview(mainWindow);
		await action('command-bar').click();
		await expect(
			mainWindow.getByRole('dialog', { name: 'Command bar' }),
		).toBeVisible();
		await mainWindow.keyboard.press('Escape');

		await backToOverview(mainWindow);
		const projects = await mainWindow.locator('.project-tab').count();
		await action('new-project').click();
		await expect(mainWindow.locator('.project-tab')).toHaveCount(projects + 1);
	});
});
