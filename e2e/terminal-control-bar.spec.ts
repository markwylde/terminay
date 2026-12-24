import { keepReviewImages } from './support/review-images';
import type { ElectronApplication, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	activeTerminalSessionId,
	terminalPanelForSession,
} from './support/terminal-session';

/*
 * When another device controls a terminal, this window shows one compact line
 * above it: who has control and a quiet way to take it. The other device is
 * the embedded server's E2E seam (electron/testTerminalPresentation.ts),
 * which takes the terminal's lease the way a phone or browser would.
 */

type TestTerminalPresentation = {
	takeOver(sessionId: string): void;
	release(sessionId: string): void;
};

type WithTestTerminalPresentation = typeof globalThis & {
	__terminayTestTerminalPresentation: TestTerminalPresentation;
};

function otherDevice(electronApp: ElectronApplication) {
	const call = (method: keyof TestTerminalPresentation, sessionId: string) =>
		electronApp.evaluate(
			(_electron, [name, id]) =>
				(
					globalThis as WithTestTerminalPresentation
				).__terminayTestTerminalPresentation[
					name as keyof TestTerminalPresentation
				](id as string),
			[method, sessionId] as const,
		);
	return {
		takeOver: (sessionId: string) => call('takeOver', sessionId),
		release: (sessionId: string) => call('release', sessionId),
	};
}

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
	await expect
		.poll(() => page.evaluate(() => window.innerWidth))
		.toBe(size.width);
}

async function shot(page: Page, testInfo: TestInfo, name: string) {
	if (!keepReviewImages(testInfo)) return;
	await page.screenshot({
		path: testInfo.outputPath('screenshots', `${name}.png`),
	});
}

/** The bar's height, and whether its sentence and action share one line. */
async function measure(page: Page, sessionId: string) {
	const bar = terminalPanelForSession(page, sessionId).locator(
		'.terminal-presentation-control',
	);
	return bar.evaluate((element) => {
		const text = element.querySelector(
			'.terminal-presentation-control__text',
		) as HTMLElement;
		const action = element.querySelector('.tds-button') as HTMLElement;
		const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
		const textBox = text.getBoundingClientRect();
		const actionBox = action.getBoundingClientRect();
		const barBox = element.getBoundingClientRect();
		return {
			height: Math.round(barBox.height),
			lines: Math.round(textBox.height / lineHeight),
			actionEnd: Math.round(barBox.right - actionBox.right),
			textStart: Math.round(textBox.left - barBox.left),
		};
	});
}

// @covers terminal-workspace: Control bar and takeover presentation
// @covers terminal-workspace: Compact control bar
test('another device having control shows one compact line, and Take control takes it back', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	const device = otherDevice(electronApp);
	const sessionId = await activeTerminalSessionId(mainWindow);
	const panel = terminalPanelForSession(mainWindow, sessionId);
	await expect(panel.locator('.terminal-panel-loading')).toHaveCount(0);
	const bar = panel.locator('.terminal-presentation-control');
	await expect(bar).toHaveCount(0);

	await setSize(mainWindow, electronApp, { width: 960, height: 640 });
	await device.takeOver(sessionId);
	await expect(bar).toContainText('Another device has control.');
	const action = bar.getByRole('button', {
		name: 'Take control of this terminal',
	});
	await expect(action).toHaveText('Take control');
	// A mouse: a 32px target plus the 1px rule, on one line, on the 16px edge.
	expect(await measure(mainWindow, sessionId)).toEqual({
		height: 33,
		lines: 1,
		actionEnd: 16,
		textStart: 44,
	});
	await shot(mainWindow, testInfo, 'control-bar-desktop');

	// The narrowest pane the line is promised for.
	await setSize(mainWindow, electronApp, { width: 320, height: 640 });
	expect(await measure(mainWindow, sessionId)).toMatchObject({
		height: 33,
		lines: 1,
	});

	// A larger text setting wraps the sentence and grows the bar; nothing is
	// cut, and the action never covers the words.
	await mainWindow.evaluate(() => {
		document.documentElement.style.fontSize = '40px';
	});
	await expect
		.poll(async () => {
			const large = await measure(mainWindow, sessionId);
			return large.lines > 1 && large.height > 33;
		})
		.toBe(true);
	expect(
		await bar.evaluate((element) => {
			const text = element.querySelector(
				'.terminal-presentation-control__text',
			) as HTMLElement;
			const action = element.querySelector('.tds-button') as HTMLElement;
			const a = text.getBoundingClientRect();
			const b = action.getBoundingClientRect();
			const overlaps =
				a.left < b.right &&
				b.left < a.right &&
				a.top < b.bottom &&
				b.top < a.bottom;
			return {
				fits: text.scrollWidth <= text.clientWidth,
				overlaps,
				inside: b.right <= element.getBoundingClientRect().right,
			};
		}),
	).toEqual({ fits: true, overlaps: false, inside: true });
	await mainWindow.evaluate(() => {
		document.documentElement.style.fontSize = '';
	});

	// The device lets go without anyone taking over.
	await device.release(sessionId);
	await expect(bar).toContainText('No device has control.');
	await expect(
		bar.getByRole('button', { name: 'Take control of this terminal' }),
	).toBeVisible();

	// Pressing Take control makes this window the controller again.
	await device.takeOver(sessionId);
	await expect(bar).toContainText('Another device has control.');
	await action.click();
	await expect(bar).toHaveCount(0);
});

// @covers terminal-workspace: Compact control bar
test('with touch the control bar is a 44px target on one line on a phone', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	const device = otherDevice(electronApp);
	const cdp = await mainWindow.context().newCDPSession(mainWindow);
	await cdp.send('Emulation.setTouchEmulationEnabled', {
		enabled: true,
		maxTouchPoints: 1,
	});
	await cdp.send('Emulation.setEmitTouchEventsForMouse', {
		enabled: true,
		configuration: 'mobile',
	});
	await expect
		.poll(() =>
			mainWindow.evaluate(() => matchMedia('(pointer: coarse)').matches),
		)
		.toBe(true);
	await setSize(mainWindow, electronApp, { width: 390, height: 760 });

	const sessionId = await activeTerminalSessionId(mainWindow);
	const panel = terminalPanelForSession(mainWindow, sessionId);
	await expect(panel.locator('.terminal-panel-loading')).toHaveCount(0);
	await device.takeOver(sessionId);
	const bar = panel.locator('.terminal-presentation-control');
	await expect(bar).toContainText('Another device has control.');
	expect(await measure(mainWindow, sessionId)).toEqual({
		height: 45,
		lines: 1,
		actionEnd: 16,
		textStart: 44,
	});
	await shot(mainWindow, testInfo, 'control-bar-phone');
	await device.release(sessionId);
	await expect(bar).toContainText('No device has control.');
	await shot(mainWindow, testInfo, 'control-bar-phone-no-holder');
});
