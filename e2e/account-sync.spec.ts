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
const row = (page: Page, name: string) =>
	page.locator('[data-sync-state]').filter({ hasText: name });

for (const size of [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'window', width: 960, height: 800 },
])
	test.describe(size.name, () => {
		test.use({
			viewport: { width: size.width, height: size.height },
			hasTouch: size.name === 'phone',
		});

		// @covers account-sync: Approved connections are in the account while signed in
		// @covers account-sync: An action that fails says so where it was asked for
		test('signing in lists every server, and a press that fails says so on its row', async ({
			page,
		}, testInfo) => {
			await page.goto(fixtureUrl());
			await expect(page.locator('[data-sync-state]')).toHaveCount(0);
			await page.getByRole('button', { name: 'Sign in…' }).click();
			await expect(page.getByText('Waiting for your browser')).toBeVisible();
			await expect(page.getByText('Sam Example')).toBeVisible();
			await expect(row(page, 'Local')).toHaveAttribute('data-sync-state', 'on');
			await expect(row(page, 'LAN box')).toContainText('reached directly');
			await expect(row(page, 'Build box')).toContainText('a device was removed');

			const allow = page.getByRole('button', { name: 'Allow new devices Build box' });
			await allow.click();
			await expect(row(page, 'Build box').getByRole('alert')).toHaveText(
				'Build box is offline.',
			);
			const open = page.getByRole('button', { name: 'Open Laptop' });
			await open.click();
			await expect(open).toHaveText('Opening…');
			await expect(row(page, 'Laptop').getByRole('alert')).toHaveText(
				'Laptop is offline or could not be reached.',
			);
			// One failure does not clear another.
			await expect(row(page, 'Build box').getByRole('alert')).toBeVisible();
			expect(await hostActions(page)).toEqual([
				'sign-in',
				'add:remote:build',
				'open:synced:laptop',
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
			await allow.click();
			await expect(row(page, 'Build box')).toHaveAttribute('data-sync-state', 'on');
			await expect(row(page, 'Build box').getByRole('alert')).toHaveCount(0);
			await page.getByRole('button', { name: 'Sign out' }).click();
			await expect(page.locator('[data-sync-state]')).toHaveCount(0);
		});

		// @covers account-sync: A paired administrator may confirm the first account remotely
		test('a pending request can be checked after local approval', async ({
			page,
		}, testInfo) => {
			await page.goto(fixtureUrl('?status=signed-in&pending'));
			const server = row(page, 'Build box');
			await expect(server).toContainText('Waiting for approval on the server');
			const check = server.getByRole('button', {
				name: 'Check approval Build box',
			});
			await expect(check).toBeVisible();
			expect(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= window.innerWidth,
				),
			).toBe(true);
			await testInfo.attach(`pending-${size.name}`, {
				body: await page.screenshot({
					path: testInfo.outputPath(`pending-${size.name}.png`),
					fullPage: true,
				}),
				contentType: 'image/png',
			});
			await check.click();
			await expect(server).toHaveAttribute('data-sync-state', 'on');
			expect(await hostActions(page)).toEqual(['add:remote:build']);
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

// @covers account-sync: A changed account key is confirmed first
test('a changed key is reviewed or declined, never accepted here', async ({
	page,
}) => {
	await page.goto(fixtureUrl('?status=key-changed'));
	await expect(page.getByText('Your account’s key changed')).toBeVisible();
	await expect(page.locator('[data-sync-state]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Review…' }).click();
	await expect(row(page, 'Local')).toBeVisible();
	expect(await hostActions(page)).toEqual(['key-confirm']);
});

const question = (page: Page) =>
	page.getByRole('alertdialog', {
		name: 'Allow access to studio-mac through your Puzed account?',
	});

for (const size of [
	{ name: 'phone', width: 390, height: 844 },
	{ name: 'window', width: 960, height: 800 },
])
	for (const scheme of ['light', 'dark'] as const)
		test.describe(`account access question, ${size.name}, ${scheme}`, () => {
			test.use({
				viewport: { width: size.width, height: size.height },
				colorScheme: scheme,
			});

			// @covers account-sync: The owner is asked before anything is uploaded
			// @covers account-sync: The question explains what it grants
			test('starts on manual pairing, explains itself, and Escape records nothing', async ({
				page,
			}, testInfo) => {
				await page.goto(fixtureUrl('?status=signed-in&ask=1'));
				const dialog = question(page);
				await expect(dialog).toContainText('Signed in as Sam Example on app.terminay.com');
				await expect(
					dialog.getByRole('button', { name: 'Keep manual pairing only' }),
				).toBeFocused();
				await dialog.getByText('How does this work?').click();
				await expect(dialog).toContainText('works once and is then replaced');
				await expect(dialog).toContainText('keep their access until you revoke them');
				await expect(
					dialog.getByRole('link', { name: 'About DarkAuth, which signs you in' }),
				).toHaveAttribute('href', 'https://darkauth.com');
				for (const name of ['Keep manual pairing only', 'Enable account access'])
					await expect(dialog.getByRole('button', { name })).toBeInViewport();
				await testInfo.attach(`account-access-question-${size.name}-${scheme}`, {
					body: await page.screenshot(),
					contentType: 'image/png',
				});
				await page.keyboard.press('Escape');
				await expect(dialog).toHaveCount(0);
				expect(await hostActions(page)).toEqual(['access-later']);
			});

			// @covers account-sync: Account access is reversible in Server Settings
			test('is turned on and off again in Server Settings', async ({
				page,
			}, testInfo) => {
				await page.goto(
					fixtureUrl('?page=exposure&status=signed-in&consent=declined'),
				);
				const setting = page.locator('[data-account-consent]');
				await expect(setting).toContainText('Off.');
				await page.getByRole('button', { name: 'Enable…' }).click();
				await question(page)
					.getByRole('button', { name: 'Enable account access' })
					.click();
				await expect(setting).toContainText('On.');
				await testInfo.attach(`account-access-settings-${size.name}-${scheme}`, {
					body: await page.screenshot(),
					contentType: 'image/png',
				});
				await page.getByRole('button', { name: 'Turn off' }).click();
				await expect(setting).toContainText('Off.');
				expect(await hostActions(page)).toEqual(['access-allow', 'access-stop']);
			});
		});
