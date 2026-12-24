import { realpath } from 'node:fs/promises';
import os from 'node:os';
import { expect, launchDesktopApp, test } from './fixtures';
import { prepareWindow } from './support/app';
import {
	activeTerminalCwd,
	chooseProjectStart,
	createAwaitingProject,
	expectChooserShown,
	startChooserFor,
} from './support/project-start';

const READY_TIMEOUT_MS = 20_000;

// @covers project-start-chooser: Projects awaiting a start choice
test('a project still awaiting its start after a restart shows its chooser again and launches no terminal', async ({
	tempDir,
	userDataDir,
}, testInfo) => {
	test.setTimeout(150_000);
	const launch = async () => {
		const launched = await launchDesktopApp({ tempDir, userDataDir, testInfo });
		const page = await prepareWindow(await launched.electronApp.firstWindow());
		await expect(page.locator('.project-tabbar')).toBeVisible({
			timeout: READY_TIMEOUT_MS,
		});
		return { ...launched, page };
	};

	let current = await launch();
	try {
		await expect(current.page.locator('.terminal-tab-content')).toHaveCount(1, {
			timeout: READY_TIMEOUT_MS,
		});
		const projectId = await createAwaitingProject(current.page);
		await expectChooserShown(current.page, projectId);
		await expect(current.page.locator('.terminal-tab-content')).toHaveCount(1);
		await current.close();

		current = await launch();
		const page = current.page;
		const tab = page.locator(`.project-tab[data-project-id="${projectId}"]`);
		await expect(tab).toBeVisible({ timeout: READY_TIMEOUT_MS });
		if (!(await startChooserFor(page, projectId).isVisible()))
			await tab.click();
		await expectChooserShown(page, projectId);
		// The started project came back with its one terminal; the awaiting one
		// came back with none, and stays that way.
		await expect(page.locator('.terminal-tab-content')).toHaveCount(1, {
			timeout: READY_TIMEOUT_MS,
		});
		await expect(startChooserFor(page, projectId)).toBeVisible();

		// It still starts as any awaiting project does.
		await chooseProjectStart(page, 'home');
		expect(await activeTerminalCwd(page)).toBe(await realpath(os.homedir()));
		// The start came after everything the relaunch restored, and it made
		// the one terminal: had the awaiting project been given one of its own
		// on the way back, there would be three.
		await expect(page.locator('.terminal-tab-content')).toHaveCount(2);
	} finally {
		await current.close();
	}
});
