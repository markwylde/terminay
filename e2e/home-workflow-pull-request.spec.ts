import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { ElectronApplication, Locator, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { git, initRepository } from './support/folders';
import { activeHome, frontHomeTab } from './support/home-tabs';
import { submitTerminalCommand } from './support/terminal';
import { createTerminal, terminalPanelForSession } from './support/terminal-session';
import { setProjectRoot } from './support/ui';

/**
 * Issue #1093: Home shows the pull request of the folder a workflow's terminal
 * stands in. A fake worktree-insight extension, uploaded through Settings ›
 * Extensions, publishes the properties the GitHub and Gitea extensions would,
 * for a real git repository, so the facts travel the real path: extension →
 * server → the folder's inventory → Home. Its answer follows the repository:
 * open #285 with failing checks for the first commit on `main`, merged once
 * there is a second, and nothing on any other branch.
 */

test.describe.configure({ timeout: 300_000 });

const READY = 30_000;
const URL_285 = 'https://forge.e2e.test/acme/app/pulls/285';
const SOURCE = 'dev.terminay.e2e-worktree/insights';

const EXTENSION_SOURCE = `
const URL = ${JSON.stringify(URL_285)};
const checks = (failed, passed, pending) => ({
  failed, passed, pending, skipped: 0, total: failed + passed + pending,
  items: [],
});
export function activate(context) {
  context.subscriptions.add(context.worktrees.registerInsightSource(${JSON.stringify(SOURCE)}, {
    start(start) {
      const first = new Map();
      const publish = (contexts) => {
        for (const repository of contexts) {
          for (const worktree of repository.worktrees) {
            if (worktree.branch !== 'main' || worktree.head === null) {
              start.publisher.publish(repository.id, worktree.id, null);
              continue;
            }
            if (!first.has(worktree.id)) first.set(worktree.id, worktree.head);
            const merged = first.get(worktree.id) !== worktree.head;
            start.publisher.publish(repository.id, worktree.id, {
              pullRequest: { number: 285, title: 'Login rate limiter lockout', url: URL, state: merged ? 'merged' : 'open' },
              checks: merged ? checks(0, 16, 0) : checks(2, 12, 2),
            });
          }
        }
      };
      publish(start.contexts);
      start.onContextsChanged(publish);
    },
  }));
}
`;

const PACKAGE_JSON = JSON.stringify({
	name: 'terminay-e2e-worktree',
	version: '1.0.0',
	type: 'module',
	exports: { '.': './dist/extension.js' },
	terminay: {
		manifestVersion: 1,
		id: 'dev.terminay.e2e-worktree',
		displayName: 'E2E worktree insights',
		api: '^3.7.0',
		engines: { terminay: '>=1', node: '>=22' },
		entrypoint: 'dist/extension.js',
		permissions: ['worktree-observation'],
		contributes: {
			worktreeInsights: [{ id: SOURCE, displayName: 'E2E Forge' }],
		},
	},
});

function npmPackArchive(files: Readonly<Record<string, string>>): Buffer {
	const blocks: Buffer[] = [];
	for (const [path, contents] of Object.entries(files)) {
		const body = Buffer.from(contents);
		const header = Buffer.alloc(512);
		header.write(path, 0, 100, 'utf8');
		writeOctal(header, 100, 8, 0o644);
		writeOctal(header, 108, 8, 0);
		writeOctal(header, 116, 8, 0);
		writeOctal(header, 124, 12, body.length);
		writeOctal(header, 136, 12, 0);
		header.fill(0x20, 148, 156);
		header[156] = 0x30;
		header.write('ustar\0', 257, 6, 'ascii');
		header.write('00', 263, 2, 'ascii');
		writeOctal(header, 148, 8, header.reduce((sum, byte) => sum + byte, 0));
		blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	blocks.push(Buffer.alloc(1024));
	return gzipSync(Buffer.concat(blocks));
}

function writeOctal(target: Buffer, offset: number, length: number, value: number): void {
	const text = value.toString(8).padStart(length - 2, '0');
	target.write(`${text} \0`, offset, length, 'ascii');
}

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
	const script = join(userDataDir, 'workflow-pr-e2e.mjs');
	const paramsFile = join(userDataDir, `workflow-pr-${op}.json`);
	const outFile = join(userDataDir, `workflow-pr-${op}.out`);
	await writeFile(script, MCP_SCRIPT);
	await writeFile(paramsFile, JSON.stringify(params));
	await submitTerminalCommand(page, `clear; '${process.execPath}' '${script}' ${op} '${paramsFile}' '${outFile}'`, panel);
	await expect.poll(() => existsSync(outFile), { timeout: READY }).toBe(true);
	const response = JSON.parse(await readFile(outFile, 'utf8')) as { ok: boolean };
	expect(response.ok, JSON.stringify(response)).toBe(true);
}

/** Records URLs the main process would open in the browser, instead of opening them. */
async function captureExternalLinks(electronApp: ElectronApplication): Promise<void> {
	await electronApp.evaluate(({ shell }) => {
		const state = globalThis as typeof globalThis & { __workflowPrOpened?: string[] };
		state.__workflowPrOpened = [];
		shell.openExternal = async (url: string) => {
			state.__workflowPrOpened?.push(url);
		};
	});
}

async function openedExternalLinks(electronApp: ElectronApplication): Promise<string[]> {
	return electronApp.evaluate(() => {
		const state = globalThis as typeof globalThis & { __workflowPrOpened?: string[] };
		return [...(state.__workflowPrOpened ?? [])];
	});
}

async function shot(target: Page | Locator, testInfo: TestInfo, name: string): Promise<void> {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await target.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** Shoots `target` with the system set to light and then dark. Home is dark in both. */
async function shotBothSchemes(page: Page, target: Page | Locator, testInfo: TestInfo, name: string): Promise<void> {
	for (const colorScheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme });
		await shot(target, testInfo, `${name}-${colorScheme}`);
	}
	await page.emulateMedia({ colorScheme: null });
}

async function pickView(page: Page, view: 'columns' | 'stack' | 'list'): Promise<void> {
	const display = frontHomeTab(page).locator('[data-workflows-home-display]');
	await display.click();
	const option = page.locator(`[data-workflows-home-view-option="${view}"]`);
	await option.click();
	await expect(option).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Escape');
	await expect(display).toHaveAttribute('aria-expanded', 'false');
}

// @covers workspace-dashboard: A workflow's pull request on Home
// @covers workspace-dashboard: Opening a workflow's pull request
test("Home shows a workflow's pull request and checks, links to it, and follows it live", async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
	userDataDir,
}, testInfo) => {
	const workspace = await createWorkspace({ name: 'workflow-pr' });
	const repository = join(await realpath(workspace.rootDir), 'app');
	await mkdir(repository, { recursive: true });
	await writeFile(join(repository, 'README.md'), '# app\n', 'utf8');
	await initRepository(repository);
	await setProjectRoot(mainWindow, repository);

	await test.step('install the fake worktree-insight extension', async () => {
		const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' });
		await settings
			.locator('.settings-list-column .settings-list-item')
			.filter({ has: settings.locator('.settings-list-item-label', { hasText: 'Install extension…' }) })
			.click();
		await settings.locator('input[type="file"][accept*=".tgz"]').setInputFiles({
			name: 'terminay-e2e-worktree-1.0.0.tgz',
			mimeType: 'application/gzip',
			buffer: npmPackArchive({
				'package/package.json': PACKAGE_JSON,
				'package/dist/extension.js': EXTENSION_SOURCE,
			}),
		});
		await settings.getByRole('button', { name: /Install on/u }).click();
		await expect(settings.getByRole('status').filter({ hasText: /was installed/u })).toBeVisible({ timeout: READY });
		await settings.close();
	});

	// A terminal opened in the repository's folder, with a workflow on it.
	const session = await createTerminal(mainWindow);
	const panel = terminalPanelForSession(mainWindow, session);
	await mcp(mainWindow, userDataDir, panel, 'create_workflow', {
		name: 'Bot Triggered OpenSpec Workflow',
		title: '#35 Login rate limiter lockout',
		steps: ['Propose', 'Implement', 'Open PR'].map((title) => ({ title })),
	});
	await mcp(mainWindow, userDataDir, panel, 'rename_terminal', { terminal: session, name: 'lockout' });

	const home = mainWindow.getByRole('button', { name: 'Home', exact: true });
	const widgetRow = () => activeHome(mainWindow).locator(`[data-terminay-home-workflow="${session}"]`);

	await test.step('the Workflows widget says the pull request after the step', async () => {
		await home.click();
		await expect(widgetRow().locator('[data-terminay-home-workflow-pr]')).toHaveText(' · PR #285 · 2 failed', {
			timeout: READY,
		});
		await shotBothSchemes(mainWindow, mainWindow, testInfo, '01-home-widget');
	});

	await captureExternalLinks(electronApp);
	const column = () => frontHomeTab(mainWindow).locator('[data-workflows-home-column="lockout"]');
	const link = () => column().locator('[data-workflow-pull-request-open="285"]');

	await test.step('a column links to the pull request without opening the terminal', async () => {
		await mainWindow.locator('[data-terminay-home-section-tab="workflows"]').click();
		await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
		await pickView(mainWindow, 'columns');
		await expect(link()).toBeVisible({ timeout: READY });
		await expect(link()).toHaveAccessibleName(
			'Pull request #285, open: Login rate limiter lockout. Open in browser',
		);
		await expect(column().locator('[data-workflow-pull-request-checks="failed"]')).toContainText('2 failed');
		// It sits after the progress line, clear of the heading's hit area.
		const [progress, linkBox] = await Promise.all([
			column().locator('.workflow-progress').boundingBox(),
			link().boundingBox(),
		]);
		expect(linkBox?.y ?? 0).toBeGreaterThanOrEqual((progress?.y ?? 0) + (progress?.height ?? 0) - 1);
		await shotBothSchemes(mainWindow, column(), testInfo, '02-column-open-failing');

		await link().click();
		await expect.poll(() => openedExternalLinks(electronApp)).toEqual([URL_285]);
		await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
		// From the keyboard too.
		await link().focus();
		await mainWindow.keyboard.press('Enter');
		await expect.poll(() => openedExternalLinks(electronApp)).toEqual([URL_285, URL_285]);
		await link().focus();
		await mainWindow.keyboard.press('Space');
		await expect.poll(() => openedExternalLinks(electronApp)).toHaveLength(3);
		await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
	});

	await test.step('a Stack card links to it; a List row says it in its own column', async () => {
		await pickView(mainWindow, 'stack');
		const card = frontHomeTab(mainWindow).locator('[data-workflows-home-card="lockout"]');
		const cardLink = card.locator('[data-workflow-pull-request-open="285"]');
		await cardLink.click();
		await expect.poll(() => openedExternalLinks(electronApp)).toHaveLength(4);
		await cardLink.focus();
		await mainWindow.keyboard.press('Enter');
		await expect.poll(() => openedExternalLinks(electronApp)).toHaveLength(5);
		await expect(activeHome(mainWindow)).toHaveAttribute('data-terminay-home-view', 'workflows');
		// Beside the project swatch it starts under the name, as the strip does.
		const [name, pr] = await Promise.all([
			card.locator('.tds-coll-card-text').boundingBox(),
			cardLink.boundingBox(),
		]);
		expect(Math.abs((pr?.x ?? 0) - (name?.x ?? 0))).toBeLessThanOrEqual(1);
		await shotBothSchemes(mainWindow, card, testInfo, '03-stack-card');

		await pickView(mainWindow, 'list');
		const row = frontHomeTab(mainWindow).locator('[data-workflows-home-list-row="lockout"]');
		await expect(row.locator('.tds-row-detail')).toBeVisible();
		await expect(row.locator('.tds-row-detail')).toContainText('PR #285 · 2 failed');
		await shotBothSchemes(mainWindow, row, testInfo, '04-list-row');
		await pickView(mainWindow, 'columns');
	});

	await test.step('a new commit merges it, live', async () => {
		await writeFile(join(repository, 'CHANGELOG.md'), 'merged\n', 'utf8');
		await git(repository, 'add', '.');
		await git(repository, 'commit', '-m', 'merge');
		await expect(link()).toContainText('merged', { timeout: READY });
		await expect(column().locator('[data-workflow-pull-request-checks="passed"]')).toContainText('16 passed');
		await shotBothSchemes(mainWindow, column(), testInfo, '05-column-merged');
	});

	await test.step('on a phone the row says it and the workflow page links to it', async () => {
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const desktop = await nativeWindow.evaluate((window) => window.getBounds());
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			x: desktop.x,
			y: desktop.y,
			width: 390,
			height: 740,
		});
		try {
			const phone = activeHome(mainWindow).locator('[data-compact-section="workflows"]');
			await expect(phone).toBeVisible({ timeout: READY });
			const context = phone.locator('[data-workflow-context="pull-request"]');
			await expect(context).toContainText('PR #285 merged · 16 passed', { timeout: READY });
			await shotBothSchemes(mainWindow, mainWindow, testInfo, '06-phone-list');
			await context.click();
			const detail = activeHome(mainWindow).locator('[data-workflows-home-detail]');
			await expect(detail.locator('[data-workflow-pull-request-open="285"]')).toBeVisible();
			await shotBothSchemes(mainWindow, mainWindow, testInfo, '07-phone-workflow-page');
			await detail.locator('[data-workflow-pull-request-open="285"]').click();
			await expect.poll(() => openedExternalLinks(electronApp)).toHaveLength(6);
			await detail.locator('[data-workflows-home-back]').click();
		} finally {
			await nativeWindow.evaluate((window, next) => window.setBounds(next), desktop);
		}
	});

	await test.step('without a pull request, nothing is shown', async () => {
		await git(repository, 'checkout', '-b', 'no-pull-request');
		await expect(column()).toBeVisible({ timeout: READY });
		await expect(column().locator('[data-workflow-pull-request]')).toHaveCount(0, { timeout: READY });
		await mainWindow.locator('[data-terminay-home-section-tab="home"]').click();
		await expect(widgetRow()).toBeVisible({ timeout: READY });
		await expect(widgetRow().locator('[data-terminay-home-workflow-pr]')).toHaveCount(0);
		await shot(mainWindow, testInfo, '08-no-pull-request');
	});
});
