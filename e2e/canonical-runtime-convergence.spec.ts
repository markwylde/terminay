import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { createStartedProject } from './support/project-start';

type CanonicalIdentity = Readonly<{
	bundleId: string;
	profileId: string;
	projectIds: readonly string[];
	revision: number;
	serverId: string;
	activeSessionId: string;
	terminalTabCount: number;
	windowId: string;
}>;

async function canonicalIdentity(page: Page): Promise<CanonicalIdentity> {
	await expect(page.locator('[data-terminay-app-component]')).toBeVisible();
	await expect(page.locator('.project-tab')).not.toHaveCount(0);
	await expect(page.locator('.terminal-panel')).not.toHaveCount(0);
	const context = await page.evaluate(() => window.terminayHost?.getContext());
	expect(context?.hostKind).toBe('desktop');
	expect(context?.bundleId).toMatch(/^[A-Za-z0-9._:-]{8,256}$/u);
	const shell = page.locator('.app-shell');
	const revision = Number(
		await shell.getAttribute('data-terminay-workspace-revision'),
	);
	expect(Number.isSafeInteger(revision) && revision > 0).toBe(true);
	return {
		bundleId: context?.bundleId ?? '',
		profileId: context?.profileId ?? '',
		projectIds: await page.locator('.project-tab').evaluateAll((tabs) =>
			tabs.map((tab) => tab.getAttribute('data-project-id') ?? ''),
		),
		revision,
		serverId: context?.serverId ?? '',
	activeSessionId:
			(await page
				.locator('.project-workspace--active .terminal-panel:visible')
				.getAttribute('data-terminay-terminal-session-id')) ?? '',
		// Dockview mounts only the active terminal body. Tab content is the
		// visible, production-owned presentation for inactive terminal sessions.
		terminalTabCount: await page
			.locator('.project-workspace--active .terminal-tab-content')
			.count(),
		windowId: context?.windowId ?? '',
	};
}

function stableIdentity(value: CanonicalIdentity) {
	const { revision: _revision, ...identity } = value;
	return identity;
}

test('clean canonical development launch is ready without renderer self-healing', async ({
	electronApp,
	mainWindow,
}) => {
	const identity = await canonicalIdentity(mainWindow);
	expect(identity.projectIds).toHaveLength(1);
	expect(identity.activeSessionId).toBeTruthy();
	expect(identity.terminalTabCount).toBe(1);
	expect(identity.projectIds.every(Boolean)).toBe(true);

	const menu = await electronApp.evaluate(({ Menu }) =>
		(Menu.getApplicationMenu()?.items ?? []).map((item) => item.label),
	);
	expect(menu).toEqual(expect.arrayContaining(['Terminay', 'Edit', 'View', 'Help']));
	expect(mainWindow.locator('[data-terminay-browser-menu]')).toHaveCount(0);

	await mainWindow.getByLabel('Toggle file explorer').click();
	await expect(mainWindow.locator('.file-explorer-sidebar')).toBeVisible();
	await expect(mainWindow.getByText(/^query failed$/iu)).toHaveCount(0);
	await electronApp.evaluate(({ Menu }) => {
		const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => {
			for (const item of items) {
				if (item.label === 'Toggle file explorer sidebar') return item;
				const nested = item.submenu == null ? undefined : find(item.submenu.items);
				if (nested !== undefined) return nested;
			}
			return undefined;
		};
		const command = find(Menu.getApplicationMenu()?.items ?? []);
		if (command === undefined) throw new Error('native sidebar command is absent');
		command.click();
	});
	await expect(mainWindow.locator('.file-explorer-sidebar')).toBeHidden();
	await mainWindow.getByLabel('Toggle file explorer').click();
	await expect(mainWindow.locator('.file-explorer-sidebar')).toBeVisible();
	const sidebarProject = await mainWindow
		.locator('.app-shell')
		.getAttribute('data-terminay-active-project-id');

	await mainWindow.getByLabel('New terminal tab').click();
	await expect.poll(async () => (await canonicalIdentity(mainWindow)).terminalTabCount).toBe(2);
	const expanded = await canonicalIdentity(mainWindow);
	expect(expanded.projectIds).toEqual(identity.projectIds);
	expect(expanded.terminalTabCount).toBe(2);
	expect(expanded.activeSessionId).not.toBe(identity.activeSessionId);
	expect(mainWindow.locator('.file-explorer-sidebar')).toBeVisible();
	expect(
		await mainWindow
			.locator('.app-shell')
			.getAttribute('data-terminay-active-project-id'),
	).toBe(sidebarProject);
	await expect(mainWindow.getByText(/^query failed$/iu)).toHaveCount(0);

	await mainWindow.reload({ waitUntil: 'domcontentloaded' });
	const reloaded = await canonicalIdentity(mainWindow);
	expect(reloaded).toEqual(expanded);
});

// @covers settings-shortcuts-and-desktop-integration: Quitting waits for the terminal processes Desktop runs
test('canonical Desktop quits cleanly with a hydrated workspace', async ({
	electronApp,
	mainWindow,
	tempDir,
}) => {
	await canonicalIdentity(mainWindow);
	const process = electronApp.process();
	const exited = new Promise<{ code: number | null; signal: string | null }>(
		(resolve) => process.once('exit', (code, signal) => resolve({ code, signal })),
	);
	// A hydrated Local workspace contains a live shell. Confirm the real native
	// quit warning rather than letting Electron wait indefinitely for input.
	await electronApp.evaluate(({ dialog }) => {
		dialog.showMessageBox = async () => ({
			checkboxChecked: false,
			response: 0,
		});
	});
	// A shell that ends while Node is torn down aborts the application (#1436).
	// That window is milliseconds wide, so look for its cause instead: the
	// terminal's process, by the pid it had, still there at Node's own exit.
	const shellsAtExit = path.join(tempDir, 'shells-at-exit.json');
	const shells = await electronApp.evaluate((_electron, reportPath) => {
		const fs = process.getBuiltinModule('node:fs');
		const terminalProcesses = () =>
			fs
				.readdirSync(`/proc/${process.pid}/task`)
				.flatMap((task) => {
					try {
						return fs
							.readFileSync(`/proc/${process.pid}/task/${task}/children`, 'utf8')
							.split(' ')
							.filter(Boolean);
					} catch {
						// The thread ended since it was listed; its children moved on.
						return [];
					}
				})
				.filter((pid) => {
					try {
						// Only a terminal's process leads a session with a controlling tty.
						const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
						const [, , , session, tty] = stat
							.slice(stat.lastIndexOf(')') + 2)
							.split(' ');
						return session === pid && tty !== '0';
					} catch {
						return false;
					}
				});
		process.on('exit', () =>
			fs.writeFileSync(reportPath, JSON.stringify(terminalProcesses())),
		);
		return terminalProcesses();
	}, shellsAtExit);
	expect(shells).toHaveLength(1);
	await electronApp.close();
	expect(await exited).toEqual({ code: 0, signal: null });
	expect(JSON.parse(await readFile(shellsAtExit, 'utf8'))).toEqual([]);
});

test('populated canonical workspace reloads without duplicate projects or sessions', async ({
	mainWindow,
}) => {
	await canonicalIdentity(mainWindow);
	await createStartedProject(mainWindow);
	await expect(mainWindow.locator('.project-tab')).toHaveCount(2);
	await expect(mainWindow.locator('[data-pending-project-id]')).toHaveCount(0);
	const populated = await canonicalIdentity(mainWindow);
	expect(new Set(populated.projectIds).size).toBe(2);
	expect(populated.terminalTabCount).toBe(1);
	expect(populated.activeSessionId).toBeTruthy();

	await mainWindow.reload({ waitUntil: 'domcontentloaded' });
	const restored = await canonicalIdentity(mainWindow);
	expect(stableIdentity(restored)).toEqual(stableIdentity(populated));
	expect(restored.revision).toBe(populated.revision);
});
