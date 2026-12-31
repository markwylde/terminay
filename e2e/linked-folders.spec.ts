import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { BROWSER_WORKSPACE, test as browserTest } from './support/browser-workspace';
import { reviewImage } from './support/review-images';
import { settingsSwitch } from './support/settings';
import { waitUntilBusy } from './support/busy-terminals';
import {
	activeFolderWorkspace,
	changesPane,
	chooseClose,
	closeTerminalsSwitch,
	confirmDelete,
	contextMenuLabels,
	createPlainFolder,
	deleteDialog,
	filesPane,
	folderGroup,
	folderNames,
	folderRow,
	foldersColumn,
	folderTerminals,
	git,
	initRepository,
	openFolderMenu,
	projectRootOnScreen,
	selectFolder,
} from './support/folders';
import {
	chooseProjectStart,
	createStartedProject,
} from './support/project-start';
import {
	advanceRendererClock,
	afterRendererTasks,
	holdRendererClock,
	installRendererClock,
	nextAnimationFrame,
	releaseRendererClock,
} from './support/renderer-clock';
import {
	runShellCommand,
	typeInVisibleTerminal,
} from './support/terminal-input';
import {
	activeTerminalSessionId,
	terminalPanelForSession,
} from './support/terminal-session';
import {
	cancelEditWindow,
	contextMenuItem,
	openFileExplorer,
	openTerminalEditWindow,
	setProjectRoot,
	submitEditWindow,
} from './support/ui';
import type { FixtureWorkspace, WorkspaceOptions } from './support/workspace';

const execFileAsync = promisify(execFile);

/**
 * Folders within a project: General, plain folders, and the folder every Git
 * worktree gets. Each test drives the app as a user does and reads the result
 * off the Folders tree, the panel area, and the sidebar.
 */

// Several of these walk a whole flow: a repository, a few terminals, a
// settings change, a reload. They need longer than one short interaction.
test.describe.configure({ timeout: 90_000 });

type Repository = {
	/** The checkout a project is rooted at. */
	root: string;
	/** Where a worktree directory of this name lives, beside the checkout. */
	worktree: (directory: string) => string;
};

/**
 * A repository with one commit on `main`, and one worktree per name: on a
 * branch of that name, in a directory `<name>-tree` beside the checkout. A
 * linked folder is named by its branch, so a folder here is called `<name>`
 * and never by its directory.
 */
async function repository(
	createWorkspace: (options?: WorkspaceOptions) => Promise<FixtureWorkspace>,
	name: string,
	worktrees: readonly string[] = [],
): Promise<Repository> {
	const base = await realpath((await createWorkspace({ name })).rootDir);
	const root = join(base, 'main');
	await mkdir(root);
	await writeFile(join(root, 'README.md'), '# Main checkout\n', 'utf8');
	await initRepository(root);
	for (const directory of worktrees)
		await git(
			root,
			'worktree',
			'add',
			'-b',
			directory,
			join(base, `${directory}-tree`),
		);
	return { root, worktree: (directory) => join(base, `${directory}-tree`) };
}

/** An entry of the Files pane of the folder on screen. Every folder a device
 * has visited keeps its own tree mounted, so the pane is named, not guessed. */
const fileItem = (page: Page, name: string): Locator =>
	page
		.locator('.project-workspace--active .file-explorer-tree-item')
		.filter({ hasText: name });

const terminalOutput = (page: Page): Locator =>
	page.locator(
		'.project-workspace--active .terminal-panel:visible .xterm-rows',
	);

async function run(page: Page, command: string): Promise<void> {
	await runShellCommand(page, command);
}

/**
 * Ask the terminal on screen whether it is in `directory`. The answer is a
 * word the typed command does not itself contain, so the echo of the command
 * cannot pass for it.
 */
async function expectTerminalIn(
	page: Page,
	directory: string,
	token: string,
): Promise<void> {
	await run(
		page,
		`[ "$PWD" = "${directory}" ] && printf '${token}-%s\\n' confirmed`,
	);
	await expect(terminalOutput(page)).toContainText(`${token}-confirmed`);
}

/** The row of the Folders tree for one terminal session, wherever it is. */
const terminalRowOf = (page: Page, sessionId: string): Locator =>
	foldersColumn(page).locator(`[data-folder-terminal-session="${sessionId}"]`);

/** The row for a terminal session, only if it is listed under this folder. */
const terminalRowIn = (
	page: Page,
	folder: string,
	sessionId: string,
): Locator =>
	folderGroup(page, folder).locator(
		`[data-folder-terminal-session="${sessionId}"]`,
	);

/** The last row of a folder's card: a terminal in that folder. */
const newTerminalRow = (page: Page, folder: string): Locator =>
	folderGroup(page, folder).getByRole('button', {
		name: `New terminal in ${folder}`,
		exact: true,
	});

/** The colour a dirty checkout's branch is drawn in, in the Dark appearance:
 * the folders' dirty orange mixed towards the strongest text. */
const ACCENT = 'color(srgb 0.898824 0.706667 0.494902)';

/** What a card says its checkout's branch with: General's branch line, and a
 * linked folder's own name. */
const CHECKOUT_NAME =
	'.folders-tree__branch, .folders-tree__label > .folders-tree__name';

/** The tooltip of a linked folder's details, wherever it is drawn. */
const detailsTooltip = (page: Page): Locator =>
	page.locator('.folders-tree-details');

/** The lines of a folder's card that only a Git checkout has. */
const gitLines = (page: Page, folder: string): Locator =>
	folderRow(page, folder).locator(
		'.folders-tree__branch, .folders-tree__facts',
	);

/** Anything on screen saying that a terminal was moved into a worktree's
 * folder. The tree shows such a move and nothing says it. */
const movedAnnouncement = (page: Page): Locator =>
	page.getByText(/into the folder for its new worktree/);

/**
 * Drag a terminal's tree row onto a folder's card. Chromium can drop a
 * synthetic drag while the renderer is busy, so each attempt is one whole
 * gesture and the outcome is for the caller to assert strictly afterwards.
 */
async function dragTerminalToFolder(
	page: Page,
	sessionId: string,
	folder: string,
): Promise<void> {
	let moved = false;
	for (let attempt = 0; attempt < 4 && !moved; attempt += 1) {
		await terminalRowOf(page, sessionId).dragTo(folderRow(page, folder));
		moved = await terminalRowIn(page, folder, sessionId)
			.waitFor({ state: 'visible', timeout: 3_000 })
			.then(
				() => true,
				() => false,
			);
	}
}

/** Drag the Folders column's separator until the column is `width` wide. */
async function setFoldersWidth(page: Page, width: number): Promise<number> {
	const column = foldersColumn(page);
	const separator = page.locator(
		'.project-workspace--active .workspace-split-layout__folders-separator',
	);
	const box = await column.boundingBox();
	const handle = await separator.boundingBox();
	if (box === null || handle === null)
		throw new Error('The Folders column is not on screen.');
	const y = handle.y + handle.height / 2;
	await page.mouse.move(handle.x + handle.width / 2, y);
	await page.mouse.down();
	await page.mouse.move(box.x + width, y, { steps: 6 });
	await page.mouse.up();
	await expect
		.poll(async () =>
			Math.abs(((await column.boundingBox())?.width ?? 0) - width),
		)
		.toBeLessThan(8);
	return (await column.boundingBox())?.width ?? 0;
}

/**
 * Press a folder's title, carry it to a point on the page, and let it go there.
 * The pointer is moved a step at a time, as a hand moves it: which way a card
 * is going is read from how the pointer has been travelling. `whileHeld` runs
 * part of the way there, with the card still in the hand.
 */
async function dragGripTo(
	page: Page,
	folder: string,
	to: { x: number; y: number },
	whileHeld?: (pointer: { x: number; y: number }) => Promise<void>,
): Promise<void> {
	const grip = await folderRow(page, folder)
		.locator('[data-folder-drag-handle="true"] .folders-tree__name')
		.first()
		.boundingBox();
	if (grip === null) throw new Error(`${folder} has no title to carry it by.`);
	const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	const steps = 16;
	for (let step = 1; step <= steps; step += 1) {
		const pointer = {
			x: from.x + ((to.x - from.x) * step) / steps,
			y: from.y + ((to.y - from.y) * step) / steps,
		};
		await page.mouse.move(pointer.x, pointer.y);
		await nextAnimationFrame(page);
		if (step === 6) await whileHeld?.(pointer);
	}
	await page.mouse.up();
}

/** How long a dropped order is shown while the server has not answered. */
const PENDING_ORDER_MS = 3_000;
/** Past the while a rename input takes its focus back from the terminal. */
const RENAME_EXCHANGE_MS = 500;

/**
 * The order shown is the order held: it outlasts the drop's own preview. The
 * renderer's clock, installed before the drop, is run past the preview's end.
 */
async function expectHeldOrder(page: Page, names: string[]): Promise<void> {
	await expect(folderNames(page)).toHaveText(names);
	await holdRendererClock(page);
	await advanceRendererClock(page, PENDING_ORDER_MS);
	await expect(folderNames(page)).toHaveText(names);
	await releaseRendererClock(page);
}

const placeholder = (page: Page): Locator =>
	activeFolderWorkspace(page).locator('[data-terminay-folder-empty="true"]');

/** Create a terminal in the folder on screen and return its session. */
async function newTerminalHere(
	page: Page,
	sendAppCommand: (command: 'new-terminal') => Promise<void>,
	folder: string,
): Promise<string> {
	const before = await folderTerminals(page, folder).count();
	await sendAppCommand('new-terminal');
	await expect(folderTerminals(page, folder)).toHaveCount(before + 1);
	const sessionId = await activeTerminalSessionId(page);
	await expect(terminalRowIn(page, folder, sessionId)).toHaveCount(1);
	return sessionId;
}

const sessionsUnder = async (page: Page, folder: string): Promise<string[]> =>
	(
		await folderTerminals(page, folder).evaluateAll((rows) =>
			rows.map((row) => row.getAttribute('data-folder-terminal-session') ?? ''),
		)
	).sort();

/** Shell lines that wait for a file to exist, for no longer than 25 seconds. */
const waitForFile = (file: string) =>
	`n=0\nwhile [ ! -e '${file}' ] && [ "$n" -lt 500 ]; do sleep 0.05; n=$((n+1)); done\n`;

// @covers project-folders: Projects without Git
browserTest('a repository project shows General and a linked folder per worktree with its branch; a project with no repository shows only General', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-tree', ['alpha', 'beta']);
	const notes = await createWorkspace({
		name: 'lf-notes',
		seed: { files: { 'notes.txt': 'no repository here\n' } },
	});

	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(folderRow(mainWindow, 'beta')).toBeVisible();
	// General first, then one linked folder per worktree, and nothing else.
	await expect(folderNames(mainWindow)).toHaveCount(3);
	await expect(folderNames(mainWindow).first()).toHaveText('General');
	const branchOf = (folder: string) =>
		folderRow(mainWindow, folder).locator('.folders-tree__branch');
	await expect(branchOf('General')).toHaveText('main');
	// A linked folder is named by its branch and says it once: no branch
	// line of its own, and its directory is nowhere on the card.
	for (const linked of ['alpha', 'beta']) {
		await expect(branchOf(linked)).toHaveCount(0);
		await expect(folderRow(mainWindow, linked)).not.toContainText(
			`${linked}-tree`,
		);
	}
	// The project's first terminal is in General; a worktree nobody has
	// opened a terminal in says so.
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'alpha')).toHaveCount(0);
	await expect(newTerminalRow(mainWindow, 'alpha')).toBeVisible();

	await browserCommand('new-project');
	await chooseProjectStart(mainWindow);
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);
	await setProjectRoot(mainWindow, notes.rootDir);
	await openFileExplorer(mainWindow);
	await expect(fileItem(mainWindow, 'notes.txt')).toBeVisible();
	await expect(folderNames(mainWindow)).toHaveText(['General']);
	// No branch line, and nothing Git-shaped anywhere on the card.
	await expect(gitLines(mainWindow, 'General')).toHaveCount(0);
	await expect(
		changesPane(mainWindow).locator('.git-panel__message'),
	).toHaveText('This folder is not in a Git repository', { timeout: 6000 });
	// A listing has arrived by now, so the absence of a branch is not a wait.
	await expect(folderNames(mainWindow)).toHaveText(['General']);
	await expect(gitLines(mainWindow, 'General')).toHaveCount(0);
});

browserTest('selecting a linked folder shows its worktree in Files and Changes, General shows the project root, and the root never changes', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-select', ['alpha']);
	await writeFile(join(repo.root, 'only-in-main.txt'), 'main\n', 'utf8');
	await writeFile(
		join(repo.worktree('alpha'), 'only-in-alpha.txt'),
		'alpha\n',
		'utf8',
	);

	await setProjectRoot(mainWindow, repo.root);
	await openFileExplorer(mainWindow);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const root = await projectRootOnScreen(mainWindow);
	expect(root).toBe(repo.root);

	const changed = (name: string) =>
		changesPane(mainWindow)
			.locator('.git-panel__row')
			.filter({ hasText: name });

	// General: the project root's files and the root checkout's changes.
	await expect(
		filesPane(mainWindow).locator('.sidebar-pane__title'),
	).toHaveText('Files');
	await expect(fileItem(mainWindow, 'only-in-main.txt')).toBeVisible();
	await expect(fileItem(mainWindow, 'only-in-alpha.txt')).toHaveCount(0);
	await expect(
		changesPane(mainWindow).locator('.changes-pane__branch-name'),
	).toHaveText('main', { timeout: 6000 });
	await expect(changed('only-in-main.txt')).toBeVisible();
	await expect(changed('only-in-alpha.txt')).toHaveCount(0);

	// The linked folder: its worktree's files and its worktree's changes, and
	// the Files pane says whose they are.
	await selectFolder(mainWindow, 'alpha');
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect(
		filesPane(mainWindow).locator('.sidebar-pane__title'),
	).toHaveText('Files — alpha');
	await expect(fileItem(mainWindow, 'only-in-alpha.txt')).toBeVisible();
	await expect(fileItem(mainWindow, 'only-in-main.txt')).toHaveCount(0);
	await expect(
		changesPane(mainWindow).locator('.changes-pane__branch-name'),
	).toHaveText('alpha', { timeout: 6000 });
	await expect(changed('only-in-alpha.txt')).toBeVisible();
	await expect(changed('only-in-main.txt')).toHaveCount(0);
	expect(await projectRootOnScreen(mainWindow)).toBe(root);

	// And back again.
	await selectFolder(mainWindow, 'General');
	await expect(fileItem(mainWindow, 'only-in-main.txt')).toBeVisible();
	await expect(fileItem(mainWindow, 'only-in-alpha.txt')).toHaveCount(0);
	await expect(changed('only-in-main.txt')).toBeVisible();
	await expect(changed('only-in-alpha.txt')).toHaveCount(0);
	expect(await projectRootOnScreen(mainWindow)).toBe(root);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

browserTest('a terminal created while a linked folder is selected lands in that folder and starts in its worktree', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-launch', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await openFileExplorer(mainWindow);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);

	await selectFolder(mainWindow, 'alpha');
	const sessionId = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	expect(sessionId).not.toBe(generalSession);
	// It is in the linked folder and in no other.
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).toHaveCount(1);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expectTerminalIn(mainWindow, repo.worktree('alpha'), 'cwd');

	// A file the terminal writes there is a change of that folder only.
	await run(mainWindow, "printf 'made here\\n' > made-in-terminal.txt");
	const made = () =>
		changesPane(mainWindow)
			.locator('.git-panel__row')
			.filter({ hasText: 'made-in-terminal.txt' });
	await expect(made()).toBeVisible({ timeout: 10_000 });
	await selectFolder(mainWindow, 'General');
	await expect(
		changesPane(mainWindow).locator('.git-panel__message'),
	).toHaveText('No changes', { timeout: 6000 });
	await expect(made()).toHaveCount(0);
});

// @covers project-folders: A folder holds its own panel layout
browserTest('a terminal in an unselected folder keeps running, and switching folders closes no terminal', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-background', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const sessionId = await activeTerminalSessionId(mainWindow);

	// The first tick is seen here; the rest wait on a FIFO the test opens once
	// another folder is on screen, and the loop says when it has finished.
	const gateDir = await mkdtemp(join(tmpdir(), 'terminay-background-'));
	const gate = join(gateDir, 'gate');
	const finished = join(gateDir, 'finished');
	await execFileAsync('mkfifo', [gate]);
	await run(
		mainWindow,
		`printf 'tick-%s-of-6\\n' 1; cat '${gate}' >/dev/null; for n in 2 3 4 5 6; do printf 'tick-%s-of-6\\n' "$n"; done; : > '${finished}'`,
	);
	await expect(terminalOutput(mainWindow)).toContainText('tick-1-of-6');
	await expect(terminalOutput(mainWindow)).not.toContainText('tick-6-of-6');

	await selectFolder(mainWindow, 'alpha');
	await expect(placeholder(mainWindow)).toBeVisible();
	// The terminal is still a terminal of General, and is not on screen.
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeHidden();
	// The loop finishes with nobody looking. Opening the FIFO for writing waits
	// for the loop's `cat` to open it.
	await writeFile(gate, '\n');
	await expect.poll(() => existsSync(finished)).toBe(true);
	await rm(gateDir, { recursive: true, force: true });
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeHidden();

	await selectFolder(mainWindow, 'General');
	expect(await activeTerminalSessionId(mainWindow)).toBe(sessionId);
	// Already there on return: it was printed while the folder was not selected.
	await expect(terminalOutput(mainWindow)).toContainText('tick-6-of-6', {
		timeout: 1_500,
	});
	await expect(terminalOutput(mainWindow)).toContainText('tick-1-of-6');
	// The same shell, still answering.
	await run(mainWindow, "printf 'still-%s\\n' running");
	await expect(terminalOutput(mainWindow)).toContainText('still-running');
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
});

// @covers project-folders: A folder with no panels shows a placeholder
browserTest('closing the last panel leaves the project open with a placeholder whose New terminal creates one in that folder', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	const first = await activeTerminalSessionId(mainWindow);

	await browserCommand('close-active');

	await expect(placeholder(mainWindow)).toBeVisible();
	await expect(placeholder(mainWindow)).toContainText('General');
	await expect(placeholder(mainWindow)).toContainText(
		'No terminals are open in this folder.',
	);
	// The project is still open, with its tree and its sidebar toggle.
	await expect(mainWindow.locator('.project-tab')).toHaveCount(1);
	await expect(mainWindow.locator('.project-tab--active')).toHaveCount(1);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
	await expect(newTerminalRow(mainWindow, 'General')).toBeVisible();
	await openFileExplorer(mainWindow);

	await placeholder(mainWindow)
		.getByRole('button', { name: /New terminal/ })
		.click();

	await expect(placeholder(mainWindow)).toHaveCount(0);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	const second = await activeTerminalSessionId(mainWindow);
	expect(second).not.toBe(first);
	await expect(terminalRowIn(mainWindow, 'General', second)).toHaveCount(1);
	await run(mainWindow, "printf 'fresh-%s\\n' terminal");
	await expect(terminalOutput(mainWindow)).toContainText('fresh-terminal');
});

// @covers project-folders: Moving a panel between folders
browserTest('a terminal dragged into a new plain folder is still there after a reload, and its tab menu moves it back', { tag: BROWSER_WORKSPACE }, async ({
	mainWindow,
}) => {
	const sessionId = await activeTerminalSessionId(mainWindow);
	await run(mainWindow, "printf 'before-%s\\n' the-move");
	await expect(terminalOutput(mainWindow)).toContainText('before-the-move');

	await createPlainFolder(mainWindow, 'Servers');
	await expect(folderNames(mainWindow)).toHaveText(['General', 'Servers']);
	await expect(folderTerminals(mainWindow, 'Servers')).toHaveCount(0);
	await expect(newTerminalRow(mainWindow, 'Servers')).toBeVisible();

	await dragTerminalToFolder(mainWindow, sessionId, 'Servers');
	await expect(terminalRowIn(mainWindow, 'Servers', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
	// The device that asked for the move is shown the folder and the terminal.
	await expect(folderRow(mainWindow, 'Servers')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'plain',
	);
	expect(await activeTerminalSessionId(mainWindow)).toBe(sessionId);
	// The same terminal: its scrollback came with it and its shell answers.
	await expect(terminalOutput(mainWindow)).toContainText('before-the-move');
	await run(mainWindow, "printf 'after-%s\\n' the-move");
	await expect(terminalOutput(mainWindow)).toContainText('after-the-move');

	await mainWindow.reload();
	await expect(folderNames(mainWindow)).toHaveText(['General', 'Servers']);
	await expect(terminalRowIn(mainWindow, 'Servers', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
	// The folder this device had selected is still the one on screen.
	await expect(folderRow(mainWindow, 'Servers')).toHaveClass(
		/folders-tree__row--selected/,
	);
	expect(await activeTerminalSessionId(mainWindow)).toBe(sessionId);

	// The other way to move a panel: choose the folder from its tab's menu.
	await mainWindow
		.locator('.project-workspace--active .terminal-tab-content')
		.first()
		.click({ button: 'right' });
	await contextMenuItem(mainWindow, 'Move to folder').click();
	await mainWindow
		.locator('.context-menu__item')
		.filter({ hasText: /^General$/ })
		.click();
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'Servers')).toHaveCount(0);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	expect(await activeTerminalSessionId(mainWindow)).toBe(sessionId);
});

// @covers git-worktrees-and-quick-push: Worktrees panel actions
// @covers project-folders: Folder context menu
test('folder context menus offer what each kind of folder can do, and Open shell in folder starts in the worktree', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-menus', ['alpha']);
	const notes = await createWorkspace({ name: 'lf-menus-notes' });
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
	).toHaveText('main');
	await createPlainFolder(mainWindow, 'Servers');

	const menuOf = async (folder: string): Promise<string[]> => {
		await openFolderMenu(mainWindow, folder);
		const labels = await contextMenuLabels(mainWindow);
		await mainWindow.keyboard.press('Escape');
		await expect(mainWindow.locator('.context-menu')).toHaveCount(0);
		return labels;
	};

	// A linked folder has no name of its own to change.
	expect(await menuOf('alpha')).toEqual([
		'Commit & push with AI…',
		'Pull from origin',
		'Rename worktree…',
		'Copy path',
		'Copy relative path',
		'Open shell in folder',
		'Reveal in OS',
		'Delete worktree…',
	]);
	expect(await menuOf('General')).toEqual([
		'Commit & push with AI…',
		'Pull from origin',
		'Copy path',
		'Copy relative path',
		'Open shell in folder',
		'Reveal in OS',
	]);
	// A plain folder is the project root with no Git meaning of its own.
	expect(await menuOf('Servers')).toEqual([
		'Rename folder…',
		'Copy path',
		'Open shell in folder',
		'Reveal in OS',
		'Delete folder…',
	]);

	// Open shell in folder: a terminal in that folder, in its worktree.
	await expect(folderTerminals(mainWindow, 'alpha')).toHaveCount(0);
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Open shell in folder').click();
	await expect(folderTerminals(mainWindow, 'alpha')).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	const shellSession = await activeTerminalSessionId(mainWindow);
	await expect(terminalRowIn(mainWindow, 'alpha', shellSession)).toHaveCount(1);
	await expectTerminalIn(mainWindow, repo.worktree('alpha'), 'shell');

	// A project with no repository: General offers no Git action, and can
	// still be copied, opened, and shown in the file manager.
	await appHarness.sendAppCommand('new-project');
	await chooseProjectStart(mainWindow);
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);
	await setProjectRoot(mainWindow, notes.rootDir);
	await openFileExplorer(mainWindow);
	await expect(
		changesPane(mainWindow).locator('.git-panel__message'),
	).toHaveText('This folder is not in a Git repository', { timeout: 6000 });
	expect(await menuOf('General')).toEqual([
		'Copy path',
		'Open shell in folder',
		'Reveal in OS',
	]);
	await createPlainFolder(mainWindow, 'Scratch');
	expect(await menuOf('Scratch')).toEqual([
		'Rename folder…',
		'Copy path',
		'Open shell in folder',
		'Reveal in OS',
		'Delete folder…',
	]);
	// The host is asked to show the folder by its id, and does not refuse.
	// The host's file manager is stood in for, so each request is seen
	// arriving rather than waited for.
	await electronApp.evaluate(({ shell }) => {
		const revealed: string[] = [];
		(globalThis as { __terminayRevealed?: string[] }).__terminayRevealed =
			revealed;
		shell.showItemInFolder = (target: string) => {
			revealed.push(target);
		};
	});
	await openFolderMenu(mainWindow, 'General');
	await contextMenuItem(mainWindow, 'Reveal in OS').click();
	await openFolderMenu(mainWindow, 'Scratch');
	await contextMenuItem(mainWindow, 'Reveal in OS').click();
	await expect
		.poll(() =>
			electronApp.evaluate(
				() =>
					(globalThis as { __terminayRevealed?: string[] }).__terminayRevealed
						?.length ?? 0,
			),
		)
		.toBe(2);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: Deleting a folder that still holds panels
browserTest('deleting a plain folder that holds terminals asks once whether to move or close them', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	const generalSession = await activeTerminalSessionId(mainWindow);
	const fill = async (folder: string): Promise<string[]> => {
		await createPlainFolder(mainWindow, folder);
		await selectFolder(mainWindow, folder);
		const first = await newTerminalHere(
			mainWindow,
			browserCommand,
			folder,
		);
		const second = await newTerminalHere(
			mainWindow,
			browserCommand,
			folder,
		);
		return [first, second].sort();
	};
	const askToDelete = async (folder: string): Promise<void> => {
		await openFolderMenu(mainWindow, folder);
		await contextMenuItem(mainWindow, 'Delete folder…').click();
		await expect(deleteDialog(mainWindow)).toBeVisible();
		await expect(
			mainWindow.getByRole('alertdialog', { name: `Delete ${folder}?` }),
		).toBeVisible();
		await expect(closeTerminalsSwitch(mainWindow)).toHaveAccessibleName(
			'Close all 2 terminals too',
		);
	};

	const moved = await fill('Movers');
	const closed = await fill('Closers');
	await expect(folderNames(mainWindow)).toHaveText([
		'General',
		'Movers',
		'Closers',
	]);

	// Cancel: nothing has changed.
	await askToDelete('Movers');
	await deleteDialog(mainWindow)
		.getByRole('button', { name: 'Cancel' })
		.click();
	await expect(deleteDialog(mainWindow)).toHaveCount(0);
	await expect(folderNames(mainWindow)).toHaveText([
		'General',
		'Movers',
		'Closers',
	]);
	expect(await sessionsUnder(mainWindow, 'Movers')).toEqual(moved);
	expect(await sessionsUnder(mainWindow, 'General')).toEqual([generalSession]);

	// Left off, Close terminals too moves both terminals to General, still
	// running, and the folder is gone.
	await askToDelete('Movers');
	await expect(closeTerminalsSwitch(mainWindow)).toHaveAttribute('aria-checked', 'false');
	await confirmDelete(mainWindow);
	await expect(folderRow(mainWindow, 'Movers')).toHaveCount(0);
	await expect(folderNames(mainWindow)).toHaveText(['General', 'Closers']);
	await expect
		.poll(() => sessionsUnder(mainWindow, 'General'))
		.toEqual([generalSession, ...moved].sort());
	for (const sessionId of moved) {
		await terminalRowOf(mainWindow, sessionId).click();
		await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
		await typeInVisibleTerminal(
			mainWindow,
			"printf 'moved-%s\\n' alive\n",
			sessionId,
		);
		await expect(
			terminalPanelForSession(mainWindow, sessionId).locator('.xterm-rows'),
		).toContainText('moved-alive');
	}

	// Turned on: both terminals are closed and the folder is gone.
	await askToDelete('Closers');
	await confirmDelete(mainWindow, { close: true });
	await expect(folderRow(mainWindow, 'Closers')).toHaveCount(0);
	await expect(folderNames(mainWindow)).toHaveText(['General']);
	for (const sessionId of closed) {
		await expect(terminalRowOf(mainWindow, sessionId)).toHaveCount(0);
		await expect(terminalPanelForSession(mainWindow, sessionId)).toHaveCount(0);
	}
	expect(await sessionsUnder(mainWindow, 'General')).toEqual(
		[generalSession, ...moved].sort(),
	);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers git-worktrees-and-quick-push: Destructive removal confirmation and serialization
// @covers project-folders: Deleting a folder that still holds panels
test('deleting a worktree whose folder holds a terminal asks one question and nothing more', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-delete-worktree', [
		'alpha',
	]);
	const dialogs = await appHarness.dialogs();
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await selectFolder(mainWindow, 'alpha');
	const sessionId = await newTerminalHere(
		mainWindow,
		appHarness.sendAppCommand,
		'alpha',
	);
	// Leave the worktree directory, so nothing but the question is in the way.
	await run(mainWindow, `cd "${repo.root}"`);

	// Cancel the question: nothing changes and nothing else is asked.
	await dialogs.clearCalls();
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	await expect(deleteDialog(mainWindow)).toBeVisible();
	await expect(
		mainWindow.getByRole('alertdialog', { name: 'Delete alpha?' }),
	).toBeVisible();
	await expect(deleteDialog(mainWindow)).toContainText(repo.worktree('alpha'));
	await expect(deleteDialog(mainWindow)).toContainText(
		'Permanently deletes this folder, with any uncommitted, untracked and unmerged changes.',
	);
	await expect(closeTerminalsSwitch(mainWindow)).toHaveAccessibleName(
		'Close its terminal too',
	);
	await expect(closeTerminalsSwitch(mainWindow)).toHaveAttribute('aria-checked', 'false');
	// Says it once: no question in a sentence, and nothing under the switch.
	await expect(deleteDialog(mainWindow)).not.toContainText('What should happen');
	await expect(deleteDialog(mainWindow).locator('.tds-row-detail')).toHaveCount(0);
	await deleteDialog(mainWindow)
		.getByRole('button', { name: 'Cancel' })
		.click();
	await expect(deleteDialog(mainWindow)).toHaveCount(0);
	expect(
		(await dialogs.getCalls()).filter((call) => call.kind === 'confirm'),
	).toHaveLength(0);
	await expect(terminalRowIn(mainWindow, 'alpha', sessionId)).toHaveCount(1);
	expect(await git(repo.root, 'worktree', 'list', '--porcelain')).toContain(
		repo.worktree('alpha'),
	);

	// Move the terminal and Delete: the terminal is in General and the
	// worktree and its folder are gone, with no other question asked.
	await dialogs.clearCalls();
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	await confirmDelete(mainWindow);
	await expect(folderRow(mainWindow, 'alpha')).toHaveCount(0, {
		timeout: 10_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	expect(
		(await dialogs.getCalls()).filter((call) => call.kind === 'confirm'),
	).toHaveLength(0);
	expect(await git(repo.root, 'worktree', 'list', '--porcelain')).not.toContain(
		repo.worktree('alpha'),
	);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

/**
 * The terminal in front of the folder on screen, with keyboard focus: the
 * presented panel is this session's and its xterm input is the active element.
 */
async function expectInFrontWithFocus(
	page: Page,
	folder: string,
	sessionId: string,
): Promise<void> {
	await expect(folderRow(page, folder)).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect.poll(() => activeTerminalSessionId(page)).toBe(sessionId);
	await expect(terminalRowIn(page, folder, sessionId)).toHaveClass(
		/folders-tree__row--active/,
	);
	await expect(
		terminalPanelForSession(page, sessionId).locator('.xterm-helper-textarea'),
	).toBeFocused();
}

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('deleting the worktree on screen moves its terminals to General and keeps the one in front focused', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const repo = await repository(createWorkspace, 'lf-delete-keeps-focus', [
		'alpha',
	]);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'alpha');
	const focused = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	await run(mainWindow, `cd "${repo.root}"`);
	const behind = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	await run(mainWindow, `cd "${repo.root}"`);
	// The first terminal goes back in front; the second is behind it.
	await terminalRowOf(mainWindow, focused).click();
	await expect.poll(() => activeTerminalSessionId(mainWindow)).toBe(focused);
	await terminalPanelForSession(mainWindow, focused)
		.locator('.xterm-helper-textarea')
		.focus();

	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	await confirmDelete(mainWindow);
	await expect(folderRow(mainWindow, 'alpha')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', focused)).toHaveCount(1);
	await expect(terminalRowIn(mainWindow, 'General', behind)).toHaveCount(1);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).toHaveCount(1);

	// The terminal that was in front still is, and still takes the keys; the
	// one behind it and General's own terminal took nothing.
	await expectInFrontWithFocus(mainWindow, 'General', focused);
	await expect(terminalRowIn(mainWindow, 'General', behind)).not.toHaveClass(
		/folders-tree__row--active/,
	);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).not.toHaveClass(/folders-tree__row--active/);
	await reviewImage(mainWindow, testInfo, 'worktree-deleted-focus-kept');
	await mainWindow.keyboard.type("printf 'still-%s\\n' focused\n");
	await expect(
		terminalPanelForSession(mainWindow, focused).locator('.xterm-rows'),
	).toContainText('still-focused');
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('a worktree on screen removed outside Terminay keeps its terminal in front and focused in General', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-outside-keeps-focus', [
		'beta',
	]);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'beta')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'beta');
	const focused = await newTerminalHere(
		mainWindow,
		browserCommand,
		'beta',
	);
	await run(mainWindow, 'cd /');
	await terminalPanelForSession(mainWindow, focused)
		.locator('.xterm-helper-textarea')
		.focus();

	await git(repo.root, 'worktree', 'remove', '--force', repo.worktree('beta'));

	await expect(folderRow(mainWindow, 'beta')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', focused)).toHaveCount(1);
	await expectInFrontWithFocus(mainWindow, 'General', focused);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).not.toHaveClass(/folders-tree__row--active/);
});

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('deleting the plain folder on screen keeps its terminal in front and focused in General', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	const generalSession = await activeTerminalSessionId(mainWindow);
	await createPlainFolder(mainWindow, 'Desk');
	await selectFolder(mainWindow, 'Desk');
	const focused = await newTerminalHere(
		mainWindow,
		browserCommand,
		'Desk',
	);
	await terminalPanelForSession(mainWindow, focused)
		.locator('.xterm-helper-textarea')
		.focus();

	await openFolderMenu(mainWindow, 'Desk');
	await contextMenuItem(mainWindow, 'Delete folder…').click();
	await confirmDelete(mainWindow);
	await expect(folderRow(mainWindow, 'Desk')).toHaveCount(0, {
		timeout: 10_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', focused)).toHaveCount(1);
	await expectInFrontWithFocus(mainWindow, 'General', focused);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).not.toHaveClass(/folders-tree__row--active/);
});

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('a worktree removed while General is on screen leaves General\'s tab in front', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-general-keeps-front', [
		'gamma',
	]);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'gamma')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'gamma');
	const moved = await newTerminalHere(
		mainWindow,
		browserCommand,
		'gamma',
	);
	await run(mainWindow, 'cd /');
	await selectFolder(mainWindow, 'General');
	await expect
		.poll(() => activeTerminalSessionId(mainWindow))
		.toBe(generalSession);

	await git(repo.root, 'worktree', 'remove', '--force', repo.worktree('gamma'));

	await expect(folderRow(mainWindow, 'gamma')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', moved)).toHaveCount(1);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	expect(await activeTerminalSessionId(mainWindow)).toBe(generalSession);
	await expect(terminalRowIn(mainWindow, 'General', moved)).not.toHaveClass(
		/folders-tree__row--active/,
	);
});

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('a worktree on screen with a file tab in front lets no moved terminal take the front', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-file-in-front', ['delta']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'delta')).toBeVisible({ timeout: 10_000 });
	await selectFolder(mainWindow, 'delta');
	const moved = await newTerminalHere(
		mainWindow,
		browserCommand,
		'delta',
	);
	await openFileExplorer(mainWindow);
	await fileItem(mainWindow, 'README.md').dblclick();
	await expect(terminalRowIn(mainWindow, 'delta', moved)).not.toHaveClass(
		/folders-tree__row--active/,
	);

	await git(repo.root, 'worktree', 'remove', '--force', repo.worktree('delta'));

	await expect(folderRow(mainWindow, 'delta')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(terminalRowIn(mainWindow, 'General', moved)).toHaveCount(1);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	expect(await activeTerminalSessionId(mainWindow)).not.toBe(moved);
	await expect(terminalRowIn(mainWindow, 'General', moved)).not.toHaveClass(
		/folders-tree__row--active/,
	);
});

// @covers project-folders: The terminal in front follows its deleted folder
browserTest('a worktree removed in a project behind follows its terminal there without taking the screen or the keys', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-project-behind', [
		'epsilon',
	]);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'epsilon')).toBeVisible({
		timeout: 10_000,
	});
	await selectFolder(mainWindow, 'epsilon');
	const moved = await newTerminalHere(
		mainWindow,
		browserCommand,
		'epsilon',
	);

	await browserCommand('new-project');
	await chooseProjectStart(mainWindow);
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);
	const onScreen = await activeTerminalSessionId(mainWindow);
	expect(onScreen).not.toBe(moved);
	await expect(
		mainWindow.locator('.project-workspace--active .xterm-helper-textarea'),
	).toBeFocused();

	await git(
		repo.root,
		'worktree',
		'remove',
		'--force',
		repo.worktree('epsilon'),
	);
	// The project behind has no tree on screen to watch; give the removal
	// time to arrive and be followed there before looking at what moved.
	await mainWindow.waitForTimeout(5_000);

	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);
	expect(await activeTerminalSessionId(mainWindow)).toBe(onScreen);
	await expect(
		mainWindow.locator('.project-workspace--active .xterm-helper-textarea'),
	).toBeFocused();

	await mainWindow.locator('.project-tab:not(.project-tab--active)').click();
	await expect(folderRow(mainWindow, 'epsilon')).toHaveCount(0);
	await expectInFrontWithFocus(mainWindow, 'General', moved);
});

// @covers project-folders: The delete question says each thing once
test('closing a busy terminal while deleting its worktree is said once, in the dialog', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-delete-busy-worktree', [
		'alpha',
	]);
	const dialogs = await appHarness.dialogs();
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await selectFolder(mainWindow, 'alpha');
	const sessionId = await newTerminalHere(
		mainWindow,
		appHarness.sendAppCommand,
		'alpha',
	);
	// The terminal leaves the worktree and runs something that keeps it busy.
	await run(
		mainWindow,
		`cd "${repo.root}"; printf 'busy-%s\\n' started; sleep 600`,
	);
	await expect(terminalOutput(mainWindow)).toContainText('busy-started');
	await waitUntilBusy(electronApp, mainWindow);

	await dialogs.clearCalls();
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	await expect(deleteDialog(mainWindow)).toBeVisible();
	await chooseClose(mainWindow);
	await expect(deleteDialog(mainWindow)).toContainText(
		'1 terminal has a process running. Closing stops it.',
	);
	await confirmDelete(mainWindow);

	await expect(folderRow(mainWindow, 'alpha')).toHaveCount(0, {
		timeout: 10_000,
	});
	await expect(terminalRowOf(mainWindow, sessionId)).toHaveCount(0);
	expect(
		(await dialogs.getCalls()).filter((call) => call.kind === 'confirm'),
	).toHaveLength(0);
	expect(await git(repo.root, 'worktree', 'list', '--porcelain')).not.toContain(
		repo.worktree('alpha'),
	);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: A linked folder being deleted shows it on its title line
test('a worktree being deleted shows a trash icon in place of its branch icon until it is gone', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const repo = await repository(createWorkspace, 'lf-deleting-card', [
		'alpha',
		'beta',
	]);
	const dialogs = await appHarness.dialogs();
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(folderRow(mainWindow, 'beta')).toBeVisible();
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__activity'),
	).toHaveCount(0);
	// To a tenth of a pixel: a card's subpixel position moves the last digits.
	const headerHeight = await folderRow(mainWindow, 'alpha').evaluate((row) =>
		row.getBoundingClientRect().height.toFixed(1),
	);

	// A small worktree is removed faster than a look at the card can be timed,
	// so every card that shows it is being deleted is written down as it does.
	await mainWindow.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { __deletingCards: string[] }).__deletingCards = seen;
		const record = () => {
			if (document.querySelector('.folders-tree__deleting') !== null)
				seen.push('busy line');
			for (const icon of document.querySelectorAll(
				'.folders-tree__activity--deleting',
			)) {
				const row = icon.closest('.folders-tree__row--folder');
				const title = icon.closest('.folders-tree__title');
				const name = row?.querySelector('.folders-tree__name')?.textContent;
				const card = icon.closest('.folders-tree__folder');
				const opacity = card === null ? '' : getComputedStyle(card).opacity;
				const branchIcon = title?.querySelector('.folders-tree__icon') !== null;
				seen.push(
					`${name}|${icon.getAttribute('title')}|${icon.textContent}|${row?.getAttribute('aria-busy')}|${opacity}|${branchIcon}|${row?.getBoundingClientRect().height.toFixed(1)}`,
				);
			}
		};
		new MutationObserver(record).observe(document.body, {
			childList: true,
			subtree: true,
		});
	});

	// A worktree with no panels is asked about once, with no choice to make.
	await dialogs.clearCalls();
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Delete worktree…').click();
	await expect(deleteDialog(mainWindow)).toBeVisible();
	await expect(closeTerminalsSwitch(mainWindow)).toHaveCount(0);
	// Git checks the worktree is clean before removing it; a monitor hook that
	// does not answer until it is told to holds the removal to be looked at.
	const slowMonitor = join(repo.root, '..', 'slow-fsmonitor.sh');
	const answer = join(repo.root, '..', 'fsmonitor-may-answer');
	await writeFile(slowMonitor, `#!/bin/sh\n${waitForFile(answer)}exit 1\n`, {
		mode: 0o755,
	});
	await git(repo.root, 'config', 'extensions.worktreeConfig', 'true');
	await git(
		repo.worktree('alpha'),
		'config',
		'--worktree',
		'core.fsmonitor',
		slowMonitor,
	);
	await confirmDelete(mainWindow);
	await expect(
		folderRow(mainWindow, 'alpha').locator('.folders-tree__activity--deleting'),
	).toBeVisible();
	await reviewImage(foldersColumn(mainWindow), testInfo, '04-linked-deleting');
	await writeFile(answer, '');
	await expect(folderRow(mainWindow, 'alpha')).toHaveCount(0, {
		timeout: 20_000,
	});
	expect(
		(await dialogs.getCalls()).filter((call) => call.kind === 'confirm'),
	).toHaveLength(0);

	const seen = await mainWindow.evaluate(
		() => (window as unknown as { __deletingCards: string[] }).__deletingCards,
	);
	// Only the worktree that was deleted showed it, labelled, in place of its
	// branch icon, with its whole card dimmed and its header no taller; no
	// line was added beneath its label, and nothing shows it now.
	expect(new Set(seen)).toEqual(
		new Set([
			`alpha|Deleting worktree…|Deleting worktree…|true|0.4|false|${headerHeight}`,
		]),
	);
	await expect(folderGroup(mainWindow, 'beta')).toHaveCSS('opacity', '1');
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__activity'),
	).toHaveCount(0);
	await expect(folderRow(mainWindow, 'beta')).toBeVisible();
	expect(await git(repo.root, 'worktree', 'list', '--porcelain')).not.toContain(
		repo.worktree('alpha'),
	);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: A folder being pulled shows it on its title line
browserTest('a folder being pulled shows a pull icon in place of its branch icon until the pull settles', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-pulling-card', [
		'alpha',
		'beta',
	]);
	// A bare origin the worktree tracks, so the pull has somewhere to go.
	const origin = join(repo.root, '..', 'origin.git');
	await git(repo.root, 'init', '--bare', origin);
	await git(repo.root, 'remote', 'add', 'origin', origin);
	await git(repo.worktree('alpha'), 'push', '-u', 'origin', 'alpha');
	// Unpushed work gives the card a facts line that must stay put.
	await writeFile(join(repo.worktree('alpha'), 'notes.md'), 'draft\n', 'utf8');
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(folderRow(mainWindow, 'beta')).toBeVisible();
	await expect(
		folderRow(mainWindow, 'alpha').locator('.folders-tree__facts'),
	).toBeVisible({ timeout: 10_000 });
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__activity'),
	).toHaveCount(0);
	// To a tenth of a pixel: a card's subpixel position moves the last digits.
	const headerHeight = await folderRow(mainWindow, 'alpha').evaluate((row) =>
		row.getBoundingClientRect().height.toFixed(1),
	);

	// A local pull settles faster than a look at the card can be timed, so
	// every card that shows it is pulling is written down as it does.
	await mainWindow.evaluate(() => {
		const seen: string[] = [];
		(window as unknown as { __pullingCards: string[] }).__pullingCards = seen;
		const record = () => {
			if (document.querySelector('.folders-tree__pulling') !== null)
				seen.push('busy line');
			for (const icon of document.querySelectorAll(
				'.folders-tree__activity--pulling',
			)) {
				const row = icon.closest('.folders-tree__row--folder');
				const name = row?.querySelector('.folders-tree__name')?.textContent;
				const card = icon.closest('.folders-tree__folder');
				const opacity = card === null ? '' : getComputedStyle(card).opacity;
				const facts = row?.querySelector('.folders-tree__facts') !== null;
				seen.push(
					`${name}|${icon.getAttribute('title')}|${row?.getAttribute('aria-busy')}|${opacity}|${facts}|${row?.getBoundingClientRect().height.toFixed(1)}`,
				);
			}
		};
		new MutationObserver(record).observe(document.body, {
			childList: true,
			subtree: true,
		});
	});

	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Pull from origin').click();
	await expect
		.poll(() =>
			mainWindow.evaluate(
				() =>
					(window as unknown as { __pullingCards: string[] }).__pullingCards
						.length,
			),
		)
		.toBeGreaterThan(0);
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__activity'),
	).toHaveCount(0, { timeout: 10_000 });

	const seen = await mainWindow.evaluate(
		() => (window as unknown as { __pullingCards: string[] }).__pullingCards,
	);
	// Only the folder that was pulled showed it: labelled, busy, undimmed,
	// with its facts line kept and its header no taller.
	expect(new Set(seen)).toEqual(
		new Set([`alpha|Pulling from origin…|true|1|true|${headerHeight}`]),
	);
	await expect(
		folderRow(mainWindow, 'alpha').locator('.folders-tree__icon'),
	).toBeVisible();
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

browserTest('pulling General moves nothing in the tree, and its icon is still under reduced motion', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const repo = await repository(createWorkspace, 'lf-pulling-general', [
		'alpha',
	]);
	// An origin that answers only when told to, so the pull is held to be
	// looked at and photographed: an "ssh" transport whose command
	// waits, then runs the requested Git service on the local bare repository.
	const origin = join(repo.root, '..', 'origin.git');
	await git(repo.root, 'init', '--bare', origin);
	await git(repo.root, 'remote', 'add', 'origin', origin);
	await git(repo.root, 'push', '-u', 'origin', 'main');
	await git(repo.worktree('alpha'), 'push', '-u', 'origin', 'alpha');
	const slowSsh = join(repo.root, '..', 'slow-ssh.sh');
	const answer = join(repo.root, '..', 'origin-may-answer');
	await writeFile(
		slowSsh,
		`#!/bin/sh\nfor last; do :; done\n${waitForFile(answer)}exec sh -c "$last"\n`,
		{ mode: 0o755 },
	);
	await git(repo.root, 'config', 'core.sshCommand', slowSsh);
	await git(repo.root, 'config', 'ssh.variant', 'simple');
	await git(
		repo.root,
		'remote',
		'set-url',
		'origin',
		`ssh://localhost${origin}`,
	);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
	).toBeVisible({ timeout: 10_000 });

	const place = () =>
		mainWindow.evaluate(() => {
			const rows = [
				...document.querySelectorAll(
					'.project-workspace--active .folders-tree__row--folder',
				),
			];
			return rows.map((row) => {
				const box = row.getBoundingClientRect();
				return `${row.querySelector('.folders-tree__name')?.textContent}@${box.top}+${box.height}`;
			});
		});
	// The rows animate in as the folders load. Wait for the cards' layout
	// transforms to clear and compare positions on distinct frames (run 33027).
	let before = await place();
	await expect
		.poll(async () => {
			await nextAnimationFrame(mainWindow);
			const moving = await foldersColumn(mainWindow)
				.locator('.folders-tree__folder')
				.evaluateAll((cards) => cards.some((card) => getComputedStyle(card).transform !== 'none'));
			if (moving) return false;
			const now = await place();
			const settled = JSON.stringify(now) === JSON.stringify(before);
			before = now;
			return settled;
		})
		.toBe(true);
	const shot = (name: string) => reviewImage(foldersColumn(mainWindow), testInfo, name);
	await shot('01-general-idle');

	await openFolderMenu(mainWindow, 'General');
	await contextMenuItem(mainWindow, 'Pull from origin').click();
	const icon = folderRow(mainWindow, 'General').locator(
		'.folders-tree__activity--pulling',
	);
	await expect(icon).toBeVisible();
	await expect(icon).toHaveAttribute('title', 'Pulling from origin…');
	await expect(icon).toHaveAttribute('role', 'status');
	await expect(folderRow(mainWindow, 'General')).toHaveAttribute(
		'aria-busy',
		'true',
	);
	// The folder icon has given way to it, and no line has been added.
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__icon'),
	).toHaveCount(0);
	expect(await place()).toEqual(before);
	// It moves, unless the device asks it not to.
	const animation = () =>
		icon
			.locator('.folders-tree__activity-icon')
			.evaluate((svg) => getComputedStyle(svg).animationName);
	expect(await animation()).toBe('folders-tree-activity-pull');
	await shot('02-general-pulling');
	await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
	expect(await animation()).toBe('none');
	await mainWindow.emulateMedia({ reducedMotion: 'no-preference' });

	await writeFile(answer, '');
	await expect(icon).toHaveCount(0, { timeout: 20_000 });
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__icon'),
	).toBeVisible();
	expect(await place()).toEqual(before);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);

	// A linked folder being pulled, photographed beside General at rest.
	await rm(answer);
	await openFolderMenu(mainWindow, 'alpha');
	await contextMenuItem(mainWindow, 'Pull from origin').click();
	const alphaIcon = folderRow(mainWindow, 'alpha').locator(
		'.folders-tree__activity--pulling',
	);
	await expect(alphaIcon).toBeVisible();
	await shot('03-linked-pulling');

	// The activity icon says what it is itself: moving onto it closes the
	// details tooltip that resting on the label opened, and cancels one that
	// was still pending.
	const alphaLabel = folderRow(mainWindow, 'alpha').locator(
		'.folders-tree__text > .folders-tree__name',
	);
	await holdRendererClock(mainWindow);
	try {
		await alphaLabel.hover();
		await advanceRendererClock(mainWindow, 1_500);
		await expect(detailsTooltip(mainWindow)).toBeVisible({ timeout: 3_000 });
		await alphaIcon.hover();
		await expect(detailsTooltip(mainWindow)).toHaveCount(0);
		await alphaLabel.hover();
		await advanceRendererClock(mainWindow, 300);
		await expect(detailsTooltip(mainWindow)).toHaveCount(0);
		await alphaIcon.hover();
		await advanceRendererClock(mainWindow, 1_500);
		await expect(detailsTooltip(mainWindow)).toHaveCount(0);
	} finally {
		await releaseRendererClock(mainWindow);
	}
	await expect(alphaIcon).toHaveAttribute('title', 'Pulling from origin…');
	await writeFile(answer, '');
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__activity'),
	).toHaveCount(0, { timeout: 20_000 });
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: A terminal that creates a worktree moves into its folder
test('a terminal that runs git worktree add is moved into the new folder with nothing announced, stays in General once dragged back, and is offered the move when the setting is off', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-capture');
	await setProjectRoot(mainWindow, repo.root);
	// The project has settled on its repository before anything is created,
	// so the worktree below is one that appeared, not one that was found.
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
	).toHaveText('main', { timeout: 10_000 });
	await expect(folderNames(mainWindow)).toHaveText(['General']);
	const sessionId = await activeTerminalSessionId(mainWindow);
	await run(mainWindow, `cd "${repo.root}"`);

	// Typed at the prompt: the terminal's own Git tells the server who ran it.
	await run(mainWindow, 'git worktree add ../cap-one -b cap-one');

	await expect(folderRow(mainWindow, 'cap-one')).toBeVisible({
		timeout: 15_000,
	});
	await expect(terminalRowIn(mainWindow, 'cap-one', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
	// The window is still showing that terminal, now in its new folder.
	await expect(folderRow(mainWindow, 'cap-one')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
	expect(await activeTerminalSessionId(mainWindow)).toBe(sessionId);
	// The tree is what shows the move. Nothing announces it.
	await expect(movedAnnouncement(mainWindow)).toHaveCount(0);

	// Dragged back onto General, it is in General, and it stays there: the
	// terminal goes on running Git and is not moved again.
	await dragTerminalToFolder(mainWindow, sessionId, 'General');
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'cap-one')).toHaveCount(0);
	await expect(newTerminalRow(mainWindow, 'cap-one')).toBeVisible();
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
	await run(mainWindow, "git status --short && printf 'still-%s\\n' here");
	await expect(terminalOutput(mainWindow)).toContainText('still-here');
	// The drag and the command both came back after the move was shown: an
	// announcement of it would be on screen by now. It is still in General;
	// that it stays there through later worktree changes is read once the
	// next worktree's folder has appeared, below.
	await expect(movedAnnouncement(mainWindow)).toHaveCount(0);
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'cap-one')).toHaveCount(0);

	// With the setting off the folder still appears, and offers the move.
	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'shell-lifecycle',
	});
	const toggle = settingsSwitch(settings, 'Move terminals into new worktree folders');
	await expect(toggle).toBeChecked();
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	// The change is saved before the window goes.
	await expect(settings.locator('.settings-status')).toHaveText('Saved');
	await settings.close();

	await terminalRowOf(mainWindow, sessionId).click();
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
	await run(mainWindow, 'git worktree add ../cap-two -b cap-two');

	const offered = folderGroup(mainWindow, 'cap-two');
	await expect(offered).toBeVisible({ timeout: 15_000 });
	await expect(offered.locator('.folders-tree__offer')).toContainText(
		'created this worktree',
	);
	await expect(offered.getByRole('button', { name: 'Not now' })).toBeVisible();
	// Nothing moved: the terminal is in General, tagged with what it created.
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'cap-two')).toHaveCount(0);
	await expect(
		terminalRowOf(mainWindow, sessionId).locator('.folders-tree__tag'),
	).toHaveText('cap-two');
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(movedAnnouncement(mainWindow)).toHaveCount(0);

	await offered.getByRole('button', { name: 'Move it here' }).click();
	await expect(terminalRowIn(mainWindow, 'cap-two', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
	await expect(offered.locator('.folders-tree__offer')).toHaveCount(0);
});

// @covers project-folders: A tab can opt out of moving to a worktree it creates
browserTest('a tab set not to move stays where it is when it creates a worktree, and moves again once set back', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-stay');
	await setProjectRoot(mainWindow, repo.root);
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
	).toHaveText('main', { timeout: 10_000 });
	const sessionId = await activeTerminalSessionId(mainWindow);
	await run(mainWindow, `cd "${repo.root}"`);

	const movesSwitch = settingsSwitch(
		mainWindow,
		'Move tab to worktree it creates',
	);
	// On until someone says otherwise, and Cancel says nothing.
	await openTerminalEditWindow(mainWindow);
	await expect(movesSwitch).toBeChecked();
	await movesSwitch.click();
	await expect(movesSwitch).not.toBeChecked();
	await cancelEditWindow(mainWindow);
	await openTerminalEditWindow(mainWindow);
	await expect(movesSwitch).toBeChecked();
	await movesSwitch.click();
	await submitEditWindow(mainWindow);
	// Opened again at once, the editor shows what was just saved, so the save
	// has reached the server before anything below depends on it.
	await openTerminalEditWindow(mainWindow);
	await expect(movesSwitch).not.toBeChecked();
	await cancelEditWindow(mainWindow);

	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
	await run(mainWindow, 'git worktree add ../stay-one -b stay-one');
	await expect(folderRow(mainWindow, 'stay-one')).toBeVisible({
		timeout: 15_000,
	});
	// The tag says the server knows whose worktree it is, and so has decided.
	await expect(
		terminalRowOf(mainWindow, sessionId).locator('.folders-tree__tag'),
	).toHaveText('stay-one');
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'stay-one')).toHaveCount(0);
	await expect(
		folderGroup(mainWindow, 'stay-one').locator('.folders-tree__offer'),
	).toHaveCount(0);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);

	// The choice is the server's: a reload reads it back.
	await mainWindow.reload();
	await expect(terminalPanelForSession(mainWindow, sessionId)).toBeVisible();
	await openTerminalEditWindow(mainWindow);
	await expect(movesSwitch).not.toBeChecked();
	await movesSwitch.click();
	await submitEditWindow(mainWindow);
	await openTerminalEditWindow(mainWindow);
	await expect(movesSwitch).toBeChecked();
	await cancelEditWindow(mainWindow);
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);

	await run(mainWindow, 'git worktree add ../stay-two -b stay-two');
	await expect(terminalRowIn(mainWindow, 'stay-two', sessionId)).toHaveCount(
		1,
		{ timeout: 15_000 },
	);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(0);
});

// @covers project-folders: Every worktree has a folder
browserTest('a worktree added outside the app gets an empty folder, and removing it outside moves its terminal to General still running', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-outside');
	await setProjectRoot(mainWindow, repo.root);
	await expect(
		folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
	).toHaveText('main', { timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);

	// Git run by the test process: no terminal of the project created this.
	await git(
		repo.root,
		'worktree',
		'add',
		'-b',
		'feat/outside',
		repo.worktree('outside'),
	);

	await expect(folderRow(mainWindow, 'feat/outside')).toBeVisible({
		timeout: 15_000,
	});
	await expect(folderTerminals(mainWindow, 'feat/outside')).toHaveCount(0);
	await expect(newTerminalRow(mainWindow, 'feat/outside')).toBeVisible();
	// No terminal moved, nothing is offered, and nothing is announced.
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).toHaveCount(1);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(
		folderGroup(mainWindow, 'feat/outside').locator('.folders-tree__offer'),
	).toHaveCount(0);
	await expect(movedAnnouncement(mainWindow)).toHaveCount(0);

	// A terminal in the worktree's folder, with something still to say.
	await selectFolder(mainWindow, 'feat/outside');
	const sessionId = await newTerminalHere(
		mainWindow,
		browserCommand,
		'feat/outside',
	);
	// The server made this terminal after it had taken in the new worktree:
	// had it moved General's terminal there, the folder would hold two.
	await expect(folderTerminals(mainWindow, 'feat/outside')).toHaveCount(1);
	await expect(
		terminalRowIn(mainWindow, 'General', generalSession),
	).toHaveCount(1);
	await run(mainWindow, "cd / && printf 'before-%s\\n' removal");
	await expect(terminalOutput(mainWindow)).toContainText('before-removal');

	await git(
		repo.root,
		'worktree',
		'remove',
		'--force',
		repo.worktree('outside'),
	);

	await expect(folderRow(mainWindow, 'feat/outside')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(folderNames(mainWindow)).toHaveText(['General']);
	await expect(terminalRowIn(mainWindow, 'General', sessionId)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(2);
	// The same terminal, still running: its scrollback is there and it answers.
	await terminalRowOf(mainWindow, sessionId).click();
	const moved = terminalPanelForSession(mainWindow, sessionId);
	await expect(moved).toBeVisible();
	await expect(moved.locator('.xterm-rows')).toContainText('before-removal');
	await typeInVisibleTerminal(
		mainWindow,
		"printf 'after-%s\\n' removal\n",
		sessionId,
	);
	await expect(moved.locator('.xterm-rows')).toContainText('after-removal');
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

browserTest('the Folders tree and the sidebar hide independently, and each choice survives a reload', { tag: BROWSER_WORKSPACE }, async ({
	mainWindow,
}) => {
	const column = () => foldersColumn(mainWindow);
	const sidebar = () =>
		mainWindow.locator('.project-workspace--active .file-explorer-sidebar');
	const toggleFolders = mainWindow.getByLabel('Toggle folders');
	const toggleSidebar = mainWindow.getByLabel('Toggle file explorer');

	// A device with no preference shows the Folders tree.
	await expect(column()).toBeVisible();
	const sidebarWasOpen = await sidebar().isVisible();
	if (sidebarWasOpen) await toggleSidebar.click();
	await expect(sidebar()).toHaveCount(0);

	// Hide the tree: the sidebar is not affected.
	await toggleFolders.click();
	await expect(column()).toHaveCount(0);
	await expect(sidebar()).toHaveCount(0);
	// Show the sidebar: the tree stays hidden.
	await toggleSidebar.click();
	await expect(sidebar()).toBeVisible();
	await expect(column()).toHaveCount(0);
	// The sidebar is on the trailing side of the panel area.
	const panelBox = await mainWindow
		.locator('.project-workspace--active .workspace')
		.boundingBox();
	const sidebarBox = await sidebar().boundingBox();
	if (!panelBox || !sidebarBox) throw new Error('Expected layout boxes');
	expect(sidebarBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width - 1);

	await mainWindow.reload();
	await expect(sidebar()).toBeVisible();
	await expect(column()).toHaveCount(0);

	// The other way round: tree shown, sidebar hidden.
	await toggleFolders.click();
	await expect(column()).toBeVisible();
	await expect(sidebar()).toBeVisible();
	const columnBox = await column().boundingBox();
	const panelBoxNow = await mainWindow
		.locator('.project-workspace--active .workspace')
		.boundingBox();
	if (!columnBox || !panelBoxNow) throw new Error('Expected layout boxes');
	// The tree is on the leading side of the panel area.
	expect(columnBox.x + columnBox.width).toBeLessThanOrEqual(panelBoxNow.x + 1);
	await toggleSidebar.click();
	await expect(sidebar()).toHaveCount(0);
	await expect(column()).toBeVisible();

	await mainWindow.reload();
	await expect(column()).toBeVisible();
	await expect(folderRow(mainWindow, 'General')).toBeVisible();
	await expect(sidebar()).toHaveCount(0);
});

browserTest('tab peek shows an inactive project and jumps to a terminal in it, and never gets in the way of a pass or a drag', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-peek', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'alpha');
	const alphaSession = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	// Leave the project with General in front, so the jump has a folder to select.
	await selectFolder(mainWindow, 'General');
	expect(await activeTerminalSessionId(mainWindow)).toBe(generalSession);

	await browserCommand('new-project');
	await chooseProjectStart(mainWindow);
	const tabs = mainWindow.locator('.project-tab:not(.project-tab--overflowed)');
	await expect(tabs).toHaveCount(2);
	await expect(mainWindow.locator('[data-pending-project-id]')).toHaveCount(0);
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);
	const peek = mainWindow.locator('[data-terminay-project-tab-peek]');
	const inactiveTab = tabs.first();
	const workspaceBox = await mainWindow
		.locator('.project-workspace--active .workspace')
		.boundingBox();
	const tabBox = await inactiveTab.boundingBox();
	if (!workspaceBox || !tabBox) throw new Error('Expected layout boxes');
	const restingPlace = {
		x: workspaceBox.x + workspaceBox.width / 2,
		y: workspaceBox.y + workspaceBox.height / 2,
	};
	const tabMiddle = {
		x: tabBox.x + tabBox.width / 2,
		y: tabBox.y + tabBox.height / 2,
	};

	// How long a rest is, is the renderer's time, and the test holds it.
	await holdRendererClock(mainWindow);

	// Passing over the tab without resting opens nothing.
	await mainWindow.mouse.move(restingPlace.x, restingPlace.y);
	await mainWindow.mouse.move(tabBox.x + 6, tabMiddle.y);
	await mainWindow.mouse.move(tabBox.x + tabBox.width - 6, tabMiddle.y, {
		steps: 4,
	});
	await mainWindow.mouse.move(restingPlace.x, restingPlace.y);
	await advanceRendererClock(mainWindow, 800);
	await expect(peek).toHaveCount(0);

	// The active tab has no peek.
	await mainWindow.locator('.project-tab--active').hover();
	await advanceRendererClock(mainWindow, 800);
	await expect(peek).toHaveCount(0);

	// Resting on the inactive tab shows its folders and their terminals.
	await mainWindow.mouse.move(tabMiddle.x, tabMiddle.y);
	await advanceRendererClock(mainWindow, 800);
	await expect(peek).toBeVisible();
	await releaseRendererClock(mainWindow);
	const peekFolders = peek.locator(
		'.folders-tree__row--folder .folders-tree__text > .folders-tree__name',
	);
	await expect(peekFolders).toHaveText(['General', 'alpha']);
	// General's branch line is there; a linked folder's name is its branch.
	await expect(peek.locator('.folders-tree__branch')).toHaveText(['main']);
	await expect(
		peek.locator(`[data-folder-terminal-session="${generalSession}"]`),
	).toBeVisible();
	const peekedTerminal = peek.locator(
		`[data-folder-terminal-session="${alphaSession}"]`,
	);
	await expect(peekedTerminal).toBeVisible();
	// Nothing has been activated by looking.
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		'Project 2',
	);

	// Choosing a terminal: its project in front, its folder selected, and the
	// terminal focused.
	await peekedTerminal.click();
	await expect(peek).toHaveCount(0);
	await expect(mainWindow.locator('.project-tab--active')).toContainText(
		/^Project(?! 2)/,
	);
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect(terminalPanelForSession(mainWindow, alphaSession)).toBeVisible();
	expect(await activeTerminalSessionId(mainWindow)).toBe(alphaSession);
	await expect(
		terminalPanelForSession(mainWindow, alphaSession).locator(
			'.xterm-helper-textarea',
		),
	).toBeFocused();

	// Hover the tab that is now inactive until its peek opens, then drag that
	// same tab along the strip: it reorders, and no peek is left open.
	await mainWindow.mouse.move(restingPlace.x, restingPlace.y);
	await expect(mainWindow.locator('.project-tab-title')).toHaveText([
		'Project',
		'Project 2',
	]);
	const firstBox = await tabs.first().boundingBox();
	const secondBox = await tabs.nth(1).boundingBox();
	if (!firstBox || !secondBox) throw new Error('Expected tab geometry');
	await mainWindow.mouse.move(
		secondBox.x + secondBox.width / 2,
		secondBox.y + secondBox.height / 2,
	);
	await expect(peek).toBeVisible();
	await mainWindow.mouse.down();
	await expect(peek).toHaveCount(0);
	await mainWindow.mouse.move(
		firstBox.x + 8,
		firstBox.y + firstBox.height / 2,
		{
			steps: 10,
		},
	);
	await expect(peek).toHaveCount(0);
	await mainWindow.mouse.up();
	await expect(
		mainWindow.locator(
			'.project-tab:not(.project-tab--overflowed) .project-tab-title',
		),
	).toHaveText(['Project 2', 'Project']);
	await expect(peek).toHaveCount(0);
	await holdRendererClock(mainWindow);
	await mainWindow.mouse.move(restingPlace.x, restingPlace.y);
	await advanceRendererClock(mainWindow, 800);
	await expect(peek).toHaveCount(0);
	await releaseRendererClock(mainWindow);
});

// @covers project-folders: Folders on a compact workspace
test('at phone width there is no Folders column and the switcher lists the folders with their terminals', async ({
	appHarness,
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-phone', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'alpha');
	const alphaSession = await newTerminalHere(
		mainWindow,
		appHarness.sendAppCommand,
		'alpha',
	);
	await selectFolder(mainWindow, 'General');
	await expect(foldersColumn(mainWindow)).toBeVisible();

	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window) => {
		window.setBounds({ x: 40, y: 40, width: 390, height: 740 });
	});
	await expect(
		mainWindow.locator('[data-compact-chrome="true"]'),
	).toBeVisible();
	// The tree is not a column at this width.
	await expect(foldersColumn(mainWindow)).toBeHidden();
	await expect(
		mainWindow.locator(
			'.project-workspace--active .workspace-split-layout__folders',
		),
	).toHaveCount(0);

	await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
	const switcher = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
	await expect(switcher).toBeVisible();
	const groups = switcher.locator('[data-compact-switcher-folder-group]');
	await expect(groups.locator('.compact-drawer__folder-label')).toHaveText([
		'General',
		'alpha',
	]);
	// A worktree folder carries the branch glyph; General does not.
	await expect(groups.locator('.compact-drawer__folder-glyph')).toHaveCount(1);
	const groupOf = (folder: string) =>
		groups.filter({
			has: mainWindow.locator(
				`.compact-drawer__folder-label:text-is(${JSON.stringify(folder)})`,
			),
		});
	// Each folder lists its own terminal, and only its own.
	await expect(
		groupOf('General').locator('[data-compact-switcher-terminal]'),
	).toHaveCount(1);
	const alphaRow = groupOf('alpha').locator('[data-compact-switcher-terminal]');
	await expect(alphaRow).toHaveCount(1);
	await expect(
		switcher.locator('[data-compact-switcher-terminal]'),
	).toHaveCount(2);
	expect(await activeTerminalSessionId(mainWindow)).toBe(generalSession);

	// A terminal in a folder that is not on screen is reachable from here.
	await alphaRow.click();
	await expect(switcher).toHaveCount(0);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect(terminalPanelForSession(mainWindow, alphaSession)).toBeVisible();
	expect(await activeTerminalSessionId(mainWindow)).toBe(alphaSession);
});

// @covers project-folders: Folders on a compact workspace
test('at phone width a folder label creates a terminal in that folder, from the project in front and from another project', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-phone-create', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const firstProject = await mainWindow
		.locator('.app-shell')
		.getAttribute('data-terminay-active-project-id');
	const generalSession = await activeTerminalSessionId(mainWindow);

	const nativeWindow = await electronApp.browserWindow(mainWindow);
	const phone = () =>
		nativeWindow.evaluate((window) => {
			window.setBounds({ x: 40, y: 40, width: 390, height: 740 });
		});
	const wide = () =>
		nativeWindow.evaluate((window) => {
			window.setBounds({ x: 40, y: 40, width: 1280, height: 800 });
		});
	const switcher = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
	const openSwitcher = async () => {
		await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
		await expect(switcher).toBeVisible();
	};
	// The drawer presents one project at a time: the first project's is chosen
	// on the rail, since the second opens on the same repository and so has an
	// alpha of its own.
	const presentFirstProject = () =>
		switcher
			.locator(`.compact-drawer__rail-item[data-project-id="${firstProject}"]`)
			.click();
	const groupOf = (folder: string) =>
		switcher.locator('[data-compact-switcher-folder-group]').filter({
			has: mainWindow.locator(
				`.compact-drawer__folder-label:text-is(${JSON.stringify(folder)})`,
			),
		});
	const create = switcher.locator('[data-compact-switcher-new-terminal]');
	// A folder's own + opens the launcher dropup aimed at that folder.
	const createInAlpha = async () => {
		await groupOf('alpha')
			.getByRole('button', { name: /^New terminal in alpha of / })
			.click();
		const dropup = switcher.getByRole('menu', { name: 'New terminal' });
		await expect(
			switcher.locator('[data-compact-dropup-open-in="true"]'),
		).toHaveAccessibleName('Open in alpha');
		await dropup
			.getByRole('menuitem', { name: /Terminal/ })
			.first()
			.click();
	};

	await phone();
	await expect(
		mainWindow.locator('[data-compact-chrome="true"]'),
	).toBeVisible();
	await openSwitcher();
	// General is in front, and the create control says so.
	await expect(create).toHaveAccessibleName(/ in General of /);
	// alpha is empty: its label line and one New terminal entry beneath it.
	await expect(
		groupOf('alpha').locator('[data-compact-switcher-terminal]'),
	).toHaveCount(0);
	await expect(
		groupOf('alpha').locator('[data-compact-switcher-empty-folder]'),
	).toHaveCount(1);
	await expect(switcher.getByText('No panels')).toHaveCount(0);

	// The control on alpha's label creates in alpha, not in the folder in front.
	await createInAlpha();
	await expect(switcher).toHaveCount(0);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect
		.poll(() => activeTerminalSessionId(mainWindow))
		.not.toBe(generalSession);
	const alphaSession = await activeTerminalSessionId(mainWindow);

	await openSwitcher();
	const alphaRows = groupOf('alpha').locator(
		'[data-compact-switcher-terminal]',
	);
	await expect(alphaRows).toHaveCount(1);
	await expect(alphaRows).toHaveAttribute('aria-current', 'true');
	await expect(
		groupOf('General').locator('[data-compact-switcher-terminal]'),
	).toHaveCount(1);
	// The create control follows the folder that is now in front.
	await expect(create).toHaveAccessibleName(/ in alpha of /);
	await mainWindow.keyboard.press('Escape');
	await expect(switcher).toHaveCount(0);

	// From another project: put General back in front here, then leave.
	await wide();
	await expect(foldersColumn(mainWindow)).toBeVisible();
	await selectFolder(mainWindow, 'General');
	await createStartedProject(mainWindow);
	await expect(mainWindow.locator('[data-pending-project-id]')).toHaveCount(0);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(2);
	await phone();
	await expect(
		mainWindow.locator('[data-compact-chrome="true"]'),
	).toBeVisible();
	await openSwitcher();
	await presentFirstProject();
	await createInAlpha();
	await expect(switcher).toHaveCount(0);
	await expect
		.poll(() =>
			mainWindow
				.locator('.app-shell')
				.getAttribute('data-terminay-active-project-id'),
		)
		.toBe(firstProject);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect
		.poll(async () => {
			const shown = await activeTerminalSessionId(mainWindow);
			return shown !== generalSession && shown !== alphaSession;
		})
		.toBe(true);
	await openSwitcher();
	await expect(alphaRows).toHaveCount(2);
	await expect(alphaRows.last()).toHaveAttribute('aria-current', 'true');
});

// @covers project-folders: Activating a terminal selects its folder
browserTest('activating a dashboard row for a terminal in an unselected folder shows its folder and focuses it', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-dashboard', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	await selectFolder(mainWindow, 'alpha');
	const alphaSession = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	const alphaPanelId = await mainWindow
		.locator('.project-workspace--active .terminal-tab-content')
		.first()
		.getAttribute('data-panel-id');
	if (!alphaPanelId) throw new Error('Expected the panel id of the new tab');
	// Leave General in front, so the row has a folder to select.
	await selectFolder(mainWindow, 'General');
	expect(await activeTerminalSessionId(mainWindow)).toBe(generalSession);

	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	await mainWindow.locator('[data-terminay-home-section-tab="tabs"]').click();
	const dashboard = mainWindow.locator(
		'[data-terminay-home-active="true"] [data-terminay-dashboard]',
	);
	await expect(dashboard).toBeVisible();
	// The views live in Display.
	await dashboard.locator('[data-terminay-dashboard-display]').click();
	await mainWindow.locator('[data-terminay-dashboard-mode="list"]').click();
	await mainWindow.keyboard.press('Escape');
	await expect(mainWindow.locator('[data-terminay-dashboard-mode="list"]')).toHaveCount(0);
	await dashboard
		.locator(`[data-terminay-dashboard-panel="${alphaPanelId}"]`)
		.click();

	await expect(dashboard).toHaveCount(0);
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(activeFolderWorkspace(mainWindow)).toHaveAttribute(
		'data-terminay-folder-kind',
		'linked',
	);
	await expect(terminalPanelForSession(mainWindow, alphaSession)).toBeVisible();
	expect(await activeTerminalSessionId(mainWindow)).toBe(alphaSession);
	await expect(
		terminalPanelForSession(mainWindow, alphaSession).locator(
			'.xterm-helper-textarea',
		),
	).toBeFocused();
});

// @covers project-folders: Plain folders
browserTest('a folder cannot be given a name the project already uses', { tag: BROWSER_WORKSPACE }, async ({
	mainWindow,
}) => {
	await createPlainFolder(mainWindow, 'Servers');
	const banner = mainWindow.locator('.error-banner');
	const attempt = async (name: string): Promise<void> => {
		await foldersColumn(mainWindow)
			.getByRole('button', { name: 'New folder…' })
			.click();
		const dialog = mainWindow.getByRole('dialog');
		await dialog.getByRole('textbox', { name: 'Folder name' }).fill(name);
		await dialog.getByRole('button', { name: 'Create folder', exact: true }).click();
		await expect(banner).toContainText('already has a folder named');
		await banner.getByRole('button', { name: 'Dismiss error' }).click();
		await expect(banner).toHaveCount(0);
		await expect(folderNames(mainWindow)).toHaveText(['General', 'Servers']);
	};

	// Letter case does not make a name different, and General is taken.
	await attempt('servers');
	await attempt('General');

	await createPlainFolder(mainWindow, 'Notes');
	await openFolderMenu(mainWindow, 'Notes');
	await contextMenuItem(mainWindow, 'Rename folder…').click();
	const dialog = mainWindow.getByRole('dialog');
	await dialog.getByRole('textbox', { name: 'Folder name' }).fill('Servers');
	await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
	await expect(banner).toContainText('already has a folder named');
	await expect(folderNames(mainWindow)).toHaveText([
		'General',
		'Servers',
		'Notes',
	]);
});

// @covers project-folders: Every worktree has a folder
browserTest('a worktree moved from a shell keeps its folder and terminal, and one whose directory is deleted says so without an error', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-underneath', [
		'alpha',
		'gamma',
	]);
	await setProjectRoot(mainWindow, repo.root);
	await openFileExplorer(mainWindow);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	await expect(folderRow(mainWindow, 'gamma')).toBeVisible();

	await selectFolder(mainWindow, 'alpha');
	const moved = await newTerminalHere(
		mainWindow,
		browserCommand,
		'alpha',
	);
	await run(mainWindow, "cd / && printf 'before-%s\\n' the-move");
	await expect(terminalOutput(mainWindow)).toContainText('before-the-move');

	// Git run by the test process, as a shell outside the app would.
	await git(
		repo.root,
		'worktree',
		'move',
		repo.worktree('alpha'),
		repo.worktree('alpha-moved'),
	);

	// The folder is named by its branch, so its card reads as it did; what it
	// stands for is the new directory.
	await expect(folderRow(mainWindow, 'alpha')).toHaveAttribute(
		'aria-description',
		`Branch alpha. Worktree alpha-moved-tree. Location ${repo.worktree('alpha-moved')}.`,
		{ timeout: 15_000 },
	);
	await expect(terminalRowIn(mainWindow, 'alpha', moved)).toHaveCount(1);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	// The same terminal, and the folder now reads the new directory.
	await terminalRowOf(mainWindow, moved).click();
	await expect(terminalPanelForSession(mainWindow, moved)).toBeVisible();
	await expect(terminalOutput(mainWindow)).toContainText('before-the-move');
	await writeFile(
		join(repo.worktree('alpha-moved'), 'after-move.txt'),
		'moved\n',
		'utf8',
	);
	await expect(fileItem(mainWindow, 'after-move.txt')).toBeVisible({
		timeout: 10_000,
	});

	// A directory deleted from under its folder, with Git none the wiser.
	await selectFolder(mainWindow, 'gamma');
	const stranded = await newTerminalHere(
		mainWindow,
		browserCommand,
		'gamma',
	);
	await rm(repo.worktree('gamma'), { recursive: true, force: true });

	await expect(
		folderRow(mainWindow, 'gamma').locator('.folders-tree__facts'),
	).toContainText('missing', { timeout: 15_000 });
	await expect(terminalRowIn(mainWindow, 'gamma', stranded)).toHaveCount(1);
	await expect(filesPane(mainWindow)).toContainText(
		"This worktree's directory is missing.",
	);
	await expect(changesPane(mainWindow)).toContainText(
		'Working tree is missing',
	);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);

	// Git forgets it, and the terminal is in General, still running.
	await git(repo.root, 'worktree', 'prune');
	await expect(folderRow(mainWindow, 'gamma')).toHaveCount(0, {
		timeout: 15_000,
	});
	// A later listing has arrived since the directory went missing, and
	// nothing about the missing directory was reported as a failure.
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
	await expect(terminalRowIn(mainWindow, 'General', stranded)).toHaveCount(1);
	await terminalRowOf(mainWindow, stranded).click();
	await typeInVisibleTerminal(
		mainWindow,
		"cd / && printf 'after-%s\\n' prune\n",
		stranded,
	);
	await expect(
		terminalPanelForSession(mainWindow, stranded).locator('.xterm-rows'),
	).toContainText('after-prune');
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: Linked folder presentation
browserTest("a folder card colours its branch only when its checkout is dirty, keeps its facts on one line at any width, and tints the selected folder's header", { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const repo = await repository(createWorkspace, 'lf-cards', [
		'alpha',
		'beta',
		'gamma',
		'delta',
	]);
	// alpha and beta hold work that main does not; gamma and delta hold none.
	for (const dirty of ['alpha', 'beta']) {
		await writeFile(
			join(repo.worktree(dirty), 'work.txt'),
			'one\ntwo\n',
			'utf8',
		);
		await git(repo.worktree(dirty), 'add', '.');
		await git(repo.worktree(dirty), 'commit', '-m', 'work');
	}
	await setProjectRoot(mainWindow, repo.root);
	const header = (folder: string) => folderRow(mainWindow, folder);
	for (const dirty of ['alpha', 'beta'])
		await expect(header(dirty)).toHaveAttribute('data-change', 'delta', {
			timeout: 15_000,
		});
	for (const clean of ['gamma', 'delta'])
		await expect(header(clean)).toHaveAttribute('data-change', 'clean', {
			timeout: 15_000,
		});

	const branchColour = (folder: string) =>
		header(folder)
			.locator(CHECKOUT_NAME)
			.evaluate((element) => getComputedStyle(element).color);
	for (const clean of ['General', 'gamma', 'delta'])
		expect(await branchColour(clean)).not.toBe(ACCENT);
	for (const dirty of ['alpha', 'beta'])
		expect(await branchColour(dirty)).toBe(ACCENT);

	// A dirty worktree says how much and that nobody has asked for it to be
	// merged. A clean checkout has no facts line at all.
	const facts = header('alpha').locator('.folders-tree__facts');
	for (const dirty of ['alpha', 'beta']) {
		const line = header(dirty).locator('.folders-tree__facts');
		await expect(line).toContainText('+2');
		await expect(line).toContainText('no PR');
	}
	for (const clean of ['General', 'gamma', 'delta'])
		await expect(header(clean).locator('.folders-tree__facts')).toHaveCount(0);

	// This harness has no forge, so nothing publishes a pull request or checks
	// for a worktree. The two chips are added with the markup the card draws
	// for them (pinned by scripts/folders-tree-row.test.mjs), which is enough
	// to exercise what is under test here: the line's layout at each width.
	// alpha stands for a worktree with a pull request, so its `no PR` is put
	// out of sight; beta is left as the one without.
	await facts.evaluate((line) => {
		const none = line.querySelector<HTMLElement>('.folders-tree__chip--quiet');
		if (none !== null) none.style.display = 'none';
		const chip = (className: string, html: string) => {
			const element = document.createElement('span');
			element.className = `folders-tree__chip ${className}`;
			element.innerHTML = html;
			line.append(element);
		};
		chip(
			'folders-tree__pr folders-tree__pr--open',
			'<span class="folders-tree__chip-extra">PR</span><span>#350</span>',
		);
		chip(
			'folders-tree__checks folders-tree__checks--pending',
			'<span>23</span><span class="folders-tree__chip-extra">running</span>',
		);
	});
	for (const target of [340, 268, 220]) {
		// The chips say everything from 300px up, and less below it.
		const wide = target >= 300;
		const width = await setFoldersWidth(mainWindow, target);
		const tops = await facts
			.locator('.folders-tree__chip')
			.evaluateAll((chips) =>
				chips
					.filter((chip) => chip.getClientRects().length > 0)
					.map((chip) => Math.round(chip.getBoundingClientRect().top)),
			);
		expect(tops).toHaveLength(3);
		expect(new Set(tops).size, `one line at ${width}px`).toBe(1);
		const extras = facts.locator('.folders-tree__chip-extra');
		await expect(extras).toHaveCount(2);
		for (const extra of await extras.all())
			if (wide) await expect(extra).toBeVisible();
			else await expect(extra).toBeHidden();
		await reviewImage(foldersColumn(mainWindow), testInfo, `folders-column-${Math.round(width)}px`);
	}

	// General holds the focused terminal: its row is highlighted and its
	// header band is the one tinted.
	const activeRows = foldersColumn(mainWindow).locator(
		'.folders-tree__row--active',
	);
	const tinted = foldersColumn(mainWindow).locator(
		'.folders-tree__row--folder.folders-tree__row--selected',
	);
	const background = (folder: string) =>
		header(folder).evaluate(
			(element) => getComputedStyle(element).backgroundColor,
		);
	await expect(activeRows).toHaveCount(1);
	await expect(tinted).toHaveCount(1);
	await expect(header('General')).toHaveClass(/folders-tree__row--selected/);
	expect(await background('General')).not.toBe(await background('alpha'));
	// An empty folder has no row to highlight; its header band is tinted.
	await selectFolder(mainWindow, 'beta');
	await expect(header('beta')).toHaveClass(/folders-tree__row--selected/);
	await expect(tinted).toHaveCount(1);
	await expect(activeRows).toHaveCount(0);
	expect(await background('beta')).not.toBe(await background('alpha'));
	await selectFolder(mainWindow, 'General');
	await expect(tinted).toHaveCount(1);
	await expect(activeRows).toHaveCount(1);
});

// @covers project-folders: The Folders tree
browserTest('folders are full-width blocks whose lines start under the chevron, and hovering New terminal shows the launchers', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-strip', ['alpha']);
	await writeFile(join(repo.worktree('alpha'), 'work.txt'), 'one\n', 'utf8');
	await setProjectRoot(mainWindow, repo.root);
	const header = (folder: string) => folderRow(mainWindow, folder);
	// An untracked file is measured as a size or reported as `changed`;
	// either way the card has a facts line with a chip.
	await expect(header('alpha')).toHaveAttribute(
		'data-change',
		/^(delta|changed)$/,
		{ timeout: 15_000 },
	);
	await selectFolder(mainWindow, 'General');
	const column = foldersColumn(mainWindow);
	const tree = column.locator('.folders-tree');
	const general = folderGroup(mainWindow, 'General');
	const alpha = folderGroup(mainWindow, 'alpha');
	const treeBox = await tree.boundingBox();
	const generalBox = await general.boundingBox();
	if (!treeBox || !generalBox)
		throw new Error('Expected the tree and its blocks to be laid out');
	// Each block spans the column, square, and a gutter separates them.
	expect(Math.round(generalBox.x)).toBe(Math.round(treeBox.x));
	expect(Math.round(generalBox.width)).toBeGreaterThanOrEqual(
		Math.round(treeBox.width) - 8,
	);
	expect(
		await general.evaluate((element) => getComputedStyle(element).borderRadius),
	).toBe('0px');
	// Measured once the cards have settled: a card that has just arrived
	// slides into its place.
	await expect
		.poll(async () => {
			const above = await general.boundingBox();
			const below = await alpha.boundingBox();
			return above && below ? below.y - (above.y + above.height) : 0;
		})
		.toBeGreaterThan(3);
	// The title is drawn upper case and keeps its own text.
	const name = header('General').locator('.folders-tree__name');
	await expect(name).toHaveText('General');
	expect(
		await name.evaluate((element) => getComputedStyle(element).textTransform),
	).toBe('uppercase');
	await expect(header('General').locator('.folders-tree__count')).toHaveText(
		'1',
	);

	// The branch line, the facts line, and each terminal's indicator start
	// under the chevron.
	const chevronOf = (folder: string) =>
		header(folder).locator('.folders-tree__toggle svg').boundingBox();
	const chevron = await chevronOf('General');
	const alphaChevron = await chevronOf('alpha');
	const branch = await header('General')
		.locator('.folders-tree__branch > svg')
		.boundingBox();
	const firstChip = await header('alpha')
		.locator('.folders-tree__facts .folders-tree__chip')
		.first()
		.boundingBox();
	const status = await general
		.locator('.folders-tree__row--terminal .folders-tree__status')
		.first()
		.boundingBox();
	if (!chevron || !alphaChevron || !branch || !firstChip || !status)
		throw new Error('Expected the chevrons, lines, and status to be laid out');
	expect(Math.abs(branch.x - chevron.x)).toBeLessThanOrEqual(2);
	expect(Math.abs(firstChip.x - alphaChevron.x)).toBeLessThanOrEqual(2);
	const centre = (box: { x: number; width: number }) => box.x + box.width / 2;
	expect(Math.abs(centre(status) - centre(chevron))).toBeLessThanOrEqual(2);

	// Hovering New terminal reveals the shell's button, which makes a terminal.
	const row = general.locator('.folders-tree__new-terminal-row');
	const launchers = row.locator('.folders-tree__launchers');
	expect(
		await launchers.evaluate((element) => getComputedStyle(element).opacity),
	).toBe('0');
	await row.hover();
	await expect
		.poll(() =>
			launchers.evaluate((element) => getComputedStyle(element).opacity),
		)
		.toBe('1');
	const shell = row.getByRole('button', { name: 'Shell', exact: true });
	await expect(shell).toHaveAttribute('title', 'New terminal');
	await shell.click();
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(2, {
		timeout: 10_000,
	});
});

browserTest('a pushed branch is not dirty and still shows the commits the default branch lacks, and a push from a shell clears a dirty card', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-pushed', [
		'alpha',
		'beta',
	]);
	const remote = join(repo.root, '..', 'remote.git');
	await git(repo.root, 'init', '--bare', '-b', 'main', remote);
	await git(repo.root, 'remote', 'add', 'origin', remote);
	await git(repo.root, 'push', '-u', 'origin', 'main');
	// Both hold a commit main does not; only alpha's is on the remote. The
	// contents differ so the two commits are not one and the same object.
	for (const worktree of ['alpha', 'beta']) {
		await writeFile(
			join(repo.worktree(worktree), 'work.txt'),
			`${worktree}\ntwo\n`,
			'utf8',
		);
		await git(repo.worktree(worktree), 'add', '.');
		await git(repo.worktree(worktree), 'commit', '-m', 'work');
	}
	await git(repo.worktree('alpha'), 'push', '-u', 'origin', 'alpha');
	await setProjectRoot(mainWindow, repo.root);

	const header = (folder: string) => folderRow(mainWindow, folder);
	const branchColour = (folder: string) =>
		header(folder)
			.locator(CHECKOUT_NAME)
			.evaluate((element) => getComputedStyle(element).color);
	const mark = (folder: string) =>
		header(folder).locator('.folders-tree__unmerged');
	await expect(header('beta')).toHaveAttribute('data-change', 'delta', {
		timeout: 15_000,
	});
	await expect(header('alpha')).toHaveAttribute('data-change', 'clean', {
		timeout: 15_000,
	});
	expect(await branchColour('General')).not.toBe(ACCENT);
	expect(await branchColour('alpha')).not.toBe(ACCENT);
	expect(await branchColour('beta')).toBe(ACCENT);

	// Pushed or not, each is one commit the default branch lacks, and General
	// is none.
	for (const unmerged of ['alpha', 'beta']) {
		await expect(mark(unmerged)).toHaveText('↑1');
		await expect(mark(unmerged)).toHaveAttribute(
			'aria-label',
			'1 commit not on the default branch',
		);
	}
	await expect(mark('General')).toHaveCount(0);

	// Nothing of alpha's is unpushed, so it has no change size; nobody has
	// asked for it to be merged, so it still says so.
	const facts = (folder: string) =>
		header(folder).locator('.folders-tree__facts');
	await expect(facts('alpha').locator('.folders-tree__change')).toHaveCount(0);
	await expect(facts('alpha')).toContainText('no PR');
	await expect(facts('beta')).toContainText('+2');
	await expect(facts('beta')).toContainText('no PR');

	// The push is what changes the card; nothing is refreshed by hand.
	await git(repo.worktree('beta'), 'push', '-u', 'origin', 'beta');
	await expect(header('beta')).toHaveAttribute('data-change', 'clean', {
		timeout: 15_000,
	});
	expect(await branchColour('beta')).not.toBe(ACCENT);
	await expect(mark('beta')).toHaveText('↑1');

	// An uncommitted edit is work on this machine again.
	await writeFile(
		join(repo.worktree('alpha'), 'work.txt'),
		'alpha\ntwo\nthree\n',
		'utf8',
	);
	await expect(header('alpha')).toHaveAttribute('data-change', 'delta', {
		timeout: 15_000,
	});
	await expect(facts('alpha')).toContainText('+1');
	expect(await branchColour('alpha')).toBe(ACCENT);
});

// @covers project-folders: Creating a terminal from a folder card
browserTest('New terminal on a folder card creates a terminal in that folder, selects the folder, and focuses the terminal', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-card-new', ['alpha']);
	await setProjectRoot(mainWindow, repo.root);
	await expect(folderRow(mainWindow, 'alpha')).toBeVisible({ timeout: 10_000 });
	const generalSession = await activeTerminalSessionId(mainWindow);
	// Every card ends with the row, whether or not it holds a terminal.
	await expect(newTerminalRow(mainWindow, 'General')).toBeVisible();
	await expect(newTerminalRow(mainWindow, 'alpha')).toBeVisible();

	// An empty linked folder: the terminal starts in its worktree.
	await newTerminalRow(mainWindow, 'alpha').click();
	await expect(folderTerminals(mainWindow, 'alpha')).toHaveCount(1, {
		timeout: 10_000,
	});
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect
		.poll(() => activeTerminalSessionId(mainWindow))
		.not.toBe(generalSession);
	const first = await activeTerminalSessionId(mainWindow);
	await expect(terminalRowIn(mainWindow, 'alpha', first)).toHaveClass(
		/folders-tree__row--active/,
	);
	await expectTerminalIn(mainWindow, repo.worktree('alpha'), 'card-new');

	// A folder that is not the one on screen and already holds a terminal.
	await selectFolder(mainWindow, 'General');
	expect(await activeTerminalSessionId(mainWindow)).toBe(generalSession);
	await newTerminalRow(mainWindow, 'alpha').click();
	await expect(folderTerminals(mainWindow, 'alpha')).toHaveCount(2, {
		timeout: 10_000,
	});
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect
		.poll(async () => {
			const sessionId = await activeTerminalSessionId(mainWindow);
			return sessionId !== first && sessionId !== generalSession;
		})
		.toBe(true);
	const second = await activeTerminalSessionId(mainWindow);
	await expect(terminalRowIn(mainWindow, 'alpha', second)).toHaveClass(
		/folders-tree__row--active/,
	);
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);
	// The row is still the last thing in the card.
	await expect(
		folderGroup(mainWindow, 'alpha').locator(':scope > *').last(),
	).toHaveClass(/folders-tree__new-terminal/);
});

// @covers project-folders: Reordering folders from the tree
browserTest('every folder is reordered by dragging its title or with Alt and the arrow keys, General included, and the card follows the pointer up and down only', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	for (const name of ['alpha', 'beta', 'gamma'])
		await createPlainFolder(mainWindow, name);
	await selectFolder(mainWindow, 'General');
	await installRendererClock(mainWindow);
	await expect(folderNames(mainWindow)).toHaveText([
		'General',
		'alpha',
		'beta',
		'gamma',
	]);
	// A card is carried by its title line; the title row is what the keyboard
	// moves, and what keeps focus.
	const grip = (folder: string) => folderRow(mainWindow, folder);
	const title = (folder: string) =>
		folderRow(mainWindow, folder)
			.locator('[data-folder-drag-handle="true"] .folders-tree__name')
			.first();
	for (const name of ['General', 'alpha', 'beta', 'gamma']) {
		await expect(title(name)).toHaveCount(1);
		await expect(
			folderRow(mainWindow, name).locator('.folders-tree__grip'),
		).toHaveCount(0);
	}
	const cardBox = async (folder: string) => {
		const box = await folderGroup(mainWindow, folder).boundingBox();
		if (box === null) throw new Error(`${folder} is not on screen.`);
		return box;
	};
	const pointIn = async (folder: string, fromTop: number) => {
		const box = await cardBox(folder);
		return { x: box.x + box.width / 2, y: box.y + fromTop };
	};
	const expectOrder = (names: string[]) => expectHeldOrder(mainWindow, names);

	// The last folder, dropped over the top of the one above it.
	await dragGripTo(mainWindow, 'gamma', await pointIn('beta', 2));
	await expectOrder(['General', 'alpha', 'gamma', 'beta']);
	// Carrying a card is not selecting its folder.
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(folderRow(mainWindow, 'gamma')).not.toHaveClass(
		/folders-tree__row--selected/,
	);

	// Dropped over the top of General, it goes above it.
	await dragGripTo(mainWindow, 'gamma', await pointIn('General', 1));
	await expectOrder(['gamma', 'General', 'alpha', 'beta']);

	// General is carried like any other card. The pointer goes down and well
	// to the right; the card goes down with it and not sideways.
	const before = await cardBox('General');
	const last = await cardBox('beta');
	let held: { dx: number; dy: number; pointerDy: number } | undefined;
	const pressedAt = await title('General').boundingBox();
	if (pressedAt === null) throw new Error('General has no title.');
	await dragGripTo(
		mainWindow,
		'General',
		{ x: before.x + before.width / 2 + 160, y: last.y + last.height - 2 },
		async (pointer) => {
			const now = await cardBox('General');
			held = {
				dx: now.x + now.width / 2 - (before.x + before.width / 2),
				dy: now.y + now.height / 2 - (before.y + before.height / 2),
				pointerDy: pointer.y - (pressedAt.y + pressedAt.height / 2),
			};
		},
	);
	if (held === undefined)
		throw new Error('The card was never read in the hand.');
	expect(Math.abs(held.dx)).toBeLessThan(1.5);
	expect(held.pointerDy).toBeGreaterThan(20);
	// The card follows from where the press became a carry, a few pixels in.
	expect(Math.abs(held.dy - held.pointerDy)).toBeLessThan(14);
	await expectOrder(['gamma', 'alpha', 'beta', 'General']);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);

	// A press that barely moves is a click: it selects and carries nothing.
	const name = await title('alpha').boundingBox();
	if (name === null) throw new Error('alpha is not on screen.');
	await mainWindow.mouse.move(name.x + 4, name.y + name.height / 2);
	await mainWindow.mouse.down();
	await mainWindow.mouse.move(name.x + 6, name.y + name.height / 2 + 3);
	await nextAnimationFrame(mainWindow);
	await mainWindow.mouse.up();
	await expect(folderRow(mainWindow, 'alpha')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(folderNames(mainWindow)).toHaveText([
		'gamma',
		'alpha',
		'beta',
		'General',
	]);
	// A press on a control of the title is that control's, however far it goes.
	const toggle = await folderRow(mainWindow, 'alpha')
		.getByRole('button', { name: 'Collapse alpha' })
		.boundingBox();
	if (toggle === null) throw new Error('alpha has no toggle.');
	await mainWindow.mouse.move(
		toggle.x + toggle.width / 2,
		toggle.y + toggle.height / 2,
	);
	await mainWindow.mouse.down();
	for (let step = 1; step <= 8; step += 1) {
		await mainWindow.mouse.move(toggle.x + 4, toggle.y + step * 20);
		await nextAnimationFrame(mainWindow);
	}
	await mainWindow.mouse.up();
	await expect(folderNames(mainWindow)).toHaveText([
		'gamma',
		'alpha',
		'beta',
		'General',
	]);
	await selectFolder(mainWindow, 'General');
	// Selecting General hands focus to its terminal on a later frame; the
	// keyboard takes a title only once that has happened, or the terminal
	// would take the focus back from it.
	await expect(
		activeFolderWorkspace(mainWindow).locator(
			'.terminal-panel:visible .xterm-helper-textarea',
		),
	).toBeFocused();

	// From the keyboard: one place for each press, the title keeps focus, and
	// either end of the order is as far as a folder goes.
	await grip('beta').focus();
	await mainWindow.keyboard.press('Alt+ArrowUp');
	await expect(folderNames(mainWindow)).toHaveText([
		'gamma',
		'beta',
		'alpha',
		'General',
	]);
	await expect(grip('beta')).toBeFocused();
	await mainWindow.keyboard.press('Alt+ArrowUp');
	await expect(folderNames(mainWindow)).toHaveText([
		'beta',
		'gamma',
		'alpha',
		'General',
	]);
	await expect(grip('beta')).toBeFocused();
	await mainWindow.keyboard.press('Alt+ArrowUp');
	// The key has been handled and drawn. A move it asked of the server would
	// also show in the exact order the next real move leaves.
	await afterRendererTasks(mainWindow);
	await expect(folderNames(mainWindow)).toHaveText([
		'beta',
		'gamma',
		'alpha',
		'General',
	]);
	await expect(grip('beta')).toBeFocused();
	await grip('General').focus();
	await mainWindow.keyboard.press('Alt+ArrowDown');
	await afterRendererTasks(mainWindow);
	await expect(folderNames(mainWindow)).toHaveText([
		'beta',
		'gamma',
		'alpha',
		'General',
	]);
	await mainWindow.keyboard.press('Alt+ArrowUp');
	await expect(folderNames(mainWindow)).toHaveText([
		'beta',
		'gamma',
		'General',
		'alpha',
	]);
	await expect(grip('General')).toBeFocused();

	// The order is the server's: a reload reads it back, General is still the
	// folder shown, and a new terminal still lands in it.
	await mainWindow.reload();
	await expect(folderNames(mainWindow)).toHaveText(
		['beta', 'gamma', 'General', 'alpha'],
		{ timeout: 15_000 },
	);
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await newTerminalHere(mainWindow, browserCommand, 'General');
	await expect(folderTerminals(mainWindow, 'beta')).toHaveCount(0);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

browserTest('a short card is carried past a tall one in both directions', { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	await createPlainFolder(mainWindow, 'solo');
	await selectFolder(mainWindow, 'General');
	await newTerminalHere(mainWindow, browserCommand, 'General');
	await newTerminalHere(mainWindow, browserCommand, 'General');
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(3);
	await expect(folderNames(mainWindow)).toHaveText(['General', 'solo']);
	const cardBox = async (folder: string) => {
		const box = await folderGroup(mainWindow, folder).boundingBox();
		if (box === null) throw new Error(`${folder} is not on screen.`);
		return box;
	};
	const tall = await cardBox('General');
	expect(tall.height).toBeGreaterThan((await cardBox('solo')).height * 1.5);
	await installRendererClock(mainWindow);

	await dragGripTo(mainWindow, 'solo', {
		x: tall.x + tall.width / 2,
		y: tall.y + 1,
	});
	await expectHeldOrder(mainWindow, ['solo', 'General']);

	const below = await cardBox('General');
	await dragGripTo(mainWindow, 'solo', {
		x: below.x + below.width / 2,
		y: below.y + below.height - 2,
	});
	await expectHeldOrder(mainWindow, ['General', 'solo']);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

browserTest('cards slide to their new places, and take them at once where the device asks for reduced motion', { tag: BROWSER_WORKSPACE }, async ({
	mainWindow,
}) => {
	for (const name of ['alpha', 'beta'])
		await createPlainFolder(mainWindow, name);
	await expect(folderNames(mainWindow)).toHaveText([
		'General',
		'alpha',
		'beta',
	]);
	const grip = (folder: string) => folderRow(mainWindow, folder);
	/**
	 * Move a folder one place from the keyboard and read where the card it
	 * passes is drawn: two frames after the key, once its slide is over, and
	 * the furthest it was drawn from its place. A busy runner can spend most of
	 * the slide before any given frame, so the furthest point comes from each
	 * style the slide writes, never from a frame or a time.
	 */
	const moveAndWatch = async (
		folder: string,
		key: string,
		passed: string,
		order: string[],
	) => {
		const card = folderGroup(mainWindow, passed);
		await card.evaluate((element) => {
			let peak = 0;
			const observer = new MutationObserver(() => {
				const { m42 } = new DOMMatrixReadOnly(
					getComputedStyle(element).transform,
				);
				peak = Math.max(peak, Math.abs(m42));
			});
			observer.observe(element, {
				attributes: true,
				attributeFilter: ['style'],
			});
			(
				element as HTMLElement & { stopSlideWatch?: () => number }
			).stopSlideWatch = () => {
				observer.disconnect();
				return peak;
			};
		});
		// A reloaded terminal can take focus back as it reattaches and swallow
		// the key. Press again only while the order is unchanged, since a second
		// move that landed would carry the folder one place too far.
		await expect(async () => {
			const names = await folderNames(mainWindow).allTextContents();
			if (names.join('\n') !== order.join('\n')) {
				await grip(folder).focus();
				await mainWindow.keyboard.press(key);
			}
			await expect(folderNames(mainWindow)).toHaveText(order, {
				timeout: 1_000,
			});
		}).toPass({ timeout: 10_000 });
		const early = await card.evaluate(
			(element) =>
				new Promise<number>((resolve) =>
					requestAnimationFrame(() =>
						requestAnimationFrame(() =>
							resolve(element.getBoundingClientRect().top),
						),
					),
				),
		);
		// Over once the card is drawn where it is laid out, with no transform
		// of its own left.
		await expect
			.poll(() =>
				card.evaluate((element) => getComputedStyle(element).transform),
			)
			.toBe('none');
		const settled = await card.evaluate(
			(element) => element.getBoundingClientRect().top,
		);
		const peak = await card.evaluate((element) =>
			(
				element as HTMLElement & { stopSlideWatch: () => number }
			).stopSlideWatch(),
		);
		return { early, settled, peak };
	};

	// With motion, the passed card is drawn away from its place on its way there.
	const sliding = await moveAndWatch('beta', 'Alt+ArrowUp', 'alpha', [
		'General',
		'beta',
		'alpha',
	]);
	expect(sliding.peak).toBeGreaterThan(2);

	// The preference is read when the tree is first shown.
	await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
	await mainWindow.reload();
	await expect(folderNames(mainWindow)).toHaveText(
		['General', 'beta', 'alpha'],
		{ timeout: 15_000 },
	);
	const still = await moveAndWatch('alpha', 'Alt+ArrowUp', 'beta', [
		'General',
		'alpha',
		'beta',
	]);
	expect(Math.abs(still.early - still.settled)).toBeLessThan(0.5);
	expect(still.peak).toBeLessThan(0.5);

	// Carried by its title, it ends where it would without the preference.
	await installRendererClock(mainWindow);
	const general = await folderGroup(mainWindow, 'General').boundingBox();
	if (general === null) throw new Error('General is not on screen.');
	await dragGripTo(mainWindow, 'beta', {
		x: general.x + general.width / 2,
		y: general.y + 1,
	});
	await expectHeldOrder(mainWindow, ['beta', 'General', 'alpha']);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: The Folders tree
browserTest("a terminal's row in the Folders tree opens the menu its tab opens, for the terminal on screen and for one in another folder", { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	const menu = mainWindow.locator('.context-menu');
	const generalSession = await activeTerminalSessionId(mainWindow);
	await mainWindow
		.locator('.project-workspace--active .terminal-tab-content--active')
		.click({ button: 'right' });
	await expect(menu).toBeVisible();
	const fromTab = await contextMenuLabels(mainWindow);
	expect(fromTab).toContain('Close');
	await mainWindow.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);

	await terminalRowOf(mainWindow, generalSession).click({ button: 'right' });
	await expect(menu).toBeVisible();
	expect(await contextMenuLabels(mainWindow)).toEqual(fromTab);
	await mainWindow.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);
	// A terminal's menu is not its folder's menu.
	await openFolderMenu(mainWindow, 'General');
	expect(await contextMenuLabels(mainWindow)).not.toEqual(fromTab);
	await mainWindow.keyboard.press('Escape');
	await expect(menu).toHaveCount(0);

	// A terminal in a folder that is not the one on screen.
	await createPlainFolder(mainWindow, 'Servers');
	await selectFolder(mainWindow, 'Servers');
	const serverSession = await newTerminalHere(
		mainWindow,
		browserCommand,
		'Servers',
	);
	await selectFolder(mainWindow, 'General');
	await terminalRowOf(mainWindow, serverSession).click({ button: 'right' });
	await expect(menu).toBeVisible();
	expect(await contextMenuLabels(mainWindow)).toContain('Close');
	// It is that terminal's menu: Close closes that terminal and no other.
	await menu.getByText('Close', { exact: true }).click();
	await expect(terminalRowOf(mainWindow, serverSession)).toHaveCount(0);
	await expect(terminalRowOf(mainWindow, generalSession)).toHaveCount(1);
});

// @covers project-folders: Linked folder presentation
browserTest('a worktree is named by its branch on one line, by its directory when detached, and by both when its branch is shared; resting on it shows its branch, directory, and location', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const repo = await repository(createWorkspace, 'lf-label', ['alpha']);
	// A worktree on no branch, one forced onto the root checkout's branch, and
	// one deep enough that its path is wider than the window, which is as wide
	// as the tooltip can be.
	const detached = repo.worktree('bisect');
	const shared = repo.worktree('hotfix');
	const deep = join(
		repo.root,
		'..',
		...Array.from(
			{ length: 8 },
			(_, level) => `a-directory-with-a-long-name-of-its-own-at-level-${level}`,
		),
		'deep-tree',
	);
	await git(repo.root, 'worktree', 'add', '--detach', detached);
	await git(repo.root, 'worktree', 'add', '--force', shared, 'main');
	await mkdir(join(deep, '..'), { recursive: true });
	await git(repo.root, 'worktree', 'add', '-b', 'deep', deep);
	await setProjectRoot(mainWindow, repo.root);

	// One line each: the branch, the directory, or the branch then the
	// directory. General keeps its title with its branch beneath.
	await expect(folderNames(mainWindow)).toHaveText(
		['General', 'deep', 'alpha', 'bisect-tree', 'main hotfix-tree'],
		{ timeout: 15_000 },
	);
	const alpha = folderRow(mainWindow, 'alpha');
	await expect(alpha.locator('.folders-tree__branch')).toHaveCount(0);
	await expect(alpha).not.toContainText('alpha-tree');
	await expect(
		alpha.locator('.folders-tree__title svg.lucide-git-branch'),
	).toHaveCount(1);
	await expect(alpha.locator('svg.lucide-folder')).toHaveCount(0);
	const general = folderRow(mainWindow, 'General');
	await expect(general.locator('svg.lucide-folder')).toHaveCount(1);
	await expect(general.locator('.folders-tree__branch')).toHaveText('main');
	// Only the worktree sharing a branch says its directory, and says it apart
	// from the branch.
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__label-suffix'),
	).toHaveText(['hotfix-tree']);

	// The card follows its worktree's branch, and stays where it was.
	await git(repo.worktree('alpha'), 'switch', '-c', 'renamed');
	await expect(folderNames(mainWindow)).toHaveText(
		['General', 'deep', 'renamed', 'bisect-tree', 'main hotfix-tree'],
		{ timeout: 15_000 },
	);

	const tooltip = detailsTooltip(mainWindow);
	const title = (folder: string) =>
		folderRow(mainWindow, folder).locator('.folders-tree__title');
	const away = async () => {
		await mainWindow.mouse.move(900, 500);
		await expect(tooltip).toHaveCount(0);
	};

	// The delay is a second of the renderer's time, and the test holds it.
	await holdRendererClock(mainWindow);

	// Passing over a card shows nothing, however long ago it was.
	await title('deep').hover();
	await advanceRendererClock(mainWindow, 400);
	await expect(tooltip).toHaveCount(0);
	await away();
	await advanceRendererClock(mainWindow, 1_200);
	await expect(tooltip).toHaveCount(0);

	// Resting on it does, after a second and not before.
	await title('deep').hover();
	await advanceRendererClock(mainWindow, 999);
	await expect(tooltip).toHaveCount(0);
	await advanceRendererClock(mainWindow, 1);
	await expect(tooltip).toBeVisible();
	await expect(tooltip.locator('dt')).toHaveText([
		'Branch',
		'Worktree',
		'Location',
	]);
	await expect(tooltip.locator('dd')).toHaveText([
		'deep',
		'deep-tree',
		await realpath(deep),
	]);
	// Three lines, one beneath another, inside the window.
	const lines = await tooltip.locator('dd').evaluateAll((values) =>
		values.map((value) => {
			const box = value.getBoundingClientRect();
			return { top: Math.round(box.top), height: Math.round(box.height) };
		}),
	);
	expect(new Set(lines.map((line) => line.top)).size).toBe(3);
	expect(new Set(lines.map((line) => line.height)).size).toBe(1);
	const fits = await tooltip.evaluate((element) => {
		const box = element.getBoundingClientRect();
		return (
			box.left >= 0 &&
			box.top >= 0 &&
			box.right <= window.innerWidth &&
			box.bottom <= window.innerHeight
		);
	});
	expect(fits).toBe(true);
	// The location is wider than its line: its end is shown and its start is
	// what gives way.
	const location = await tooltip
		.locator('.folders-tree-details__location')
		.evaluate((line) => {
			const text = line.querySelector('bdi');
			if (text === null) throw new Error('the location has no text');
			const outer = line.getBoundingClientRect();
			const inner = text.getBoundingClientRect();
			return {
				overflows: line.scrollWidth > line.clientWidth,
				startHidden: inner.left < outer.left - 1,
				endShown: inner.right <= outer.right + 1,
			};
		});
	expect(location).toEqual({
		overflows: true,
		startHidden: true,
		endShown: true,
	});
	// It is never between the pointer and a control.
	expect(
		await tooltip.evaluate(
			(element) => getComputedStyle(element).pointerEvents,
		),
	).toBe('none');
	await away();

	// A detached worktree says where it is detached.
	await title('bisect-tree').hover();
	await advanceRendererClock(mainWindow, 1_000);
	await expect(tooltip).toBeVisible();
	await expect(tooltip.locator('dd').first()).toHaveText(
		/^detached at [0-9a-f]{8}$/,
	);
	await expect(tooltip.locator('dd').nth(1)).toHaveText('bisect-tree');
	// Opening the menu takes the details away. Let the renderer run
	// normally for the menu interaction, which has no timed assertions.
	await releaseRendererClock(mainWindow);
	await folderRow(mainWindow, 'bisect-tree')
		.getByRole('button', { name: 'Actions for bisect-tree' })
		.click();
	await expect(mainWindow.locator('.context-menu')).toBeVisible();
	await expect(tooltip).toHaveCount(0);
	await mainWindow.keyboard.press('Escape');
	await expect(mainWindow.locator('.context-menu')).toHaveCount(0);
	await away();

	await holdRendererClock(mainWindow);

	// General and its branch have no details to show.
	await title('General').hover();
	await advanceRendererClock(mainWindow, 1_500);
	await expect(tooltip).toHaveCount(0);
	await away();

	// From the keyboard: focus resting on a card shows them, Escape closes.
	await mainWindow.keyboard.press('Shift');
	await folderRow(mainWindow, 'renamed').focus();
	await advanceRendererClock(mainWindow, 1_000);
	await expect(tooltip).toBeVisible();
	await expect(tooltip.locator('dd').first()).toHaveText('renamed');
	await mainWindow.keyboard.press('Escape');
	await expect(tooltip).toHaveCount(0);
	await releaseRendererClock(mainWindow);
});

// @covers project-folders: Renaming a terminal from its row
browserTest("double-clicking a terminal's row renames it in place: Enter and leaving the input save, Escape and a blank name do not", { tag: BROWSER_WORKSPACE }, async ({
	browserCommand,
	mainWindow,
}) => {
	const firstSession = await activeTerminalSessionId(mainWindow);
	await newTerminalHere(mainWindow, browserCommand, 'General');
	const row = terminalRowOf(mainWindow, firstSession);
	const name = row.locator('.folders-tree__name');
	const input = row.locator('.folders-tree__rename');
	const tabs = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content',
	);
	const original = (await name.textContent()) ?? '';
	expect(original.length).toBeGreaterThan(0);
	const rowHeight = (await row.boundingBox())?.height;
	/** Open the input and see it through the activated terminal's grab for
	 * focus, on the held clock. */
	const openRename = async () => {
		await holdRendererClock(mainWindow);
		await row.dblclick();
		await expect(input).toBeFocused();
		await advanceRendererClock(mainWindow, RENAME_EXCHANGE_MS);
		await expect(input).toBeFocused();
		await releaseRendererClock(mainWindow);
	};

	// The terminal a double-click activates takes focus a frame later, and the
	// input takes it back for a while. The renderer's clock is held for each
	// rename, so that exchange is over, and the while is not, when the test
	// goes on.
	await holdRendererClock(mainWindow);
	// The row of a terminal that is not the one in front: the double-click
	// also activates it, and the input still keeps focus.
	await row.dblclick();
	await expect(input).toBeFocused();
	await expect(input).toHaveValue(original);
	expect(
		await input.evaluate((element: HTMLInputElement) =>
			element.value.slice(
				element.selectionStart ?? 0,
				element.selectionEnd ?? 0,
			),
		),
	).toBe(original);
	expect((await row.boundingBox())?.height).toBe(rowHeight);
	await expect(row).toHaveAttribute('draggable', 'false');
	// Outliving the moment the activated terminal takes focus.
	await advanceRendererClock(mainWindow, RENAME_EXCHANGE_MS);
	await expect(input).toBeFocused();
	await releaseRendererClock(mainWindow);

	// Typing replaces the selected name, and a space does not activate the row.
	await mainWindow.keyboard.type('api server');
	await expect(input).toHaveValue('api server');
	await mainWindow.keyboard.press('Enter');
	await expect(input).toHaveCount(0);
	await expect(name).toHaveText('api server');
	await expect(tabs.filter({ hasText: 'api server' })).toHaveCount(1);
	await expect(
		terminalPanelForSession(mainWindow, firstSession).locator(
			'.xterm-helper-textarea',
		),
	).toBeFocused();

	// Escape leaves the name. The click that opened the input also activated
	// the terminal, which takes focus a moment later and is given it back for
	// a short while; a key pressed inside that exchange would reach the terminal.
	await openRename();
	await mainWindow.keyboard.type('thrown away');
	await mainWindow.keyboard.press('Escape');
	await expect(input).toHaveCount(0);
	await expect(name).toHaveText('api server');

	// So does a blank name.
	await openRename();
	await input.fill('   ');
	await mainWindow.keyboard.press('Enter');
	await expect(input).toHaveCount(0);
	await expect(name).toHaveText('api server');

	// Leaving the input saves what was typed.
	await openRename();
	await input.fill('logs');
	await folderRow(mainWindow, 'General').click();
	await expect(input).toHaveCount(0);
	await expect(name).toHaveText('logs');
	await expect(tabs.filter({ hasText: 'logs' })).toHaveCount(1);

	// The server holds the name: it is there after a reload.
	await mainWindow.reload();
	await expect(
		terminalRowOf(mainWindow, firstSession).locator('.folders-tree__name'),
	).toHaveText('logs', { timeout: 15_000 });
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: The Folders tree lists every panel
browserTest('the tree lists every tab of a folder: terminals, files and folder tabs, in panel order', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'lf-every-tab',
		seed: {
			directories: ['assets'],
			files: { 'notes.txt': 'a file tab\n', 'assets/inner.txt': 'inside\n' },
		},
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);

	const rows = (folder: string) =>
		folderGroup(mainWindow, folder).locator('.folders-tree__row--panel');
	const kinds = (folder: string) =>
		rows(folder).evaluateAll((elements) =>
			elements.map((element) => element.getAttribute('data-folder-panel-kind')),
		);
	const tabs = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content',
	);
	await expect(rows('General')).toHaveCount(1);
	expect(await kinds('General')).toEqual(['terminal']);

	// Opening a file and a folder adds a row for each, after the terminal.
	await fileItem(mainWindow, 'notes.txt').dblclick();
	await expect(tabs.filter({ hasText: 'notes.txt' })).toHaveCount(1);
	await expect(rows('General')).toHaveCount(2);
	await fileItem(mainWindow, 'assets').dblclick();
	await expect(mainWindow.locator('.folder-viewer__title')).toHaveText(
		'assets',
	);
	await expect(rows('General')).toHaveCount(3);
	expect(await kinds('General')).toEqual(['terminal', 'file', 'folder']);
	const fileRow = rows('General').nth(1);
	const folderTabRow = rows('General').nth(2);
	// Each is titled as its tab is, and carries its kind's icon where a
	// terminal carries its status.
	await expect(fileRow.locator('.folders-tree__name')).toHaveText('notes.txt');
	await expect(folderTabRow.locator('.folders-tree__name')).toHaveText(
		'assets',
	);
	await expect(fileRow.locator('.folders-tree__kind')).toBeVisible();
	await expect(fileRow.locator('.agent-status-indicator')).toHaveCount(0);
	await expect(
		rows('General').first().locator('.agent-status-indicator'),
	).toBeVisible();
	// The terminal rows are still exactly the terminals.
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(1);

	// The tab in front is the row that is highlighted, whatever its kind.
	await expect(folderTabRow).toHaveClass(/folders-tree__row--active/);
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__row--active'),
	).toHaveCount(1);

	// Picking a tab in the tab strip moves the highlight to its row.
	await tabs.filter({ hasText: 'notes.txt' }).click();
	await expect(fileRow).toHaveClass(/folders-tree__row--active/);
	await tabs.first().click();
	await expect(rows('General').first()).toHaveClass(
		/folders-tree__row--active/,
	);
	await tabs.filter({ hasText: 'assets' }).click();
	await expect(folderTabRow).toHaveClass(/folders-tree__row--active/);
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__row--active'),
	).toHaveCount(1);

	// A file's row goes to the file. Only a terminal is renamed or carried.
	await fileRow.dblclick();
	await expect(fileRow).toHaveClass(/folders-tree__row--active/);
	await expect(folderTabRow).not.toHaveClass(/folders-tree__row--active/);
	await expect(
		foldersColumn(mainWindow).locator('.folders-tree__rename'),
	).toHaveCount(0);
	await expect(fileRow).toHaveAttribute('draggable', 'false');
	await expect(rows('General').first()).toHaveAttribute('draggable', 'true');

	// From another folder, the row selects its folder and shows the file.
	await createPlainFolder(mainWindow, 'Scratch');
	await selectFolder(mainWindow, 'Scratch');
	await expect(tabs.filter({ hasText: 'notes.txt' })).toHaveCount(0);
	await fileRow.click();
	await expect(folderRow(mainWindow, 'General')).toHaveClass(
		/folders-tree__row--selected/,
	);
	await expect(tabs.filter({ hasText: 'notes.txt' })).toHaveCount(1);
	await expect(fileRow).toHaveClass(/folders-tree__row--active/);

	// Closing the tab takes its row away.
	await mainWindow.getByLabel('Close file tab').click();
	await expect(rows('General')).toHaveCount(2);
	expect(await kinds('General')).toEqual(['terminal', 'folder']);
	await mainWindow.getByLabel('Close folder tab').click();
	await expect(rows('General')).toHaveCount(1);
	expect(await kinds('General')).toEqual(['terminal']);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

// @covers project-folders: Collapsing a folder in the tree
test('a folder collapses to its title line from its toggle or the keyboard, shows one status for its terminals, and stays collapsed across a reload', async ({
	mainWindow,
}) => {
	const sessionId = await activeTerminalSessionId(mainWindow);
	await createPlainFolder(mainWindow, 'Scratch');
	await selectFolder(mainWindow, 'General');
	const header = folderRow(mainWindow, 'General');
	const card = folderGroup(mainWindow, 'General');
	const rows = card.locator('.folders-tree__row--panel');
	const newTerminal = card.getByRole('button', {
		name: 'New terminal in General',
	});
	const attention = header.locator('.folders-tree__attention');
	await expect(rows).toHaveCount(1);
	await expect(header).toHaveAttribute('aria-expanded', 'true');
	// Open, the terminal says its own state and the title says none.
	await expect(attention).toHaveCount(0);

	// The toggle closes the card to its title line, and does not select.
	await selectFolder(mainWindow, 'Scratch');
	await header.getByRole('button', { name: 'Collapse General' }).click();
	await expect(header).toHaveAttribute('aria-expanded', 'false');
	await expect(rows).toHaveCount(0);
	await expect(newTerminal).toHaveCount(0);
	await expect(header.locator('.folders-tree__branch')).toHaveCount(0);
	await expect(folderRow(mainWindow, 'Scratch')).toHaveClass(
		/folders-tree__row--selected/,
	);
	// Every terminal in it is idle, so the title is quiet.
	await expect(attention).toHaveCount(0);

	// One state for the folder: the most urgent of its terminals.
	await mainWindow.evaluate(async (terminalSessionId) => {
		const seam = window.terminayAgentStatusTest;
		if (!seam) throw new Error('Agent status test seam is unavailable');
		const pid = await seam.terminalShellPid(terminalSessionId);
		if (pid === null) throw new Error('Terminal shell pid is unavailable');
		const accepted = await seam.publishSessions({
			sourceId: 'com.terminay.e2e/agents',
			harnesses: [{ id: 'codex', displayName: 'Codex' }],
			publication: {
				upserts: [
					{
						harness: 'codex',
						pid,
						cwd: '/tmp',
						id: 'codex-collapsed',
						title: 'Working in a collapsed folder',
						status: 'running',
					},
				],
			},
		});
		if (!accepted) throw new Error('Agent publication was not accepted');
	}, sessionId);
	await expect(attention).toHaveCount(1);
	await expect(attention).toHaveAttribute('data-agent-state', 'working');

	// Selecting a collapsed folder shows it and leaves it collapsed, with its
	// title tinted since no row can show where the user is.
	await selectFolder(mainWindow, 'General');
	await expect(header).toHaveAttribute('aria-expanded', 'false');
	await expect(header).toHaveClass(/folders-tree__row--selected/);

	// It is this device's choice, and a reload keeps it.
	await mainWindow.reload();
	await expect(folderRow(mainWindow, 'General')).toHaveAttribute(
		'aria-expanded',
		'false',
		{ timeout: 15_000 },
	);
	await expect(rows).toHaveCount(0);
	await expect(folderRow(mainWindow, 'Scratch')).toHaveAttribute(
		'aria-expanded',
		'true',
	);

	// Right opens it and Left closes it, as in any tree. The reloaded terminal
	// can take focus back as it reattaches, so each key is pressed with the
	// header focused; pressing either again changes nothing.
	const pressOnHeader = async (key: string, expanded: 'true' | 'false') => {
		await expect(async () => {
			await header.focus();
			await mainWindow.keyboard.press(key);
			await expect(header).toHaveAttribute('aria-expanded', expanded, {
				timeout: 1_000,
			});
		}).toPass({ timeout: 10_000 });
	};
	await pressOnHeader('ArrowRight', 'true');
	await expect(rows).toHaveCount(1);
	await expect(newTerminal).toBeVisible();
	await expect(attention).toHaveCount(0);
	await pressOnHeader('ArrowLeft', 'false');
	await header.getByRole('button', { name: 'Expand General' }).click();
	await expect(rows).toHaveCount(1);
	await expect(mainWindow.locator('.error-banner')).toHaveCount(0);
});

/**
 * Watch, from inside the page, every committed state of the Folders tree on
 * screen, and record each moment the card of folder `name` stops being named
 * `name` or its facts line stops holding every one of `facts`. A
 * MutationObserver runs before the browser paints, so a gap of a single
 * commit is still caught.
 */
async function watchFactsGaps(
	page: Page,
	name: string,
	facts: readonly string[],
): Promise<void> {
	const folderId = await folderGroup(page, name).getAttribute('data-folder-id');
	if (folderId === null) throw new Error(`${name} has no folder id.`);
	await page.evaluate(
		({ id, label, expected }) => {
			const state = window as unknown as {
				__factsGaps?: string[];
				__factsWatch?: MutationObserver;
			};
			state.__factsGaps = [];
			const check = (): void => {
				const column = document.querySelector(
					'.project-workspace--active [data-terminay-folders-column="true"]',
				);
				if (column === null) return;
				const header = column.querySelector(
					`[data-folder-id="${id}"] [data-folder-header="true"]`,
				);
				if (header === null) {
					state.__factsGaps?.push('card missing');
					return;
				}
				const shown = `"${header.textContent?.replace(/\s+/g, ' ').trim()}"`;
				const name = header
					.querySelector('.folders-tree__text > .folders-tree__name')
					?.textContent?.trim();
				if (name !== label) state.__factsGaps?.push(`card renamed: ${shown}`);
				const line = header.querySelector('.folders-tree__facts');
				if (line === null) {
					state.__factsGaps?.push(`card without facts: ${shown}`);
					return;
				}
				for (const fact of expected)
					if (!line.textContent?.includes(fact))
						state.__factsGaps?.push(`facts without ${fact}: ${shown}`);
			};
			state.__factsWatch = new MutationObserver(check);
			state.__factsWatch.observe(document.body, {
				subtree: true,
				childList: true,
				attributes: true,
				characterData: true,
			});
			check();
		},
		{ id: folderId, label: name, expected: [...facts] },
	);
}

async function stopWatchingFactsGaps(page: Page): Promise<string[]> {
	return await page.evaluate(() => {
		const state = window as unknown as {
			__factsGaps?: string[];
			__factsWatch?: MutationObserver;
		};
		state.__factsWatch?.disconnect();
		return [...new Set(state.__factsGaps ?? [])];
	});
}

// @covers project-folders: A folder shown for the first time keeps the tree's git facts
browserTest('a worktree card keeps its facts on screen while another folder is created or first selected', { tag: BROWSER_WORKSPACE }, async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const shoot = (name: string) => reviewImage(foldersColumn(mainWindow), testInfo, name);
	const repo = await repository(createWorkspace, 'lf-facts-kept', [
		'alpha',
		'beta',
	]);
	// alpha holds work that main does not, so its card has a facts line.
	await writeFile(
		join(repo.worktree('alpha'), 'work.txt'),
		'one\ntwo\n',
		'utf8',
	);
	await git(repo.worktree('alpha'), 'add', '.');
	await git(repo.worktree('alpha'), 'commit', '-m', 'work');
	await setProjectRoot(mainWindow, repo.root);
	const facts = folderRow(mainWindow, 'alpha').locator('.folders-tree__facts');
	await expect(facts).toContainText('+2', { timeout: 15_000 });
	await expect(facts).toContainText('no PR');
	await shoot('1-before-alpha-facts');

	// Selecting a folder this window has not shown yet.
	await watchFactsGaps(mainWindow, 'alpha', ['+2', 'no PR']);
	await selectFolder(mainWindow, 'beta');
	await expect(facts).toContainText('+2');
	await shoot('2-beta-first-selected');
	await mainWindow.waitForTimeout(1_500);
	const onFirstSelect = await stopWatchingFactsGaps(mainWindow);
	// What beta started from is replaced by what is listed since: alpha takes
	// another line, and the tree beta shows says so.
	await writeFile(
		join(repo.worktree('alpha'), 'work.txt'),
		'one\ntwo\nthree\n',
		'utf8',
	);
	await git(repo.worktree('alpha'), 'commit', '-am', 'more work');
	await expect(facts).toContainText('+3', { timeout: 15_000 });

	// A terminal creating a worktree, as an agent starting a workflow does: the
	// terminal is moved into the new folder and that folder comes to the front.
	await selectFolder(mainWindow, 'General');
	await run(mainWindow, `cd "${repo.root}"`);
	await watchFactsGaps(mainWindow, 'alpha', ['+3', 'no PR']);
	await run(mainWindow, 'git worktree add ../gamma-tree -b gamma');
	await expect(folderRow(mainWindow, 'gamma')).toHaveClass(
		/folders-tree__row--selected/,
		{ timeout: 15_000 },
	);
	await expect(facts).toContainText('+3');
	await shoot('3-gamma-created-and-in-front');
	await mainWindow.waitForTimeout(1_500);
	const onWorktreeAdded = await stopWatchingFactsGaps(mainWindow);

	expect({ onFirstSelect, onWorktreeAdded }).toEqual({
		onFirstSelect: [],
		onWorktreeAdded: [],
	});
});
