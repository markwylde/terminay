import { keepReviewImages } from './support/review-images';
import type {
	ElectronApplication,
	Locator,
	Page,
	TestInfo,
} from '@playwright/test';
import { expect, test } from './fixtures';
import { mcpFrom } from './support/mcp-request';
import {
	activeTerminalSessionId,
	terminalPanelForSession,
} from './support/terminal-session';
import { atWindowWidth } from './support/window-width';

/**
 * A terminal's text sits 8px in from its pane (design-system rule 48,
 * issue #1330): the pane paints to every edge with no frame, the text grid
 * starts 8px in from its left and top, and the terminal's content box ends
 * 8px from its right and bottom, on a wide window, on a phone, and in every
 * pane of a split. The 8px gutter belongs to the terminal, so a click or tap
 * in it reaches the terminal.
 */

const INSET_PX = 8;
const READY_TIMEOUT_MS = 20_000;

type Geometry = {
	textLeft: number;
	textTop: number;
	boxRight: number;
	boxBottom: number;
	gridInsideBox: boolean;
	gutterMisses: string[];
	fitted: boolean;
	frame: string;
	cols: number;
};

const EXPECTED = {
	textLeft: INSET_PX,
	textTop: INSET_PX,
	boxRight: INSET_PX,
	boxBottom: INSET_PX,
	gridInsideBox: true,
	gutterMisses: [],
	fitted: true,
	frame: 'none',
};

/**
 * Where the text grid and the terminal's content box (its element less its
 * padding) sit inside the pane, in whole CSS pixels, and which edges of the
 * pane's gutter do not belong to the terminal.
 */
async function geometryOf(panel: Locator): Promise<Geometry> {
	return await panel.evaluate((element) => {
		const root = element.querySelector('.terminal-panel-root');
		const box = element.querySelector('.xterm');
		const screen = element.querySelector('.xterm-screen');
		if (root === null || box === null || screen === null)
			throw new Error('terminal is not open');
		const pane = element.getBoundingClientRect();
		const xterm = box.getBoundingClientRect();
		const grid = screen.getBoundingClientRect();
		const padding = getComputedStyle(box);
		const contentRight = xterm.right - Number.parseFloat(padding.paddingRight);
		const contentBottom =
			xterm.bottom - Number.parseFloat(padding.paddingBottom);
		const middleX = (pane.left + pane.right) / 2;
		const middleY = (pane.top + pane.bottom) / 2;
		// Half-way into the gutter on each side: dockview's resize sashes may
		// overlap a pane's outermost pixels, the gutter itself is the terminal's.
		const gutterMisses = (
			[
				['left', pane.left + 4, middleY],
				['right', pane.right - 4, middleY],
				['top', middleX, pane.top + 4],
				['bottom', middleX, pane.bottom - 4],
			] as const
		)
			.filter(([, x, y]) => !root.contains(document.elementFromPoint(x, y)))
			.map(
				([edge, x, y]) =>
					`${edge}:${document.elementFromPoint(x, y)?.className}`,
			);
		const style = getComputedStyle(element);
		const framed =
			style.borderTopWidth !== '0px' ||
			style.borderLeftWidth !== '0px' ||
			style.borderRightWidth !== '0px' ||
			style.borderBottomWidth !== '0px' ||
			style.borderTopLeftRadius !== '0px' ||
			style.borderTopRightRadius !== '0px' ||
			style.borderBottomRightRadius !== '0px' ||
			style.borderBottomLeftRadius !== '0px' ||
			style.boxShadow !== 'none';
		return {
			textLeft: Math.round(grid.left - pane.left),
			textTop: Math.round(grid.top - pane.top),
			boxRight: Math.round(pane.right - contentRight),
			boxBottom: Math.round(pane.bottom - contentBottom),
			gridInsideBox:
				grid.right <= contentRight + 0.5 && grid.bottom <= contentBottom + 0.5,
			gutterMisses,
			frame: framed
				? `${style.border} ${style.borderRadius} ${style.boxShadow}`
				: 'none',
			fitted: Number(root.getAttribute('data-terminal-cols')) > 0,
			cols: Number(root.getAttribute('data-terminal-cols')),
		};
	});
}

/** The inset holds, polled because the terminal refits a frame after a resize. */
async function expectInset(panel: Locator): Promise<Geometry> {
	await expect(panel.locator('.xterm-screen')).toBeVisible({
		timeout: READY_TIMEOUT_MS,
	});
	await expect(panel.locator('.terminal-panel-loading')).toHaveCount(0, {
		timeout: READY_TIMEOUT_MS,
	});
	await expect
		.poll(
			async () => {
				const { cols: _cols, ...measured } = await geometryOf(panel);
				return measured;
			},
			{ timeout: READY_TIMEOUT_MS },
		)
		.toEqual(EXPECTED);
	return await geometryOf(panel);
}

async function shot(
	page: Page,
	testInfo: TestInfo,
	name: string,
): Promise<void> {
	if (!keepReviewImages(testInfo)) return;
	const path = testInfo.outputPath(`${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

async function setWindowSize(
	page: Page,
	electronApp: ElectronApplication,
	width: number,
	height: number,
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate(
		(window, size) => {
			window.setBounds({ ...window.getBounds(), ...size });
		},
		{ width, height },
	);
	await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

// @covers terminal-workspace: A terminal's text sits 8px in from its pane
test("a terminal's text sits 8px in from its pane at desktop and phone widths and in a split", async ({
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(180_000);
	await setWindowSize(mainWindow, electronApp, 1280, 873);
	const caller = await activeTerminalSessionId(mainWindow);
	const callerPanel = terminalPanelForSession(mainWindow, caller);

	// A wide window.
	const wide = await expectInset(callerPanel);
	await shot(mainWindow, testInfo, 'terminal-inset-1280');

	// A click in the gutter beside the text focuses the terminal.
	await mainWindow.evaluate(() =>
		(document.activeElement as HTMLElement | null)?.blur(),
	);
	const pane = await callerPanel.boundingBox();
	if (pane === null) throw new Error('terminal pane has no box');
	await mainWindow.mouse.click(pane.x + 4, pane.y + pane.height / 2);
	await expect(callerPanel.locator('.xterm-helper-textarea')).toBeFocused();

	// A phone: the grid refits to fewer columns inside the same inset.
	await atWindowWidth(electronApp, mainWindow, 390, async () => {
		await expect
			.poll(async () => (await geometryOf(callerPanel)).cols, {
				timeout: READY_TIMEOUT_MS,
			})
			.toBeLessThan(wide.cols);
		const phone = await expectInset(callerPanel);
		expect(phone.cols).toBeGreaterThan(0);
		await shot(mainWindow, testInfo, 'terminal-inset-390');
	});

	// Every pane of a split: the terminal splits to the right, then downwards.
	const mcp = mcpFrom(mainWindow, tempDir);
	const right = await mcp(callerPanel, 'split_terminal', {
		terminal: caller,
		direction: 'right',
	});
	expect(right, JSON.stringify(right.error)).toMatchObject({ ok: true });
	const rightTerminal = right.result?.terminal as string;
	const below = await mcp(callerPanel, 'split_terminal', {
		terminal: caller,
		direction: 'below',
	});
	expect(below, JSON.stringify(below.error)).toMatchObject({ ok: true });
	const belowTerminal = below.result?.terminal as string;
	for (const terminal of [caller, rightTerminal, belowTerminal]) {
		await expectInset(terminalPanelForSession(mainWindow, terminal));
	}

	// A note above the terminal: the text sits 8px below it.
	const noted = await mcp(callerPanel, 'update_terminal', {
		terminal: caller,
		note: 'Release checklist',
	});
	expect(noted, JSON.stringify(noted.error)).toMatchObject({ ok: true });
	const note = callerPanel.locator('.terminal-note-shell');
	await expect(note).toBeVisible({ timeout: READY_TIMEOUT_MS });
	await expect
		.poll(
			async () => {
				const [shell, grid] = await Promise.all([
					note.boundingBox(),
					callerPanel.locator('.xterm-screen').boundingBox(),
				]);
				if (shell === null || grid === null) return null;
				return Math.round(grid.y - (shell.y + shell.height));
			},
			{ timeout: READY_TIMEOUT_MS },
		)
		.toBe(INSET_PX);
	await shot(mainWindow, testInfo, 'terminal-inset-split');
});
