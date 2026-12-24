import { keepReviewImages } from './support/review-images';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { sendAppCommand } from './support/app';
import { frontHomeTab } from './support/home-tabs';
import { submitTerminalCommand } from './support/terminal';
import {
	activeTerminalSessionId,
	createTerminal,
	terminalPanelForSession,
} from './support/terminal-session';

/**
 * Compact section pages (workspace-dashboard): on a phone each Home list
 * section is a page with a header row, status tabs with counts, dense rows,
 * and a View options sheet. The workspace is seeded the way an agent would
 * seed it, over the MCP control socket, so every page is populated.
 */

test.describe.configure({ timeout: 300_000 });

const READY = 20_000;
const PHONE = { width: 390, height: 780 } as const;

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

type Response = {
	ok: boolean;
	result?: {
		workflow?: { id: string; steps: { id: string }[] };
		automation?: { id: string };
		id?: string;
	};
	error?: { code: string; message: string };
};

function mcpFrom(page: Page, tempDir: string) {
	let sequence = 0;
	const script = path.join(tempDir, 'compact-pages-e2e.mjs');
	return async (panel: Locator, op: string, params: Record<string, unknown>): Promise<Response> => {
		if (sequence === 0) await writeFile(script, MCP_SCRIPT);
		const n = ++sequence;
		const paramsFile = path.join(tempDir, `compact-pages-${n}.json`);
		const outFile = path.join(tempDir, `compact-pages-${n}.out`);
		await writeFile(paramsFile, JSON.stringify(params));
		await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
		// An operation that asks first is allowed for this session.
		const allow = page.getByRole('button', { name: 'Allow this session' });
		await expect
			.poll(
				async () => {
					if (existsSync(outFile)) return true;
					if (await allow.isVisible()) await allow.click();
					return false;
				},
				{ timeout: 60_000 },
			)
			.toBe(true);
		const response = JSON.parse(await readFile(outFile, 'utf8')) as Response;
		expect(response.ok, JSON.stringify(response)).toBe(true);
		return response;
	};
}

async function setSize(
	page: Page,
	electronApp: ElectronApplication,
	size: Readonly<{ width: number; height: number }>,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		const bounds = window.getBounds();
		window.setBounds({ x: bounds.x, y: bounds.y, ...next });
	}, size);
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!keepReviewImages(testInfo)) return;
	await page.screenshot({ path: testInfo.outputPath('screenshots', `${name}.png`) });
}

const homeControl = (page: Page) => page.getByRole('button', { name: 'Home', exact: true });
const sectionItem = (page: Page, section: string) =>
	page.locator(`[data-terminay-home-section-tab="${section}"]`);
const compactPage = (page: Page, section: string) =>
	frontHomeTab(page).locator(`[data-compact-section="${section}"]`);
const tab = (page: Locator, id: string) => page.locator(`[data-compact-tab="${id}"]`);
const count = (page: Locator, id: string) => tab(page, id).locator('[data-compact-tab-count]');
/** Picks a tab: from the row, or from the one choice the tabs fold into when they do not fit the page. */
const pickTab = async (page: Locator, id: string) => {
	const choice = page.locator('[data-compact-tabs-choice]');
	if (await choice.isVisible()) {
		await choice.click();
		await page.page().locator(`[role="option"][data-value="${id}"]`).click();
	} else {
		await tab(page, id).click();
	}
	await expect(tab(page, id)).toHaveAttribute('aria-selected', 'true');
};

/** Opens a Home section on a wide window, then narrows to a phone. */
async function openOnPhone(
	page: Page,
	electronApp: ElectronApplication,
	section: string,
): Promise<void> {
	await setSize(page, electronApp, { width: 1280, height: 820 });
	await expect(page.locator('[data-compact-chrome="true"]')).toHaveCount(0, { timeout: READY });
	await homeControl(page).click();
	await sectionItem(page, section).click();
	await setSize(page, electronApp, PHONE);
	await expect(page.locator('[data-compact-chrome="true"]')).toBeVisible({ timeout: READY });
}

// @covers recording: Deleting a recording offers Undo
// @covers workspace-dashboard: Compact section tabs never scroll sideways
test('compact section pages: seeded Tabs, Workflows, Automations, and Recordings on a phone', async ({
	appHarness,
	mainWindow,
	electronApp,
	tempDir,
}, testInfo) => {
	const mcp = mcpFrom(mainWindow, tempDir);
	const first = await activeTerminalSessionId(mainWindow);
	const panel = terminalPanelForSession(mainWindow, first);
	await mcp(panel, 'rename_terminal', { terminal: first, name: 'api server' });

	// Workflows: one waiting on the user, one running, one finished.
	const ship = await mcp(panel, 'create_workflow', {
		name: 'OpenSpec: Propose → Ship',
		opening_prompt: 'Refresh tokens expire a minute early on mobile. Find the clock skew, fix it, and ship it behind the existing flag.',
		steps: ['Reproduce', 'Find the skew', 'Fix', 'Write tests', 'Review', 'Changelog', 'Approve rollout', 'Deploy', 'Watch metrics'].map((title) => ({ title })),
	});
	await mcp(panel, 'set_workflow_title', {
		workflow_id: ship.result?.workflow?.id,
		title: '#35 Refresh tokens expire early',
	});
	const shipIds = (ship.result?.workflow?.steps ?? []).map((step) => step.id);
	for (const [index, note] of ['Seen on iOS 18 only', 'Server clock leads by 61s', 'Leeway now 90s', '4 new cases', 'Approved by Sam', 'Added under Fixed'].entries())
		await mcp(panel, 'update_workflow_step', { step_id: shipIds[index], status: 'done', note });
	await mcp(panel, 'update_workflow_step', {
		step_id: shipIds[6],
		status: 'needs_input',
		note: 'Roll out to 10% or 100%?',
	});
	const second = await createTerminal(mainWindow);
	const panel2 = terminalPanelForSession(mainWindow, second);
	await mcp(panel2, 'rename_terminal', { terminal: second, name: 'docs' });
	const docs = await mcp(panel2, 'create_workflow', {
		name: 'OpenSpec: Propose → Ship',
		steps: [{ title: 'Outline' }, { title: 'Draft' }, { title: 'Screenshots' }, { title: 'Review' }],
	});
	const docIds = (docs.result?.workflow?.steps ?? []).map((step) => step.id);
	await mcp(panel2, 'update_workflow_step', { step_id: docIds[0], status: 'done' });
	await mcp(panel2, 'update_workflow_step', { step_id: docIds[1], status: 'running', note: 'Section 3 of 5' });

	// Automations: schedules, events, one off, one failing, one that ran and
	// kept its terminal; recorded, so Recordings has rows too.
	const make = (name: string, trigger: Record<string, unknown>, command: string, extra: Record<string, unknown> = {}) =>
		mcp(panel2, 'create_automation', {
			name,
			trigger,
			action: { kind: 'runCommand', command },
			settings: { recordSession: true, keepTerminalAfterRun: true },
			...extra,
		});
	const nightly = await make('Nightly backup', { kind: 'schedule', cron: '0 2 * * *' }, 'echo backed up');
	const lint = await make('Lint on finish', { kind: 'event', event: 'agent.finished' }, 'exit 3');
	await make('Ping when blocked', { kind: 'event', event: 'agent.blocked' }, 'echo blocked');
	const weeklyReport = await make('Weekly report', { kind: 'schedule', cron: '0 9 * * 1' }, 'echo report');
	const idOf = (response: Response) => response.result?.automation?.id ?? response.result?.id;
	await mcp(panel2, 'set_automation_enabled', { automation_id: idOf(weeklyReport), enabled: false });
	await mcp(panel2, 'run_automation', { automation_id: idOf(nightly) });
	await mcp(panel2, 'run_automation', { automation_id: idOf(lint) });

	// Tabs on a phone: no Home sidebar, no toggle; tabs with counts; rows by project.
	await openOnPhone(mainWindow, electronApp, 'tabs');
	const tabs = compactPage(mainWindow, 'tabs');
	await expect(tabs).toBeVisible({ timeout: READY });
	await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toHaveCount(0);
	await expect(mainWindow.locator('[data-compact-sidebar-toggle="true"]')).toHaveCount(0);
	// The shortcut and the command do nothing on a compact Home.
	await sendAppCommand(mainWindow, 'toggle-file-explorer-sidebar');
	await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toHaveCount(0);
	await expect(tab(tabs, 'all')).toHaveAttribute('aria-selected', 'true');
	await expect(tabs.locator('[data-compact-group]').first()).toBeVisible();
	await expect(tabs.locator('[data-terminay-dashboard-panel]').first()).toBeVisible();
	// Five tabs with counts do not fit 390px, so they are one choice and
	// nothing scrolls sideways (rule 13).
	await expect(tabs.locator('[data-compact-tabs="folded"]')).toBeVisible();
	await expect(tabs.locator('[data-compact-tabs-choice]')).toContainText('All (4)');
	expect(await tabs.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
	await pickTab(tabs, 'attention');
	await pickTab(tabs, 'all');
	await shot(mainWindow, testInfo, '01-tabs');
	// The sheet offers List or Projects and Untracked tabs, never Board.
	await tabs.locator('[data-compact-view-options]').click();
	const sheet = mainWindow.locator('[data-compact-sheet="true"]');
	await expect(sheet.locator('[data-compact-sheet-option="Layout:list"]')).toBeVisible();
	await expect(sheet.locator('[data-compact-sheet-option="Layout:board"]')).toHaveCount(0);
	await sheet.locator('[data-compact-sheet-option="Layout:projects"]').click();
	await shot(mainWindow, testInfo, '02-tabs-sheet');
	await sheet.locator('[data-compact-sheet-done]').click();
	await shot(mainWindow, testInfo, '03-tabs-projects');
	// Widening with the sheet open closes it.
	await tabs.locator('[data-compact-view-options]').click();
	await expect(sheet).toBeVisible();
	await setSize(mainWindow, electronApp, { width: 1280, height: 820 });
	await expect(sheet).toHaveCount(0, { timeout: READY });
	await expect(tabs).toHaveCount(0);
	// The wide window shows the Home sidebar as it was.
	await setSize(mainWindow, electronApp, { width: 1280, height: 820 });
	await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toBeVisible({ timeout: READY });

	// Workflows: Needs you is marked; the row shows progress and what it needs.
	await openOnPhone(mainWindow, electronApp, 'workflows');
	const workflows = compactPage(mainWindow, 'workflows');
	await expect(workflows).toBeVisible({ timeout: READY });
	// Four tabs fit, so they stay a row, and arrow keys move along it.
	await expect(tab(workflows, 'all')).toBeVisible();
	await tab(workflows, 'all').focus();
	await mainWindow.keyboard.press('ArrowRight');
	await expect(tab(workflows, 'alert')).toHaveAttribute('aria-selected', 'true');
	await expect(tab(workflows, 'alert')).toBeFocused();
	await mainWindow.keyboard.press('Home');
	await expect(tab(workflows, 'all')).toHaveAttribute('aria-selected', 'true');
	await expect(count(workflows, 'alert')).toHaveText('1');
	await expect(count(workflows, 'alert')).toHaveAttribute('data-marked', 'true');
	await expect(count(workflows, 'running')).toHaveText('1');
	// A running workflow's mark is the wide workspace's amber, and breathes.
	const runningMark = workflows.locator('.crow__mark--working').first();
	await expect(runningMark).toBeVisible();
	expect(await runningMark.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(232, 185, 49)');
	expect(await runningMark.evaluate((element) => getComputedStyle(element).animationName)).toBe('agent-status-breathe');
	// A titled workflow leads with its title; an untitled one with its terminal.
	const row = (terminal: string) => workflows.locator(`[data-workflows-home-column="${terminal}"]`);
	await expect(row('api server').locator('.crow__title')).toHaveText('#35 Refresh tokens expire early');
	await expect(row('api server')).toContainText('OpenSpec: Propose → Ship');
	await expect(row('docs').locator('.crow__title')).toHaveText('docs');
	await expect(row('docs')).toContainText('OpenSpec: Propose → Ship');
	await expect(row('api server').locator('.crow__subtitle')).toHaveText('OpenSpec: Propose → Ship');
	// The progress bar is drawn, two-thirds full, and not just present.
	const bar = row('api server').locator('.crow__progress');
	const barWidth = (await bar.boundingBox())?.width ?? 0;
	const fillWidth = (await bar.locator('span').boundingBox())?.width ?? 0;
	expect(barWidth).toBeGreaterThan(200);
	expect(fillWidth / barWidth).toBeCloseTo(0.67, 1);
	await shot(mainWindow, testInfo, '04-workflows');
	// Long names shorten one by one; none is pushed off, and the age stays whole.
	const setText = (selector: string, text: string) =>
		row('api server').locator(selector).evaluate((element, next) => {
			const previous = element.firstChild?.nodeValue ?? '';
			if (element.firstChild !== null) element.firstChild.nodeValue = next;
			return previous;
		}, text);
	const long = ['.crow__subtitle', '[data-workflow-context="project"] .crow__context-text', '[data-workflow-context="terminal"] .crow__context-text'];
	const before: string[] = [];
	for (const selector of long) before.push(await setText(selector, 'A very long name that cannot possibly fit on a phone in one line'));
	const rowBox = await row('api server').boundingBox();
	for (const part of ['project', 'terminal', 'age']) {
		const box = await row('api server').locator(`[data-workflow-context="${part}"]`).boundingBox();
		expect(box?.width ?? 0, part).toBeGreaterThan(15);
		expect((box?.x ?? 0) + (box?.width ?? 0), part).toBeLessThanOrEqual((rowBox?.x ?? 0) + (rowBox?.width ?? 0));
	}
	await shot(mainWindow, testInfo, '04b-workflows-long');
	for (const [index, selector] of long.entries()) await setText(selector, before[index] ?? '');
	await workflows.locator('[data-compact-view-options]').click();
	await shot(mainWindow, testInfo, '05-workflows-sheet');
	await mainWindow.keyboard.press('Escape');
	await workflows.locator('[data-compact-search-open]').click();
	await workflows.locator('[data-compact-search-field]').fill('docs');
	await shot(mainWindow, testInfo, '06-workflows-search');
	await workflows.locator('[data-compact-search-cancel]').click();
	await workflows.locator('[data-workflows-home-column="api server"] .crow__main').click();
	const detail = frontHomeTab(mainWindow).locator('[data-workflows-home-detail]');
	await expect(detail.locator('.cdetail__step')).toHaveCount(9);
	await expect(detail.locator('.cdetail__title')).toHaveText('#35 Refresh tokens expire early');
	const detailBar = await detail.locator('.crow__progress').boundingBox();
	const detailFill = await detail.locator('.crow__progress > span').boundingBox();
	expect(detailBar?.height ?? 0).toBeGreaterThanOrEqual(5);
	expect((detailFill?.width ?? 0) / (detailBar?.width ?? 1)).toBeCloseTo(0.67, 1);
	expect(detailFill?.height ?? 0).toBeGreaterThanOrEqual(5);
	await shot(mainWindow, testInfo, '07-workflow-detail');
	await detail.locator('[data-workflows-home-back]').click();

	// Automations: tabs by health and trigger; the switch works in place.
	await openOnPhone(mainWindow, electronApp, 'automations');
	const automations = compactPage(mainWindow, 'automations');
	await expect(automations).toBeVisible({ timeout: READY });
	await expect(count(automations, 'all')).toHaveText('4');
	await expect(count(automations, 'schedules')).toHaveText('2');
	await expect(count(automations, 'events')).toHaveText('2');
	await expect(count(automations, 'off')).toHaveText('1');
	await expect(count(automations, 'failing')).toHaveText('1', { timeout: READY });
	// One server: no View options.
	await expect(automations.locator('[data-compact-view-options]')).toHaveCount(0);
	await expect(automations.locator('[data-terminay-automation-terminals-link]')).toBeVisible({ timeout: READY });
	await shot(mainWindow, testInfo, '08-automations');
	const weekly = automations.locator('[data-terminay-automation-row]').filter({ hasText: 'Weekly report' });
	await weekly.getByRole('switch').click();
	await expect(weekly.getByRole('switch')).toBeChecked({ timeout: READY });
	await expect(count(automations, 'off')).toHaveText('0', { timeout: READY });
	await pickTab(automations, 'failing');
	await expect(automations.locator('[data-terminay-automation-row]')).toHaveCount(1);
	await shot(mainWindow, testInfo, '09-automations-failing');
	await pickTab(automations, 'all');
	await automations.locator('[data-terminay-automation-terminals-link]').click();
	await expect(frontHomeTab(mainWindow).locator('[data-compact-section="automation-terminals"]')).toBeVisible();
	await shot(mainWindow, testInfo, '10-automation-terminals');
	await frontHomeTab(mainWindow).locator('[data-compact-section="automation-terminals"] .cdetail__back').click();
	await expect(automations).toBeVisible();

	// Deleting an automation on a phone asks nothing (rule 32): its page
	// closes, the list comes back without it, and a toast there offers Undo.
	const dialogs = await appHarness.dialogs();
	await dialogs.clearCalls();
	const pingRow = automations.locator('[data-terminay-automation-row]').filter({ hasText: 'Weekly report' });
	await pingRow.locator('.crow__main').click();
	await frontHomeTab(mainWindow).getByRole('button', { name: 'More for Weekly report', exact: true }).click();
	await mainWindow.getByRole('menuitem', { name: 'Delete automation', exact: true }).click();
	await expect(automations).toBeVisible({ timeout: READY });
	await expect(pingRow).toHaveCount(0);
	await expect(count(automations, 'all')).toHaveText('3');
	const automationToast = frontHomeTab(mainWindow).locator('.tds-toast');
	await expect(automationToast).toContainText('Weekly report deleted.');
	expect((await dialogs.getCalls()).filter((call) => call.kind === 'confirm')).toEqual([]);
	// The toast is the page's own: along its bottom edge, on the 16px ruler.
	const toastBox = await automationToast.boundingBox();
	const pageBox = await automations.boundingBox();
	expect(toastBox?.x).toBe(pageBox?.x);
	expect(toastBox?.width).toBe(pageBox?.width);
	expect(Math.round((toastBox?.y ?? 0) + (toastBox?.height ?? 0))).toBe(Math.round((pageBox?.y ?? 0) + (pageBox?.height ?? 0)));
	expect(await automationToast.locator('span').first().evaluate((node) => node.getBoundingClientRect().left)).toBe((pageBox?.x ?? 0) + 16);
	await shot(mainWindow, testInfo, '10b-automation-deleted-undo');
	// Undo puts it back: the server was never told.
	await automationToast.getByRole('button', { name: 'Undo' }).click();
	await expect(automationToast).toHaveCount(0);
	await expect(pingRow).toHaveCount(1);
	await expect(count(automations, 'all')).toHaveText('4');

	// Recordings: day groups, tabs, a More control that offers Replay and Delete.
	await openOnPhone(mainWindow, electronApp, 'recordings');
	const recordings = compactPage(mainWindow, 'recordings');
	await expect(recordings).toBeVisible({ timeout: READY });
	const recordingRows = recordings.locator('[data-terminay-recording-row]');
	await expect(recordingRows.first()).toBeVisible({ timeout: READY });
	await expect(tab(recordings, 'today')).toHaveCount(1);
	await shot(mainWindow, testInfo, '11-recordings');
	const recordingsBefore = await recordingRows.count();
	await recordings.locator('[data-terminay-recording-more]').first().click();
	// The shared menu opens in the window's overlay layer, as a sheet on a phone.
	// Delete asks nothing here, so its label has no ellipsis (rule 27).
	const deleteRecording = mainWindow.getByRole('menuitem', { name: 'Delete', exact: true });
	await expect(deleteRecording).toBeVisible();
	await expect(mainWindow.getByRole('menuitem', { name: 'Replay', exact: true })).toBeVisible();
	await shot(mainWindow, testInfo, '12-recordings-more');
	await mainWindow.keyboard.press('Escape');
	await expect(deleteRecording).toHaveCount(0);

	// Deleting a recording on a phone asks nothing (rule 32): the row leaves
	// and a toast on the page offers Undo, which puts it back.
	await dialogs.clearCalls();
	await recordings.locator('[data-terminay-recording-more]').first().click();
	await deleteRecording.click();
	await expect(recordingRows).toHaveCount(recordingsBefore - 1);
	const recordingToast = frontHomeTab(mainWindow).locator('.tds-toast');
	await expect(recordingToast).toContainText('deleted.');
	expect((await dialogs.getCalls()).filter((call) => call.kind === 'confirm')).toEqual([]);
	await shot(mainWindow, testInfo, '12b-recording-deleted-undo');
	await recordingToast.getByRole('button', { name: 'Undo' }).click();
	await expect(recordingToast).toHaveCount(0);
	await expect(recordingRows).toHaveCount(recordingsBefore);
	// Deleted again and the toast closed, it is gone after a fresh read.
	await recordings.locator('[data-terminay-recording-more]').first().click();
	await deleteRecording.click();
	await expect(recordingRows).toHaveCount(recordingsBefore - 1);
	await recordingToast.getByRole('button', { name: 'Close' }).click();
	await expect(recordingToast).toHaveCount(0);
	await recordings.locator('[data-compact-view-options]').click();
	await expect(mainWindow.locator('[data-terminay-recordings-refresh]')).toBeVisible();
	await shot(mainWindow, testInfo, '13-recordings-sheet');
	await mainWindow.locator('[data-terminay-recordings-refresh]').click();
	await expect(recordingRows).toHaveCount(recordingsBefore - 1);
});
