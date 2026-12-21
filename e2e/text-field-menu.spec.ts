import { expect, test } from './fixtures';
import { createStartedProject } from './support/project-start';
import {
	chooseNativeMenuItem,
	dismissNativeMenu,
	flaggedWords,
	isNativeMenuOpen,
	lastNativeMenu,
	lastNativeMenuPoint,
	recordNativeMenus,
} from './support/spelling';

/**
 * The native context menu Desktop opens on a text field (issue #1418). Its
 * spelling half is in `bots.spec.ts`, on the composer it was reported for.
 */

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('a Settings text field opens the edit menu, by pointer and by keyboard', async ({
	appHarness,
	electronApp,
}) => {
	const settings = await appHarness.openSettingsAt('device', 'appearance');
	await recordNativeMenus(electronApp, settings);
	const search = settings.locator('input[type="search"]').first();
	// Named, so the locator still finds it once it is made a password field.
	await search.evaluate((node) => node.setAttribute('data-e2e-field', ''));
	const field = settings.locator('[data-e2e-field]');
	await field.click();

	await field.click({ button: 'right' });
	await expect
		.poll(() => lastNativeMenu(electronApp))
		.toEqual([
			'Undo (off)',
			'Redo (off)',
			'---',
			'Cut (off)',
			'Copy (off)',
			expect.stringMatching(/^Paste/),
			expect.stringMatching(/^Select all/),
		]);
	await dismissNativeMenu(electronApp);

	await field.pressSequentially('theme');
	await field.click({ button: 'right' });
	await expect.poll(() => lastNativeMenu(electronApp)).toContain('Select all');
	await chooseNativeMenuItem(electronApp, 'Select all');
	await expect
		.poll(() =>
			field.evaluate((node: HTMLInputElement) => [
				node.selectionStart,
				node.selectionEnd,
			]),
		)
		.toEqual([0, 5]);

	// The keyboard opens the same menu at the field, wherever the pointer is.
	await settings.mouse.move(5, 5);
	await field.press('ContextMenu');
	await expect.poll(() => lastNativeMenu(electronApp)).toContain('Cut');
	const box = await field.boundingBox();
	if (!box) throw new Error('The field has no geometry');
	const { x = -1, y = -1 } = await lastNativeMenuPoint(electronApp);
	expect(x).toBeGreaterThanOrEqual(Math.floor(box.x));
	expect(x).toBeLessThanOrEqual(Math.ceil(box.x + box.width));
	expect(y).toBeGreaterThanOrEqual(Math.floor(box.y));
	expect(y).toBeLessThanOrEqual(Math.ceil(box.y + box.height) + 8);
	await chooseNativeMenuItem(electronApp, 'Cut');
	await expect(field).toHaveValue('');

	// A password never leaves its field this way.
	await field.evaluate((node: HTMLInputElement) => {
		node.type = 'password';
	});
	await field.pressSequentially('theme');
	await field.selectText();
	await field.click({ button: 'right' });
	await expect.poll(() => lastNativeMenu(electronApp)).toContain('Cut (off)');
	expect(await lastNativeMenu(electronApp)).toContain('Copy (off)');
	await dismissNativeMenu(electronApp);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
test('a terminal keeps its own menu, and plain text has none', async ({
	electronApp,
	mainWindow,
}) => {
	await createStartedProject(mainWindow);
	await recordNativeMenus(electronApp, mainWindow);

	await mainWindow
		.locator('.project-workspace--active .terminal-panel:visible')
		.first()
		.click({ button: 'right' });
	await expect(mainWindow.locator('.context-menu')).toBeVisible();
	// The page cancelled the event, so the host never heard of it.
	expect(await flaggedWords(electronApp)).toEqual([]);
	expect(await lastNativeMenu(electronApp)).toEqual([]);
	await mainWindow.locator('body').dispatchEvent('mousedown');
	await expect(mainWindow.locator('.context-menu')).toHaveCount(0);

	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	await mainWindow
		.locator('.home-view:not(.home-view--hidden)')
		.first()
		.getByRole('heading')
		.first()
		.click({ button: 'right' });
	await expect.poll(async () => (await flaggedWords(electronApp)).length).toBe(1);
	expect(await lastNativeMenu(electronApp)).toEqual([]);
});

// @covers settings-shortcuts-and-desktop-integration: Desktop text field menu
// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
test('the menu arms no clipboard read, and closes when its page is replaced', async ({
	electronApp,
	mainWindow,
}) => {
	await recordNativeMenus(electronApp, mainWindow);
	await electronApp.evaluate(({ clipboard }) =>
		clipboard.writeText('terminay-clipboard-secret-1418'),
	);
	const addField = () =>
		mainWindow.evaluate(() => {
			const field = document.createElement('textarea');
			field.id = 'e2e-field';
			field.style.cssText =
				'position:fixed;left:300px;top:300px;width:300px;height:100px;z-index:99999';
			document.body.append(field);
		});
	const field = mainWindow.locator('#e2e-field');

	await addField();
	await field.click({ button: 'right' });
	await expect.poll(() => lastNativeMenu(electronApp)).toContain('Paste');
	await chooseNativeMenuItem(electronApp, 'Paste');
	await expect(field).toHaveValue('terminay-clipboard-secret-1418');
	// The next click in the page chose nothing, so the page may not read.
	await field.click();
	const read = await mainWindow.evaluate(async () => {
		try {
			return JSON.stringify(await window.terminayHost?.readTerminalClipboard());
		} catch (error) {
			return `refused: ${error instanceof Error ? error.message : error}`;
		}
	});
	expect(read).toMatch(/^refused: /);

	await field.click({ button: 'right' });
	await expect.poll(() => lastNativeMenu(electronApp)).toContain('Paste');
	expect(await isNativeMenuOpen(electronApp)).toBe(true);
	await mainWindow.reload();
	await expect.poll(() => isNativeMenuOpen(electronApp)).toBe(false);
	expect(await lastNativeMenu(electronApp)).toContain('Paste (off)');
});
