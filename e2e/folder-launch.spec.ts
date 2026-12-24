import { spawn } from 'node:child_process';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { expect, launchDesktopApp, test } from './fixtures';
import { openSettingsWindow, prepareWindow } from './support/app';
import { activeTerminalCwd } from './support/project-start';
import { chooseOption, settingsChoice } from './support/settings';

// @covers macos-terminal-integration: Launch delivery across application lifecycle
// @covers macos-terminal-integration: Launch lifecycle invariants
test('native and argv folder launches show fresh terminals at the exact local cwd', async ({
	tempDir,
	userDataDir,
}, testInfo) => {
	const first = path.join(tempDir, 'cold ü space $(false)');
	const second = path.join(tempDir, 'warm folder');
	await mkdir(first);
	await mkdir(second);
	const launched = await launchDesktopApp({
		tempDir,
		userDataDir,
		testInfo,
		args: ['--working-directory', first],
	});
	const app = launched.electronApp;
	try {
		const page = await prepareWindow(await app.firstWindow());
		await expect(
			page.locator('.project-workspace--active .terminal-panel:visible'),
		).toHaveCount(1, { timeout: 60_000 });
		// Startup presents the default workspace before the native folder queue
		// finishes validating and selecting the requested local folder.
		await expect
			.poll(() => activeTerminalCwd(page), { timeout: 60_000 })
			.toBe(await realpath(first));
		const settings = await openSettingsWindow(app, page, {
			sectionId: 'shell-launch',
		});
		const policy = settingsChoice(settings, 'New terminals start in');
		await expect(policy).toBeEnabled();
		await chooseOption(settings, 'New terminals start in', 'home');
		await expect(policy).toHaveAttribute('data-value', 'home');
		await expect(policy).toBeEnabled();
		// A failed operand must not block the subsequent valid request.
		await app.evaluate(
			({ app }, folder) => {
				app.emit('open-file', { preventDefault() {} }, folder);
			},
			path.join(tempDir, 'missing'),
		);
		// Drive Electron's actual OS event adapter; this is not a renderer launch API.
		await app.evaluate(({ app }, folder) => {
			app.emit('open-file', { preventDefault() {} }, folder);
		}, second);
		await expect
			.poll(() => activeTerminalCwd(page), { timeout: 60_000 })
			.toBe(await realpath(second));
		const projectId = await page
			.locator('.project-tab--active')
			.getAttribute('data-project-id');
		const executable = await app.evaluate(() => process.execPath);
		const appPath = await app.evaluate(({ app }) => app.getAppPath());
		// Match Playwright's primary Electron launch policy inside Docker. The
		// restricted CI kernel does not permit Chromium's namespace sandbox.
		const result = await new Promise<{
			code: number | null;
			signal: NodeJS.Signals | null;
			stderr: string;
		}>((resolve, reject) => {
			const child = spawn(
				executable,
				[appPath, '--no-sandbox', '--working-directory', 'warm folder'],
				{
					cwd: tempDir,
					env: {
						...process.env,
						TERMINAY_USER_DATA_DIR: userDataDir,
						TERMINAY_TEST: '1',
					},
					stdio: ['ignore', 'ignore', 'pipe'],
				},
			);
			let stderr = '';
			child.stderr.on('data', (chunk) => {
				stderr = (stderr + String(chunk)).slice(-10_000);
			});
			child.once('error', reject);
			child.once('close', (code, signal) => resolve({ code, signal, stderr }));
		});
		expect(result, `Secondary Electron launch: ${result.stderr}`).toMatchObject(
			{ code: 0, signal: null },
		);
		await expect(
			page.locator('.project-workspace--active .dv-tab'),
		).toHaveCount(2, { timeout: 60_000 });
		expect(await activeTerminalCwd(page)).toBe(await realpath(second));
		if (projectId)
			await expect(page.locator('.project-tab--active')).toHaveAttribute(
				'data-project-id',
				projectId,
			);
	} finally {
		await launched.close();
	}
});
