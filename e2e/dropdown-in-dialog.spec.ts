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
import { expectBleedsIntoButton } from './support/joined-menu';
import { contextMenuItem, setProjectRoot } from './support/ui';

/**
 * Issue #804: opening a choice inside a dialog must not move or resize the
 * dialog. Its options float over the dialog, joined to the choice's box, and
 * the dialog stays exactly where it was.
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
	await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(bounds.width);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path, animations: 'disabled' });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function rect(locator: Locator) {
	const box = await locator.boundingBox();
	if (!box) throw new Error('not on screen');
	return {
		x: Math.round(box.x),
		y: Math.round(box.y),
		width: Math.round(box.width),
		height: Math.round(box.height),
	};
}

/** Opens the dialog's choice and checks the dialog neither moved nor grew. */
async function opensOverDialog(
	page: Page,
	dialog: Locator,
	testInfo: TestInfo,
	name: string,
): Promise<void> {
	const box = dialog.getByRole('combobox');
	const before = await rect(dialog);
	await box.click();
	const options = page.getByRole('option');
	await expect(options).toHaveCount(2);
	await expect(options.first()).toBeVisible();
	await shot(page, testInfo, name);
	expect(await rect(dialog), 'the dialog keeps its place and size').toEqual(before);
	// The options are drawn over the dialog, not inside it, and are read as a
	// listbox while the dialog is modal.
	await expect(dialog.getByRole('option')).toHaveCount(0);
	// It is the topmost modal while open, so it is read even where what is
	// outside the topmost modal is hidden.
	await expect(page.getByRole('dialog', { name: 'Its panel' })).toHaveAttribute('aria-modal', 'true');
	await expect(page.getByRole('listbox', { name: 'Its panel' })).toMatchAriaSnapshot(`
		- listbox "Its panel":
		  - option /Move to General/ [selected]
		  - option /Close it/
	`);
	if ((await page.evaluate(() => window.innerWidth)) >= 600)
		await expectBleedsIntoButton(box, page.getByRole('listbox', { name: 'Its panel' }), 'Its panel');
	// Choosing closes the list and leaves the dialog open, still where it was.
	await options.first().click();
	await expect(page.getByRole('option')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(box).toHaveAttribute('data-value', 'move');
	expect(await rect(dialog)).toEqual(before);
	// Escape closes only the list, not the dialog.
	await box.click();
	await expect(page.getByRole('option')).toHaveCount(2);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('option')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(box).toBeFocused();
	// Tab closes only the list.
	await box.click();
	await expect(page.getByRole('option')).toHaveCount(2);
	await page.keyboard.press('Tab');
	await expect(page.getByRole('option')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	// A press where Delete is closes only the list: nothing is deleted. (On a
	// phone the list's sheet covers the dialog's buttons.)
	if ((await page.evaluate(() => window.innerWidth)) >= 600) {
		await box.click();
		await expect(page.getByRole('option')).toHaveCount(2);
		const verb = await dialog.getByRole('button', { name: 'Delete' }).boundingBox();
		if (!verb) throw new Error('Delete is not on screen');
		await page.mouse.click(verb.x + verb.width / 2, verb.y + verb.height / 2);
		await expect(page.getByRole('option')).toHaveCount(0);
		await expect(dialog).toBeVisible();
		expect(await rect(dialog)).toEqual(before);
	}
}

test('a choice in the delete-worktree dialog opens over it without moving it', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}, testInfo) => {
	const base = await realpath((await createWorkspace({ name: 'dropdown-in-dialog' })).rootDir);
	const root = join(base, 'terminay');
	await mkdir(root);
	await writeFile(join(root, 'README.md'), '# Terminay\n', 'utf8');
	await initRepository(root);
	await git(root, 'worktree', 'add', '-b', 'issue-735-pty', join(base, 'terminay-wt-735'));
	await resize(mainWindow, electronApp, WIDE);
	await setProjectRoot(mainWindow, root);
	await expect(folderRow(mainWindow, 'issue-735-pty')).toBeVisible({ timeout: 10_000 });
	await selectFolder(mainWindow, 'issue-735-pty');
	await appHarness.sendAppCommand('new-terminal');
	await expect(folderTerminals(mainWindow, 'issue-735-pty')).toHaveCount(1);

	await openFolderMenu(mainWindow, 'issue-735-pty');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	const dialog = mainWindow.getByRole('alertdialog', { name: /^Delete issue-735-pty/ });
	await expect(dialog).toBeVisible();
	await shot(mainWindow, testInfo, 'wide-dialog-closed');
	await opensOverDialog(mainWindow, dialog, testInfo, 'wide-dialog-choice-open');

	// On a phone the dialog is a sheet, and the choice's sheet goes over it.
	await resize(mainWindow, electronApp, PHONE);
	await expect(dialog).toBeVisible();
	await shot(mainWindow, testInfo, 'phone-dialog-closed');
	await opensOverDialog(mainWindow, dialog, testInfo, 'phone-dialog-choice-open');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();
});
