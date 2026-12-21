import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { fileExplorerItem, openFileExplorer, setProjectRoot } from './support/ui';
import { createStartedProject } from './support/project-start';
import { pickOption, settingsChoice } from './support/settings';

test.describe.configure({ timeout: 120_000 });

/**
 * The relative luminance (0 black … 1 white) of the first opaque background
 * at or above an element, so a transparent part reads as what shows through.
 */
async function groundLuminance(locator: Locator): Promise<number> {
	return await locator.first().evaluate((start) => {
		const parse = (value: string): number[] | null => {
			const match = value.match(/rgba?\(([^)]+)\)/u);
			if (!match) return null;
			const parts = match[1].split(/[ ,/]+/u).filter(Boolean).map(Number);
			if (parts.length === 4 && parts[3] === 0) return null;
			return parts.slice(0, 3);
		};
		let node: Element | null = start;
		while (node) {
			const rgb = parse(getComputedStyle(node).backgroundColor);
			if (rgb) {
				const [r, g, b] = rgb.map((channel) => {
					const c = channel / 255;
					return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
				});
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			}
			node = node.parentElement;
		}
		return -1;
	});
}

const isLight = (luminance: number) => luminance > 0.6;
const isDark = (luminance: number) => luminance >= 0 && luminance < 0.08;

async function expectGround(
	locator: Locator,
	scheme: 'light' | 'dark',
	what: string,
): Promise<void> {
	await expect
		.poll(async () => {
			const luminance = await groundLuminance(locator);
			return scheme === 'light' ? isLight(luminance) : isDark(luminance);
		}, { message: `${what} should have a ${scheme} background` })
		.toBe(true);
}

/** The surfaces the appearance must reach in the main window. */
async function expectMainWindow(page: Page, scheme: 'light' | 'dark') {
	await expectGround(page.locator('.app-shell'), scheme, 'the main window');
	await expectGround(page.locator('.project-tabbar'), scheme, 'the tab bar');
	await expectGround(
		page.locator('.project-workspace--active .terminal-panel:visible .xterm-viewport'),
		scheme,
		'the terminal',
	);
}

async function setAppearance(
	page: Page,
	openSettings: (options: { page: Page; sectionId: string }) => Promise<Page>,
	value: 'system' | 'light' | 'dark',
): Promise<Page> {
	const settings = await openSettings({ page, sectionId: 'appearance-mode' });
	await chooseAppearance(settings, value);
	return settings;
}

/** Choose the appearance in an open Settings window. */
async function chooseAppearance(settings: Page, value: 'system' | 'light' | 'dark'): Promise<void> {
	const choice = settingsChoice(settings, 'Appearance');
	await pickOption(choice, value);
	await expect(choice).toHaveAttribute('data-value', value);
	await expect(settings.locator('.settings-status')).toHaveText('Saved');
}

// @covers appearance: Appearance setting
test('the main window is dark by default, as it always was', async ({ mainWindow }) => {
	await mainWindow.emulateMedia({ colorScheme: 'light' });
	await createStartedProject(mainWindow);
	await expectMainWindow(mainWindow, 'dark');
	await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'dark');
});

// @covers appearance: Appearance setting
// @covers appearance: Every screen follows the appearance
test('choosing Light in Settings turns the main window, Home, terminals and Settings light', async ({
	appHarness,
	mainWindow,
}) => {
	await mainWindow.emulateMedia({ colorScheme: 'dark' });
	await createStartedProject(mainWindow);
	await expectMainWindow(mainWindow, 'dark');

	const settings = await setAppearance(
		mainWindow,
		(options) => appHarness.openSettingsWindow(options),
		'light',
	);
	await expectGround(settings.locator('.settings-shell'), 'light', 'Settings');
	await expectMainWindow(mainWindow, 'light');

	await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
	await expectGround(mainWindow.locator('.home-view').first(), 'light', 'Home');

	// Back to Dark while Home is in front: the project's terminal, hidden
	// behind Home, is dark when its project comes back.
	await chooseAppearance(settings, 'dark');
	await expectGround(mainWindow.locator('.home-view').first(), 'dark', 'Home');
	await mainWindow.locator('.project-tab').first().click();
	await expectMainWindow(mainWindow, 'dark');
	await expectGround(settings.locator('.settings-shell'), 'dark', 'Settings');
	await settings.close();
});

// @covers appearance: System follows the operating system live
test('System follows the operating system and changes with it', async ({
	appHarness,
	mainWindow,
}) => {
	await createStartedProject(mainWindow);
	const settings = await setAppearance(
		mainWindow,
		(options) => appHarness.openSettingsWindow(options),
		'system',
	);
	await mainWindow.emulateMedia({ colorScheme: 'light' });
	await expectMainWindow(mainWindow, 'light');
	await mainWindow.emulateMedia({ colorScheme: 'dark' });
	await expectMainWindow(mainWindow, 'dark');
	await settings.close();
});

// @covers appearance: Every screen follows the appearance
test('a code editor follows the appearance live', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}) => {
	await mainWindow.emulateMedia({ colorScheme: 'dark' });
	const workspace = await createWorkspace({
		name: 'appearance-editor',
		seed: { files: { 'notes.txt': 'hello from the editor\n' } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await fileExplorerItem(mainWindow, 'notes.txt').dblclick();
	await mainWindow.getByRole('tab', { name: 'Text', exact: true }).click();
	const editor = mainWindow.locator('.monaco-editor').first();
	await expect(editor).toBeVisible();
	await expectGround(editor.locator('.monaco-editor-background').first(), 'dark', 'the code editor');

	const settings = await setAppearance(
		mainWindow,
		(options) => appHarness.openSettingsWindow(options),
		'light',
	);
	await expectGround(editor.locator('.monaco-editor-background').first(), 'light', 'the code editor');
	await chooseAppearance(settings, 'dark');
	await expectGround(editor.locator('.monaco-editor-background').first(), 'dark', 'the code editor');
	await settings.close();
});
