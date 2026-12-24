import { readdirSync, readFileSync } from 'node:fs';
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './fixtures';
import { folderGroup, folderTerminals } from './support/folders';
import { submitTerminalCommand } from './support/terminal';
import { activeTerminalPanel } from './support/terminal-session';
import { setProjectRoot } from './support/ui';

/**
 * Terminal launchers end to end (ADR-0073). The built-in agents extension's
 * Claude Code launcher finds a fake `claude` (e2e/fixtures/fake-claude-chat.mjs)
 * through TERMINAY_CLAUDE_CODE_COMMAND; no `codex` is installed in the
 * container, so Codex is not offered. Choosing the launcher creates a terminal
 * in the folder whose shell runs the fake by its path, with no arguments.
 */

/** The parent of a process, or 0 once it has exited. */
function parentPid(pid: number): number {
	try {
		const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
		// "pid (comm) state ppid ...": comm may itself hold spaces and parentheses.
		return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
	} catch {
		return 0;
	}
}

/**
 * Every running copy of the fake that descends from this test's app, as its
 * full command line. Other E2E workers run the fake too (Pixel starts it with
 * arguments), so a container-wide `ps` would see their copies. The working
 * directory cannot tell them apart: the new terminal inherits that of the app's
 * first one, which opened in the home directory before the test set a root.
 */
function fakeClaudeCommandLines(electronApp: ElectronApplication): string[] {
	const appPid = electronApp.process().pid;
	if (appPid === undefined) throw new Error('The app has no process id.');
	const lines: string[] = [];
	for (const entry of readdirSync('/proc')) {
		if (!/^\d+$/u.test(entry)) continue;
		let args: string;
		try {
			args = readFileSync(`/proc/${entry}/cmdline`, 'utf8')
				.split('\0')
				.filter(Boolean)
				.join(' ');
		} catch {
			continue; // The process exited while it was read.
		}
		if (!args.includes('fake-claude-chat.mjs')) continue;
		let ancestor = parentPid(Number(entry));
		while (ancestor > 1 && ancestor !== appPid) ancestor = parentPid(ancestor);
		if (ancestor === appPid) lines.push(args);
	}
	return lines;
}

test("a folder's New terminal row starts an installed agent bare, offers only installed agents, and keeps the shell when the agent quits", async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const workspace = await createWorkspace({ name: 'terminal-launchers' });
	await setProjectRoot(mainWindow, workspace.rootDir);

	const general = folderGroup(mainWindow, 'General');
	const row = general.locator('.folders-tree__new-terminal-row');
	const claude = row.getByRole('button', { name: 'Claude Code', exact: true });
	// The built-in agents extension can start after the window does.
	await expect(claude).toHaveCount(1, { timeout: 60_000 });
	await row.hover();
	await expect
		.poll(() =>
			row
				.locator('.folders-tree__launchers')
				.evaluate((element) => getComputedStyle(element).opacity),
		)
		.toBe('1');
	await expect(claude).toHaveAttribute('title', 'New Claude Code terminal');
	await expect(row.getByRole('button', { name: 'Shell', exact: true })).toHaveCount(1);
	await expect(row.getByRole('button', { name: 'Codex', exact: true })).toHaveCount(0);

	const before = await folderTerminals(mainWindow, 'General').count();
	await claude.click();
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(before + 1, {
		timeout: 60_000,
	});
	await expect(
		folderTerminals(mainWindow, 'General').last().locator('.folders-tree__name'),
	).toHaveText('Claude Code');

	// The fake answers with its init line, and it was started with no arguments.
	const panel = activeTerminalPanel(mainWindow);
	await expect
		.poll(() => panel.locator('.xterm-rows').innerText(), { timeout: 60_000 })
		.toContain('"subtype":"init"');
	const running = fakeClaudeCommandLines(electronApp);
	expect(running.length).toBeGreaterThan(0);
	for (const line of running)
		expect(line.trim().endsWith('fake-claude-chat.mjs')).toBe(true);

	// Ending the agent's input ends the agent; the shell stays.
	await panel.locator('.xterm-helper-textarea').focus();
	await mainWindow.keyboard.press('Control+D');
	await expect
		.poll(() => fakeClaudeCommandLines(electronApp).length, { timeout: 60_000 })
		.toBe(0);
	// The shell computes the answer, so seeing it is not just the echo of typing.
	await submitTerminalCommand(mainWindow, 'echo launcher-shell-$((40 + 2))', panel);
	await expect
		.poll(() => panel.locator('.xterm-rows').innerText(), { timeout: 60_000 })
		.toContain('launcher-shell-42');
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(before + 1);
});

test('at phone width the drawer dropup starts an installed agent, and the split control remembers it across a reload', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const workspace = await createWorkspace({ name: 'drawer-launchers' });
	await setProjectRoot(mainWindow, workspace.rootDir);
	// The built-in agents extension can start after the window does.
	await expect(
		folderGroup(mainWindow, 'General')
			.locator('.folders-tree__new-terminal-row')
			.getByRole('button', { name: 'Claude Code', exact: true }),
	).toHaveCount(1, { timeout: 60_000 });
	const before = await folderTerminals(mainWindow, 'General').count();

	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window) => {
		window.setBounds({ x: 40, y: 40, width: 390, height: 740 });
	});
	const drawer = mainWindow.getByRole('dialog', { name: 'Switch terminal' });
	const openDrawer = async () => {
		await mainWindow.locator('[data-compact-breadcrumb="true"]').click();
		await expect(drawer).toBeVisible();
	};
	const split = drawer.locator('[data-compact-switcher-new-terminal]');

	await openDrawer();
	// Nothing chosen yet on this device: the split control starts a shell.
	await expect(split.locator('.compact-drawer__split-label')).toHaveText(
		'Terminal',
	);
	await drawer.locator('[data-compact-switcher-launchers="true"]').click();
	const dropup = drawer.getByRole('menu', { name: 'New terminal' });
	await expect(dropup.getByRole('menuitem')).toHaveText([
		/Terminal/,
		/Claude Code/,
	]);
	await dropup.getByRole('menuitem', { name: /Claude Code/ }).click();
	await expect(drawer).toHaveCount(0);
	const panel = activeTerminalPanel(mainWindow);
	await expect
		.poll(() => panel.locator('.xterm-rows').innerText(), { timeout: 60_000 })
		.toContain('"subtype":"init"');

	// The choice is remembered: the split control now repeats it, and the
	// dropup marks it as last used.
	await openDrawer();
	await expect(split.locator('.compact-drawer__split-label')).toHaveText(
		'Claude Code',
	);
	await expect(split).toHaveAccessibleName(
		/^New Claude Code terminal in General of /,
	);
	await drawer.locator('[data-compact-switcher-launchers="true"]').click();
	await expect(
		dropup.getByRole('menuitem', { name: /Claude Code/ }),
	).toContainText('Last used');
	await mainWindow.keyboard.press('Escape');
	await mainWindow.keyboard.press('Escape');
	await expect(drawer).toHaveCount(0);

	await mainWindow.reload();
	await expect(mainWindow.locator('[data-compact-chrome="true"]')).toBeVisible({
		timeout: 60_000,
	});
	await openDrawer();
	await expect(split.locator('.compact-drawer__split-label')).toHaveText(
		'Claude Code',
		{ timeout: 60_000 },
	);
	await nativeWindow.evaluate((window) => {
		window.setBounds({ x: 40, y: 40, width: 1280, height: 800 });
	});
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(before + 1);
});
