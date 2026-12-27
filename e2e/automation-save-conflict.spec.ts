import type { Page } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import { frontHomeTab as front } from './support/home-tabs';

/**
 * Two clients of one server: an editor held open on one while the other changes
 * the same automation.
 */

const editor = (page: Page) =>
	front(page).locator('[data-terminay-automation-editor]');
const field = (page: Page, name: string) =>
	editor(page).locator(`[data-terminay-automation-field="${name}"]`);
const detail = (page: Page) =>
	front(page).locator('[data-terminay-automation-detail]');
const save = (page: Page) =>
	front(page).locator('[data-terminay-automation-save]');

async function openAutomations(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Home', exact: true }).click();
	await page.locator('[data-terminay-home-section-tab="automations"]').click();
	await expect(
		front(page).locator('[data-terminay-automation-new]').first(),
	).toBeVisible();
}

async function openAutomation(page: Page, name: string): Promise<void> {
	await openAutomations(page);
	await page
		.locator('[data-terminay-automation-row]')
		.filter({ has: page.getByText(name, { exact: true }) })
		.locator('[data-terminay-automation-open]')
		.click();
	await expect(detail(page)).toContainText(name);
}

// @covers automations: Saving keeps changes made elsewhere
test('saving an editor held open over a change made elsewhere writes nothing until the newer copy is loaded', async ({
	browserWorkspace,
	context,
	mainWindow,
}) => {
	const name = `Held open ${Date.now()}`;
	await openAutomations(mainWindow);
	await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
	await field(mainWindow, 'name').fill(name);
	await field(mainWindow, 'command').fill('echo old-command');
	await save(mainWindow).click();
	await expect(detail(mainWindow)).toContainText(name);
	await front(mainWindow).locator('[data-terminay-automation-edit]').click();
	await expect(field(mainWindow, 'command')).toHaveValue('echo old-command');

	// The other client changes the command and disables the automation.
	const other = await context.newPage();
	await other.addInitScript({ content: browserWorkspace.initScript });
	await other.goto(`${browserWorkspace.origin}/server.html`);
	await openAutomation(other, name);
	await front(other).locator('[data-terminay-automation-edit]').click();
	await field(other, 'command').fill('echo new-command');
	await save(other).click();
	await expect(detail(other)).toContainText('echo new-command');
	const enabled = front(other).locator('[data-terminay-automation-detail-enabled]');
	await enabled.click({ force: true });
	await expect(detail(other)).toContainText('Runs only when you run it');

	// The first client changes only the name, and saves.
	await field(mainWindow, 'name').fill(`${name} renamed`);
	await save(mainWindow).click();
	const notice = editor(mainWindow).locator(
		'[data-terminay-automation-changed]',
	);
	await expect(notice.or(detail(mainWindow))).toBeVisible();

	// What the server now holds, read afresh.
	await other.reload({ waitUntil: 'domcontentloaded' });
	await openAutomations(other);
	await other
		.locator('[data-terminay-automation-row]')
		.filter({ hasText: name })
		.locator('[data-terminay-automation-open]')
		.click();
	await expect(detail(other)).toContainText('echo new-command');
	await expect(detail(other)).toContainText('Runs only when you run it');

	// The first client is told, keeps what was typed, and can take the newer copy.
	await expect(notice).toBeInViewport();
	await expect(field(mainWindow, 'name')).toHaveValue(`${name} renamed`);
	await editor(mainWindow)
		.getByRole('button', { name: 'Load newer copy' })
		.click();
	await expect(notice).toHaveCount(0);
	await expect(field(mainWindow, 'command')).toHaveValue('echo new-command');
	await field(mainWindow, 'name').fill(`${name} renamed`);
	await save(mainWindow).click();
	await expect(detail(mainWindow)).toContainText(`${name} renamed`);
	await expect(detail(mainWindow)).toContainText('echo new-command');
	await expect(detail(mainWindow)).toContainText('Runs only when you run it');
	await other.close();
});
