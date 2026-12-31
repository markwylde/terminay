import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from './fixtures';
import {
	activeFolderWorkspace,
	folderGroup,
	git,
	initRepository,
} from './support/folders';
import { mcpFrom } from './support/mcp-request';
import {
	activeTerminalSessionId,
	activeTerminalSessionIdOtherThan,
	terminalPanelForSession,
} from './support/terminal-session';
import { setProjectRoot } from './support/ui';

// @covers file-viewer: HTML preview renders in a sandboxed webview
test('read-only HTML preview remains visible after switching terminal tabs and worktrees', async ({
	createWorkspace,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(90_000);
	const repo = await createWorkspace({ name: 'preview-repo' });
	await initRepository(repo.rootDir);
	await git(
		repo.rootDir,
		'worktree',
		'add',
		'-b',
		'preview',
		path.join(tempDir, 'preview-worktree'),
	);
	await git(
		repo.rootDir,
		'worktree',
		'add',
		'-b',
		'other',
		path.join(tempDir, 'other-worktree'),
	);
	const fileName = 'preview.html';
	const filePath = path.join(tempDir, fileName);
	await writeFile(filePath, '<!doctype html><h1>Worktree preview</h1>');

	await setProjectRoot(mainWindow, repo.rootDir);
	const newTerminal = (folder: string) =>
		folderGroup(mainWindow, folder).getByRole('button', {
			name: `New terminal in ${folder}`,
			exact: true,
		});
	const initialSession = await activeTerminalSessionId(mainWindow);
	await newTerminal('other').click();
	const otherSession = await activeTerminalSessionIdOtherThan(
		mainWindow,
		initialSession,
	);
	await newTerminal('preview').click();
	const previewSession = await activeTerminalSessionIdOtherThan(
		mainWindow,
		otherSession,
	);

	const open = await mcpFrom(mainWindow, tempDir)(
		terminalPanelForSession(mainWindow, previewSession),
		'open_file',
		{ path: filePath },
	);
	expect(open.error?.message ?? null).toBeNull();
	expect(open.ok).toBe(true);

	const active = activeFolderWorkspace(mainWindow);
	const mode = active
		.locator('.file-mode-switcher')
		.getByRole('tab', { name: 'Preview', exact: true });
	const heading = () =>
		active
			.frameLocator('.file-preview-html__frame:not([hidden])')
			.frameLocator('iframe')
			.getByRole('heading', {
				name: 'Worktree preview',
			});
	const expectPage = () =>
		expect(async () => {
			await expect(heading()).toBeVisible({ timeout: 1_000 });
		}).toPass({ timeout: 10_000 });

	await expect(
		active.locator('[data-file-panel-grant="read-only"]'),
	).toBeVisible();
	await expect(mode).toHaveAttribute('aria-selected', 'true');
	await expectPage();

	const fileRow = folderGroup(mainWindow, 'preview')
		.locator('[data-folder-panel-kind="file"]')
		.filter({ hasText: fileName });
	await test.step('return from a terminal in another worktree', async () => {
		await folderGroup(mainWindow, 'other')
			.locator(`[data-folder-terminal-session="${otherSession}"]`)
			.click();
		await expect(
			terminalPanelForSession(mainWindow, otherSession),
		).toBeVisible();
		await fileRow.click();
		await expect(mode).toHaveAttribute('aria-selected', 'true');
		await expectPage();
	});

	const sameWorktreeTerminal = folderGroup(mainWindow, 'preview').locator(
		`[data-folder-terminal-session="${previewSession}"]`,
	);
	for (const attempt of [1, 2]) {
		await test.step(`return from a terminal tab in the same worktree (${attempt})`, async () => {
			await sameWorktreeTerminal.click();
			await expect(
				terminalPanelForSession(mainWindow, previewSession),
			).toBeVisible();
			await fileRow.click();
			await expect(mode).toHaveAttribute('aria-selected', 'true');
			await expectPage();
		});
	}

	if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1') {
		await mainWindow.screenshot({
			path: testInfo.outputPath('preview-after-return.png'),
		});
	}
});
