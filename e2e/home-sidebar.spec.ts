import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openMacroLauncher, sendAppCommand } from './support/app';
import {
	activeHome,
	closeFrontHomeTab,
	frontHomeTab,
	homeTabChips,
} from './support/home-tabs';
import { createStartedProject } from './support/project-start';

/**
 * Home's sidebar: Home, What's New, Tabs, Bots, Automations, and Recordings, each opening as a
 * Home tab. Its
 * visibility, and the tabs it opened, belong to this device and to no project.
 */

const homeControl = (page: Page) =>
	page.getByRole('button', { name: 'Home', exact: true });
const homeToggle = (page: Page) =>
	page.getByRole('button', { name: 'Toggle Home sidebar', exact: true });
const projectToggle = (page: Page) =>
	page.getByRole('button', { name: 'Toggle file explorer', exact: true });
/** The toggle at the bar's leading end, whatever it is called. */
const leadingToggle = (page: Page) =>
	page.locator(
		'.project-tab-sidebar-toggle-box:not(.project-tab-sidebar-toggle-box--trailing) > button',
	);
const homeView = activeHome;
const homeSidebar = (page: Page) =>
	page.locator('[data-terminay-home-sidebar]');
type Section =
	| 'home'
	| 'whatsNew'
	| 'tabs'
	| 'bots'
	| 'automations'
	| 'workflows'
	| 'recordings'
	| 'pullRequests'
	| 'issues';

const sectionTab = (page: Page, section: Section) =>
	page.locator(`[data-terminay-home-section-tab="${section}"]`);
const dashboard = (page: Page) => page.locator('[data-terminay-dashboard]');
const panelRows = (page: Page) =>
	page.locator('[data-terminay-dashboard-panel]');
/** A project's sidebar is rendered only while it is visible for that project. */
const projectSidebar = (page: Page, projectId: string) =>
	page.locator(
		`.project-workspace[data-terminay-project-id="${projectId}"] .file-explorer-sidebar`,
	);

async function activeProjectId(page: Page): Promise<string> {
	const id = await page
		.locator('.project-tab--active')
		.getAttribute('data-project-id');
	if (!id) throw new Error('Expected an active project tab');
	return id;
}

async function expectSection(
	page: Page,
	section: Section | 'none',
): Promise<void> {
	await expect(homeView(page)).toHaveAttribute(
		'data-terminay-home-view',
		section,
	);
}

async function resize(
	page: Page,
	electronApp: ElectronApplication,
	bounds: { x: number; y: number; width: number; height: number },
): Promise<void> {
	const nativeWindow = await electronApp.browserWindow(page);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds(next);
	}, bounds);
}

test.describe('Home sidebar', () => {
	// @covers workspace-dashboard: Home sidebar sections
	test('first visit shows the sidebar open on the Home overview', async ({
		mainWindow,
	}) => {
		await expect(homeControl(mainWindow)).toBeVisible();
		await homeControl(mainWindow).click();

		await expect(mainWindow.locator('.app-shell')).toHaveAttribute(
			'data-terminay-selected-view',
			'home',
		);
		await expect(homeSidebar(mainWindow)).toBeVisible();
		await expectSection(mainWindow, 'home');

		// Every section, in order, and the one in front is current.
		const items = homeSidebar(mainWindow).getByRole('tab');
		await expect(items).toHaveText([
			'Home',
			"What's new",
			'Tabs',
			'Bots',
			'Automations',
			'Workflows',
			'Recordings',
			'Pull requests',
			'Issues',
		]);
		await expect(sectionTab(mainWindow, 'home')).toHaveAttribute(
			'aria-selected',
			'true',
		);
		// Home opens into its own tab strip, holding the Home tab alone.
		await expect(homeTabChips(mainWindow)).toHaveText(['Home']);
		// Home's sidebar shows none of a project's panes.
		await expect(
			homeView(mainWindow).locator('.sidebar-group-tabs'),
		).toHaveCount(0);

		// Its empty band continues Home's tab strip across the sidebar.
		const band = await mainWindow
			.locator('[data-terminay-home-sidebar-band]')
			.boundingBox();
		const strip = await homeView(mainWindow)
			.locator('.dv-tabs-and-actions-container')
			.first()
			.boundingBox();
		expect(band?.y).toBe(strip?.y);
		expect(band?.height).toBe(strip?.height);

		// One empty-ish project and no automations: the overview says so.
		await expect(
			mainWindow.locator(
				'[data-terminay-home-widget="projects"] [data-terminay-home-count]',
			),
		).toHaveText('1');
		await expect(
			mainWindow.locator('[data-terminay-home-create-automation]'),
		).toBeVisible();

		// Arrow keys move through the list without opening anything; Enter
		// opens the section as a tab.
		await sectionTab(mainWindow, 'home').focus();
		await mainWindow.keyboard.press('ArrowDown');
		await expect(sectionTab(mainWindow, 'whatsNew')).toBeFocused();
		await mainWindow.keyboard.press('ArrowDown');
		await expect(sectionTab(mainWindow, 'tabs')).toBeFocused();
		await expectSection(mainWindow, 'home');
		await mainWindow.keyboard.press('Enter');
		await expectSection(mainWindow, 'tabs');
		await expect(dashboard(mainWindow)).toBeVisible();
		await mainWindow.keyboard.press('End');
		await expect(sectionTab(mainWindow, 'issues')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await expect(sectionTab(mainWindow, 'pullRequests')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await expect(sectionTab(mainWindow, 'recordings')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await expect(sectionTab(mainWindow, 'workflows')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await expect(sectionTab(mainWindow, 'automations')).toBeFocused();
		await mainWindow.keyboard.press('Enter');
		await expectSection(mainWindow, 'automations');
		await expect(homeTabChips(mainWindow)).toHaveText([
			'Home',
			'Tabs',
			'Automations',
		]);
		await sectionTab(mainWindow, 'recordings').click();
		await expectSection(mainWindow, 'recordings');
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-recordings]'),
		).toBeVisible();
		await expect(homeTabChips(mainWindow)).toHaveText([
			'Home',
			'Tabs',
			'Automations',
			'Recordings',
		]);
		// A section that is already open comes to the front; it never opens twice.
		await sectionTab(mainWindow, 'home').click();
		await expectSection(mainWindow, 'home');
		await expect(homeTabChips(mainWindow)).toHaveCount(4);
	});

	// @covers workspace-dashboard: Home sidebar toggle
	test('the toggle is named for the Home sidebar and is pressed while it shows', async ({
		mainWindow,
	}) => {
		await mainWindow.emulateMedia({ colorScheme: 'dark' });
		await homeControl(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();

		// Found by its place in the bar, so its name is what is under test.
		const toggle = leadingToggle(mainWindow);
		await expect(toggle).toHaveCount(1);
		await expect.soft(toggle).not.toHaveAccessibleName('Toggle file explorer');
		await expect.soft(toggle).toHaveAccessibleName('Toggle Home sidebar');
		await expect.soft(toggle).toHaveAttribute('title', 'Toggle Home sidebar');
		await expect.soft(toggle).toHaveAttribute('aria-pressed', 'true');
		// Read with the pointer elsewhere, so hover is not part of the look.
		const colour = async () => {
			await mainWindow.mouse.move(640, 400);
			return toggle.evaluate((button) => getComputedStyle(button).color);
		};
		const shownColour = await colour();

		await toggle.click();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);
		await expect.soft(toggle).toHaveAccessibleName('Toggle Home sidebar');
		await expect.soft(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect.poll(colour).not.toBe(shownColour);
		const hiddenColour = await colour();

		// The command changes the same state, so the button follows it.
		await sendAppCommand(mainWindow, 'toggle-file-explorer-sidebar');
		await expect(homeSidebar(mainWindow)).toBeVisible();
		await expect.soft(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect.poll(colour).toBe(shownColour);

		// In the Dark appearance the bar is dark in either system setting, so the icon stays light.
		const channels = shownColour.match(/\d+/g)?.slice(0, 3).map(Number) ?? [];
		expect(channels).toHaveLength(3);
		expect(Math.min(...channels)).toBeGreaterThan(200);
		await mainWindow.emulateMedia({ colorScheme: 'light' });
		await expect.poll(colour).toBe(shownColour);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect.poll(colour).toBe(hiddenColour);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');

		// In a project the same place answers for its Folders tree.
		await mainWindow.locator('.project-tab').first().click();
		await expect(toggle).toHaveAccessibleName('Toggle folders');
		await homeControl(mainWindow).click();
		await expect(toggle).toHaveAccessibleName('Toggle Home sidebar');
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
	});

	// @covers workspace-dashboard: Home sidebar visibility
	test('hidden visibility is remembered across leaving Home and a reload', async ({
		mainWindow,
	}) => {
		await homeControl(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();

		// The toggle is live on Home and hides Home's own sidebar.
		await expect(homeToggle(mainWindow)).toBeEnabled();
		await homeToggle(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);
		// The tab in front fills the area.
		await expect(
			mainWindow.locator('[data-terminay-home-overview]'),
		).toBeVisible();

		await mainWindow.locator('.project-tab').first().click();
		await expect(homeView(mainWindow)).toHaveCount(0);
		await homeControl(mainWindow).click();
		await expect(homeView(mainWindow)).toBeVisible();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);

		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await expect(homeView(mainWindow)).toBeVisible();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);

		await homeToggle(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();
	});

	// @covers workspace-dashboard: Home sidebar visibility
	test('toggling on Home never changes a project sidebar, and the reverse', async ({
		mainWindow,
	}) => {
		const projectId = await activeProjectId(mainWindow);
		// A device with no preference shows a project's sidebar closed.
		await expect(projectSidebar(mainWindow, projectId)).toHaveCount(0);

		await homeControl(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();
		await homeToggle(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);
		// The command answers for Home too, not for the project behind it.
		await sendAppCommand(mainWindow, 'toggle-file-explorer-sidebar');
		await expect(homeSidebar(mainWindow)).toBeVisible();
		await expect(projectSidebar(mainWindow, projectId)).toHaveCount(0);

		// And a project's toggle leaves Home's sidebar as it was.
		await mainWindow.locator('.project-tab').first().click();
		await projectToggle(mainWindow).click();
		await expect(projectSidebar(mainWindow, projectId)).toHaveCount(1);
		await homeControl(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();
		await homeToggle(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toHaveCount(0);
		await expect(projectSidebar(mainWindow, projectId)).toHaveCount(1);

		await mainWindow.locator('.project-tab').first().click();
		await expect(projectSidebar(mainWindow, projectId)).toBeVisible();
	});

	// @covers workspace-dashboard: Home sidebar sections
	test('the tabs open in Home, and the one in front, are remembered', async ({
		mainWindow,
	}) => {
		await homeControl(mainWindow).click();
		await sectionTab(mainWindow, 'automations').click();
		await expectSection(mainWindow, 'automations');
		await expect(sectionTab(mainWindow, 'automations')).toHaveAttribute(
			'aria-selected',
			'true',
		);
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-automations]'),
		).toBeVisible();

		await mainWindow.locator('.project-tab').first().click();
		await expect(homeView(mainWindow)).toHaveCount(0);
		await homeControl(mainWindow).click();
		await expectSection(mainWindow, 'automations');

		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await expectSection(mainWindow, 'automations');
		await expect(homeTabChips(mainWindow)).toHaveText(['Home', 'Automations']);
	});

	// @covers workspace-dashboard: Home with no tabs open
	test('closing every tab leaves an empty Home that offers the sections', async ({
		mainWindow,
	}) => {
		await homeControl(mainWindow).click();
		await closeFrontHomeTab(mainWindow);
		await expect(homeTabChips(mainWindow)).toHaveCount(0);
		// Home stays selected, with its sidebar, and no section is current.
		await expectSection(mainWindow, 'none');
		await expect(homeSidebar(mainWindow)).toBeVisible();
		const empty = mainWindow.locator('[data-terminay-home-empty]');
		await expect(
			empty.locator('[data-terminay-home-empty-section]'),
		).toHaveText([
			'Home',
			"What's new",
			'Tabs',
			'Bots',
			'Automations',
			'Workflows',
			'Recordings',
			'Pull requests',
			'Issues',
		]);
		await empty
			.locator('[data-terminay-home-empty-section="automations"]')
			.click();
		await expectSection(mainWindow, 'automations');
		await expect(homeTabChips(mainWindow)).toHaveText(['Automations']);
	});

	// @covers workspace-dashboard: Tabs section is the workspace dashboard
	test('Tabs shows the dashboard and a panel row still activates its project', async ({
		mainWindow,
	}) => {
		const firstProjectId = await activeProjectId(mainWindow);
		await createStartedProject(mainWindow);
		await expect(mainWindow.locator('.project-tab')).toHaveCount(2);
		await expect(mainWindow.locator('[data-pending-project-id]')).toHaveCount(
			0,
		);

		await homeControl(mainWindow).click();
		await sectionTab(mainWindow, 'tabs').click();
		await expect(dashboard(mainWindow)).toBeVisible();
		await expect(
			mainWindow.locator(
				`[data-terminay-dashboard-project="${firstProjectId}"]`,
			),
		).toBeVisible();

		const firstPanel = mainWindow
			.locator(`[data-terminay-dashboard-panel]`)
			.first();
		await expect(panelRows(mainWindow)).toHaveCount(2);
		await firstPanel.click();

		await expect(homeView(mainWindow)).toHaveCount(0);
		await expect(mainWindow.locator('.app-shell')).toHaveAttribute(
			'data-terminay-selected-view',
			'project',
		);
		await expect(mainWindow.locator('.project-tab--active')).toHaveAttribute(
			'data-project-id',
			firstProjectId,
		);
		await expect(
			mainWindow.locator('.project-workspace--active .terminal-panel'),
		).toHaveCount(1);
	});

	// @covers workspace-dashboard: Home sidebar visibility
	// @covers workspace-dashboard: Home sidebar toggle
	test('the narrow-layout drawer dismisses via Escape', async ({
		electronApp,
		mainWindow,
	}) => {
		await homeControl(mainWindow).click();
		await expect(homeSidebar(mainWindow)).toBeVisible();

		// Narrow but not compact: a compact workspace shows no Home sidebar.
		await resize(mainWindow, electronApp, {
			x: 40,
			y: 40,
			width: 712,
			height: 760,
		});
		await expect(
			mainWindow.locator('[data-compact-chrome="true"]'),
		).toHaveCount(0);
		const layout = homeView(mainWindow).locator('.workspace-split-layout');
		await expect(layout).toHaveAttribute('data-navigation-drawer', 'true');
		// The drawer takes focus, and the content behind it is inert.
		await expect(sectionTab(mainWindow, 'home')).toBeFocused();
		await expect(
			homeView(mainWindow).locator('.workspace-split-layout__content'),
		).toHaveAttribute('inert', '');

		await expect(homeToggle(mainWindow)).toHaveAttribute(
			'aria-pressed',
			'true',
		);

		await mainWindow.keyboard.press('Escape');
		await expect(homeSidebar(mainWindow)).toHaveCount(0);
		await expect(homeToggle(mainWindow)).toHaveAttribute(
			'aria-pressed',
			'false',
		);
		await expect(layout).toHaveAttribute('data-navigation-drawer', 'false');
		await expect(
			mainWindow.locator('[data-terminay-home-overview]'),
		).toBeVisible();
	});
	// @covers workspace-dashboard: Home control presentation
	test('Home opens into a tab strip, and the Command bar goes to any tab or section', async ({
		mainWindow,
	}) => {
		const projectId = await activeProjectId(mainWindow);
		await homeControl(mainWindow).click();
		await expect(homeControl(mainWindow)).toHaveClass(
			/project-tab-home--active/,
		);
		await expect(
			mainWindow.locator(
				'[data-terminay-home-tabs] .dv-tabs-and-actions-container',
			),
		).toBeVisible();

		// The Command Bar opens over Home, and lists no place until something is typed.
		await openMacroLauncher(mainWindow);
		const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
		const input = mainWindow.getByRole('searchbox', {
			name: 'Search commands',
		});
		const places = commandBar.locator(
			'[data-terminay-command-bar-item^="place:"]',
		);
		await expect(commandBar.locator('.macro-launcher-item')).not.toHaveCount(0);
		await expect(places).toHaveCount(0);

		// A section is a place to go: it opens as a tab.
		await input.fill('autom');
		await expect(
			commandBar.locator(
				'[data-terminay-command-bar-item="place:section:automations"]',
			),
		).toBeVisible();
		await commandBar
			.locator('[data-terminay-command-bar-item="place:section:automations"]')
			.click();
		await expect(commandBar).toHaveCount(0);
		await expectSection(mainWindow, 'automations');

		// So is a tab: choosing it leaves Home for its project.
		await openMacroLauncher(mainWindow);
		await input.fill('terminal 1');
		const tabs = commandBar.locator('[data-terminay-command-bar-group="Tabs"]');
		await expect(tabs.locator('.macro-launcher-item').first()).toContainText(
			'Terminal 1',
		);
		await tabs.locator('.macro-launcher-item').first().click();
		await expect(mainWindow.locator('.app-shell')).toHaveAttribute(
			'data-terminay-selected-view',
			'project',
		);
		expect(await activeProjectId(mainWindow)).toBe(projectId);
		await expect(commandBar).toHaveCount(0);

		// From a project, a section is still a place to go.
		await openMacroLauncher(mainWindow);
		await input.fill('tabs');
		await commandBar
			.locator('[data-terminay-command-bar-item="place:section:tabs"]')
			.click();
		await expectSection(mainWindow, 'tabs');
		await expect(commandBar).toHaveCount(0);

		// Nothing found says so.
		await openMacroLauncher(mainWindow);
		await input.fill('no-such-thing-anywhere');
		await expect(commandBar).toContainText('Nothing matches');
		await mainWindow.keyboard.press('Escape');
		await expect(commandBar).toHaveCount(0);
	});

	for (const scheme of ['dark', 'light'] as const) {
		// @covers workspace-dashboard: Home sidebar toggle
		test(`screenshots of Home with its sidebar shown and hidden (${scheme})`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			await mainWindow.emulateMedia({ colorScheme: scheme });
			const wide = { x: 0, y: 0, width: 1280, height: 873 };
			const phone = { x: 0, y: 0, width: 390, height: 780 };
			const shot = async (name: string) => {
				const file = testInfo.outputPath(
					'screenshots',
					`${name}-${scheme}.png`,
				);
				await mainWindow.screenshot({ path: file });
				await testInfo.attach(`${name}-${scheme}`, {
					path: file,
					contentType: 'image/png',
				});
			};
			const compact = mainWindow.locator('[data-compact-chrome="true"]');

			await resize(mainWindow, electronApp, wide);
			await homeControl(mainWindow).click();
			await expect(homeSidebar(mainWindow)).toBeVisible();
			await mainWindow.mouse.move(640, 400);
			await shot('home-sidebar-shown-1280');

			// A phone draws neither Home's sidebar nor a toggle for it.
			await resize(mainWindow, electronApp, phone);
			await expect(compact).toHaveCount(1);
			await expect(homeSidebar(mainWindow)).toHaveCount(0);
			await expect(homeToggle(mainWindow)).toHaveCount(0);
			await expect(
				mainWindow.locator('[data-compact-sidebar-toggle="true"]'),
			).toHaveCount(0);
			await shot('home-sidebar-shown-390');

			await resize(mainWindow, electronApp, wide);
			await expect(compact).toHaveCount(0);
			await leadingToggle(mainWindow).click();
			await expect(homeSidebar(mainWindow)).toHaveCount(0);
			await mainWindow.mouse.move(640, 400);
			await shot('home-sidebar-hidden-1280');

			await resize(mainWindow, electronApp, phone);
			await expect(compact).toHaveCount(1);
			await shot('home-sidebar-hidden-390');
		});
	}
});
