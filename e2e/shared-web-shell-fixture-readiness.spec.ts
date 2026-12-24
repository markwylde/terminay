import { expect } from '@playwright/test';
import { test } from './support/isolated-test';
import { startSharedWebShellFixture } from './support/shared-web-shell-fixture';

// A loaded CI runner gives the browser a fraction of a core. Six-times CPU
// throttling reproduces that for this page alone, without starving the
// other workers that share the runner.
const CI_LOAD_CPU_THROTTLE = 6;

// The pages whose first navigation timed out on CI (issue #1116).
const PAGES = [
	'/e2e/fixtures/shared-workspace-route-surface.html',
	'/e2e/fixtures/shared-panel-contract-states.html',
	'/e2e/fixtures/shared-route-editor-surface.html',
] as const;

// @covers pull-request-ci: Browser-shell fixture pages are ready before the first navigation
test('a fresh fixture is ready before its first navigation', {
	tag: '@heavy',
}, async ({ page }) => {
	test.setTimeout(240_000);
	const pageErrors: Error[] = [];
	page.on('pageerror', (error) => pageErrors.push(error));
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('Emulation.setCPUThrottlingRate', {
		rate: CI_LOAD_CPU_THROTTLE,
	});
	for (const fixturePage of PAGES) {
		const timeoutBefore = test.info().timeout;
		const fixture = await startSharedWebShellFixture({ pages: [fixturePage] });
		try {
			// The compile's time was given to this test, and only what it used.
			const timeoutAfter = test.info().timeout;
			expect(timeoutAfter).toBeGreaterThan(timeoutBefore);
			expect(timeoutAfter).toBeLessThan(timeoutBefore + 120_000);
			const compiledBefore = fixture.compiledModules().length;
			// The record is live: the readiness walk compiled the page here.
			expect(compiledBefore).toBeGreaterThan(0);
			const started = Date.now();
			// The project's navigationTimeout applies to this first navigation.
			await page.goto(`${fixture.origin}${fixturePage}`);
			console.log(`First load of ${fixturePage}: ${Date.now() - started}ms`);
			// The page's application mounted into its root.
			await expect(page.locator('[id$="-root"] > *').first()).toBeAttached();
			expect(pageErrors).toEqual([]);
			// Ready means the navigation compiled nothing: every module it
			// loaded was already compiled and in memory.
			expect(
				fixture.compiledModules().slice(compiledBefore),
				`modules compiled during the first load of ${fixturePage}`,
			).toEqual([]);
		} finally {
			await fixture?.close();
		}
	}
});
