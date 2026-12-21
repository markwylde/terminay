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
 * Issue #1006: in Home's Workflows section the left edge lined up, but the
 * right did not. Every trailing mark (the header's Display button, a group's
 * summary, a card's status and Steps) must end on one line.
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
socket.on('error', (error) => {
	writeFileSync(outFile, JSON.stringify({ ok: false, error: { code: 'socket', message: error.message } }));
});
`;

type Response = { ok: boolean; result?: { workflow?: { steps: { id: string }[] } } };

let calls = 0;
async function mcp(
	page: Page,
	userDataDir: string,
	panel: Locator,
	op: string,
	params: Record<string, unknown>,
): Promise<Response> {
	const n = ++calls;
	const script = path.join(userDataDir, 'trailing-edge-e2e.mjs');
	const paramsFile = path.join(userDataDir, `trailing-edge-${n}.json`);
	const outFile = path.join(userDataDir, `trailing-edge-${n}.out`);
	await writeFile(script, MCP_SCRIPT);
	await writeFile(paramsFile, JSON.stringify(params));
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
	await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
	const response = JSON.parse(await readFile(outFile, 'utf8')) as Response;
	expect(response.ok, JSON.stringify(response)).toBe(true);
	return response;
}

// @covers workspace-dashboard: Workflows ends on its header's trailing edge
test('Workflows ends every trailing mark on one edge, and cards end on it (#1006)', async ({
	mainWindow,
	userDataDir,
}, testInfo) => {
	test.setTimeout(180_000);
	const terminal = await activeTerminalSessionId(mainWindow);
	const panel = terminalPanelForSession(mainWindow, terminal);
	const created = await mcp(mainWindow, userDataDir, panel, 'create_workflow', {
		name: 'Bot Triggered OpenSpec Workflow',
		title: '#1006 Alignment problem in workflows',
		steps: [{ title: 'Propose' }, { title: 'Implement' }, { title: 'Ship' }],
	});
	// A step under way, so its group's summary says "1 working", as in the issue.
	await mcp(mainWindow, userDataDir, panel, 'update_workflow_step', {
		step_id: created.result?.workflow?.steps[0]?.id,
		status: 'running',
	});

	await openMacroLauncher(mainWindow);
	const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await commandBar.getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	const section = frontHomeTab(mainWindow).locator('[data-terminay-home-workflows]');
	await expect(section.locator('[data-workflows-home-card]')).toHaveCount(1, { timeout: 20_000 });
	await expect(section.locator('[data-workflows-home-expand]')).toBeVisible();
	const display = section.locator('[data-workflows-home-display]');

	/** Chooses one of Display's options, then closes it. */
	const choose = async (menu: string, value: string) => {
		if ((await display.getAttribute('aria-expanded')) !== 'true') await display.click();
		await mainWindow.locator(`[data-workflows-home-menu="${menu}"]`).click();
		await mainWindow.locator(`[role="option"][data-value="${value}"]`).click();
		await expect(mainWindow.locator(`[data-workflows-home-menu="${menu}"]`)).toHaveAttribute('data-value', value);
		await mainWindow.keyboard.press('Escape');
		await expect(display).toHaveAttribute('aria-expanded', 'false');
	};
	/** How far each trailing mark ends from Display's right edge, rounded to a pixel. */
	const offsets = () =>
		section.evaluate((root) => {
			const header = (root.querySelector('[data-workflows-home-display]') as HTMLElement).getBoundingClientRect().right;
			const off = (right: number) => Math.round(right - header) || 0;
			const right = (element: Element | null) => (element ? off(element.getBoundingClientRect().right) : null);
			const card = root.querySelector('[data-workflows-home-card]');
			const content = card
				? off(
						card.getBoundingClientRect().right -
							parseFloat(getComputedStyle(card).paddingRight) -
							parseFloat(getComputedStyle(card).borderRightWidth),
					)
				: null;
			return {
				groups: [...root.querySelectorAll('.tds-group-head > .tds-group-summary')].map((summary) => right(summary)),
				cardContent: content,
				status: right(root.querySelector('.workflows-home__card-end')),
				more: right(root.querySelector('[data-workflows-home-more]')),
			};
		});

	// Stack, grouped by project as in the issue: Display, the group's summary,
	// and the card's content and its last control, More, end on one line.
	await choose('group', 'project');
	await expect(section.locator('.tds-group-head > .tds-group-summary')).toHaveText('1 working');
	await mainWindow.screenshot({ path: testInfo.outputPath('screenshots', 'workflows-stack.png') });
	const stack = await offsets();
	testInfo.annotations.push({ type: 'stack', description: JSON.stringify(stack) });
	expect(stack).toEqual({ groups: [0], cardContent: 0, status: 0, more: 0 });

	// Columns laid out as Rows: each group's summary still ends on Display's edge.
	if ((await display.getAttribute('aria-expanded')) !== 'true') await display.click();
	await mainWindow.locator('[data-workflows-home-view-option="columns"]').click();
	await expect(mainWindow.locator('[data-workflows-home-view-option="columns"]')).toHaveAttribute('aria-pressed', 'true');
	await choose('layout', 'rows');
	await expect(section.locator('[data-workflows-home-column]')).toHaveCount(1);
	await mainWindow.screenshot({ path: testInfo.outputPath('screenshots', 'workflows-rows.png') });
	const rows = await offsets();
	testInfo.annotations.push({ type: 'rows', description: JSON.stringify(rows) });
	expect(rows.groups).toEqual([0]);
});
