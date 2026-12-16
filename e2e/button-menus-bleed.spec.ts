import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { expectBleedsIntoButton } from './support/joined-menu';
import { submitTerminalCommand } from './support/terminal';
import { activeTerminalSessionId, terminalPanelForSession } from './support/terminal-session';

/**
 * Issue #805: every menu or popover opened from a button bleeds into that
 * button (design rule 27). It is joined flush to it as one shape and draws no
 * caret pointing back at it.
 */

const MCP_SCRIPT = `
import { readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
const [op, paramsFile, outFile] = process.argv.slice(2);
const params = JSON.parse(readFileSync(paramsFile, 'utf8'));
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
socket.on('connect', () => {
	socket.write(JSON.stringify({ id: 'mcp-1', token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op, params }) + '\\n');
});
socket.on('data', (chunk) => {
	buffer += chunk;
	const end = buffer.indexOf('\\n');
	if (end < 0) return;
	writeFileSync(outFile, buffer.slice(0, end));
	socket.end();
});
`;

async function mcp(page: Page, userDataDir: string, panel: Locator, op: string, params: Record<string, unknown>) {
	const script = path.join(userDataDir, 'bleed-e2e.mjs');
	await writeFile(script, MCP_SCRIPT);
	const paramsFile = path.join(userDataDir, `bleed-${op}.json`);
	const outFile = path.join(userDataDir, `bleed-${op}.out`);
	await writeFile(paramsFile, JSON.stringify(params));
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
	await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
	return JSON.parse(await readFile(outFile, 'utf8')) as { ok: boolean };
}

async function wide(electronApp: import('@playwright/test').ElectronApplication) {
	await electronApp.evaluate(({ BrowserWindow }) => {
		const window = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible());
		window?.setSize(1600, 900);
	});
}

// @covers design-system: Menus and choices are one shape with their button
// @covers design-system: A button's panel bleeds into it, with no caret
// @covers design-system: The rules forbid carets and checks enforce it
test('the header notifications and connection menus bleed into their buttons', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	await wide(electronApp);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });

	const bell = mainWindow.getByRole('button', { name: /^Notifications/ });
	await bell.click();
	const notifications = mainWindow.getByRole('menu', { name: 'Notifications' });
	await expectBleedsIntoButton(bell, notifications, 'Notifications');
	await mainWindow.screenshot({ path: testInfo.outputPath('notifications-menu.png') });
	await mainWindow.keyboard.press('Escape');

	const connection = mainWindow.getByRole('button', { name: /Open connection menu/ });
	await connection.click();
	const connectionMenu = mainWindow.locator('.remote-access-menu');
	await expectBleedsIntoButton(connection, connectionMenu, 'Connection menu');
	await mainWindow.screenshot({ path: testInfo.outputPath('connection-menu.png') });
});

// @covers design-system: A button's panel bleeds into it, with no caret
// @covers design-system: The rules forbid carets and checks enforce it
test('a folder row ⋯ menu bleeds into its button', async ({ electronApp, mainWindow }, testInfo) => {
	await wide(electronApp);
	const actions = mainWindow.getByRole('button', { name: /^Actions for / }).first();
	await actions.hover();
	await actions.click();
	const menu = mainWindow.locator('.context-menu, [role="menu"]').last();
	await expectBleedsIntoButton(actions, menu, 'Folder ⋯ menu');
	await mainWindow.screenshot({ path: testInfo.outputPath('folder-menu.png') });
});

// @covers design-system: A button's panel bleeds into it, with no caret
test('the folders column Tabs ⋯ menu bleeds into its button', async ({ electronApp, mainWindow }, testInfo) => {
	await wide(electronApp);
	const actions = mainWindow.getByRole('button', { name: 'Tabs actions' });
	await actions.click();
	const menu = mainWindow.locator('.context-menu, [role="menu"]').last();
	await expectBleedsIntoButton(actions, menu, 'Tabs ⋯ menu');
	await mainWindow.screenshot({ path: testInfo.outputPath('tabs-menu.png') });
});

// @covers design-system: A button's panel bleeds into it, with no caret
// @covers design-system: The rules forbid carets and checks enforce it
test('the workflow panel ⋯ menu bleeds into its button', async ({ electronApp, mainWindow, userDataDir }, testInfo) => {
	test.setTimeout(120_000);
	await wide(electronApp);
	const terminal = await activeTerminalSessionId(mainWindow);
	const terminalPanel = terminalPanelForSession(mainWindow, terminal);
	const created = await mcp(mainWindow, userDataDir, terminalPanel, 'create_workflow', {
		name: 'Bleed check',
		steps: [{ title: 'One' }, { title: 'Two' }],
	});
	expect(created.ok).toBe(true);
	await mainWindow.evaluate(() => {
		localStorage.setItem('terminay.workflowPanel.v1', 'expanded');
		window.dispatchEvent(new StorageEvent('storage', { key: 'terminay.workflowPanel.v1' }));
	});
	const panel = terminalPanel.locator('.workflow-panel');
	await expect(panel).toHaveAttribute('data-workflow-mode', 'expanded', { timeout: 20_000 });
	const options = panel.getByRole('button', { name: 'Workflow options' });
	await options.click();
	const menu = mainWindow.getByRole('menu', { name: 'Workflow options' });
	await expectBleedsIntoButton(options, menu, 'Workflow ⋯ menu');
	await mainWindow.screenshot({ path: testInfo.outputPath('workflow-menu.png') });
});

// @covers design-system: The popup is a shared part
// @covers design-system: One popup at a time, unless opened from inside one
// @covers design-system: A popup holding a panel keeps the keyboard in the panel
test('a header popover keeps Tab inside, lets chords through, and gives way to another', async ({
	electronApp,
	mainWindow,
}) => {
	await wide(electronApp);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const connection = mainWindow.getByRole('button', { name: /Open connection menu/ });
	const bell = mainWindow.getByRole('button', { name: /^Notifications/ });
	const connectionMenu = mainWindow.locator('.remote-access-menu');
	const notifications = mainWindow.getByRole('menu', { name: 'Notifications' });

	await connection.click();
	await expect(connectionMenu).toBeVisible();
	// Tab, many times over, cycles among its controls and never leaves it.
	for (let i = 0; i < 12; i += 1) await mainWindow.keyboard.press('Tab');
	await expect(connectionMenu).toBeVisible();
	expect(await connectionMenu.evaluate((menu) => menu.closest('.tds-menu-wrap')?.contains(document.activeElement))).toBe(true);
	for (let i = 0; i < 12; i += 1) await mainWindow.keyboard.press('Shift+Tab');
	await expect(connectionMenu).toBeVisible();

	// A shortcut chord reaches the window.
	await mainWindow.evaluate(() => {
		(window as unknown as { chords: number }).chords = 0;
		window.addEventListener('keydown', (event) => {
			if (event.ctrlKey && event.key === 'F12') (window as unknown as { chords: number }).chords += 1;
		});
	});
	await mainWindow.keyboard.press('Control+F12');
	expect(await mainWindow.evaluate(() => (window as unknown as { chords: number }).chords)).toBe(1);
	await expect(connectionMenu).toBeVisible();

	// Another button's popup replaces it.
	await bell.click();
	await expect(notifications).toBeVisible();
	await expect(connectionMenu).toHaveCount(0);
	await expect(connection).not.toHaveAttribute('data-joined');

	// Escape closes it and returns focus to its button.
	await mainWindow.keyboard.press('Escape');
	await expect(notifications).toHaveCount(0);
	await expect(bell).toBeFocused();
	await expect(bell).not.toHaveAttribute('data-joined');
});
