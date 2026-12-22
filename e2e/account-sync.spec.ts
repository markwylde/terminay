import { expect, type Page } from '@playwright/test';
import { test } from './support/isolated-test';
import {
	type SharedWebShellFixture,
	startSharedWebShellFixture,
} from './support/shared-web-shell-fixture';

let fixture: SharedWebShellFixture;
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({
		pages: ['/e2e/fixtures/account-sync.html'],
	});
});
test.afterAll(async () => {
	await fixture?.close();
});

const fixtureUrl = (query = '') =>
	`${fixture.origin}/e2e/fixtures/account-sync.html${query}`;
const hostActions = (page: Page) =>
	page.evaluate(
		() => (window as unknown as { __hostActions: string[] }).__hostActions,
	);
const syncSwitch = (page: Page, name: string) =>
	page.getByRole('switch', { name, exact: true });

for (const size of [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'window', width: 960, height: 800 },
])
	test.describe(size.name, () => {
		test.use({ viewport: { width: size.width, height: size.height } });

		// @covers account-sync: Syncing is chosen per server
		test('signing in shows a switch for each server, and nothing is synced until one is turned on', async ({
			page,
		}, testInfo) => {
			await page.goto(fixtureUrl());
			await expect(page.getByRole('switch')).toHaveCount(0);
			await page.getByRole('button', { name: 'Sign in…' }).click();
			await expect(page.getByText('Waiting for your browser')).toBeVisible();
			await expect(page.getByText('Sam Example')).toBeVisible();
			await expect(syncSwitch(page, 'Local')).not.toBeChecked();
			await expect(syncSwitch(page, 'LAN box')).toHaveAttribute(
				'aria-disabled',
				'true',
			);
			await expect(
				page.getByText(/Sync stopped because a device was removed/u),
			).toBeVisible();

			await syncSwitch(page, 'Local').click();
			await expect(syncSwitch(page, 'Local')).toBeChecked();
			await syncSwitch(page, 'Build box').click();
			await expect(page.getByText('Build box is offline.')).toBeVisible();
			await expect(syncSwitch(page, 'Build box')).not.toBeChecked();
			expect(await hostActions(page)).toEqual([
				'sign-in',
				'sync:local:a:true',
				'sync:remote:build:true',
			]);
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= window.innerWidth,
				),
			).toBe(true);
			await testInfo.attach(`sync-${size.name}`, {
				body: await page.screenshot({
					fullPage: true,
					path: testInfo.outputPath(`sync-${size.name}.png`),
				}),
				contentType: 'image/png',
			});
			await page.getByRole('button', { name: 'Sign out' }).click();
			await expect(page.getByRole('switch')).toHaveCount(0);
		});

		// @covers account-sync: Joining through sync is announced
		test('a joined device is kept or revoked from its notice', async ({
			page,
		}, testInfo) => {
			await page.goto(fixtureUrl('?page=exposure'));
			const notice = page.getByRole('heading', { name: 'Joined through sync' });
			await expect(notice).toBeVisible();
			await testInfo.attach(`notice-${size.name}`, {
				body: await page.screenshot({
					fullPage: true,
					path: testInfo.outputPath(`notice-${size.name}.png`),
				}),
				contentType: 'image/png',
			});
			await page.getByRole('button', { name: /^Keep /u }).click();
			await expect(notice).toHaveCount(0);
			expect(await hostActions(page)).toEqual(['keep:device-1']);

			await page.reload();
			await page.getByRole('button', { name: /^Revoke /u }).first().click();
			const question = page.getByRole('alertdialog').or(page.getByRole('dialog'));
			await expect(question).toContainText('sign it out of your account too');
			await question.getByRole('button', { name: 'Revoke' }).click();
			await expect(notice).toHaveCount(0);
			await expect(page.getByText('No trusted devices yet.')).toBeVisible();
			expect(await hostActions(page)).toEqual(['revoke:device-1']);
		});
	});

// @covers account-sync: A changed account key needs confirmation
test('a changed key is reviewed or declined, never accepted here', async ({
	page,
}) => {
	await page.goto(fixtureUrl('?status=key-changed'));
	await expect(page.getByText('Your account’s key changed')).toBeVisible();
	await expect(page.getByRole('switch')).toHaveCount(0);
	await page.getByRole('button', { name: 'Review…' }).click();
	await expect(syncSwitch(page, 'Local')).toBeVisible();
	expect(await hostActions(page)).toEqual(['key-confirm']);
});
