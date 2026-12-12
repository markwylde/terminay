import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openMacroLauncher } from './support/app';
import { activeHome, frontHomeTab } from './support/home-tabs';
import { submitTerminalCommand } from './support/terminal';
import { activeTerminalSessionId, terminalPanelForSession } from './support/terminal-session';

/**
 * Issue #839: a Workflows column's heading opens its terminal, so the column
 * needs no separate Open button and its title can use the header's full width
 * instead of wrapping beside an empty strip.
 */

const READY_TIMEOUT_MS = 20_000;
const TITLE = '#839 Too eager wrapping on workflows';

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
socket.on('error', (error) => {
	writeFileSync(outFile, JSON.stringify({ ok: false, error: { code: 'socket', message: error.message } }));
});
`;

async function mcp(page: Page, userDataDir: string, panel: Locator, op: string, params: Record<string, unknown>) {
	const script = path.join(userDataDir, 'workflow-title-open-e2e.mjs');
	const paramsFile = path.join(userDataDir, `workflow-title-open-${op}.json`);
	const outFile = path.join(userDataDir, `workflow-title-open-${op}.out`);
	await writeFile(script, MCP_SCRIPT);
	await writeFile(paramsFile, JSON.stringify(params));
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
	await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
	const response = JSON.parse(await readFile(outFile, 'utf8')) as { ok: boolean };
	expect(response.ok, JSON.stringify(response)).toBe(true);
}

// @covers workspace-dashboard: Opening a workflow's terminal
test('A workflow column has no Open button: its full-width heading opens the terminal by mouse and keyboard', async ({
	mainWindow,
	userDataDir,
}, testInfo) => {
	test.setTimeout(180_000);
	const session = await activeTerminalSessionId(mainWindow);
	const panel = terminalPanelForSession(mainWindow, session);
	await mcp(mainWindow, userDataDir, panel, 'create_workflow', {
		name: 'Bot Triggered OpenSpec Workflow',
		title: TITLE,
		steps: ['Propose', 'Implement', 'Open PR'].map((title) => ({ title })),
	});

	// Show workflows opens Home's Workflows section.
	await openMacroLauncher(mainWindow);
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await mainWindow.getByRole('dialog', { name: 'Command bar' }).getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	// It opens in Stack; this is about the Columns view's heading. Layout is in Display.
	const display = frontHomeTab(mainWindow).locator('[data-workflows-home-display]');
	await display.click();
	const columnsView = mainWindow.locator('[data-workflows-home-view-option="columns"]');
	await columnsView.click();
	await expect(columnsView).toHaveAttribute('aria-pressed', 'true');
	await mainWindow.keyboard.press('Escape');
	await expect(display).toHaveAttribute('aria-expanded', 'false');

	const column = frontHomeTab(mainWindow).locator('[data-workflows-home-column]').first();
	await expect(column).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(column.locator('.workflow-name')).toHaveText(TITLE);
	await column.screenshot({ path: testInfo.outputPath('screenshots', 'workflow-column.png') });

	// No separate Open button reserves a strip down the header's side.
	await expect(column.locator('button', { hasText: /^Open$/ })).toHaveCount(0);
	await expect(column.locator('.workflows-home__open')).toHaveCount(0);

	// The heading spans the header's full content width, so it wraps only at the column's edge.
	const gap = await column.evaluate((element) => {
		const header = element.querySelector('.workflows-home__column-head') as HTMLElement;
		const heading = element.querySelector('.workflow-name') as HTMLElement;
		const style = getComputedStyle(header);
		const contentRight = header.getBoundingClientRect().right - Number.parseFloat(style.paddingRight);
		return contentRight - heading.getBoundingClientRect().right;
	});
	expect(gap).toBeLessThanOrEqual(1);

	// The heading is the open control: its spoken name starts with what it shows, then says what it does.
	const heading = column.getByRole('button', { name: `${TITLE}, open terminal`, exact: false });
	await expect(heading).toHaveText(TITLE);
	// It reads as the column's title, not as a link: the summary's text colour, bold.
	const look = await heading.evaluate((element) => {
		const name = element.querySelector('.workflow-name') as HTMLElement;
		return {
			colour: getComputedStyle(element).color,
			summary: getComputedStyle(element.parentElement as HTMLElement).color,
			weight: getComputedStyle(name).fontWeight,
		};
	});
	expect(look.colour).toBe(look.summary);
	expect(look.weight).toBe('700');

	// The title takes only its text's height, so the header does not grow (#839); its hit area,
	// a layer centred on it, is the system's hit height, and touch-sized (36px) while narrow.
	const sizes = await heading.evaluate((element) => {
		const hit = () => Number.parseFloat(getComputedStyle(element, '::after').height);
		const lineHeight = Number.parseFloat(getComputedStyle(element.querySelector('.workflow-name') as HTMLElement).lineHeight);
		const wide = { box: element.getBoundingClientRect().height, hit: hit(), lineHeight };
		const home = element.closest('.workflows-home') as HTMLElement;
		home.classList.add('workflows-home--compact');
		const narrowHit = hit();
		home.classList.remove('workflows-home--compact');
		return { ...wide, narrowHit };
	});
	expect(sizes.box).toBeLessThanOrEqual(sizes.lineHeight + 1);
	expect(sizes.hit).toBeGreaterThanOrEqual(32);
	expect(sizes.narrowHit).toBeGreaterThanOrEqual(36);

	// A click leaves Home and focuses the terminal.
	await heading.click();
	await expect(activeHome(mainWindow)).toHaveCount(0);
	await expect.poll(() => activeTerminalSessionId(mainWindow)).toBe(session);

	// From the keyboard: Tab reaches the heading and Enter opens the terminal.
	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	await mainWindow.locator('[data-terminay-home-section-tab="workflows"]').click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	await expect(heading).toBeVisible();
	expect(await heading.evaluate((element) => element.tabIndex)).toBeGreaterThanOrEqual(0);
	// Focus the control just before the heading, then Tab onto it, so the keyboard's focus ring shows.
	await heading.focus();
	await mainWindow.keyboard.press('Shift+Tab');
	await expect(heading).not.toBeFocused();
	await mainWindow.keyboard.press('Tab');
	await expect(heading).toBeFocused();
	await column.screenshot({ path: testInfo.outputPath('screenshots', 'workflow-column-focused.png') });
	await mainWindow.keyboard.press('Enter');
	await expect(activeHome(mainWindow)).toHaveCount(0);
	await expect.poll(() => activeTerminalSessionId(mainWindow)).toBe(session);
});
