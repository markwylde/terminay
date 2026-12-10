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

async function mcp(page: Page, userDataDir: string, panel: Locator, op: string, params: Record<string, unknown>) {
	const script = path.join(userDataDir, 'trailing-edge-e2e.mjs');
	const paramsFile = path.join(userDataDir, 'trailing-edge.json');
	const outFile = path.join(userDataDir, 'trailing-edge.out');
	await writeFile(script, MCP_SCRIPT);
	await writeFile(paramsFile, JSON.stringify(params));
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
	await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
	const response = JSON.parse(await readFile(outFile, 'utf8')) as { ok: boolean };
	expect(response.ok, JSON.stringify(response)).toBe(true);
}

test('Workflows ends every trailing mark on one edge, and cards end on it (#1006)', async ({
	mainWindow,
	userDataDir,
}, testInfo) => {
	test.setTimeout(180_000);
	const terminal = await activeTerminalSessionId(mainWindow);
	await mcp(mainWindow, userDataDir, terminalPanelForSession(mainWindow, terminal), 'create_workflow', {
		name: 'Bot Triggered OpenSpec Workflow',
		title: '#1006 Alignment problem in workflows',
		steps: [{ title: 'Propose' }, { title: 'Implement' }, { title: 'Ship' }],
	});

	await openMacroLauncher(mainWindow);
	const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await commandBar.getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	const section = frontHomeTab(mainWindow).locator('[data-terminay-home-workflows]');
	await expect(section.locator('[data-workflows-home-card]')).toHaveCount(1, { timeout: 20_000 });
	await expect(section.locator('[data-workflows-home-expand]')).toBeVisible();
	await mainWindow.screenshot({ path: testInfo.outputPath('screenshots', 'workflows-stack.png') });

	const edges = await section.evaluate((root) => {
		const rect = (selector: string) => {
			const element = root.querySelector(selector);
			if (!element) throw new Error(`no ${selector}`);
			return element.getBoundingClientRect();
		};
		const inner = (element: Element) => {
			const style = getComputedStyle(element);
			const box = element.getBoundingClientRect();
			return {
				left: box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth),
				right: box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth),
			};
		};
		const card = root.querySelector('[data-workflows-home-card]') as HTMLElement;
		const heads = [...root.querySelectorAll('.tds-group-head')].map((head) => inner(head).right);
		return {
			header: rect('[data-workflows-home-display]').right,
			groups: heads,
			cardContent: inner(card).right,
			status: rect('.workflows-home__card-end').right,
			steps: rect('[data-workflows-home-expand]').right,
		};
	});
	testInfo.annotations.push({ type: 'edges', description: JSON.stringify(edges) });

	// One trailing edge: the header's last control, every group's summary, and the card's status and Steps.
	const off = (right: number) => Math.round(right - edges.header) || 0;
	expect({
		cardContent: off(edges.cardContent),
		status: off(edges.status),
		steps: off(edges.steps),
		groups: edges.groups.map(off),
	}).toEqual({ cardContent: 0, status: 0, steps: 0, groups: edges.groups.map(() => 0) });
});
