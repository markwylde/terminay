import { reviewImage as shot } from './support/review-images';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	createPlainFolder,
	folderGroup,
	folderRow,
	foldersColumn,
	selectFolder,
} from './support/folders';
import { mcpFrom } from './support/mcp-request';
import { expectStableInputFocus, pressInTerminal } from './support/terminal-input';
import { createTerminal, terminalPanelForSession } from './support/terminal-session';
import { atWindowWidth } from './support/window-width';

/**
 * Searching the left column's Tabs list (issue #1323): the Search tabs
 * control in the band, the field it opens above the Folders tree, and the
 * find chord, which opens that field from the left column and still opens
 * the terminal's own search from a terminal.
 */

const findChord = process.platform === 'darwin' ? 'Meta+F' : 'Control+F';

function band(page: Page): Locator {
	return foldersColumn(page).locator('.folders-column__header');
}

function searchToggle(page: Page): Locator {
	return band(page).getByRole('button', { name: 'Search tabs' });
}

function searchField(page: Page): Locator {
	return foldersColumn(page).getByRole('searchbox', { name: 'Search tabs' });
}

function matchCount(page: Page): Locator {
	return foldersColumn(page).locator('.tds-find-count');
}

/** Every name the tree shows, folders and tabs, in order. */
function treeNames(page: Page): Locator {
	return foldersColumn(page).locator('[role="tree"] .folders-tree__name');
}

function terminalNames(page: Page, folder: string): Locator {
	return folderGroup(page, folder).locator(
		'.folders-tree__row--terminal .folders-tree__name',
	);
}

// Titles are fixture data. Wait for the exact session and its rendered name
// without competing with the new terminal for keyboard focus.
async function seedTabs(page: Page, tempDir: string): Promise<void> {
	const mcp = mcpFrom(page, tempDir);
	async function nameTerminal(folder: string, count: number, name: string) {
		const rows = folderGroup(page, folder).locator('[data-folder-terminal-session]');
		await expect(rows).toHaveCount(count);
		const terminal = await rows.last().getAttribute('data-folder-terminal-session');
		if (!terminal) throw new Error('The new terminal has no session');
		const panel = terminalPanelForSession(page, terminal);
		await expect(panel).toBeVisible();
		const result = await mcp(panel, 'rename_terminal', { terminal, name });
		expect(result.ok).toBe(true);
		await expect(terminalNames(page, folder).last()).toHaveText(name);
	}
	await nameTerminal('General', 1, 'api server');
	await createTerminal(page);
	await nameTerminal('General', 2, 'web');
	await expect(terminalNames(page, 'General')).toHaveText(['api server', 'web']);

	await createPlainFolder(page, 'Servers');
	await selectFolder(page, 'Servers');
	await folderGroup(page, 'Servers')
		.getByRole('button', { name: 'New terminal in Servers', exact: true })
		.click();
	await nameTerminal('Servers', 1, 'api tests');
	await selectFolder(page, 'General');
}

// @covers project-sidebar-layout: Left column chrome band
// @covers project-sidebar-layout: Search tabs control
// @covers project-sidebar-layout: Tabs list filter matching
// @covers project-sidebar-layout: Filtered Folders tree presentation
// @covers project-sidebar-layout: Tabs list filter feedback
// @covers project-sidebar-layout: Tabs list filter lifetime
test('Search tabs narrows the Folders tree as you type, and the filter stays while you use it', async ({
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	await seedTabs(mainWindow, tempDir);
	const toggle = searchToggle(mainWindow);
	const field = searchField(mainWindow);
	const tabsActions = band(mainWindow).getByRole('button', {
		name: 'Tabs actions',
	});

	// The band ends with Search tabs, then Tabs actions.
	await expect(toggle).toBeVisible();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');
	const toggleBox = await toggle.boundingBox();
	const actionsBox = await tabsActions.boundingBox();
	expect(toggleBox && actionsBox && toggleBox.x < actionsBox.x).toBe(true);

	// Opening it puts a focused field first in the Tabs list.
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	await expect(field).toBeFocused();
	const fieldBox = await field.boundingBox();
	const treeBox = await foldersColumn(mainWindow)
		.locator('[role="tree"]')
		.boundingBox();
	expect(fieldBox && treeBox && fieldBox.y < treeBox.y).toBe(true);
	await atWindowWidth(electronApp, mainWindow, 960, () =>
		shot(mainWindow, testInfo, 'tabs-search-empty-960'),
	);

	// Typing narrows the tree to the tabs that hold it, in every folder.
	await field.pressSequentially('API');
	await expect(treeNames(mainWindow)).toHaveText([
		'General',
		'api server',
		'Servers',
		'api tests',
	]);
	await expect(matchCount(mainWindow)).toHaveText('2 matches');
	await expect(
		foldersColumn(mainWindow).getByRole('button', { name: 'New folder…' }),
	).toHaveCount(0);
	await expect(
		foldersColumn(mainWindow).getByRole('button', {
			name: /^New terminal in /,
		}),
	).toHaveCount(0);
	// General shows one of its two tabs; its pill still counts both.
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__count'),
	).toHaveText('2');
	await atWindowWidth(electronApp, mainWindow, 960, () =>
		shot(mainWindow, testInfo, 'tabs-search-filtered-960'),
	);

	// A folder's name finds the folder with every tab it holds.
	await field.fill('serv');
	await expect(treeNames(mainWindow)).toHaveText([
		'General',
		'api server',
		'Servers',
		'api tests',
	]);
	await field.fill('servers');
	await expect(treeNames(mainWindow)).toHaveText(['Servers', 'api tests']);

	// Selecting a tab in another folder keeps the filter.
	await field.fill('api');
	await folderGroup(mainWindow, 'Servers')
		.locator('.folders-tree__row--terminal')
		.click();
	await expect(folderRow(mainWindow, 'Servers')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(field).toHaveValue('api');
	await expect(treeNames(mainWindow)).toHaveText([
		'General',
		'api server',
		'Servers',
		'api tests',
	]);

	// Switching left column tabs keeps it too; Agents has no Search tabs.
	const tabsTab = band(mainWindow).getByRole('tab', { name: 'Tabs' });
	const agentsTab = band(mainWindow).getByRole('tab', { name: 'Agents' });
	await agentsTab.click();
	await expect(toggle).toHaveCount(0);
	await expect(tabsActions).toHaveCount(0);
	await tabsTab.click();
	await expect(field).toHaveValue('api');
	await expect(matchCount(mainWindow)).toHaveText('2 matches');

	// No match says so, and Clear search empties the field and keeps it.
	await field.fill(' zzz ');
	const noMatch = foldersColumn(mainWindow).locator(
		'[data-folders-column-no-match="true"]',
	);
	await expect(noMatch).toContainText('No tabs match “zzz”.');
	await expect(foldersColumn(mainWindow).locator('[role="tree"]')).toHaveCount(
		0,
	);
	await atWindowWidth(electronApp, mainWindow, 960, () =>
		shot(mainWindow, testInfo, 'tabs-search-no-match-960'),
	);
	await noMatch.getByRole('button', { name: 'Clear search' }).click();
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await expect(treeNames(mainWindow)).toContainText(['General', 'Servers']);

	// A collapsed folder opens while it has a match, and folds again after.
	await toggle.click();
	await expect(field).toHaveCount(0);
	await folderRow(mainWindow, 'Servers')
		.getByRole('button', { name: 'Collapse Servers' })
		.click();
	await expect(treeNames(mainWindow)).not.toContainText(['api tests']);
	await toggle.click();
	await field.fill('tests');
	await expect(treeNames(mainWindow)).toHaveText(['Servers', 'api tests']);
	await expect(
		foldersColumn(mainWindow).getByRole('button', { name: /^(Collapse|Expand) / }),
	).toHaveCount(0);
	await field.fill('');
	await expect(
		folderRow(mainWindow, 'Servers').getByRole('button', {
			name: 'Expand Servers',
		}),
	).toBeVisible();

	// Escape clears first, then closes and goes back to the control.
	await field.fill('web');
	await field.press('Escape');
	await expect(field).toHaveValue('');
	await expect(field).toBeFocused();
	await field.press('Escape');
	await expect(field).toHaveCount(0);
	await expect(toggle).toBeFocused();
	await expect(toggle).toHaveAttribute('aria-pressed', 'false');

	// The control closes the field and forgets what it held.
	await toggle.click();
	await field.fill('web');
	await toggle.click();
	await expect(field).toHaveCount(0);
	await toggle.click();
	await expect(field).toHaveValue('');
});

// @covers project-sidebar-layout: Find shortcut in the left column
// @covers project-sidebar-layout: Find shortcut in a terminal
test('the find chord opens the Tabs search from the left column and the terminal search from a terminal', async ({
	mainWindow,
}) => {
	const field = searchField(mainWindow);
	const terminalSearch = mainWindow.getByRole('search', {
		name: 'Search terminal output',
	});

	// In a terminal the chord opens that terminal's search, as it always has.
	const panel = mainWindow.locator('.project-workspace--active .terminal-panel').first();
	await pressInTerminal(findChord, panel);
	await expect(terminalSearch).toBeVisible();
	await expect(terminalSearch.getByLabel('Find in terminal')).toBeFocused();
	await expect(field).toHaveCount(0);
	await terminalSearch.getByLabel('Close search').click();
	await expect(terminalSearch).toBeHidden();

	// On a row of the tree it opens the Tabs search instead.
	await folderGroup(mainWindow, 'General')
		.locator('.folders-tree__row--terminal')
		.first()
		.focus();
	await mainWindow.keyboard.press(findChord);
	await expect(field).toBeFocused();
	await expect(terminalSearch).toBeHidden();

	// Pressed again with text in the field, it selects that text.
	await field.fill('api');
	await searchToggle(mainWindow).focus();
	await mainWindow.keyboard.press(findChord);
	await expect(field).toBeFocused();
	expect(
		await field.evaluate((input: HTMLInputElement) => [
			input.selectionStart,
			input.selectionEnd,
		]),
	).toEqual([0, 3]);

	// From the Agents tab it goes back to Tabs first.
	const agentsTab = band(mainWindow).getByRole('tab', { name: 'Agents' });
	await agentsTab.click();
	await expect(agentsTab).toBeFocused();
	await mainWindow.keyboard.press(findChord);
	await expect(
		band(mainWindow).getByRole('tab', { name: 'Tabs' }),
	).toHaveAttribute('aria-selected', 'true');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('api');

	// A row being renamed keeps the chord: the rename field keeps focus.
	await field.press('Escape');
	await field.press('Escape');
	const row = folderGroup(mainWindow, 'General')
		.locator('.folders-tree__row--terminal')
		.first();
	await row.locator('.folders-tree__name').dblclick();
	const rename = row.locator('.folders-tree__rename');
	await expectStableInputFocus(rename);
	await mainWindow.keyboard.press(findChord);
	await expect(rename).toBeFocused();
	await expect(field).toHaveCount(0);
	await rename.press('Escape');
	await expect(rename).toHaveCount(0);

	// And back in a terminal, the terminal's search again.
	await pressInTerminal(findChord, panel);
	await expect(terminalSearch).toBeVisible();
	await expect(field).toHaveCount(0);
});

test('screenshots: the narrow-width switcher search, for comparison', async ({
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	await seedTabs(mainWindow, tempDir);
	await atWindowWidth(electronApp, mainWindow, 390, async () => {
		const breadcrumb = mainWindow.locator('[data-compact-breadcrumb="true"]');
		await expect(breadcrumb).toBeVisible();
		await breadcrumb.click();
		const drawer = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
		await expect(drawer).toBeVisible();
		await drawer
			.getByRole('button', { name: 'Search terminals and projects' })
			.click();
		const compactField = drawer.getByRole('searchbox', {
			name: 'Search terminals and projects',
		});
		await expect(compactField).toBeFocused();
		await shot(mainWindow, testInfo, 'tabs-search-empty-390');
		await compactField.fill('api');
		await shot(mainWindow, testInfo, 'tabs-search-filtered-390');
		await compactField.fill('zzz');
		await shot(mainWindow, testInfo, 'tabs-search-no-match-390');
	});
});
