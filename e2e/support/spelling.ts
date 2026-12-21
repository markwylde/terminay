import { mkdir, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ElectronApplication, Page, TestInfo } from '@playwright/test';

/**
 * A Chromium spelling dictionary (BDIC) of fourteen words, made with
 * `convert_dict`, so the suite spell checks without reaching Google's
 * dictionary host. It knows: anymore chat hello is it necessary noisy not
 * please the think this to world.
 */
const DICTIONARY = Buffer.from(
	[
	'QkRpYwIAAAAgAAAAZAAAAMjOMpviLrzXbhAKErV/E+IyAAAAOAAAADkAAABFAAAACgpBRiAwAAAA',
	'aXMAZXMAc3MAYwAAVFJZIGVzaWFucnRvbGNkdWdtcGhieWZ2a3d6eHEAAOhhAGMJaA9pFm4fcDp0',
	'QndbQABueW1vcmUAQABoYXQAQABlbGxvAOJzAHQCAAAAAOJlAG8KQABjZXNzYXJ5AOJpAHQFQABz',
	'eQAAAEAAbGVhc2UA4mgAbxLiZQBpAgAA4m4AcwRAAGsAAAAAAEAAb3JsZAA=',
	].join(''),
	'base64',
);

/** Serves the dictionary to the page's session and turns spell checking on. */
export async function useTestDictionary(
	electronApp: ElectronApplication,
	page: Page,
): Promise<() => Promise<void>> {
	const server = http.createServer((_request, response) => {
		response.writeHead(200, { 'Content-Type': 'application/octet-stream' });
		response.end(DICTIONARY);
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	const window = await electronApp.browserWindow(page);
	await window.evaluate((browserWindow, url) => {
		const { session } = browserWindow.webContents;
		session.setSpellCheckerDictionaryDownloadURL(url);
		session.setSpellCheckerLanguages([]);
		session.setSpellCheckerLanguages(['en-US']);
	}, `http://127.0.0.1:${port}/`);
	return () =>
		new Promise((resolve) => {
			server.close(() => resolve());
			server.closeAllConnections();
		});
}

type NativeMenuProbe = {
	flagged: string[];
	menus: Electron.Menu[];
	open: boolean;
	point: { x?: number; y?: number };
};

/** Records what Chromium flags under a right-click and the native menus the
 * app opens for it. The menus still open. */
export async function recordNativeMenus(
	electronApp: ElectronApplication,
	page: Page,
): Promise<void> {
	await electronApp.evaluate(({ Menu }) => {
		const probe: NativeMenuProbe = { flagged: [], menus: [], open: false, point: {} };
		(globalThis as unknown as { nativeMenuProbe: NativeMenuProbe }).nativeMenuProbe =
			probe;
		const popup = Menu.prototype.popup;
		Menu.prototype.popup = function (...args) {
			probe.menus.push(this);
			probe.open = true;
			this.once('menu-will-close', () => {
				if (probe.menus.at(-1) === this) probe.open = false;
			});
			probe.point = { x: args[0]?.x, y: args[0]?.y };
			return popup.apply(this, args);
		};
	});
	const window = await electronApp.browserWindow(page);
	await window.evaluate((browserWindow) => {
		// A real click activates its window, and a native menu closes at once on
		// one that is not. The container has no window manager to do it.
		browserWindow.focus();
		browserWindow.webContents.on('context-menu', (_event, params) => {
			(
				globalThis as unknown as { nativeMenuProbe: NativeMenuProbe }
			).nativeMenuProbe.flagged.push(params.misspelledWord);
		});
	});
}

/** The misspelled word under each right-click so far, or '' for none. */
export const flaggedWords = (electronApp: ElectronApplication) =>
	electronApp.evaluate(
		() =>
			(globalThis as unknown as { nativeMenuProbe: NativeMenuProbe })
				.nativeMenuProbe.flagged,
	);

/** The last native menu opened, top to bottom; `---` is a line. */
export const lastNativeMenu = (electronApp: ElectronApplication) =>
	electronApp.evaluate(() => {
		const menu = (
			globalThis as unknown as { nativeMenuProbe: NativeMenuProbe }
		).nativeMenuProbe.menus.at(-1);
		return (menu?.items ?? [])
			.filter((item) => item.visible)
			.map((item) =>
				item.type === 'separator'
					? '---'
					: `${item.label}${item.enabled ? '' : ' (off)'}`,
			);
	});

/** Whether the last native menu is still open. */
export const isNativeMenuOpen = (electronApp: ElectronApplication) =>
	electronApp.evaluate(
		() =>
			(globalThis as unknown as { nativeMenuProbe: NativeMenuProbe })
				.nativeMenuProbe.open,
	);

/** Where the last native menu was opened, from the page's top left. */
export const lastNativeMenuPoint = (electronApp: ElectronApplication) =>
	electronApp.evaluate(
		() =>
			(globalThis as unknown as { nativeMenuProbe: NativeMenuProbe })
				.nativeMenuProbe.point,
	);

/** Chooses an item of the last native menu, then closes and forgets it. */
export const chooseNativeMenuItem = (
	electronApp: ElectronApplication,
	label: string,
) =>
	electronApp.evaluate(({ BrowserWindow }, wanted) => {
		const { menus } = (
			globalThis as unknown as { nativeMenuProbe: NativeMenuProbe }
		).nativeMenuProbe;
		const menu = menus.pop();
		const item = menu?.items.find((candidate) => candidate.label === wanted);
		if (!menu || !item?.enabled)
			throw new Error(`No native menu item to choose: ${wanted}`);
		menu.closePopup();
		item.click(undefined, BrowserWindow.getFocusedWindow() ?? undefined);
	}, label);

/** Closes and forgets the open native menu. */
export const dismissNativeMenu = (electronApp: ElectronApplication) =>
	electronApp.evaluate(() => {
		(
			globalThis as unknown as { nativeMenuProbe: NativeMenuProbe }
		).nativeMenuProbe.menus
			.pop()
			?.closePopup();
	});

/** Native menus are not in the page, so this captures the whole display. */
export async function screenShot(
	electronApp: ElectronApplication,
	testInfo: TestInfo,
	name: string,
): Promise<void> {
	// A native menu gives no sign that it has painted.
	await new Promise((resolve) => setTimeout(resolve, 1_000));
	const png = await electronApp.evaluate(async ({ desktopCapturer, screen }) => {
		const { size } = screen.getPrimaryDisplay();
		const [source] = await desktopCapturer.getSources({
			types: ['screen'],
			thumbnailSize: size,
		});
		return source?.thumbnail.toPNG().toString('base64') ?? '';
	});
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await mkdir(testInfo.outputPath('screenshots'), { recursive: true });
	await writeFile(path, Buffer.from(png, 'base64'));
	await testInfo.attach(name, { path, contentType: 'image/png' });
}
