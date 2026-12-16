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
	// Five minutes and one 15 s re-render after the answer arrived.
	await page.clock.runFor(5 * 60_000 + 15_000);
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
	// One Refresh, in the header.
	const refreshes = page.getByRole('button', { name: 'Refresh' });
	await expect(refreshes).toHaveCount(1);
	await refreshes.click();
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

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a window that opens before its connection waits, then measures once', async ({ page }) => {
	await open(page, 'late');
	await expect(page.getByRole('status', { name: 'Connecting to this server' })).toBeVisible();
	expect(await queries(page)).toBe(0);
	await page.evaluate(() => (window as unknown as { negotiate: () => void }).negotiate());
	await expect(page.locator('.perf-card')).toHaveCount(3);
	expect(await queries(page)).toBe(1);
});

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a server without disk counters or event-loop delay, and with terminals left out, says so', async ({
	page,
}) => {
	await open(page, 'sparse');
	const server = page.locator('.perf-section').filter({ hasText: 'This server' });
	await expect(server.locator('.perf-card').nth(2)).toContainText('—');
	const terminals = page.locator('.perf-section').filter({ hasText: 'Terminals' });
	await expect(terminals.locator('thead th')).toHaveCount(3);
	await expect(terminals).toContainText('Per-terminal disk activity is not available on this platform.');
	await expect(terminals).toContainText('3 more terminals are not listed.');
});

// @covers local-desktop-diagnostics: Performance Log for a remote server
test('a malformed answer is shown as a failed measurement, never as values', async ({ page }) => {
	await open(page, 'malformed');
	await expect(page.getByText('This server could not be measured.', { exact: false })).toBeVisible();
	await expect(page.locator('.perf-card')).toHaveCount(0);
});

// @covers settings-shortcuts-and-desktop-integration: Auxiliary windows reserve the macOS traffic-light band only while it is shown
test('under the macOS traffic lights the server header drags the window but its Refresh still clicks', async ({
	page,
}, testInfo) => {
	await open(page, 'ok');
	await page.evaluate(() => {
		const main = document.createElement('main');
		main.className = 'connected-web-native-auxiliary';
		main.dataset.nativeTitlebar = 'mac';
		const root = document.getElementById('root');
		root?.parentElement?.insertBefore(main, root);
		if (root) main.appendChild(root);
	});
	const header = page.locator('.perf-window .tds-hd');
	await expect(header).toHaveCSS('-webkit-app-region', 'drag');
	await expect(page.getByRole('button', { name: 'Refresh' })).toHaveCSS('-webkit-app-region', 'no-drag');
	const title = await header.locator('.tds-hd-title').boundingBox();
	expect(title?.y ?? 0).toBeGreaterThanOrEqual(28);
	await page.screenshot({
		path: testInfo.outputPath('performance-server-mac-header.png'),
		clip: { x: 0, y: 0, width: 1180, height: 160 },
	});
});
