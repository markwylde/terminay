import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settledTerminalSessionId } from './support/terminal-session';

/**
 * Rule 57: a terminal that loses its connection says so in a strip over its
 * last line. Nothing is dimmed or resized, the output stays readable, and the
 * strip goes by itself when the connection is back.
 */

// A recovered connection rebuilds its bounded application bootstrap
// (handshake plus workspace subscriptions), which permits 15 seconds.
const RECOVERY_TIMEOUT_MS = 20_000;

type Sighting = {
	text: string;
	action: string;
	background: string;
	width: number;
	height: number;
	stripBottom: number;
	stripWidth: number;
	viewWidth: number;
	viewHeight: number;
};

async function waitForConnected(page: Page): Promise<void> {
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						(window as Window & { __terminayServerClientState?: string })
							.__terminayServerClientState,
				),
			{ timeout: RECOVERY_TIMEOUT_MS },
		)
		.toBe('connected');
}

async function failConnection(page: Page): Promise<void> {
	await page.evaluate(async () => {
		if (!window.terminayLocalConnectionFaultTest)
			throw new Error('Local connection fault test seam is unavailable');
		await window.terminayLocalConnectionFaultTest.failActiveConnection();
	});
}

// @covers terminal-stream-congestion-and-recovery: A lost connection is said in a strip over the last line
// @covers terminal-stream-congestion-and-recovery: Renderer behaviour while the client is unusable
test('a dropped connection is said in a strip over the last line, and the strip goes when it is back', async ({
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const sessionId = await settledTerminalSessionId(
		mainWindow.locator('.terminal-panel:visible'),
	);
	const panel = mainWindow.locator(
		`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"]`,
	);
	const rows = panel.locator('.xterm-rows');
	await panel.locator('.xterm-helper-textarea').focus();
	await mainWindow.keyboard.type(`printf 'before-the-outage\\n'`);
	await mainWindow.keyboard.press('Enter');
	await expect(rows).toContainText('before-the-outage', { timeout: 60_000 });
	const before = await panel.boundingBox();

	// The outage of a Local connection is over in a moment, so what the
	// window showed during it is recorded as it happens.
	await mainWindow.evaluate((id) => {
		const state = window as unknown as { lostSightings: unknown[] };
		state.lostSightings = [];
		new MutationObserver(() => {
			const surface = document.querySelector('.session-workspace__reconnecting');
			const strip = surface?.querySelector('.tds-lost');
			if (!surface || !strip) return;
			const box = document
				.querySelector(`.terminal-panel[data-terminay-terminal-session-id="${id}"]`)
				?.getBoundingClientRect();
			const edge = strip.getBoundingClientRect();
			state.lostSightings.push({
				text: strip.querySelector('span:nth-child(2)')?.textContent ?? '',
				action: strip.querySelector('button')?.textContent ?? '',
				background: getComputedStyle(surface).backgroundColor,
				width: box?.width ?? 0,
				height: box?.height ?? 0,
				stripBottom: Math.round(edge.bottom),
				stripWidth: Math.round(edge.width),
				viewWidth: window.innerWidth,
				viewHeight: window.innerHeight,
			});
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
	}, sessionId);

	await failConnection(mainWindow);
	await waitForConnected(mainWindow);

	const sightings = await mainWindow.evaluate(
		() => (window as unknown as { lostSightings: Sighting[] }).lostSightings,
	);
	expect(sightings.length, 'the strip was shown during the outage').toBeGreaterThan(0);
	for (const sighting of sightings) {
		// It says since when and what is happening, and offers the action that helps.
		expect(sighting.text).toMatch(/^Offline since \d\d:\d\d\. Reconnecting\./u);
		expect(sighting.action).toBe('Try now');
		// It lies along the bottom edge, over the last line, from edge to edge.
		expect(sighting.stripBottom).toBe(sighting.viewHeight);
		expect(sighting.stripWidth).toBe(sighting.viewWidth);
		// Nothing is dimmed, and the terminal keeps its size.
		expect(sighting.background).toBe('rgba(0, 0, 0, 0)');
		expect(sighting.width).toBe(before?.width);
		expect(sighting.height).toBe(before?.height);
	}

	// It goes by itself, the output is still there, and typing works again.
	await expect(mainWindow.locator('.session-workspace__reconnecting')).toHaveCount(0);
	await expect(mainWindow.locator('.tds-lost')).toHaveCount(0);
	await expect(rows).toContainText('before-the-outage');
	await panel.locator('.xterm-helper-textarea').focus();
	await expect(async () => {
		await mainWindow.keyboard.type(`printf 'after-the-outage\\n'`);
		await mainWindow.keyboard.press('Enter');
		await expect(rows).toContainText('after-the-outage', { timeout: 2_000 });
	}).toPass({ timeout: RECOVERY_TIMEOUT_MS });
});
