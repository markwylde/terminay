import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { openMacroLauncher } from './support/app';
import { activeHome, closeFrontHomeTab, frontHomeTab } from './support/home-tabs';
import { createStartedProject } from './support/project-start';
import { submitTerminalCommand } from './support/terminal';
import { atWindowWidth } from './support/window-width';
import {
	activeTerminalSessionId,
	createTerminal,
	terminalPanelForSession,
} from './support/terminal-session';

/** The workflow ⋯ menu. It is the shared popup, drawn in the page's overlay layer, not inside its panel (issue #805). */
const workflowMenu = (scope: Locator): Locator =>
	scope.page().getByRole('menu', { name: 'Workflow options' });

/**
 * Home's Workflows section (workspace-dashboard): every workflow on a
 * terminal the dashboard lists, in Stack, Columns or List, with filters, grouping, sort and
 * density, a needs-you count on the sidebar, and Show workflows in the
 * Command Bar. Terminals drive their workflows over MCP, as agents would.
 */

const READY_TIMEOUT_MS = 20_000;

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
		title_hint?: string;
		workflow?: { id: string; title?: string; steps: { id: string; status: string }[] };
	};
	error?: { code: string; message: string };
};

function mcpFrom(page: Page, userDataDir: string) {
	let sequence = 0;
	const script = path.join(userDataDir, 'home-workflows-e2e.mjs');
	return async (panel: Locator, op: string, params: Record<string, unknown>): Promise<Response> => {
		if (sequence === 0) await writeFile(script, MCP_SCRIPT);
		const n = ++sequence;
		const paramsFile = path.join(userDataDir, `home-workflows-${n}.json`);
		const outFile = path.join(userDataDir, `home-workflows-${n}.out`);
		await writeFile(paramsFile, JSON.stringify(params));
		await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
		await expect.poll(() => existsSync(outFile), { timeout: 30_000 }).toBe(true);
		const response = JSON.parse(await readFile(outFile, 'utf8')) as Response;
		expect(response.ok, JSON.stringify(response)).toBe(true);
		return response;
	};
}

/**
 * A long-running MCP client in one terminal: it takes jobs from files, so a
 * test can change workflows while that terminal is not on screen.
 */
const AGENT_SCRIPT = `
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
const dir = process.argv[2];
const call = (op, params) => new Promise((resolve) => {
	const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
	let buffer = '';
	socket.on('connect', () => socket.write(JSON.stringify({ id: 'mcp-1', token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op, params }) + '\\n'));
	socket.on('data', (chunk) => {
		buffer += chunk;
		const end = buffer.indexOf('\\n');
		if (end < 0) return;
		socket.end();
		resolve(buffer.slice(0, end));
	});
	socket.on('error', (error) => resolve(JSON.stringify({ ok: false, error: { code: 'socket', message: error.message } })));
});
let busy = false;
setInterval(async () => {
	if (busy) return;
	busy = true;
	for (const name of readdirSync(dir).filter((file) => file.endsWith('.job')).sort()) {
		const job = path.join(dir, name);
		const { op, params } = JSON.parse(readFileSync(job, 'utf8'));
		renameSync(job, job + '.taken');
		writeFileSync(job.replace(/\\.job$/, '.out'), await call(op, params));
	}
	busy = false;
}, 100);
`;

async function agentIn(page: Page, userDataDir: string, panel: Locator) {
	const dir = path.join(userDataDir, 'home-workflows-agent');
	await mkdir(dir, { recursive: true });
	const script = path.join(userDataDir, 'home-workflows-agent.mjs');
	await writeFile(script, AGENT_SCRIPT);
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' '${dir}'`, panel);
	let sequence = 0;
	return async (op: string, params: Record<string, unknown>): Promise<Response> => {
		const n = String(++sequence).padStart(4, '0');
		const out = path.join(dir, `${n}.out`);
		await writeFile(path.join(dir, `${n}.tmp`), JSON.stringify({ op, params }));
		await rename(path.join(dir, `${n}.tmp`), path.join(dir, `${n}.job`));
		await expect.poll(() => existsSync(out), { timeout: 30_000 }).toBe(true);
		const response = JSON.parse(await readFile(out, 'utf8')) as Response;
		expect(response.ok, JSON.stringify(response)).toBe(true);
		return response;
	};
}

const homeControl = (page: Page) => page.getByRole('button', { name: 'Home', exact: true });
const workflowsItem = (page: Page) => page.locator('[data-terminay-home-section-tab="workflows"]');
const section = (page: Page) => frontHomeTab(page).locator('[data-terminay-home-workflows]');
const columns = (page: Page) => section(page).locator('[data-workflows-home-column]');
const column = (page: Page, terminal: string) =>
	section(page).locator(`[data-workflows-home-column="${terminal}"]`);
/** One option of the view, as the button in the section's filters that opens its choices. */
const viewMenu = (page: Page, menu: string) => section(page).locator(`[data-workflows-home-menu="${menu}"]`);
/** The Display button, whose panel opens in the window's overlay layer. */
const displayButton = (page: Page) => section(page).locator('[data-workflows-home-display]');
/** Opens Display, unless it is open. */
async function openDisplay(page: Page): Promise<void> {
	if ((await displayButton(page).getAttribute('aria-expanded')) !== 'true') await displayButton(page).click();
}
/** Chooses Stack, Columns or List with the view switch in the search card. */
async function pickView(page: Page, mode: 'stack' | 'columns' | 'list'): Promise<void> {
	const option = section(page).locator(`[data-workflows-home-view-option="${mode}"]`);
	await option.click();
	await expect(option).toHaveAttribute('aria-pressed', 'true');
}
/**
 * Chooses one option of the view. Group and Sort are menus in the filter row;
 * Layout and Notes are choices in Display. Either opens in the window's
 * overlay layer. Display is closed again afterwards.
 */
async function chooseView(page: Page, menu: string, option: string): Promise<void> {
	if (menu === 'layout' || menu === 'notes') {
		await openDisplay(page);
		await page.locator(`[data-workflows-home-menu="${menu}"]`).click();
		await page.locator(`[role="option"][data-value="${option}"]`).click();
		await expect(page.locator(`[data-workflows-home-menu="${menu}"]`)).toHaveAttribute('data-value', option);
		await page.keyboard.press('Escape');
		await expect(displayButton(page)).toHaveAttribute('aria-expanded', 'false');
		return;
	}
	await viewMenu(page, menu).click();
	await page.locator(`[data-workflows-home-option="${menu}:${option}"]`).click();
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	await page.screenshot({ path: testInfo.outputPath('screenshots', `${name}.png`) });
}

const OPENSPEC = ['Propose', 'Review', 'Amend', 'Implement', 'Verify', 'Open PR', 'CI green'];

test('Home shows every workflow as columns, filters, groups and remembers its view, and counts what needs you', async ({
	electronApp,
	mainWindow,
	userDataDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const mcp = mcpFrom(mainWindow, userDataDir);

	// Project 1: terminal A runs an OpenSpec workflow, terminal B a release.
	const a = await activeTerminalSessionId(mainWindow);
	const openspec = await mcp(terminalPanelForSession(mainWindow, a), 'create_workflow', {
		name: 'OpenSpec: Propose → Ship',
		opening_prompt: 'Ship the Workflows section',
		steps: OPENSPEC.map((title) => ({ title })),
	});
	const idsA = (openspec.result?.workflow?.steps ?? []).map((step) => step.id);
	const b = await createTerminal(mainWindow);
	const panelB = terminalPanelForSession(mainWindow, b);
	const release = await mcp(panelB, 'create_workflow', {
		name: 'Release beta',
		steps: [{ title: 'Bump version' }, { title: 'Notarize' }, { title: 'Publish' }],
	});
	const idsB = (release.result?.workflow?.steps ?? []).map((step) => step.id);
	// B keeps answering while Home or another tab is in front, as an agent would.
	const agent = await agentIn(mainWindow, userDataDir, panelB);
	const setA = (index: number, status: string, note?: string) =>
		agent('update_workflow_step', { terminal: a, step_id: idsA[index], status, ...(note === undefined ? {} : { note }) });
	const setB = (index: number, status: string, note?: string) =>
		agent('update_workflow_step', { terminal: b, step_id: idsB[index], status, ...(note === undefined ? {} : { note }) });
	for (const index of [0, 1, 2]) await setA(index, 'done', `Step ${index + 1} done`);
	await setA(3, 'running', 'Editing the section');
	await agent('rename_terminal', { terminal: a, name: 'claude · home' });
	// A, in front again, names B.
	await mainWindow.locator(`.project-workspace--active [data-folder-terminal-session="${a}"]`).click();
	await expect.poll(() => activeTerminalSessionId(mainWindow)).toBe(a);
	await mcp(terminalPanelForSession(mainWindow, a), 'rename_terminal', { terminal: b, name: 'release' });

	// Project 2: terminal C has a finished OpenSpec workflow.
	await createStartedProject(mainWindow);
	let c = '';
	await expect
		.poll(async () => {
			c = await activeTerminalSessionId(mainWindow);
			return c !== a && c !== b;
		}, { timeout: READY_TIMEOUT_MS })
		.toBe(true);
	const panelC = terminalPanelForSession(mainWindow, c);
	const finished = await mcp(panelC, 'create_workflow', {
		name: 'OpenSpec: Propose → Ship',
		title: '#42 Security headers',
		steps: OPENSPEC.map((title) => ({ title })),
	});
	for (const step of finished.result?.workflow?.steps ?? [])
		await mcp(panelC, 'update_workflow_step', { step_id: step.id, status: 'done' });

	// Show workflows from a project opens the section in Home.
	await openMacroLauncher(mainWindow);
	const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await commandBar.getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	await expect(workflowsItem(mainWindow)).toHaveAttribute('aria-selected', 'true');

	// It opens in Stack: a long card per workflow, with its terminal's workflow bar.
	const cards = section(mainWindow).locator('[data-workflows-home-card]');
	await expect(cards).toHaveCount(3, { timeout: READY_TIMEOUT_MS });
	await expect(section(mainWindow).locator('[data-workflows-home-view-option="stack"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(cards.filter({ hasText: 'claude · home' }).locator('.workflow-strip-count')).toHaveText('3/7');
	await shot(mainWindow, testInfo, '00-stack');

	// Three columns across two projects, each naming its terminal.
	await pickView(mainWindow, 'columns');
	await expect(columns(mainWindow)).toHaveCount(3, { timeout: READY_TIMEOUT_MS });
	await expect(section(mainWindow).locator('[data-workflows-home-count]')).toHaveText('3 of 3 workflows · 2 projects');
	const columnA = column(mainWindow, 'claude · home');
	await expect(columnA).toContainText('3 of 7 done');
	await expect(columnA).toContainText('Editing the section');
	await expect(columnA.locator('.workflow-step--active')).toHaveCount(1);
	// Two workflows share a name: untitled, each is named by its terminal.
	await expect(columnA.locator('.workflow-name')).toHaveText('claude · home');
	await expect(columnA.locator('.workflow-subname')).toHaveText('OpenSpec: Propose → Ship');
	await shot(mainWindow, testInfo, '01-columns');

	// The agent is asked for a title; once given, it leads everywhere, live.
	expect(openspec.result?.title_hint).toContain('set_workflow_title');
	const titled = await agent('set_workflow_title', {
		terminal: a,
		workflow_id: openspec.result?.workflow?.id,
		title: '#35 Login rate limiter lockout',
	});
	expect(titled.result?.title_hint).toBeUndefined();
	await expect(columnA.locator('.workflow-name')).toHaveText('#35 Login rate limiter lockout', { timeout: READY_TIMEOUT_MS });
	await expect(columnA.locator('.workflow-subname')).toHaveText('OpenSpec: Propose → Ship');
	await expect(columnA.locator('.workflows-home__terminal')).toHaveText('claude · home');
	// The other workflow of that name is told apart by its own title.
	await expect(columns(mainWindow).filter({ hasText: '#42 Security headers' }).locator('.workflow-subname')).toHaveText('OpenSpec: Propose → Ship');
	await shot(mainWindow, testInfo, '01b-titled');
	const titleFilter = section(mainWindow).getByRole('searchbox', { name: 'Filter workflows' });
	await titleFilter.fill('rate limiter');
	await expect(columns(mainWindow)).toHaveCount(1);
	await titleFilter.fill('');

	// A step that needs the user: the column is marked, and the sidebar counts it.
	await setB(0, 'done');
	await setB(1, 'needs_input', 'Notarize with which identity?');
	const columnB = column(mainWindow, 'release');
	await expect(columnB).toHaveAttribute('data-tone', 'alert', { timeout: READY_TIMEOUT_MS });
	await expect(columnB).toContainText('Notarize with which identity?');
	const badge = mainWindow.locator('[data-terminay-home-section-badge="workflows"]');
	await expect(badge).toHaveText('1');
	await expect(workflowsItem(mainWindow)).toHaveAttribute('aria-label', 'Workflows, 1 workflow needs you');
	// Needs you first: the waiting workflow leads.
	await expect(columns(mainWindow).first()).toHaveAttribute('data-workflows-home-column', 'release');
	await shot(mainWindow, testInfo, '02-needs-you');

	// The overview's widgets lead with the same label, then the step.
	await mainWindow.locator('[data-terminay-home-section-tab="home"]').click();
	const overviewRow = (widget: string, text: string) =>
		frontHomeTab(mainWindow).locator(`[data-terminay-home-widget="${widget}"] .home-widget__row`).filter({ hasText: text });
	const titledRow = overviewRow('workflows', '#35 Login rate limiter lockout');
	await expect(titledRow.getByRole('button')).toHaveText('#35 Login rate limiter lockout', { timeout: READY_TIMEOUT_MS });
	await expect(titledRow.locator('.home-workflow__line')).toHaveText('Implement');
	const waitingRow = overviewRow('needs-you', 'Notarize');
	await expect(waitingRow.getByRole('button')).toHaveText('release');
	await expect(waitingRow.locator('.home-workflow__line')).toHaveText('Notarize needs you · Project');
	await shot(mainWindow, testInfo, '02b-home-overview');
	await showWorkflows(mainWindow);

	// Live: a step update shows without leaving the section.
	await setA(3, 'done', 'Implemented');
	await expect(columnA).toContainText('4 of 7 done', { timeout: READY_TIMEOUT_MS });

	// Text filter.
	const filter = section(mainWindow).getByRole('searchbox', { name: 'Filter workflows' });
	await filter.fill('release');
	await expect(columns(mainWindow)).toHaveCount(1);
	await expect(section(mainWindow).locator('[data-workflows-home-count]')).toHaveText('1 of 3 workflows · 1 project');
	await filter.fill('');

	// Status filters combine; none selected means all.
	const status = (name: string) => section(mainWindow).locator(`[data-workflows-home-status="${name}"]`);
	await status('done').click();
	await expect(status('done')).toHaveAttribute('aria-pressed', 'true');
	await expect(columns(mainWindow)).toHaveCount(1);
	await status('alert').click();
	await expect(columns(mainWindow)).toHaveCount(2);
	await status('done').click();
	await status('alert').click();
	await expect(columns(mainWindow)).toHaveCount(3);

	// Project filter: leave the second project out.
	const projectsMenu = section(mainWindow).locator('[data-workflows-home-projects]');
	// The menu opens in the window's overlay layer, outside the section.
	const projectItems = mainWindow.locator('[data-workflows-home-project]');
	await projectsMenu.click();
	await expect(projectItems).toHaveCount(2);
	await expect(projectItems.nth(1)).toHaveAttribute('aria-checked', 'true');
	await projectItems.nth(1).click();
	await expect(columns(mainWindow)).toHaveCount(2);
	// Choosing closes the menu. Opened again it shows the project left out, and Escape closes it.
	await expect(projectItems).toHaveCount(0);
	await projectsMenu.click();
	await expect(projectItems.nth(1)).toHaveAttribute('aria-checked', 'false');
	await mainWindow.keyboard.press('Escape');
	await expect(projectItems).toHaveCount(0);

	// Group by project, as rows; fold the first by keyboard.
	await projectsMenu.click();
	await mainWindow.getByRole('menuitem', { name: 'Include all' }).click();
	await expect(projectItems).toHaveCount(0);
	await expect(columns(mainWindow)).toHaveCount(3);
	await chooseView(mainWindow, 'group', 'project');
	await chooseView(mainWindow, 'layout', 'rows');
	const groups = section(mainWindow).locator('[data-workflows-home-group]');
	await expect(groups).toHaveCount(2);
	await expect(section(mainWindow).locator('.workflows-home__row-scroller')).toHaveCount(2);
	await expect(columnA.locator('.workflows-home__project')).toHaveCount(0);
	await shot(mainWindow, testInfo, '03-project-rows');
	const fold = groups.first().locator('[data-workflows-home-fold] button');
	await fold.focus();
	await mainWindow.keyboard.press('Enter');
	await expect(fold).toHaveAttribute('aria-expanded', 'false');
	await expect(groups.first().locator('[data-workflows-home-column]')).toHaveCount(0);
	await expect(groups.first().locator('.workflow-dial')).toHaveCount(2);
	await shot(mainWindow, testInfo, '04-folded');

	// The view survives closing the tab and reloading the client.
	await closeFrontHomeTab(mainWindow);
	await workflowsItem(mainWindow).click();
	await expect(section(mainWindow).locator('[data-workflows-home-layout="rows"]')).toBeVisible();
	await mainWindow.reload({ waitUntil: 'domcontentloaded' });
	await homeControl(mainWindow).click().catch(() => undefined);
	await workflowsItem(mainWindow).click();
	await expect(section(mainWindow).locator('[data-workflows-home-layout="rows"]')).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(section(mainWindow).locator('[data-workflows-home-fold] [aria-expanded="false"]')).toHaveCount(1);

	// Group by workflow, side by side, notes for the current step only.
	await chooseView(mainWindow, 'group', 'workflow');
	await chooseView(mainWindow, 'layout', 'side');
	await chooseView(mainWindow, 'notes', 'current');
	await expect(section(mainWindow).locator('[data-workflows-home-group="OpenSpec: Propose → Ship"] [data-workflows-home-column]')).toHaveCount(2);
	await expect(column(mainWindow, 'claude · home')).not.toContainText('Step 1 done');
	await expect(column(mainWindow, 'release')).toContainText('Notarize with which identity?');
	await shot(mainWindow, testInfo, '05-by-workflow');

	// Reset view returns every option to its default, Stack included.
	await section(mainWindow).getByRole('button', { name: 'Reset view' }).click();
	await expect(section(mainWindow).locator('[data-workflows-home-layout="stack"]')).toBeVisible();
	await expect(cards).toHaveCount(3);

	// At 960px: each view, a card's steps shown, and Display open. List survives a reload.
	await atWindowWidth(electronApp, mainWindow, 960, async () => {
		await shot(mainWindow, testInfo, '06-960-stack');
		await section(mainWindow).locator('[data-workflows-home-expand]').first().click();
		await expect(section(mainWindow).locator('[data-workflows-home-map]')).toHaveCount(1);
		await shot(mainWindow, testInfo, '06b-960-stack-expanded');
		await pickView(mainWindow, 'columns');
		await expect(columns(mainWindow)).toHaveCount(3);
		await shot(mainWindow, testInfo, '06c-960-columns');
		await pickView(mainWindow, 'list');
		await expect(section(mainWindow).locator('[data-workflows-home-layout="list"]')).toBeVisible();
		await shot(mainWindow, testInfo, '06d-960-list');
		await openDisplay(mainWindow);
		await expect(displayButton(mainWindow)).toHaveAttribute('aria-expanded', 'true');
		await shot(mainWindow, testInfo, '06e-960-display');
		// Changing an option leaves the panel open for the next one.
		const showFinished = mainWindow.getByRole('switch', { name: 'Show finished' });
		await showFinished.click();
		await expect(showFinished).toHaveAttribute('aria-checked', 'false');
		await expect(displayButton(mainWindow)).toHaveAttribute('aria-expanded', 'true');
		await showFinished.click();
		await expect(showFinished).toHaveAttribute('aria-checked', 'true');
		await mainWindow.keyboard.press('Escape');
		await expect(displayButton(mainWindow)).toHaveAttribute('aria-expanded', 'false');
		await expect(displayButton(mainWindow)).not.toHaveAttribute('data-open', /.+/);
		await expect(displayButton(mainWindow)).toBeFocused();
		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await homeControl(mainWindow).click().catch(() => undefined);
		await workflowsItem(mainWindow).click();
		await expect(section(mainWindow).locator('[data-workflows-home-view-option="list"]')).toHaveAttribute(
			'aria-pressed',
			'true',
			{ timeout: READY_TIMEOUT_MS },
		);
		await expect(section(mainWindow).locator('[data-workflows-home-layout="list"]')).toBeVisible();
		// A card's shown steps are not remembered.
		await pickView(mainWindow, 'stack');
		await expect(section(mainWindow).locator('[data-workflows-home-card]')).toHaveCount(3);
		await expect(section(mainWindow).locator('[data-workflows-home-map]')).toHaveCount(0);
	});
	await pickView(mainWindow, 'columns');
	await expect(section(mainWindow).locator('[data-workflows-home-layout="flat"]')).toBeVisible();
	await expect(columns(mainWindow)).toHaveCount(3);

	// The sidebar count holds with the tab closed, and drops when answered.
	await closeFrontHomeTab(mainWindow);
	await expect(badge).toHaveText('1');
	await setB(1, 'running');
	await expect(badge).toHaveCount(0, { timeout: READY_TIMEOUT_MS });

	// Show workflows from Home.
	await mainWindow.keyboard.press('ControlOrMeta+l');
	await expect(commandBar).toBeVisible();
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await commandBar.getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');

	// With the Workflows tab behind another, Show workflows brings it forward.
	await mainWindow.locator('[data-terminay-home-section-tab="tabs"]').click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'tabs');
	await mainWindow.keyboard.press('ControlOrMeta+l');
	await mainWindow.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await commandBar.getByText('Show workflows', { exact: true }).click();
	await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	await expect(mainWindow.locator('[data-terminay-home-workflows]')).toHaveCount(1);

	// A renamed terminal shows its new title.
	await agent('rename_terminal', { terminal: a, name: 'claude · home 2' });
	await expect(column(mainWindow, 'claude · home 2')).toHaveCount(1, { timeout: READY_TIMEOUT_MS });

	// The open control leaves Home and focuses the terminal.
	await section(mainWindow).locator('[data-workflows-home-open="claude · home 2"]').click();
	await expect(activeHome(mainWindow)).toHaveCount(0);
	await expect(terminalPanelForSession(mainWindow, a)).toBeVisible();
	await expect.poll(() => activeTerminalSessionId(mainWindow)).toBe(a);

	// A terminal that is closed loses its column.
	await agent('close_terminal', { terminal: a });
	await homeControl(mainWindow).click();
	await workflowsItem(mainWindow).click();
	await expect(column(mainWindow, 'claude · home 2')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	await expect(columns(mainWindow)).toHaveCount(2);

	// A workflow removed from its terminal loses its column.
	await section(mainWindow).locator('[data-workflows-home-open="release"]').click();
	const panelOfB = terminalPanelForSession(mainWindow, b).locator('.workflow-panel');
	await expect(panelOfB).toBeVisible({ timeout: READY_TIMEOUT_MS });
	const expand = panelOfB.getByRole('button', { name: 'Expand workflow' });
	if (await expand.isVisible()) await expand.click();
	// Removal is in the workflow options menu, behind a confirmation.
	await panelOfB.getByRole('button', { name: 'Workflow options' }).click();
	await workflowMenu(panelOfB).getByRole('menuitem', { name: 'Remove workflow…' }).click();
	await workflowMenu(panelOfB).getByRole('menuitem', { name: 'Remove', exact: true }).click();
	await homeControl(mainWindow).click();
	await workflowsItem(mainWindow).click();
	await expect(column(mainWindow, 'release')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	await expect(columns(mainWindow)).toHaveCount(1);
});

const PHONE = { width: 390, height: 740 } as const;

async function setWindowSize(
	page: Page,
	electronApp: import('@playwright/test').ElectronApplication,
	size: { x: number; y: number; width: number; height: number },
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => window.setBounds(next), size);
}

async function showWorkflows(page: Page): Promise<void> {
	await openMacroLauncher(page);
	await page.getByRole('searchbox', { name: 'Search commands' }).fill('show workflows');
	await page.getByRole('dialog', { name: 'Command bar' }).getByText('Show workflows', { exact: true }).click();
	await expect(section(page)).toBeVisible({ timeout: READY_TIMEOUT_MS });
}

test('On a phone, Workflows is a compact section page with tabs, a View options sheet, and a detail page, and keeps the stored view', async ({
	mainWindow,
	electronApp,
	userDataDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const mcp = mcpFrom(mainWindow, userDataDir);
	const nativeWindow = await electronApp.browserWindow(mainWindow);
	const desktop = await nativeWindow.evaluate((window) => window.getBounds());

	// A long workflow and a short one, in two terminals of one project.
	const a = await activeTerminalSessionId(mainWindow);
	const steps = Array.from({ length: 14 }, (_, index) => ({ title: `Step ${index + 1}` }));
	const long = await mcp(terminalPanelForSession(mainWindow, a), 'create_workflow', {
		name: 'Long workflow',
		steps,
	});
	const longIds = (long.result?.workflow?.steps ?? []).map((step) => step.id);
	for (const id of longIds.slice(0, 3))
		await mcp(terminalPanelForSession(mainWindow, a), 'update_workflow_step', {
			step_id: id,
			status: 'done',
			note: 'A note long enough to wrap onto a second line on a phone-width column',
		});
	await mcp(terminalPanelForSession(mainWindow, a), 'rename_terminal', { terminal: a, name: 'long' });
	const b = await createTerminal(mainWindow);
	const panelB = terminalPanelForSession(mainWindow, b);
	await mcp(panelB, 'create_workflow', { name: 'Short workflow', steps: [{ title: 'One' }, { title: 'Two' }] });
	await mcp(panelB, 'rename_terminal', { terminal: b, name: 'short' });
	// Changes made while Home is in front go through a long-running agent.
	const agent = await agentIn(mainWindow, userDataDir, panelB);

	// Wide: every option is in the frame or Display; there is no View options control.
	await showWorkflows(mainWindow);
	await pickView(mainWindow, 'columns');
	await expect(columns(mainWindow)).toHaveCount(2, { timeout: READY_TIMEOUT_MS });
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'false');
	await expect(section(mainWindow).locator('[data-workflows-home-options-toggle]')).toHaveCount(0);
	// Remember a non-default view: by project, as rows, with narrow columns.
	await chooseView(mainWindow, 'group', 'project');
	await chooseView(mainWindow, 'layout', 'rows');
	// Narrow columns is a switch in Display, which stays open while it changes.
	const narrowColumns = mainWindow.getByRole('switch', { name: 'Narrow columns' });
	await openDisplay(mainWindow);
	await narrowColumns.click();
	await expect(narrowColumns).toBeChecked();
	await mainWindow.keyboard.press('Escape');
	await expect(narrowColumns).toHaveCount(0);
	await shot(mainWindow, testInfo, '10-desktop');

	// A Home tab exactly 600px wide is narrow; 601px is not.
	const sectionWidth = (width: number | undefined) =>
		section(mainWindow).evaluate((element, next) => {
			const style = (element as HTMLElement).style;
			if (next === undefined) {
				style.removeProperty('right');
				style.removeProperty('width');
			} else {
				style.right = 'auto';
				style.width = `${next}px`;
			}
		}, width);
	await sectionWidth(600);
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'true');
	// A narrow Home tab in a wide window keeps its toolbar on the page, behind View options.
	const toggle = section(mainWindow).locator('[data-workflows-home-options-toggle]');
	await expect(toggle).toHaveAttribute('aria-expanded', 'false');
	await expect(toggle).toHaveAccessibleName('View options, changed');
	await expect(section(mainWindow).getByRole('searchbox', { name: 'Filter workflows' })).toBeVisible();
	await sectionWidth(601);
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'false');
	await sectionWidth(undefined);

	// Phone width: a compact section page — header, status tabs, rows.
	await setWindowSize(mainWindow, electronApp, { x: desktop.x, y: desktop.y, ...PHONE });
	const phone = section(mainWindow).locator('[data-compact-section="workflows"]');
	await expect(phone).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(toggle).toHaveCount(0);
	await expect(phone.getByRole('searchbox')).toHaveCount(0);
	await expect(phone.getByRole('tablist', { name: 'Workflows status' })).toBeVisible();
	const tab = (id: string) => phone.locator(`[data-compact-tab="${id}"]`);
	const count = (id: string) => tab(id).locator('[data-compact-tab-count]');
	const rows = phone.locator('[data-workflows-home-row]');
	await expect(rows).toHaveCount(2);
	await expect(count('all')).toHaveText('2');
	await expect(count('alert')).toHaveText('0');
	// The stored grouping (Project) groups the rows under a sticky header.
	await expect(phone.locator('[data-compact-group]')).toHaveCount(1);
	// Grouping is not a filter: no marker, no token row.
	const viewOptions = phone.locator('[data-compact-view-options]');
	await expect(viewOptions).toHaveAttribute('data-applied', 'false');
	await expect(viewOptions).toHaveAccessibleName('View options');
	await expect(phone.locator('[data-compact-applied]')).toHaveCount(0);
	expect(await phone.evaluate((root) => root.scrollWidth <= root.clientWidth)).toBe(true);

	// A step that needs the user: Needs you counts it, marked, and the row says what.
	await agent('update_workflow_step', {
		terminal: a,
		step_id: longIds[3],
		status: 'needs_input',
		note: 'Pick a database',
	});
	await expect(count('alert')).toHaveText('1', { timeout: READY_TIMEOUT_MS });
	await expect(count('alert')).toHaveAttribute('data-marked', 'true');
	const longRow = phone.locator('[data-workflows-home-column="long"]');
	await expect(longRow.locator('.crow__detail--attention')).toContainText('Pick a database');
	await expect(longRow.locator('.crow__trailing')).toHaveText('3/14');
	await shot(mainWindow, testInfo, '11-phone-list');
	await tab('alert').click();
	await expect(tab('alert')).toHaveAttribute('aria-selected', 'true');
	await expect(rows).toHaveCount(1);
	await tab('all').click();

	// The sheet: Sort, Group, Finished; no Notes, Layout, or Narrow columns.
	await viewOptions.click();
	const sheet = mainWindow.locator('[data-compact-sheet="true"]');
	await expect(sheet).toBeVisible();
	await expect(sheet.getByRole('combobox', { name: 'Sort' })).toBeVisible();
	await expect(sheet.locator('[data-compact-sheet-option="Group:project"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(sheet.getByRole('switch', { name: 'Finished workflows' })).toBeChecked();
	await expect(sheet.getByText('Notes', { exact: true })).toHaveCount(0);
	await expect(sheet.getByText('Narrow columns')).toHaveCount(0);
	await expect(sheet.locator('[data-compact-sheet-option^="Layout:"]')).toHaveCount(0);
	await shot(mainWindow, testInfo, '12-phone-sheet');
	const heights = await sheet.evaluate((root) =>
		[...root.querySelectorAll<HTMLElement>('button, select, input[role="switch"]')]
			.filter((element) => element.getClientRects().length > 0)
			// A choice or a switch row is pressed anywhere on its row: the row is its target.
			.map((element) => ({
				what: element.outerHTML.slice(0, 80),
				height: (element.closest('.tds-choice, .tds-row') ?? element).getBoundingClientRect().height,
			})),
	);
	for (const { what, height } of heights) expect(height, what).toBeGreaterThanOrEqual(26);
	// Escape closes only the sheet, and focus goes back to View options.
	await mainWindow.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(viewOptions).toBeFocused();
	// Hiding finished workflows is a filter: marker, token, and its own reset.
	await viewOptions.click();
	await sheet.getByRole('switch', { name: 'Finished workflows' }).uncheck();
	await sheet.locator('[data-compact-sheet-done]').click();
	await expect(viewOptions).toHaveAttribute('data-applied', 'true');
	await expect(viewOptions).toHaveAccessibleName('View options, filters applied');
	await phone.locator('[data-compact-applied-token="finished"]').click();
	await expect(viewOptions).toHaveAttribute('data-applied', 'false');
	// Reduced motion: the sheet appears without an entrance animation.
	await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
	await viewOptions.click();
	expect(await sheet.evaluate((element) => element.getAnimations().length)).toBe(0);
	// One compact drawer at a time: the Command Bar closes the sheet.
	await openMacroLauncher(mainWindow);
	await expect(sheet).toHaveCount(0);
	await mainWindow.keyboard.press('Escape');
	await expect(mainWindow.getByRole('dialog', { name: 'Command bar' })).toHaveCount(0);
	// ...and so does the switcher.
	await viewOptions.click();
	await expect(sheet).toBeVisible();
	await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
	await expect(sheet).toHaveCount(0);
	await mainWindow.keyboard.press('Escape');
	await mainWindow.emulateMedia({ reducedMotion: 'no-preference' });

	// Search replaces the header; counts follow it; Cancel restores it.
	await phone.locator('[data-compact-search-open]').click();
	const field = phone.locator('[data-compact-search-field]');
	await expect(field).toBeFocused();
	expect(await field.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
	await field.fill('short');
	await expect(count('all')).toHaveText('1');
	await expect(count('alert')).toHaveText('0');
	await field.fill('zzz');
	await expect(phone.locator('[data-compact-empty]')).toContainText('No workflows match.');
	await phone.getByRole('button', { name: 'Clear search' }).click();
	await expect(rows).toHaveCount(2);
	// Clearing keeps the field open, for another try.
	await expect(field).toHaveValue('');
	await field.fill('long');
	await phone.locator('[data-compact-search-cancel]').click();
	await expect(field).toHaveCount(0);
	await expect(phone.locator('[data-compact-search-open]')).toBeFocused();
	await expect(rows).toHaveCount(2);

	// A row opens its detail page: brief, every step, the one that needs you.
	await longRow.locator('.crow__main').click();
	const detail = section(mainWindow).locator('[data-workflows-home-detail]');
	await expect(detail).toBeVisible();
	await expect(detail.locator('.cdetail__step')).toHaveCount(14);
	const waiting = detail.locator('.cdetail__step[data-status="needs_input"]');
	await expect(waiting).toHaveClass(/cdetail__step--attention/);
	await expect(waiting).toContainText('Pick a database');
	await expect(waiting.getByRole('button', { name: 'Open terminal' })).toBeVisible();
	await expect(detail.getByText('3 of 14 done', { exact: false })).toBeVisible();
	await shot(mainWindow, testInfo, '13-phone-detail');
	// It updates live.
	await agent('update_workflow_step', { terminal: a, step_id: longIds[3], status: 'done' });
	await expect(detail.locator('.cdetail__step[data-status="needs_input"]')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	// Escape goes back, to the same row.
	await mainWindow.keyboard.press('Escape');
	await expect(detail).toHaveCount(0);
	await expect(longRow.locator('.crow__main')).toBeFocused();

	// Reload while compact: the stored view is still Project / Rows / Narrow columns.
	await mainWindow.reload({ waitUntil: 'domcontentloaded' });
	await showWorkflows(mainWindow);
	await expect(phone).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(phone.locator('[data-compact-group]')).toHaveCount(1);

	// Two tones chosen on a wide window are one token on a phone, and survive.
	await setWindowSize(mainWindow, electronApp, desktop);
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'false', {
		timeout: READY_TIMEOUT_MS,
	});
	await section(mainWindow).locator('[data-workflows-home-status="alert"]').click();
	await section(mainWindow).locator('[data-workflows-home-status="running"]').click();
	await setWindowSize(mainWindow, electronApp, { x: desktop.x, y: desktop.y, ...PHONE });
	await expect(phone).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(tab('all')).toHaveAttribute('aria-selected', 'true');
	await expect(phone.locator('[data-compact-applied-token="statuses"]')).toHaveText('Needs you, Working');
	await expect(rows).toHaveCount(0);
	// A search typed on the phone is the wide filter's text.
	await phone.locator('[data-compact-search-open]').click();
	await field.fill('short');
	await setWindowSize(mainWindow, electronApp, desktop);
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'false', {
		timeout: READY_TIMEOUT_MS,
	});
	await expect(section(mainWindow).getByRole('searchbox', { name: 'Filter workflows' })).toHaveValue('short');
	await expect(section(mainWindow).locator('[data-workflows-home-status="alert"]')).toHaveAttribute('aria-pressed', 'true');
	await expect(section(mainWindow).locator('[data-workflows-home-status="running"]')).toHaveAttribute('aria-pressed', 'true');
	// Each menu's button names the option in force.
	await expect(viewMenu(mainWindow, 'group')).toHaveText('Group: Project');
	await openDisplay(mainWindow);
	await expect(mainWindow.locator('[data-workflows-home-menu="layout"]')).toHaveAttribute('data-value', 'rows');
	await expect(narrowColumns).toBeChecked();
	await mainWindow.keyboard.press('Escape');
});
