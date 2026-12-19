import { execSync } from 'node:child_process';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { folderGroup, folderRow, folderTerminals, git, initRepository } from './support/folders';
import { activeHome, closeFrontHomeTab, expectHomeSection, frontHomeTab, homeTabChip } from './support/home-tabs';
import { pickOption } from './support/settings';
import { setProjectRoot } from './support/ui';
import { atWindowWidth } from './support/window-width';

/**
 * Pull Requests and Issues end to end. A fake forge extension, uploaded through
 * Settings › Extensions, answers for `acme/app` on `https://forge.e2e.test`. The
 * project's `origin` is `https://forge.e2e.test/acme/app.git`, which the fake
 * claims, and Git rewrites it to a local bare repository, so checkout and Start
 * work fetch for real. Claude Code is the fake `claude` (e2e/fixtures/fake-claude-chat.mjs);
 * the prompt it was started with is read back from its command line.
 */

test.describe.configure({ timeout: 300_000 });

const ORIGIN = 'https://forge.e2e.test';
const SOURCE = 'dev.terminay.e2e-forge/forge';
const ISSUE_541 = 'Home sidebar: Pull requests and Issues sections';
const ISSUE_541_BRANCH = 'issue-541-home-sidebar-pull-requests-and-issues-sections';
const ISSUE_542_BRANCH = 'issue-542-sync-forge-counts';

/** The fake source: one account, a claim on acme/app, fixed items. */
const EXTENSION_SOURCE = `
const ORIGIN = ${JSON.stringify(ORIGIN)};
const at = (day) => '2026-11-' + String(day).padStart(2, '0') + 'T10:00:00Z';
const reference = (kind, number) => ({ kind, origin: ORIGIN, owner: 'acme', name: 'app', number });
const pull = (number, title, day, head, extra = {}) => ({
  reference: reference('pullRequest', number),
  title,
  url: ORIGIN + '/acme/app/pulls/' + number,
  state: 'open',
  author: 'octo',
  labels: [{ name: 'feature', color: '0e8a16' }],
  comments: 1,
  createdAt: at(1),
  updatedAt: at(day),
  pullRequest: { headBranch: head, baseBranch: 'main', headOwner: 'acme', headName: 'app', ...extra },
});
const issue = (number, title, day) => ({
  reference: reference('issue', number),
  title,
  url: ORIGIN + '/acme/app/issues/' + number,
  state: 'open',
  author: 'octo',
  labels: [],
  comments: 0,
  createdAt: at(1),
  updatedAt: at(day),
});
const ITEMS = [
  pull(88, 'Add event stream', 10, 'change/13-events', {
    checks: {
      passed: 1, failed: 2, pending: 0, skipped: 0, total: 3,
      items: [
        { name: 'build', state: 'passed' },
        { name: 'lint', state: 'failed' },
        { name: 'test', state: 'failed' },
      ],
    },
  }),
  pull(90, 'Fix typo from a fork', 9, 'typo', { headOwner: 'forker' }),
  issue(541, ${JSON.stringify(ISSUE_541)}, 8),
  issue(542, 'Sync forge counts', 7),
];

export function activate(context) {
  context.subscriptions.add(context.forges.registerSource(${JSON.stringify(SOURCE)}, {
    async accounts() {
      return [{ origin: ORIGIN, login: 'octo', credentialSource: 'cli-config', state: 'ready', owners: ['octo', 'acme'] }];
    },
    async claim(remote) {
      return /acme\\/app(\\.git)?$/u.test(remote.url) ? { origin: ORIGIN, owner: 'acme', name: 'app' } : null;
    },
    async query(query) {
      const items = ITEMS.filter((item) =>
        item.reference.kind === query.kind && (query.state === 'open' || query.state === 'all'));
      return { items, totalCount: items.length };
    },
    async detail(ref) {
      const summary = ITEMS.find((item) => item.reference.kind === ref.kind && item.reference.number === ref.number);
      if (summary === undefined) throw new Error('no such item');
      return { summary, body: 'The body of #' + ref.number + '.', comments: [] };
    },
  }));
}
`;

const PACKAGE_JSON = JSON.stringify({
	name: 'terminay-e2e-forge',
	version: '1.0.0',
	type: 'module',
	exports: { '.': './dist/extension.js' },
	terminay: {
		manifestVersion: 1,
		id: 'dev.terminay.e2e-forge',
		displayName: 'E2E Forge extension',
		api: '^3.7.0',
		engines: { terminay: '>=1', node: '>=22' },
		entrypoint: 'dist/extension.js',
		permissions: ['forge-source'],
		contributes: {
			forgeSources: [
				{
					id: SOURCE,
					displayName: 'E2E Forge',
					kinds: ['pullRequest', 'issue'],
					allReach: 'readable',
				},
			],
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

function listItem(page: Page, label: string) {
	return page
		.locator('.settings-list-column .settings-list-item')
		.filter({ has: page.locator('.settings-list-item-label', { hasText: label }) });
}

/** Every running copy of the fake `claude`, as its full command line. */
function fakeClaudeCommandLines(): string[] {
	try {
		return execSync('ps -eo args')
			.toString()
			.split('\n')
			.filter((line) => line.includes('fake-claude-chat.mjs'));
	} catch {
		return [];
	}
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** A project cloned from a bare `…/acme/app.git` with a pushed PR branch. */
async function seedRepository(rootDir: string): Promise<string> {
	const base = await realpath(rootDir);
	const seed = join(base, 'seed');
	const bare = join(base, 'forge', 'acme', 'app.git');
	await mkdir(seed, { recursive: true });
	await mkdir(bare, { recursive: true });
	await writeFile(join(seed, 'README.md'), '# app\n', 'utf8');
	await initRepository(seed);
	await git(seed, 'checkout', '-b', 'change/13-events');
	await writeFile(join(seed, 'events.txt'), 'events\n', 'utf8');
	await git(seed, 'add', '.');
	await git(seed, 'commit', '-m', 'events');
	await git(seed, 'checkout', 'main');
	await git(bare, 'init', '--bare', '-b', 'main');
	await git(seed, 'push', bare, 'main', 'change/13-events');
	await git(base, 'clone', bare, 'app');
	// A claim must name the remote's own host, so `origin` reads as the forge's
	// HTTPS URL; Git rewrites it to the bare repository when it fetches.
	const app = join(base, 'app');
	const forgeUrl = `${ORIGIN}/acme/app.git`;
	await git(app, 'remote', 'set-url', 'origin', forgeUrl);
	await git(app, 'config', `url.${bare}.insteadOf`, forgeUrl);
	return app;
}

// @covers pull-requests-and-issues: Home Issues section
// @covers pull-requests-and-issues: Home detail preview stacks in a narrow area
// @covers pull-requests-and-issues: Home detail preview width from the keyboard
// @covers pull-requests-and-issues: Home detail preview width is remembered on the device
// @covers pull-requests-and-issues: Resizable Home detail preview
// @covers pull-requests-and-issues: Scopes stay on one line on a phone
// @covers pull-requests-and-issues: Pull request and issue section views
// @covers pull-requests-and-issues: Pull request and issue text filter
// @covers collection-pages: The chosen view is remembered per page on the device
// @covers collection-pages: Search opens on demand
// @covers collection-pages: Filter narrows, and shows what it narrowed
test('forge pull requests and issues: Home sections, worktree actions, project tabs, and Settings', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({ name: 'forge' });
	const project = await seedRepository(workspace.rootDir);
	await setProjectRoot(mainWindow, project);

	await test.step('install the fake forge extension', async () => {
		const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' });
		await settings.getByRole('button', { name: 'Install extension…', exact: true }).click();
		await settings.locator('input[type="file"][accept*=".tgz"]').setInputFiles({
			name: 'terminay-e2e-forge-1.0.0.tgz',
			mimeType: 'application/gzip',
			buffer: npmPackArchive({
				'package/package.json': PACKAGE_JSON,
				'package/dist/extension.js': EXTENSION_SOURCE,
			}),
		});
		await settings.getByRole('button', { name: /Install on/u }).click();
		await expect(settings.getByRole('status').filter({ hasText: /was installed/u })).toBeVisible({ timeout: 30_000 });
		await settings.close();
	});

	const home = mainWindow.getByRole('button', { name: 'Home', exact: true });
	const sectionTab = (section: string) => mainWindow.locator(`[data-terminay-home-section-tab="${section}"]`);
	const pullsList = () => activeHome(mainWindow).locator('[data-forge-list="pullRequest"]');
	const issuesList = () => activeHome(mainWindow).locator('[data-forge-list="issue"]');
	const detail = (number: number) => activeHome(mainWindow).locator(`[data-forge-detail="${number}"]`);
	const pullsHome = () => activeHome(mainWindow).locator('[data-forge-home="pullRequest"]');
	/** Picks List or Grid from Display, which holds the layout, then closes it. */
	const chooseView = async (name: 'list' | 'grid') => {
		await pullsHome().locator('[data-forge-display]').click();
		await mainWindow.locator(`[data-forge-section-view="${name}"]`).click();
		await mainWindow.keyboard.press('Escape');
		await expect(mainWindow.locator(`[data-forge-section-view="${name}"]`)).toHaveCount(0);
	};

	await test.step('Home › Pull requests lists and details pull requests', async () => {
		await home.click();
		// Needs my review counts both open pull requests in a neutral badge.
		await expect(sectionTab('pullRequests').locator('.home-sidebar__badge--neutral')).toHaveText('2', { timeout: 30_000 });
		await sectionTab('pullRequests').click();
		await expectHomeSection(mainWindow, 'pullRequests');
		// The scope on is a chip under the header.
		await expect(pullsList().locator('[data-forge-chip="scope:reviewRequested"]')).toBeVisible();
		await expect(pullsList().locator('[data-forge-group="acme/app"]')).toBeVisible({ timeout: 30_000 });
		await expect(pullsList().locator('[data-forge-row]')).toHaveCount(2);
		await expect(pullsList().locator('[data-forge-row]').first()).toContainText('Add event stream');

		// Filter holds the scope, one at a time: pressing the one on is All.
		const filterMenu = pullsHome().locator('[data-forge-filter-menu]');
		await expect(filterMenu).toContainText('2');
		await filterMenu.click();
		const review = mainWindow.locator('[data-forge-scope="reviewRequested"]');
		await expect(review).toHaveAttribute('aria-pressed', 'true');
		await shot(mainWindow, testInfo, '01-filter-open');
		await review.click();
		await expect(review).toHaveAttribute('aria-pressed', 'false');
		await expect(pullsList().locator('[data-forge-chip="scope:reviewRequested"]')).toHaveCount(0);
		await review.click();
		await expect(review).toHaveAttribute('aria-pressed', 'true');
		await mainWindow.keyboard.press('Escape');
		await expect(review).toHaveCount(0);
		await expect(pullsList().locator('[data-forge-row]')).toHaveCount(2, { timeout: 30_000 });

		// Search waits behind its button; Escape clears it, then closes it.
		const search = pullsList().locator('[data-forge-filter]');
		await expect(search).toHaveCount(0);
		await pullsHome().locator('[data-forge-search-toggle]').click();
		await expect(search).toBeFocused();
		await search.fill('#88');
		await expect(pullsList().locator('[data-forge-row]')).toHaveCount(1);
		await search.press('Escape');
		await expect(search).toHaveValue('');
		await expect(pullsList().locator('[data-forge-row]')).toHaveCount(2);
		await search.press('Escape');
		await expect(search).toHaveCount(0);

		// A fork's pull request says why it cannot be checked out.
		await pullsList().locator('[data-forge-row="90"]').click();
		await expect(detail(90)).toBeVisible();
		await expect(detail(90).locator('[data-forge-action="Check out in new worktree"]')).toBeDisabled();
		await expect(detail(90).locator('[data-forge-reason="Check out in new worktree"]')).toContainText(/fork/iu);

		// Failed checks come first.
		await pullsList().locator('[data-forge-row="88"]').click();
		await expect(detail(88)).toBeVisible();
		await expect(detail(88).locator('[data-forge-check]')).toHaveCount(3);
		await expect(detail(88).locator('[data-forge-check]').nth(0)).toHaveAttribute('data-forge-check', 'failed');
		await expect(detail(88).locator('[data-forge-check]').nth(1)).toHaveAttribute('data-forge-check', 'failed');
		await expect(detail(88).locator('[data-forge-check]').nth(2)).toHaveAttribute('data-forge-check', 'passed');
		await expect(detail(88).locator('[data-forge-body]')).toContainText('The body of #88.');
		await shot(mainWindow, testInfo, '01-home-pull-requests');
	});

	await test.step('Home › Pull requests: the preview resizes by drag and keyboard, and stacks when narrow', async () => {
		const section = activeHome(mainWindow).locator('[data-forge-home="pullRequest"]');
		const separator = section.locator('[data-forge-detail-separator]');
		const previewWidth = async () => Math.round((await detail(88).boundingBox())?.width ?? 0);
		const remembered = () =>
			mainWindow.evaluate(
				() => JSON.parse(localStorage.getItem('terminay.view.column-widths.v1') ?? '{}').forgeDetail as number | undefined,
			);
		await expect(separator).toBeVisible();
		await expect(separator).toHaveAttribute('aria-valuenow', '380');
		expect(await previewWidth()).toBe(380);
		const box = await separator.boundingBox();
		if (box === null) throw new Error('the separator has no box');
		const x = box.x + box.width / 2;
		const y = box.y + box.height / 2;

		// A drag previews live and commits once on release.
		await mainWindow.mouse.move(x, y);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(x - 50, y, { steps: 5 });
		await expect.poll(previewWidth).toBe(430);
		expect(await remembered()).toBeUndefined();
		await mainWindow.mouse.move(x - 100, y, { steps: 5 });
		await mainWindow.mouse.up();
		await expect.poll(previewWidth).toBe(480);
		expect(await remembered()).toBe(480);
		await shot(mainWindow, testInfo, '01a-preview-widened');

		// A press without a move changes nothing.
		const edge = x - 100;
		await mainWindow.mouse.move(edge, y);
		await mainWindow.mouse.down();
		await mainWindow.mouse.up();
		expect(await previewWidth()).toBe(480);
		expect(await remembered()).toBe(480);

		// A cancelled drag returns to the width from before it.
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(edge - 60, y, { steps: 5 });
		await expect.poll(previewWidth).toBe(540);
		await mainWindow.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));
		await mainWindow.mouse.up();
		await expect.poll(previewWidth).toBe(480);
		expect(await remembered()).toBe(480);

		// The keyboard moves the edge 16 pixels a press.
		await separator.focus();
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowRight');
		await expect.poll(previewWidth).toBe(496);
		expect(await remembered()).toBe(496);

		// A Home area too narrow for both stacks the preview with no separator.
		await section.evaluate((element) => {
			(element as HTMLElement).style.width = '560px';
		});
		await expect(section.locator('.forge-home__grid--stacked')).toBeVisible();
		await expect(separator).toHaveCount(0);
		// Only the narrowed section: the rest of the window is not part of it.
		const stackedPath = testInfo.outputPath('screenshots', '01b-preview-stacked.png');
		await section.screenshot({ path: stackedPath });
		await testInfo.attach('01b-preview-stacked', { path: stackedPath, contentType: 'image/png' });
		await section.evaluate((element) => {
			(element as HTMLElement).style.width = '';
		});
		await expect(separator).toBeVisible();
		await expect.poll(previewWidth).toBe(496);
	});

	await test.step('On a phone, Pull requests is a compact section page with a full-page detail', async () => {
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const wide = await nativeWindow.evaluate((window) => window.getBounds());
		await nativeWindow.evaluate((window, next) => window.setBounds(next), { ...wide, width: 390, height: 780 });
		// The selected pull request stays open, as a page of its own.
		const page = activeHome(mainWindow).locator('[data-compact-section="pull-requests"]');
		const detailPage = activeHome(mainWindow).locator('[data-compact-section="forge-detail"]');
		await expect(detailPage).toBeVisible({ timeout: 30_000 });
		await expect(detail(88)).toBeVisible();
		await shot(mainWindow, testInfo, '01c-phone-detail');
		await detailPage.getByRole('button', { name: 'Pull requests', exact: true }).click();
		await expect(page).toBeVisible();
		// Needs my review is the selected tab, counted from the result it has.
		const review = page.locator('[data-compact-tab="reviewRequested"]');
		await expect(review).toHaveAttribute('aria-selected', 'true');
		await expect(review.locator('[data-compact-tab-count]')).toHaveText('2');
		await expect(page.locator('[data-forge-row]')).toHaveCount(2);
		// Mine has not been fetched yet, so it shows no count.
		await expect(page.locator('[data-compact-tab="authored"] [data-compact-tab-count]')).toHaveCount(0);
		await shot(mainWindow, testInfo, '01d-phone-list');
		// The scopes are one line that never scrolls sideways. When they fit they
		// are tabs; when the page is too narrow for them they fold into one choice.
		const scopeTabs = page.locator('[data-compact-tabs="true"]');
		const noSidewaysScroll = () =>
			page.evaluate((element) =>
				[element, ...element.querySelectorAll('.cpage__top, .cpage__tabs:not([data-compact-tabs-measure])')].every(
					(each) => each.scrollWidth <= each.clientWidth,
				),
			);
		await expect(scopeTabs).toBeVisible();
		expect(await scopeTabs.evaluate((element) => getComputedStyle(element).overflowX)).toBe('hidden');
		expect(await noSidewaysScroll()).toBe(true);
		const setPageWidth = (width: string) =>
			page.evaluate((element, next) => {
				(element as HTMLElement).style.width = next;
			}, width);
		await setPageWidth('250px');
		const folded = page.locator('[data-compact-tabs="folded"]');
		await expect(folded).toBeVisible();
		await expect(scopeTabs).toBeHidden();
		await expect(folded.locator('[data-compact-tabs-choice]')).toContainText('Needs my review (2)');
		expect(await noSidewaysScroll()).toBe(true);
		await shot(mainWindow, testInfo, '01d-phone-list-folded-scopes');
		await folded.locator('[data-compact-tabs-choice]').click();
		await mainWindow.getByRole('option', { name: /^All/u }).click();
		await expect(folded.locator('[data-compact-tabs-choice]')).toHaveAttribute('data-value', 'all');
		await folded.locator('[data-compact-tabs-choice]').click();
		await mainWindow.getByRole('option', { name: /^Needs my review/u }).click();
		await expect(folded.locator('[data-compact-tabs-choice]')).toHaveAttribute('data-value', 'reviewRequested');
		await setPageWidth('');
		await expect(scopeTabs).toBeVisible();
		await expect(review).toHaveAttribute('aria-selected', 'true');
		await expect(page.locator('[data-forge-row]')).toHaveCount(2);
		await page.locator('[data-compact-view-options]').click();
		const sheet = mainWindow.locator('[data-compact-sheet="true"]');
		await expect(sheet.locator('[data-forge-refresh]')).toBeVisible();
		await shot(mainWindow, testInfo, '01e-phone-sheet');
		await mainWindow.keyboard.press('Escape');
		await expect(sheet).toHaveCount(0);
		await nativeWindow.evaluate((window, next) => window.setBounds(next), wide);
		await expect(pullsList()).toBeVisible({ timeout: 30_000 });
		await pullsList().locator('[data-forge-row="88"]').click();
		await expect(detail(88)).toBeVisible();
	});

	await test.step('Home › Pull requests switches between List and Grid and remembers the choice', async () => {
		await atWindowWidth(electronApp, mainWindow, 960, async () => {
			await expect(pullsList()).toHaveAttribute('data-forge-list-view', 'list');
			await shot(mainWindow, testInfo, '01f-960-list');
			await chooseView('grid');
			await expect(pullsList()).toHaveAttribute('data-forge-list-view', 'grid');
			await expect(pullsList().locator('[data-forge-card]')).toHaveCount(2);
			await shot(mainWindow, testInfo, '01g-960-grid');
		});
		const stored = await mainWindow.evaluate(() => localStorage.getItem('terminay.forge.pullRequest.view.v1'));
		expect(JSON.parse(stored ?? '{}').view).toBe('grid');
		// Reopened, the section comes back in Grid.
		await closeFrontHomeTab(mainWindow);
		await home.click().catch(() => undefined);
		await sectionTab('pullRequests').click();
		await expect(pullsList()).toHaveAttribute('data-forge-list-view', 'grid', { timeout: 30_000 });
		await expect(pullsList().locator('[data-forge-card]')).toHaveCount(2, { timeout: 30_000 });
		await chooseView('list');
		await pullsList().locator('[data-forge-row="88"]').click();
		await expect(detail(88)).toBeVisible();
	});

	await test.step('Check out in new worktree creates and selects the linked folder', async () => {
		await detail(88).locator('[data-forge-action="Check out in new worktree"]').click();
		await expect(folderRow(mainWindow, 'change/13-events')).toBeVisible({ timeout: 30_000 });
		await expect(folderRow(mainWindow, 'change/13-events')).toHaveClass(/folders-tree__row--selected/);
		await shot(mainWindow, testInfo, '02-checked-out-folder');
	});

	await test.step('the project Git tab shows Issues and Pull requests panes, and a row opens Home', async () => {
		const project = mainWindow.locator('.project-workspace--active');
		const tab = project.getByRole('tab', { name: 'Git', exact: true });
		await expect(tab).toBeVisible({ timeout: 30_000 });
		await tab.click();
		const gitTab = project.locator('[data-forge-git-tab]');
		const paneTitles = gitTab.locator('[data-sidebar-pane-title]');
		await expect(paneTitles).toHaveCount(2);
		await expect(paneTitles.nth(0)).toHaveAttribute('data-sidebar-pane-title', 'Issues');
		await expect(paneTitles.nth(1)).toHaveAttribute('data-sidebar-pane-title', 'Pull requests');
		await expect(paneTitles.nth(1).locator('.sidebar-pane__count')).toHaveText('2', { timeout: 30_000 });
		const pane = project.locator('[data-forge-project-tab="pullRequest"]');
		await expect(pane.locator('[data-forge-tab-group="thisWorktree"] [data-forge-row="88"]')).toBeVisible({ timeout: 30_000 });
		await expect(pane.locator('[data-forge-tab-group="open"] [data-forge-row="90"]')).toBeVisible();
		await expect(project.locator('[data-forge-project-tab="issue"] [data-forge-row="541"]')).toBeVisible();
		// The pane's own actions are one More menu: Refresh, and Show all on Home.
		await gitTab.locator('[data-forge-pane-more="pullRequest"]').click();
		await expect(mainWindow.locator('[data-forge-pane-refresh="pullRequest"]')).toBeVisible();
		await expect(mainWindow.locator('[data-forge-show-all="pullRequest"]')).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await shot(mainWindow, testInfo, '03-project-git-tab');
		// Collapsing Issues leaves its title row, and the device remembers it.
		await paneTitles.nth(0).locator('.sidebar-pane__header').click();
		await expect(project.locator('[data-forge-project-tab="issue"]')).toHaveCount(0);
		await expect
			.poll(() => mainWindow.evaluate(() => JSON.parse(localStorage.getItem('terminay.forge.gitPanes') ?? '{}').collapsed?.issues))
			.toBe(true);
		await paneTitles.nth(0).locator('.sidebar-pane__header').click();
		await expect(project.locator('[data-forge-project-tab="issue"]')).toHaveCount(1);
		await pane.locator('[data-forge-row="88"]').click();
		await expectHomeSection(mainWindow, 'pullRequests');
		await expect(detail(88)).toBeVisible();
		// Now checked out, the item opens its worktree instead.
		await expect(detail(88).locator('[data-forge-action="Open worktree"]')).toBeEnabled({ timeout: 30_000 });
		await expect(pullsList().locator('[data-forge-row="88"] [data-forge-worktree-chip]')).toBeVisible();
	});

	await test.step('Review with agent starts Claude Code in the worktree with the prompt', async () => {
		await detail(88).locator('[data-forge-action="Review with agent"]').click();
		const panel = detail(88).locator('[data-forge-panel="review"]');
		await expect(panel.locator('[data-forge-launcher]')).toHaveAttribute('data-value', /claude/iu, { timeout: 30_000 });
		await expect(panel.locator('textarea')).toHaveValue(/^Review pull request #88/u);
		await shot(mainWindow, testInfo, '04-review-with-agent');
		await panel.getByRole('button', { name: 'Start review' }).click();
		await expect(folderTerminals(mainWindow, 'change/13-events')).toHaveCount(1, { timeout: 30_000 });
		await expect
			.poll(() => fakeClaudeCommandLines().some((line) => line.includes('Review pull request #88')), { timeout: 30_000 })
			.toBe(true);
	});

	await test.step('Home › Issues: Start work with Shell only and with Claude Code', async () => {
		await home.click();
		await sectionTab('issues').click();
		await expectHomeSection(mainWindow, 'issues');
		await expect(issuesList().locator('[data-forge-chip="scope:assigned"]')).toBeVisible();
		await expect(issuesList().locator('[data-forge-row]')).toHaveCount(2, { timeout: 30_000 });

		// No preview, no separator.
		await expect(activeHome(mainWindow).locator('[data-forge-home="issue"] [data-forge-detail-separator]')).toHaveCount(0);
		await issuesList().locator('[data-forge-row="541"]').click();
		await expect(detail(541)).toContainText(ISSUE_541);
		// Issues draws the preview width chosen in Pull Requests.
		await expect
			.poll(async () => Math.round((await detail(541).boundingBox())?.width ?? 0))
			.toBe(496);
		await detail(541).locator('[data-forge-action="Start work"]').click();
		const panel = detail(541).locator('[data-forge-panel="startWork"]');
		await expect(panel.locator('[data-forge-branch]')).toHaveValue(ISSUE_541_BRANCH);
		await expect(panel.locator('[data-forge-planned-path]')).not.toBeEmpty({ timeout: 30_000 });
		await pickOption(panel.locator('[data-forge-launcher]'), 'Shell only');
		await shot(mainWindow, testInfo, '05-start-work');
		await panel.getByRole('button', { name: 'Start work' }).click();
		// The left column still shows the Git tab from before; back to the tree.
		await mainWindow.locator('.project-workspace--active').getByRole('tab', { name: 'Tabs', exact: true }).click();
		await expect(folderRow(mainWindow, ISSUE_541_BRANCH)).toBeVisible({ timeout: 30_000 });
		await expect(folderTerminals(mainWindow, ISSUE_541_BRANCH)).toHaveCount(1, { timeout: 30_000 });

		await home.click();
		await expectHomeSection(mainWindow, 'issues');
		await issuesList().locator('[data-forge-row="542"]').click();
		await detail(542).locator('[data-forge-action="Start work"]').click();
		const second = detail(542).locator('[data-forge-panel="startWork"]');
		await expect(second.locator('[data-forge-branch]')).toHaveValue(ISSUE_542_BRANCH);
		await expect(second.locator('[data-forge-launcher]')).toHaveAttribute('data-value', /claude/iu, { timeout: 30_000 });
		await expect(second.locator('textarea')).toHaveValue(/^Work on issue #542/u);
		await expect(second.getByRole('button', { name: 'Start work' })).toBeEnabled({ timeout: 30_000 });
		await second.getByRole('button', { name: 'Start work' }).click();
		await expect(folderTerminals(mainWindow, ISSUE_542_BRANCH)).toHaveCount(1, { timeout: 30_000 });
		await expect
			.poll(() => fakeClaudeCommandLines().some((line) => line.includes('Work on issue #542')), { timeout: 30_000 })
			.toBe(true);
		await expect(folderGroup(mainWindow, ISSUE_542_BRANCH)).toBeVisible();
	});

	await test.step('items open as tabs: a Home row double click, Open in tab, and a Git tab row double click', async () => {
		const itemChips = () => homeTabChip(mainWindow, 'forge-item:');
		const itemTab = (key: string) => frontHomeTab(mainWindow).locator(`[data-forge-item-tab="${key}"]`);

		// A Home row's double click opens the item as a Home tab of its own, titled once loaded.
		await home.click();
		await sectionTab('issues').click();
		await expectHomeSection(mainWindow, 'issues');
		await issuesList().locator('[data-forge-row="541"]').dblclick();
		await expect(itemTab('issue:541')).toBeVisible({ timeout: 30_000 });
		await expect(itemTab('issue:541')).toContainText(ISSUE_541);
		await expect(itemChips()).toHaveCount(1);
		await expect(itemChips().first()).toContainText(`#541 ${ISSUE_541}`);
		await shot(mainWindow, testInfo, '07-home-item-tab');

		// Opening it again brings the same tab forward.
		await sectionTab('issues').click();
		await expectHomeSection(mainWindow, 'issues');
		await issuesList().locator('[data-forge-row="541"]').dblclick();
		await expect(itemTab('issue:541')).toBeVisible();
		await expect(itemChips()).toHaveCount(1);

		// Open in tab does the same without a double click.
		await sectionTab('issues').click();
		await issuesList().locator('[data-forge-row="542"]').click();
		const openInTab = detail(542).locator('[data-forge-open-in-tab]');
		await expect(openInTab).toBeVisible();
		await openInTab.hover();
		await shot(mainWindow, testInfo, '08-open-in-tab-action');
		await openInTab.click();
		await expect(itemTab('issue:542')).toBeVisible({ timeout: 30_000 });
		await expect(itemChips()).toHaveCount(2);

		// A Git tab row's double click opens the item among the selected folder's tabs, not Home.
		const project = mainWindow.locator('.project-workspace--active');
		await mainWindow.locator('.project-tab').first().click();
		await expect(project).toBeVisible();
		await folderRow(mainWindow, 'change/13-events').click();
		await expect(folderRow(mainWindow, 'change/13-events')).toHaveClass(/folders-tree__row--selected/);
		await project.getByRole('tab', { name: 'Git', exact: true }).click();
		const row = project.locator('[data-forge-project-tab="pullRequest"] [data-forge-row="88"]');
		await expect(row).toBeVisible({ timeout: 30_000 });
		await row.dblclick();
		const folderItem = project.locator('[data-forge-item-tab="pullRequest:88"]');
		await expect(folderItem).toBeVisible({ timeout: 30_000 });
		await expect(folderItem.locator('[data-forge-detail="88"]')).toBeVisible({ timeout: 30_000 });
		await expect(activeHome(mainWindow)).toHaveCount(0);
		await expect(project.locator('.dv-tab').filter({ hasText: '#88' })).toHaveCount(1);
		await shot(mainWindow, testInfo, '09-folder-item-tab');

		// Again: the tab is brought forward, not doubled.
		await row.dblclick();
		await expect(folderItem).toBeVisible();
		await expect(project.locator('[data-forge-item-tab="pullRequest:88"]')).toHaveCount(1);
		await expect(activeHome(mainWindow)).toHaveCount(0);

		// The Folders tree lists it as a pull request or issue, not a terminal.
		await project.getByRole('tab', { name: 'Tabs', exact: true }).click();
		await expect(folderGroup(mainWindow, 'change/13-events').locator('.folders-tree__row--forge-item')).toHaveCount(1);
		await expect(folderTerminals(mainWindow, 'change/13-events')).toHaveCount(1);
	});

	await test.step('Settings shows the account and switches; Issues on Home off stops listing its issues', async () => {
		const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' });
		await listItem(settings, 'E2E Forge extension').click();
		const forge = settings.locator('[data-forge-settings]');
		await expect(forge).toBeVisible({ timeout: 30_000 });
		await expect(forge).toContainText('octo');
		await expect(forge.getByRole('combobox', { name: 'Repositories', exact: true })).toBeVisible();
		await shot(settings, testInfo, '06-settings');
		const issuesSwitch = forge
			.locator('[data-forge-switch="issuesOnHome"]')
			.getByRole('switch', { name: 'Issues on Home', exact: true });
		await expect(issuesSwitch).toBeChecked();
		await issuesSwitch.click();
		await expect(issuesSwitch).not.toBeChecked({ timeout: 30_000 });
		await settings.close();
		// The switch is per extension: the built-in forges still offer Issues, so
		// the section stays, but it no longer asks this source.
		await home.click();
		await sectionTab('issues').click();
		await expect(issuesList().locator('[data-forge-row]')).toHaveCount(0, { timeout: 30_000 });
		await expect(sectionTab('pullRequests').locator('.home-sidebar__badge--neutral')).toHaveText('2');
	});
});
