import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { sendAppCommand } from './support/app';
import { settingsBackToList } from './support/settings';

const SCREENSHOTS = path.resolve('test-results/import-export-screenshots');

type StandaloneServer = Readonly<{ pairingUrl: string; stop: () => Promise<void> }>;

/** The compiled standalone server on a loopback port, with its pairing URL. */
async function startStandaloneServer(root: string): Promise<StandaloneServer> {
	const dataRoot = path.join(root, 'standalone-data');
	const projectRoot = path.join(root, 'standalone-project');
	await mkdir(dataRoot, { recursive: true });
	await mkdir(projectRoot, { recursive: true });
	const child: ChildProcess = spawn(
		process.execPath,
		[
			path.resolve('apps/terminay-server/dist/cli.js'),
			'--server-id',
			'build-box',
			'--data-root',
			dataRoot,
			'--project-root',
			projectRoot,
			'--http-host',
			'127.0.0.1',
			'--http-port',
			'0',
		],
		{ stdio: ['ignore', 'pipe', 'pipe'] },
	);
	let stderr = '';
	child.stderr?.on('data', (chunk) => {
		stderr += String(chunk);
	});
	const stop = async () => {
		if (child.exitCode !== null) return;
		child.kill('SIGTERM');
		await Promise.race([
			once(child, 'exit'),
			new Promise((resolve) => setTimeout(resolve, 5_000)),
		]);
		if (child.exitCode === null) child.kill('SIGKILL');
	};
	try {
		const pairingUrl = await new Promise<string>((resolve, reject) => {
			let buffered = '';
			const timeout = setTimeout(
				() => reject(new Error(`standalone server was not ready: ${stderr}`)),
				20_000,
			);
			child.once('exit', (code) => {
				clearTimeout(timeout);
				reject(new Error(`standalone server exited ${code}: ${stderr}`));
			});
			child.stdout?.on('data', (chunk) => {
				buffered += String(chunk);
				const lines = buffered.split('\n');
				buffered = lines.pop() ?? '';
				for (const line of lines) {
					try {
						const parsed = JSON.parse(line) as {
							ready?: unknown;
							pairing?: { pairingUrl?: unknown };
						};
						if (parsed.ready === true && typeof parsed.pairing?.pairingUrl === 'string') {
							clearTimeout(timeout);
							resolve(parsed.pairing.pairingUrl);
						}
					} catch {
						// Only the readiness line is protocol output.
					}
				}
			});
		});
		return { pairingUrl, stop };
	} catch (error) {
		await stop();
		throw error;
	}
}

async function openConnectionMenu(window: Page) {
	await window.locator('.project-tabbar').waitFor({ state: 'visible' });
	const menu = window.locator('[role="menu"][aria-label="Connection menu"]:visible').first();
	if (!(await menu.isVisible().catch(() => false)))
		await window.getByRole('button', { name: /Open connection menu/ }).click();
	await expect(menu).toBeVisible();
	return menu;
}

async function expectShowing(window: Page, label: string) {
	await expect(async () => {
		const menu = await openConnectionMenu(window);
		await expect(menu.getByRole('menuitemradio', { name: label, exact: true })).toHaveAttribute(
			'aria-checked',
			'true',
			{ timeout: 2_000 },
		);
	}).toPass({ timeout: 45_000 });
}

const column = (page: Page, label: string) => page.getByTestId(`import-export-column-${label}`);
const row = (page: Page, kind: string, name: string) =>
	page.getByTestId(`import-export-row-${kind}-${name}`);
const cell = (rowLocator: Locator, label: string) =>
	rowLocator.locator(`[data-column="${label}"]`);

async function createMacro(page: Page, title: string, text: string) {
	await settingsBackToList(page, 'Macros');
	await page.getByRole('button', { name: 'New macro', exact: true }).click();
	await page.getByLabel('Macro name').fill(title);
	await page.getByLabel('Text to type').first().fill(text);
}

async function saveMacros(page: Page) {
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.locator('.macro-save-state')).toHaveText('Saved');
}

async function openCategory(page: Page, label: string) {
	await page.locator('[data-settings-category]', { hasText: label }).first().click();
}

// @covers server-import-export: Apply reports a result for each item and target
// @covers server-import-export: Bundle file export
// @covers server-import-export: Bundle file import
// @covers server-import-export: Import & Export is a Desktop Settings category
// @covers server-import-export: Review always answers
// @covers server-import-export: Secrets and literal content
// @covers server-import-export: Sync matrix of items across attached servers
test('Import & export copies items between attached servers and through a bundle file', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(360_000);
	await mkdir(SCREENSHOTS, { recursive: true });
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		// Pair build-box (pairing shows it in this window), then come back to Local.
		const serverHost = new URL(server.pairingUrl).host;
		const manager = await appHarness.openChildWindow(async () => {
			await mainWindow.getByRole('button', { name: /Open connection menu/ }).click();
			await mainWindow.getByRole('button', { name: 'Manage connections' }).click();
		});
		await manager.getByRole('button', { name: 'Add server…' }).click();
		await manager.getByLabel('Pairing URL').fill(server.pairingUrl);
		await manager.getByRole('button', { name: 'Continue pairing', exact: true }).click();
		await expectShowing(mainWindow, serverHost);
		await manager.close();
		const menu = await openConnectionMenu(mainWindow);
		await menu.getByRole('menuitemradio', { name: 'Local', exact: true }).click();
		await expectShowing(mainWindow, 'Local');
		await mainWindow.keyboard.press('Escape');

		// Two macros on Local.
		const settings = await appHarness.openMacrosSettings(mainWindow);
		await createMacro(settings, 'IE Copy Me', 'echo copied');
		await createMacro(settings, 'IE Clash', 'echo first');
		await saveMacros(settings);
		await settings.close();

		// The menu command opens Settings at Import & Export.
		const ie = await appHarness.openChildWindow(() =>
			sendAppCommand(mainWindow, 'open-import-export'),
		);
		await expect(ie.locator('[data-settings-category][aria-current="true"]')).toContainText('Import & export');
		await expect(ie.locator('.import-export')).toBeVisible({ timeout: 30_000 });

		// Local is the source by default; build-box is remembered and can be attached.
		const local = column(ie, 'Local');
		await expect(local.getByRole('radio', { name: 'Source' })).toBeChecked({ timeout: 30_000 });
		const remote = column(ie, serverHost);
		await expect(remote).toContainText('Not attached');
		await remote.getByRole('button', { name: 'Attach' }).click();
		const remoteTarget = remote.getByRole('checkbox', { name: 'Target' });
		await expect(remoteTarget).toBeEnabled({ timeout: 45_000 });

		const copyMe = row(ie, 'macro', 'IE Copy Me');
		const clash = row(ie, 'macro', 'IE Clash');
		await expect(cell(copyMe, 'Local')).toContainText('On Local');
		await expect(cell(copyMe, serverHost)).toContainText('missing');

		// Filters: text and kind chip.
		await ie.getByLabel('Filter items by name').fill('IE C');
		await ie.locator('.import-export__chips').getByRole('button', { name: /^Macros/ }).click();
		await expect(ie.locator('.import-export__chips').getByRole('button', { name: /^Macros/ })).toHaveAttribute('aria-pressed', 'true');
		await expect(ie.locator('[data-testid^="import-export-row-"]')).toHaveCount(2);
		await ie.screenshot({ path: path.join(SCREENSHOTS, '01-matrix.png') });

		// Review is never off: pressed with nothing ticked, it says what is
		// missing and goes to the first item.
		const review = ie.getByRole('button', { name: /^Review/ });
		await expect(review).toBeEnabled();
		await review.click();
		await expect(ie.locator('[data-import-export-review-missing]')).toContainText(
			'Tick the items to copy first.',
		);
		await expect(ie.locator('.import-export__matrix input[type="checkbox"]:not(:disabled)').first()).toBeFocused();

		// Choose rows from the keyboard and a target.
		await copyMe.getByRole('checkbox').focus();
		await ie.keyboard.press('Space');
		await clash.getByRole('checkbox').focus();
		await ie.keyboard.press('Space');
		await remoteTarget.check();
		await expect(ie.getByTestId('import-export-summary')).toContainText(`2 items from Local → ${serverHost}`);
		await ie.getByRole('button', { name: /^Review/ }).click();
		await expect(ie.getByTestId('import-export-node-macro-IE Copy Me')).toContainText('Will be added');
		await ie.getByRole('button', { name: 'Apply', exact: true }).click();
		await expect(ie.getByTestId('import-export-result-macro-IE Copy Me')).toContainText('Added');
		await expect(ie.getByTestId('import-export-result-macro-IE Clash')).toContainText('Added');
		await ie.screenshot({ path: path.join(SCREENSHOTS, '03-results.png') });
		await ie.getByRole('button', { name: 'Done', exact: true }).click();

		// The matrix refreshes from the servers without a reload.
		await expect(cell(copyMe, serverHost)).toContainText('same', { timeout: 30_000 });
		await expect(cell(clash, serverHost)).toContainText('same');

		// Change "IE Clash" on Local; review must ask before replacing it.
		// Macros are Local's; Import & Export is this device's.
		await ie.locator('[data-settings-place-name="Local"]').click();
		await openCategory(ie, 'Macros');
		await ie.locator('.macro-nav-item', { hasText: 'IE Clash' }).getByRole('button').click();
		await ie.getByLabel('Text to type').first().fill('echo second');
		await saveMacros(ie);
		await ie.locator('[data-settings-place="device"]').click();
		await openCategory(ie, 'Import & export');
		await expect(cell(clash, serverHost)).toContainText('differs', { timeout: 30_000 });
		await clash.getByRole('checkbox').check();
		await column(ie, serverHost).getByRole('checkbox', { name: 'Target' }).check();
		await ie.getByRole('button', { name: /^Review/ }).click();
		const clashNode = ie.getByTestId('import-export-node-macro-IE Clash');
		await expect(clashNode).toContainText('Differs on this server');
		// Nothing is decided yet, and all three decisions are offered.
		const decision = clashNode.getByRole('combobox', { name: 'What happens to IE Clash', exact: true });
		await expect(decision).toHaveAttribute('data-value', '');
		await expect(decision).toHaveText('Choose');
		const apply = ie.getByRole('button', { name: 'Apply', exact: true });
		await expect(apply).toBeDisabled();
		await ie.screenshot({ path: path.join(SCREENSHOTS, '02-review.png') });
		await decision.click();
		const decisions = ie.getByRole('listbox', { name: 'What happens to IE Clash' }).getByRole('option');
		await expect(decisions).toHaveText(['Replace', 'Keep both', 'Skip']);
		for (const option of await decisions.all())
			await expect(option).toHaveAttribute('aria-selected', 'false');
		await decisions.filter({ hasText: 'Replace' }).click();
		await expect(decision).toHaveAttribute('data-value', 'replace');
		await expect(apply).toBeEnabled();
		await apply.click();
		await expect(ie.getByTestId('import-export-result-macro-IE Clash')).toContainText('Replaced');
		await ie.getByRole('button', { name: 'Done', exact: true }).click();
		await expect(cell(clash, serverHost)).toContainText('same', { timeout: 30_000 });

		// Export a bundle through the save dialog.
		const bundlePath = path.join(tempDir, 'ie-bundle.json');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
		}, bundlePath);
		await copyMe.getByRole('checkbox').check();
		await ie.getByRole('button', { name: 'Export selected…' }).click();
		// Exporting asks first and says the file is plain text; the harness answers Save.
		const dialogs = await appHarness.dialogs(ie);
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringMatching(/^Export 1 item from [\s\S]*plain text/u),
				response: true,
			});
		await expect(ie.getByRole('status').filter({ hasText: 'Exported.' })).toBeVisible();
		const exported = JSON.parse(await readFile(bundlePath, 'utf8')) as {
			format: string;
			version: number;
			items: { kind: string; name: string }[];
		};
		expect(exported.format).toBe('terminay.import-export');
		expect(exported.version).toBe(1);
		expect(exported.items.map((item) => item.name)).toEqual(['IE Copy Me']);
		expect(JSON.stringify(exported)).not.toMatch(/"(id|revision|serverId)"/);

		// Import it: a read-only column named after the file, same as Local.
		const fileInput = ie.getByTestId('import-export-file-input');
		await fileInput.setInputFiles(bundlePath);
		const bundleColumn = column(ie, 'ie-bundle.json');
		await expect(bundleColumn).toBeVisible();
		await expect(bundleColumn.getByRole('checkbox', { name: 'Target' })).toHaveCount(0);
		await expect(cell(copyMe, 'ie-bundle.json')).toContainText('same');

		// A bundle carrying an id is refused and adds nothing.
		const badPath = path.join(tempDir, 'ie-bad.json');
		const bad = JSON.parse(await readFile(bundlePath, 'utf8')) as {
			items: Record<string, unknown>[];
		};
		bad.items[0] = { ...bad.items[0], id: 'macro-1' };
		await writeFile(badPath, JSON.stringify(bad));
		await fileInput.setInputFiles(badPath);
		await expect(ie.getByRole('alert')).toContainText('ie-bad.json was not imported');
		await expect(column(ie, 'ie-bad.json')).toHaveCount(0);
	} finally {
		await server.stop();
	}
});

// @covers server-import-export: A cell with no copy to compare names where the item is
// @covers server-import-export: Settings categories are shown by their sidebar names
test('Settings rows use the sidebar names and cells name the server that holds the item', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(180_000);
	await mkdir(SCREENSHOTS, { recursive: true });
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const settings = await appHarness.openSettingsAt('Local', 'appearance');

	// The names the sidebar draws, under Local and under this device.
	const sidebarNames = async () => {
		const entries = settings.locator('[data-settings-category]');
		await expect(entries.first()).toBeVisible();
		return (await entries.allInnerTexts()).map((text) => text.trim());
	};
	const names = new Set(await sidebarNames());
	await settings.locator('[data-settings-place="device"]').click();
	await expect(
		settings.locator('[data-settings-category]', { hasText: 'Import & export' }),
	).toBeVisible();
	for (const name of await sidebarNames()) names.add(name);

	await openCategory(settings, 'Import & export');
	const rows = settings.locator('[data-testid^="import-export-row-settingsCategory-"]');
	await expect(rows.first()).toBeVisible({ timeout: 30_000 });
	await settings.setViewportSize({ width: 1280, height: 873 });
	await rows.last().scrollIntoViewIfNeeded();
	await settings.screenshot({ path: path.join(SCREENSHOTS, '04-settings-names-1280.png') });
	await settings.setViewportSize({ width: 390, height: 780 });
	await rows.last().scrollIntoViewIfNeeded();
	await settings.screenshot({ path: path.join(SCREENSHOTS, '05-settings-names-390.png') });
	await settings.setViewportSize({ width: 1280, height: 873 });

	const rowNames = await rows.locator('.import-export__name-text').allInnerTexts();
	expect.soft(rowNames).toEqual(['AI', 'Appearance', 'Files', 'Interaction', 'Scrolling']);
	for (const name of rowNames) expect.soft([...names]).toContain(name);

	const cells = settings.locator('.import-export__matrix [data-column="Local"] .import-export__cell');
	const words = await cells.allInnerTexts();
	expect(words.length).toBeGreaterThan(0);
	for (const word of words) {
		expect.soft(word).not.toContain('present');
		expect.soft(word).toContain('On Local');
	}

	// Export Appearance, and import it changed, from a file with a long name.
	const appearance = row(settings, 'settingsCategory', 'appearance');
	await appearance.getByRole('checkbox', { name: 'Select Appearance', exact: true }).check();
	const exportPath = path.join(tempDir, 'settings.json');
	await electronApp.evaluate(({ dialog }, filePath) => {
		dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as typeof dialog.showSaveDialog;
	}, exportPath);
	await settings.getByRole('button', { name: 'Export selected…' }).click();
	await expect(settings.getByRole('status').filter({ hasText: 'Exported.' })).toBeVisible();
	const bundle = JSON.parse(await readFile(exportPath, 'utf8')) as {
		items: { name: string; content: { values: Record<string, unknown> } }[];
	};
	expect(bundle.items.map((item) => item.name)).toEqual(['appearance']);
	const values = bundle.items[0].content.values;
	const flag = Object.keys(values).find((key) => typeof values[key] === 'boolean');
	if (flag === undefined) throw new Error('Appearance has no on/off setting to change');
	values[flag] = !values[flag];
	const fileName = 'settings-from-the-old-workstation.json';
	await writeFile(path.join(tempDir, fileName), JSON.stringify(bundle));
	await settings.getByTestId('import-export-file-input').setInputFiles(path.join(tempDir, fileName));
	await expect(cell(appearance, fileName)).toContainText('differs');

	// As the source, the file's cell names the file, cut to fit its column.
	await column(settings, fileName).getByRole('radio', { name: 'Source' }).check();
	await expect(cell(appearance, fileName)).toContainText(`In ${fileName}`);
	await expect(cell(appearance, fileName).locator('.import-export__cell')).toHaveAttribute('title', `In ${fileName}`);
	await expect(cell(appearance, 'Local')).toContainText('differs');
	// A screen reader hears each column's name once.
	await expect(cell(appearance, fileName).locator('.tds-sr')).toHaveCount(0);
	await expect(cell(appearance, 'Local').locator('.tds-sr')).toHaveText('Local: ');
	const fit = await cell(appearance, fileName).evaluate((element) => {
		const words = element.querySelector('.import-export__words') as HTMLElement;
		const outer = element.getBoundingClientRect();
		const inner = words.getBoundingClientRect();
		return {
			cut: words.scrollWidth > words.clientWidth,
			inside: inner.left >= outer.left && inner.right <= outer.right,
		};
	});
	expect(fit).toEqual({ cut: true, inside: true });
	await settings.screenshot({ path: path.join(SCREENSHOTS, '06-file-source-1280.png') });

	// Review and results name it as the sidebar does.
	await appearance.getByRole('checkbox', { name: 'Select Appearance', exact: true }).check();
	await column(settings, 'Local').getByRole('checkbox', { name: 'Target' }).check();
	await settings.getByRole('button', { name: /^Review/ }).click();
	const node = settings.getByTestId('import-export-node-settingsCategory-appearance');
	await expect(node.getByText('Appearance', { exact: true })).toBeVisible();
	await node.getByRole('combobox', { name: 'What happens to Appearance', exact: true }).click();
	await settings.getByRole('option', { name: 'Replace', exact: true }).click();
	await settings.getByRole('button', { name: 'Apply', exact: true }).click();
	const result = settings.getByTestId('import-export-result-settingsCategory-appearance');
	await expect(result.getByText('Appearance', { exact: true })).toBeVisible();
	await expect(result).toContainText('Replaced');
	await settings.getByRole('button', { name: 'Done', exact: true }).click();
	await expect(cell(appearance, 'Local')).toContainText('same', { timeout: 30_000 });
});
