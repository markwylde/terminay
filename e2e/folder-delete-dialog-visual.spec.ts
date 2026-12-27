import { reviewImage as shot } from './support/review-images';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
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
 * desktop's, for review. The Close terminals too switch must line up with the
 * dialog's own text at both (rule 28).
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

/** The window has its new width before the dialog has laid out for it, so
 * the two are compared once the layout settles. */
async function expectAligned(a: Locator, b: Locator): Promise<void> {
	await expect
		.poll(async () => (await left(a)) - (await left(b)))
		.toBe(0);
}

// @covers project-folders: Folder questions and the empty folder use shared parts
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
	const toggle = dialog.getByRole('switch', { name: 'Close its terminal too' });
	await expect(toggle).toHaveAttribute('aria-checked', 'false');

	await shot(mainWindow, testInfo, 'wide-delete-worktree');
	await expectAligned(toggle, title);
	// Turning it on keeps the question where it was and only changes the switch.
	const before = await dialog.boundingBox();
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'true');
	await expect(dialog).toBeVisible();
	expect((await dialog.boundingBox())?.x).toBe(before?.x);
	await shot(mainWindow, testInfo, 'wide-delete-worktree-close');
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'false');

	await resize(mainWindow, electronApp, PHONE);
	await expect(dialog).toBeVisible();
	await shot(mainWindow, testInfo, 'phone-delete-worktree');
	await expectAligned(toggle, title);
	await mainWindow.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});
