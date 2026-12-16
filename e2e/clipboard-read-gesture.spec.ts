import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chooseEditPaste, pressAsTheSystem } from './support/system-input';
import { contextMenuItem } from './support/ui';

const activeRows = (page: Page) =>
	page
		.locator('.project-workspace--active .terminal-panel .xterm-rows')
		.first();

async function focusTerminal(page: Page): Promise<void> {
	await page
		.locator('.project-workspace--active .terminal-panel')
		.first()
		.click();
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					document.activeElement?.classList.contains('xterm-helper-textarea') ??
					false,
			),
		)
		.toBe(true);
}

/** Whatever the page can get from the bridge on its own, right now. */
async function pageReadsClipboard(page: Page): Promise<string> {
	return page.evaluate(async () => {
		try {
			return JSON.stringify(await window.terminayHost?.readTerminalClipboard());
		} catch (error) {
			return `refused: ${error instanceof Error ? error.message : error}`;
		}
	});
}

/**
 * The server UI is a document served by whichever server this window is bound
 * to. It may read the host clipboard for a paste the person made, and at no
 * other time (#742).
 */
test.describe('Desktop clipboard reads need a paste gesture', () => {
	const secret = 'terminay-clipboard-secret-742';

	test.beforeEach(async ({ electronApp }) => {
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, secret);
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('a page script cannot read the clipboard without a paste', async ({
		mainWindow,
	}) => {
		const reads = await mainWindow.evaluate(async () => {
			const settle = async (read: (() => Promise<unknown>) | undefined) => {
				if (read === undefined) return 'missing';
				try {
					return JSON.stringify(await read());
				} catch (error) {
					return `refused: ${error instanceof Error ? error.message : error}`;
				}
			};
			const host = window.terminayHost;
			return {
				text: await settle(host?.readTerminalClipboard),
				upload: await settle(host?.readTerminalClipboardForUpload),
			};
		});

		expect(reads.text).not.toContain(secret);
		expect(reads.text).toMatch(/^refused: /);
		expect(reads.upload).not.toContain(secret);
		expect(reads.upload).toMatch(/^refused: /);
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('the paste shortcut still pastes, once', async ({
		electronApp,
		mainWindow,
	}) => {
		const marker = 'terminay-shortcut-paste-742';
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, marker);

		await focusTerminal(mainWindow);
		await pressAsTheSystem(electronApp, 'V', ['control', 'shift']);
		await expect(activeRows(mainWindow)).toContainText(marker);

		// The paste spent its grant: the page cannot read again on its own.
		expect(await pageReadsClipboard(mainWindow)).toMatch(/^refused: /);
		await mainWindow.keyboard.press('Control+C');
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('Shift+Insert still pastes', async ({ electronApp, mainWindow }) => {
		test.skip(
			process.platform === 'darwin',
			'Shift+Insert is not a macOS paste.',
		);
		const marker = 'terminay-shift-insert-paste-742';
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, marker);

		await focusTerminal(mainWindow);
		await pressAsTheSystem(electronApp, 'Insert', ['shift']);
		await expect(activeRows(mainWindow)).toContainText(marker);
		await mainWindow.keyboard.press('Control+C');
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('the Edit menu Paste still pastes', async ({
		electronApp,
		mainWindow,
	}) => {
		const marker = 'terminay-edit-menu-paste-742';
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, marker);

		await focusTerminal(mainWindow);
		await chooseEditPaste(electronApp);
		await expect(activeRows(mainWindow)).toContainText(marker);
		await mainWindow.keyboard.press('Control+C');
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('a paste key the platform does not paste with grants nothing', async ({
		electronApp,
		mainWindow,
	}) => {
		await focusTerminal(mainWindow);
		// Ctrl+C sends an interrupt; it is not a paste.
		await pressAsTheSystem(electronApp, 'C', ['control']);
		expect(await pageReadsClipboard(mainWindow)).toMatch(/^refused: /);
	});

	// @covers connections-and-client-hosts: Desktop clipboard reads need a paste gesture
	test('Paste from the terminal context menu still pastes', async ({
		electronApp,
		mainWindow,
	}) => {
		const marker = 'terminay-context-menu-paste-742';
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, marker);

		await focusTerminal(mainWindow);
		await mainWindow
			.locator('.project-workspace--active .terminal-panel')
			.first()
			.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Paste').click();
		await expect(activeRows(mainWindow)).toContainText(marker);
		expect(await pageReadsClipboard(mainWindow)).toMatch(/^refused: /);
		await mainWindow.keyboard.press('Control+C');
	});
});
