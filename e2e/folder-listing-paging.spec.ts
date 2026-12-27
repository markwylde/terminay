import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import { keepReviewImages } from './support/review-images';
import {
	fileExplorerItem,
	openFileExplorer,
	setProjectRoot,
} from './support/ui';

const fileName = (index: number) =>
	`item-${String(index).padStart(5, '0')}.txt`;

async function fill(directory: string, count: number): Promise<void> {
	for (let start = 0; start < count; start += 500) {
		await Promise.all(
			Array.from({ length: Math.min(500, count - start) }, (_, offset) =>
				writeFile(join(directory, fileName(start + offset)), ''),
			),
		);
	}
}

// Seed the browser device preference before the workspace reads it on startup.
test.beforeEach(async ({ page }, info) => {
	if (!keepReviewImages(info)) return;
	await page.addInitScript(() => {
		localStorage.setItem('terminay.connection-host-settings.v1', JSON.stringify({ appearance: 'system' }));
	});
});

/** The window in both appearances, with `target` scrolled into view. */
async function shoot(
	page: Page,
	info: TestInfo,
	name: string,
	target: Locator,
): Promise<void> {
	if (!keepReviewImages(info)) return;
	for (const colorScheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme });
		// Wait for the application to apply the media change before capture.
		await page.waitForFunction(
			(scheme) => document.documentElement.dataset.tdsTheme === scheme,
			colorScheme,
			{ timeout: 90_000 },
		);
		await target.scrollIntoViewIfNeeded();
		await page.screenshot({
			path: info.outputPath(`${name}-${colorScheme}.png`),
		});
	}
	await page.emulateMedia({ colorScheme: null });
}

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test('the Explorer and the Folder tab show all 302 items of a folder', async ({
	createWorkspace,
	mainWindow,
}, info) => {
	const workspace = await createWorkspace({
		name: 'listing-paging',
		seed: { directories: ['many'] },
	});
	await fill(join(workspace.rootDir, 'many'), 302);
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);

	await fileExplorerItem(mainWindow, 'many').click();
	const explorerItems = mainWindow
		.locator('.file-explorer-tree-item')
		.filter({ hasText: 'item-' });
	await expect(explorerItems.first()).toBeVisible();
	await shoot(mainWindow, info, 'explorer-302', explorerItems.last());
	await expect.soft(explorerItems).toHaveCount(302);

	await fileExplorerItem(mainWindow, 'many').dblclick();
	const tab = mainWindow.locator('.folder-viewer:visible');
	await expect(tab.locator('.folder-viewer__title')).toHaveText('many');
	await expect(tab.locator('.folder-viewer__meta')).toContainText('file');
	await shoot(
		mainWindow,
		info,
		'folder-302',
		tab.locator('.folder-viewer__meta'),
	);
	await expect
		.soft(tab.locator('.folder-viewer__meta'))
		.toHaveText('302 files · 0 folders');
});

// @covers file-explorer-and-folder-tabs: A listing cut short at the limit says so
test('a listing past the limit says so in the Explorer and the Folder tab', async ({
	createWorkspace,
	mainWindow,
}, info) => {
	test.setTimeout(240_000);
	const workspace = await createWorkspace({
		name: 'listing-limit',
		seed: { directories: ['huge'] },
	});
	await fill(join(workspace.rootDir, 'huge'), 5_002);
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	const note = 'Showing the first 5,000 of 5,002 items.';

	await fileExplorerItem(mainWindow, 'huge').click();
	const explorer = mainWindow.locator(
		'.project-workspace--active .file-explorer-tree',
	);
	const explorerItems = explorer
		.locator('.file-explorer-tree-item')
		.filter({ hasText: 'item-' });
	await expect(explorerItems.first()).toBeVisible({ timeout: 90_000 });
	await expect(explorerItems).toHaveCount(5_000, { timeout: 90_000 });
	await shoot(mainWindow, info, 'explorer-limit', explorerItems.last());
	await expect.soft(explorer.getByText(note)).toBeVisible({ timeout: 90_000 });

	// The first click collapses 5,000 rows, which can hold a loaded runner's
	// renderer past the 5s action timeout before the second click lands.
	await fileExplorerItem(mainWindow, 'huge').dblclick({ timeout: 90_000 });
	const tab = mainWindow.locator('.folder-viewer:visible');
	await expect(tab.locator('.folder-viewer__meta')).toContainText(/file|item/, {
		timeout: 90_000,
	});
	await shoot(
		mainWindow,
		info,
		'folder-limit',
		tab.locator('.folder-viewer__meta'),
	);
	await expect.soft(tab.getByText(note)).toBeVisible();
	await expect
		.soft(tab.locator('.folder-viewer__meta'))
		.toHaveText('5,002 items');
});

// @covers file-explorer-and-folder-tabs: A listing cut short at the limit says so
test('a subfolder past the limit has its note after its items in a Folder tab', async ({
	createWorkspace,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const workspace = await createWorkspace({
		name: 'listing-subfolder',
		seed: { directories: ['outer/huge'] },
	});
	await fill(join(workspace.rootDir, 'outer', 'huge'), 5_002);
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);

	await fileExplorerItem(mainWindow, 'outer').dblclick();
	const tab = mainWindow.locator('.folder-viewer:visible');
	await tab
		.locator('.folder-viewer__tree-summary')
		.filter({ hasText: 'huge' })
		.click();
	const note = tab.getByText('Showing the first 5,000 of 5,002 items.');
	await expect(note).toBeVisible({ timeout: 90_000 });
	expect(
		await note.evaluate(
			(element) => element.previousElementSibling?.textContent,
		),
	).toContain(fileName(4_999));
	await expect(tab.locator('.folder-viewer__meta')).toHaveText(
		'0 files · 1 folder',
	);
});
