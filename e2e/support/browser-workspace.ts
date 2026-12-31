import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test as base, type Page } from '@playwright/test';
import { MacroClient, TerminayClient, TerminayClientFacade, TerminayTerminalClient, WebSocketByteTransport, WorkspaceClient } from '@terminay/client-core';
import type { WorkspaceState } from '../../packages/server-core/src/workspace';
import { build } from 'esbuild';
import { preview } from 'vite';
import { defaultKeyboardShortcuts } from '../../src/keyboardShortcuts';
import { defaultMacros } from '../../src/macroSettings';
import type { AppCommand } from '../../src/types/terminay';
import { startStandaloneServer } from './standalone-server';
import { createFixtureWorkspace, type FixtureWorkspace, type WorkspaceOptions } from './workspace';

export const BROWSER_WORKSPACE = '@browser-workspace';

type BrowserWorkspace = Readonly<{
	origin: string;
	initScript: string;
	recordingRoot: string;
	reset: () => Promise<void>;
	seedMacros: () => Promise<() => Promise<void>>;
}>;

/**
 * Serve the prebuilt production workspace once per worker. Every test gets a
 * fresh browser context and project. The standalone server keeps serving the
 * worker after its workspace is restored through the normal application
 * protocol. Chromium runs headless and needs no worker display.
 */
export const test = base.extend<{
	browserCommand: (command: AppCommand) => Promise<void>;
	macroSettings: Page;
	createWorkspace: (options?: WorkspaceOptions) => Promise<FixtureWorkspace>;
	mainWindow: Page;
	tempDir: string;
}, {
	browserWorkspace: BrowserWorkspace;
	browserWorkspaceCsp: boolean;
}>({
	browserWorkspaceCsp: [false, { scope: 'worker', option: true }],
	browserWorkspace: [async ({ browserWorkspaceCsp }, use) => {
		await access(path.resolve('dist-web/server.html'));
		const { outputFiles: [transport] } = await build({
			entryPoints: ['e2e/fixtures/standalone-browser-transport.ts'],
			bundle: true,
			format: 'iife',
			globalName: 'TerminayBrowserFixture',
			platform: 'browser',
			write: false,
		});
		let headers: Record<string, string> | undefined;
		if (browserWorkspaceCsp) {
			const { contentSecurityPolicy } = JSON.parse(
				await readFile('dist-web/manifest.json', 'utf8'),
			) as { contentSecurityPolicy: string };
			headers = {
				// The workspace and its test transport use separate loopback ports.
				'Content-Security-Policy': contentSecurityPolicy.replace(
					"connect-src 'self'",
					"connect-src 'self' ws://127.0.0.1:*",
				),
			};
		}
		const server = await preview({
			configFile: false,
			build: { outDir: 'dist-web' },
			preview: { host: '127.0.0.1', port: 0, headers },
		});
		try {
			const address = server.httpServer.address();
			if (typeof address !== 'object' || address === null)
				throw new Error('Browser workspace fixture did not allocate a port');
			const origin = `http://127.0.0.1:${address.port}`;
			const directory = await mkdtemp(path.join(tmpdir(), 'terminay-e2e-browser-server-'));
			try {
				const standalone = await startStandaloneServer(directory, { webOrigin: origin });
				try {
					const pairing = new URL(standalone.pairingUrl);
					const token = new URLSearchParams(pairing.hash.slice(1)).get('pairingToken');
					if (token === null) throw new Error('Standalone server did not advertise a loopback token');
					const client = new TerminayClient({
						clientId: 'e2e-workspace-reset',
						clientVersion: 'test',
						capabilities: ['workspace', 'terminal', 'macros'],
						transport: new WebSocketByteTransport({ origin: pairing.origin, authToken: token }),
					});
					try {
						await client.connect(AbortSignal.timeout(5_000));
						await use({
							origin,
							recordingRoot: path.join(standalone.dataRoot, 'recordings'),
							initScript: `(() => {
								if (window.location.origin !== ${JSON.stringify(origin)}) return;
								${transport.text}
								window.__TERMINAY_SESSION_TRANSPORT__ =
									TerminayBrowserFixture.standaloneBrowserTransport(${JSON.stringify(pairing.origin)}, ${JSON.stringify(token)});
							})();`,
							reset: () => resetWorkspace(client),
							seedMacros: () => seedMacroLibrary(client),
						});
					} finally {
						await client.close();
					}
				} finally {
					await standalone.stop();
				}
			} finally {
				await rm(directory, { recursive: true, force: true });
			}
		} finally {
			await server.close();
		}
	}, { scope: 'worker', timeout: 90_000 }],
	// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a fixture object pattern.
	tempDir: async ({}, use) => {
		const directory = await mkdtemp(path.join(tmpdir(), 'terminay-e2e-browser-'));
		try {
			await use(directory);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	},
	createWorkspace: async ({ tempDir }, use) => {
		await use((options) => createFixtureWorkspace(tempDir, options));
	},
	browserCommand: async ({ mainWindow }, use) => {
		await use(async (command) => {
			const keys = defaultKeyboardShortcuts[command];
			if (!keys) throw new Error(`No default shortcut for ${command}`);
			await mainWindow.keyboard.press(keys.replace('CmdOrCtrl', 'ControlOrMeta'));
		});
	},
	macroSettings: async ({ browserWorkspace, context }, use, testInfo) => {
		// The original editor journeys use the Desktop starter library. Seed it
		// through the standalone server's public macro protocol.
		const restore = await browserWorkspace.seedMacros();
		const settings = await context.newPage();
		await settings.addInitScript({ content: browserWorkspace.initScript });
		await settings.goto(`${browserWorkspace.origin}/server.html?auxiliary=settings&section=macros`, {
			timeout: 15_000,
		});
		// The shell can mount before the first library snapshot. Wait for the
		// seeded controls under the same startup budget as the workspace.
		const library = settings.locator('.settings-shell .macro-nav-item-button');
		await expect(library).toHaveCount(defaultMacros.length, { timeout: 15_000 });
		await expect(library.first()).toBeVisible();
		await use(settings);
		if (testInfo.status === 'passed') {
			await settings.close();
			await restore();
		}
	},
	mainWindow: async ({ browserWorkspace, page }, use, testInfo) => {
		await page.addInitScript({ content: browserWorkspace.initScript });
		// The first load shares the startup budget below: when every shard starts
		// at once, the page's own load can take longer than a later navigation.
		await page.goto(`${browserWorkspace.origin}/server.html`, { timeout: 15_000 });
		await expect(page.locator('.project-tabbar')).toBeVisible({ timeout: 15_000 });
		await expect(page.locator('.terminal-tab-content')).toHaveCount(1, { timeout: 15_000 });
		await use(page);
		if (testInfo.status !== 'passed') return;
		// Let the browser disconnect before changing the workspace it was using.
		await page.close();
		await browserWorkspace.reset();
	},
});

async function seedMacroLibrary(client: TerminayClient): Promise<() => Promise<void>> {
	const macros = new MacroClient(new TerminayClientFacade(client));
	const before = await macros.get({ signal: AbortSignal.timeout(5_000) });
	await macros.replace(defaultMacros, { categories: [], signal: AbortSignal.timeout(5_000) });
	return async () => {
		await macros.replace(before.macros, {
			categories: before.categories,
			signal: AbortSignal.timeout(5_000),
		});
	};
}

async function resetWorkspace(client: TerminayClient): Promise<void> {
	const workspace = new WorkspaceClient(client);
	const terminal = new TerminayTerminalClient(client);
	const options = { signal: AbortSignal.timeout(5_000) };
	const before = await workspace.snapshot(options) as unknown as WorkspaceState;
	for (const projectId of Object.keys(before.projects))
		await workspace.closeProject(projectId, options);
	for (const viewId of before.viewOrder.slice(1))
		await workspace.closeView(viewId, options);
	for (const { path } of before.recentProjectFolders)
		await workspace.forgetRecentProjectFolder(path, options);
	await workspace.createProject({
		projectId: 'default',
		viewId: before.viewOrder[0],
		name: 'Project',
	}, options);
	await terminal.create({ projectId: 'default' }, options);
	const ready = await workspace.snapshot(options) as unknown as WorkspaceState;
	const project = ready.projects.default;
	const panelId = project?.panelIds[0];
	if (
		ready.viewOrder.length !== 1 ||
		ready.recentProjectFolders.length !== 0 ||
		Object.keys(ready.projects).length !== 1 ||
		project?.rootOrigin !== 'server-default' ||
		Object.keys(ready.panels).length !== 1 ||
		panelId === undefined ||
		ready.panels[panelId]?.type !== 'terminal'
	)
		throw new Error('Browser workspace did not return to its initial project and terminal');
}

export { expect };
