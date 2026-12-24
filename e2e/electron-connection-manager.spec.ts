import { expect, test } from './fixtures';
import { settingsCategory, settingsSidebar } from './support/settings';
import { openRemoteMenu } from './support/ui';

test('Electron opens Remote access as the Local server\'s exposure page', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const manager = await appHarness.openRemoteAccessSettings(mainWindow);
	await expect(settingsSidebar(manager)).toBeVisible();
	await expect(manager.locator('.settings-content')).toBeVisible();
	await expect(
		settingsSidebar(manager).getByRole('heading', { name: 'Local', level: 2 }),
	).toBeVisible();
	// Remote Access belongs to the server it exposes: the Local tile is chosen.
	await expect(
		manager.locator('[data-settings-place="server"][aria-pressed="true"]'),
	).toHaveAttribute('data-settings-place-name', 'Local');
	await expect(
		manager.locator('[data-settings-category][aria-current="true"]'),
	).toContainText('Remote access');
	await expect(manager.locator('[role="dialog"]')).toHaveCount(0);
	const url = new URL(manager.url()).searchParams;
	expect(url.get('auxiliary')).toBe('settings');
	expect(url.get('section')).toBe('remote');
	// The exposure page is a page, not a list: saved servers live elsewhere.
	await expect(manager.locator('.settings-list-column')).toHaveCount(0);
	await expect(
		manager.getByRole('region', { name: 'Server exposure' }),
	).toBeVisible();
	await expect(manager.locator('#section-remote-access-host')).toBeVisible();
	// No other Settings category draws the exposure options.
	await settingsCategory(manager, 'Interaction').click();
	await expect(manager.locator('#section-remote-access-host')).toHaveCount(0);
});

test('This device: Servers lists saved servers and adds one', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const manager = await appHarness.openServersSettings(mainWindow);
	await expect(
		manager.locator('[data-settings-place="device"]'),
	).toHaveAttribute('aria-pressed', 'true');
	await expect(
		manager.locator('[data-settings-category][aria-current="true"]'),
	).toContainText('Servers');
	// No saved servers yet: one empty state is the whole section.
	await expect(manager.getByText(/^No saved servers yet\./u)).toHaveCount(1);
	await expect(manager.getByRole('navigation', { name: 'Servers' })).toHaveCount(0);
	await expect(manager.locator('#section-remote-access-host')).toHaveCount(0);

	await manager.getByRole('button', { name: 'Add server…' }).click();
	await expect(
		manager.locator('form[aria-label="Add connection"]'),
	).toBeVisible();
	await expect(manager.getByLabel('Pairing URL')).toBeVisible();
	// A person with no server is shown how to start one, naming the image
	// this build matches: a development build names the newest release.
	const guide = manager.getByRole('region', {
		name: "Don't have a server yet?",
	});
	await expect(
		guide.getByText(
			'docker run -d --name terminay -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay markwylde/terminay',
			{ exact: true },
		),
	).toBeVisible();
	await expect(guide.getByText(/TERMINAY_PUBLIC_HOST=/u)).toBeHidden();
	await guide.getByText('More options').click();
	await expect(guide.getByText(/TERMINAY_PUBLIC_HOST=/u)).toBeVisible();
	await expect(
		manager.getByRole('button', { name: 'Continue pairing', exact: true }),
	).toBeVisible();
});

test('Connect a server on the rail opens This device: Servers with the add form', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const manager = await appHarness.openRemoteAccessSettings(mainWindow);
	await manager.getByRole('button', { name: 'Connect a server' }).click();
	await expect(
		manager.locator('[data-settings-place="device"]'),
	).toHaveAttribute('aria-pressed', 'true');
	await expect(
		manager.locator('form[aria-label="Add connection"]'),
	).toBeVisible();
});

test('the header connection menu opens Settings at This device: Servers', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const connectionMenu = mainWindow.getByRole('button', {
		name: /Open connection menu/,
	});
	await expect(connectionMenu).toHaveAttribute(
		'aria-label',
		/^Open connection menu, Local, not exposed\b/u,
	);
	const manager = await appHarness.openChildWindow(async () => {
		await connectionMenu.click();
		await mainWindow.getByRole('button', { name: 'Manage connections' }).click();
	});
	const url = new URL(manager.url()).searchParams;
	expect(url.get('auxiliary')).toBe('settings');
	expect(url.get('section')).toBe('servers');
	// This device has no saved servers yet, so Servers says so once.
	await expect(manager.getByText(/^No saved servers yet\./u)).toBeVisible();
	await expect(
		manager.getByRole('button', { name: 'Add server…', exact: true }),
	).toBeVisible();
});

test('the Remote access command, as the pending-approval notification sends it, opens Settings at Remote access', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const manager = await appHarness.openChildWindow(async () => {
		await appHarness.sendAppCommand('open-remote-control', mainWindow);
	});
	expect(new URL(manager.url()).searchParams.get('section')).toBe('remote');
	await expect(
		manager.getByRole('region', { name: 'Server exposure' }),
	).toBeVisible();
});

test('Create pairing link opens the pairing dialog over Settings, and Escape closes only it', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const manager = await appHarness.openRemoteAccessSettings(mainWindow);
	const exposure = manager.getByRole('region', { name: 'Server exposure' });
	const expose = exposure.getByRole('button', { name: 'Expose this server…' });
	const unavailable = exposure.getByText(
		'Desktop WebRTC Relay is unavailable in this build because its authenticated hosted signaling runtime is not installed.',
		{ exact: true },
	);
	const createPairingLink = exposure.getByRole('button', { name: 'Create pairing link' });
	await expect(expose).toBeVisible();
	// The panel initially shows an enabled button before the server status
	// arrives. Skip only for the server's explicit build capability error.
	if (!(await unavailable.isVisible())) {
		try {
			await expose.click({ timeout: 60_000 });
		} catch (error) {
			if (!(await unavailable.isVisible())) throw error;
		}
	}
	await expect(createPairingLink.or(unavailable)).toBeVisible();
	test.skip(
		await unavailable.isVisible(),
		'WebRTC exposure is unavailable in this build, so no pairing link can be made.',
	);
	await createPairingLink.click();
	const dialog = manager.getByRole('dialog');
	await expect(dialog).toBeVisible();
	await manager.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
	await expect(
		manager.getByRole('region', { name: 'Server exposure' }),
	).toBeVisible();
	await exposure.getByRole('button', { name: 'Stop exposure' }).click();
});

// @covers connections-and-client-hosts: Connection menu contents
test('the header connection menu lists Local and omits Switch connections', async ({
	mainWindow,
}) => {
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	await openRemoteMenu(mainWindow);
	const menu = mainWindow
		.locator('[role="menu"][aria-label="Connection menu"]:visible')
		.first();
	await expect(
		menu.getByRole('menuitemradio', { name: 'Local' }),
	).toBeVisible();
	await expect(
		menu.getByRole('button', { name: 'Switch connections' }),
	).toHaveCount(0);
});
