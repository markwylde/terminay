import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	createPlainFolder,
	folderGroup,
	folderRow,
	folderTerminals,
	foldersColumn,
	selectFolder,
} from './support/folders';
import { reviewImage as shot } from './support/review-images';
import { createTerminal } from './support/terminal-session';

/**
 * Clicking a row of the left column leaves the column where it was scrolled
 * to (issue #1665), also when the row belongs to another folder.
 */

function tree(page: Page): Locator {
	return foldersColumn(page).locator('[role="tree"]');
}

const scrollTop = (list: Locator) => list.evaluate((element) => element.scrollTop);

// @covers project-sidebar-layout: Left column scroll position
test('clicking a terminal in the left column does not move its scroll position', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	for (let count = 2; count <= 9; count += 1) await createTerminal(mainWindow);
	await createPlainFolder(mainWindow, 'Servers');
	await selectFolder(mainWindow, 'Servers');
	const newInServers = folderGroup(mainWindow, 'Servers').getByRole('button', {
		name: 'New terminal in Servers',
		exact: true,
	});
	await newInServers.click();
	await expect(folderTerminals(mainWindow, 'Servers')).toHaveCount(1);
	for (let count = 2; count <= 4; count += 1) await createTerminal(mainWindow);
	await expect(folderTerminals(mainWindow, 'Servers')).toHaveCount(4);
	await selectFolder(mainWindow, 'General');

	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window) =>
		window.setBounds({ ...window.getBounds(), height: 480 }),
	);
	await expect
		.poll(() =>
			tree(mainWindow).evaluate(
				(element) => element.scrollHeight - element.clientHeight,
			),
		)
		.toBeGreaterThan(100);

	// Scrolled to the end, the last rows of the other folder are in view.
	await tree(mainWindow).evaluate((element) => {
		element.scrollTop = element.scrollHeight;
	});
	const before = await scrollTop(tree(mainWindow));
	expect(before).toBeGreaterThan(100);
	await shot(mainWindow, testInfo, 'sidebar-scrolled-before-click');

	const target = folderTerminals(mainWindow, 'Servers').last();
	const targetBox = await target.boundingBox();
	await target.click();
	await expect(folderRow(mainWindow, 'Servers')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await shot(mainWindow, testInfo, 'sidebar-scrolled-after-click');
	await expect.poll(() => scrollTop(tree(mainWindow))).toBe(before);
	expect(await folderTerminals(mainWindow, 'Servers').last().boundingBox()).toEqual(
		targetBox,
	);

	// A folder's own row too.
	await folderRow(mainWindow, 'Servers')
		.locator('.folders-tree__text > .folders-tree__name')
		.click();
	await expect.poll(() => scrollTop(tree(mainWindow))).toBe(before);

	// And back: a row of the first folder, clicked where the column stands.
	const back = folderTerminals(mainWindow, 'General').last();
	await back.scrollIntoViewIfNeeded();
	const second = await scrollTop(tree(mainWindow));
	expect(second).toBeGreaterThan(0);
	await back.click();
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect.poll(() => scrollTop(tree(mainWindow))).toBe(second);

	// Within one folder too.
	await folderTerminals(mainWindow, 'General').nth(7).click();
	await expect.poll(() => scrollTop(tree(mainWindow))).toBe(second);
});
