import type { Locator, Page } from '@playwright/test';
import { RECOVERY_BASE_DELAY_MS } from '../src/web/sessionConnectAttempt';
import { expect, test } from './support/browser-workspace';
import {
	advanceRendererClock,
	afterRendererTasks,
	holdRendererClock,
	releaseRendererClock,
} from './support/renderer-clock';
import { reviewImage } from './support/review-images';

const streamError = 'remote stream failed to open';
const retryGuidance =
	'The server didn’t respond. Check your connection or retry now.';
const longError = `${streamError}: ${'endpoint'.repeat(80)}`;
const windowLimit =
	'This device already has 8 windows connected to this server. Close one to open another.';

for (const form of ['desktop', 'mobile'] as const) {
	const mobile = form === 'mobile';
	test.describe(form, () => {
		test.use({
			viewport: mobile
				? { width: 390, height: 844 }
				: { width: 1120, height: 780 },
			deviceScaleFactor: 1,
			isMobile: mobile,
			hasTouch: mobile,
			colorScheme: 'dark',
			reducedMotion: 'reduce',
		});

		// @covers connections-and-client-hosts: Browser workspace reconnect feedback
		test('a browser retry stays busy without announcing the previous failure', async ({
			browserWorkspace,
			page,
		}, testInfo) => {
			await openWithControlledAttempts(page, browserWorkspace, [
				streamError,
				longError,
			]);
			const panel = connectionPanel(page);
			const retry = panel.getByRole('button', { name: 'Retry now' });
			const details = panel.locator('details');
			const summary = details.locator('summary');
			const dots = panel.locator('.browser-host-shell__loading-dots');
			const announcement = reconnectAnnouncement(page);

			await expect(
				panel.getByRole('heading', { name: 'Connecting to Terminay…' }),
			).toBeVisible();
			await expect(busyState(panel)).toHaveAttribute('aria-busy', 'true');
			await expect(dots).toHaveAttribute('aria-hidden', 'true');
			await expect(
				panel.locator('.browser-host-shell__connection-logo'),
			).toHaveAttribute('aria-hidden', 'true');
			await expect(retry).toBeHidden();
			await expect(details).toHaveCount(0);

			await settleAttempt(page, 1);
			await expect(
				panel.getByRole('heading', {
					name: /^(Reconnecting…|Trying to reconnect)$/u,
				}),
			).toBeVisible();
			await expect(dots).toBeVisible();
			await expect.soft(busyState(panel)).toHaveAttribute('aria-busy', 'true');
			await expect.soft(panel.getByRole('alert')).toHaveCount(0);
			await expect(
				panel.getByRole('heading', { name: 'Trying to reconnect' }),
			).toBeVisible();
			await expect(panel.getByText(retryGuidance)).toBeVisible();
			await expect(announcement).toHaveText(
				`Trying to reconnect. ${retryGuidance}`,
			);
			await expect(announcement).not.toHaveAttribute('aria-busy', 'true');
			await expect(announcement.getByText('Technical details')).toHaveCount(0);
			await expect(announcement.getByRole('button')).toHaveCount(0);
			await expect(summary).toHaveText('Technical details');
			await expect(details).not.toHaveAttribute('open');
			await expect(panel.getByText(streamError, { exact: true })).toBeHidden();
			await expect(retry).toBeInViewport();
			if (mobile)
				expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(44);

			await reviewImage(page, testInfo, `reconnect-${form}-dark`);
			await page.emulateMedia({ colorScheme: 'light' });
			await expect(page.locator('html')).toHaveAttribute(
				'data-tds-theme',
				'light',
			);
			await reviewImage(page, testInfo, `reconnect-${form}-light`);

			// The browser clock is held, so only Retry now can start this attempt.
			if (mobile) await retry.tap();
			else {
				await page.keyboard.press('Tab');
				await expect(retry).toBeFocused();
				await page.keyboard.press('Enter');
				await expect(retry).toBeFocused();
			}
			await expectAttempt(page, 2);
			await expect(announcement).toHaveText(
				'Trying to reconnect. Retrying now.',
			);
			if (mobile) await retry.tap();
			else await page.keyboard.press('Enter');
			await afterRendererTasks(page);
			await expectAttempt(page, 2);
			await expect(
				panel.getByRole('heading', { name: 'Trying to reconnect' }),
			).toBeVisible();
			await expect(busyState(panel)).toHaveAttribute('aria-busy', 'true');
			await expect(panel.getByRole('alert')).toHaveCount(0);

			if (mobile) await summary.tap();
			else {
				await page.keyboard.press('Tab');
				await expect(summary).toBeFocused();
				await page.keyboard.press('Enter');
			}
			await expect(panel.getByText(streamError, { exact: true })).toBeVisible();

			await settleAttempt(page, 2);
			const diagnostic = details.getByText(longError, { exact: true });
			await expect(diagnostic).toBeVisible();
			await expect(diagnostic).not.toHaveCSS('user-select', 'none');
			await expect(panel.getByRole('alert')).toHaveCount(0);
			await expect(announcement).not.toContainText(streamError);
			expect(await panel.evaluate((element) => element.scrollWidth)).toBe(
				await panel.evaluate((element) => element.clientWidth),
			);

			await advanceRendererClock(page, RECOVERY_BASE_DELAY_MS * 2);
			await expectAttempt(page, 3);
			await expect(
				panel.getByRole('heading', { name: 'Trying to reconnect' }),
			).toBeVisible();
			await expect(busyState(panel)).toHaveAttribute('aria-busy', 'true');
			await expect(diagnostic).toBeVisible();
			if (!mobile) await expect(summary).toBeFocused();

			await releaseRendererClock(page);
			await settleAttempt(page, 3);
			await expect(page.locator('.project-tabbar')).toBeVisible({
				timeout: 15_000,
			});
			await expect(panel).toHaveCount(0);
			await expect(announcement).toBeEmpty();
		});
	});
}

for (const [reason, error, guidance] of [
	[
		'window limit',
		windowLimit,
		'Close another window connected to this server, then retry.',
	],
	[
		'pairing required',
		'This browser has not been paired with this Terminay server.',
		'Open a new pairing link to restore access to this server.',
	],
] as const) {
	// @covers connections-and-client-hosts: Browser workspace reconnect feedback
	test(`a browser terminal failure goes idle and offers manual retry after ${reason}`, async ({
		browserWorkspace,
		page,
	}, testInfo) => {
		await page.setViewportSize({ width: 1120, height: 780 });
		await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
		await openWithControlledAttempts(page, browserWorkspace, [error]);
		await settleAttempt(page, 1);
		const panel = connectionPanel(page);
		const retry = panel.getByRole('button', { name: 'Retry now' });
		await expect(
			panel.getByRole('heading', { name: 'Connection unavailable' }),
		).toBeVisible();
		await expect(panel.getByText(guidance)).toBeVisible();
		await expect(busyState(panel)).toHaveAttribute('aria-busy', 'false');
		await expect(
			panel.locator('.browser-host-shell__loading-dots'),
		).toHaveCount(0);
		await expect(reconnectAnnouncement(page)).toHaveText(
			`Connection unavailable. ${guidance}`,
		);
		await expect(panel.getByRole('alert')).toHaveCount(0);
		await expect(panel.getByText(error, { exact: true })).toBeHidden();
		if (reason === 'window limit')
			await reviewImage(page, testInfo, 'reconnect-terminal-failure-desktop');

		await panel.getByText('Technical details').press('Enter');
		await expect(panel.getByText(error, { exact: true })).toBeVisible();
		await retry.press('Enter');
		await expectAttempt(page, 2);
		await expect(
			panel.getByRole('heading', { name: 'Trying to reconnect' }),
		).toBeVisible();
		await expect(retry).toBeFocused();
		await expect(panel.getByText(error, { exact: true })).toBeVisible();

		await releaseRendererClock(page);
		await settleAttempt(page, 2);
		await expect(panel).toHaveCount(0, { timeout: 15_000 });
	});
}

for (const upgrade of ['server', 'client'] as const) {
	// @covers connections-and-client-hosts: Browser workspace reconnect feedback
	test(`an incompatible browser connection guides the ${upgrade} update`, async ({
		browserWorkspace,
		page,
	}) => {
		const version = upgrade === 'server' ? 0 : 2;
		await page.addInitScript({
			content: `${browserWorkspace.initScript}
				const host = window.__TERMINAY_SESSION_TRANSPORT__;
				window.__TERMINAY_SESSION_TRANSPORT__ = {
					...host,
					async connect() {
						return {
							state: 'opening',
							async open() {
								throw Object.assign(new Error('no shared protocol version'), {
									code: 'incompatible',
									supportedMin: ${version},
									supportedMax: ${version},
								});
							},
							async close() {},
						};
					},
				};`,
		});
		await page.goto(`${browserWorkspace.origin}/server.html`);
		const panel = connectionPanel(page);
		const heading =
			upgrade === 'server'
				? 'This server needs updating'
				: 'Terminay needs updating';
		const guidance =
			upgrade === 'server'
				? 'Update the server before reconnecting.'
				: 'Update Terminay before reconnecting.';
		await expect(panel.getByRole('heading', { name: heading })).toBeVisible();
		await expect(busyState(panel)).toHaveAttribute('aria-busy', 'false');
		await expect(reconnectAnnouncement(page)).toHaveText(
			`${heading}. ${guidance}`,
		);
		await expect(
			panel.locator('.browser-host-shell__loading-dots'),
		).toHaveCount(0);
		await expect(panel.getByRole('button', { name: 'Retry now' })).toBeHidden();
		await expect(panel.getByRole('alert')).toHaveCount(0);
	});
}

function connectionPanel(page: Page): Locator {
	return page.locator('.browser-host-shell__connection-state');
}

function busyState(panel: Locator): Locator {
	return panel
		.or(panel.locator('.browser-host-shell__connection-message'))
		.filter({
			has: panel.page().getByRole('heading', { level: 1 }),
		})
		.and(panel.page().locator('[aria-busy]'));
}

function reconnectAnnouncement(page: Page): Locator {
	return page
		.locator('.browser-host-shell__connection-announcement')
		.and(page.getByRole('status'));
}

async function openWithControlledAttempts(
	page: Page,
	workspace: { origin: string; initScript: string },
	failures: readonly string[],
): Promise<void> {
	await page.addInitScript({
		content: `${workspace.initScript}
			localStorage.setItem('terminay.connection-host-settings.v1', JSON.stringify({ appearance: 'system' }));
			const host = window.__TERMINAY_SESSION_TRANSPORT__;
			const failures = ${JSON.stringify(failures)};
			let attempts = 0;
			window.__TERMINAY_SESSION_TRANSPORT__ = {
				...host,
				async connect(options) {
					const attempt = ++attempts;
					document.documentElement.dataset.testConnectionAttempt = String(attempt);
					await new Promise(resolve => {
						window.addEventListener('settle-test-connection', resolve, { once: true });
					});
					const failure = failures[attempt - 1];
					if (failure !== undefined) throw new Error(failure);
					return host.connect(options);
				},
			};`,
	});
	await holdRendererClock(page);
	await page.goto(`${workspace.origin}/server.html`);
}

async function expectAttempt(page: Page, attempt: number): Promise<void> {
	await expect(page.locator('html')).toHaveAttribute(
		'data-test-connection-attempt',
		String(attempt),
	);
}

async function settleAttempt(page: Page, attempt: number): Promise<void> {
	await expectAttempt(page, attempt);
	await page.evaluate(() =>
		window.dispatchEvent(new Event('settle-test-connection')),
	);
}
