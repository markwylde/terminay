import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chooseOption, settingsChoice } from './support/settings';
import { settledTerminalSessionId } from './support/terminal-session';
import {
	cancelEditWindow,
	openProjectEditWindow,
	submitEditWindow,
} from './support/ui';

const profileName = 'E2E isolated shell';
const profileSecret = 'not-visible-in-catalogue';

function profileCard(page: Page, name: string): Locator {
	return page.locator('.shell-profile-card').filter({
		has: page.locator('.shell-profile-card__title', { hasText: name }),
	});
}

/** The options a choice offers, read the way a person does: open it, look, close it. */
async function withOptions(
	choice: Locator,
	check: (list: Locator) => Promise<void>,
): Promise<void> {
	await choice.click();
	const list = choice.page().getByRole('listbox');
	await expect(list).toBeVisible();
	await check(list);
	await choice.page().keyboard.press('Escape');
	await expect(list).toHaveCount(0);
}

/** Opens a custom profile's More menu. */
async function openProfileMenu(card: Locator, name: string): Promise<void> {
	await card.getByRole('button', { name: `${name} profile`, exact: true }).click();
}

async function openShellSettings(
	appHarness: {
		openSettingsWindow: (options: {
			page: Page;
			sectionId: string;
		}) => Promise<Page>;
	},
	page: Page,
) {
	const settingsWindow = await appHarness.openSettingsWindow({
		page,
		sectionId: 'shell-launch',
	});
	await expect(
		settingsWindow.getByRole('heading', { name: 'Shell profiles' }),
	).toBeVisible();
	await expect(settingsWindow.locator('.shell-profiles')).toHaveAttribute(
		'aria-busy',
		'false',
	);
	return settingsWindow;
}

async function createProfile(
	settingsWindow: Page,
	name = profileName,
): Promise<void> {
	await settingsWindow.getByRole('button', { name: 'New profile' }).click();
	const editor = settingsWindow.getByRole('dialog', {
		name: 'Create shell profile',
	});
	await expect(editor).toBeVisible();
	await editor.getByLabel('Name').fill(name);
	await chooseOption(editor, 'Target type', 'system');
	await expect(
		editor.getByRole('heading', { name: 'Advanced launch options' }),
	).toBeVisible();
	await editor.getByRole('button', { name: 'Add argument' }).click();
	await editor
		.getByRole('textbox', { name: 'Argument 1', exact: true })
		.fill('-i');
	await editor
		.getByRole('button', { name: 'Add environment variable' })
		.click();
	await editor
		.getByLabel('Environment name 1')
		.fill('E2E_VISIBLE_ONLY_IN_DETAIL');
	await editor.getByLabel('Environment value 1').fill(profileSecret);
	await editor.getByRole('button', { name: 'Validate and save' }).click();
	await expect(editor).toHaveCount(0);
	await expect(profileCard(settingsWindow, name)).toBeVisible();
}

test.describe('shell profiles', () => {
	// @covers shell-profiles-and-terminal-launch: Default selectors and discovered-profile actions
	// @covers shell-profiles-and-terminal-launch: Profile manager and editor
	// @covers shell-profiles-and-terminal-launch: Referenced profile deletion and unavailable selections
	// @covers shell-profiles-and-terminal-launch: Shell settings page
	test('manages redacted profiles, durable defaults, project references, and existing sessions', async ({
		appHarness,
		mainWindow,
	}) => {
		const originalSessionId = await settledTerminalSessionId(
			mainWindow.locator('.terminal-panel').first(),
		);

		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		// The defaults and each group of profiles sit in a card.
		await expect(
			settingsWindow.locator('.shell-profiles-overview .tds-card'),
		).toBeVisible();
		await expect(
			settingsWindow.locator('.tds-card .shell-profile-list').first(),
		).toBeVisible();
		const defaultProfile = settingsChoice(settingsWindow, 'Default shell profile');
		await expect(defaultProfile).toHaveAttribute('data-value', 'system');
		await expect(
			settingsChoice(settingsWindow, 'New terminals start in'),
		).toHaveAttribute('data-value', 'current');

		const discoveredCards = settingsWindow
			.locator('.shell-profile-group')
			.filter({ hasText: 'Discovered on this server' })
			.locator('.shell-profile-card');
		await expect(discoveredCards.first()).toBeVisible();
		const discoveredName = (
			await discoveredCards
				.first()
				.locator('.shell-profile-card__title')
				.textContent()
		)?.trim();
		expect(discoveredName).toBeTruthy();
		await withOptions(defaultProfile, async (list) => {
			await expect(
				list.getByRole('option', { name: discoveredName!, exact: true }),
			).toHaveCount(0);
		});
		await discoveredCards.first().getByRole('button', { name: 'Copy' }).click();
		const copiedEditor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		await expect(copiedEditor.getByLabel('Name')).toHaveValue(
			`${discoveredName} copy`,
		);
		await copiedEditor.getByRole('button', { name: 'Cancel' }).click();

		await createProfile(settingsWindow);
		const card = profileCard(settingsWindow, profileName);
		await expect(card).toContainText('Available');
		await expect(card).toContainText('1 argument');
		await expect(card).toContainText('1 environment');
		await expect(card).not.toContainText(profileSecret);

		await card.getByRole('button', { name: 'Edit' }).click();
		const editor = settingsWindow.getByRole('dialog', {
			name: 'Edit shell profile',
		});
		await expect(editor.getByLabel('Environment value 1')).toHaveValue(
			profileSecret,
		);
		await editor.getByRole('button', { name: 'Cancel' }).click();

		await withOptions(defaultProfile, async (list) => {
			await expect(
				list.getByRole('option', { name: profileName, exact: true }),
			).not.toHaveAttribute('aria-disabled', 'true');
		});
		await chooseOption(settingsWindow, 'Default shell profile', profileName);
		await expect(card).toContainText('Server default');
		await settingsWindow.close();

		await expect(
			mainWindow.locator(
				`[data-terminay-terminal-session-id="${originalSessionId}"]`,
			),
		).toBeVisible();

		const editWindow = await openProjectEditWindow(mainWindow);
		await chooseOption(editWindow, 'Default shell profile', profileName);
		await submitEditWindow(editWindow);

		const reopenedProjectEditor = await openProjectEditWindow(mainWindow);
		await expect(
			settingsChoice(reopenedProjectEditor, 'Default shell profile'),
		).toHaveAttribute('data-value', /profile:/);
		await cancelEditWindow(reopenedProjectEditor);

		const referencedSettings = await openShellSettings(appHarness, mainWindow);
		const referencedCard = profileCard(referencedSettings, profileName);
		await expect(referencedCard).toContainText('1 project');
		// Delete is off, and says why, in the profile's More menu.
		await openProfileMenu(referencedCard, profileName);
		const deleteItem = referencedSettings.getByRole('menuitem', {
			name: /^Delete/u,
		});
		await expect(deleteItem).toHaveAttribute('aria-disabled', 'true');
		await expect(deleteItem).toContainText(
			/server default|projects that use it/,
		);
	});

	// @covers shell-profiles-and-terminal-launch: Deleting a custom profile offers Undo
	// @covers shell-profiles-and-terminal-launch: Settings clarity, accessibility, and validation
	test('preserves editor input on a duplicate-name conflict', async ({
		appHarness,
		mainWindow,
	}) => {
		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		await createProfile(settingsWindow, 'Conflicting profile name');

		await settingsWindow.getByRole('button', { name: 'New profile' }).click();
		const conflictingEditor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		await conflictingEditor.getByLabel('Name').fill('Conflicting profile name');
		await conflictingEditor
			.getByRole('textbox', { name: 'Executable', exact: true })
			.fill('/bin/zsh');
		await conflictingEditor
			.getByRole('button', { name: 'Validate and save' })
			.click();

		await expect(conflictingEditor).toBeVisible();
		await expect(conflictingEditor.getByLabel('Name')).toHaveValue(
			'Conflicting profile name',
		);
		await expect(conflictingEditor.getByLabel('Name')).toHaveAttribute(
			'aria-invalid',
			'true',
		);
		await expect(conflictingEditor.getByRole('alert')).toContainText(
			/already|duplicate|unique/i,
		);
		await conflictingEditor.getByRole('button', { name: 'Cancel' }).click();

		const currentCard = profileCard(settingsWindow, 'Conflicting profile name');
		await openProfileMenu(currentCard, 'Conflicting profile name');
		await settingsWindow
			.getByRole('menuitem', { name: 'Delete', exact: true })
			.click();
		// Nothing is asked: the profile leaves the list and the toast offers Undo.
		const dialogs = await appHarness.dialogs(settingsWindow);
		const toast = settingsWindow.locator('.tds-toast');
		await expect(toast).toContainText('Conflicting profile name deleted.');
		await expect(currentCard).toHaveCount(0);
		expect(
			(await dialogs.getCalls()).filter((call) =>
				call.message.includes('Delete Conflicting profile name?'),
			),
		).toEqual([]);

		// Undo puts it back; the server was never told.
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(toast).toHaveCount(0);
		await expect(currentCard).toBeVisible();

		// Deleted again and the toast closed, it is gone from the server too.
		await openProfileMenu(currentCard, 'Conflicting profile name');
		await settingsWindow
			.getByRole('menuitem', { name: 'Delete', exact: true })
			.click();
		await expect(currentCard).toHaveCount(0);
		await toast.getByRole('button', { name: 'Close' }).click();
		await expect(toast).toHaveCount(0);
		await settingsWindow.close();
		const reopened = await openShellSettings(appHarness, mainWindow);
		await expect(reopened.locator('.shell-profile-card').first()).toBeVisible();
		await expect(profileCard(reopened, 'Conflicting profile name')).toHaveCount(0);
	});

	test('preserves an unavailable profile for repair without selecting it by default', async ({
		appHarness,
		mainWindow,
	}) => {
		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		await settingsWindow.getByRole('button', { name: 'New profile' }).click();
		const editor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		await editor.getByLabel('Name').fill('Unavailable executable');
		await editor
			.getByRole('textbox', { name: 'Executable', exact: true })
			.fill('/definitely/missing/terminay-e2e-shell');
		await editor.getByRole('button', { name: 'Validate and save' }).click();

		await expect(editor).toHaveCount(0);
		const unavailableCard = profileCard(
			settingsWindow,
			'Unavailable executable',
		);
		await expect(unavailableCard).toContainText(/unavailable/i);
		const defaultProfile = settingsChoice(settingsWindow, 'Default shell profile');
		await expect(defaultProfile).toHaveAttribute('data-value', 'system');
		await withOptions(defaultProfile, async (list) => {
			await expect(
				list.getByRole('option', { name: /^Unavailable executable/u }),
			).toHaveAttribute('aria-disabled', 'true');
		});

		await unavailableCard.getByRole('button', { name: 'Edit' }).click();
		const repairEditor = settingsWindow.getByRole('dialog', {
			name: 'Edit shell profile',
		});
		await expect(
			repairEditor.getByRole('textbox', { name: 'Executable', exact: true }),
		).toHaveValue('/definitely/missing/terminay-e2e-shell');
	});

	test('traps and restores editor focus and remains usable at narrow widths', async ({
		appHarness,
		mainWindow,
	}) => {
		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		const newProfileButton = settingsWindow.getByRole('button', {
			name: 'New profile',
		});
		await newProfileButton.focus();
		await newProfileButton.click();

		const editor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		// The shared dialog frame names the editor, takes focus and keeps it.
		await expect(
			editor.getByRole('heading', { name: 'Create shell profile' }),
		).toBeVisible();
		await expect(editor).toBeFocused();
		const closeButton = editor.getByRole('button', {
			name: 'Close',
			exact: true,
		});
		await closeButton.focus();
		await settingsWindow.keyboard.press('Shift+Tab');
		// Focus wraps to the editor's last control: its verb, after Cancel.
		await expect(
			editor.getByRole('button', { name: 'Validate and save' }),
		).toBeFocused();
		await settingsWindow.keyboard.press('Tab');
		await expect(closeButton).toBeFocused();

		await settingsWindow.keyboard.press('Escape');
		await expect(editor).toHaveCount(0);
		await expect(newProfileButton).toBeFocused();

		await settingsWindow.setViewportSize({ width: 560, height: 720 });
		// A narrow window shows the defaults as a band to both edges, with each
		// choice inside it.
		const band = settingsWindow.locator('.shell-profiles-overview .tds-card');
		await expect
			.poll(async () => {
				const box = await band.boundingBox();
				return box === null ? null : [Math.round(box.x), Math.round(box.width)];
			})
			.toEqual([0, 560]);
		const choiceBox = await settingsChoice(
			settingsWindow,
			'Default shell profile',
		).boundingBox();
		expect(choiceBox!.x).toBeGreaterThanOrEqual(0);
		expect(choiceBox!.x + choiceBox!.width).toBeLessThanOrEqual(560);
		const firstCard = settingsWindow.locator('.shell-profile-card').first();
		await expect(firstCard).toBeVisible();
		const cardBox = await firstCard.boundingBox();
		const copyBox = await firstCard.getByRole('button').last().boundingBox();
		expect(cardBox!.x).toBeGreaterThanOrEqual(0);
		expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(560);
		expect(copyBox!.x + copyBox!.width).toBeLessThanOrEqual(560);
		await newProfileButton.click();
		const narrowEditor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		await expect(narrowEditor).toBeInViewport();
		const editorBox = await narrowEditor.boundingBox();
		expect(editorBox).not.toBeNull();
		expect(editorBox!.width).toBeLessThanOrEqual(560);
	});

	// @covers shell-profiles-and-terminal-launch: New Terminal actions and splits
	test('opens the one-off chooser from the command bar with keyboard-safe dismissal and launches once', async ({
		appHarness,
		mainWindow,
	}) => {
		const existingTabCount = await mainWindow
			.locator('.terminal-tab-content')
			.count();

		await appHarness.openMacroLauncher(mainWindow);
		await mainWindow
			.getByLabel('Search commands')
			.fill('new terminal with profile');
		await mainWindow
			.locator('.macro-launcher-item')
			.filter({ hasText: 'New terminal with profile…' })
			.click();
		const chooser = mainWindow.getByRole('dialog', {
			name: 'New terminal with profile',
		});
		await expect(chooser).toBeVisible();
		await expect(
			chooser.getByPlaceholder('Search shell profiles'),
		).toBeFocused();

		const closeButton = chooser.getByRole('button', {
			name: 'Close shell profile chooser',
		});
		await closeButton.focus();
		await mainWindow.keyboard.press('Shift+Tab');
		await expect(
			chooser.locator('.shell-profile-chooser__list > button').last(),
		).toBeFocused();
		await mainWindow.keyboard.press('Escape');
		await expect(chooser).toHaveCount(0);
		await expect
			.poll(() =>
				mainWindow.evaluate(() =>
					document.activeElement?.classList.contains('xterm-helper-textarea'),
				),
			)
			.toBe(true);

		await appHarness.openMacroLauncher(mainWindow);
		await mainWindow
			.getByLabel('Search commands')
			.fill('new terminal with profile');
		await mainWindow
			.locator('.macro-launcher-item')
			.filter({ hasText: 'New terminal with profile…' })
			.click();
		await mainWindow
			.getByRole('dialog', { name: 'New terminal with profile' })
			.getByRole('button', { name: 'System default' })
			.click();
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(
			existingTabCount + 1,
		);
		await expect(
			mainWindow.locator('.terminal-tab-content').last(),
		).toContainText('Terminal 2');
	});
});
