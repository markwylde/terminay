import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { sendAppCommand } from './support/app';
import { typeInVisibleTerminal } from './support/terminal-input';
import { contextMenuItem } from './support/ui';

const SELECTED = 'TERMSEL1466';

function readClipboard(app: ElectronApplication): Promise<string> {
	return app.evaluate(({ clipboard }) => clipboard.readText());
}

function clearClipboard(app: ElectronApplication): Promise<void> {
	return app.evaluate(({ clipboard }) => clipboard.writeText(''));
}

/**
 * Whether the app's clipboard write beats the browser's own copy is a matter of
 * timing. Hold it back so it always lands second, then read what stayed.
 */
async function copyWithLateAppWrite(
	page: Page,
	app: ElectronApplication,
): Promise<string> {
	// The setup's own copy may have written again since it was cleared.
	await clearClipboard(app);
	await app.evaluate(({ clipboard }) => {
		const write = clipboard.writeText;
		clipboard.writeText = async (text) => {
			await new Promise((resolve) => setTimeout(resolve, 200));
			await write.call(clipboard, text);
		};
		Object.assign(globalThis, {
			restoreClipboardWrite: () => {
				clipboard.writeText = write;
			},
		});
	});
	try {
		await page.keyboard.press('Control+C');
		await expect.poll(() => readClipboard(app)).not.toBe('');
		await page.waitForTimeout(1_000);
		return await readClipboard(app);
	} finally {
		await app.evaluate(() => {
			(
				globalThis as unknown as { restoreClipboardWrite(): void }
			).restoreClipboardWrite();
		});
	}
}

/** Leave a selection in the terminal, proved by copying it the ordinary way. */
async function selectTerminalOutput(
	page: Page,
	app: ElectronApplication,
): Promise<void> {
	await typeInVisibleTerminal(page, `printf 'TERM%s\\n' SEL1466\n`);
	const row = page
		.locator('.project-workspace--active .terminal-panel .xterm-rows > div')
		.filter({ hasText: new RegExp(`^${SELECTED}\\s*$`) });
	// xterm's screen layer takes the pointer, so click where the row is drawn.
	await expect(row).toBeVisible();
	const box = await row.boundingBox();
	if (!box) throw new Error('the output row has no box');
	await page.mouse.click(box.x + 10, box.y + box.height / 2, {
		clickCount: 3,
	});
	await clearClipboard(app);
	await page.keyboard.press('Control+Shift+C');
	await expect.poll(async () => (await readClipboard(app)).trim()).toBe(SELECTED);
	await clearClipboard(app);
}

test.describe('Copying outside the terminal', () => {
	// @covers terminal-workspace: Copying elsewhere leaves the terminal selection off the clipboard
	test('copies the text selected in the terminal note', async ({
		electronApp,
		mainWindow,
	}) => {
		await selectTerminalOutput(mainWindow, electronApp);

		await mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first()
			.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Add note').click();
		const note = mainWindow.getByRole('textbox', { name: 'Terminal note' });
		await note.fill('note-text-1466');
		await note.selectText();

		expect(await copyWithLateAppWrite(mainWindow, electronApp)).toBe(
			'note-text-1466',
		);
	});

	// @covers terminal-workspace: Copying elsewhere leaves the terminal selection off the clipboard
	test('copies the text selected in the Command Bar', async ({
		electronApp,
		mainWindow,
	}) => {
		await selectTerminalOutput(mainWindow, electronApp);

		await sendAppCommand(mainWindow, 'open-command-bar');
		const search = mainWindow.locator('.macro-launcher-input');
		await search.fill('command-text-1466');
		await search.selectText();

		expect(await copyWithLateAppWrite(mainWindow, electronApp)).toBe(
			'command-text-1466',
		);
	});
});
