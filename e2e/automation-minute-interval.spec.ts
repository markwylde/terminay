import type { Locator } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import { keepReviewImages, reviewImage } from './support/review-images';
import { chooseOption, pickOption, settingsSaveStatus } from './support/settings';

async function expectSchedule(editor: Locator, minutes: number): Promise<void> {
	const cron = minutes === 1 ? '* * * * *' : `*/${minutes} * * * *`;
	const description = minutes === 1 ? 'Every minute' : `Every ${minutes} minutes`;
	await expect(editor.getByLabel('Cron expression')).toHaveValue(cron);
	await expect(editor.locator('[data-terminay-automation-schedule-description]')).toHaveText(description);
	const preview = editor.locator('[data-terminay-automation-schedule-preview]');
	await expect(preview).toHaveAttribute('data-terminay-automation-schedule-preview', 'valid');
	const nextRuns = preview.locator('li');
	await expect(nextRuns).toHaveCount(5);
	let previous: number | undefined;
	for (const time of await nextRuns.allTextContents()) {
		const mark = Number(time.match(/:(\d{2})$/u)?.[1]);
		expect(mark % minutes).toBe(0);
		if (previous !== undefined) {
			const next = previous + minutes;
			expect(mark).toBe(next < 60 ? next : 0);
		}
		previous = mark;
	}
}

for (const layout of ['desktop', 'touch'] as const) {
	test.describe(layout, () => {
		const touch = layout === 'touch';
		test.use({ hasTouch: touch, isMobile: touch, viewport: { width: 1120, height: 780 } });

		// @covers automations: Schedule trigger
		test('the pasted and stepped interval updates the preview and saved schedule', async ({
			browserWorkspace,
			context,
			mainWindow,
		}, testInfo) => {
			await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
			await mainWindow.locator('[data-terminay-home-section-tab="automations"]').click();
			await mainWindow.locator('[data-terminay-automation-new]:visible').first().click();
			const editor = mainWindow.getByRole('region', { name: 'Automation editor' });
			await expect(editor).toBeVisible();
			if (touch) await mainWindow.setViewportSize({ width: 390, height: 844 });
			await expect.poll(() => mainWindow.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(touch);
			await editor.getByLabel('Name', { exact: true }).fill(`Interval on ${layout}`);
			await editor.locator('[data-terminay-automation-field="command"]').fill('true');
			await pickOption(editor.getByRole('combobox', { name: 'Repeat' }), 'everyNMinutes');
			const interval = editor.getByRole('spinbutton', { name: 'Every (minutes)' });
			if (touch) await interval.tap();
			else await interval.click();
			await interval.press('ControlOrMeta+a');
			await mainWindow.keyboard.press('1');
			await mainWindow.keyboard.press('0');
			await expect(interval).toBeFocused();
			await expect(interval).toHaveValue('10');
			await expectSchedule(editor, 10);
			if (keepReviewImages(testInfo)) {
				const settings = await context.newPage();
				await settings.addInitScript({ content: browserWorkspace.initScript });
				await settings.goto(`${browserWorkspace.origin}/server.html?auxiliary=settings&section=appearance-mode`);
				for (const scheme of ['light', 'dark'] as const) {
					await settings.bringToFront();
					await chooseOption(settings, 'Appearance', scheme);
					await expect(settingsSaveStatus(settings)).toHaveText('Saved');
					await mainWindow.bringToFront();
					await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
					await reviewImage(mainWindow, testInfo, `interval-${layout}-${scheme}`);
				}
				await settings.close();
			}

			await interval.press('ControlOrMeta+a');
			await interval.press('Backspace');
			await expect(interval).toHaveValue('');
			await context.grantPermissions(['clipboard-read', 'clipboard-write']);
			await mainWindow.evaluate(() => navigator.clipboard.writeText('2'));
			await interval.press('ControlOrMeta+v');
			await expect(interval).toHaveValue('2');
			await expectSchedule(editor, 2);
			await interval.press('ArrowDown');
			await expect(interval).toHaveValue('1');
			await expectSchedule(editor, 1);
			await interval.press('ArrowUp');
			await expect(interval).toHaveValue('2');
			await expectSchedule(editor, 2);

			const save = editor.locator('[data-terminay-automation-save]');
			if (touch) await save.tap();
			else await save.click();
			await expect(mainWindow.locator('[data-terminay-automation-detail]:visible')).toContainText('Every 2 minutes');
			const edit = mainWindow.locator('[data-terminay-automation-edit]:visible');
			if (touch) {
				await mainWindow.locator('[data-terminay-automation-more]:visible').tap();
				await edit.tap();
			} else {
				await edit.click();
			}
			await expectSchedule(editor, 2);
		});
	});
}
