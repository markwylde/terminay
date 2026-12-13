import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, launchDesktopApp, test } from './fixtures';
import { settingsSidebar } from './support/settings';
import {
	prepareWindow,
	presentNativeRoute,
	sendAppCommand,
} from './support/app';
import { createStartedProject } from './support/project-start';
import {
	holdTornOffProjectTab,
	setCursorScreenPoint,
	tabBarScreenPoints,
} from './support/project-tab-drag';
import { submitTerminalCommand } from './support/terminal';
import { afterWorkspaceSync } from './support/workspace-sync';

type StandaloneServer = Readonly<{
	pairingUrl: string;
	stop: () => Promise<void>;
}>;

/** Start the compiled standalone server on a loopback HTTP port of its own
 * choosing and return the one-time pairing URL it advertises. */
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
						if (
							parsed.ready === true &&
							typeof parsed.pairing?.pairingUrl === 'string'
						) {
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

// @covers connections-and-client-hosts: Desktop add-connection parity
test('Add server pairs Desktop with a standalone server over loopback HTTP', async ({
	appHarness,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		expect(new URL(server.pairingUrl).origin).toMatch(
			/^http:\/\/127\.0\.0\.1:\d+$/u,
		);
		const serverHost = new URL(server.pairingUrl).host;
		const connectionMenuButton = mainWindow.getByRole('button', {
			name: /Open connection menu/,
		});
		const menu = mainWindow
			.locator('[role="menu"][aria-label="Connection menu"]:visible')
			.first();

		const manager = await appHarness.openChildWindow(async () => {
			await connectionMenuButton.click();
			await mainWindow
				.getByRole('button', { name: 'Manage connections' })
				.click();
		});
		// Manage connections opens this device's saved servers.
		await manager.getByRole('button', { name: 'Add server…' }).click();
		await manager.getByLabel('Pairing URL').fill(server.pairingUrl);
		await manager
			.getByRole('button', { name: 'Continue pairing', exact: true })
			.click();

		// Pairing takes you there: the workspace window now shows the new
		// server, and Settings › This device › Servers lists it as a saved server.
		const openMenu = async () => {
			await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
			if (!(await menu.isVisible().catch(() => false)))
				await connectionMenuButton.click();
			await expect(menu).toBeVisible();
		};
		const row = (label: string) =>
			menu.getByRole('menuitemradio', { name: label, exact: true });
		await expect(async () => {
			await openMenu();
			await expect(row(serverHost)).toHaveAttribute('aria-checked', 'true', {
				timeout: 2_000,
			});
			await expect(
				menu.locator('[data-connection-phase="ready"]').filter({
					hasText: serverHost,
				}),
			).toContainText('Connected', { timeout: 2_000 });
		}).toPass({ timeout: 45_000 });
		await expect(row('Local')).toHaveAttribute('aria-checked', 'false');
		await expect(
			settingsSidebar(manager).getByRole('heading', { name: /^This (Mac|PC)$/u, level: 2 }),
		).toBeVisible();
		await expect(
			manager
				.getByRole('navigation', { name: 'Servers' })
				.locator('.settings-list-section')
				.filter({ hasText: 'Saved servers' })
				.locator('.settings-list-item-label', { hasText: serverHost }),
		).toBeVisible();

		// Choosing Local shows Local in this window. Nothing is attached beside
		// it: the menu lists the servers and marks the one being shown.
		await row('Local').click();
		await expect(async () => {
			await openMenu();
			await expect(row('Local')).toHaveAttribute('aria-checked', 'true', {
				timeout: 2_000,
			});
		}).toPass({ timeout: 45_000 });
		await expect(row(serverHost)).toHaveAttribute('aria-checked', 'false');
		await expect(menu.getByText('Attach', { exact: true })).toHaveCount(0);

		// The other server can be opened in a window of its own, leaving this
		// one on Local.
		const second = await appHarness.openChildWindow(async () => {
			await menu
				.getByRole('button', { name: `Open ${serverHost} in new window` })
				.click();
		});
		await second.locator('.project-tabbar').waitFor({ state: 'visible' });
		const secondMenu = second
			.locator('[role="menu"][aria-label="Connection menu"]:visible')
			.first();
		await expect(async () => {
			if (!(await secondMenu.isVisible().catch(() => false)))
				await second
					.getByRole('button', { name: /Open connection menu/ })
					.click();
			await expect(
				secondMenu.getByRole('menuitemradio', {
					name: serverHost,
					exact: true,
				}),
			).toHaveAttribute('aria-checked', 'true', { timeout: 2_000 });
		}).toPass({ timeout: 45_000 });
		await openMenu();
		await expect(row('Local')).toHaveAttribute('aria-checked', 'true');

		// And this window can go back to it while the other window shows it too.
		await row(serverHost).click();
		await expect(async () => {
			await openMenu();
			await expect(row(serverHost)).toHaveAttribute('aria-checked', 'true', {
				timeout: 2_000,
			});
		}).toPass({ timeout: 45_000 });
	} finally {
		await server.stop();
	}
});

/** Pair a standalone server from Settings › Remote Access and wait until the workspace
 * window is showing it. */
async function pairAndLand(
	appHarness: {
		openChildWindow: (action: () => Promise<void>) => Promise<Page>;
	},
	mainWindow: Page,
	server: { pairingUrl: string },
) {
	const serverHost = new URL(server.pairingUrl).host;
	const manager = await appHarness.openChildWindow(async () => {
		await mainWindow
			.getByRole('button', { name: /Open connection menu/ })
			.click();
		await mainWindow
			.getByRole('button', { name: 'Manage connections' })
			.click();
	});
	await manager.getByRole('button', { name: 'Add server…' }).click();
	await manager.getByLabel('Pairing URL').fill(server.pairingUrl);
	await manager
		.getByRole('button', { name: 'Continue pairing', exact: true })
		.click();
	await expectShowing(mainWindow, serverHost);
	return serverHost;
}

function connectionMenu(window: Page) {
	return window
		.locator('[role="menu"][aria-label="Connection menu"]:visible')
		.first();
}

async function openConnectionMenu(window: Page) {
	await window.locator('.project-tabbar').waitFor({ state: 'visible' });
	const menu = connectionMenu(window);
	if (!(await menu.isVisible().catch(() => false)))
		await window.getByRole('button', { name: /Open connection menu/ }).click();
	await expect(menu).toBeVisible();
	return menu;
}

/** Wait until a window's connection menu marks this server as the one shown. */
async function expectShowing(window: Page, label: string) {
	await expect(async () => {
		const menu = await openConnectionMenu(window);
		await expect(
			menu.getByRole('menuitemradio', { name: label, exact: true }),
		).toHaveAttribute('aria-checked', 'true', { timeout: 2_000 });
	}).toPass({ timeout: 45_000 });
	// Close it again: an open popup covers the window, so the next press
	// elsewhere would only close it.
	await window.keyboard.press('Escape');
	await expect(connectionMenu(window)).toHaveCount(0);
}

async function switchTo(window: Page, label: string) {
	const menu = await openConnectionMenu(window);
	await menu.getByRole('menuitemradio', { name: label, exact: true }).click();
	await expectShowing(window, label);
}

/** The projects a window's tab strip shows, by identity. */
async function projectIds(window: Page): Promise<string[]> {
	await window.locator('.project-tabbar').waitFor({ state: 'visible' });
	return window
		.locator('.project-tab[role="tab"]')
		.evaluateAll((tabs) =>
			tabs
				.map((tab) => tab.getAttribute('data-project-id'))
				.filter((id): id is string => id !== null),
		);
}

/** No project is in both windows. */
async function expectNoSharedProject(first: Page, second: Page) {
	await expect(async () => {
		const [left, right] = await Promise.all([
			projectIds(first),
			projectIds(second),
		]);
		expect(
			left.filter((id) => right.includes(id)),
			`both windows show the same project: ${JSON.stringify({ left, right })}`,
		).toEqual([]);
	}).toPass({ timeout: 15_000 });
}

test('a window whose server stops answering can still switch back to Local', async ({
	appHarness,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		await pairAndLand(appHarness, mainWindow, server);
		await server.stop();

		// The window stays bound to the server it cannot reach, and the
		// connection state it shows in place of the workspace leads out.
		const others = mainWindow.getByRole('navigation', {
			name: 'Other servers',
		});
		await expect(
			mainWindow.getByRole('button', { name: 'Retry connection' }),
		).toBeVisible({ timeout: 90_000 });
		await others.getByRole('button', { name: 'Switch to Local' }).click();
		await expectShowing(mainWindow, 'Local');
	} finally {
		await server.stop();
	}
});

test('a server opened in a second window does not show the projects the first window is showing', async ({
	appHarness,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		const serverHost = await pairAndLand(appHarness, mainWindow, server);
		// The workspace window shows the server and its project.
		expect((await projectIds(mainWindow)).length).toBeGreaterThan(0);

		// Leave for Local, open the server in a window of its own, and come
		// back: two windows now show the one server.
		await switchTo(mainWindow, 'Local');
		const second = await appHarness.openChildWindow(async () => {
			const menu = await openConnectionMenu(mainWindow);
			await menu
				.getByRole('button', { name: `Open ${serverHost} in new window` })
				.click();
		});
		await expectShowing(second, serverHost);
		await switchTo(mainWindow, serverHost);

		// A project is in one window. Two windows on a server never both show it.
		await expectNoSharedProject(mainWindow, second);
	} finally {
		await server.stop();
	}
});

test('a window switched to Local does not show the projects another Local window is showing', async ({
	appHarness,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const localProjects = await projectIds(mainWindow);
	expect(localProjects.length).toBeGreaterThan(0);
	const server = await startStandaloneServer(tempDir);
	try {
		const serverHost = await pairAndLand(appHarness, mainWindow, server);
		// One window on Local, one on the server.
		await switchTo(mainWindow, 'Local');
		const second = await appHarness.openChildWindow(async () => {
			const menu = await openConnectionMenu(mainWindow);
			await menu
				.getByRole('button', { name: `Open ${serverHost} in new window` })
				.click();
		});
		await expectShowing(second, serverHost);
		expect(await projectIds(mainWindow)).toEqual(localProjects);

		// The second window switches to Local, which the first is already
		// showing. It must not duplicate the first window's project tabs.
		await switchTo(second, 'Local');
		await expectNoSharedProject(mainWindow, second);
		// And the first window keeps what it had.
		expect(await projectIds(mainWindow)).toEqual(localProjects);
	} finally {
		await server.stop();
	}
});

test('a project tab dropped on a window showing another server stays where it was', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		const serverHost = await pairAndLand(appHarness, mainWindow, server);
		const openInNewWindow = (from: Page, label: string) =>
			appHarness.openChildWindow(async () => {
				const menu = await openConnectionMenu(from);
				await menu
					.getByRole('button', { name: `Open ${label} in new window` })
					.click();
			});
		// Two windows on each server. The second window on a server presents a
		// view of its own, and both servers call theirs by the same name.
		const remote = mainWindow;
		const local = await openInNewWindow(remote, 'Local');
		await expectShowing(local, 'Local');
		const secondLocal = await openInNewWindow(remote, 'Local');
		await expectShowing(secondLocal, 'Local');
		const secondRemote = await openInNewWindow(local, serverHost);
		await expectShowing(secondRemote, serverHost);
		for (const window of [remote, local, secondLocal, secondRemote])
			await window.keyboard.press('Escape');
		const remoteProjects = await projectIds(remote);
		const secondLocalProjects = await projectIds(secondLocal);
		const secondRemoteProjects = await projectIds(secondRemote);
		expect(remoteProjects.length).toBeGreaterThan(0);

		// The second Local window's bar is the only bar under the pointer.
		const place = async (window: Page, y: number) =>
			(await electronApp.browserWindow(window)).evaluate(
				(native, top) => native.setPosition(40, top),
				y,
			);
		await place(secondLocal, 0);
		for (const window of [remote, local, secondRemote])
			await place(window, 360);
		const target = await tabBarScreenPoints(electronApp, secondLocal);
		await holdTornOffProjectTab(
			electronApp,
			remote,
			remote.locator('.project-tab[role="tab"]').first(),
		);

		// Held over a Local window's bar: it is not a place this tab can go.
		// The drag reads the cursor on a timer of its own; it has read this
		// one once its floating tab is centred on it, which it is only where
		// no window takes the tab (one that does hides it).
		await setCursorScreenPoint(electronApp, target.onBar);
		await expect
			.poll(() =>
				electronApp.evaluate(({ BrowserWindow }, point) => {
					return BrowserWindow.getAllWindows().some((window) => {
						if (window.isDestroyed() || !window.isVisible()) return false;
						const bounds = window.getBounds();
						return (
							Math.abs(bounds.x + bounds.width / 2 - point.x) <= 1 &&
							Math.abs(bounds.y + bounds.height / 2 - point.y) <= 1
						);
					});
				}, target.onBar),
			)
			.toBe(true);
		await expect
			.soft(secondLocal.locator('.project-tab--drop-placeholder'))
			.toHaveCount(0);

		// Released there: the drag is abandoned and nothing moves. The source
		// window has heard how the drag ended once its tab is no longer torn
		// off, and anything it asked of its server is drawn by the time the
		// next change it makes is.
		await remote.mouse.up();
		await expect(remote.locator('.project-tab--torn-off')).toHaveCount(0);
		await afterWorkspaceSync(remote, () =>
			sendAppCommand(remote, 'new-terminal'),
		);
		expect(remote.isClosed(), 'the source window closed').toBe(false);
		expect(
			await projectIds(remote),
			'the project left the window it was dragged from',
		).toEqual(remoteProjects);
		expect(await projectIds(secondRemote)).toEqual(secondRemoteProjects);
		expect(await projectIds(secondLocal)).toEqual(secondLocalProjects);
		await expect(remote.locator('.project-tab--torn-off')).toHaveCount(0);
		await expect(
			secondLocal.locator('.project-tab--drop-placeholder'),
		).toHaveCount(0);
	} finally {
		await server.stop();
	}
});

for (const closed of ['opened', 'switched'] as const) {
	test(`closing the ${closed} one of two windows on a server leaves the other connected`, async ({
		appHarness,
		electronApp,
		mainWindow,
		tempDir,
	}) => {
		test.setTimeout(300_000);
		await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
		const server = await startStandaloneServer(tempDir);
		try {
			const serverHost = await pairAndLand(appHarness, mainWindow, server);
			// Two windows on the one server, each holding a project of its own.
			await switchTo(mainWindow, 'Local');
			const first = await appHarness.openChildWindow(async () => {
				const menu = await openConnectionMenu(mainWindow);
				await menu
					.getByRole('button', { name: `Open ${serverHost} in new window` })
					.click();
			});
			await expectShowing(first, serverHost);
			await switchTo(mainWindow, serverHost);
			await mainWindow.keyboard.press('Escape');
			await first.keyboard.press('Escape');
			for (const window of [first, mainWindow]) {
				if ((await projectIds(window)).length > 0) continue;
				await createStartedProject(window);
				await expect(window.locator('.project-tab[role="tab"]')).toHaveCount(1);
				await expect(window.locator('[data-pending-project-id]')).toHaveCount(
					0,
				);
			}
			const [closing, kept] =
				closed === 'opened' ? [first, mainWindow] : [mainWindow, first];
			const rows = kept.locator(
				'.project-workspace--active .terminal-panel:visible .xterm-rows',
			);
			await submitTerminalCommand(kept, 'echo before-$((40+2))');
			await expect(rows).toContainText('before-42', { timeout: 15_000 });

			// The window left behind never loses its connection, and its terminal
			// still answers. Every time the reconnecting notice is shown is
			// noted as it happens, from before the close until that answer.
			const reconnecting = kept.locator('.session-workspace__reconnecting');
			await kept.evaluate(() => {
				const state = window as unknown as { reconnectingSeen: number };
				state.reconnectingSeen = 0;
				const seen = () => {
					if (document.querySelector('.session-workspace__reconnecting'))
						state.reconnectingSeen += 1;
				};
				seen();
				new MutationObserver(seen).observe(document.body, {
					childList: true,
					subtree: true,
				});
			});
			const closingNativeWindow = await electronApp.browserWindow(closing);
			await closingNativeWindow.evaluate((window) => window.close());
			await expect
				.poll(() => closing.isClosed(), { timeout: 15_000 })
				.toBe(true);
			await submitTerminalCommand(kept, 'echo after-$((40+2))');
			await expect(rows).toContainText('after-42', { timeout: 15_000 });
			expect(await reconnecting.count()).toBe(0);
			expect(
				await kept.evaluate(
					() =>
						(window as unknown as { reconnectingSeen: number })
							.reconnectingSeen,
				),
				'the window left behind showed it was reconnecting',
			).toBe(0);
			await expectShowing(kept, serverHost);
			await expect(
				(await openConnectionMenu(kept))
					.locator('[data-connection-phase="ready"]')
					.filter({ hasText: serverHost }),
			).toContainText('Connected');
		} finally {
			await server.stop();
		}
	});
}

/** Quit the way the Quit menu item does and wait for the process to go. */
async function quitDesktop(electronApp: ElectronApplication): Promise<void> {
	const child = electronApp.process();
	const exited = new Promise<void>((resolve) => {
		if (child.exitCode !== null || child.signalCode !== null) resolve();
		else child.once('exit', () => resolve());
	});
	await electronApp
		.evaluate(({ app, dialog }) => {
			dialog.showMessageBox = async () => ({
				checkboxChecked: false,
				response: 1,
			});
			setImmediate(() => app.quit());
		})
		.catch(() => undefined);
	await Promise.race([
		exited,
		new Promise<void>((_, reject) =>
			setTimeout(() => reject(new Error('Desktop did not quit')), 30_000),
		),
	]);
}

/** Record every workspace document a launch loads. The loading document is a
 * `data:` URL, so anything else is a workspace being mounted.
 *
 * The recorder is installed after launch, and a window may already have
 * loaded its workspace by then. So what each window has already loaded is
 * read from its history, and later loads are watched, in the same main-process
 * turn: nothing can land between the two, however fast the launch was. */
async function recordWorkspaceLoads(electronApp: ElectronApplication) {
	await electronApp.evaluate(({ app, BrowserWindow }) => {
		const loads: string[] = [];
		(globalThis as { __workspaceLoads?: string[] }).__workspaceLoads = loads;
		const record = (url: string) => {
			if (!url.startsWith('data:')) loads.push(url);
		};
		const watch = (contents: Electron.WebContents) =>
			contents.on('did-navigate', (_event, url) => record(url));
		for (const window of BrowserWindow.getAllWindows()) {
			for (const entry of window.webContents.navigationHistory.getAllEntries())
				record(entry.url);
			watch(window.webContents);
		}
		app.on('web-contents-created', (_event, contents) => watch(contents));
	});
	// The recorder attaches after launch, so a load that lands around that moment
	// may reach neither its reading of the history nor its listener. The history
	// as it stands now holds that load; the listener holds a repeat of one URL.
	return () =>
		electronApp.evaluate(({ BrowserWindow }) => {
			const recorded =
				(globalThis as { __workspaceLoads?: string[] }).__workspaceLoads ?? [];
			const history = BrowserWindow.getAllWindows().flatMap((window) =>
				window.webContents.navigationHistory
					.getAllEntries()
					.map((entry) => entry.url)
					.filter((url) => !url.startsWith('data:')),
			);
			return history.length > recorded.length ? history : recorded;
		});
}

test('Desktop reopens straight onto the server its window last showed', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
	userDataDir,
}, testInfo) => {
	test.setTimeout(360_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	const launches: Awaited<ReturnType<typeof launchDesktopApp>>[] = [];
	const relaunch = async () => {
		const launched = await launchDesktopApp({ tempDir, userDataDir, testInfo });
		launches.push(launched);
		const workspaceLoads = await recordWorkspaceLoads(launched.electronApp);
		const window = await prepareWindow(
			await launched.electronApp.firstWindow(),
		);
		return { launched, window, workspaceLoads };
	};
	try {
		const serverHost = await pairAndLand(appHarness, mainWindow, server);
		await quitDesktop(electronApp);

		// Closed on the server: it opens there, and Local is never mounted on
		// the way.
		const onServer = await relaunch();
		await expectShowing(onServer.window, serverHost);
		expect(await onServer.workspaceLoads()).toHaveLength(1);

		// Closed on Local: it opens on Local.
		await switchTo(onServer.window, 'Local');
		await quitDesktop(onServer.launched.electronApp);
		const onLocal = await relaunch();
		await expectShowing(onLocal.window, 'Local');
		expect(await onLocal.workspaceLoads()).toHaveLength(1);

		// Closed on a server that then stops answering: it opens on Local.
		await switchTo(onLocal.window, serverHost);
		await quitDesktop(onLocal.launched.electronApp);
		await server.stop();
		const unreachable = await relaunch();
		await expectShowing(unreachable.window, 'Local');
		expect(await unreachable.workspaceLoads()).toHaveLength(1);
	} finally {
		for (const launched of launches)
			await launched.close().catch(() => undefined);
		await server.stop();
	}
});

// @covers terminal-workspace: File drop behaviour
test('a file dropped on a terminal of another server is copied there, not given its Desktop path', async ({
	appHarness,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		await pairAndLand(appHarness, mainWindow, server);
		await mainWindow.keyboard.press('Escape');
		if ((await projectIds(mainWindow)).length === 0) {
			await createStartedProject(mainWindow);
			await expect(mainWindow.locator('[data-pending-project-id]')).toHaveCount(
				0,
			);
		}
		const nativePath = path.join(tempDir, 'desktop-only', 'dropped notes.txt');
		await mkdir(path.dirname(nativePath), { recursive: true });
		await writeFile(nativePath, 'dropped-on-the-server-42\n');

		await mainWindow.evaluate(() => {
			const input = document.createElement('input');
			input.id = 'terminal-remote-drop-source';
			input.type = 'file';
			document.body.append(input);
		});
		await mainWindow
			.locator('#terminal-remote-drop-source')
			.setInputFiles(nativePath);
		const terminal = mainWindow.locator(
			'.project-workspace--active .terminal-panel:visible',
		);
		// The drop inserts the path as the argument of a command already typed.
		await terminal.locator('.xterm-helper-textarea').focus();
		await mainWindow.keyboard.type('cat ');
		await terminal.evaluate((element) => {
			const file = (
				document.querySelector(
					'#terminal-remote-drop-source',
				) as HTMLInputElement
			).files?.[0];
			if (!file) throw new Error('The native drop fixture is unavailable.');
			const transfer = new DataTransfer();
			transfer.items.add(file);
			element.dispatchEvent(
				new DragEvent('drop', {
					bubbles: true,
					cancelable: true,
					dataTransfer: transfer,
				}),
			);
		});

		const rows = terminal.locator('.xterm-rows');
		await expect(rows).toContainText('terminay-drops', { timeout: 15_000 });
		await expect(rows).toContainText('dropped_notes.txt');
		await expect(rows).not.toContainText('desktop-only');
		await terminal.locator('.xterm-helper-textarea').focus();
		await mainWindow.keyboard.press('Enter');
		await expect(rows).toContainText('dropped-on-the-server-42', {
			timeout: 15_000,
		});
	} finally {
		await server.stop();
	}
});

type WindowLoad = { url: string; visible: boolean };

test('Settings opened from a window on a remote server is on screen before it connects', async ({
	appHarness,
	electronApp,
	mainWindow,
	tempDir,
}) => {
	test.setTimeout(240_000);
	await mainWindow.locator('.project-tabbar').waitFor({ state: 'visible' });
	const server = await startStandaloneServer(tempDir);
	try {
		const serverHost = await pairAndLand(appHarness, mainWindow, server);
		// Record, from main, the next window's main-frame documents and whether
		// it was visible as each started to load.
		await electronApp.evaluate(({ app, BrowserWindow }) => {
			const loads: WindowLoad[] = [];
			(
				globalThis as { __remoteSettingsLoads?: WindowLoad[] }
			).__remoteSettingsLoads = loads;
			app.once('browser-window-created', (_event, window) => {
				window.webContents.on(
					'did-start-navigation',
					(details: { url: string; isMainFrame: boolean }) => {
						if (!details.isMainFrame) return;
						const owner = BrowserWindow.fromWebContents(window.webContents);
						loads.push({
							url: details.url,
							visible: owner?.isVisible() ?? false,
						});
					},
				);
			});
		});
		const settings = await appHarness.openChildWindow(() =>
			presentNativeRoute(mainWindow, '/?auxiliary=settings', 'settings'),
		);
		await expect(settings.locator('.settings-status')).toBeVisible({
			timeout: 45_000,
		});
		const loads = await electronApp.evaluate(
			() =>
				(globalThis as { __remoteSettingsLoads?: WindowLoad[] })
					.__remoteSettingsLoads ?? [],
		);
		expect(loads[0]?.url.startsWith('data:text/html')).toBe(true);
		const workspaceLoad = loads.find((load) => load.url.startsWith('file:'));
		// On screen, on the loader, before its own remote connection's page.
		expect(workspaceLoad?.visible).toBe(true);
		// The project window keeps its own connection to the server.
		await expectShowing(mainWindow, serverHost);
		await settings.close();
	} finally {
		await server.stop();
	}
});
