import { rename } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chooseOption, setDeviceAppearance, settingsCategory, settingsChoice } from './support/settings';
import { expectBleedsIntoButton } from './support/joined-menu';
import { createAwaitingProject, createStartedProject } from './support/project-start';
import { typeInTerminal } from './support/terminal-input';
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
	test('launches a discovered Bash once from Shell settings', async ({
		appHarness,
		mainWindow,
	}, testInfo) => {
		const workspace = mainWindow.locator('.project-workspace--active');
		const terminals = workspace.locator('.terminal-tab-content');
		const tabCount = await terminals.count();
		const original = workspace.locator('.terminal-panel:visible');
		const cwd = await workspace.getAttribute('data-terminay-project-root');
		await typeInTerminal(
			'mkdir -p e2e-use-once && cd e2e-use-once && printf "cwd-%s\\n" ready\n',
			original,
		);
		await expect(original.locator('.xterm-rows')).toContainText('cwd-ready');

		const settingsWindow = await appHarness.openChildWindow(() =>
			appHarness.sendAppCommand('open-settings', mainWindow),
		);
		await settingsWindow.locator('[data-settings-place-name="Local"]').click();
		await settingsCategory(settingsWindow, 'Shell').click();
		await expect(settingsWindow.getByRole('heading', { name: 'Shell profiles' })).toBeVisible();
		await settingsWindow.getByRole('searchbox', { name: 'Search shell profiles' }).fill('bash');
		const bash = settingsWindow
			.locator('[data-shell-profile-group="discovered"]')
			.locator('.shell-profile-card')
			.filter({ has: settingsWindow.getByText('Bash', { exact: true }) })
			.first();
		await expect(bash).toBeVisible();
		const useOnce = bash.getByRole('button', { name: 'Use once', exact: true });
		await expect(useOnce).toBeVisible();
		await expect(useOnce).toBeEnabled();
		const copy = bash.getByRole('button', { name: 'Copy to custom profile', exact: true });
		await expect(useOnce).toHaveAttribute('data-kind', 'outlined');
		await expect(copy).toHaveAttribute('data-kind', 'outlined');
		await expect(settingsWindow.getByText(
			'To set a discovered shell as the default, copy it to a custom profile first.',
		)).toBeVisible();

		const capture = async (size: 'desktop' | 'mobile') => {
			for (const theme of ['light', 'dark'] as const) {
				await setDeviceAppearance(settingsWindow, theme);
				await expect(settingsWindow.locator('html')).toHaveAttribute('data-tds-theme', theme);
				await settingsWindow.screenshot({
					path: testInfo.outputPath(`shell-settings-${size}-${theme}.png`),
				});
			}
		};
		await settingsWindow.setViewportSize({ width: 1120, height: 780 });
		await capture('desktop');
		const touch = await settingsWindow.context().newCDPSession(settingsWindow);
		try {
			await settingsWindow.setViewportSize({ width: 390, height: 844 });
			await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
			await expect.poll(() => settingsWindow.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
			await expect(bash).toBeInViewport();
			for (const action of [useOnce, copy]) {
				const box = await action.boundingBox();
				expect(box).not.toBeNull();
				expect(box!.x).toBeGreaterThanOrEqual(0);
				expect(box!.x + box!.width).toBeLessThanOrEqual(390);
			}
			await capture('mobile');
		} finally {
			await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
			await touch.detach();
			await setDeviceAppearance(settingsWindow, 'system');
		}

		await useOnce.click();
		await expect(settingsWindow.getByText('Bash terminal opened.', { exact: true })).toBeVisible();
		await settingsWindow.close();
		await expect(terminals).toHaveCount(tabCount + 1);
		await terminals.last().click();
		const launched = workspace.locator('.terminal-panel:visible');
		await typeInTerminal('if test -n "$BASH_VERSION"; then printf "once-%s\\n" bash; fi; pwd\n', launched);
		await expect(launched.locator('.xterm-rows')).toContainText('once-bash');
		expect(cwd).toBeTruthy();
		await expect(launched.locator('.xterm-rows')).toContainText(`${cwd}/e2e-use-once`);

		const reopened = await openShellSettings(appHarness, mainWindow);
		await expect(settingsChoice(reopened, 'Default shell profile')).toHaveAttribute('data-value', 'system');
		await expect(reopened.locator('[data-shell-profile-group="custom"]')).toHaveCount(0);
		await reopened.close();
	});

	test('explains how to enable Use once when no project is in front', async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
		const settingsWindow = await appHarness.openChildWindow(() =>
			appHarness.sendAppCommand('open-settings', mainWindow),
		);
		await settingsWindow.locator('[data-settings-place-name="Local"]').click();
		await settingsCategory(settingsWindow, 'Shell').click();
		const discovered = settingsWindow.locator('[data-shell-profile-group="discovered"]');
		const useOnce = discovered.getByRole('button', { name: 'Use once', exact: true }).first();
		await expect(useOnce).toBeDisabled();
		await expect(useOnce).toHaveAccessibleDescription(
			'Open a project on this server, then reopen Shell settings to use a shell once.',
		);
		await expect(discovered.getByRole('button', { name: 'Copy to custom profile', exact: true }).first()).toBeEnabled();
		await settingsWindow.close();

		await createAwaitingProject(mainWindow);
		const unstarted = await appHarness.openChildWindow(() =>
			appHarness.sendAppCommand('open-settings', mainWindow),
		);
		await unstarted.locator('[data-settings-place-name="Local"]').click();
		await settingsCategory(unstarted, 'Shell').click();
		const unstartedAction = unstarted.getByRole('button', { name: 'Use once', exact: true }).first();
		await expect(unstartedAction).toBeDisabled();
		await expect(unstartedAction).toHaveAccessibleDescription(
			'Finish starting the project to use a shell once.',
		);
		await unstarted.close();
	});

	// @covers shell-profiles-and-terminal-launch: Default selectors and discovered-profile actions
	test('reports a refused one-time launch in Shell settings', async ({
		appHarness,
		createWorkspace,
		mainWindow,
	}) => {
		const { rootDir } = await createWorkspace();
		await createStartedProject(mainWindow, { folder: rootDir });
		const settingsWindow = await appHarness.openChildWindow(() =>
			appHarness.sendAppCommand('open-settings', mainWindow),
		);
		await settingsWindow.locator('[data-settings-place-name="Local"]').click();
		await settingsCategory(settingsWindow, 'Shell').click();
		const discovered = settingsWindow.locator('[data-shell-profile-group="discovered"]');
		const useOnce = discovered.getByRole('button', { name: 'Use once', exact: true }).first();
		await expect(useOnce).toBeEnabled();
		await chooseOption(settingsWindow, 'New terminals start in', 'Project folder');
		await expect(settingsChoice(settingsWindow, 'New terminals start in')).toHaveAttribute('data-value', 'project');
		const moved = `${rootDir}-moved`;
		await rename(rootDir, moved);
		try {
			await useOnce.click();
			await expect(settingsWindow.getByRole('alert')).toContainText(
				'The project folder is missing or inaccessible.',
			);
			await expect(settingsChoice(settingsWindow, 'Default shell profile')).toHaveAttribute('data-value', 'system');
			await expect(settingsWindow.locator('[data-shell-profile-group="custom"]')).toHaveCount(0);
		} finally {
			await rename(moved, rootDir);
			await settingsWindow.close();
		}
	});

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
		await discoveredCards.first().getByRole('button', { name: 'Copy to custom profile', exact: true }).click();
		const copiedEditor = settingsWindow.getByRole('dialog', {
			name: 'Create shell profile',
		});
		await expect(copiedEditor.getByLabel('Name')).toHaveValue(
			`${discoveredName} copy`,
		);
		await copiedEditor.getByRole('button', { name: 'Validate and save' }).click();
		await expect(copiedEditor).toHaveCount(0);
		await chooseOption(settingsWindow, 'Default shell profile', `${discoveredName} copy`);
		await expect(settingsChoice(settingsWindow, 'Default shell profile')).toHaveAttribute('data-value', /^profile:/u);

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
		await withOptions(settingsChoice(editWindow, 'Default shell profile'), async (list) => {
			await expect(list.getByRole('option', { name: discoveredName!, exact: true })).toHaveCount(0);
		});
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
	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test('opens the one-off menu from the command bar with keyboard-safe dismissal and launches once', async ({
		appHarness,
		mainWindow,
	}) => {
		const existingTabCount = await mainWindow
			.locator('.terminal-tab-content')
			.count();
		const menu = profileMenu(mainWindow);

		await openFromCommandBar(appHarness, mainWindow);
		await expect(menu).toBeVisible();
		// The Command Bar fades out over the strip; judge the shape once it has gone.
		await expect(mainWindow.locator('.macro-launcher-overlay')).toHaveCount(0);
		await expectBleedsIntoButton(
			chevron(mainWindow),
			menu,
			'profile menu from the Command Bar',
		);
		await expect(menu.getByRole('menuitem').first()).toBeFocused();
		await mainWindow.keyboard.press('ArrowDown');
		await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect
			.poll(() =>
				mainWindow.evaluate(() =>
					document.activeElement?.classList.contains('xterm-helper-textarea'),
				),
			)
			.toBe(true);

		await openFromCommandBar(appHarness, mainWindow);
		await menu.getByRole('menuitem', { name: 'System default' }).click();
		await expect(menu).toHaveCount(0);
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(
			existingTabCount + 1,
		);
		await expect(
			mainWindow.locator('.terminal-tab-content').last(),
		).toContainText('Terminal 2');
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	// @covers shell-profiles-and-terminal-launch: Profile sources are worded for people
	test('the chevron opens a profile menu joined to it, worded for people (#1326)', async ({
		mainWindow,
	}, testInfo) => {
		const existingTabCount = await mainWindow
			.locator('.terminal-tab-content')
			.count();
		const button = chevron(mainWindow);
		await button.click();

		// A menu that grows out of the chevron, not a dialog over a dimmed window.
		const menu = profileMenu(mainWindow);
		await expect
			.soft(
				mainWindow.getByRole('dialog', { name: 'New terminal with profile' }),
				'no centred dialog',
			)
			.toHaveCount(0);
		await expect
			.soft(
				mainWindow.locator('.macro-launcher-overlay, .tds-scrim[data-dim]'),
				'nothing dims the workspace',
			)
			.toHaveCount(0);
		await expect(menu).toBeVisible();
		await expectBleedsIntoButton(button, menu, 'profile menu');
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', 'profile-menu-1280.png'),
		});

		// No internal source id, and no detail that repeats its title.
		const rows = menu.getByRole('menuitem');
		await expect(rows.first()).toBeVisible();
		const rowTexts = await rows.evaluateAll((items) =>
			items.map((item) => ({
				label: item.querySelector('.tds-item-label')?.textContent ?? '',
				detail: item.querySelector('.tds-item-detail')?.textContent ?? null,
			})),
		);
		for (const { label, detail } of rowTexts) {
			expect
				.soft(detail ?? '', `${label}: no raw source id`)
				.not.toMatch(rawSource);
			expect
				.soft(detail, `${label}: its detail does not repeat it`)
				.not.toBe(label);
		}
		expect(
			rowTexts.find((row) => row.label === 'System default')?.detail,
		).toBeNull();
		expect(rowTexts.map((row) => row.detail)).toContain('Found in /etc/shells');
		expect(rowTexts.map((row) => row.detail)).toContain("Your account's shell");

		// On a light system the menu keeps the Dark appearance with the workspace.
		await mainWindow.emulateMedia({ colorScheme: 'light' });
		await expect(mainWindow.locator('.tds-menu')).toHaveCSS(
			'background-color',
			'rgb(38, 42, 49)',
		);
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', 'profile-menu-1280-light-system.png'),
		});
		await mainWindow.emulateMedia({ colorScheme: 'dark' });

		// Escape closes it and gives the chevron its focus back.
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(button).toBeFocused();

		// A second press on the chevron closes its menu. The press lands on the
		// popup's scrim, which covers the chevron while the menu is open.
		await button.click();
		await expect(menu).toBeVisible();
		await button.click({ force: true });
		await expect(menu).toHaveCount(0);

		await button.click();
		await rows.filter({ hasText: 'System default' }).click();
		await expect(menu).toHaveCount(0);
		await expect(mainWindow.locator('.terminal-tab-content')).toHaveCount(
			existingTabCount + 1,
		);
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test('right-clicking New terminal tab opens the same menu from the chevron', async ({
		mainWindow,
	}) => {
		await mainWindow
			.locator('.project-workspace--active')
			.getByRole('button', { name: 'New terminal tab' })
			.first()
			.click({ button: 'right' });
		await expectBleedsIntoButton(
			chevron(mainWindow),
			profileMenu(mainWindow),
			'profile menu from a right-click on New terminal tab',
		);
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test('with more than seven profiles the menu searches, under group headings', async ({
		appHarness,
		mainWindow,
	}) => {
		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		for (const name of ['Work one', 'Work two', 'Work three', 'Work four', 'Work five'])
			await createProfile(settingsWindow, name);
		await settingsWindow.close();

		await chevron(mainWindow).click();
		const menu = profileMenu(mainWindow);
		const search = mainWindow.getByRole('searchbox', {
			name: 'Search new terminal with profile',
		});
		// The search field keeps focus once the menu has drawn.
		await expect(search).toBeFocused();
		await mainWindow.waitForTimeout(200);
		await expect(search).toBeFocused();
		await expect(mainWindow.locator('.tds-menu .tds-group')).toHaveText([
			'System default',
			'Discovered on this server',
			'Custom profiles',
		]);
		await search.fill('/etc/shells');
		await expect(menu.getByRole('menuitem')).not.toHaveCount(0);
		for (const detail of await menu.locator('.tds-item-detail').allTextContents())
			expect(detail).toBe('Found in /etc/shells');
		await search.fill('work t');
		await expect(menu.getByRole('menuitem')).toHaveText([/^Work two/, /^Work three/]);
		await mainWindow.keyboard.press('Escape');
		await expect(search).toHaveValue('');
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test("a tab's context menu opens the profile menu from its own group, and the terminal opens there", async ({
		appHarness,
		mainWindow,
	}) => {
		await mainWindow.locator('.terminal-panel').first().click();
		await appHarness.sendAppCommand('split-vertical');
		const groups = mainWindow.locator('.dv-groupview');
		await expect(groups).toHaveCount(2);
		const first = groups.first();
		await expect(first.locator('.dv-tab')).toHaveCount(1);

		// The split's group is active; the first group's tab asks.
		await first
			.locator('.terminal-tab-title')
			.first()
			.click({ button: 'right' });
		await mainWindow
			.locator('.context-menu__item')
			.filter({ hasText: 'New terminal with profile…' })
			.click();
		const menu = profileMenu(mainWindow);
		await expectBleedsIntoButton(
			first.getByRole('button', { name: 'New terminal with profile' }),
			menu,
			"profile menu from the first group's tab",
		);
		await menu.getByRole('menuitem', { name: 'System default' }).click();
		await expect(first.locator('.dv-tab')).toHaveCount(2);
		await expect(groups.nth(1).locator('.dv-tab')).toHaveCount(1);
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test('with the tab strip hidden the menu opens at the top of the workspace', async ({
		appHarness,
		electronApp,
		mainWindow,
	}) => {
		// From 600px the popup is a menu, but compact chrome hides the tab strip,
		// and so the chevron, until the strip is 640px wide.
		await electronApp.evaluate(({ BrowserWindow }) => {
			const window = BrowserWindow.getAllWindows().find((candidate) =>
				candidate.isVisible(),
			);
			window?.setMinimumSize(320, 480);
			window?.setSize(620, 780);
		});
		const workspace = mainWindow.locator('.project-workspace--active');
		await expect(chevron(mainWindow)).toBeHidden();

		await openFromCommandBar(appHarness, mainWindow);
		const menu = profileMenu(mainWindow);
		await expect(menu).toBeVisible();
		await expect(mainWindow.locator('.tds-sheet')).toHaveCount(0);
		await expect(mainWindow.locator('[data-joined]')).toHaveCount(0);
		const area = await workspace.boundingBox();
		const box = await mainWindow.locator('.tds-menu').boundingBox();
		expect(area && box).toBeTruthy();
		if (!area || !box) return;
		// Centred near the top of the workspace, not in a corner of the window.
		expect(box.x).toBeGreaterThan(area.x);
		expect(box.x + box.width).toBeLessThan(area.x + area.width);
		expect(Math.abs(box.x + box.width / 2 - (area.x + area.width / 2))).toBeLessThanOrEqual(
			area.width / 4,
		);
		expect(box.y - area.y).toBeLessThanOrEqual(96);
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
	});

	// @covers shell-profiles-and-terminal-launch: The profile menu grows out of its chevron
	test('under 600px the profile menu is a titled sheet with Close', async ({
		appHarness,
		electronApp,
		mainWindow,
	}, testInfo) => {
		await electronApp.evaluate(({ BrowserWindow }) => {
			const window = BrowserWindow.getAllWindows().find((candidate) =>
				candidate.isVisible(),
			);
			window?.setMinimumSize(320, 480);
			window?.setSize(390, 780);
		});
		await expect
			.poll(() => mainWindow.evaluate(() => window.innerWidth))
			.toBeLessThan(600);
		// A narrow window shows no tab strip, so the Command Bar asks.
		await openFromCommandBar(appHarness, mainWindow);
		const sheet = mainWindow.locator('.tds-sheet');
		await expect(sheet).toContainText('New terminal with profile');
		await expect(
			sheet.getByRole('menuitem', { name: 'System default' }),
		).toBeVisible();
		await expect(sheet).not.toContainText(rawSource);
		// It rises into place, so let it settle before the picture.
		await expect
			.poll(async () => {
				const box = await sheet.boundingBox();
				return Math.round((box?.y ?? 0) + (box?.height ?? 0));
			})
			.toBe(await mainWindow.evaluate(() => window.innerHeight));
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', 'profile-menu-390.png'),
		});
		await sheet.getByRole('button', { name: 'Close' }).click();
		await expect(sheet).toHaveCount(0);
	});

	// @covers shell-profiles-and-terminal-launch: Profile sources are worded for people
	test('the Shell settings word each profile source for people (#1326)', async ({
		appHarness,
		mainWindow,
	}, testInfo) => {
		const settingsWindow = await openShellSettings(appHarness, mainWindow);
		const facts = await settingsWindow
			.locator('.shell-profile-card__meta')
			.allTextContents();
		expect(facts.length).toBeGreaterThan(0);
		for (const fact of facts) expect.soft(fact).not.toMatch(rawSource);
		const all = facts.join('\n');
		expect(all).toContain('Found in /etc/shells');
		expect(all).toContain("Your account's shell");
		expect(all).toContain('Available · Server default');

		// The words are what search finds.
		const search = settingsWindow.getByRole('searchbox', {
			name: 'Search shell profiles',
		});
		await search.fill("account's");
		await expect(settingsWindow.locator('.shell-profile-card')).toHaveCount(1);
		await search.fill('');

		for (const theme of ['light', 'dark'] as const) {
			await settingsWindow.emulateMedia({ colorScheme: theme });
			await expect
				.poll(() =>
					settingsWindow.evaluate(
						() => window.matchMedia('(prefers-color-scheme: dark)').matches,
					),
				)
				.toBe(theme === 'dark');
			await settingsWindow.screenshot({
				path: testInfo.outputPath('screenshots', `settings-shell-${theme}.png`),
			});
		}
	});
});

/** The tab strip's chevron in the active project's first group. */
function chevron(page: Page): Locator {
	return page
		.locator('.project-workspace--active')
		.getByRole('button', { name: 'New terminal with profile' })
		.first();
}

function profileMenu(page: Page): Locator {
	return page.getByRole('menu', { name: 'New terminal with profile' });
}

/** A source id where words belong; "account's" in a sentence is words. */
const rawSource = /\b(?:system|account|etc-shells)\b(?!')/;

async function openFromCommandBar(
	appHarness: { openMacroLauncher: (page: Page) => Promise<unknown> },
	page: Page,
): Promise<void> {
	await appHarness.openMacroLauncher(page);
	await page.getByLabel('Search commands').fill('new terminal with profile');
	await page
		.locator('.macro-launcher-item')
		.filter({ hasText: 'New terminal with profile…' })
		.click();
}
