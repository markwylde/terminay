import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	folderRow,
	folderTerminals,
	git,
	initRepository,
	openFolderMenu,
	selectFolder,
} from './support/folders';
import { contextMenuItem, setProjectRoot } from './support/ui';

/**
 * The question asked before deleting a worktree, at a phone's width and at a
 * desktop's, for review. The panels choice must line up with the dialog's own
 * text at both (rule 28): issue #726 had its label pressed against the edge of
 * its band.
 */

test.describe.configure({ timeout: 120_000 });

const WIDE = { x: 40, y: 40, width: 960, height: 720 } as const;
const PHONE = { x: 40, y: 40, width: 390, height: 844 } as const;

async function resize(
	page: Page,
	electronApp: ElectronApplication,
	bounds: { x: number; y: number; width: number; height: number },
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds(next);
	}, bounds);
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBe(bounds.width);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** The delete question, whichever kind of dialog draws it. */
function question(page: Page): Locator {
	return page
		.locator('[role="dialog"], [role="alertdialog"]')
		.filter({ has: page.getByRole('heading', { name: /^Delete/ }) });
}

async function left(locator: Locator): Promise<number> {
	const box = await locator.boundingBox();
	if (!box) throw new Error('not on screen');
	return Math.round(box.x);
}

test('the worktree delete question at phone and desktop widths', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}, testInfo) => {
	const base = await realpath((await createWorkspace({ name: 'fdd-visual' })).rootDir);
	const root = join(base, 'terminay');
	await mkdir(root);
	await writeFile(join(root, 'README.md'), '# Terminay\n', 'utf8');
	await initRepository(root);
	await git(
		root,
		'worktree',
		'add',
		'-b',
		'feat/open-selected-path',
		join(base, 'terminay-wt-open-path'),
	);
	await resize(mainWindow, electronApp, WIDE);
	await setProjectRoot(mainWindow, root);
	await expect(folderRow(mainWindow, 'feat/open-selected-path')).toBeVisible({
		timeout: 10_000,
	});
	await selectFolder(mainWindow, 'feat/open-selected-path');
	await appHarness.sendAppCommand('new-terminal');
	await expect(folderTerminals(mainWindow, 'feat/open-selected-path')).toHaveCount(1);

	await openFolderMenu(mainWindow, 'feat/open-selected-path');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	const dialog = question(mainWindow);
	await expect(dialog).toBeVisible();
	const title = dialog.getByRole('heading', { name: /^Delete/ });
	const label = dialog.locator('.tds-choice-label');
	const box = dialog.getByRole('combobox');

	await shot(mainWindow, testInfo, 'wide-delete-worktree');
	// From 600px the choice is a box under its label; both start with the title.
	expect(await left(label)).toBe(await left(title));
	const boxText = box.locator('.tds-cut');
	expect(Math.abs((await left(boxText)) - (await left(title)))).toBeLessThanOrEqual(1);
	// Its options open over the question, joined to its box, and the question
	// stays where it was (rule 18).
	const closed = await dialog.boundingBox();
	await box.click();
	await expect(mainWindow.getByRole('option')).toHaveCount(2);
	await expect(dialog.getByRole('option')).toHaveCount(0);
	expect(await dialog.boundingBox()).toEqual(closed);
	await shot(mainWindow, testInfo, 'wide-delete-worktree-open');
	await mainWindow.keyboard.press('Escape');
	await expect(mainWindow.getByRole('option')).toHaveCount(0);
	await expect(dialog).toBeVisible();

	await resize(mainWindow, electronApp, PHONE);
	await expect(dialog).toBeVisible();
	await shot(mainWindow, testInfo, 'phone-delete-worktree');
	// On a phone the choice is a row: its label is in line with the title,
	// and its band reaches both edges of the sheet.
	expect(await left(label)).toBe(await left(title));
	const band = dialog.locator('.tds-choice');
	const [bandBox, dialogBox] = await Promise.all([band.boundingBox(), dialog.boundingBox()]);
	expect(Math.round(bandBox?.x ?? -1)).toBe(Math.round(dialogBox?.x ?? -2));
	expect(Math.round((bandBox?.x ?? 0) + (bandBox?.width ?? 0))).toBe(
		Math.round((dialogBox?.x ?? 0) + (dialogBox?.width ?? 0)),
	);
	await box.click();
	await expect(mainWindow.getByRole('option')).toHaveCount(2);
	await shot(mainWindow, testInfo, 'phone-delete-worktree-open');
	await mainWindow.keyboard.press('Escape');
	await expect(dialog).toBeVisible();
});
