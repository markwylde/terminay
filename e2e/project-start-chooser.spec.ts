import { realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import {
	activeStartChooser,
	activeTerminalCwd,
	browseToFolder,
	chooseProjectStart,
	createAwaitingProject,
	expectChooserShown,
	rootFolderBrowser,
	startChooserFor,
} from './support/project-start';
import { nextAnimationFrame } from './support/renderer-clock';
import { reviewImage } from './support/review-images';
import {
	openFileExplorer,
	selectSidebarGroup,
	setProjectRoot,
} from './support/ui';

/**
 * A project created from the window never takes another project's folder: it
 * waits, on the server, for its start choice. These drive that chooser end to
 * end in Chromium at desktop and phone widths.
 */

const activeWorkspace = (page: Page) =>
	page.locator('.project-workspace--active');

const projectTabTitle = (page: Page, projectId: string) =>
	page.locator(
		`.project-tab[data-project-id="${projectId}"] .project-tab-title`,
	);

for (const entry of ['browser menu', 'shortcut'] as const) {
	for (const state of [
		'Home',
		'empty Home',
		'a project awaiting its start choice',
	] as const) {
		// @covers project-start-chooser: Projects awaiting a start choice
		test(`New project from the ${entry} works on ${state}`, async ({
			browserCommand,
			mainWindow,
		}, testInfo) => {
			const tabs = mainWindow.locator('.project-tab');
			await expect(tabs).toHaveCount(1);
			let awaitingProjectId: string | undefined;
			if (state === 'a project awaiting its start choice') {
				awaitingProjectId = await createAwaitingProject(mainWindow);
			} else {
				if (state === 'empty Home') {
					await tabs.getByLabel('Close Project').click();
					await expect(tabs).toHaveCount(0);
				} else {
					await mainWindow
						.getByRole('button', { name: 'Home', exact: true })
						.click();
				}
				await expect(
					mainWindow.locator('[data-terminay-home-tabs]'),
				).toBeVisible();
			}
			const countBefore = await tabs.count();

			if (entry === 'browser menu') {
				await mainWindow
					.getByRole('menuitem', { name: 'Terminay', exact: true })
					.click();
				await mainWindow
					.getByRole('menuitem', { name: /^New project/ })
					.click();
			} else if (state === 'Home') {
				const keyboard = mainWindow.keyboard;
				const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
				await keyboard.down(modifier);
				try {
					await keyboard.down('p');
					await expect(activeStartChooser(mainWindow)).toBeVisible({
						timeout: 15_000,
					});
					// A repeated keydown when the next chooser is already in front
					// still belongs to the first press.
					await keyboard.down('p');
					// Creation queues its pending tab before contacting the server.
					// Let the renderer draw it, then read the count without retrying.
					await nextAnimationFrame(mainWindow);
					expect(await tabs.count()).toBe(countBefore + 1);
				} finally {
					await keyboard.up('p');
					await keyboard.up(modifier);
				}
			} else {
				await browserCommand('new-project');
			}

			await expect(tabs).toHaveCount(countBefore + 1, { timeout: 15_000 });
			await expect(activeStartChooser(mainWindow)).toBeVisible({
				timeout: 15_000,
			});
			if (awaitingProjectId !== undefined) {
				await expect(activeStartChooser(mainWindow)).not.toHaveAttribute(
					'data-terminay-project-id',
					awaitingProjectId,
				);
				if (entry === 'browser menu') {
					await reviewImage(
						mainWindow,
						testInfo,
						'new-project-from-browser-menu',
					);
				}
				await tabs
					.and(mainWindow.locator(`[data-project-id="${awaitingProjectId}"]`))
					.click();
				await expect(startChooserFor(mainWindow, awaitingProjectId)).toBeVisible();
			}
		});
	}
}

// @covers file-explorer-and-folder-tabs: Sidebar panes of a project with no root folder
// @covers project-start-chooser: Home directory start
test('a project created beside a rooted one waits for its start, and Home starts it with no root folder', async ({
	createWorkspace,
	mainWindow,
}) => {
	test.setTimeout(90_000);
	const rooted = await createWorkspace({
		name: 'rooted-project',
		seed: { files: { 'README.md': '# rooted\n' } },
	});
	const rootedRoot = await realpath(rooted.rootDir);
	await setProjectRoot(mainWindow, rootedRoot);
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		rootedRoot,
	);
	const terminalsBefore = await mainWindow
		.locator('.terminal-tab-content')
		.count();

	const projectId = await createAwaitingProject(mainWindow);
	await expectChooserShown(mainWindow, projectId);
	// The new project launched nothing.
	await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(
		terminalsBefore,
	);

	await startChooserFor(mainWindow, projectId)
		.locator('[data-terminay-start-action="home"]')
		.click();
	await expect(startChooserFor(mainWindow, projectId)).toHaveCount(0);
	await expect(
		mainWindow.locator('.project-workspace--active .terminal-panel:visible'),
	).toHaveCount(1, { timeout: 15_000 });

	// It runs in the server account's home, and has no root of its own: not
	// the rooted project's folder, and not home either.
	expect(await activeTerminalCwd(mainWindow)).toBe(
		await realpath(os.homedir()),
	);
	await expect(activeWorkspace(mainWindow)).not.toHaveAttribute(
		'data-terminay-project-root',
		rootedRoot,
	);

	await openFileExplorer(mainWindow);
	for (const pane of ['explorer', 'git'] as const) {
		const empty = activeWorkspace(mainWindow).locator(
			`[data-terminay-no-root-folder="${pane}"]`,
		);
		await expect(empty).toBeVisible();
		await expect(empty).toContainText('No root folder');
		await expect(
			empty.locator('[data-terminay-no-root-open-folder]'),
		).toBeVisible();
	}
	await expect(
		activeWorkspace(mainWindow).locator('.file-explorer-tree-item'),
	).toHaveCount(0);
	await selectSidebarGroup(mainWindow, 'documentation');
	const documentation = activeWorkspace(mainWindow).locator(
		'[data-terminay-no-root-folder="documentation"]',
	);
	await expect(documentation).toBeVisible();
	await expect(documentation).toContainText('No root folder');

	// The no-root pane's Open a folder gives the project a root.
	await documentation.locator('[data-terminay-no-root-open-folder]').click();
	await browseToFolder(mainWindow, rootedRoot);
	await rootFolderBrowser(mainWindow)
		.locator('[data-terminay-root-folder-choose]')
		.click();
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		rootedRoot,
	);
	await expect(
		activeWorkspace(mainWindow).locator('[data-terminay-no-root-folder]'),
	).toHaveCount(0);
});

// @covers project-start-chooser: Projects awaiting a start choice
test('closing the tab in front while a project awaits its start closes the project', async ({
	mainWindow,
}) => {
	await expect(mainWindow.locator('.project-tab')).toHaveCount(1);
	const projectId = await createAwaitingProject(mainWindow);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(2);

	await mainWindow.keyboard.press('ControlOrMeta+w');

	await expect(startChooserFor(mainWindow, projectId)).toHaveCount(0);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(1);
});

/** How far the active project tab's surface reaches below the project bar. */
async function activeProjectTabOverhang(page: Page): Promise<string> {
	return page
		.locator('.project-tabbar .project-tab--active')
		.evaluate((tab) => getComputedStyle(tab, '::before').bottom);
}

test('the active project tab joins the panel tab strip only once the project has one', async ({
	mainWindow,
}) => {
	test.setTimeout(60_000);
	const projectId = await createAwaitingProject(mainWindow);

	// The chooser has no panel tab strip, so the tab is a closed pill.
	await expect.poll(() => activeProjectTabOverhang(mainWindow)).toBe('5px');

	await startChooserFor(mainWindow, projectId)
		.locator('[data-terminay-start-action="home"]')
		.click();
	await expect(
		mainWindow.locator('.project-workspace--active .terminal-panel:visible'),
	).toHaveCount(1, { timeout: 15_000 });

	// Now it runs on into the strip below.
	await expect.poll(() => activeProjectTabOverhang(mainWindow)).toBe('-2px');
});

// @covers project-start-chooser: Open a folder
// @covers project-start-chooser: Recent project folders are kept until forgotten
// @covers workspace-and-project-tabs: Project root selection sources
test('a folder opened through the browser becomes a recent folder that a later project opens and can forget', async ({
	createWorkspace,
	mainWindow,
}) => {
	test.setTimeout(120_000);
	const workspace = await createWorkspace({
		name: 'chosen-folder',
		seed: { directories: ['inner'], files: { 'README.md': '# chosen\n' } },
	});
	const folder = await realpath(workspace.rootDir);
	const parent = path.dirname(folder);
	const name = path.basename(folder);

	// Open a folder: the browser starts at home with the path shown once, in
	// its field, goes where it is typed, and enters folders by name.
	const first = await createAwaitingProject(mainWindow);
	await startChooserFor(mainWindow, first)
		.locator('[data-terminay-start-action="folder"]')
		.click();
	const browser = rootFolderBrowser(mainWindow);
	const field = browser.locator('[data-terminay-root-folder-path]');
	await expect(browser).toBeVisible();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue(`${await realpath(os.homedir())}/`);
	await browseToFolder(mainWindow, parent);
	await browser.locator(`[data-terminay-root-folder-entry="${name}"]`).click();
	await expect(field).toHaveValue(`${folder}/`);
	await expect(field).toBeFocused();
	await expect(
		browser.locator('[data-terminay-root-folder-entry="inner"]'),
	).toBeVisible();
	// Directories only: the README is never listed.
	await expect(
		browser.locator('[data-terminay-root-folder-entry="README.md"]'),
	).toHaveCount(0);

	// Tab completes like a shell and keeps focus in the field; the segment
	// delete chord takes it back off, and the parent chord goes up a folder.
	await field.fill(`${folder}/in`);
	await field.press('Tab');
	await expect(field).toHaveValue(`${folder}/inner/`);
	await expect(field).toBeFocused();
	await field.press(
		process.platform === 'darwin' ? 'Alt+Backspace' : 'Control+Backspace',
	);
	await expect(field).toHaveValue(`${folder}/`);
	await field.press(
		process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Alt+ArrowUp',
	);
	await expect(field).toHaveValue(`${parent}/`);
	await field.fill(`${folder}/`);
	await expect(
		browser.locator('[data-terminay-root-folder-choose]'),
	).toHaveText(`Open “${name}”`);
	// Enter chooses the folder the field names.
	await field.press('Enter');
	await expect(browser).toHaveCount(0);
	await expect(startChooserFor(mainWindow, first)).toHaveCount(0);
	await expect(
		mainWindow.locator('.project-workspace--active .terminal-panel:visible'),
	).toHaveCount(1, { timeout: 15_000 });
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		folder,
	);
	expect(await activeTerminalCwd(mainWindow)).toBe(folder);

	// Started in a folder, it is named after the folder.
	await expect(projectTabTitle(mainWindow, first)).toHaveText(name);

	// A second project offered the folder the first already has shows the
	// first, and the empty one closes: nothing new is started there.
	const tabsBefore = await mainWindow.locator('.project-tab').count();
	const second = await createAwaitingProject(mainWindow);
	const recent = startChooserFor(mainWindow, second).locator(
		`[data-terminay-recent-folder="${folder}"]`,
	);
	await expect(recent).toBeVisible();
	await expect(recent).toHaveAttribute('data-available', 'true');
	await expect(recent).toContainText(name);
	// Even one recent folder gets a search box.
	await expect(
		startChooserFor(mainWindow, second).locator(
			'[data-terminay-recent-search]',
		),
	).toBeVisible();
	await recent.locator('[data-terminay-recent-open]').click();
	await expect(startChooserFor(mainWindow, second)).toHaveCount(0);
	await expect(
		mainWindow.locator(`.project-tab[data-project-id="${second}"]`),
	).toHaveCount(0);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(tabsBefore);
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-id',
		first,
	);
	await expect(
		mainWindow.locator('.project-workspace--active .terminal-panel:visible'),
	).toHaveCount(1);

	// Once no project has the folder, a recent entry starts a new project
	// there, named after it.
	const elsewhere = await realpath(
		(await createWorkspace({ name: 'elsewhere' })).rootDir,
	);
	await setProjectRoot(mainWindow, elsewhere);
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		elsewhere,
	);
	const third = await createAwaitingProject(mainWindow);
	await startChooserFor(mainWindow, third)
		.locator(
			`[data-terminay-recent-folder="${folder}"] [data-terminay-recent-open]`,
		)
		.click();
	await expect(startChooserFor(mainWindow, third)).toHaveCount(0);
	await expect(
		mainWindow.locator('.project-workspace--active .terminal-panel:visible'),
	).toHaveCount(1, { timeout: 15_000 });
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		folder,
	);
	await expect(projectTabTitle(mainWindow, third)).toHaveText(name);
	expect(await activeTerminalCwd(mainWindow)).toBe(folder);

	// A fourth project forgets it, and it stays forgotten.
	const fourth = await createAwaitingProject(mainWindow);
	const chooser = startChooserFor(mainWindow, fourth);
	const row = chooser.locator(`[data-terminay-recent-folder="${folder}"]`);
	await expect(row).toBeVisible();
	await row.getByRole('button', { name: `Forget ${name}` }).click();
	await expect(row).toHaveCount(0);
	await expect(
		chooser.locator(`[data-terminay-recent-folder="${elsewhere}"]`),
	).toBeVisible();
	// Forgetting a folder starts nothing.
	await expect(
		chooser.locator('[data-terminay-start-action="folder"]'),
	).toBeVisible();
	await chooseProjectStart(mainWindow, 'home');
	const fifth = await createAwaitingProject(mainWindow);
	await expect(
		startChooserFor(mainWindow, fifth).locator(
			`[data-terminay-recent-folder="${folder}"]`,
		),
	).toHaveCount(0);
});

// @covers project-start-chooser: Folder browser keyboard completion
// @covers project-start-chooser: Open a folder
test('the folder browser keeps one height between folders and completes a typed path', async ({
	createWorkspace,
	mainWindow,
}) => {
	test.setTimeout(90_000);
	const many = Array.from(
		{ length: 200 },
		(_, index) => `many/dir-${String(index).padStart(3, '0')}`,
	);
	const workspace = await createWorkspace({
		name: 'browse-heights',
		seed: {
			directories: [
				'sparse/one',
				'sparse/two',
				...many,
				'projects-a',
				'projects-b',
			],
		},
	});
	const base = await realpath(workspace.rootDir);

	const projectId = await createAwaitingProject(mainWindow);
	await startChooserFor(mainWindow, projectId)
		.locator('[data-terminay-start-action="folder"]')
		.click();
	const browser = rootFolderBrowser(mainWindow);
	const body = browser.locator('[data-terminay-root-folder-body]');
	const list = browser.locator('.root-folder-browser__list');

	await browseToFolder(mainWindow, path.join(base, 'sparse'));
	await expect(
		browser.locator('[data-terminay-root-folder-entry]'),
	).toHaveCount(2);
	const sparseHeight = (await browser.boundingBox())?.height;
	const sparseBody = (await body.boundingBox())?.height;
	await browseToFolder(mainWindow, path.join(base, 'many'));
	await expect(
		browser.locator('[data-terminay-root-folder-entry]'),
	).toHaveCount(200);
	expect((await browser.boundingBox())?.height).toBe(sparseHeight);
	expect((await body.boundingBox())?.height).toBe(sparseBody);
	// The longer listing scrolls inside that height.
	expect(
		await list.evaluate(
			(element) => element.scrollHeight > element.clientHeight,
		),
	).toBe(true);
	await browseToFolder(mainWindow, path.join(base, 'sparse'));
	expect((await browser.boundingBox())?.height).toBe(sparseHeight);

	// Typing filters the listing to the typed parent's matching folders.
	const field = browser.locator('[data-terminay-root-folder-path]');
	const names = browser.locator('.root-folder-browser__entry-name');
	await field.fill(`${base}/proj`);
	await expect(names).toHaveText(['projects-a', 'projects-b']);
	expect((await browser.boundingBox())?.height).toBe(sparseHeight);
	// Tab fills the common prefix, then cycles the matches, and focus never
	// leaves the field.
	await field.press('Tab');
	await expect(field).toHaveValue(`${base}/projects-`);
	await field.press('Tab');
	await expect(field).toHaveValue(`${base}/projects-a/`);
	await field.press('Tab');
	await expect(field).toHaveValue(`${base}/projects-b/`);
	await expect(field).toBeFocused();
	// Escape undoes the cycle and leaves the browser open.
	await field.press('Escape');
	await expect(field).toHaveValue(`${base}/projects-`);
	await expect(browser).toBeVisible();
	// The arrows highlight one and Tab goes into it.
	await field.press('ArrowDown');
	await field.press('ArrowDown');
	await field.press('Tab');
	await expect(field).toHaveValue(`${base}/projects-b/`);
	// A pointer goes into one too, and the field keeps focus.
	await field.fill(`${base}/ma`);
	await browser.locator('[data-terminay-root-folder-entry="many"]').click();
	await expect(field).toHaveValue(`${base}/many/`);
	await expect(field).toBeFocused();
	await browser.getByRole('button', { name: 'Cancel', exact: true }).click();
	await expect(browser).toHaveCount(0);
	await expect(startChooserFor(mainWindow, projectId)).toBeVisible();
});

test('at phone width the chooser and the folder browser fit without horizontal overflow', async ({
	mainWindow,
}) => {
	await mainWindow.setViewportSize({ width: 390, height: 740 });
	await expect(
		mainWindow.locator('[data-compact-chrome="true"]'),
	).toBeVisible();

	// The compact chrome has no tab strip; its switcher creates the project.
	await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
	await mainWindow
		.getByRole('dialog', { name: 'Switch terminal' })
		.getByRole('button', { name: 'New project' })
		.first()
		.click();
	const chooser = activeStartChooser(mainWindow);
	await expect(chooser).toBeVisible({ timeout: 15_000 });

	// Nothing scrolls sideways and nothing reaches past the window's edges.
	// A long path is ellipsised inside its own box, which still fits.
	const overflow = (root: string) =>
		mainWindow.evaluate((target) => {
			const container = document.querySelector<HTMLElement>(target);
			if (container === null) return ['missing'];
			const width = window.innerWidth;
			const problems: string[] = [];
			for (const element of [document.documentElement, container])
				if (element.scrollWidth > element.clientWidth + 1)
					problems.push(`scrolls: ${element.className || element.tagName}`);
			for (const element of container.querySelectorAll<HTMLElement>('*')) {
				const rect = element.getBoundingClientRect();
				if (rect.width === 0 || rect.height === 0) continue;
				if (rect.left < -1 || rect.right > width + 1)
					problems.push(`outside: ${element.className || element.tagName}`);
			}
			return problems;
		}, root);
	expect(
		await overflow(
			'[data-terminay-start-chooser="true"].project-workspace--active',
		),
	).toEqual([]);
	const box = await chooser.boundingBox();
	if (box === null) throw new Error('Expected chooser geometry');
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.x + box.width).toBeLessThanOrEqual(391);

	await chooser.locator('[data-terminay-start-action="folder"]').click();
	const browser = rootFolderBrowser(mainWindow);
	await expect(browser).toBeVisible();
	await expect(
		browser.locator('[data-terminay-root-folder-listed]'),
	).toBeVisible();
	expect(await overflow('[data-in-page-window="root-folder-browser"]')).toEqual(
		[],
	);
	await browser.getByRole('button', { name: 'Cancel' }).click();
	await expect(browser).toHaveCount(0);
	await expect(chooser).toBeVisible();
});

// @covers project-start-chooser: Start chooser presentation
// @covers project-start-chooser: The chooser searches every recent folder
test('with many recent folders the search box takes focus, and type, ↓ ↓, Enter opens the second match', async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	test.setTimeout(150_000);
	// Seven folders that each became a root, so the chooser shows a search box.
	const folders: string[] = [];
	for (let index = 1; index <= 7; index += 1) {
		const folder = await realpath(
			(await createWorkspace({ name: `kbd-pick-${index}` })).rootDir,
		);
		await setProjectRoot(mainWindow, folder);
		await expect(activeWorkspace(mainWindow)).toHaveAttribute(
			'data-terminay-project-root',
			folder,
		);
		folders.push(folder);
	}
	// Most recent first: the last root set leads, the one before it is second.
	const first = folders[6] ?? '';
	const second = folders[5] ?? '';

	const projectId = await createAwaitingProject(mainWindow);
	const chooser = startChooserFor(mainWindow, projectId);
	const search = chooser.locator('[data-terminay-recent-search]');
	await expect(search).toBeFocused({ timeout: 15_000 });
	await mainWindow.screenshot({
		path: testInfo.outputPath('start-chooser-search-focused.png'),
	});

	await mainWindow.keyboard.type('kbd-pick');
	const rowOpen = (folder: string) =>
		chooser.locator(
			`[data-terminay-recent-folder="${folder}"] [data-terminay-recent-open]`,
		);
	const forgets = chooser.locator('[data-terminay-recent-forget]');
	await mainWindow.keyboard.press('ArrowDown');
	await expect(rowOpen(first)).toBeFocused();
	await mainWindow.keyboard.press('ArrowDown');
	await expect(rowOpen(second)).toBeFocused();
	// ↓ walked rows only; no forget control took focus on the way.
	expect(
		await forgets.evaluateAll((nodes) =>
			nodes.some((node) => node === document.activeElement),
		),
	).toBe(false);
	// The whole row, forget control included, carries the outline.
	expect(
		await chooser
			.locator(`[data-terminay-recent-folder="${second}"]`)
			.evaluate((row) => getComputedStyle(row).outlineStyle),
	).toBe('solid');
	await mainWindow.screenshot({
		path: testInfo.outputPath('start-chooser-row-focused.png'),
	});

	// Tab still reaches the row's forget control, and ↑ comes back to the row.
	await mainWindow.keyboard.press('Tab');
	await expect(
		chooser.locator(
			`[data-terminay-recent-folder="${second}"] [data-terminay-recent-forget]`,
		),
	).toBeFocused();
	await mainWindow.keyboard.press('ArrowUp');
	await expect(rowOpen(second)).toBeFocused();

	await mainWindow.keyboard.press('Enter');
	await expect(startChooserFor(mainWindow, projectId)).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(activeWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-project-root',
		second,
	);
});
