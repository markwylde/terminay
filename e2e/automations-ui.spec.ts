import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect, OWN_APP, test } from './fixtures';
import { sendAppCommand } from './support/app';
import {
	activeHome,
	closeFrontHomeTab,
	frontHomeTab as front,
} from './support/home-tabs';
import { createStartedProject } from './support/project-start';
import { keepReviewImages, reviewImage } from './support/review-images';
import { pickOption, setDeviceAppearance } from './support/settings';
import {
	activeTerminalPanel,
	settledTerminalSessionId,
} from './support/terminal-session';

/**
 * Home's Automations section: the list, and the tabs it opens — an
 * automation with its run history, the editor, a run, the automation space's
 * terminals — along with the overview widgets that lead into them. Every one
 * is a Home tab, so each step says which tab it is looking at: the one in
 * front.
 */

const AUTOMATION_SPACE_ID = 'system:automations';

const homeControl = (page: Page) =>
	page.getByRole('button', { name: 'Home', exact: true });
const sectionTab = (
	page: Page,
	section: 'home' | 'tabs' | 'automations' | 'recordings',
) =>
	page.locator(`[data-terminay-home-section-tab="${section}"]`);
const automations = (page: Page) =>
	front(page).locator('[data-terminay-automations]');
const editor = (page: Page) =>
	front(page).locator('[data-terminay-automation-editor]');
const field = (page: Page, name: string) =>
	editor(page).locator(`[data-terminay-automation-field="${name}"]`);
const rowNamed = (page: Page, name: string): Locator =>
	page
		.locator('[data-terminay-automation-row]')
		.filter({ has: page.getByText(name, { exact: true }) });

/** The options a choice offers, read by opening it as a person would. */
async function optionsOf(choice: Locator): Promise<string[]> {
	await choice.click();
	const list = choice.page().getByRole('listbox');
	await expect(list).toBeVisible();
	const names = await list.getByRole('option').allTextContents();
	await choice.page().keyboard.press('Escape');
	await expect(list).toHaveCount(0);
	return names.map((name) => name.trim());
}

/** Chooses what starts the automation: a schedule or an event. */
async function chooseTrigger(page: Page, kind: 'schedule' | 'event'): Promise<void> {
	await pickOption(field(page, 'trigger-kind'), kind);
}

async function openAutomations(page: Page): Promise<void> {
	await homeControl(page).click();
	await sectionTab(page, 'automations').click();
	await expect(automations(page)).toBeVisible();
	// The local server serves automations, so the list, not an explanation.
	await expect(
		page.locator('[data-terminay-automations-unsupported]'),
	).toHaveCount(0);
	await expect(front(page).locator('[data-terminay-automation-new]').first()).toBeVisible();
}

async function createCommandAutomation(
	page: Page,
	options: { name: string; command: string; keepTerminal?: boolean },
): Promise<string> {
	await front(page).locator('[data-terminay-automation-new]').first().click();
	await expect(editor(page)).toBeVisible();
	await field(page, 'name').fill(options.name);
	await field(page, 'command').fill(options.command);
	if (options.keepTerminal === true)
		await field(page, 'keep-terminal').check();
	await front(page).locator('[data-terminay-automation-save]').click();
	// Saving closes the editor's tab and opens the automation it saved.
	const detail = front(page).locator('[data-terminay-automation-detail]');
	await expect(detail).toContainText(options.name);
	const id = await detail.getAttribute('data-terminay-automation-detail');
	if (id === null) throw new Error('Saved automation has no id');
	return id;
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

test.describe('Automations section', () => {
	// @covers automations: Automations section
	// @covers automations: Schedule trigger
	test('creating a scheduled automation lists it in plain words with its next run', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		// One server attached: no selector.
		await expect(
			mainWindow.locator('[data-terminay-automations-server-selector]'),
		).toHaveCount(0);
		await expect(automations(mainWindow)).toContainText('No automations yet');

		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'name').fill('Hourly report');
		// A preset writes the expression, and the preview reads it back.
		await pickOption(field(mainWindow, 'preset'), 'hourly');
		await expect(field(mainWindow, 'cron')).toHaveValue('0 * * * *');
		const preview = editor(mainWindow).locator(
			'[data-terminay-automation-schedule-preview]',
		);
		await expect(
			preview.locator('[data-terminay-automation-schedule-description]'),
		).toHaveText('Every hour, on the hour');
		await expect(preview.locator('li')).toHaveCount(5);
		// A raw expression is accepted too, and described the same way.
		await field(mainWindow, 'cron').fill('0 9 * * 1-5');
		await expect(field(mainWindow, 'preset')).toHaveAttribute(
			'data-value',
			'weekdays',
		);
		await field(mainWindow, 'cron').fill('0 * * * *');
		await field(mainWindow, 'command').fill('echo report');
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-detail]'),
		).toBeVisible();
		await sectionTab(mainWindow, 'automations').click();

		const row = rowNamed(mainWindow, 'Hourly report');
		await expect(row).toBeVisible();
		await expect(row.locator('[data-terminay-automation-trigger]')).toHaveText(
			'Every hour, on the hour',
		);
		await expect(
			row.locator('[data-terminay-automation-next-run]'),
		).toHaveText(/\d{2}:\d{2}$/);
		await expect(row).toContainText('Never run');

		// Disabling is a server change: the next run goes, and it survives a reload.
		const enabled = row.locator('[data-terminay-automation-enabled]');
		await expect(enabled).toBeChecked();
		await enabled.click({ force: true });
		await expect(enabled).not.toBeChecked();
		await expect(row.locator('[data-terminay-automation-next-run]')).toHaveCount(
			0,
		);
		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await expect(automations(mainWindow)).toBeVisible();
		await expect(
			rowNamed(mainWindow, 'Hourly report').locator(
				'[data-terminay-automation-enabled]',
			),
		).not.toBeChecked();
	});

	for (const { width, height } of [
		{ width: 1120, height: 780 },
		{ width: 390, height: 844 },
	]) {
		// @covers automations: The editor's Save always answers
		test(`creating with an empty name returns to its field at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			await openAutomations(mainWindow);
			await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
			await resize(mainWindow, electronApp, { x: 0, y: 0, width, height });
			await expect.poll(() => mainWindow.evaluate(() => window.innerWidth)).toBe(width);

			const form = editor(mainWindow);
			const name = form.getByRole('textbox', { name: 'Name', exact: true });
			const command = field(mainWindow, 'command');
			const create = form.getByRole('button', { name: 'Create automation' });
			const message = 'Enter a name for this automation.';
			const error = form.getByText(message, { exact: true });

			await expect(name).toHaveValue('');
			await command.fill('echo report');
			await field(mainWindow, 'keep-history').scrollIntoViewIfNeeded();
			await expect(name).not.toBeInViewport();
			await create.click();

			await expect.soft(name).toBeFocused({ timeout: 3_000 });
			await expect.soft(name).toBeInViewport({ ratio: 1, timeout: 3_000 });
			await expect.soft(error).toBeInViewport({ ratio: 1, timeout: 3_000 });
			await expect.soft(name).toHaveAccessibleDescription(message, { timeout: 3_000 });
			await expect(command).toHaveValue('echo report');
			if (keepReviewImages(testInfo)) {
				const touch = width === 390
					? await mainWindow.context().newCDPSession(mainWindow)
					: undefined;
				try {
					if (touch !== undefined) {
						await touch.send('Emulation.setTouchEmulationEnabled', {
							enabled: true,
							maxTouchPoints: 1,
						});
						await expect
							.poll(() => mainWindow.evaluate(() => matchMedia('(pointer: coarse)').matches))
							.toBe(true);
					}
					for (const scheme of ['light', 'dark'] as const) {
						await setDeviceAppearance(mainWindow, scheme);
						await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
						await reviewImage(mainWindow, testInfo, `empty-name-${width}-${scheme}`);
					}
				} finally {
					await touch?.send('Emulation.setTouchEmulationEnabled', { enabled: false });
					await touch?.detach();
				}
			}

			await name.fill('Daily report');
			await expect(error).toHaveCount(0);
			await create.click();
			const detail = front(mainWindow).locator('[data-terminay-automation-detail]');
			await expect(detail).toContainText('Daily report');
			await expect(detail).toContainText('echo report');
		});
	}

	// @covers automations: The editor's Save always answers
	test('Enter returns to a blank name when editing an automation', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Daily report',
			command: 'echo original',
		});
		await front(mainWindow).getByRole('button', { name: 'Edit', exact: true }).click();
		const form = editor(mainWindow);
		const name = form.getByRole('textbox', { name: 'Name', exact: true });
		const command = field(mainWindow, 'command');
		const error = form.getByText('Enter a name for this automation.', { exact: true });
		await name.fill('   ');
		await command.fill('echo updated');
		await command.press('Enter');

		await expect(name).toBeFocused();
		await expect(error).toBeInViewport({ ratio: 1 });
		await expect(command).toHaveValue('echo updated');
		await expect(form.locator('[data-terminay-automation-error]')).toHaveCount(0);

		await name.fill('Updated report');
		await expect(error).toHaveCount(0);
		await form.getByRole('button', { name: 'Save automation' }).click();
		const detail = front(mainWindow).locator('[data-terminay-automation-detail]');
		await expect(detail).toContainText('Updated report');
		await expect(detail).toContainText('echo updated');
	});

	for (const minutes of [10, 19, 1]) {
		// @covers automations: Schedule trigger
		test(`typing a ${minutes}-minute interval keeps the schedule editable and saves it`, async ({
			mainWindow,
		}) => {
			await openAutomations(mainWindow);
			await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
			await field(mainWindow, 'name').fill(`Interval ${minutes}`);
			await field(mainWindow, 'command').fill('true');
			await pickOption(field(mainWindow, 'preset'), 'everyNMinutes');
			const interval = editor(mainWindow).getByRole('spinbutton', { name: 'Every (minutes)' });
			await expect(interval).toHaveValue('15');
			await interval.press('ControlOrMeta+a');
			for (const digit of String(minutes)) await mainWindow.keyboard.press(digit);

			const expression = minutes === 1 ? '* * * * *' : `*/${minutes} * * * *`;
			const description = minutes === 1 ? 'Every minute' : `Every ${minutes} minutes`;
			const preview = editor(mainWindow).locator('[data-terminay-automation-schedule-preview]');
			await expect(field(mainWindow, 'cron')).toHaveValue(expression);
			await expect(interval).toBeFocused();
			await expect(interval).toHaveValue(String(minutes));
			await expect(field(mainWindow, 'preset')).toHaveAttribute('data-value', 'everyNMinutes');
			await expect(preview).toHaveAttribute('data-terminay-automation-schedule-preview', 'valid');
			await expect(preview.locator('[data-terminay-automation-schedule-description]')).toHaveText(description);
			await expect(preview.locator('li')).toHaveCount(5);

			await front(mainWindow).locator('[data-terminay-automation-save]').click();
			await expect(front(mainWindow).locator('[data-terminay-automation-detail]')).toContainText(description);
			await front(mainWindow).locator('[data-terminay-automation-edit]').click();
			await expect(field(mainWindow, 'cron')).toHaveValue(expression);
			await expect(field(mainWindow, 'preset')).toHaveAttribute('data-value', minutes === 1 ? 'everyMinute' : 'everyNMinutes');
		});
	}

	// @covers automations: Schedule trigger
	test('clearing the minute interval can be corrected or replaced by another schedule', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'name').fill('Interval correction');
		await field(mainWindow, 'command').fill('true');
		const preset = field(mainWindow, 'preset');
		const interval = field(mainWindow, 'minute-interval');
		const cron = field(mainWindow, 'cron');
		const save = front(mainWindow).locator('[data-terminay-automation-save]');
		const nextRun = editor(mainWindow).locator('[data-terminay-automation-schedule-preview] li').first();
		await pickOption(preset, 'everyNMinutes');

		await interval.press('End');
		await interval.press('Backspace');
		await expect(interval).toHaveValue('1');
		await interval.press('Backspace');
		await expect(interval).toHaveValue('');
		await interval.blur();
		await expect(interval).toHaveValue('');
		await expect(nextRun).toBeHidden();
		await save.click();
		await expect(interval).toBeFocused();
		await expect(interval).toHaveAccessibleDescription('Enter a whole number from 1 through 59.');

		await interval.fill('60');
		await interval.press('Enter');
		await expect(interval).toBeFocused();
		await expect(interval).toHaveValue('60');
		await expect(interval).toHaveAccessibleDescription('Enter a whole number from 1 through 59.');
		await expect(nextRun).toBeHidden();

		await interval.fill('1');
		await interval.blur();
		await expect(interval).toHaveValue('1');
		await expect(nextRun).toBeVisible();
		await expect(interval).not.toHaveAttribute('aria-invalid');
		await interval.press('Enter');
		await expect(front(mainWindow).locator('[data-terminay-automation-detail]')).toContainText('Every minute');
		await front(mainWindow).locator('[data-terminay-automation-edit]').click();
		await pickOption(preset, 'everyNMinutes');
		await interval.fill('1');
		await pickOption(preset, 'everyMinute');
		await expect(preset).toHaveAttribute('data-value', 'everyMinute');
		await expect(interval).toHaveCount(0);

		await pickOption(preset, 'everyNMinutes');
		await interval.fill('1');
		await cron.fill('*/1 * * * *');
		await expect(preset).toHaveAttribute('data-value', 'everyMinute');
		await expect(interval).toHaveCount(0);
	});

	// @covers automations: Schedule trigger
	test('the time a schedule runs at is written and typed on the 24-hour clock', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'cron').fill('0 9 * * *');
		const description = editor(mainWindow).locator(
			'[data-terminay-automation-schedule-description]',
		);
		await expect(description).toHaveText('Every day at 09:00');

		// A native time input draws its own parts, which only the accessibility
		// tree shows: no part of the field may be an AM/PM half.
		const at = editor(mainWindow).getByLabel('At', { exact: true });
		await expect(at).toHaveValue('09:00');
		const cdp = await mainWindow.context().newCDPSession(mainWindow);
		const { nodes } = await cdp.send('Accessibility.getFullAXTree');
		await cdp.detach();
		const spoken = nodes.map((node) => String(node.name?.value ?? ''));
		// The tree was read: the field itself is in it.
		expect(spoken).toContain('At');
		expect(spoken.filter((name) => /\bAM\b|\bPM\b/.test(name))).toEqual([]);

		// An afternoon time is typed as it is read.
		await at.click();
		await at.press('ControlOrMeta+a');
		await mainWindow.keyboard.type('15:45');
		await expect(field(mainWindow, 'cron')).toHaveValue('45 15 * * *');
		await expect(description).toHaveText('Every day at 15:45');
	});

	// @covers automations: Schedule trigger
	test('a time is tidied when it is left, and text that is not one is refused on its field', async ({
		mainWindow,
	}, testInfo) => {
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'name').fill('Morning report');
		await field(mainWindow, 'command').fill('true');
		const at = field(mainWindow, 'time');
		const cron = field(mainWindow, 'cron');
		const save = front(mainWindow).locator('[data-terminay-automation-save]');
		const nextRuns = editor(mainWindow).locator(
			'[data-terminay-automation-schedule-preview] li',
		);
		const refusal = editor(mainWindow).getByText(
			'Write the time as hours and minutes, such as 09:00.',
		);

		// A phone's number pad may have no colon.
		await at.fill('905');
		await expect(cron).toHaveValue('5 9 * * *');
		await at.blur();
		await expect(at).toHaveValue('09:05');
		await expect(refusal).toHaveCount(0);

		// Enter refuses it on the field. No run is promised at a time that was
		// typed over.
		await at.fill('25:00');
		await expect(refusal).toHaveCount(0);
		await expect(nextRuns.first()).toBeHidden();
		await at.press('Enter');
		await expect(refusal).toBeVisible();
		await expect(at).toBeFocused();

		// Correcting it takes the reason away, and leaving it wrong brings it
		// back. The click that leaves it still presses what it landed on.
		await at.fill('2500');
		await expect(refusal).toHaveCount(0);
		await field(mainWindow, 'action').click();
		await expect(mainWindow.getByRole('listbox')).toBeVisible();
		await expect(refusal).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await expect(mainWindow.getByRole('listbox')).toHaveCount(0);

		// Editing elsewhere keeps the reason.
		await at.fill('25:00');
		await field(mainWindow, 'name').fill('Evening report');
		await expect(refusal).toBeVisible();
		await expect(at).toHaveAttribute('aria-invalid', 'true');
		await expect(at).toHaveValue('25:00');
		await expect(nextRuns.first()).toBeHidden();
		await testInfo.attach('refused-time', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});

		// Saving refuses it too, and takes the person to it.
		await save.click();
		await expect(at).toBeFocused();
		await expect(refusal).toBeVisible();
		await expect(editor(mainWindow)).toBeVisible();

		// An event asks for no time, so nothing is refused; a schedule does again.
		await chooseTrigger(mainWindow, 'event');
		await expect(refusal).toHaveCount(0);
		await chooseTrigger(mainWindow, 'schedule');
		await expect(refusal).toBeVisible();

		// Another preset sets the schedule, so its time is shown. A day does not:
		// the time is still asked for.
		await pickOption(field(mainWindow, 'preset'), 'weekly');
		await expect(refusal).toHaveCount(0);
		await expect(nextRuns.first()).toBeVisible();
		await at.fill('25:00');
		await pickOption(editor(mainWindow).getByRole('combobox', { name: 'Day', exact: true }), '3');
		await expect(at).toHaveValue('25:00');
		await expect(refusal).toBeVisible();

		// So does the cron expression.
		await cron.fill('30 7 * * *');
		await expect(at).toHaveValue('07:30');
		await expect(refusal).toHaveCount(0);

		// Enter saves what is typed without leaving the field first.
		await at.fill('1845');
		await expect(nextRuns).toHaveCount(5);
		await at.press('Enter');
		await expect(
			front(mainWindow).locator('[data-terminay-automation-detail]'),
		).toContainText('Every day at 18:45');
	});

	// @covers automations: Automations screens are built from shared parts in cards
	for (const width of [1280, 390])
		test(`the editor’s Save starts on the ruler at ${width}px`, async ({
			electronApp,
			mainWindow,
		}, testInfo) => {
			await openAutomations(mainWindow);
			await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
			await expect(editor(mainWindow)).toBeVisible();
			await resize(mainWindow, electronApp, { x: 0, y: 0, width, height: 800 });
			await expect
				.poll(() => mainWindow.evaluate(() => window.innerWidth))
				.toBeLessThanOrEqual(width);
			// A card's labels start on the ruler, and so does a button's fill. The
			// words are measured, not their box, which may hold its own inset.
			const save = front(mainWindow).locator('[data-terminay-automation-save]');
			const label = editor(mainWindow).getByText('Name', { exact: true });
			const fillLeft = () =>
				save.evaluate((button) => button.getBoundingClientRect().left);
			const wordsLeft = () =>
				label.evaluate((element) => {
					const words = document.createRange();
					words.selectNodeContents(element);
					return words.getBoundingClientRect().left;
				});
			await expect
				.poll(async () => Math.round((await fillLeft()) - (await wordsLeft())))
				.toBe(0);
			for (const scheme of ['light', 'dark'] as const) {
				await mainWindow.emulateMedia({ colorScheme: scheme });
				await testInfo.attach(`editor-${width}-${scheme}`, {
					body: await mainWindow.screenshot(),
					contentType: 'image/png',
				});
			}
		});

	test('an event automation offers terminal actions and saves text to write', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'name').fill('Keep going');

		// A schedule has no subject terminal: only actions that launch their own terminal are offered.
		const action = field(mainWindow, 'action');
		expect(await optionsOf(action)).toEqual(['Run a command', 'Prompt an agent']);

		await chooseTrigger(mainWindow, 'event');
		await pickOption(field(mainWindow, 'event'), 'project.opened');
		expect(await optionsOf(action)).toEqual(['Run a command', 'Prompt an agent']);
		await pickOption(field(mainWindow, 'event'), 'agent.needsInput');
		expect(await optionsOf(action)).toEqual([
			'Run a command',
			'Prompt an agent',
			'Run a Macro on the terminal',
			'Write text into the terminal',
		]);
		await pickOption(action, 'writeText');
		await field(mainWindow, 'text').fill('continue');
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-detail]'),
		).toContainText('Write text into the terminal');
		await sectionTab(mainWindow, 'automations').click();

		const row = rowNamed(mainWindow, 'Keep going');
		await expect(row.locator('[data-terminay-automation-trigger]')).toHaveText(
			'When an agent needs input',
		);
		// An event trigger has no next run.
		await expect(row.locator('[data-terminay-automation-next-run]')).toHaveCount(
			0,
		);
	});

	// @covers automations: Schedule trigger
	test('the server’s refusal is shown beside the form', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await field(mainWindow, 'name').fill('Wrong trigger');
		await chooseTrigger(mainWindow, 'event');
		await pickOption(field(mainWindow, 'event'), 'agent.needsInput');
		await pickOption(field(mainWindow, 'action'), 'writeText');
		await field(mainWindow, 'text').fill('continue');
		// Moving to a schedule keeps the chosen action, flagged, and saving it
		// is the server's to refuse.
		await chooseTrigger(mainWindow, 'schedule');
		await expect(
			editor(mainWindow).locator('[data-terminay-automation-combination-hint]'),
		).toBeVisible();
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			editor(mainWindow).locator('[data-terminay-automation-error]'),
		).toHaveText('Scheduled triggers have no subject terminal.');
		await expect(rowNamed(mainWindow, 'Wrong trigger')).toHaveCount(0);

		// An unparseable schedule is refused naming the field at fault.
		await pickOption(field(mainWindow, 'action'), 'runCommand');
		await field(mainWindow, 'command').fill('true');
		await field(mainWindow, 'cron').fill('61 * * * *');
		await expect(
			editor(mainWindow).locator(
				'[data-terminay-automation-schedule-preview="invalid"]',
			),
		).toContainText(/minute/i);
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			editor(mainWindow).locator('[data-terminay-automation-error]'),
		).toContainText(/minute/i);
		await expect(rowNamed(mainWindow, 'Wrong trigger')).toHaveCount(0);
	});

	test('an agent state change updates the overview without leaving Home', async ({
		mainWindow,
	}) => {
		const terminalSessionId = await settledTerminalSessionId(
			activeTerminalPanel(mainWindow),
		);
		const pid = await mainWindow.evaluate(async (id) => {
			if (!window.terminayAgentStatusTest)
				throw new Error('Agent status test seam is unavailable');
			return await window.terminayAgentStatusTest.terminalShellPid(id);
		}, terminalSessionId);
		if (pid === null) throw new Error('Terminal shell pid is unavailable');
		const publish = (status: string) =>
			mainWindow.evaluate(async (value) => {
				if (!window.terminayAgentStatusTest)
					throw new Error('Agent status test seam is unavailable');
				return await window.terminayAgentStatusTest.publishSessions({
					sourceId: 'com.terminay.e2e/agents',
					harnesses: [{ id: 'codex', displayName: 'Codex' }],
					publication: { upserts: [value] },
				});
			}, {
				harness: 'codex',
				pid,
				cwd: '/tmp',
				id: 'codex-home-overview',
				title: 'Overview agent',
				status,
			});

		await homeControl(mainWindow).click();
		await sectionTab(mainWindow, 'home').click();
		const working = mainWindow.locator(
			'[data-terminay-home-agent-group="working"] .home-widget__number',
		);
		const needsYou = mainWindow.locator(
			'[data-terminay-home-agent-group="needsYou"] .home-widget__number',
		);
		await expect(working).toHaveText('0');
		expect(await publish('running')).toBe(true);
		await expect(working).toHaveText('1');
		expect(await publish('waiting')).toBe(true);
		await expect(needsYou).toHaveText('1');
		await expect(working).toHaveText('0');
		await expect(mainWindow.locator('[data-terminay-home-overview]')).toBeVisible();
	});

	test('choosing a section in the narrow drawer does not forget the sidebar', async ({
		electronApp,
		mainWindow,
	}) => {
		await homeControl(mainWindow).click();
		await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toBeVisible();
		// Narrow but not compact: a compact workspace shows no Home sidebar.
		await resize(mainWindow, electronApp, {
			x: 40,
			y: 40,
			width: 712,
			height: 760,
		});
		await sectionTab(mainWindow, 'automations').click();
		// The drawer closes itself over the chosen section...
		await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toHaveCount(0);
		await expect(automations(mainWindow)).toBeVisible();
		// ...but the device still remembers a visible sidebar.
		await resize(mainWindow, electronApp, {
			x: 40,
			y: 40,
			width: 1280,
			height: 800,
		});
		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await expect(mainWindow.locator('[data-terminay-home-sidebar]')).toBeVisible();
	});
});

/*
 * Runs need the server's executor. These start real runs of `echo`.
 */
test.describe('Automation runs', () => {
	// @covers automations: Automations section
	// @covers automations: Run log
	test('run now shows the output tail after the run terminal closes, and the overview leads back to it', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Echo once',
			command: 'echo automation-e2e-tail',
		});
		await front(mainWindow).locator('[data-terminay-automation-run-now]').click();
		const detail = front(mainWindow).locator('[data-terminay-automation-run-detail]');
		await expect(detail).toBeVisible();
		await expect(
			detail.locator('[data-terminay-automation-outcome]'),
		).toHaveAttribute('data-terminay-automation-outcome', 'succeeded', {
			timeout: 20_000,
		});
		await expect(detail.locator('[data-terminay-automation-run-exit-code]')).toHaveText(
			'0',
		);
		await expect(detail.locator('[data-terminay-automation-run-tail]')).toContainText(
			'automation-e2e-tail',
		);
		// "Keep terminal after run" is off: the terminal is gone, the tail stays.
		await expect(
			front(mainWindow).locator('[data-terminay-automation-terminal]'),
		).toHaveCount(0);
		const runId = await detail.getAttribute('data-terminay-automation-run-detail');
		if (runId === null) throw new Error('Run detail has no run id');

		// The recent-runs widget brings that run's tab back to the front.
		await sectionTab(mainWindow, 'home').click();
		const recent = mainWindow.locator(`[data-terminay-home-run="${runId}"]`);
		await expect(recent).toHaveAttribute(
			'data-terminay-home-run-outcome',
			'success',
		);
		await recent.click();
		await expect(activeHome(mainWindow)).toHaveAttribute(
			'data-terminay-home-view',
			'automations',
		);
		await expect(
			front(mainWindow).locator(`[data-terminay-automation-run-detail="${runId}"]`),
		).toBeVisible();
	});

	// @covers automations: Prompt agent action
	test('prompting an agent passes a multi-line prompt to the command untouched', async ({
		mainWindow,
	}) => {
		const prompt = 'Say hello to the user.\nIt\'s "quoted" $(echo injected) `tick`';
		await openAutomations(mainWindow);
		await front(mainWindow).locator('[data-terminay-automation-new]').first().click();
		await expect(editor(mainWindow)).toBeVisible();
		await field(mainWindow, 'name').fill('Prompt once');
		// A command has no prompt to fill in.
		await expect(field(mainWindow, 'prompt')).toHaveCount(0);
		await pickOption(field(mainWindow, 'action'), 'promptAgent');
		await field(mainWindow, 'command').fill('printf \'[%s]\\n\' "$PROMPT"');
		await field(mainWindow, 'prompt').fill(prompt);
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		const saved = front(mainWindow).locator('[data-terminay-automation-detail]');
		await expect(saved).toContainText('Prompt an agent');
		await expect(
			saved.locator('[data-terminay-automation-prompt]'),
		).toHaveText(prompt);

		await front(mainWindow).locator('[data-terminay-automation-run-now]').click();
		const detail = front(mainWindow).locator('[data-terminay-automation-run-detail]');
		await expect(
			detail.locator('[data-terminay-automation-outcome]'),
		).toHaveAttribute('data-terminay-automation-outcome', 'succeeded', {
			timeout: 20_000,
		});
		await expect(
			detail.locator('[data-terminay-automation-run-tail]'),
		).toContainText(`[${prompt}]`);
	});

	// @covers automations: Run history controls
	test('runs can be deleted and pruned, the prune form remembers its days, and keep history saves', async ({
		mainWindow,
	}) => {
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Prune me',
			command: 'echo prune-e2e',
		});
		const runRows = front(mainWindow).locator('[data-terminay-automation-run]');
		// Run now opens the run in a tab of its own; closing it returns to the
		// automation's tab, where the run is in the history.
		const runOnce = async (expected: number) => {
			await front(mainWindow).locator('[data-terminay-automation-run-now]').click();
			await expect(
				front(mainWindow).locator(
					'[data-terminay-automation-run-detail] [data-terminay-automation-outcome]',
				),
			).toHaveAttribute('data-terminay-automation-outcome', 'succeeded', {
				timeout: 20_000,
			});
			await closeFrontHomeTab(mainWindow);
			await expect(
				front(mainWindow).locator('[data-terminay-automation-detail]'),
			).toBeVisible();
			await expect(runRows).toHaveCount(expected);
		};
		await runOnce(1);
		await runOnce(2);

		// Delete one run: no confirmation.
		const first = await runRows
			.first()
			.getAttribute('data-terminay-automation-run');
		if (first === null) throw new Error('Run row has no run id');
		await runRows.first().hover();
		await front(mainWindow)
			.locator(`[data-terminay-automation-delete-run="${first}"]`)
			.click();
		await expect(runRows).toHaveCount(1);
		await expect(
			front(mainWindow).locator(`[data-terminay-automation-run="${first}"]`),
		).toHaveCount(0);

		// Prune starts at 30 days, where nothing is old enough.
		const days = front(mainWindow).locator('[data-terminay-automation-prune-days]');
		const confirm = front(mainWindow).locator(
			'[data-terminay-automation-confirm-prune]',
		);
		await front(mainWindow).locator('[data-terminay-automation-prune]').click();
		await expect(days).toHaveValue('30');
		await expect(confirm).toBeDisabled();
		await days.fill('0');
		await expect(
			front(mainWindow).locator('[data-terminay-automation-prune-form]'),
		).toContainText('1 run will be removed.');
		await confirm.click();
		await expect(runRows).toHaveCount(0);
		await expect(
			front(mainWindow).locator('[data-terminay-automation-prune-form]'),
		).toHaveCount(0);

		// The next Prune opens pre-filled with the last choice, still editable.
		await runOnce(1);
		await front(mainWindow).locator('[data-terminay-automation-prune]').click();
		await expect(days).toHaveValue('0');
		await days.fill('5');
		await expect(confirm).toBeDisabled();
		await mainWindow
			.getByRole('button', { name: 'Cancel', exact: true })
			.click();
		await expect(runRows).toHaveCount(1);

		// Keep history is saved with the automation.
		await mainWindow.getByRole('button', { name: 'Edit', exact: true }).click();
		await expect(field(mainWindow, 'keep-history')).toHaveValue('');
		await field(mainWindow, 'keep-history').fill('7');
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-detail]'),
		).toBeVisible();
		await mainWindow.getByRole('button', { name: 'Edit', exact: true }).click();
		await expect(field(mainWindow, 'keep-history')).toHaveValue('7');
	});

	// @covers automations: Automation terminal space
	test('a kept run terminal is shown in Automations and never as a project', async ({
		mainWindow,
	}) => {
		const projectTabs = mainWindow.locator('.project-tab');
		const tabsBefore = await projectTabs.count();
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Echo and keep',
			command: 'echo automation-e2e-kept',
			keepTerminal: true,
		});
		await front(mainWindow).locator('[data-terminay-automation-run-now]').click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-run-detail] [data-terminay-automation-outcome]'),
		).toHaveAttribute('data-terminay-automation-outcome', 'succeeded', {
			timeout: 20_000,
		});

		// The kept terminal is listed under its run and stays viewable after
		// its process exited: a read-only terminal with its output and exit.
		const kept = front(mainWindow).locator('[data-terminay-automation-terminal]');
		await expect(kept).toHaveCount(1);
		await expect(kept).toContainText('Stopped, exited');
		await kept.click();
		const view = front(mainWindow).locator('[data-terminay-automation-exited-terminal]');
		await expect(view).toHaveAttribute(
			'data-terminay-automation-exited-terminal-state',
			'ready',
			{ timeout: 15_000 },
		);
		await expect(view.locator('.xterm-rows')).toContainText(
			'automation-e2e-kept',
		);
		await expect(
			view.locator('[data-terminay-automation-exited-terminal-exit]'),
		).toHaveText('Exited with code 0 · read-only');

		// The automation space is never a project tab, but its terminals are
		// never out of sight: Tabs lists them under Automations (ADR-0071).
		await expect(projectTabs).toHaveCount(tabsBefore);
		await expect(
			mainWindow.locator(`.project-tab[data-project-id="${AUTOMATION_SPACE_ID}"]`),
		).toHaveCount(0);
		await sectionTab(mainWindow, 'tabs').click();
		await expect(mainWindow.locator('[data-terminay-dashboard]')).toBeVisible();
		const spaceHeader = mainWindow
			.locator(`[data-terminay-dashboard-project="${AUTOMATION_SPACE_ID}"]`)
			.first();
		await expect(spaceHeader).toBeVisible();
		await expect(spaceHeader).toContainText('Automations');

		// Activating it there opens it in the Automations section.
		await sectionTab(mainWindow, 'automations').click();
		const keptTitle = (await kept.locator('[data-terminay-automation-terminal-title]').textContent())?.trim() ?? '';
		expect(keptTitle).not.toBe('');
		await sectionTab(mainWindow, 'tabs').click();
		const keptRow = mainWindow
			.locator('[data-terminay-dashboard] [data-terminay-dashboard-panel]')
			.filter({ hasText: keptTitle })
			.last();
		await expect(keptRow).toBeVisible();
		await keptRow.click();
		await expect(view.locator('.xterm-rows')).toContainText(
			'automation-e2e-kept',
		);

		// Closing it from its view closes it on the server.
		await sectionTab(mainWindow, 'automations').click();
		// Automations opens on its list; the kept terminal is listed there.
		await kept.click();
		await expect(view.locator('.xterm-rows')).toContainText(
			'automation-e2e-kept',
		);
		await view.locator('[data-terminay-automation-exited-terminal-close]').click();
		await expect(kept).toHaveCount(0);
		await expect(view).toHaveCount(0);
	});

	// A kept run terminal once put an "Automations" project on a phone's rail
	// that could not be closed, and its terminal did not open (issue #701).
	test('on a phone a kept run terminal is no project of the switcher, and activating it shows it', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(60_000);
		const projectId = await createStartedProject(mainWindow);
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Echo and keep',
			command: 'echo automation-e2e-phone',
			keepTerminal: true,
		});
		await front(mainWindow).locator('[data-terminay-automation-run-now]').click();
		const kept = front(mainWindow).locator('[data-terminay-automation-terminal]');
		await expect(kept).toContainText('Stopped, exited', {
			timeout: 20_000,
		});
		const keptTitle =
			(await kept.locator('[data-terminay-automation-terminal-title]').textContent())?.trim() ??
			'';
		expect(keptTitle).not.toBe('');
		// The terminal is named after its automation; the Tabs group is terminals.
		const keptPlace = mainWindow
			.locator('[data-terminay-command-bar-group="Tabs"] .macro-launcher-item')
			.filter({ hasText: keptTitle });
		const searchForKept = async () => {
			// A bar that was just used is still leaving; a second one beside it
			// would make the input below ambiguous.
			await expect(mainWindow.locator('.macro-launcher-input')).toHaveCount(0);
			await sendAppCommand(mainWindow, 'open-command-bar');
			await mainWindow.locator('.macro-launcher-input').fill(keptTitle);
		};

		// The project is in front, as it is when the switcher is used.
		await mainWindow.locator(`.project-tab[data-project-id="${projectId}"]`).click();
		await expect(activeHome(mainWindow)).toHaveCount(0);
		await resize(mainWindow, electronApp, { x: 40, y: 40, width: 390, height: 740 });
		await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
		const drawer = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
		await expect(drawer).toBeVisible();
		await drawer.evaluate((element) =>
			Promise.all(element.getAnimations().map((animation) => animation.finished)),
		);
		await testInfo.attach('switcher', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});
		const railLabels = drawer.locator(
			'[data-compact-switcher-project] .compact-drawer__rail-label',
		);
		await expect(railLabels).not.toHaveCount(0);
		await expect.soft(railLabels.filter({ hasText: 'Automations' })).toHaveCount(0);
		await mainWindow.keyboard.press('Escape');
		await expect(drawer).toHaveCount(0);

		// Wherever it is activated from, it comes to the front, in Home.
		await searchForKept();
		await keptPlace.click();
		await expect(activeHome(mainWindow)).toBeVisible();
		const view = front(mainWindow).locator('[data-terminay-automation-exited-terminal]');
		await expect(view).toHaveAttribute(
			'data-terminay-automation-exited-terminal-state',
			'ready',
			{ timeout: 15_000 },
		);
		await expect(view.locator('.xterm-rows')).toContainText('automation-e2e-phone');
		await testInfo.attach('terminal', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});

		// And it can be closed there, on the server: nothing lists it any more.
		await view.locator('[data-terminay-automation-exited-terminal-close]').click();
		await expect(view).toHaveCount(0);
		await expect(
			mainWindow.locator('[data-terminay-automation-terminal]'),
		).toHaveCount(0);
		await searchForKept();
		await expect(
			mainWindow.locator('[data-terminay-command-bar-group="Automations"]'),
		).toBeVisible();
		await expect(keptPlace).toHaveCount(0);
	});
});

/*
 * Missed schedules: the data root is seeded before Terminay starts, as a
 * server that was stopped over a scheduled time leaves it.
 */
const missed = test.extend({
	userDataDir: async ({ userDataDir }, use) => {
		const now = Date.now();
		const automation = (id: string, name: string) => ({
			id,
			name,
			enabled: true,
			// Far enough away that nothing comes due during the test.
			trigger: { kind: 'schedule', cron: '0 0 1 1 *' },
			action: {
				kind: 'runCommand',
				command: `echo ${id}`,
				maxDurationSeconds: 60,
			},
			settings: {
				keepTerminalAfterRun: false,
				recordSession: false,
				cooldownSeconds: 60,
			},
			evaluatedThrough: now,
		});
		await writeFile(
			path.join(userDataDir, 'automations.v1.json'),
			JSON.stringify({
				schemaVersion: 1,
				revision: 1,
				cursor: '1',
				automations: [
					automation('missed-report', 'Morning report'),
					automation('missed-sync', 'Sync mirrors'),
				],
			}),
			{ mode: 0o600 },
		);
		await writeFile(
			path.join(userDataDir, 'automation-runs.v1.json'),
			JSON.stringify({
				schemaVersion: 1,
				runs: {},
				missed: [
					{
						automationId: 'missed-report',
						missedCount: 3,
						latestDueAt: now - 60 * 60 * 1000,
					},
					{
						automationId: 'missed-sync',
						missedCount: 1,
						latestDueAt: now - 2 * 60 * 60 * 1000,
					},
				],
			}),
			{ mode: 0o600 },
		);
		await use(userDataDir);
	},
});

missed.describe('Missed-run notice', () => {
	missed('lists what was missed on attach, and dismissing clears it', { tag: OWN_APP }, async ({
		mainWindow,
	}) => {
		const notice = mainWindow.locator('[data-terminay-missed-runs]');
		await expect(notice).toBeVisible();
		await expect(notice).toHaveAttribute('role', 'dialog');
		await expect(notice).toContainText(
			'These automations were scheduled to run while Terminay was closed',
		);
		await expect(notice.locator('[data-terminay-missed-run]')).toHaveCount(2);
		await expect(
			notice.locator('[data-terminay-missed-run="missed-report"]'),
		).toContainText('Morning report');
		await expect(
			notice.locator('[data-terminay-missed-run="missed-report"]'),
		).toContainText('3 times');
		await notice.locator('[data-terminay-missed-dismiss]').click();
		await expect(notice).toHaveCount(0);
		await mainWindow.reload({ waitUntil: 'domcontentloaded' });
		await expect(mainWindow.locator('.project-tabbar')).toBeVisible();
		await expect(mainWindow.locator('[data-terminay-missed-runs]')).toHaveCount(0);
	});

	missed('running one entry from the notice runs it and clears only that entry', { tag: OWN_APP }, async ({
		mainWindow,
	}) => {
		const notice = mainWindow.locator('[data-terminay-missed-runs]');
		await expect(notice.locator('[data-terminay-missed-run]')).toHaveCount(2);
		await notice.locator('[data-terminay-missed-run-now="missed-report"]').click();
		await expect(
			notice.locator('[data-terminay-missed-run="missed-report"]'),
		).toHaveCount(0);
		await expect(
			notice.locator('[data-terminay-missed-run="missed-sync"]'),
		).toBeVisible();
		await notice.locator('[data-terminay-missed-dismiss]').click();
		await expect(notice).toHaveCount(0);
		await openAutomations(mainWindow);
		await rowNamed(mainWindow, 'Morning report')
			.locator('[data-terminay-automation-open]')
			.click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-run]'),
		).toHaveCount(1);
	});
});

test.describe('Automations across a reconnect', () => {
	// A recovered connection rebuilds its bounded application bootstrap
	// (handshake plus workspace subscriptions), which permits 15 seconds.
	const RECOVERY_TIMEOUT_MS = 20_000;

	// @covers automations: A reconnect keeps automation tabs as they were
	// @covers automations: Runs are unknown until read
	test('a reconnect keeps an unsaved new automation and an open Run tab', async ({
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await openAutomations(mainWindow);
		await createCommandAutomation(mainWindow, {
			name: 'Echo before reconnect',
			command: 'echo automation-e2e-reconnect',
		});
		await front(mainWindow)
			.locator('[data-terminay-automation-run-now]')
			.click();
		const detail = front(mainWindow).locator(
			'[data-terminay-automation-run-detail]',
		);
		await expect(
			detail.locator('[data-terminay-automation-outcome]'),
		).toHaveAttribute('data-terminay-automation-outcome', 'succeeded', {
			timeout: 20_000,
		});
		const runId = await detail.getAttribute(
			'data-terminay-automation-run-detail',
		);
		if (runId === null) throw new Error('Run detail has no run id');
		const runChip = mainWindow.locator(
			`[data-terminay-home-tab^="run:"][data-terminay-home-tab$=":${runId}"]`,
		);
		await expect(runChip).toHaveCount(1);

		// A new automation, typed but not saved.
		await sectionTab(mainWindow, 'automations').click();
		await front(mainWindow)
			.locator('[data-terminay-automation-new]')
			.first()
			.click();
		await field(mainWindow, 'name').fill('Nightly backup');
		await field(mainWindow, 'command').fill('echo backup');
		await testInfo.attach('draft before reconnect', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});

		const failure = await mainWindow.evaluate(async () => {
			if (!window.terminayLocalConnectionFaultTest)
				throw new Error('Local connection fault test seam is unavailable');
			return window.terminayLocalConnectionFaultTest.failActiveConnection();
		});
		expect(failure.connectionId).toMatch(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u);
		await expect
			.poll(
				() =>
					mainWindow.evaluate(
						() =>
							(window as Window & { __terminayServerClientState?: string })
								.__terminayServerClientState,
					),
				{ timeout: RECOVERY_TIMEOUT_MS },
			)
			.toBe('connected');

		// The draft is still being edited, never swapped for a loading page.
		await expect(editor(mainWindow)).toBeVisible();
		await expect(field(mainWindow, 'name')).toHaveValue('Nightly backup');
		await expect(field(mainWindow, 'command')).toHaveValue('echo backup');
		// Let the new connection's reads land before looking again.
		await expect(
			mainWindow.locator('[data-terminay-automations-unsupported]'),
		).toHaveCount(0);
		await mainWindow.waitForTimeout(1_000);
		await expect(field(mainWindow, 'name')).toHaveValue('Nightly backup');
		await testInfo.attach('draft after reconnect', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});

		// The Run tab did not close itself while the runs were re-read.
		await expect(runChip).toHaveCount(1);
		await runChip.click();
		await expect(
			front(mainWindow).locator(
				`[data-terminay-automation-run-detail="${runId}"]`,
			),
		).toBeVisible();
		await testInfo.attach('run tab after reconnect', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});

		// The kept draft saves over the new connection.
		await mainWindow.locator('[data-terminay-home-tab^="automation-new:"]').click();
		await expect(field(mainWindow, 'name')).toHaveValue('Nightly backup');
		await front(mainWindow).locator('[data-terminay-automation-save]').click();
		await expect(
			front(mainWindow).locator('[data-terminay-automation-detail]'),
		).toContainText('Nightly backup');
	});
});
