import { expect, test } from './fixtures';
import { pickOption, settingsChoice, settingsField } from './support/settings';

// The server desktop tools' permission group (ADR-0216): its own row in
// Settings > AI > Terminay MCP, asking by default and saying what it reaches.
// @covers mcp-desktop-control: Server desktop permission group
test('Settings lists the Server desktop permission, asking by default and naming what it reaches', async ({
	mainWindow,
	appHarness,
}, testInfo) => {
	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'terminay-mcp',
	});
	const row = settingsField(settings, 'Server desktop');
	await row.scrollIntoViewIfNeeded();
	await expect(row).toBeVisible();
	await expect(row).toContainText("See and control this server's desktop");
	await expect(row).toContainText("every project's windows");
	const choice = settingsChoice(settings, 'Server desktop');
	await expect(choice).toContainText('Ask permission');
	await settings.screenshot({ path: testInfo.outputPath('server-desktop-permission.png') });

	// It is chosen and saved like every other group.
	await pickOption(choice, 'deny');
	await expect(settings.getByText('Saved', { exact: true })).toBeVisible();
	await expect(choice).toContainText('Never allow');
	await pickOption(choice, 'ask');
	await expect(choice).toContainText('Ask permission');
});
