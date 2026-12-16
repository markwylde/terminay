import { expect, type Page } from '@playwright/test';
import { test } from './support/isolated-test';
import {
	type SharedWebShellFixture,
	startSharedWebShellFixture,
} from './support/shared-web-shell-fixture';

const PAGE = '/e2e/fixtures/performance-log-server.html';

let fixture: SharedWebShellFixture;
// One fixture instance owns this file; keep its tests in declaration order
// when other independent files share the container's worker pool.
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({ pages: [PAGE] });
});
test.afterAll(async () => {
	await fixture?.close();
});

const queries = (page: Page) =>
	page.evaluate(() => (window as unknown as { perfQueries: number }).perfQueries);

async function open(page: Page, mode: string): Promise<void> {
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.goto(`${fixture.origin}${PAGE}?mode=${mode}`);
}

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a server Performance log shows the server and its terminals, measured on open and on Refresh only', async ({
	page,
}, testInfo) => {
	await page.clock.install();
	await open(page, 'ok');

	const server = page.locator('.perf-section').filter({ hasText: 'This server' });
	await expect(server.getByText('CPU', { exact: true })).toBeVisible();
	await expect(server.getByText('Memory', { exact: true })).toBeVisible();
	await expect(server.getByText('Event loop (p99)')).toBeVisible();
	await expect(server).toContainText('Measured now');
	await expect(server).toContainText('2 terminals measured');

	const terminals = page.locator('.perf-section').filter({ hasText: 'Terminals' });
	await expect(terminals.locator('tbody tr')).toHaveCount(3);
	await expect(terminals.locator('tbody tr').first()).toContainText('84.2%');
	// An ended terminal says why rather than showing zero.
	await expect(terminals.locator('tbody tr').nth(2)).toContainText('Not running');

	// A server has no Desktop startup timeline or Electron process table.
	await expect(page.getByRole('heading', { name: 'Startup' })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'This application' })).toHaveCount(0);

	for (const colorScheme of ['dark', 'light'] as const) {
		await page.emulateMedia({ colorScheme });
		await page.screenshot({
			path: testInfo.outputPath(`performance-server-${colorScheme}.png`),
		});
	}

	// Measured once on open; time passing alone asks for nothing more.
	expect(await queries(page)).toBe(1);
	await page.clock.runFor(5 * 60_000);
	expect(await queries(page)).toBe(1);
	// The label ages honestly without measuring again.
	await expect(server).toContainText('Measured 5m ago');

	await page.getByRole('button', { name: 'Refresh' }).click();
	await expect.poll(() => queries(page)).toBe(2);
	await expect(server).toContainText('Measured now');
	expect(await queries(page)).toBe(2);
});

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('an older server is reported as not reporting performance, and nothing is asked of it', async ({
	page,
}) => {
	await open(page, 'unsupported');
	await expect(page.getByText('This server does not report performance.', { exact: false })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCount(0);
	expect(await queries(page)).toBe(0);
});

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a failed first measurement shows no values and offers Refresh', async ({
	page,
}) => {
	await open(page, 'fail');
	await expect(page.getByText('This server could not be measured.', { exact: false })).toBeVisible();
	await expect(page.locator('.perf-card')).toHaveCount(0);
	const refreshes = page.getByRole('button', { name: 'Refresh' });
	await refreshes.last().click();
	await expect.poll(() => queries(page)).toBe(2);
});

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a failed Refresh keeps the earlier values and says they could not be measured again', async ({
	page,
}, testInfo) => {
	await open(page, 'fail-refresh');
	const server = page.locator('.perf-section').filter({ hasText: 'This server' });
	await expect(server).toContainText('Measured now');
	await page.getByRole('button', { name: 'Refresh' }).click();
	await expect(server).toContainText('Could not measure again');
	await expect(page.locator('.perf-card')).toHaveCount(3);
	await expect(
		page.locator('.perf-section').filter({ hasText: 'Terminals' }).locator('tbody tr'),
	).toHaveCount(3);
	await page.screenshot({ path: testInfo.outputPath('performance-server-refresh-failed.png') });
});
