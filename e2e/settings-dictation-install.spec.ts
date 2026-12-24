import { expect, type Page } from '@playwright/test';
import { test } from './support/isolated-test';
import {
	type SharedWebShellFixture,
	startSharedWebShellFixture,
} from './support/shared-web-shell-fixture';

/**
 * Settings › Dictation's on-device install against a fake server that lets
 * the test choose when each runtime-status poll and the install answer
 * (e2e/fixtures/settings-dictation-install-main.tsx).
 */

let fixture: SharedWebShellFixture;
// One fixture instance owns this file; keep its tests in declaration order
// when other independent files share the container's worker pool.
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({ pages: ['/e2e/fixtures/settings-dictation-install.html'] });
});
test.afterAll(async () => {
	await fixture?.close();
});

type Harness = {
	pendingPolls(): number;
	installStarted(): boolean;
	answerPolls(status: Record<string, unknown>): void;
	finishInstall(status: Record<string, unknown>): void;
	unmount(): void;
	switchServer(): void;
	statusQueries(): number;
};

function harness<K extends keyof Harness>(
	page: Page,
	method: K,
	...args: Parameters<Harness[K]>
): Promise<ReturnType<Harness[K]>> {
	return page.evaluate(
		([name, values]) =>
			(window as unknown as { __harness: Record<string, (...a: unknown[]) => unknown> })
				.__harness[name](...values),
		[method, args] as const,
	) as Promise<ReturnType<Harness[K]>>;
}

async function openDictation(page: Page) {
	await page.goto(`${fixture.origin}/e2e/fixtures/settings-dictation-install.html`, {
		waitUntil: 'commit',
		timeout: 60_000,
	});
	// The on-device engine is a server setting.
	await page.getByRole('button', { name: 'Studio, online' }).click({ timeout: 60_000 });
	await expect(page.getByRole('button', { name: 'Install engine and model' })).toBeVisible();
}

async function startInstallWithPollInFlight(page: Page) {
	await page.getByRole('button', { name: 'Install engine and model' }).click();
	await page.waitForFunction(() => {
		const h = (window as unknown as { __harness: Harness }).__harness;
		return h.installStarted() && h.pendingPolls() > 0;
	});
}

const progress = (page: Page) => page.getByRole('progressbar');

// @covers dictation: Parakeet installation and setup progress
test('a status poll during setup shows its progress', async ({ page }) => {
	await openDictation(page);
	await startInstallWithPollInFlight(page);

	await harness(page, 'answerPolls', { state: 'installing', progress: 0.4 });

	await expect(page.getByRole('progressbar', { name: 'Installing on-device dictation: 40%' })).toBeVisible();
	await harness(page, 'finishInstall', { state: 'ready' });
	await expect(progress(page)).toHaveCount(0);
});

test('a status poll that answers after the install finished does not replace the final status', async ({ page }) => {
	await openDictation(page);
	await startInstallWithPollInFlight(page);

	await harness(page, 'finishInstall', { state: 'ready' });
	await expect(page.getByRole('button', { name: 'Reinstall' })).toBeVisible();

	// The poll sent while the install was running answers last, with the
	// progress it saw then.
	await harness(page, 'answerPolls', { state: 'installing', progress: 0.4 });
	await page.waitForTimeout(250);

	await expect(progress(page), 'the late poll put the page back to "installing"').toHaveCount(0);
	await expect(page.getByText('40%')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Reinstall' })).toBeVisible();
});

// @covers dictation: Parakeet installation and setup progress
test('a failed install keeps its error when a late poll answers', async ({ page }) => {
	await openDictation(page);
	await startInstallWithPollInFlight(page);

	await harness(page, 'finishInstall', { state: 'error', message: 'Download failed.' });
	await expect(page.getByText('Download failed.', { exact: false })).toBeVisible();

	await harness(page, 'answerPolls', { state: 'installing', progress: 0.4 });
	await page.waitForTimeout(250);

	await expect(progress(page)).toHaveCount(0);
	await expect(page.getByText('Download failed.', { exact: false })).toBeVisible();
});

test('closing Settings during an install stops polling the runtime status', async ({ page }) => {
	await openDictation(page);
	await startInstallWithPollInFlight(page);
	await harness(page, 'answerPolls', { state: 'installing', progress: 0.2 });
	await expect(progress(page)).toBeVisible();

	await harness(page, 'unmount');
	const before = await harness(page, 'statusQueries');
	// Three poll intervals.
	await page.waitForTimeout(1_600);
	const after = await harness(page, 'statusQueries');

	expect(after - before, 'runtime-status polls sent after Settings closed').toBe(0);
	await harness(page, 'finishInstall', { state: 'ready' });
});

test('moving to another server during an install stops its polls and its answers', async ({ page }) => {
	await openDictation(page);
	await startInstallWithPollInFlight(page);
	await harness(page, 'answerPolls', { state: 'installing', progress: 0.4 });
	await expect(progress(page)).toBeVisible();

	await harness(page, 'switchServer');
	await expect(progress(page)).toHaveCount(0);
	const before = await harness(page, 'statusQueries');

	// Studio's install and any poll in flight answer after Settings left it.
	await harness(page, 'answerPolls', { state: 'installing', progress: 0.6 });
	await harness(page, 'finishInstall', { state: 'ready' });
	await page.waitForTimeout(1_600);

	expect(await harness(page, 'statusQueries'), 'Studio polls sent after leaving it').toBe(before);
	await expect(progress(page)).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Reinstall' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Install engine and model' })).toBeEnabled();
});
