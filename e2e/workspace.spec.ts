import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { promisify } from 'node:util';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { waitUntilBusy } from './support/busy-terminals';
import { changesPane, folderRow } from './support/folders';
import { settledTerminalSessionId } from './support/terminal-session';
import {
	fileExplorerItem,
	openFileExplorer,
	openProjectEditWindow,
	setProjectRoot,
} from './support/ui';
import { chooseProjectStart } from './support/project-start';

const execFileAsync = promisify(execFile);

async function getActiveSessionId(page: Page): Promise<string> {
	return await settledTerminalSessionId(
		page.locator(
			'.project-workspace--active .terminal-panel:has(.xterm-helper-textarea:focus)',
		),
	);
}

async function writeToActiveTerminal(
	page: Page,
	data: string,
): Promise<string> {
	const sessionId = await getActiveSessionId(page);
	const input = page.locator(
		'.project-workspace--active .terminal-panel:has(.xterm-helper-textarea:focus) .xterm-helper-textarea',
	);
	await input.focus();
	const command = data.replace(/[\r\n]+$/u, '');
	if (command.length > 0) await page.keyboard.insertText(command);
	if (command.length !== data.length) await page.keyboard.press('Enter');
	return sessionId;
}

async function getAppMenuItemAccelerator(
	electronApp: ElectronApplication,
	label: string,
): Promise<string | null> {
	return electronApp.evaluate(({ Menu }, itemLabel) => {
		const findItem = (items: Electron.MenuItem[]): Electron.MenuItem | null => {
			for (const item of items) {
				if (item.label === itemLabel) {
					return item;
				}

				const child = item.submenu ? findItem(item.submenu.items) : null;
				if (child) {
					return child;
				}
			}

			return null;
		};

		const item = Menu.getApplicationMenu()
			? findItem(Menu.getApplicationMenu()!.items)
			: null;
		if (!item) {
			throw new Error(`Unable to find menu item: ${itemLabel}`);
		}

		return item.accelerator;
	}, label);
}

test.describe('workspace shell', () => {
	test('adds and closes terminal tabs from the workspace shell', async ({
		appHarness,
		mainWindow,
	}) => {
		const closeButtons = mainWindow.getByLabel('Close terminal');

		await expect(closeButtons).toHaveCount(1);
		await expect(mainWindow.locator('.dv-groupview')).toHaveCount(1);

		await appHarness.sendAppCommand('new-terminal');
		await expect(closeButtons).toHaveCount(2);

		await appHarness.sendAppCommand('close-active');
		await expect(closeButtons).toHaveCount(1);
	});

	// @covers workspace-and-project-tabs: Terminal removal and reconciliation
	test('closes several terminal panels sequentially while a file panel remains', async ({
		appHarness,
		createWorkspace,
		electronApp,
		mainWindow,
	}) => {
		await electronApp.evaluate(({ dialog }) => {
			dialog.showMessageBox = async () => ({
				checkboxChecked: false,
				response: 0,
			});
		});
		const workspace = await createWorkspace({
			name: 'sequential-panel-close',
			seed: { files: { 'README.md': 'remaining panel\n' } },
		});
		await setProjectRoot(mainWindow, workspace.rootDir);
		for (let index = 1; index < 4; index += 1) {
			await appHarness.sendAppCommand('new-terminal');
		}
		await expect(mainWindow.getByLabel('Close terminal')).toHaveCount(4);

		await openFileExplorer(mainWindow);
		await fileExplorerItem(mainWindow, 'README.md').dblclick();
		await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);

		for (const [index, title] of [
			'Terminal 1',
			'Terminal 2',
			'Terminal 3',
			'Terminal 4',
		].entries()) {
			const tab = mainWindow
				.locator('.dv-tab:visible')
				.filter({ hasText: title })
				.first();
			await tab.click();
			// Dockview activates a clicked tab on the next frame.
			await expect(tab).toHaveClass(/dv-active-tab/);
			await appHarness.sendAppCommand('close-active');
			await expect(mainWindow.getByLabel('Close terminal')).toHaveCount(
				3 - index,
			);
		}

		await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);
		await expect(
			mainWindow
				.getByRole('alert')
				.filter({ hasText: 'Workspace synchronization failed' }),
		).toHaveCount(0);
	});

	// @covers workspace-and-project-tabs: Terminal close protection
	test('warns only when closing a terminal with a foreground process', async ({
		appHarness,
		electronApp,
		mainWindow,
	}) => {
		const dialogs = await appHarness.dialogs(mainWindow);
		await dialogs.reset();
		await appHarness.sendAppCommand('new-terminal');
		const closeButtons = mainWindow.getByLabel('Close terminal');
		await expect(closeButtons).toHaveCount(2);
		await mainWindow.locator('.terminal-panel').last().click();

		const foregroundStarted = `foreground-started-${Date.now()}`;
		await writeToActiveTerminal(
			mainWindow,
			`printf '${foregroundStarted}\\n'; sleep 30\n`,
		);
		await expect(
			mainWindow.locator('.terminal-panel:visible .xterm-rows'),
		).toContainText(foregroundStarted);
		// The application sees the process before the close asks about it.
		await waitUntilBusy(electronApp, mainWindow);
		await dialogs.queueConfirm(false);
		await closeButtons.last().click();
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringContaining('A process is still running'),
				response: false,
			});
		await expect(closeButtons).toHaveCount(2);

		await dialogs.queueConfirm(true);
		await closeButtons.last().click();
		await expect(closeButtons).toHaveCount(1);
		await expect(
			mainWindow
				.getByRole('alert')
				.filter({ hasText: 'Workspace synchronization failed' }),
		).toHaveCount(0);
	});

	test('warns when closing a silent TUI with helper children', async ({
		appHarness,
		mainWindow,
	}) => {
		const dialogs = await appHarness.dialogs(mainWindow);
		await dialogs.reset();
		await appHarness.sendAppCommand('new-terminal');
		const closeButtons = mainWindow.getByLabel('Close terminal');
		await expect(closeButtons).toHaveCount(2);
		await mainWindow.locator('.terminal-panel').last().click();

		const marker = `agent-ready-${Date.now()}`;
		await writeToActiveTerminal(
			mainWindow,
			`python3 -c "import subprocess, time; [subprocess.Popen(['sleep', '30']) for _ in range(4)]; print('${marker}', flush=True); time.sleep(30)"\n`,
		);
		await expect(
			mainWindow.locator('.terminal-panel:visible .xterm-rows'),
		).toContainText(marker);
		await dialogs.queueConfirm(false);
		await closeButtons.last().click();
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringContaining('A process is still running'),
				response: false,
			});
		await expect(closeButtons).toHaveCount(2);
	});

	test('closes an idle terminal promptly while another terminal has a foreground process', async ({
		appHarness,
		electronApp,
		mainWindow,
	}) => {
		await appHarness.sendAppCommand('new-terminal');
		const closeButtons = mainWindow.getByLabel('Close terminal');
		await expect(closeButtons).toHaveCount(2);

		await mainWindow.locator('.terminal-panel').last().click();
		const foregroundStarted = `sibling-foreground-${Date.now()}`;
		await writeToActiveTerminal(
			mainWindow,
			`printf '${foregroundStarted}\\n'; sleep 30\n`,
		);
		await expect(
			mainWindow.locator('.terminal-panel:visible .xterm-rows'),
		).toContainText(foregroundStarted);
		// The application sees the sibling's process before the idle one closes.
		await waitUntilBusy(electronApp, mainWindow);

		const idleTerminalClose = mainWindow
			.locator('.dv-tab:visible')
			.filter({ hasText: 'Terminal 1' })
			.getByLabel('Close terminal');
		await idleTerminalClose.click();
		await expect(closeButtons).toHaveCount(1, { timeout: 60_000 });
		await expect(mainWindow.locator('.terminal-tab-title')).toHaveText([
			'Terminal 2',
		]);
	});

	// @covers workspace-and-project-tabs: Terminal close protection
	test('closes an idle terminal promptly while a sibling emits output every 50ms', async ({
		appHarness,
		mainWindow,
	}) => {
		await appHarness.sendAppCommand('new-terminal');
		const closeButtons = mainWindow.getByLabel('Close terminal');
		await expect(closeButtons).toHaveCount(2);

		await mainWindow.locator('.terminal-panel').last().click();
		const outputMarker = `sibling-stream-${Date.now()}`;
		await writeToActiveTerminal(
			mainWindow,
			`while :; do printf '${outputMarker}\\n'; sleep 0.05; done\n`,
		);
		await expect(
			mainWindow.locator('.terminal-panel:visible .xterm-rows'),
		).toContainText(outputMarker);

		const idleTerminalClose = mainWindow
			.locator('.dv-tab:visible')
			.filter({ hasText: 'Terminal 1' })
			.getByLabel('Close terminal');
		await idleTerminalClose.click();
		await expect(closeButtons).toHaveCount(1, { timeout: 60_000 });
		await expect(mainWindow.locator('.terminal-tab-title')).toHaveText([
			'Terminal 2',
		]);
		await expect(
			mainWindow.locator('.terminal-panel:visible .xterm-rows'),
		).toContainText(outputMarker);
	});

	test('keeps the project open, showing the empty-folder placeholder, when its last tab is closed', async ({
		appHarness,
		mainWindow,
	}) => {
		await appHarness.sendAppCommand('new-project');
		await chooseProjectStart(mainWindow);
		await expect(mainWindow.locator('.project-tab-title')).toHaveText([
			'Project',
			'Project 2',
		]);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-title'),
		).toHaveText('Project 2');
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);

		await appHarness.sendAppCommand('close-active');

		// Closing the final panel closes that panel and nothing else: both
		// projects are still open and the one in front is still in front.
		const workspace = mainWindow.locator('.project-workspace--active');
		await expect(workspace.locator('.terminal-tab-content')).toHaveCount(0);
		await expect(mainWindow.locator('.project-tab-title')).toHaveText([
			'Project',
			'Project 2',
		]);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-title'),
		).toHaveText('Project 2');
		const placeholder = workspace.locator('[data-terminay-folder-empty="true"]');
		await expect(placeholder).toBeVisible();
		await expect(placeholder).toContainText('General');
		await expect(placeholder).toContainText(
			'No terminals are open in this folder.',
		);
		// The other project's terminal was not touched.
		await mainWindow.locator('.project-tab').first().click();
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);

		// With no panel left to close, the command closes the project.
		await mainWindow.locator('.project-tab').nth(1).click();
		await expect(placeholder).toBeVisible();
		await appHarness.sendAppCommand('close-active');
		await expect(mainWindow.locator('.project-tab-title')).toHaveText([
			'Project',
		]);
	});

	// @covers workspace-and-project-tabs: Closing the final panel
	test('keeps the app open when closing the first project while another project exists', async ({
		appHarness,
		electronApp,
		mainWindow,
	}) => {
		await electronApp.evaluate(({ dialog }) => {
			dialog.showMessageBox = async () => ({
				checkboxChecked: false,
				response: 0,
			});
		});
		await appHarness.sendAppCommand('new-project');
		await chooseProjectStart(mainWindow);
		await expect(mainWindow.locator('.project-tab-title')).toHaveText([
			'Project',
			'Project 2',
		]);

		await mainWindow.locator('.project-tab').first().click();
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-title'),
		).toHaveText('Project');

		// A project closes when the project itself is closed, from its tab.
		await mainWindow
			.locator('.project-tab')
			.first()
			.getByLabel('Close Project')
			.click();

		await expect(mainWindow.locator('.project-tab-title')).toHaveText([
			'Project 2',
		]);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-title'),
		).toHaveText('Project 2');
		expect(mainWindow.isClosed()).toBe(false);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);
	});

	// @covers workspace-and-project-tabs: Panel creation, splitting, and movement
	test('splits the active terminal vertically', async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.locator('.terminal-panel').first().click();
		await appHarness.sendAppCommand('split-vertical');

		await expect(mainWindow.getByLabel('Close terminal')).toHaveCount(2);
		await expect(mainWindow.locator('.dv-groupview')).toHaveCount(2);
		await expect(mainWindow.locator('.terminal-tab-title')).toHaveText([
			'Terminal 1',
			'Terminal 2',
		]);
	});

	// @covers workspace-and-project-tabs: Panel creation, splitting, and movement
	test('splits the active terminal horizontally', async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.locator('.terminal-panel').first().click();
		await appHarness.sendAppCommand('split-horizontal');

		await expect(mainWindow.getByLabel('Close terminal')).toHaveCount(2);
		await expect(mainWindow.locator('.dv-groupview')).toHaveCount(2);
		await expect(mainWindow.locator('.terminal-tab-title')).toHaveText([
			'Terminal 1',
			'Terminal 2',
		]);
	});

	test('pops out the active terminal panel into a new window', async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.locator('.terminal-panel').first().click();
		const popoutWindow = await appHarness.openChildWindow(async () => {
			await appHarness.sendAppCommand('popout-active');
		});

		await expect(popoutWindow.locator('.terminal-tab-title')).toContainText(
			'Terminal 1',
		);
		await expect(popoutWindow.getByLabel('Close terminal')).toHaveCount(1);
	});

	// @covers workspace-and-project-tabs: Project root selection sources
	test('sets the project root from the active terminal working directory with the CmdOrCtrl+R menu command', async ({
		appHarness,
		createWorkspace,
		electronApp,
		mainWindow,
	}) => {
		const workspace = await createWorkspace({
			name: 'shortcut-project-root',
			seed: {
				files: {
					'README.md': 'initial readme\n',
				},
			},
		});
		const expectedRoot = await realpath(workspace.rootDir);
		const sessionId = await getActiveSessionId(mainWindow);

		await execFileAsync('git', ['init'], { cwd: workspace.rootDir });
		await execFileAsync('git', ['config', 'user.name', 'Terminay E2E'], {
			cwd: workspace.rootDir,
		});
		await execFileAsync(
			'git',
			['config', 'user.email', 'terminay@example.com'],
			{ cwd: workspace.rootDir },
		);
		await execFileAsync('git', ['add', '.'], { cwd: workspace.rootDir });
		await execFileAsync('git', ['commit', '-m', 'initial'], {
			cwd: workspace.rootDir,
		});

		const cwdReady = `cwd-ready-${sessionId}`;
		await writeToActiveTerminal(
			mainWindow,
			`cd ${JSON.stringify(workspace.rootDir)} && printf ${JSON.stringify(cwdReady)}\r`,
		);
		await expect(
			mainWindow.locator('.terminal-panel').filter({ hasText: cwdReady }),
		).toBeVisible();

		await mainWindow.bringToFront();
		await mainWindow.locator('.terminal-panel').first().click();
		const accelerator = await getAppMenuItemAccelerator(
			electronApp,
			'Set project root to working directory',
		);
		expect(accelerator).toBe('CmdOrCtrl+R');
		await appHarness.sendAppCommand(
			'set-project-root-folder-to-working-directory',
		);
		// The project is rooted there before its editor reads the root.
		await expect(mainWindow.locator('.project-workspace--active')).toHaveAttribute(
			'data-terminay-project-root',
			expectedRoot,
		);

		const editWindow = await openProjectEditWindow(mainWindow);
		await expect(editWindow.getByPlaceholder('Enter folder path')).toHaveValue(
			expectedRoot,
		);
		await editWindow.getByRole('button', { name: 'Cancel' }).click();

		// Files and Changes follow the new root, and General, the folder that
		// stands for the root checkout, names its branch.
		await openFileExplorer(mainWindow);
		await expect(mainWindow.locator('.project-workspace--active')).toHaveAttribute(
			'data-terminay-project-root',
			expectedRoot,
		);
		await expect(fileExplorerItem(mainWindow, 'README.md')).toBeVisible();
		const branch = (
			await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
				cwd: workspace.rootDir,
			})
		).stdout.trim();
		const changes = changesPane(mainWindow);
		await expect(changes.locator('.changes-pane__branch-name')).toHaveText(
			branch,
			{ timeout: 60_000 },
		);
		await expect(changes.locator('.git-panel__message')).toHaveText(
			'No changes',
		);
		await expect(
			folderRow(mainWindow, 'General').locator('.folders-tree__branch'),
		).toHaveText(branch);
	});
});
