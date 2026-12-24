import { keepReviewImages } from './support/review-images';
import type { ElectronApplication, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { chooseOption } from './support/settings';
import { activeTerminalPanel } from './support/terminal-session';

/*
 * The compact chrome row can sit at the top (the default) or the bottom of a
 * phone-width workspace. A software keyboard is simulated the way a phone
 * presents one to the framed workspace: the window gets shorter, so the
 * visual viewport shrinks and the bottom of the page is the top of the
 * keyboard. Touch is emulated so the terminal's accessory row is drawn.
 */

const PHONE_WIDTH = 390;
const PHONE_HEIGHT = 740;
const KEYBOARD_HEIGHT = 300;
const WIDE = { width: 1280, height: 800 } as const;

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
	// The frame's own chrome may take some of the height, so only the width
	// is exact; the caller checks the height it needs.
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBe(size.width);
}

async function emulateTouch(page: Page): Promise<void> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setTouchEmulationEnabled', {
		enabled: true,
		maxTouchPoints: 1,
	});
	await expect
		.poll(() =>
			page.evaluate(
				() => window.matchMedia('(hover: none) and (pointer: coarse)').matches,
			),
		)
		.toBe(true);
}

async function setHeaderPosition(
	page: Page,
	appHarness: {
		openSettingsWindow: (options: {
			page: Page;
			sectionId: string;
		}) => Promise<Page>;
	},
	position: 'Top' | 'Bottom',
): Promise<void> {
	const settings = await appHarness.openSettingsWindow({
		page,
		sectionId: 'phone-layout',
	});
	await chooseOption(settings, 'Header position', position);
	await expect(settings.locator('.settings-status')).toContainText('Saved');
	await settings.close();
}

async function focusTerminal(page: Page): Promise<void> {
	await activeTerminalPanel(page).waitFor({ state: 'visible' });
	await activeTerminalPanel(page)
		.locator('.xterm-helper-textarea')
		.evaluate((element) => (element as HTMLTextAreaElement).focus());
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					document.activeElement?.classList.contains('xterm-helper-textarea') ??
					false,
			),
		)
		.toBe(true);
}

type Box = Readonly<{ top: number; bottom: number; height: number }>;

/** Where the row, the terminal and its accessory sit, in page pixels. */
async function measure(page: Page) {
	return page.evaluate(() => {
		const box = (selector: string): Box | null => {
			const element = document.querySelector(selector);
			if (element === null) return null;
			const rect = element.getBoundingClientRect();
			return {
				top: Math.round(rect.top),
				bottom: Math.round(rect.bottom),
				height: Math.round(rect.height),
			};
		};
		const shown = (selector: string): boolean => {
			const element = document.querySelector(selector);
			return (
				element !== null &&
				getComputedStyle(element).visibility !== 'hidden' &&
				element.getBoundingClientRect().height > 0
			);
		};
		return {
			pageHeight: window.innerHeight,
			row: box('.project-tabbar'),
			rowVisible: shown('.project-tabbar'),
			statusBarVisible: shown('.workspace-status-bar'),
			workspace: box('.project-workspace--active'),
			statusBar: box('.workspace-status-bar'),
			accessory: box('.terminal-mobile-keyboard-accessory'),
		};
	});
}

function overlaps(a: Box, b: Box): boolean {
	return a.top < b.bottom && b.top < a.bottom;
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
	if (!keepReviewImages(testInfo)) return;
	await page.screenshot({
		path: testInfo.outputPath('screenshots', `${name}.png`),
	});
}

for (const position of ['top', 'bottom'] as const) {
	// @covers workspace-and-project-tabs: Compact chrome row position
	// @covers workspace-and-project-tabs: Bottom compact chrome row gives way to the software keyboard
	test(`the compact header sits at the ${position} and the accessory meets the keyboard`, async ({
		electronApp,
		mainWindow,
		appHarness,
	}, testInfo) => {
		const shell = mainWindow.locator('[data-terminay-app-component]');
		await expect(shell).toBeVisible();
		if (position === 'bottom')
			await setHeaderPosition(mainWindow, appHarness, 'Bottom');

		await emulateTouch(mainWindow);
		await setSize(mainWindow, electronApp, {
			width: PHONE_WIDTH,
			height: PHONE_HEIGHT,
		});
		await expect(shell).toHaveAttribute('data-terminay-compact-chrome', 'true');
		await expect(shell).toHaveAttribute(
			'data-terminay-compact-header',
			position,
		);

		// Keyboard closed: the row is on its edge and overlaps nothing.
		await expect
			.poll(async () => (await measure(mainWindow)).rowVisible)
			.toBe(true);
		const closed = await measure(mainWindow);
		if (!closed.row || !closed.workspace) throw new Error('no layout');
		if (position === 'top') {
			expect(closed.row.top).toBe(0);
			expect(closed.workspace.top).toBeGreaterThanOrEqual(closed.row.bottom);
		} else {
			expect(closed.row.bottom).toBe(closed.pageHeight);
			expect(closed.workspace.bottom).toBeLessThanOrEqual(closed.row.top);
		}
		expect(overlaps(closed.row, closed.workspace)).toBe(false);
		await focusTerminal(mainWindow);
		await mainWindow.evaluate(() =>
			(document.activeElement as HTMLElement | null)?.blur(),
		);
		await shot(mainWindow, testInfo, `header-${position}-keyboard-closed`);

		// Keyboard open: the frame is shorter by the keyboard's height.
		await focusTerminal(mainWindow);
		await setSize(mainWindow, electronApp, {
			width: PHONE_WIDTH,
			height: PHONE_HEIGHT - KEYBOARD_HEIGHT,
		});
		await expect
			.poll(() => mainWindow.evaluate(() => window.innerHeight))
			.toBeLessThanOrEqual(closed.pageHeight - KEYBOARD_HEIGHT + 2);
		const accessory = mainWindow.locator('.terminal-mobile-keyboard-accessory');
		await expect(accessory).toBeVisible();
		await expect(shell).toHaveAttribute('data-terminay-compact-chrome', 'true');
		await expect
			.poll(async () => (await measure(mainWindow)).rowVisible)
			.toBe(position === 'top');
		// The accessory's bottom edge is the top of the keyboard, once the
		// row has stepped aside and the workspace has taken its space.
		await expect
			.poll(async () => {
				const { accessory: box, pageHeight } = await measure(mainWindow);
				return box === null ? null : pageHeight - box.bottom;
			})
			.toBe(0);
		const open = await measure(mainWindow);
		if (!open.accessory || !open.row) throw new Error('no layout');
		if (position === 'top') {
			expect(open.row.top).toBe(0);
			expect(overlaps(open.row, open.accessory)).toBe(false);
		} else {
			expect(open.row.height).toBe(0);
		}
		await shot(mainWindow, testInfo, `header-${position}-keyboard-open`);

		// Keyboard dismissed: the row is back on its edge.
		await setSize(mainWindow, electronApp, {
			width: PHONE_WIDTH,
			height: PHONE_HEIGHT,
		});
		await expect
			.poll(async () => (await measure(mainWindow)).rowVisible)
			.toBe(true);
		const again = await measure(mainWindow);
		if (!again.row) throw new Error('no layout');
		if (position === 'top') expect(again.row.top).toBe(0);
		else expect(again.row.bottom).toBe(again.pageHeight);
	});
}

// @covers workspace-and-project-tabs: Header position applies only to phone layouts
test('a wide window keeps its chrome at the top with the header set to bottom', async ({
	electronApp,
	mainWindow,
	appHarness,
}) => {
	const shell = mainWindow.locator('[data-terminay-app-component]');
	await expect(shell).toBeVisible();
	await setHeaderPosition(mainWindow, appHarness, 'Bottom');
	await setSize(mainWindow, electronApp, WIDE);
	await expect(shell).toHaveAttribute('data-terminay-compact-chrome', 'false');
	await expect(shell).not.toHaveAttribute('data-terminay-compact-header');
	const wide = await measure(mainWindow);
	expect(wide.row?.top).toBe(0);
});

// @covers workspace-and-project-tabs: Compact chrome row position
// @covers workspace-and-project-tabs: Bottom compact chrome row gives way to the software keyboard
test('a bottom header sits under the status bar and both give way to a keyboard raised by another field', async ({
	electronApp,
	mainWindow,
	appHarness,
}, testInfo) => {
	const shell = mainWindow.locator('[data-terminay-app-component]');
	await expect(shell).toBeVisible();
	await setHeaderPosition(mainWindow, appHarness, 'Bottom');
	await emulateTouch(mainWindow);
	await setSize(mainWindow, electronApp, {
		width: PHONE_WIDTH,
		height: PHONE_HEIGHT,
	});
	await expect(shell).toHaveAttribute('data-terminay-compact-header', 'bottom');
	await mainWindow.evaluate(() => {
		window.dispatchEvent(
			new CustomEvent('terminay-app-command', {
				detail: { command: 'toggle-status-bar' },
			}),
		);
	});
	await expect(mainWindow.locator('.workspace-status-bar')).toBeVisible();

	const closed = await measure(mainWindow);
	if (!closed.row || !closed.statusBar || !closed.workspace)
		throw new Error('no layout');
	expect(closed.row.bottom).toBe(closed.pageHeight);
	expect(closed.statusBar.bottom).toBe(closed.row.top);
	expect(closed.workspace.bottom).toBeLessThanOrEqual(closed.statusBar.top);
	await shot(mainWindow, testInfo, 'header-bottom-with-status-bar');

	// A text field outside the terminal raises the keyboard.
	await mainWindow.evaluate(() => {
		const field = document.createElement('input');
		field.id = 'outside-terminal-field';
		document.body.append(field);
		field.focus();
	});
	await setSize(mainWindow, electronApp, {
		width: PHONE_WIDTH,
		height: PHONE_HEIGHT - KEYBOARD_HEIGHT,
	});
	await expect
		.poll(async () => {
			const open = await measure(mainWindow);
			return [
				open.rowVisible,
				open.row?.height,
				open.statusBarVisible,
				open.statusBar?.height,
			];
		})
		.toEqual([false, 0, false, 0]);
	await expect(shell).toHaveAttribute('data-terminay-compact-chrome', 'true');

	await setSize(mainWindow, electronApp, {
		width: PHONE_WIDTH,
		height: PHONE_HEIGHT,
	});
	await expect
		.poll(async () => {
			const back = await measure(mainWindow);
			return [back.rowVisible, back.statusBarVisible];
		})
		.toEqual([true, true]);
	await mainWindow.evaluate(() =>
		document.getElementById('outside-terminal-field')?.remove(),
	);
});
