import { realpath } from 'node:fs/promises';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import { activeStartChooser, activeTerminalCwd } from './support/project-start';
import {
	chooseOption,
	recordShortcut,
	shortcutMenu,
	shortcutRow,
} from './support/settings';
import { reviewImage } from './support/review-images';
import { setProjectRoot } from './support/ui';

async function openMenu(page: Page, name: 'Terminay' | 'View' | 'Edit') {
	await page
		.getByRole('menubar')
		.getByRole('menuitem', { name, exact: true })
		.click();
	return page.getByRole('menu', { name, exact: true });
}

async function openDeviceSettings(page: Page) {
	const menu = await openMenu(page, 'Terminay');
	await menu.getByRole('menuitem', { name: 'Settings', exact: true }).click();
	const settings = page.locator('[data-in-page-window="settings"]');
	await settings
		.getByRole('button', { name: 'This device', exact: true })
		.click();
	return settings;
}

async function openShortcuts(page: Page) {
	const settings = await openDeviceSettings(page);
	await settings
		.getByRole('button', { name: 'Shortcuts', exact: true })
		.click();
	return settings;
}

// @covers settings-shortcuts-and-desktop-integration: In-page menu commands do not depend on a binding
test('New terminal tab still creates a tab after its old binding is reassigned', async ({
	mainWindow,
}, testInfo) => {
	const captureImages = process.env.TERMINAY_E2E_REVIEW_IMAGES === '1';
	if (captureImages)
		await mainWindow.setViewportSize({ width: 960, height: 720 });
	const terminals = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content',
	);
	await mainWindow.keyboard.press('ControlOrMeta+t');
	await expect(terminals).toHaveCount(2);

	const settings = await openShortcuts(mainWindow);
	const newTerminal = shortcutRow(settings, /^New terminal tab/u);
	await recordShortcut(newTerminal);
	await mainWindow.keyboard.press('ControlOrMeta+Alt+t');
	await expect(newTerminal).toHaveAttribute('data-shortcut', 'CmdOrCtrl+Alt+T');
	const closeTab = shortcutRow(settings, /^Close active tab/u);
	await recordShortcut(closeTab);
	await mainWindow.keyboard.press('ControlOrMeta+t');
	await expect(closeTab).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T');
	await settings.getByRole('button', { name: 'Close', exact: true }).click();

	const menu = await openMenu(mainWindow, 'Terminay');
	const item = menu.getByRole('menuitem', {
		name: 'New terminal tab',
		exact: true,
	});
	const isMac = await mainWindow.evaluate(() =>
		navigator.userAgent.includes('Mac'),
	);
	await expect
		.soft(item)
		.toHaveAttribute(
			'aria-keyshortcuts',
			isMac ? 'Meta+Alt+T' : 'Control+Alt+T',
		);
	await expect.soft(item).toContainText(isMac ? '⌘⌥T' : 'Ctrl+Alt+T');
	if (captureImages) {
		await mainWindow.screenshot({
			path: testInfo.outputPath('browser-menu-shortcut-dark.png'),
		});
	}
	await item.click();
	await expect(terminals).toHaveCount(3);

	await mainWindow.keyboard.press('ControlOrMeta+Alt+t');
	await expect(terminals).toHaveCount(4);
	await mainWindow.keyboard.press('ControlOrMeta+t');
	await expect(terminals).toHaveCount(3);

	const edit = await openMenu(mainWindow, 'Edit');
	const redo = edit.getByRole('menuitem', { name: 'Redo', exact: true });
	await expect(redo).toHaveAttribute(
		'aria-keyshortcuts',
		isMac ? 'Meta+Shift+Z' : 'Control+Shift+Z',
	);
	await expect(redo).toContainText(isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z');
	await mainWindow.keyboard.press('Escape');
	await expect(edit).toBeHidden();

	if (captureImages) {
		const appearance = await openDeviceSettings(mainWindow);
		await appearance
			.getByRole('button', { name: 'Appearance', exact: true })
			.click();
		await chooseOption(appearance, 'Appearance', 'light');
		await expect(mainWindow.locator('html')).toHaveAttribute(
			'data-tds-theme',
			'light',
		);
		await appearance
			.getByRole('button', { name: 'Close', exact: true })
			.click();
		await openMenu(mainWindow, 'Terminay');
		await expect(item).toBeVisible();
		await mainWindow.screenshot({
			path: testInfo.outputPath('browser-menu-shortcut-light.png'),
		});
	}
});

test('unbound project and file explorer commands still run from the browser menu', async ({
	createWorkspace,
	mainWindow,
}) => {
	const settings = await openShortcuts(mainWindow);
	for (const name of [
		/^New project/u,
		/^Set project root folder/u,
		/^Toggle file explorer sidebar/u,
	]) {
		const row = shortcutRow(settings, name);
		await shortcutMenu(row, 'Clear shortcut');
		await expect(row).toHaveAttribute('data-shortcut', '');
	}
	await settings.getByRole('button', { name: 'Close', exact: true }).click();

	const cwd = await activeTerminalCwd(mainWindow);
	const other = await createWorkspace({ name: 'different-project-root' });
	await setProjectRoot(mainWindow, other.rootDir);
	const project = mainWindow.locator('.project-workspace--active');
	await expect(project).toHaveAttribute(
		'data-terminay-project-root',
		await realpath(other.rootDir),
	);

	const selectUnbound = async (name: string, menuName: 'Terminay' | 'View') => {
		const menu = await openMenu(mainWindow, menuName);
		const item = menu.getByRole('menuitem', { name, exact: true });
		await expect.soft(item).not.toHaveAttribute('aria-keyshortcuts');
		await expect
			.soft(item.locator('.connected-web-menu__shortcut'))
			.toHaveCount(0);
		await item.click();
	};
	await selectUnbound('Set project root to working directory', 'View');
	await expect(project).toHaveAttribute('data-terminay-project-root', cwd);
	const sidebar = project.locator('.file-explorer-sidebar');
	await expect(sidebar).toHaveCount(0);
	await selectUnbound('Toggle file explorer sidebar', 'View');
	await expect(sidebar).toBeVisible();
	await selectUnbound('New project', 'Terminay');
	await expect(activeStartChooser(mainWindow)).toBeVisible();
});

async function captureLightShortcutRecording(
	page: Page,
	settings: Locator,
	testInfo: TestInfo,
	width: number,
	height: number,
	name: string,
) {
	if (process.env.TERMINAY_E2E_REVIEW_IMAGES !== '1') return;
	await page.setViewportSize({ width: 1120, height: 780 });
	await settings.getByRole('button', { name: 'Appearance', exact: true }).click();
	await chooseOption(settings, 'Appearance', 'light');
	await expect(page.locator('html')).toHaveAttribute('data-tds-theme', 'light');
	await settings.getByRole('button', { name: 'Shortcuts', exact: true }).click();
	await page.setViewportSize({ width, height });
	await recordShortcut(shortcutRow(settings, /^New terminal tab/u));
	await reviewImage(page, testInfo, name);
}

test('cancels shortcut recording with a mouse at a narrow width', async ({
	mainWindow,
}, testInfo) => {
	await mainWindow.setViewportSize({ width: 1120, height: 780 });
	const settings = await openShortcuts(mainWindow);
	const row = shortcutRow(settings, /^New terminal tab/u);
	const more = row.getByRole('button', { name: 'New terminal tab shortcut' });
	const record = row.getByRole('button', { name: 'Record', exact: true });
	const cancel = row.getByRole('button', { name: 'Cancel', exact: true });
	const detail = await row.locator('.tds-row-detail').innerText();

	await record.click();
	await expect(cancel).toHaveAccessibleDescription(
		'Press a key combination, or Esc to cancel.',
	);
	await expect(cancel).toHaveAttribute('data-kind', 'quiet');
	await expect(row).toHaveAttribute('data-selected', '');
	await expect(row.locator('.tds-row-value')).toBeHidden();
	await expect(more).toBeHidden();
	if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
		await reviewImage(mainWindow, testInfo, 'shortcut-recording-desktop-dark');
	}

	await mainWindow.setViewportSize({ width: 570, height: 780 });
	await expect(cancel).toHaveAccessibleDescription(
		'Press a key combination, or Esc to cancel.',
	);
	await cancel.click();
	await expect(record).toBeFocused();
	await expect(row.locator('.tds-row-detail')).toHaveText(detail);
	await expect(row).not.toHaveAttribute('data-selected');
	await mainWindow.keyboard.press('Tab');
	await expect(more).toBeFocused();
	await expect(row).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T');
	await captureLightShortcutRecording(
		mainWindow, settings, testInfo, 1120, 780, 'shortcut-recording-desktop-light',
	);
});

test.describe('shortcut recording on touch', () => {
	test.use({ hasTouch: true });

	// @covers settings-shortcuts-and-desktop-integration: Shortcut recording can be cancelled
	test('cancels shortcut recording with a second tap', async ({ mainWindow }, testInfo) => {
		const settings = await openShortcuts(mainWindow);
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		const row = shortcutRow(settings, /^New terminal tab/u);
		const record = row.getByRole('button', { name: 'Record', exact: true });
		const more = row.getByRole('button', { name: 'New terminal tab shortcut' });
		const cancel = row.getByRole('button', { name: 'Cancel', exact: true });
		const detail = await row.locator('.tds-row-detail').innerText();

		await record.tap();
		await expect(row).toHaveAttribute('data-shortcut-listening', 'true');
		// The first run used the same assertion with the original Record label.
		await row.getByRole('button', { name: /^(Record|Cancel)$/u }).tap();
		await expect(row).not.toHaveAttribute('data-shortcut-listening', 'true');
		await expect(row).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T');
		await expect(record).toBeFocused();
		await expect(row.locator('.tds-row-detail')).toHaveText(detail);
		await expect(row).not.toHaveAttribute('data-selected');
		await mainWindow.keyboard.press('Tab');
		await expect(more).toBeFocused();
		await expect(row).toHaveAttribute('data-shortcut', 'CmdOrCtrl+T');

		await record.tap();
		await expect(cancel).toHaveAccessibleDescription('Press keys on a connected keyboard.');
		await expect(row).toHaveAttribute('data-selected', '');
		await expect(row.locator('.tds-row-value')).toBeHidden();
		await expect(more).toBeHidden();
		if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
			await reviewImage(mainWindow, testInfo, 'shortcut-recording-mobile-dark');
		}

		await mainWindow.setViewportSize({ width: 1120, height: 780 });
		await expect(cancel).toHaveAccessibleDescription('Press keys on a connected keyboard.');
		await cancel.tap();
		await captureLightShortcutRecording(
			mainWindow, settings, testInfo, 390, 844, 'shortcut-recording-mobile-light',
		);
	});
});

test.describe('compact browser menu', () => {
	test.use({ hasTouch: true });

	test('runs cleared and rebound commands from the application menu sheet', async ({
		mainWindow,
	}, testInfo) => {
		const settings = await openShortcuts(mainWindow);
		const terminalShortcut = shortcutRow(settings, /^New terminal tab/u);
		await shortcutMenu(terminalShortcut, 'Clear shortcut');
		await expect(terminalShortcut).toHaveAttribute('data-shortcut', '');
		const commandBarShortcut = shortcutRow(settings, /^Open command bar/u);
		await recordShortcut(commandBarShortcut);
		await mainWindow.keyboard.press('ControlOrMeta+Alt+l');
		await expect(commandBarShortcut).toHaveAttribute(
			'data-shortcut',
			'CmdOrCtrl+Alt+L',
		);
		await settings.getByRole('button', { name: 'Close', exact: true }).click();

		await mainWindow.setViewportSize({ width: 390, height: 740 });
		const switcher = mainWindow.locator('[data-compact-breadcrumb="true"]');
		await switcher.tap();
		const terminay = await openMenu(mainWindow, 'Terminay');
		const newTerminal = terminay.getByRole('menuitem', {
			name: 'New terminal tab',
			exact: true,
		});
		await expect(newTerminal).not.toHaveAttribute('aria-keyshortcuts');
		await expect(newTerminal).toHaveText('New terminal tab');
		await newTerminal.tap();
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);

		await switcher.tap();
		const view = await openMenu(mainWindow, 'View');
		const commandBar = view.getByRole('menuitem', {
			name: 'Open command bar',
			exact: true,
		});
		const isMac = await mainWindow.evaluate(() =>
			navigator.userAgent.includes('Mac'),
		);
		await expect(commandBar).toHaveAttribute(
			'aria-keyshortcuts',
			isMac ? 'Meta+Alt+L' : 'Control+Alt+L',
		);
		await expect(commandBar).toContainText(isMac ? '⌘⌥L' : 'Ctrl+Alt+L');
		if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
			await view.screenshot({
				animations: 'disabled',
				path: testInfo.outputPath('browser-menu-shortcut-compact.png'),
			});
		}
		await commandBar.tap();
		await expect(
			mainWindow.getByRole('dialog', { name: 'Command bar' }),
		).toBeVisible();
	});
});
