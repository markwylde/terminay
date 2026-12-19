import { expect, type Page} from '@playwright/test';
import { test } from './support/isolated-test';
import {
	type SharedWebShellFixture,
	startSharedWebShellFixture,
} from './support/shared-web-shell-fixture';

let fixture: SharedWebShellFixture;
// One fixture instance owns this file; keep its tests in declaration order
// when other independent files share the container's worker pool.
test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({ pages: ['/e2e/fixtures/settings-remote-access.html'] });
});
test.afterAll(async () => {
	await fixture?.close();
});

const fixtureUrl = (query = '') =>
	`${fixture.origin}/e2e/fixtures/settings-remote-access.html${query}`;

const hostActions = (page: Page) =>
	page.evaluate(
		() =>
			(window as unknown as { __remoteControlHostActions: string[] })
				.__remoteControlHostActions,
	);

const remoteList = (page: Page) =>
	page.getByRole('navigation', { name: 'Remote access' });
const listItem = (page: Page, name: string) =>
	remoteList(page).getByRole('button', { name: new RegExp(`^${name}`, 'u') });
/** The whole row of a list item: its name and, under it, its state. */
const listRow = (page: Page, name: string) =>
	remoteList(page)
		.locator('.settings-list-item')
		.filter({
			has: page.getByRole('button', { name: new RegExp(`^${name}`, 'u') }),
		});
const savedServerLabels = (page: Page) =>
	remoteList(page)
		.locator('.settings-list-section')
		.filter({ hasText: 'Saved servers' })
		.locator('.settings-list-item-label');
const detailTitle = (page: Page) => page.locator('.settings-detail-title');
/** An item opened from the list replaces it; this returns to the list. */
const back = (page: Page) => page.locator('.settings-shell .tds-back').click();

test('Opening Remote access shows This server, then the saved servers, with exposure selected', async ({
	page,
}) => {
	await page.goto(fixtureUrl());
	await expect(
		remoteList(page).locator('.settings-list-section-title'),
	).toHaveText(['This server', 'Saved servers']);
	// This server is named after the selected server and says whether it is exposed.
	await expect(listRow(page, 'Local')).toContainText('Not exposed');
	await expect(listItem(page, 'Local')).toHaveAttribute('aria-current', 'true');
	// Local is this computer, not a saved server: This server covers it.
	await expect(savedServerLabels(page)).toHaveText([
		'studio.example',
		'Old build box',
	]);
	await expect(
		page.getByRole('button', { name: 'Add server…' }),
	).toBeVisible();
	// The list fills the section; This server opens its exposure in its place.
	await listItem(page, 'Local').click();
	await expect(detailTitle(page)).toHaveText('Local');
	await expect(page.getByText('Exposure panel for Local')).toBeVisible();
	await expect(remoteList(page)).toHaveCount(0);
});

test('Exposure options live with exposure, not with a saved server', async ({
	page,
}) => {
	await page.goto(fixtureUrl());
	const options = page.getByRole('region', { name: 'Remote exposure' });
	await listItem(page, 'Local').click();
	await expect(options).toBeVisible();
	await back(page);
	await listItem(page, 'studio.example').click();
	await expect(options).toHaveCount(0);
	await expect(page.getByText('Exposure panel for Local')).toHaveCount(0);
});

// @covers connections-and-client-hosts: Save name always answers
test('a saved server is renamed and forgotten from its detail', async ({
	page,
}) => {
	await page.goto(fixtureUrl());
	await listItem(page, 'Old build box').click();
	const detail = page.getByRole('region', { name: 'Old build box' });
	await expect(detailTitle(page)).toHaveText('Old build box');
	// Only what can be done to a remembered server is offered.
	await expect(detail.getByRole('button')).toHaveText(['Rename', 'Forget…']);

	await detail.getByRole('button', { name: 'Rename' }).click();
	// Save name is never off: pressed with no name, the field says what is
	// missing and takes focus.
	const name = page.getByLabel('Connection name');
	await name.fill('   ');
	const save = page.getByRole('button', { name: 'Save name' });
	await expect(save).toBeEnabled();
	await save.click();
	await expect(name).toBeFocused();
	await expect(name).toHaveAccessibleDescription(/Give the connection a name\./);
	await expect(detailTitle(page)).toHaveText('Old build box');
	await name.fill('Build box');
	await save.click();
	await expect(detailTitle(page)).toHaveText('Build box');
	await expect(page.getByText('Connection renamed.')).toBeVisible();

	// Forget asks first, says what it does not do, and can be withdrawn.
	const renamed = page.getByRole('region', { name: 'Build box' });
	await renamed.getByRole('button', { name: 'Forget' }).click();
	const confirm = page.getByRole('region', { name: 'Confirm forget' });
	// It names the saved server, not a "local profile", and offers Cancel first.
	await expect(
		confirm.getByRole('heading', { name: 'Forget Build box?' }),
	).toBeVisible();
	await expect(confirm).toContainText(
		'Forgetting does not revoke server access.',
	);
	await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(confirm).toHaveCount(0);
	await expect(renamed).toBeVisible();

	// Forgotten, the open server is gone and the list shows again.
	await renamed.getByRole('button', { name: 'Forget' }).click();
	await page.getByRole('button', { name: 'Forget server' }).click();
	await expect(savedServerLabels(page)).toHaveText(['studio.example']);
	expect(await hostActions(page)).toEqual([
		'rename:remote:old:Build box',
		'forget:remote:old',
	]);
});

test('Saved servers do not follow the selector', async ({ page }) => {
	await page.goto(fixtureUrl());
	await page.getByLabel('Server').selectOption('studio.example');
	// This server follows the selector...
	await expect(listItem(page, 'studio.example')).toHaveCount(2);
	await expect(
		remoteList(page)
			.locator('.settings-list-section')
			.filter({ hasText: 'This server' })
			.locator('.settings-list-item-label'),
	).toHaveText(['studio.example']);
	// ...and the host's saved servers do not.
	await expect(savedServerLabels(page)).toHaveText([
		'studio.example',
		'Old build box',
	]);
	await listItem(page, 'studio.example').first().click();
	await expect(page.getByText('Exposure panel for studio.example')).toBeVisible();
});

test('Adding a server shows the pair form in the detail and how to start a server', async ({
	context,
	page,
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto(fixtureUrl('?version=5.13.0-main.3312.nightly'));
	await page.getByRole('button', { name: 'Add server…' }).click();
	await expect(detailTitle(page)).toHaveText('Add server');
	// The form replaces the list.
	await expect(remoteList(page)).toHaveCount(0);

	// The pairing field comes first, and the guide is visible without a click.
	const form = page.getByRole('form', { name: 'Add connection' });
	await expect(form.getByLabel('Pairing URL')).toBeEditable();
	const guide = page.getByRole('region', { name: "Don't have a server yet?" });
	const docker = guide.getByRole('radio', { name: /^Docker/u });
	const linux = guide.getByRole('radio', { name: /^Linux host/u });
	await expect(docker).toBeChecked();
	await expect(linux).not.toBeChecked();
	const startDocker =
		'docker run -d --name terminay -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay markwylde/terminay:5.13.0-main.3312.nightly';
	await expect(guide.getByText(startDocker, { exact: true })).toBeVisible();
	await expect(
		guide.getByText('docker exec -it terminay terminay daemon qr-code', {
			exact: true,
		}),
	).toBeVisible();

	// Copying places exactly that command on the clipboard and says so.
	const copyStart = guide.getByRole('button', {
		name: 'Copy command: Start the server',
	});
	await copyStart.click();
	await expect(copyStart).toHaveText('Copied');
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
		startDocker,
	);

	// The further options stay out of the way until asked for.
	const publicCommand = guide.getByText(/TERMINAY_PUBLIC_HOST=/u);
	const hostNetwork = guide.getByText(/--network host/u);
	await expect(publicCommand).toBeHidden();
	await expect(hostNetwork).toBeHidden();
	await guide.getByText('More options').click();
	await expect(publicCommand).toContainText(
		'markwylde/terminay:5.13.0-main.3312.nightly',
	);
	await expect(hostNetwork).toBeVisible();
	await expect(
		guide.getByRole('link', { name: 'Installation guide' }),
	).toHaveAttribute('href', 'https://terminay.com/docs/installation');

	// The choice is one keyboard stop; arrows move it. A Nightly client installs
	// the rolling channel on a Linux host.
	await docker.focus();
	await page.keyboard.press('ArrowRight');
	await expect(linux).toBeChecked();
	await expect(linux).toBeFocused();
	await expect(
		guide.getByText('sudo npx terminay daemon install main', { exact: true }),
	).toBeVisible();
	await expect(copyStart).toHaveText('Copy');

	// Pairing with a link the person already has adds a saved server.
	await form.getByLabel('Pairing URL').fill('https://paired.example/v1/#pair');
	await form.getByRole('button', { name: 'Continue pairing' }).click();
	await expect(savedServerLabels(page)).toHaveText([
		'studio.example',
		'Old build box',
		'paired.example',
	]);
	await expect(form).toBeHidden();
	expect(await hostActions(page)).toEqual([
		'pair:https://paired.example/v1/#pair',
		'refresh',
	]);
});

test('a development build and an absent version name the untagged image', async ({
	page,
}) => {
	for (const query of ['', '?version=0.0.0', '?version=5.13.0%20%26%26%20id']) {
		await page.goto(fixtureUrl(query));
		await page.getByRole('button', { name: 'Add server…' }).click();
		await expect(
			page.getByText(
				'docker run -d --name terminay -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay markwylde/terminay',
				{ exact: true },
			),
		).toBeVisible();
		await page.getByRole('radio', { name: /^Linux host/u }).click();
		await expect(
			page.getByText('sudo npx terminay daemon install', { exact: true }),
		).toBeVisible();
	}
});

test('at phone width Remote access shows one column at a time and commands wrap', async ({
	browser,
}) => {
	const context = await browser.newContext({
		hasTouch: true,
		isMobile: true,
		viewport: { width: 390, height: 820 },
	});
	const page = await context.newPage();
	await page.goto(fixtureUrl('?version=5.13.0'));
	const shell = page.locator('.settings-shell');
	await expect(shell).toHaveAttribute('data-settings-layout', 'narrow');
	// Remote access opens on its list.
	await expect(listItem(page, 'studio.example')).toBeVisible();
	await page.getByRole('button', { name: 'Add server…' }).tap();
	await expect(page.getByRole('form', { name: 'Add connection' })).toBeVisible();
	await page.getByText('More options').tap();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	await context.close();
});

// @covers connections-and-client-hosts: Remote Control management surface
test('Empty saved-server list keeps This server and says where servers appear', async ({
	page,
}) => {
	await page.goto(fixtureUrl('?servers=none'));
	await expect(
		page.getByText('Servers this computer connects to appear here.'),
	).toBeVisible();
	await expect(savedServerLabels(page)).toHaveCount(0);
	await listItem(page, 'Local').click();
	await expect(page.getByText('Exposure panel for Local')).toBeVisible();
});

// @covers connections-and-client-hosts: Saved server danger zone in Remote Access settings
// @covers connections-and-client-hosts: Saved server status in Remote Access settings
test('A saved server says whether this window holds it, and keeps Forget in a danger zone', async ({
	page,
}, testInfo) => {
	const shoot = async (name: string) => {
		const path = testInfo.outputPath(`${name}.png`);
		await page.screenshot({ path });
		await testInfo.attach(name, { path, contentType: 'image/png' });
	};
	await page.setViewportSize({ width: 1280, height: 820 });
	await page.emulateMedia({ colorScheme: 'dark' });
	await page.goto(fixtureUrl());
	// An attached server shows its connection; a saved one says it is not attached.
	await expect(listRow(page, 'studio.example')).toContainText(
		'Connected · attached',
	);
	await expect(listRow(page, 'Old build box')).toContainText(
		'Saved · not attached',
	);

	await listItem(page, 'studio.example').click();
	const attached = page.getByRole('region', { name: 'studio.example' });
	await expect(attached.locator('[data-settings-server-status]')).toHaveText(
		'Idle, connected',
	);
	await expect(attached).toContainText('Attached to this window.');

	await back(page);
	await listItem(page, 'Old build box').click();
	const detail = page.getByRole('region', { name: 'Old build box' });
	await expect(detail.getByRole('heading', { level: 3 })).toHaveText([
		'Connection',
		'Danger zone',
	]);
	await shoot('saved-server-detail');

	await detail.getByRole('button', { name: 'Forget' }).click();
	const confirm = page.getByRole('region', { name: 'Confirm forget' });
	await expect(confirm).toBeVisible();
	// The confirmation sits in the danger zone, clear of the Connection card.
	const card = await detail
		.getByRole('form', { name: 'Connection' })
		.boundingBox();
	const box = await confirm.boundingBox();
	expect(card).not.toBeNull();
	expect(box).not.toBeNull();
	if (card !== null && box !== null)
		expect(box.y).toBeGreaterThanOrEqual(card.y + card.height + 16);
	await shoot('saved-server-forget-confirm');

	// Rename swaps the actions for its form and puts the danger zone away.
	await detail.getByRole('button', { name: 'Rename' }).click();
	await expect(confirm).toHaveCount(0);
	await expect(detail.getByRole('heading', { level: 3 })).toHaveText([
		'Connection',
	]);
	await shoot('saved-server-rename');

	// Light mode is loaded fresh, as a light-mode user opens it.
	await page.emulateMedia({ colorScheme: 'light' });
	await page.goto(fixtureUrl());
	await listItem(page, 'Old build box').click();
	await shoot('saved-server-detail-light');
	await detail.getByRole('button', { name: 'Forget' }).click();
	await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await shoot('saved-server-forget-confirm-light');
});
