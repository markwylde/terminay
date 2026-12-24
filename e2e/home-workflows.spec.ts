import { keepReviewImages } from './support/review-images';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { openMacroLauncher } from './support/app';
import { activeHome, closeFrontHomeTab, frontHomeTab } from './support/home-tabs';
import { createStartedProject } from './support/project-start';
import { pickOption, settingsChoice } from './support/settings';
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
		closed?: boolean;
		tab_kept?: boolean;
		title_hint?: string;
		workflow?: { id: string; title?: string; steps: { id: string; status: string }[] };
	};
	error?: { code: string; message: string };
};

function mcpFrom(page: Page, tempDir: string) {
	let sequence = 0;
	const script = path.join(tempDir, 'home-workflows-e2e.mjs');
	return async (panel: Locator, op: string, params: Record<string, unknown>): Promise<Response> => {
		if (sequence === 0) await writeFile(script, MCP_SCRIPT);
		const n = ++sequence;
		const paramsFile = path.join(tempDir, `home-workflows-${n}.json`);
		const outFile = path.join(tempDir, `home-workflows-${n}.out`);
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

async function agentIn(page: Page, tempDir: string, panel: Locator) {
	const dir = path.join(tempDir, 'home-workflows-agent');
	await mkdir(dir, { recursive: true });
	const script = path.join(tempDir, 'home-workflows-agent.mjs');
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
/** The Display button, whose panel opens in the window's overlay layer. */
const displayButton = (page: Page) => section(page).locator('[data-workflows-home-display]');
/** The Filter button, whose panel opens in the window's overlay layer. */
const filterButton = (page: Page) => section(page).locator('[data-workflows-home-filter]');
/** A filter that is on, as its chip in the collection bar. */
const chip = (page: Page, id: string) => section(page).locator(`[data-workflows-home-chip="${id}"]`);
/** A status choice in the open Filter panel. */
const statusOption = (page: Page, name: string) => page.locator(`[data-workflows-home-status="${name}"]`);
/** Opens Display, unless it is open. */
async function openDisplay(page: Page): Promise<void> {
	if ((await displayButton(page).getAttribute('aria-expanded')) !== 'true') await displayButton(page).click();
}
/** Opens Filter, unless it is open. */
async function openFilter(page: Page): Promise<void> {
	if ((await filterButton(page).getAttribute('aria-expanded')) !== 'true') await filterButton(page).click();
}
/** Closes an open Filter or Display panel. */
async function closePanel(page: Page, button: Locator): Promise<void> {
	await page.keyboard.press('Escape');
	await expect(button).toHaveAttribute('aria-expanded', 'false');
}
/** Turns statuses on or off in Filter, then closes it. */
async function toggleStatuses(page: Page, ...names: string[]): Promise<void> {
	await openFilter(page);
	for (const name of names) await statusOption(page, name).click();
	await closePanel(page, filterButton(page));
}
/** Opens the search row from the header, unless it is open, and returns its field. */
async function searchField(page: Page): Promise<Locator> {
	const toggle = section(page).locator('[data-workflows-home-search-toggle]');
	const field = section(page).getByRole('searchbox', { name: 'Filter workflows' });
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
		await toggle.click();
		// Opening it puts focus in the field.
		await expect(field).toBeFocused();
	}
	return field;
}
/** Chooses Stack, Columns or List with Display's Layout. */
async function pickView(page: Page, mode: 'stack' | 'columns' | 'list'): Promise<void> {
	await openDisplay(page);
	const option = page.locator(`[data-workflows-home-view-option="${mode}"]`);
	await option.click();
	await expect(option).toHaveAttribute('aria-pressed', 'true');
	await closePanel(page, displayButton(page));
}
/** Display's Layout says this view is shown. */
async function expectView(page: Page, mode: 'stack' | 'columns' | 'list', timeout?: number): Promise<void> {
	await expect(displayButton(page)).toBeVisible(timeout === undefined ? {} : { timeout });
	await openDisplay(page);
	await expect(page.locator(`[data-workflows-home-view-option="${mode}"]`)).toHaveAttribute('aria-pressed', 'true');
	await closePanel(page, displayButton(page));
}
/**
 * Chooses one option of the view: Group, Sort, Layout and Notes are choices
 * in Display, which opens in the window's overlay layer and is closed again
 * afterwards.
 */
async function chooseView(page: Page, menu: string, option: string): Promise<void> {
	await openDisplay(page);
	await page.locator(`[data-workflows-home-menu="${menu}"]`).click();
	await page.locator(`[role="option"][data-value="${option}"]`).click();
	await expect(page.locator(`[data-workflows-home-menu="${menu}"]`)).toHaveAttribute('data-value', option);
	await closePanel(page, displayButton(page));
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!keepReviewImages(testInfo)) return;
	await page.screenshot({ path: testInfo.outputPath('screenshots', `${name}.png`) });
}

const OPENSPEC = ['Propose', 'Review', 'Amend', 'Implement', 'Verify', 'Open PR', 'CI green'];

// @covers workspace-dashboard: Show workflows command
// @covers workspace-dashboard: Workflows section updates live
// @covers collection-pages: Collection pages share one frame
// @covers collection-pages: Search opens on demand
// @covers collection-pages: Filter narrows, and shows what it narrowed
// @covers collection-pages: The header names what needs the user
// @covers collection-pages: Display holds how items are drawn
// @covers collection-pages: The chosen view is remembered per page on the device
// @covers collection-pages: Folding groups share one heading
// @covers workspace-dashboard: Workflows frame on a wide pane
// @covers workspace-dashboard: Workflows views
// @covers workspace-dashboard: Workflows Stack view shows the workflow bar
test('Home shows every workflow as columns, filters, groups and remembers its view, and counts what needs you', async ({
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const mcp = mcpFrom(mainWindow, tempDir);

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
	const agent = await agentIn(mainWindow, tempDir, panelB);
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
	await expectView(mainWindow, 'stack');
	// Nothing stands between the header and the cards until search or a filter is used.
	await expect(section(mainWindow).locator('[data-workflows-home-bar]')).toHaveCount(0);
	await expect(cards.filter({ hasText: 'claude · home' }).locator('.workflow-strip-count')).toHaveText('3/7');
	await shot(mainWindow, testInfo, '00-stack');
	// The line under the title says the current steps first and the time last (#1094),
	// the time right after the steps, in the line's type and on the same baseline.
	const where = cards.filter({ hasText: 'claude · home' }).locator('.workflows-home__where');
	await expect(where).toHaveText(/ · Implement · .+ elapsed$/);
	const line = await where.evaluate((element) => {
		const status = element.querySelector('.workflow-strip-now');
		const time = element.querySelector('.workflows-home__elapsed');
		if (status === null || time === null) return undefined;
		const box = (node: Element) => node.getBoundingClientRect();
		const style = (node: Element) => getComputedStyle(node);
		// The baseline of each piece of text, from its glyphs' boxes rather than the flex items'.
		const textBottom = (node: Element) => {
			const range = document.createRange();
			range.selectNodeContents(node);
			const rects = [...range.getClientRects()];
			return Math.max(...rects.map((rect) => rect.bottom));
		};
		// Narrowed, with and without the project, the steps are cut and the time stays whole.
		const narrow = (withProject: boolean) => {
			const copy = element.cloneNode(true) as HTMLElement;
			if (!withProject) copy.querySelector('.workflows-home__where-project')?.remove();
			element.after(copy);
			const steps = copy.querySelector('.workflow-strip-now') as HTMLElement;
			const elapsed = copy.querySelector('.workflows-home__elapsed') as HTMLElement;
			const project = copy.querySelector('.workflows-home__where-project');
			// Room for the project and the time, and 20px of the steps.
			copy.style.width = `${(project === null ? 0 : box(project).width) + box(elapsed).width + 20}px`;
			const result = {
				stepsCut: steps.scrollWidth > steps.clientWidth,
				timeWhole: elapsed.scrollWidth <= elapsed.clientWidth + 1 && box(elapsed).right <= box(copy).right + 1,
			};
			copy.remove();
			return result;
		};
		return {
			text: time.textContent,
			// The space before the separator is drawn, not collapsed away at the flex item's start.
			leadingSpace: (() => {
				const range = document.createRange();
				const text = time.firstChild as Text;
				range.setStart(text, 0);
				range.setEnd(text, 1);
				return range.getBoundingClientRect().width;
			})(),
			gap: box(time).left - box(status).right,
			statusSize: style(status).fontSize,
			timeSize: style(time).fontSize,
			statusColor: style(status).color,
			timeColor: style(time).color,
			baseline: Math.abs(textBottom(time) - textBottom(status)),
			trailing: box(element).right - box(time).right,
			withProject: narrow(true),
			withoutProject: narrow(false),
		};
	});
	expect(line, 'the time is its own span after the steps').toBeDefined();
	expect(line?.text).toMatch(/^ · .+ elapsed$/);
	expect(line?.leadingSpace).toBeGreaterThan(1);
	expect(Math.abs(line?.gap ?? Number.NaN)).toBeLessThanOrEqual(1);
	expect(line?.timeSize).toBe(line?.statusSize);
	expect(line?.timeColor).toBe(line?.statusColor);
	expect(line?.baseline).toBeLessThanOrEqual(1);
	expect(line?.trailing).toBeGreaterThan(100);
	expect(line?.withProject).toEqual({ stepsCut: true, timeWhole: true });
	expect(line?.withoutProject).toEqual({ stepsCut: true, timeWhole: true });

	// Three columns across two projects, each naming its terminal.
	await pickView(mainWindow, 'columns');
	await expect(columns(mainWindow)).toHaveCount(3, { timeout: READY_TIMEOUT_MS });
	await expect(section(mainWindow).locator('[data-workflows-home-count]')).toHaveText(/^3\b/);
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
	const titleFilter = await searchField(mainWindow);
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
	// The header says so as a link that filters to it.
	const alert = section(mainWindow).locator('[data-workflows-home-alert]');
	await expect(alert).toHaveText('1 needs you');
	await alert.click();
	await expect(columns(mainWindow)).toHaveCount(1);
	await expect(chip(mainWindow, 'status:alert')).toBeVisible();
	await chip(mainWindow, 'status:alert').click();
	await expect(columns(mainWindow)).toHaveCount(3);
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

	// Text filter. Closing the search clears it.
	const filter = await searchField(mainWindow);
	await filter.fill('release');
	await expect(columns(mainWindow)).toHaveCount(1);
	await section(mainWindow).locator('[data-workflows-home-search-toggle]').click();
	await expect(filter).toHaveCount(0);
	await expect(columns(mainWindow)).toHaveCount(3);
	await expect(section(mainWindow).locator('[data-workflows-home-bar]')).toHaveCount(0);

	// Status filters combine in Filter, which stays open; none selected means all.
	await openFilter(mainWindow);
	await statusOption(mainWindow, 'done').click();
	await expect(statusOption(mainWindow, 'done')).toHaveAttribute('aria-pressed', 'true');
	await expect(columns(mainWindow)).toHaveCount(1);
	await statusOption(mainWindow, 'alert').click();
	await expect(columns(mainWindow)).toHaveCount(2);
	await expect(filterButton(mainWindow)).toContainText('2');
	await shot(mainWindow, testInfo, '02c-filter');
	await closePanel(mainWindow, filterButton(mainWindow));
	// Each is a chip; two offer Clear, and removing one leaves the other.
	await expect(chip(mainWindow, 'status:done')).toBeVisible();
	await expect(section(mainWindow).getByRole('button', { name: 'Clear', exact: true })).toBeVisible();
	await chip(mainWindow, 'status:done').click();
	await expect(columns(mainWindow)).toHaveCount(1);
	await expect(section(mainWindow).getByRole('button', { name: 'Clear', exact: true })).toHaveCount(0);
	await chip(mainWindow, 'status:alert').click();
	await expect(columns(mainWindow)).toHaveCount(3);
	await expect(section(mainWindow).locator('[data-workflows-home-bar]')).toHaveCount(0);

	// Project filter: keep only the first project.
	// The panel opens in the window's overlay layer, outside the section.
	const projectItems = mainWindow.locator('[data-workflows-home-project]');
	await openFilter(mainWindow);
	await expect(projectItems).toHaveCount(2);
	await expect(projectItems.nth(0)).toHaveAttribute('aria-pressed', 'false');
	await projectItems.nth(0).click();
	await expect(projectItems.nth(0)).toHaveAttribute('aria-pressed', 'true');
	await expect(columns(mainWindow)).toHaveCount(2);
	await closePanel(mainWindow, filterButton(mainWindow));
	await expect(projectItems).toHaveCount(0);
	const projectChip = section(mainWindow).locator('[data-workflows-home-chip^="project:"]');
	await expect(projectChip).toHaveCount(1);
	await expect(projectChip).toContainText('Project: ');
	await projectChip.click();
	await expect(columns(mainWindow)).toHaveCount(3);

	// Group by project, as rows; fold the first by keyboard.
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

	// Reset view, at Display's foot, returns every option to its default, Stack included.
	await openDisplay(mainWindow);
	await mainWindow.locator('[data-workflows-home-reset]').click();
	await expect(mainWindow.locator('[data-workflows-home-reset]')).toHaveCount(0);
	await closePanel(mainWindow, displayButton(mainWindow));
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
		await expect(section(mainWindow).locator('[data-workflows-home-layout="list"]')).toBeVisible({ timeout: READY_TIMEOUT_MS });
		await expectView(mainWindow, 'list');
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

	// A terminal that is closed takes its workflow with it.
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

// @covers workspace-dashboard: Deleting a workflow from the Workflows section
// @covers workflow-owners: A workflow is deleted with its owner
test('A workflow is deleted from its card, row, column or phone page, once confirmed, and its terminal keeps running', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const mcp = mcpFrom(mainWindow, tempDir);
	const a = await activeTerminalSessionId(mainWindow);
	const panelA = terminalPanelForSession(mainWindow, a);
	const titles = ['#35 Login lockout', '#42 Security headers', '#51 Paste path', '#60 Release notes', '#61 Changelog'];
	for (const title of titles) {
		const made = await mcp(panelA, 'create_workflow', { name: 'OpenSpec', title, steps: [{ title: 'Propose' }, { title: 'Implement' }] });
		const [first] = made.result?.workflow?.steps ?? [];
		await mcp(panelA, 'update_workflow_step', { workflow_id: made.result?.workflow?.id, step_id: first?.id, status: 'running' });
	}
	await showWorkflows(mainWindow);
	const named = (title: string) => section(mainWindow).getByRole('button', { name: `More for ${title}`, exact: true });
	await (await appHarness.dialogs()).leaveConfirmsOpen();
	const question = mainWindow.getByRole('alertdialog');
	const askToDelete = async (title: string, name?: string) => {
		await named(title).click();
		const item = mainWindow.getByRole('menuitem', { name: 'Delete…' });
		await expect(item).toBeVisible();
		if (name !== undefined) await shot(mainWindow, testInfo, `${name}-menu`);
		await item.click();
		await expect(question).toContainText(`Delete “${title}”?`);
		await expect(question).toContainText('cannot be undone');
		await expect(question).toContainText('An agent working through it is not stopped.');
		if (name !== undefined) await shot(mainWindow, testInfo, `${name}-confirm`);
	};
	const answer = (verb: 'Delete' | 'Cancel') => question.getByRole('button', { name: verb, exact: true }).click();

	await atWindowWidth(electronApp, mainWindow, 960, async () => {
		// Cancelling keeps it.
		await askToDelete('#35 Login lockout', '20-dark-stack');
		await answer('Cancel');
		await expect(question).toHaveCount(0);
		await expect(named('#35 Login lockout')).toBeVisible();

		// In light too, where the card's workflow is deleted.
		const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'appearance-mode' });
		await pickOption(settingsChoice(settings, 'Appearance'), 'light');
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'light');
		await askToDelete('#35 Login lockout', '21-light-stack');
		await answer('Delete');
		await expect(named('#35 Login lockout')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
		await expect(named('#42 Security headers')).toBeVisible();
		await pickOption(settingsChoice(settings, 'Appearance'), 'dark');
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'dark');
		await settings.close();

		await pickView(mainWindow, 'list');
		await askToDelete('#42 Security headers', '22-dark-list');
		await answer('Delete');
		await expect(named('#42 Security headers')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });

		await pickView(mainWindow, 'columns');
		// The menu is on the line above, so the heading keeps the header's width (#839).
		const edges = await columns(mainWindow).first().evaluate((element) => {
			const right = (selector: string) => element.querySelector(selector)?.getBoundingClientRect().right ?? 0;
			return [right('.workflows-home__title'), right('.workflows-home__summary')];
		});
		expect(Math.abs((edges[0] ?? 0) - (edges[1] ?? 1))).toBeLessThanOrEqual(1);
		await askToDelete('#51 Paste path', '23-dark-columns');
		await answer('Delete');
		await expect(named('#51 Paste path')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	});

	// On a phone the menu is on the workflow's page, and deleting goes back to the list.
	const nativeWindow = await electronApp.browserWindow(mainWindow);
	const desktop = await nativeWindow.evaluate((window) => window.getBounds());
	await setWindowSize(mainWindow, electronApp, { x: desktop.x, y: desktop.y, ...PHONE });
	const rows = section(mainWindow).locator('[data-workflows-home-row]');
	await expect(rows).toHaveCount(2, { timeout: READY_TIMEOUT_MS });
	await rows.filter({ hasText: '#60 Release notes' }).locator('.crow__main').click();
	await askToDelete('#60 Release notes', '24-phone');
	await answer('Delete');
	await expect(section(mainWindow).locator('[data-workflows-home-detail]')).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	await expect(rows).toHaveCount(1);
	await setWindowSize(mainWindow, electronApp, desktop);

	// Its terminal was left alone. Closing that takes the last one.
	await section(mainWindow).locator('[data-workflows-home-open]').first().click();
	await expect(panelA).toBeVisible({ timeout: READY_TIMEOUT_MS });
	const b = await createTerminal(mainWindow);
	const agent = await agentIn(mainWindow, tempDir, terminalPanelForSession(mainWindow, b));
	await agent('close_terminal', { terminal: a });
	await showWorkflows(mainWindow);
	await expect(section(mainWindow).locator('[data-workflows-home-state="empty"]')).toBeVisible({ timeout: READY_TIMEOUT_MS });
});

test('An agent closing a terminal removes its tab with no prompt, or keeps it ended when asked', async ({
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(180_000);
	const tabOf = (session: string) =>
		mainWindow.locator(`.project-workspace--active [data-folder-terminal-session="${session}"]`);
	const b = await createTerminal(mainWindow);
	const agent = await agentIn(mainWindow, tempDir, terminalPanelForSession(mainWindow, b));

	// A busy terminal, which closing its tab by hand would ask about.
	const busy = await createTerminal(mainWindow);
	await submitTerminalCommand(mainWindow, 'echo busy-$((40+2)); sleep 600', terminalPanelForSession(mainWindow, busy));
	await expect(terminalPanelForSession(mainWindow, busy).locator('.xterm-rows')).toContainText('busy-42', {
		timeout: READY_TIMEOUT_MS,
	});
	const closed = await agent('close_terminal', { terminal: busy });
	expect(closed.result).toMatchObject({ closed: true, tab_kept: false });
	await expect(tabOf(busy)).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
	await expect(terminalPanelForSession(mainWindow, busy)).toHaveCount(0);
	await expect(mainWindow.getByRole('dialog')).toHaveCount(0);

	// keep_tab: true leaves the tab, showing that the session has ended.
	const audit = await createTerminal(mainWindow);
	await submitTerminalCommand(mainWindow, 'echo audit-trail', terminalPanelForSession(mainWindow, audit));
	await expect(terminalPanelForSession(mainWindow, audit).locator('.xterm-rows')).toContainText('audit-trail', {
		timeout: READY_TIMEOUT_MS,
	});
	const kept = await agent('close_terminal', { terminal: audit, keep_tab: true });
	expect(kept.result).toMatchObject({ closed: true, tab_kept: true });
	const auditPanel = terminalPanelForSession(mainWindow, audit);
	// A panel still on screen marks the end inline, under its last output.
	await expect(auditPanel.locator('.xterm-rows')).toContainText('process exited', {
		timeout: READY_TIMEOUT_MS,
	});
	await expect(auditPanel.locator('.xterm-rows')).toContainText('audit-trail');
	await expect(tabOf(audit)).toHaveCount(1);

	// Closing it again cleans the kept tab up.
	const cleaned = await agent('close_terminal', { terminal: audit });
	expect(cleaned.result).toMatchObject({ closed: true, tab_kept: false });
	await expect(tabOf(audit)).toHaveCount(0, { timeout: READY_TIMEOUT_MS });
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

// @covers workspace-dashboard: A narrow Workflows section
// @covers workspace-dashboard: Narrow width leaves the stored view alone
// @covers workspace-dashboard: The View options control
// @covers workspace-dashboard: Workflows toolbar on a narrow width
test('On a phone, Workflows is a compact section page with tabs, a View options sheet, and a detail page, and keeps the stored view', async ({
	mainWindow,
	electronApp,
	tempDir,
}, testInfo) => {
	test.setTimeout(300_000);
	const mcp = mcpFrom(mainWindow, tempDir);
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
	const agent = await agentIn(mainWindow, tempDir, panelB);

	// Wide: every option is in the header's Filter or Display; there is no View options control.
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
	// A narrow Home tab in a wide window keeps the same header: Search, Filter and Display.
	for (const hook of ['search-toggle', 'filter', 'display'])
		await expect(section(mainWindow).locator(`[data-workflows-home-${hook}]`)).toBeVisible();
	await expect(section(mainWindow).locator('[data-workflows-home-options-toggle]')).toHaveCount(0);
	// Narrow, Display offers neither a view, Layout nor Narrow columns.
	await openDisplay(mainWindow);
	await expect(mainWindow.locator('[data-workflows-home-view-option]')).toHaveCount(0);
	await expect(mainWindow.locator('[data-workflows-home-menu="layout"]')).toHaveCount(0);
	await expect(narrowColumns).toHaveCount(0);
	await expect(mainWindow.locator('[data-workflows-home-menu="group"]')).toBeVisible();
	// Reset view ends the panel, since the view differs from the default.
	await expect(mainWindow.locator('[data-workflows-home-reset]')).toBeVisible();
	await closePanel(mainWindow, displayButton(mainWindow));
	// At 320px the header's actions wrap under the title; nothing scrolls sideways.
	await sectionWidth(320);
	const header = section(mainWindow).locator('.tds-hd');
	const fits = await header.evaluate((element) => {
		const box = element.getBoundingClientRect();
		const page = element.closest('.tds-page') as HTMLElement;
		return {
			page: page.scrollWidth <= page.clientWidth + 1,
			header: element.scrollWidth <= element.clientWidth + 1,
			actions: [...element.querySelectorAll('.tds-hd-actions > *')].every(
				(child) => child.getBoundingClientRect().right <= box.right + 1,
			),
		};
	});
	expect(fits).toEqual({ page: true, header: true, actions: true });
	await shot(mainWindow, testInfo, '10b-320-header');
	await sectionWidth(601);
	await expect(section(mainWindow)).toHaveAttribute('data-workflows-home-compact', 'false');
	await sectionWidth(undefined);

	// Phone width: a compact section page — header, status tabs, rows.
	await setWindowSize(mainWindow, electronApp, { x: desktop.x, y: desktop.y, ...PHONE });
	const phone = section(mainWindow).locator('[data-compact-section="workflows"]');
	await expect(phone).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect(phone.locator('[data-workflows-home-search-toggle]')).toHaveCount(0);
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
	await toggleStatuses(mainWindow, 'alert', 'running');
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
	// Text keeps the search row open.
	await expect(section(mainWindow).getByRole('searchbox', { name: 'Filter workflows' })).toHaveValue('short');
	await expect(chip(mainWindow, 'status:alert')).toBeVisible();
	await expect(chip(mainWindow, 'status:running')).toBeVisible();
	await openFilter(mainWindow);
	await expect(statusOption(mainWindow, 'alert')).toHaveAttribute('aria-pressed', 'true');
	await expect(statusOption(mainWindow, 'running')).toHaveAttribute('aria-pressed', 'true');
	await closePanel(mainWindow, filterButton(mainWindow));
	// Display's choices name the options in force.
	await openDisplay(mainWindow);
	await expect(mainWindow.locator('[data-workflows-home-menu="group"]')).toHaveAttribute('data-value', 'project');
	await expect(mainWindow.locator('[data-workflows-home-menu="layout"]')).toHaveAttribute('data-value', 'rows');
	await expect(narrowColumns).toBeChecked();
	await mainWindow.keyboard.press('Escape');
});
