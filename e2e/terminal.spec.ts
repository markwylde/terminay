import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settingsSwitch } from './support/settings';
import { chooseEditPaste, pressAsTheSystem } from './support/system-input';
import { sendAppCommand } from './support/app';
import { typeInVisibleTerminal } from './support/terminal-input';
import {
	activeTerminalSessionId,
	createTerminal,
} from './support/terminal-session';
import {
	cancelEditWindow,
	contextMenuItem,
	fileExplorerItem,
	longPress,
	openFileExplorer,
	openTerminalEditWindow,
	setProjectRoot,
	submitEditWindow,
} from './support/ui';
import { createStartedProject } from './support/project-start';
import {
	commandArrived,
	commandGate,
	endSettlePeriod,
	HELD_SERVER_CLOCK,
	INPUT_QUIET_MS,
	INPUT_WINDOW_MS,
	serverClock,
} from './support/server-clock';

// Keep the probe on the shell stub that the shared-app fixture restores.
// A main-process global would outlive the test and force an app restart.
function captureExternalLinks(app: ElectronApplication) {
	return app.evaluateHandle(({ shell }) => {
		const links: string[] = [];
		shell.openExternal = async (url) => {
			links.push(url);
		};
		return links;
	});
}

async function getActiveSessionId(page: Page): Promise<string> {
	return await activeTerminalSessionId(page);
}

/** Picks a terminal tab up and holds it over `target`, without releasing. */
async function dragTerminalTabOver(
	page: Page,
	terminalTab: Locator,
	target: Locator,
) {
	const tabBox = await terminalTab.boundingBox();
	const targetBox = await target.boundingBox();
	if (!tabBox || !targetBox)
		throw new Error('Terminal tab drop geometry is unavailable');
	await page.mouse.move(
		tabBox.x + tabBox.width / 2,
		tabBox.y + tabBox.height / 2,
	);
	await page.mouse.down();
	await page.mouse.move(
		targetBox.x + targetBox.width / 2,
		targetBox.y + targetBox.height / 2,
		{ steps: 12 },
	);
	// Dockview publishes what is being dragged a frame after the drag starts;
	// one more move delivers a drag-over that can see it.
	await page.mouse.move(
		targetBox.x + targetBox.width / 2 + 2,
		targetBox.y + targetBox.height / 2,
		{ steps: 4 },
	);
}

async function requireBoundingBox(locator: Locator, label: string) {
	let box = await locator.boundingBox();
	await expect
		.poll(async () => {
			box = await locator.boundingBox();
			return box !== null;
		})
		.toBe(true);

	if (!box) throw new Error(`${label} location is unavailable`);
	return box;
}

async function writeToTerminal(page: Page, data: string): Promise<void> {
	// Resolve the presented panel at the point of use. Snapshotting its session
	// id first and typing into that id races the Dockview swap: the id read is
	// the outgoing terminal, whose panel is detached moments later, so the write
	// either lands in the terminal the test just left or finds no panel at all.
	await typeInVisibleTerminal(page, data);
}

async function writeToTerminalSession(
	page: Page,
	sessionId: string,
	data: string,
): Promise<void> {
	await typeInVisibleTerminal(page, data, sessionId);
}

async function readCssVariableFromStyle(
	locator: ReturnType<Page['locator']>,
	variableName: string,
): Promise<string> {
	const style = await locator.getAttribute('style');
	const match = style?.match(new RegExp(`${variableName}:\\s*([^;]+)`));

	if (!match?.[1]) {
		throw new Error(
			`Missing ${variableName} in style attribute: ${style ?? '(none)'}`,
		);
	}

	return match[1].trim();
}

async function expectTerminalInputFocused(page: Page): Promise<void> {
	await expect
		.poll(async () =>
			page.evaluate(
				() =>
					document.activeElement?.classList.contains('xterm-helper-textarea') ??
					false,
			),
		)
		.toBe(true);
}

const TERMINAL_TAP_DRAG_PX = 40;

function visibleTerminalRoot(page: Page) {
	return page.locator(
		'.project-workspace--active .terminal-panel:visible .terminal-panel-root',
	);
}

async function blurTerminalInput(page: Page): Promise<void> {
	// A new terminal takes focus once it has attached, which on a busy runner
	// can be after its panel is visible. Wait for that focus, then take it
	// away, so a focus that lands late is not mistaken for one the test's own
	// gesture caused. The panel takes focus on mount and again when its
	// attachment finishes hydrating, which can be many frames later, so wait
	// for hydration (the loading cover goes in the same turn as that focus)
	// before taking focus away.
	await expect(
		page.locator(
			'.project-workspace--active .terminal-panel:visible .terminal-panel-loading',
		),
	).toHaveCount(0);
	await expectTerminalInputFocused(page);
	// Attaching can request focus more than once, a frame apart. The blur only
	// counts once it has held across the frames such a request runs in.
	await expect(async () => {
		const focused = await page.evaluate(async () => {
			const active = document.activeElement;
			if (active instanceof HTMLElement) active.blur();
			for (let frame = 0; frame < 2; frame += 1)
				await new Promise((resolve) => window.requestAnimationFrame(resolve));
			return (
				document.activeElement?.classList.contains('xterm-helper-textarea') ??
				false
			);
		});
		expect(focused).toBe(false);
	}).toPass({ timeout: 5_000 });
}

/**
 * A round trip from the window to the main process and back. The main
 * process handles a window's requests in the order they were sent, so
 * whatever the window asked of it before this has been handled when it
 * returns.
 */
async function hostRoundTrip(page: Page): Promise<void> {
	await page.evaluate(async () => {
		// Without a paste the host refuses this read (ADR-0162), but still
		// answers, which is all a round trip needs.
		await window.terminayHost?.readTerminalClipboard().catch(() => undefined);
	});
}

/** The terminal's input has focus, and the window counts it as focused. */
async function expectSessionFocused(page: Page, sessionId: string) {
	await expect(
		page
			.locator(`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"]`)
			.locator('.xterm-helper-textarea'),
	).toBeFocused();
}

async function dispatchTerminalTouchPointer(
	page: Page,
	type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
	point: { x: number; y: number },
): Promise<void> {
	await visibleTerminalRoot(page).evaluate(
		(root, payload) => {
			root.dispatchEvent(
				new PointerEvent(payload.type, {
					bubbles: true,
					cancelable: true,
					clientX: payload.x,
					clientY: payload.y,
					composed: true,
					isPrimary: true,
					pointerId: 1,
					pointerType: 'touch',
				}),
			);
		},
		{ type, x: point.x, y: point.y },
	);
}

async function terminalRootPoint(page: Page, offsetY = 0) {
	const box = await visibleTerminalRoot(page).boundingBox();
	if (!box) throw new Error('Terminal surface geometry is unavailable');
	return {
		x: box.x + box.width / 2,
		y: box.y + Math.min(box.height / 2 + offsetY, box.height - 4),
	};
}

async function tapTerminalSurface(page: Page): Promise<void> {
	const point = await terminalRootPoint(page);
	await dispatchTerminalTouchPointer(page, 'pointerdown', point);
	await dispatchTerminalTouchPointer(page, 'pointerup', point);
}

async function dragTerminalSurface(page: Page): Promise<void> {
	const start = await terminalRootPoint(page, -20);
	const end = { x: start.x, y: start.y + TERMINAL_TAP_DRAG_PX };
	await dispatchTerminalTouchPointer(page, 'pointerdown', start);
	await dispatchTerminalTouchPointer(page, 'pointermove', end);
	await dispatchTerminalTouchPointer(page, 'pointerup', end);
}

async function expectNoRenderedTerminalSelection(page: Page): Promise<void> {
	await expect
		.poll(async () =>
			page.locator('.terminal-panel .xterm-selection > div').count(),
		)
		.toBe(0);
}

async function expectRenderedTerminalSelection(
	page: Page,
	sessionId: string,
): Promise<void> {
	await expect
		.poll(async () =>
			page
				.locator(
					`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"] .xterm-selection > div`,
				)
				.count(),
		)
		.toBeGreaterThan(0);
}

test.describe('terminal behavior', () => {
	test('creating a terminal from the tab bar focuses xterm', async ({
		mainWindow,
	}) => {
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);
		await mainWindow
			.locator('.terminay-add-tab-button:not(.terminay-add-profile-tab-button)')
			.first()
			.click();
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);
		await expectTerminalInputFocused(mainWindow);
	});

	test('pressing the Track activity switch itself, or its words, turns it over once', async ({
		mainWindow,
	}, testInfo) => {
		const editWindow = await openTerminalEditWindow(mainWindow);
		const activity = settingsSwitch(editWindow, 'Track activity');
		const row = activity.locator('xpath=ancestor::div[contains(@class, "tds-row")][1]');
		const knob = row.locator('.tds-switch');
		await expect(activity).toBeChecked();
		// Pressed where the switch is drawn, as a pointer does (issue #1005).
		const press = async () => {
			await knob.scrollIntoViewIfNeeded();
			const box = await knob.boundingBox();
			if (!box) throw new Error('The Track activity switch is not drawn');
			await editWindow.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		};

		await press();
		await expect(activity).not.toBeChecked();
		await row.screenshot({ path: testInfo.outputPath('track-activity-switch-off.png') });
		await editWindow.screenshot({ path: testInfo.outputPath('edit-terminal-tab-track-activity-off.png') });
		await press();
		await expect(activity).toBeChecked();
		await row.screenshot({ path: testInfo.outputPath('track-activity-switch-on.png') });

		// Its words still change it, exactly once.
		await activity.click();
		await expect(activity).not.toBeChecked();
		await cancelEditWindow(editWindow);
	});

	// @covers terminal-workspace: Tab dialogs and tool windows are cards of shared parts
	test('Edit terminal tab is one card of rows with Save last, and a file tab has no worktree switch', async ({
		createWorkspace,
		mainWindow,
	}, testInfo) => {
		const moves = 'Move tab to worktree it creates';
		const card = mainWindow.getByRole('form', { name: 'Edit terminal tab' });
		const dialog = mainWindow.getByRole('dialog').filter({ has: card });
		await openTerminalEditWindow(mainWindow);
		await expect(card.getByLabel('Name', { exact: true })).toBeVisible();
		await expect(card.getByLabel('Tab icon')).toBeVisible();
		await expect(card.getByRole('slider', { name: 'Tab theme hue' })).toBeVisible();
		await expect(card.getByRole('switch')).toHaveText(['Track activity', moves]);
		await expect(settingsSwitch(mainWindow, moves)).toBeChecked();
		await expect(dialog.locator('.tds-dialog-actions button')).toHaveText([
			'Cancel',
			'Save',
		]);
		// The window is held dark, so it looks the same under a light system.
		for (const colorScheme of ['light', 'dark'] as const) {
			await mainWindow.emulateMedia({ colorScheme });
			await dialog.screenshot({
				animations: 'disabled',
				path: testInfo.outputPath(`edit-terminal-tab-${colorScheme}.png`),
			});
		}
		await mainWindow.emulateMedia({ colorScheme: null });
		await settingsSwitch(mainWindow, moves).click();
		await dialog.screenshot({
			animations: 'disabled',
			path: testInfo.outputPath('edit-terminal-tab-stays.png'),
		});
		await cancelEditWindow(mainWindow);

		// A file tab opens the same window. It creates no worktrees.
		const workspace = await createWorkspace({
			name: 'edit-file-tab',
			seed: { files: { 'notes.txt': 'hello\n' } },
		});
		await setProjectRoot(mainWindow, workspace.rootDir);
		await openFileExplorer(mainWindow);
		await fileExplorerItem(mainWindow, 'notes.txt').dblclick();
		const fileTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'notes.txt' });
		await fileTab.dblclick();
		await expect(card.getByRole('switch')).toHaveText(['Track activity']);
		await card.getByLabel('Name', { exact: true }).fill('Field notes');
		await submitEditWindow(mainWindow);
		await expect(
			mainWindow
				.locator('.project-workspace--active .terminal-tab-content')
				.filter({ hasText: 'Field notes' }),
		).toHaveCount(1);
	});

	test('keeps the terminal clear of the status bar', async ({ mainWindow }) => {
		const rows = visibleTerminalRoot(mainWindow).locator('.xterm-screen');
		const statusBar = mainWindow.locator('.workspace-status-bar');
		await expect(rows).toBeVisible();
		await expect(statusBar).toBeVisible();

		const rowsBox = await rows.boundingBox();
		const statusBarBox = await statusBar.boundingBox();
		if (!rowsBox || !statusBarBox) throw new Error('Expected both boxes');
		// The last terminal row must not sit flush on the bar.
		expect(
			statusBarBox.y - (rowsBox.y + rowsBox.height),
		).toBeGreaterThanOrEqual(8);
	});

	test('reorders terminal tabs when one is dragged and dropped', async ({
		mainWindow,
	}) => {
		await sendAppCommand(mainWindow, 'new-terminal');
		const terminalTabs = mainWindow.locator(
			'.project-workspace--active .terminal-tab-content',
		);
		await expect(terminalTabs).toHaveCount(2);
		const initialTitles = await terminalTabs
			.locator('.terminal-tab-title')
			.allTextContents();
		const firstBox = await terminalTabs.first().boundingBox();
		const secondBox = await terminalTabs.nth(1).boundingBox();
		if (!firstBox || !secondBox)
			throw new Error('Terminal tab drag geometry is unavailable');

		await mainWindow.mouse.move(
			firstBox.x + firstBox.width / 2,
			firstBox.y + firstBox.height / 2,
		);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(
			secondBox.x + secondBox.width - 4,
			secondBox.y + secondBox.height / 2,
			{ steps: 10 },
		);
		await mainWindow.mouse.up();

		await expect(terminalTabs.locator('.terminal-tab-title')).toHaveText([
			initialTitles[1]!,
			initialTitles[0]!,
		]);
	});

	// @covers workspace-and-project-tabs: Panel order is canonical
	test('keeps a terminal tab reorder across a reload while a file tab is open', async ({
		createWorkspace,
		mainWindow,
	}) => {
		const project = await createWorkspace({
			name: 'reorder-beside-file-tab',
			seed: { files: { 'notes.txt': 'beside the terminals\n' } },
		});
		await setProjectRoot(mainWindow, project.rootDir);
		await sendAppCommand(mainWindow, 'new-terminal');
		// The file tab shares the tab markup, so it is left out by name.
		const terminalTabs = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasNotText: 'notes.txt' });
		await expect(terminalTabs).toHaveCount(2);
		const terminalTitles = terminalTabs.locator('.terminal-tab-title');
		const initialTitles = await terminalTitles.allTextContents();
		await openFileExplorer(mainWindow);
		await fileExplorerItem(mainWindow, 'notes.txt').dblclick();
		await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(1);

		const firstBox = await requireBoundingBox(terminalTabs.first(), 'First tab');
		const secondBox = await requireBoundingBox(terminalTabs.nth(1), 'Second tab');
		// Onto the far half of the second tab, as a drop on the pane's left edge
		// would split it instead.
		await mainWindow.mouse.move(
			firstBox.x + firstBox.width / 2,
			firstBox.y + firstBox.height / 2,
		);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(
			secondBox.x + secondBox.width - 4,
			secondBox.y + secondBox.height / 2,
			{ steps: 10 },
		);
		await mainWindow.mouse.up();
		const reordered = [initialTitles[1]!, initialTitles[0]!];
		await expect(terminalTitles).toHaveText(reordered);
		await expect(
			mainWindow.locator('.project-workspace--active .dv-groupview'),
		).toHaveCount(1);
		// The Folders list shows the server's order, so this is the drop saved.
		await expect(
			mainWindow
				.getByRole('tree', { name: 'Folders' })
				.getByRole('treeitem', { name: /Terminal \d$/ }),
		).toHaveText(reordered);

		await mainWindow.reload();
		await expect(terminalTabs).toHaveCount(2, { timeout: 15_000 });
		await expect(terminalTitles).toHaveText(reordered);
	});

	test('inserts a Desktop file path when a native screenshot is dropped onto the terminal', async ({
		createWorkspace,
		mainWindow,
	}) => {
		const project = await createWorkspace({ name: 'terminal-drop-project' });
		const dropSource = await createWorkspace({ name: 'terminal-drop-source' });
		const screenshotPath = await dropSource.writeBinary(
			'CleanShot 2026-08-15 at 21.45.16@2x.png',
			new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
		);
		await setProjectRoot(mainWindow, project.rootDir);

		const picker = mainWindow.locator('#terminal-native-drop-source');
		await mainWindow.evaluate(() => {
			const input = document.createElement('input');
			input.id = 'terminal-native-drop-source';
			input.type = 'file';
			document.body.append(input);
		});
		await picker.setInputFiles(screenshotPath);

		const terminal = mainWindow.locator(
			'.project-workspace--active .terminal-panel:visible',
		);
		await terminal.evaluate((element) => {
			const file = (
				document.querySelector(
					'#terminal-native-drop-source',
				) as HTMLInputElement
			).files?.[0];
			if (!file)
				throw new Error('The native screenshot fixture is unavailable.');

			// The Desktop path bridge must resolve a native File before the renderer
			// attempts a browser upload. This recreates the observed failure mode:
			// native Finder drops cannot be uploaded, but their paths remain valid.
			Object.defineProperty(file, 'arrayBuffer', {
				value: () =>
					Promise.reject(new Error('native file bytes are unavailable')),
			});
			const transfer = new DataTransfer();
			transfer.items.add(file);
			element.dispatchEvent(
				new DragEvent('drop', {
					bubbles: true,
					cancelable: true,
					dataTransfer: transfer,
				}),
			);
		});

		const output = terminal.locator('.xterm-rows');
		await expect(output).toContainText(`'${screenshotPath}'`);
		await expect(output).not.toContainText(
			'[file drop failed:',
		);
	});

	// @covers terminal-workspace: Core terminal interactions
	test('docks a terminal into a right-hand pane', async ({ mainWindow }) => {
		await sendAppCommand(mainWindow, 'new-terminal');
		const workspace = mainWindow.locator(
			'.project-workspace--active .workspace',
		);
		const terminalTabs = workspace.locator('.terminal-tab-content');
		await expect(terminalTabs).toHaveCount(2);
		await expect(workspace.locator('.dv-groupview')).toHaveCount(1);

		const tabBox = await terminalTabs.nth(1).boundingBox();
		const workspaceBox = await workspace.boundingBox();
		if (!tabBox || !workspaceBox) {
			throw new Error('Terminal docking geometry is unavailable');
		}

		await mainWindow.mouse.move(
			tabBox.x + tabBox.width / 2,
			tabBox.y + tabBox.height / 2,
		);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(
			workspaceBox.x + workspaceBox.width * 0.85,
			workspaceBox.y + workspaceBox.height / 2,
			{ steps: 12 },
		);
		await mainWindow.mouse.up();

		await expect(workspace.locator('.dv-groupview')).toHaveCount(2);
		await expect(workspace.locator('.terminal-panel:visible')).toHaveCount(2);
	});

	test('terminal tab context menu closes the selected tab', async ({
		mainWindow,
	}) => {
		await sendAppCommand(mainWindow, 'new-terminal');
		const terminalTabs = mainWindow.locator(
			'.project-workspace--active .terminal-tab-content',
		);
		await expect(terminalTabs).toHaveCount(2);

		await terminalTabs.nth(1).click({ button: 'right' });
		await expect(contextMenuItem(mainWindow, 'Close')).toBeVisible();
		await expect(contextMenuItem(mainWindow, 'Open settings')).toBeVisible();
		await expect(contextMenuItem(mainWindow, 'Move to project')).toBeVisible();

		await contextMenuItem(mainWindow, 'Close').click();
		await expect(terminalTabs).toHaveCount(1);
	});

	test('terminal tab context menu adds an editable note above the terminal', async ({
		mainWindow,
	}) => {
		const terminalTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first();
		const terminalPanel = mainWindow
			.locator('.project-workspace--active .terminal-panel')
			.first();
		const note = terminalPanel.getByRole('textbox', { name: 'Terminal note' });

		const tabColor = await readCssVariableFromStyle(terminalTab, '--tab-color');

		await terminalTab.click({ button: 'right' });
		await expect(contextMenuItem(mainWindow, 'Add note')).toBeVisible();
		await contextMenuItem(mainWindow, 'Add note').click();

		await expect(note).toBeVisible();
		await expect(note).toBeFocused();
		await expect(
			readCssVariableFromStyle(terminalPanel, '--terminal-note-color'),
		).resolves.toBe(tabColor);

		await note.fill('Running the long build\nWatch for package warnings');
		await expect(note).toHaveValue(
			'Running the long build\nWatch for package warnings',
		);

		await terminalTab.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Remove note').click();
		await expect(note).toHaveCount(0);
	});

	test('terminal tab context menu opens settings and moves a tab to another project', async ({
		mainWindow,
	}) => {
		await mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first()
			.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Open settings').click();

		await expect(
			mainWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		).toBeVisible();
		await mainWindow.getByRole('textbox', { name: 'Name', exact: true }).fill('Move Me');
		await submitEditWindow(mainWindow);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-title'),
		).toHaveText('Move Me');

		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);

		await mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project$/ })
			.click();
		const tabToMove = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Move Me' })
			.first();
		await expect(tabToMove).toBeVisible();

		await tabToMove.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Move to project').click();
		await expect(contextMenuItem(mainWindow, 'Project 2')).toBeVisible();
		await contextMenuItem(mainWindow, 'Project 2').click();

		await expect(mainWindow.locator('.project-tab')).toHaveCount(2);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);
		await expect(
			mainWindow
				.locator('.project-workspace--active .terminal-tab-content')
				.filter({ hasText: 'Move Me' }),
		).toHaveCount(1);
	});

	test('preserves terminal scrollback when moving a tab to another project', async ({
		mainWindow,
	}) => {
		const marker = 'SCROLLBACK_MARKER_4242';
		const movedSessionId = await getActiveSessionId(mainWindow);

		// Emit a known line into the terminal so it lands in the main-process buffer.
		await writeToTerminal(mainWindow, `echo ${marker}\r`);
		await expect(
			mainWindow.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${movedSessionId}"] .xterm-rows`,
			),
		).toContainText(marker, {
			timeout: 15000,
		});

		// Move the terminal to a new project — its xterm panel is destroyed and
		// recreated, which must restore scrollback from the buffer (not start blank).
		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project$/ })
			.click();

		const tabToMove = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first();
		await tabToMove.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Move to project').click();
		await contextMenuItem(mainWindow, 'Project 2').click();

		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${movedSessionId}"] .xterm-rows`,
			),
		).toContainText(marker, {
			timeout: 15000,
		});
	});

	test('dropping a terminal tab on a project tab moves it into that project', async ({
		electronApp,
		mainWindow,
	}) => {
		const movedSessionId = await getActiveSessionId(mainWindow);
		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project$/ })
			.click();
		const windowCount = await electronApp.evaluate(
			({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
		);

		const targetTab = mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project 2$/ });
		await dragTerminalTabOver(
			mainWindow,
			mainWindow
				.locator('.project-workspace--active .terminal-tab-content')
				.first(),
			targetTab,
		);
		await expect(targetTab).toHaveClass(/project-tab--terminal-drop-target/);
		await mainWindow.mouse.up();

		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${movedSessionId}"]`,
			),
		).toHaveCount(1);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);
		await expect(
			mainWindow.locator('.project-tab--terminal-drop-target'),
		).toHaveCount(0);
		expect(
			await electronApp.evaluate(
				({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
			),
		).toBe(windowCount);
	});

	test('preserves terminal scrollback when a tab is dropped on another project', async ({
		mainWindow,
	}) => {
		const marker = 'DROP_SCROLLBACK_MARKER_4242';
		const movedSessionId = await getActiveSessionId(mainWindow);

		await writeToTerminal(mainWindow, `echo ${marker}\r`);
		await expect(
			mainWindow.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${movedSessionId}"] .xterm-rows`,
			),
		).toContainText(marker, {
			timeout: 15000,
		});

		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project$/ })
			.click();

		const targetTab = mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project 2$/ });
		await dragTerminalTabOver(
			mainWindow,
			mainWindow
				.locator('.project-workspace--active .terminal-tab-content')
				.first(),
			targetTab,
		);
		await expect(targetTab).toHaveClass(/project-tab--terminal-drop-target/);
		await mainWindow.mouse.up();

		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		// The same session, not a new one, and its scrollback came with it.
		await expect(
			mainWindow.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${movedSessionId}"] .xterm-rows`,
			),
		).toContainText(marker, {
			timeout: 15000,
		});
	});

	test('a terminal tab released on its own project or on Home stays where it was', async ({
		mainWindow,
	}) => {
		await sendAppCommand(mainWindow, 'new-terminal');
		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		const ownTab = mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project$/ });
		await ownTab.click();
		const terminalTabs = mainWindow.locator(
			'.project-workspace--active .terminal-tab-content',
		);
		await expect(terminalTabs).toHaveCount(2);
		const projectOrder = await mainWindow
			.locator('.project-tab-title')
			.allTextContents();

		for (const refusedTarget of [
			ownTab,
			mainWindow.locator('[data-terminay-home-control="true"]'),
		]) {
			await dragTerminalTabOver(mainWindow, terminalTabs.first(), refusedTarget);
			await expect(
				mainWindow.locator('.project-tab--terminal-drop-target'),
			).toHaveCount(0);
			await mainWindow.mouse.up();

			await expect(mainWindow.locator('.project-tab--active')).toHaveText(
				/^Project$/,
			);
			await expect(terminalTabs).toHaveCount(2);
			await expect(mainWindow.locator('.project-tab-title')).toHaveText(
				projectOrder,
			);
		}

		await mainWindow
			.locator('.project-tab')
			.filter({ hasText: /^Project 2$/ })
			.click();
		await expect(terminalTabs).toHaveCount(1);
	});

	test('new terminals inherit the active project tab color by default', async ({
		mainWindow,
	}) => {
		const activeProjectTab = mainWindow.locator('.project-tab--active');
		const terminalTabs = mainWindow.locator('.terminal-tab-content');
		const initialTerminal = terminalTabs.first();

		const projectColor = await readCssVariableFromStyle(
			activeProjectTab,
			'--project-color',
		);
		const initialTerminalColor = await readCssVariableFromStyle(
			initialTerminal,
			'--tab-color',
		);

		expect(initialTerminalColor).toBe(projectColor);

		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(terminalTabs).toHaveCount(2);

		const secondTerminalColor = await readCssVariableFromStyle(
			terminalTabs.nth(1),
			'--tab-color',
		);
		expect(secondTerminalColor).toBe(projectColor);
	});

	// @covers terminal-workspace: Protected emulator environment
	test('new terminals advertise the same true-color capability as the initial terminal', async ({
		mainWindow,
	}) => {
		const marker = 'terminay-colorterm-truecolor';

		await createTerminal(mainWindow);
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(2);
		await writeToTerminal(
			mainWindow,
			`printf '\\r\\n${marker}=%s\\r\\n' "\${COLORTERM-unset}"\r`,
		);

		await expect(
			mainWindow.locator(
				'.project-workspace--active .terminal-panel .xterm-rows',
			),
		).toContainText(`${marker}=truecolor`);
	});

	test('new terminals ask hyperlink-aware tools for OSC 8 links', async ({
		mainWindow,
	}) => {
		const marker = 'terminay-force-hyperlink';

		await createTerminal(mainWindow);
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(2);
		await writeToTerminal(
			mainWindow,
			`printf '\\r\\n${marker}=%s\\r\\n' "\${FORCE_HYPERLINK-unset}"\r`,
		);

		await expect(
			mainWindow.locator(
				'.project-workspace--active .terminal-panel .xterm-rows',
			),
		).toContainText(`${marker}=1`);
	});

	test('selects terminal text with a plain drag', async ({
		electronApp,
		mainWindow,
	}) => {
		const sessionId = await getActiveSessionId(mainWindow);
		const marker = 'terminay-selectable-text-424242';
		const modifier = process.platform === 'darwin' ? 'Meta' : 'Control+Shift';

		await electronApp.evaluate(({ clipboard }) => {
			clipboard.writeText('');
		});

		await writeToTerminalSession(
			mainWindow,
			sessionId,
			`printf '\\r\\n${marker}\\r\\n'\r`,
		);

		const line = mainWindow
			.locator(
				`.project-workspace--active .terminal-panel[data-terminay-terminal-session-id="${sessionId}"] .xterm-rows`,
			)
			.getByText(marker, { exact: true });
		await expect(line).toBeVisible();
		const box = await line.evaluate((element) => {
			const rect = element.getBoundingClientRect();
			return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
		});

		await mainWindow.mouse.move(box.x + 2, box.y + box.height / 2);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(box.x + box.width - 2, box.y + box.height / 2, {
			steps: 8,
		});
		await mainWindow.mouse.up();

		await expectRenderedTerminalSelection(mainWindow, sessionId);
		await mainWindow.keyboard.press(`${modifier}+C`);
		await expect
			.poll(() => electronApp.evaluate(({ clipboard }) => clipboard.readText()))
			.toContain('terminay-selectable-text');
	});

	// @covers terminal-workspace: Desktop clipboard preference order
	test('pastes a clipboard image as a Desktop temporary file path', async ({
		electronApp,
		mainWindow,
	}) => {
		const imagePng =
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg==';

		await electronApp.evaluate(async ({ clipboard, ClipboardItem }, png) => {
			await clipboard.write([
				new ClipboardItem({
					'image/png': new Blob([Buffer.from(png, 'base64')], {
						type: 'image/png',
					}),
				}),
			]);
		}, imagePng);

		await writeToTerminal(mainWindow, 'test -f ');
		await pressAsTheSystem(electronApp, 'V', ['control', 'shift']);
		await mainWindow.keyboard.type(
			" && printf 'terminay-clipboard-image-paste\\n'",
		);
		await mainWindow.keyboard.press('Enter');

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText('terminay-clipboard-image-paste');
	});

	test('pastes clipboard text larger than the terminal input queue', async ({
		electronApp,
		mainWindow,
	}) => {
		const pastedBytes = 70 * 1024;
		const command = `printf %s '${'x'.repeat(pastedBytes)}' | wc -c`;

		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, command);

		await mainWindow.locator('.terminal-panel').first().click();
		await expectTerminalInputFocused(mainWindow);
		await pressAsTheSystem(electronApp, 'V', ['control', 'shift']);
		const pasteProgress = mainWindow.locator('.terminal-paste-progress');
		await expect(pasteProgress).toBeVisible();
		await expect(
			pasteProgress.getByRole('button', { name: 'Stop' }),
		).toBeVisible();
		await expect
			.poll(async () =>
				pasteProgress.locator('progress').evaluate((element) => element.value),
			)
			.toBeGreaterThan(0);
		await mainWindow.keyboard.press('Enter');

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText(String(pastedBytes), { timeout: 20_000 });
		const stoppablePasteBytes = 512 * 1024;
		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, 'y'.repeat(stoppablePasteBytes));
		await pressAsTheSystem(electronApp, 'V', ['control', 'shift']);
		await expect(pasteProgress).toBeVisible();
		await expect
			.poll(async () =>
				pasteProgress.locator('progress').evaluate((element) => element.value),
			)
			.toBeGreaterThan(0);
		const firstProgressValue = await pasteProgress
			.locator('progress')
			.evaluate((element) => element.value);
		await expect
			.poll(async () =>
				pasteProgress.locator('progress').evaluate((element) => element.value),
			)
			.not.toBe(firstProgressValue);
		await pasteProgress.getByRole('button', { name: 'Stop' }).click();
		await expect(pasteProgress).toBeHidden({ timeout: 5_000 });
		await mainWindow.keyboard.press('Control+C');
	});

	// @covers terminal-workspace: Chunked clipboard paste with visible progress
	test('pastes clipboard text between the encoded frame limit and the input queue bound', async ({
		electronApp,
		mainWindow,
	}) => {
		// One write carries about 48.9 KiB once base64-encoded into its command
		// header, and the keyboard bound is 64 KiB: a paste in between must
		// still be chunked, not sent whole and detach the terminal.
		const pastedBytes = 55 * 1000;
		const command = `printf %s '${'m'.repeat(pastedBytes)}' | wc -c`;

		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, command);

		await mainWindow.locator('.terminal-panel').first().click();
		await expectTerminalInputFocused(mainWindow);
		await pressAsTheSystem(electronApp, 'V', ['control', 'shift']);
		// The Desktop paste reads the clipboard asynchronously: submit only once
		// the whole command has reached the shell's line.
		const rows = mainWindow.locator('.project-workspace--active .xterm-rows');
		await expect(rows).toContainText("' | wc -c", { timeout: 20_000 });
		await mainWindow.keyboard.press('Enter');

		await expect(rows).toContainText(String(pastedBytes), { timeout: 20_000 });
		await expect(mainWindow.getByText('header exceeds limit')).toHaveCount(0);
		await expect(
			mainWindow.locator('.terminal-paste-progress'),
		).toBeHidden({ timeout: 5_000 });
		await writeToTerminal(mainWindow, "printf 'still-attached-%s\\n' 1025\r");
		await expect(rows).toContainText('still-attached-1025');
	});

	// Skip at collection so Linux workers never launch the macOS fixtures.
	const macPasteTest = process.platform === 'darwin' ? test : test.skip;
	macPasteTest('pastes clipboard text with macOS Cmd+V', async ({
		electronApp,
		mainWindow,
	}) => {
		const marker = 'terminay-macos-clipboard-paste-424242';

		await electronApp.evaluate(({ clipboard }, value) => {
			clipboard.writeText(value);
		}, marker);
		await expect(
			electronApp.evaluate(({ clipboard }) => clipboard.readText()),
		).resolves.toBe(marker);

		await mainWindow.locator('.terminal-panel').first().click();
		await expectTerminalInputFocused(mainWindow);
		await pressAsTheSystem(electronApp, 'V', ['meta']);

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText(marker);
	});

	macPasteTest('pastes a clipboard image with macOS Cmd+V', async ({
		electronApp,
		mainWindow,
	}) => {
		const imagePng =
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg==';

		await electronApp.evaluate(({ clipboard, nativeImage }, png) => {
			clipboard.writeImage(
				nativeImage.createFromBuffer(Buffer.from(png, 'base64')),
			);
		}, imagePng);

		await writeToTerminal(mainWindow, 'test -f ');
		await pressAsTheSystem(electronApp, 'V', ['meta']);
		await mainWindow.keyboard.type(
			" && printf 'terminay-macos-clipboard-image-paste\\n'",
		);
		await mainWindow.keyboard.press('Enter');

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText('terminay-macos-clipboard-image-paste');
	});

	macPasteTest('pastes a clipboard image through native Edit Paste on macOS', async ({
		electronApp,
		mainWindow,
	}) => {
		const imagePng =
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL9WQAAAABJRU5ErkJggg==';

		await electronApp.evaluate(({ clipboard, nativeImage }, png) => {
			clipboard.writeImage(
				nativeImage.createFromBuffer(Buffer.from(png, 'base64')),
			);
		}, imagePng);

		await writeToTerminal(mainWindow, 'test -f ');
		await chooseEditPaste(electronApp);
		await mainWindow.keyboard.type(
			" && printf 'terminay-macos-native-image-paste\\n'",
		);
		await mainWindow.keyboard.press('Enter');

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText('terminay-macos-native-image-paste');
	});

	test('accepts keyboard input after a terminal click', async ({
		mainWindow,
	}) => {
		const marker = 'terminay-click-type-424242';
		await mainWindow.evaluate(() => {
			if (document.activeElement instanceof HTMLElement) {
				document.activeElement.blur();
			}
		});

		await mainWindow.locator('.terminal-panel').first().click();
		await expectTerminalInputFocused(mainWindow);
		await mainWindow.keyboard.type(marker);

		await expect(
			mainWindow.locator('.project-workspace--active .xterm-rows'),
		).toContainText(marker);
	});

	test('edits the active terminal tab title and hue', async ({
		mainWindow,
	}) => {
		const terminalTabs = mainWindow.locator('.terminal-tab-content');
		const initialTabCount = await terminalTabs.count();

		const editWindow = await openTerminalEditWindow(mainWindow);
		await expect(
			editWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		).toBeVisible();
		await expect(terminalTabs).toHaveCount(initialTabCount);

		await editWindow.getByRole('textbox', { name: 'Name', exact: true }).fill('Build Shell');
		const iconInput = editWindow.getByLabel('Tab icon');
		await iconInput.fill('ZZ');
		await expect(iconInput).toHaveValue('Z');
		await iconInput.fill('B');
		await editWindow.locator('.hue-slider').fill('30');
		await submitEditWindow(editWindow);

		const updatedTab = mainWindow.locator('.terminal-tab-content').first();
		await expect(updatedTab.locator('.terminal-tab-title')).toHaveText(
			'Build Shell',
		);
		await expect(updatedTab.locator('.terminal-tab-emoji')).toHaveText('B');
		await expect(updatedTab).toHaveAttribute('data-has-color', 'true');
		await expectTerminalInputFocused(mainWindow);
	});

	test('terminal edit window focuses the title and saves it with Enter', async ({
		mainWindow,
	}) => {
		const editWindow = await openTerminalEditWindow(mainWindow);
		const titleInput = editWindow.getByRole('textbox', { name: 'Name', exact: true });

		await expect(
			editWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		).toBeVisible();
		await expect(titleInput).toBeFocused();
		await expect
			.poll(async () =>
				titleInput.evaluate((input) => {
					const title = input as HTMLInputElement;
					return (
						title.selectionStart === 0 &&
						title.selectionEnd === title.value.length
					);
				}),
			)
			.toBe(true);

		await titleInput.fill('Keyboard Shell');
		await titleInput.press('Enter');
		await expect(
			editWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		).toHaveCount(0);

		await expect(
			mainWindow
				.locator('.project-workspace--active .terminal-tab-content--active')
				.locator('.terminal-tab-title'),
		).toHaveText('Keyboard Shell');
		await expectTerminalInputFocused(mainWindow);
	});

	// @covers settings-shortcuts-and-desktop-integration: Web route parity for menu and editing actions
	// @covers terminal-workspace: Tab identity, styling, and actions
	test('double-clicking a terminal tab opens one in-page editor for the active project tab', async ({
		electronApp,
		mainWindow,
	}) => {
		const firstProjectEditWindow = await openTerminalEditWindow(mainWindow);
		await firstProjectEditWindow
			.getByRole('textbox', { name: 'Name', exact: true })
			.fill('Wrong Project Shell');
		await submitEditWindow(firstProjectEditWindow);

		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);

		const activeTerminalTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.first();
		await expect(activeTerminalTab.locator('.terminal-tab-title')).toHaveText(
			'Terminal 1',
		);

		const windowCountBeforeEdit = await electronApp.evaluate(
			({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
		);

		await activeTerminalTab.dblclick();
		const editWindow = mainWindow;

		await expect(
			editWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		).toBeVisible();
		// Nobody has named this terminal: the field is empty and offers the
		// title the tab shows.
		const nameField = editWindow.getByRole('textbox', {
			name: 'Name',
			exact: true,
		});
		await expect(nameField).toHaveValue('');
		await expect(nameField).toHaveAttribute('placeholder', 'Terminal 1');
		// Any window the double-click asked for has been made by now.
		await hostRoundTrip(mainWindow);
		expect(
			await electronApp.evaluate(
				({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
			),
		).toBe(windowCountBeforeEdit);

		await cancelEditWindow(editWindow);
	});

	// @covers settings-shortcuts-and-desktop-integration: Web route parity for menu and editing actions
	// @covers terminal-workspace: Tab identity, styling, and actions
	test('long-pressing a terminal tab opens the in-page editor', async ({
		mainWindow,
	}) => {
		const activeTerminalTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content--active')
			.first();
		await expect(activeTerminalTab).toBeVisible();
		await longPress(
			activeTerminalTab,
			mainWindow.getByRole('heading', { name: 'Edit terminal tab' }),
		);
		await cancelEditWindow(mainWindow);
	});

	// @covers terminal-workspace: Core terminal interactions
	// @covers terminal-workspace: The chrome around a terminal uses shared parts
	test('opens terminal search and navigates between matches', async ({
		mainWindow,
	}) => {
		await mainWindow.locator('.terminal-panel').first().click();
		await writeToTerminal(
			mainWindow,
			"printf '\\164\\145\\162\\155\\151\\156\\141\\171\\055\\163\\145\\141\\162\\143\\150\\055\\150\\151\\164\\nother-line\\n\\164\\145\\162\\155\\151\\156\\141\\171\\055\\163\\145\\141\\162\\143\\150\\055\\150\\151\\164\\n'\r",
		);

		await mainWindow.locator('.terminal-panel').first().click();
		const grid = mainWindow
			.locator('.terminal-panel')
			.first()
			.locator('.terminal-panel-root');
		const gridSize = async () => ({
			cols: await grid.getAttribute('data-terminal-cols'),
			rows: await grid.getAttribute('data-terminal-rows'),
		});
		const sizeBeforeSearch = await gridSize();
		await mainWindow.keyboard.press(
			process.platform === 'darwin' ? 'Meta+F' : 'Control+F',
		);

		const search = mainWindow.getByRole('search', {
			name: 'Search terminal output',
		});
		await expect(search).toBeVisible();

		const input = search.getByLabel('Find in terminal');
		await input.fill('terminay-search-hit');
		// Previous and Next say so in words, beside Close.
		await expect(search.getByLabel('Previous match')).toHaveText('Previous');
		await expect(search.getByLabel('Next match')).toHaveText('Next');
		await expect(search.getByLabel('Close search')).toBeVisible();
		// The bar does not resize the terminal.
		expect(await gridSize()).toEqual(sizeBeforeSearch);

		const initialCount = await expect
			.poll(
				async () =>
					await search.locator('.terminal-search-count').textContent(),
			)
			.toMatch(/^[12]\/2$/)
			.then(() => search.locator('.terminal-search-count').textContent());

		const currentMatch = initialCount ?? '1/2';
		const nextMatch = currentMatch === '1/2' ? '2/2' : '1/2';

		await search.getByLabel('Next match').click();
		await expect(search.locator('.terminal-search-count')).toHaveText(
			nextMatch,
		);

		await search.getByLabel('Previous match').click();
		await expect(search.locator('.terminal-search-count')).toHaveText(
			currentMatch,
		);

		await search.getByLabel('Close search').click();
		await expect(search).toBeHidden();
	});

	// @covers terminal-workspace: Terminal link and input safety
	test('terminal links only open on modifier click', async ({
		electronApp,
		mainWindow,
	}) => {
		const sessionId = await getActiveSessionId(mainWindow);
		const linkUrl = 'https://example.com/terminay-link-test';
		const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

		await using links = await captureExternalLinks(electronApp);

		await writeToTerminalSession(
			mainWindow,
			sessionId,
			`printf '\\r\\n${linkUrl}\\r\\n'\r`,
		);

		const link = mainWindow
			.locator('.xterm-rows')
			.getByText(linkUrl, { exact: true });
		await expect(link).toBeVisible();
		const linkBox = await requireBoundingBox(link, 'Terminal link');
		const terminalBox = await requireBoundingBox(
			mainWindow.locator('.terminal-panel').first(),
			'Terminal',
		);
		const linkCenter = {
			x: linkBox.x + linkBox.width / 2,
			y: linkBox.y + linkBox.height / 2,
		};
		const moveTarget = {
			x: Math.min(terminalBox.x + terminalBox.width - 20, linkCenter.x + 240),
			y: Math.min(terminalBox.y + terminalBox.height - 20, linkCenter.y + 60),
		};

		await mainWindow.mouse.click(linkCenter.x, linkCenter.y);
		await expect.poll(() => links.jsonValue()).toEqual([]);

		await mainWindow.keyboard.down(modifier);
		await mainWindow.mouse.click(linkCenter.x, linkCenter.y);
		await mainWindow.keyboard.up(modifier);
		await expect.poll(() => links.jsonValue()).toEqual([linkUrl]);

		await mainWindow.mouse.move(moveTarget.x, moveTarget.y);
		await mainWindow.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		await expectNoRenderedTerminalSelection(mainWindow);
	});

	test('http terminal links open on modifier click', async ({
		electronApp,
		mainWindow,
	}) => {
		const sessionId = await getActiveSessionId(mainWindow);
		const linkUrl = 'http://example.com/terminay-link-test';
		const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

		await using links = await captureExternalLinks(electronApp);

		await writeToTerminalSession(
			mainWindow,
			sessionId,
			`printf '\\r\\n${linkUrl}\\r\\n'\r`,
		);

		const link = mainWindow
			.locator('.xterm-rows')
			.getByText(linkUrl, { exact: true });
		await expect(link).toBeVisible();
		const linkBox = await requireBoundingBox(link, 'Terminal HTTP link');
		const linkCenter = {
			x: linkBox.x + linkBox.width / 2,
			y: linkBox.y + linkBox.height / 2,
		};

		await mainWindow.keyboard.down(modifier);
		await mainWindow.mouse.click(linkCenter.x, linkCenter.y);
		await mainWindow.keyboard.up(modifier);
		await expect.poll(() => links.jsonValue()).toEqual([linkUrl]);
	});

	test('modifier-clicking OSC links does not leave terminal selection armed', async ({
		electronApp,
		mainWindow,
	}) => {
		const sessionId = await getActiveSessionId(mainWindow);
		const linkUrl = 'https://example.com/terminay-osc-link-test';
		const linkText = linkUrl;
		const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

		await using links = await captureExternalLinks(electronApp);

		await writeToTerminalSession(
			mainWindow,
			sessionId,
			`printf '\\r\\n\\033]8;;${linkUrl}\\007${linkText}\\033]8;;\\007\\r\\nplain text after osc link\\r\\n'\r`,
		);

		const link = mainWindow
			.locator('.xterm-rows')
			.getByText(linkText, { exact: true });
		await expect(link).toBeVisible();
		const linkBox = await requireBoundingBox(link, 'Terminal OSC link');
		const terminalBox = await requireBoundingBox(
			mainWindow.locator('.terminal-panel').first(),
			'Terminal',
		);

		const linkCenter = {
			x: linkBox.x + linkBox.width / 2,
			y: linkBox.y + linkBox.height / 2,
		};
		const moveTarget = {
			x: Math.min(terminalBox.x + terminalBox.width - 20, linkCenter.x + 240),
			y: Math.min(terminalBox.y + terminalBox.height - 20, linkCenter.y + 60),
		};

		await mainWindow.keyboard.down(modifier);
		await mainWindow.mouse.click(linkCenter.x, linkCenter.y);
		await mainWindow.keyboard.up(modifier);
		await expect.poll(() => links.jsonValue()).toEqual([linkUrl]);

		await mainWindow.mouse.move(moveTarget.x, moveTarget.y);
		await mainWindow.evaluate(
			() =>
				new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				),
		);
		await expectNoRenderedTerminalSelection(mainWindow);
	});

	test('external renderer navigations are denied without invoking the native shell', async ({
		electronApp,
		mainWindow,
	}) => {
		const linkUrl = 'https://example.com/terminay-navigation-test';

		await using links = await captureExternalLinks(electronApp);

		const initialUrl = mainWindow.url();
		await mainWindow.evaluate((url) => {
			window.location.href = url;
		}, linkUrl);

		await expect.poll(() => links.jsonValue()).toEqual([]);
		await expect.poll(async () => mainWindow.url()).toBe(initialUrl);
	});

	test('terminal activity overview jumps to inactive terminals across projects', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const finish = await commandGate(userDataDir);
		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);
		await mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 2' })
			.click();
		const backgroundSessionId = await mainWindow
			.getByRole('textbox', { name: 'Terminal input' })
			.evaluate((input) =>
				input
					.closest('.terminal-panel')
					?.getAttribute('data-terminay-terminal-session-id'),
			);
		if (!backgroundSessionId)
			throw new Error('Terminal 2 session id is unavailable');
		const finishing = `${finish.wait}; printf 'overview-activity-%s\\n' hit; printf '\\033]9;4;0;\\007'`;
		await writeToTerminalSession(
			mainWindow,
			backgroundSessionId,
			`${finishing}\r`,
		);
		await commandArrived(electronApp, backgroundSessionId, finishing);

		await mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 1' })
			.click();

		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(1);
		// The new shell's prompt is raw output. On a held clock, a prompt that
		// lands after the last advance would stay "working" for good.
		await expect(
			mainWindow.locator(
				'.project-workspace--active .terminal-panel:visible .xterm-rows',
			),
		).toContainText('$');
		// The work finishes once the typing is long past, with another project
		// in front, and its notification stays for the whole settle period.
		const clock = serverClock(electronApp);
		await clock.advance(INPUT_WINDOW_MS);
		await finish.open();
		await expect
			.poll(() => clock.output(backgroundSessionId))
			.toContain('overview-activity-hit');
		await expect.poll(async () => (await clock.notifications()).pending).toBe(1);
		await endSettlePeriod(electronApp);

		const activityButton = mainWindow.getByRole('button', {
			name: /^Notifications/,
		});
		await expect(activityButton).toBeVisible();
		// The header count is a true circle with the number centred inside it.
		const headerPill = mainWindow.locator('.notifications-count');
		await expect(headerPill).toHaveText('1');
		await expect(headerPill).toHaveAttribute('data-digits', '1');
		const headerPillBox = await headerPill.boundingBox();
		if (!headerPillBox) throw new Error('Expected header pill geometry');
		expect(Math.abs(headerPillBox.width - headerPillBox.height)).toBeLessThan(
			1,
		);

		// The background project tab carries a single per-project dot; the
		// active project has nothing pending so it shows none.
		const backgroundProjectTab = mainWindow.locator(
			'.project-tab:not(.project-tab--active)',
		);
		const projectBadge = backgroundProjectTab.locator(
			'.project-tab-activity-dot',
		);
		await expect(projectBadge).toHaveCount(1);
		await expect(projectBadge).toHaveClass(
			/project-tab-activity-dot--unviewed/,
		);
		await expect(projectBadge).toHaveAttribute(
			'aria-label',
			'1 terminal, finished',
		);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-activity-dot'),
		).toHaveCount(0);
		// It is the terminal tab's own dot — same glyph, no number — and it
		// leads the title.
		await expect(projectBadge).toHaveText('');
		const glyphBox = await projectBadge
			.locator('.agent-status-indicator__glyph')
			.boundingBox();
		if (!glyphBox) throw new Error('Expected project dot geometry');
		expect(Math.abs(glyphBox.width - 7)).toBeLessThan(1);
		expect(Math.abs(glyphBox.width - glyphBox.height)).toBeLessThan(1);
		const titleBox = await backgroundProjectTab
			.locator('.project-tab-title')
			.boundingBox();
		if (!titleBox) throw new Error('Expected project title geometry');
		expect(glyphBox.x + glyphBox.width).toBeLessThanOrEqual(titleBox.x);

		// The dot is inert: pressing it activates the project like the tab.
		await projectBadge.click();
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project',
		);
		await expect(mainWindow.locator('.project-tab--active')).not.toContainText(
			'Project 2',
		);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-activity-dot'),
		).toHaveCount(1);
		await mainWindow
			.locator('.project-tab:not(.project-tab--active)')
			.filter({ hasText: 'Project 2' })
			.click();
		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project 2',
		);

		await activityButton.click();
		const activityMenu = mainWindow.getByRole('menu', {
			name: 'Notifications',
		});
		await expect(activityMenu).toBeVisible();

		const backgroundItem = activityMenu
			.locator('.tds-notification')
			.filter({
				hasText: 'Terminal 2',
			});
		await expect(backgroundItem).toContainText('Project');
		await expect(backgroundItem).toHaveAttribute('data-outcome', 'done');

		await backgroundItem.locator('.tds-row-press').click();

		await expect(mainWindow.locator('.project-tab--active')).toContainText(
			'Project',
		);
		await expect(
			mainWindow.locator(
				'.project-workspace--active .terminal-tab-content--active .terminal-tab-title',
			),
		).toHaveText('Terminal 2');
		await expect(activityMenu).toHaveCount(0);
		// Activating the row is viewing the terminal, so its notification clears
		// while the control itself stays in the header.
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
		await expect(activityButton).toBeVisible();
	});

	test('terminal activity overview uses the same recent-input suppression as tab status dots', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const clock = serverClock(electronApp);
		const reply = await commandGate(userDataDir);
		const firstSessionId = await getActiveSessionId(mainWindow);
		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);

		const quickTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 2' });
		const firstTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 1' });

		await quickTab.click();
		const quickSessionId = await getActiveSessionId(mainWindow);
		const quick = `${reply.wait}; printf 'quick-activity-%s\\n' suppressed`;
		await writeToTerminalSession(mainWindow, quickSessionId, `${quick}\r`);
		await commandArrived(electronApp, quickSessionId, quick);

		// The reply comes once the user has left the tab, still inside the
		// second after their own typing.
		await firstTab.click();
		await expectSessionFocused(mainWindow, firstSessionId);
		await reply.open();
		await expect
			.poll(() => clock.output(quickSessionId))
			.toContain('quick-activity-suppressed');
		expect(await clock.activity(quickSessionId)).toMatchObject({
			acknowledged: true,
			attention: false,
		});
		expect((await clock.activity(quickSessionId))?.status).not.toBe('working');
		expect(await clock.notifications()).toMatchObject({ pending: 0 });
		await expect(quickTab).toHaveAttribute('data-terminal-activity', 'viewed');
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);

		// Past the second in which it was the user's, it is still theirs, and
		// nothing is held to be announced.
		await clock.advance(INPUT_WINDOW_MS + 100);
		expect(await clock.activity(quickSessionId)).toMatchObject({
			acknowledged: true,
			attention: false,
		});
		expect(await clock.notifications()).toMatchObject({
			pending: 0,
			published: 0,
		});
		await expect(quickTab).toHaveAttribute('data-terminal-activity', 'viewed');
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
	});

	test('terminal activity ignores output immediately after leaving a tab', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const clock = serverClock(electronApp);
		const noise = await commandGate(userDataDir);
		const firstSessionId = await getActiveSessionId(mainWindow);
		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);

		const quietTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 2' });
		const firstTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 1' });

		await quietTab.click();
		const quietSessionId = await getActiveSessionId(mainWindow);
		// Whatever the new terminal started with is long past.
		await clock.advance(INPUT_WINDOW_MS + 100);
		const command = `${noise.wait}; printf 'focus-change-%s\\n' noise`;
		await writeToTerminalSession(mainWindow, quietSessionId, `${command}\r`);
		await commandArrived(electronApp, quietSessionId, command);

		// Output arriving just after the user has left the tab.
		await firstTab.click();
		await expectSessionFocused(mainWindow, firstSessionId);
		await noise.open();
		await expect
			.poll(() => clock.output(quietSessionId))
			.toContain('focus-change-noise');
		expect(await clock.activity(quietSessionId)).toMatchObject({
			acknowledged: true,
			attention: false,
		});
		expect(await clock.notifications()).toMatchObject({ pending: 0 });
		await expect(quietTab).toHaveAttribute('data-terminal-activity', 'viewed');
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
	});

	// @covers terminal-activity-signals: Output that follows user input is not raw-output activity
	test('typing into a terminal does not show it as working, and a command that keeps printing does', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const clock = serverClock(electronApp);
		const tick = await commandGate(userDataDir);
		const sessionId = await getActiveSessionId(mainWindow);
		// The tab hides its working indicator by default; the sidebar row shows
		// the server's status as it is.
		const status = mainWindow.locator(
			`[data-folder-terminal-session="${sessionId}"] .folders-tree__status`,
		);
		const serverStatus = async () =>
			(await clock.activity(sessionId))?.status;
		// Let the first prompt's own working period lapse before typing.
		await clock.advance(INPUT_QUIET_MS);
		await expect.poll(serverStatus).not.toBe('working');
		await expect(status).not.toHaveAttribute('data-agent-state', 'working');

		const loop = `for i in 1 2 3; do ${tick.wait}; printf 'typing-%s\\n' tick; done`;
		const head = 'for i in 1 2 3;';
		await writeToTerminalSession(mainWindow, sessionId, head);
		await expect.poll(() => clock.input(sessionId)).toContain(head);
		// Each key is typed half a second after the last, so the typing goes on
		// for far longer than the second its echo is the user's. After each
		// key's echo has been taken in, the server and the row say it is not
		// working.
		let typed = head;
		for (const key of loop.slice(head.length)) {
			await clock.advance(INPUT_WINDOW_MS / 2);
			const before = (await clock.output(sessionId)).length;
			await mainWindow.keyboard.type(key);
			typed += key;
			await expect
				.poll(() => clock.input(sessionId))
				.toContain(typed);
			await expect
				.poll(async () => (await clock.output(sessionId)).length)
				.toBeGreaterThan(before);
			expect(await serverStatus()).not.toBe('working');
		}
		await expect(status).not.toHaveAttribute('data-agent-state', 'working');

		await mainWindow.keyboard.press('Enter');
		await commandArrived(electronApp, sessionId, loop);
		// Printing well after the typing is work.
		await clock.advance(INPUT_WINDOW_MS);
		await tick.open();
		await expect
			.poll(() => clock.output(sessionId))
			.toContain('typing-tick');
		await expect.poll(serverStatus).toBe('working');
		await expect(status).toHaveAttribute('data-agent-state', 'working');
	});

	// @covers terminal-activity-signals: Activity settings
	test('terminal tab settings can disable activity indicators for one tab', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const clock = serverClock(electronApp);
		const later = await commandGate(userDataDir);
		const firstSessionId = await getActiveSessionId(mainWindow);
		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-tab-content'),
		).toHaveCount(2);

		const quietTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 2' });
		const firstTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content')
			.filter({ hasText: 'Terminal 1' });

		await quietTab.click();
		const quietSessionId = await getActiveSessionId(mainWindow);
		// The command is typed first and prints only once the test opens its
		// gate, after activity is turned off for the tab.
		const command = `${later.wait}; printf 'quiet-activity-%s\\n' hidden`;
		await writeToTerminalSession(mainWindow, quietSessionId, `${command}\r`);
		await commandArrived(electronApp, quietSessionId, command);

		await quietTab.click({ button: 'right' });
		await contextMenuItem(mainWindow, 'Open settings').click();
		const activitySwitch = settingsSwitch(mainWindow, 'Track activity');
		await expect(activitySwitch).toBeChecked();
		await activitySwitch.uncheck();
		await submitEditWindow(mainWindow);
		// Closing the editor gives the terminal it edited its focus back; the
		// user moves on from there.
		await expectSessionFocused(mainWindow, quietSessionId);

		// Output once the typing is long past, with the user on another tab,
		// and then a whole settle period.
		await firstTab.click();
		await expectSessionFocused(mainWindow, firstSessionId);
		await clock.advance(INPUT_WINDOW_MS + 200);
		await later.open();
		await expect
			.poll(() => clock.output(quietSessionId))
			.toContain('quiet-activity-hidden');
		await endSettlePeriod(electronApp);

		await expect(quietTab).toHaveAttribute('data-terminal-activity', 'viewed');
		expect(await clock.notifications()).toMatchObject({ published: 0 });
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
	});

	test('active terminal tabs do not keep a finished indicator after structured completion', {
		tag: HELD_SERVER_CLOCK,
	}, async ({ electronApp, mainWindow, userDataDir }) => {
		const clock = serverClock(electronApp);
		const done = await commandGate(userDataDir);
		const sessionId = await getActiveSessionId(mainWindow);
		const activeTab = mainWindow
			.locator('.project-workspace--active .terminal-tab-content--active')
			.first();
		const finishedIndicator = activeTab.locator(
			'.agent-status-indicator[data-agent-state="done"]',
		);

		const command = `${done.wait}; printf '\\033]9;4;0;\\007'; printf 'structured-%s\\n' done`;
		await mainWindow.locator('.terminal-panel').first().click();
		await mainWindow.keyboard.type(command);
		await mainWindow.keyboard.press('Enter');
		await commandArrived(electronApp, sessionId, command);
		// The completion comes once the typing is long past, in the terminal
		// the user is looking at.
		await clock.advance(INPUT_QUIET_MS);
		await done.open();
		await expect
			.poll(() => clock.output(sessionId))
			.toContain('structured-done');
		await endSettlePeriod(electronApp);

		await expect(activeTab).toHaveAttribute('data-terminal-activity', 'viewed');
		await expect(finishedIndicator).toHaveCount(0);
		await expect(
			mainWindow.locator('.project-tab--active .project-tab-activity-dot'),
		).toHaveCount(0);
	});

	test('auto-closes a terminal tab on successful exit when enabled', async ({
		appHarness,
		mainWindow,
	}) => {
		const settingsWindow = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'shell-lifecycle',
		});
		await settingsSwitch(settingsWindow, 'Close tabs on successful exit').check();
		await expect(settingsWindow.locator('.settings-status')).toContainText(
			'Saved',
		);
		await settingsWindow.close();

		await createTerminal(mainWindow);
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(2);

		await writeToTerminal(mainWindow, 'exit\r');

		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1);
	});

	test('closes an exited terminal tab without breaking a sibling live terminal', async ({
		mainWindow,
	}) => {
		const liveSessionId = await getActiveSessionId(mainWindow);
		await sendAppCommand(mainWindow, 'new-terminal');
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(2);
		await expect
			.poll(async () => getActiveSessionId(mainWindow))
			.not.toBe(liveSessionId);

		const exitedSessionId = await getActiveSessionId(mainWindow);
		const exitedPanel = mainWindow.locator(
			`.terminal-panel[data-terminay-terminal-session-id="${exitedSessionId}"]`,
		);
		await expect(exitedPanel.locator('.xterm-rows')).toContainText('$', {
			timeout: 10_000,
		});
		await writeToTerminalSession(mainWindow, exitedSessionId, 'exit\r');
		await expect(exitedPanel.locator('.xterm-rows')).toContainText(
			'process exited',
			{ timeout: 10_000 },
		);
		await expect(
			mainWindow.getByRole('button', { name: 'Retry connection' }),
		).toHaveCount(0);

		await mainWindow
			.locator('.dv-tab:visible')
			.filter({ hasText: 'Terminal 2' })
			.getByLabel('Close terminal')
			.click();
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(1, {
			timeout: 8_000,
		});
		await expect(
			mainWindow
				.getByRole('alert')
				.filter({ hasText: 'Workspace synchronization failed' }),
		).toHaveCount(0);

		const remaining = mainWindow.locator('.terminal-panel:visible');
		await expect(remaining).toHaveAttribute(
			'data-terminay-terminal-session-id',
			liveSessionId,
		);
		const marker = `sibling-live-${Date.now()}`;
		await writeToTerminal(mainWindow, `printf '${marker}\\n'\r`);
		await expect(remaining.locator('.xterm-rows')).toContainText(marker, {
			timeout: 8_000,
		});
	});

	test('tapping the xterm surface focuses the helper textarea', async ({
		mainWindow,
	}) => {
		await expect(visibleTerminalRoot(mainWindow)).toBeVisible();
		await blurTerminalInput(mainWindow);
		await tapTerminalSurface(mainWindow);
		await expectTerminalInputFocused(mainWindow);
	});

	test('dragging across the xterm surface does not focus the helper textarea', async ({
		mainWindow,
	}) => {
		await expect(visibleTerminalRoot(mainWindow)).toBeVisible();
		await blurTerminalInput(mainWindow);
		await dragTerminalSurface(mainWindow);
		await expect
			.poll(async () =>
				mainWindow.evaluate(
					() =>
						document.activeElement?.classList.contains(
							'xterm-helper-textarea',
						) ?? false,
				),
			)
			.toBe(false);
	});

	test('dragging the terminal does not suppress buffer scrolling', async ({
		mainWindow,
	}) => {
		const panel = mainWindow.locator(
			'.project-workspace--active .terminal-panel:visible',
		);
		const rows = panel.locator('.xterm-rows');
		await writeToTerminal(
			mainWindow,
			'seq 1 80 | while read line; do printf \'scroll-line-%s\\n\' "$line"; done\r',
		);
		await expect(rows).toContainText('scroll-line-80', { timeout: 10_000 });

		const before = await rows.locator('div').first().innerText();
		await dragTerminalSurface(mainWindow);
		const dragDidNotCancel = await visibleTerminalRoot(mainWindow).evaluate(
			(root) => {
				let prevented = false;
				const onMove = (event: Event) => {
					prevented = event.defaultPrevented;
				};
				root.addEventListener('pointermove', onMove);
				root.dispatchEvent(
					new PointerEvent('pointermove', {
						bubbles: true,
						cancelable: true,
						clientX: 20,
						clientY: 80,
						isPrimary: true,
						pointerId: 1,
						pointerType: 'touch',
					}),
				);
				root.removeEventListener('pointermove', onMove);
				return !prevented;
			},
		);
		expect(dragDidNotCancel).toBe(true);

		await visibleTerminalRoot(mainWindow).hover();
		await mainWindow.mouse.wheel(0, -1200);
		await expect
			.poll(async () => rows.locator('div').first().innerText())
			.not.toBe(before);
	});

	// @covers terminal-workspace: Touch input and software keyboard accessory
	test('scrolling a focused terminal neither blurs it nor dismisses the accessory row', async ({
		mainWindow,
	}) => {
		await expectTerminalInputFocused(mainWindow);
		const accessoryShown = await mainWindow.evaluate(() => {
			const viewport = window.visualViewport;
			if (viewport === null) return false;
			try {
				const reduced = Math.max(120, viewport.height - 240);
				Object.defineProperty(viewport, 'height', {
					configurable: true,
					get: () => reduced,
				});
				viewport.dispatchEvent(new Event('resize'));
				return true;
			} catch {
				return false;
			}
		});
		if (accessoryShown) {
			await expect(
				mainWindow.locator('.terminal-mobile-keyboard-accessory'),
			).toHaveCount(1);
		}

		await dragTerminalSurface(mainWindow);
		await expectTerminalInputFocused(mainWindow);
		if (accessoryShown) {
			await expect(
				mainWindow.locator('.terminal-mobile-keyboard-accessory'),
			).toHaveCount(1);
		}
	});

	test('the accessory row is shown only while the keyboard is up for the terminal', async ({
		mainWindow,
	}) => {
		await expectTerminalInputFocused(mainWindow);
		const accessoryShown = await mainWindow.evaluate(() => {
			const viewport = window.visualViewport;
			if (viewport === null) return false;
			try {
				const reduced = Math.max(120, viewport.height - 240);
				Object.defineProperty(viewport, 'height', {
					configurable: true,
					get: () => reduced,
				});
				viewport.dispatchEvent(new Event('resize'));
				return true;
			} catch {
				return false;
			}
		});
		test.skip(!accessoryShown, 'the visual viewport cannot be resized here');
		const accessory = mainWindow.locator('.terminal-mobile-keyboard-accessory');
		await expect(accessory).toHaveCount(1);

		// The keyboard stays up for a field outside the terminal, as a text field
		// in an app window is.
		await mainWindow.evaluate(() => {
			const field = document.createElement('input');
			field.id = 'outside-terminal-field';
			document.body.append(field);
			field.focus();
		});
		await expect(accessory).toHaveCount(0);

		await mainWindow.evaluate(() =>
			document.getElementById('outside-terminal-field')?.remove(),
		);
		await visibleTerminalRoot(mainWindow).click();
		await expectTerminalInputFocused(mainWindow);
		await expect(accessory).toHaveCount(1);
	});
});
