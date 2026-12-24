import { keepReviewImages } from './support/review-images';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { foldersColumn } from './support/folders';
import { createStartedProject } from './support/project-start';
import { contextMenuItem } from './support/ui';
import { atWindowWidth } from './support/window-width';

/**
 * Every context menu is built the same way (issue #1339, rule 27): one icon
 * slot, one label line, shortcuts at the end, and the destructive item last,
 * after a line.
 */

const isMac = process.platform === 'darwin';

const openMenu = (page: Page): Locator => page.locator('.context-menu');

/** What the open menu draws, top to bottom: a label, or `---` for a line. */
async function menuRows(page: Page): Promise<string[]> {
	await expect(openMenu(page)).toHaveCount(1);
	return await openMenu(page)
		.locator('.context-menu__label, .context-menu__separator')
		.evaluateAll((parts) =>
			parts.map((part) =>
				part.classList.contains('context-menu__separator')
					? '---'
					: (part.textContent ?? ''),
			),
		);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
	if (!keepReviewImages(testInfo)) return;
	await page.screenshot({
		path: testInfo.outputPath('screenshots', `${name}.png`),
	});
}

/** A press outside closes it. The focused terminal keeps Escape for itself. */
async function closeMenu(page: Page) {
	await page.locator('body').dispatchEvent('mousedown');
	await expect(openMenu(page)).toHaveCount(0);
}

/** Every part of the open menu is inside the window. */
async function expectMenuInsideWindow(page: Page) {
	const box = await openMenu(page).boundingBox();
	if (!box) throw new Error('The menu has no geometry');
	const inner = await page.evaluate(() => ({
		width: window.innerWidth,
		height: window.innerHeight,
	}));
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.y).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(inner.width);
	expect(box.y + box.height).toBeLessThanOrEqual(inner.height);
}

async function expectTerminalTabMenu(page: Page) {
	const rows = await menuRows(page);
	expect.soft(rows.slice(-2), 'Close is last, after a line').toEqual(['---', 'Close']);
	const move = contextMenuItem(page, 'Move to project');
	await expect
		.soft(move, 'Move to project says it opens a menu')
		.toHaveAttribute('aria-haspopup', 'menu', { timeout: 1_000 });
	await expect
		.soft(move.locator('.context-menu__submenu svg'), 'Move to project has a submenu mark')
		.toBeVisible({ timeout: 1_000 });
}

// @covers design-system: Context menus are built one way
// @covers terminal-workspace: Terminal tab context menu
test('a terminal tab menu, and its sidebar row menu, put Close last after a line and mark the submenu', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	const tab = mainWindow
		.locator('.project-workspace--active .terminal-tab-content')
		.first();
	// With nowhere to move to, the item is off and still says what it is.
	await tab.click({ button: 'right' });
	await expect(contextMenuItem(mainWindow, 'Move to project')).toBeDisabled();
	await expectTerminalTabMenu(mainWindow);
	await closeMenu(mainWindow);

	await createStartedProject(mainWindow);

	await mainWindow
		.locator('.project-workspace--active .terminal-tab-content')
		.first()
		.click({ button: 'right' });
	await expect(contextMenuItem(mainWindow, 'Close')).toBeVisible();
	await shot(mainWindow, testInfo, 'tab-menu-1280');
	await expectTerminalTabMenu(mainWindow);
	await closeMenu(mainWindow);

	await foldersColumn(mainWindow)
		.locator('.folders-tree__row--terminal')
		.first()
		.click({ button: 'right' });
	await expect(contextMenuItem(mainWindow, 'Close')).toBeVisible();
	await shot(mainWindow, testInfo, 'sidebar-row-menu-1280');
	await expectTerminalTabMenu(mainWindow);
	await closeMenu(mainWindow);

	// A narrow window draws no tab strip, so the menu is asked for the way
	// another surface asks for it: from the tab, at a point.
	await atWindowWidth(electronApp, mainWindow, 390, async () => {
		await mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first()
			.evaluate((tab) =>
				tab.dispatchEvent(
					new MouseEvent('contextmenu', {
						bubbles: true,
						cancelable: true,
						button: 2,
						clientX: 200,
						clientY: 120,
					}),
				),
			);
		await expect(contextMenuItem(mainWindow, 'Close')).toBeVisible();
		await shot(mainWindow, testInfo, 'tab-menu-390');
		await expectMenuInsideWindow(mainWindow);
		await expectTerminalTabMenu(mainWindow);
		await closeMenu(mainWindow);
	});
});

// @covers terminal-workspace: Terminal context menu
test('the terminal menu has an icon and a shortcut on Copy and Paste', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	const terminal = mainWindow
		.locator('.project-workspace--active .terminal-panel:visible')
		.first();
	const openAndCheck = async (name: string) => {
		await terminal.click({ button: 'right', modifiers: ['Shift'] });
		await expect(contextMenuItem(mainWindow, 'Paste')).toBeVisible();
		await shot(mainWindow, testInfo, name);
		await expectMenuInsideWindow(mainWindow);
		// Nothing is selected: Copy is off, and keeps its icon and shortcut.
		await expect(contextMenuItem(mainWindow, 'Copy')).toBeDisabled();
		for (const [label, shortcut] of [
			['Copy', isMac ? '⌘C' : 'Ctrl+Shift+C'],
			['Paste', isMac ? '⌘V' : 'Ctrl+Shift+V'],
		] as const) {
			const item = contextMenuItem(mainWindow, label);
			await expect
				.soft(item.locator('.context-menu__icon svg'), `${label} has an icon`)
				.toBeVisible({ timeout: 1_000 });
			await expect
				.soft(item.locator('.context-menu__shortcut'), `${label} has a shortcut`)
				.toHaveText(shortcut, { timeout: 1_000 });
		}
		await closeMenu(mainWindow);
	};
	await openAndCheck('terminal-menu-1280');
	await atWindowWidth(electronApp, mainWindow, 390, () =>
		openAndCheck('terminal-menu-390'),
	);
});
