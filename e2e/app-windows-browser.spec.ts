import { reviewImage as shot } from './support/review-images';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Browser, FrameLocator, Locator, Page } from '@playwright/test';
import { expect} from '@playwright/test';
import { test } from './support/isolated-test';
import { build } from 'esbuild';
import {
	APP_VIEW_PROXY_CONTENT_SECURITY_POLICY,
	DEFAULT_UI_BUNDLE_CONTENT_SECURITY_POLICY,
} from '../packages/ui-bundle/src/index';
import {
	advanceRendererClock,
	afterRendererTasks,
	holdRendererClock,
	installRendererClock,
	releaseRendererClock,
} from './support/renderer-clock';

/**
 * The app-window layer in a browser host (terminal-app-windows).
 *
 * The real window host runs in a plain browser page served over HTTP with the
 * exact workspace content security policy, and the sandbox proxy is served
 * with the exact headers a Terminay Server gives it. A stand-in for the
 * server's window store lets the page be the client that controls the
 * terminal, a client that only observes it, or a host with no proxy.
 */

test.describe.configure({ mode: 'default' });

let server: Server;
let origin: string;
let directory: string;

const PAGE_CSS = `
html, body { margin: 0; background: #0f1114; color: #e6e6e6; font: 13px system-ui; }
#tabs { height: 28px; padding: 4px 8px; }
.terminal-panel { position: relative; display: flex; flex-direction: column; background: #111316; color: #e6e6e6; }
.terminal-panel-root { flex: 1; min-height: 0; padding: 8px; }
`;

test.beforeAll(async () => {
	directory = await mkdtemp(path.join(os.tmpdir(), 'terminay-app-windows-harness-'));
	await build({
		bundle: true,
		entryPoints: ['e2e/fixtures/app-windows-harness-main.tsx'],
		outfile: path.join(directory, 'harness.js'),
		format: 'esm',
		platform: 'browser',
		jsx: 'automatic',
		define: { 'process.env.NODE_ENV': '"production"' },
		logLevel: 'silent',
	});
	const [script, styles, proxy] = await Promise.all([
		readFile(path.join(directory, 'harness.js')),
		readFile(path.join(directory, 'harness.css')),
		readFile('public/app-view.html'),
	]);
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App windows harness</title><link rel="stylesheet" href="/page.css"><link rel="stylesheet" href="/harness.css"></head><body><div id="root"></div><script type="module" src="/harness.js"></script></body></html>`;
	const workspace = { 'content-security-policy': DEFAULT_UI_BUNDLE_CONTENT_SECURITY_POLICY };
	server = createServer((request, response) => {
		const url = new URL(request.url ?? '/', 'http://harness');
		const send = (type: string, body: string | Buffer, headers: Record<string, string> = workspace) => {
			response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', ...headers });
			response.end(body);
		};
		// `/` is a host that serves the proxy; `/no-proxy/` is one that does not.
		if (url.pathname === '/' || url.pathname === '/no-proxy/') return send('text/html; charset=utf-8', html);
		if (url.pathname === '/harness.js') return send('text/javascript; charset=utf-8', script);
		if (url.pathname === '/harness.css') return send('text/css; charset=utf-8', styles);
		if (url.pathname === '/page.css') return send('text/css; charset=utf-8', PAGE_CSS);
		if (url.pathname === '/app-view.html')
			return send('text/html; charset=utf-8', proxy, {
				'content-security-policy': APP_VIEW_PROXY_CONTENT_SECURITY_POLICY,
				'x-content-type-options': 'nosniff',
			});
		response.writeHead(404, workspace);
		response.end('not found');
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
	await new Promise((resolve) => server.close(resolve));
	await rm(directory, { recursive: true, force: true });
});

type Spec = { title: string; html: string; data?: unknown; kind?: 'agent' | 'mcp-app'; toolInput?: unknown; toolResult?: unknown; csp?: unknown; broken?: boolean };
type HarnessWindow = Window & {
	harness: {
		calls: unknown[][];
		addWindow(spec: Spec): string;
		replaceWindow(id: string, html: string): void;
		setController(value: boolean): void;
		setPaneSize(width: number, height: number): void;
		setBottomBar(height: number): void;
		setUploadHeld(value: boolean): void;
		setContentPace(pace: { partMs: number; heldAfter?: number } | undefined): void;
		windows(): { id: string; title: string; state: string }[];
	};
};

const PROBE = `<pre id="report">running</pre><input id="note" value=""><button id="send">Send</button>
<script>
(async () => {
	const report = { origin: self.origin };
	try { report.parent = String(parent.parent.document.title); } catch { report.parent = 'denied'; }
	try { report.storage = typeof localStorage.length; } catch { report.storage = 'denied'; }
	try { top.location = 'https://example.com/'; report.top = 'allowed'; } catch { report.top = 'denied'; }
	report.popup = window.open('https://example.com/') === null ? 'blocked' : 'opened';
	document.getElementById('report').textContent = JSON.stringify(report);
	document.getElementById('send').onclick = () => window.terminay.sendMessage('from the view');
})();
</script>`;

const APP_VIEW = `<!doctype html><html><body><pre id="out">waiting</pre><script>
const seen = {}; let id = 0; const pending = new Map();
const request = (method, params) => new Promise((resolve) => { const key = ++id; pending.set(key, resolve); parent.postMessage({ jsonrpc: '2.0', id: key, method, params }, '*'); });
addEventListener('message', (event) => {
	const m = event.data; if (!m || m.jsonrpc !== '2.0') return;
	if (m.method === 'ui/notifications/tool-input') seen.input = m.params.arguments;
	if (m.method === 'ui/notifications/tool-result') seen.result = m.params;
	if (m.method === 'ui/notifications/host-context-changed') seen.platform = m.params.platform;
	if (m.method === undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
	document.getElementById('out').textContent = JSON.stringify(seen);
});
(async () => {
	const init = await request('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'x', version: '1' }, appCapabilities: {} });
	seen.displayMode = init.result.hostContext.displayMode;
	seen.platform = init.result.hostContext.platform;
	parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*');
	parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { width: 300, height: 90 } }, '*');
	const polled = await request('tools/call', { name: 'poll', arguments: {} });
	seen.polled = polled.result.structuredContent;
	const violations = [];
	addEventListener('securitypolicyviolation', (event) => violations.push(event.blockedURI));
	for (const url of ['https://api.example/a', 'https://undeclared.example/b']) { try { await fetch(url, { mode: 'no-cors' }); } catch {} }
	await new Promise((resolve) => setTimeout(resolve, 50));
	const blocked = (host) => violations.some((uri) => uri.includes(host)) ? 'blocked' : 'allowed';
	seen.csp = { declared: blocked('api.example'), undeclared: blocked('undeclared.example') };
	document.getElementById('out').textContent = JSON.stringify(seen);
})();
</script></body></html>`;

/** How long a mirror waits for a snapshot it asked for before it asks again. */
const MIRROR_SNAPSHOT_WAIT_MS = 5_000;

const card = (page: Page, title: string): Locator =>
	page.locator('.app-window', { has: page.locator('.app-window__title', { hasText: title }) });
const view = (locator: Locator): FrameLocator =>
	locator.frameLocator('.app-window__frame').frameLocator('iframe');
const add = (page: Page, spec: Spec) => page.evaluate((value) => (window as unknown as HarnessWindow).harness.addWindow(value), spec);
const calls = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).harness.calls);
const named = async (page: Page, name: string) => (await calls(page)).filter((call) => call[0] === name);

async function box(locator: Locator) {
	const value = await locator.boundingBox();
	if (value === null) throw new Error('no box');
	return value;
}

async function settled(locator: Locator): Promise<void> {
	let previous = '';
	await expect
		.poll(async () => {
			const value = await box(locator);
			const current = [value.x, value.y, value.width, value.height].map(Math.round).join(',');
			const same = current === previous;
			previous = current;
			return same;
		}, { intervals: [120] })
		.toBe(true);
}

async function open(page: Page, pathname = '/'): Promise<void> {
	await page.goto(`${origin}${pathname}`);
	await expect(page.locator('#pane')).toBeVisible();
}

test('in a browser under the workspace policy, a view runs isolated and the window behaves as on Desktop', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Probe', html: PROBE });
	const probe = card(page, 'Probe');
	await expect(probe).toHaveAttribute('data-placement', 'window');
	// The view ran its inline script, which the workspace policy forbids to a
	// frame the workspace creates directly, and it can reach nothing.
	const report = view(probe).locator('#report');
	await expect(report).toContainText('"popup"');
	expect(JSON.parse((await report.textContent()) ?? '{}')).toEqual({
		origin: 'null',
		parent: 'denied',
		storage: 'denied',
		top: 'denied',
		popup: 'blocked',
	});
	expect(page.url()).toBe(`${origin}/`);
	// The proxy document itself is opaque too.
	expect(await probe.frameLocator('.app-window__frame').locator('body').evaluate(() => self.origin)).toBe('null');

	// Bottom-left, 440 wide, content height, no rail while it is open.
	await settled(probe);
	const pane = await box(page.locator('#pane'));
	const opened = await box(probe);
	expect(Math.round(opened.x - pane.x)).toBe(12);
	expect(Math.round(opened.width)).toBe(440);
	expect(Math.round(pane.y + pane.height - (opened.y + opened.height))).toBe(12);
	const terminalBefore = await box(page.locator('#terminal'));
	await expect(page.getByRole('img', { name: '1 app window' })).toBeVisible();

	// Minimised: a tab on the edge, and the terminal ends above the rail.
	await probe.getByRole('button', { name: 'Minimise window' }).click();
	await expect(probe).toHaveAttribute('data-placement', 'tab');
	await settled(probe);
	const tab = await box(probe);
	expect(Math.round(tab.y + tab.height)).toBe(Math.round(pane.y + pane.height));
	await expect.poll(async () => Math.round(terminalBefore.height - (await box(page.locator('#terminal'))).height)).toBe(33);
	expect(await named(page, 'focusTerminal')).toHaveLength(1);

	// The tab can be opened from the keyboard.
	await probe.locator('.app-window__header').focus();
	await page.keyboard.press('Enter');
	await expect(probe).toHaveAttribute('data-placement', 'window');
	await expect.poll(async () => Math.round((await box(page.locator('#terminal'))).height)).toBe(Math.round(terminalBefore.height));

	// A message goes to the server and the window gets out of the way.
	await settled(probe);
	await view(probe).locator('#send').click();
	await expect.poll(async () => named(page, 'sendMessage')).toEqual([['sendMessage', 'win_1', 'from the view']]);
	await expect(probe).toHaveAttribute('data-placement', 'tab');
});

test('an MCP App view gets its input and result, reaches its server, and obeys its declared policy', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, {
		title: 'Draw',
		kind: 'mcp-app',
		html: APP_VIEW,
		toolInput: { shape: 'circle' },
		toolResult: { content: [{ type: 'text', text: 'drawn' }], structuredContent: { shapes: 1 } },
		csp: { connectDomains: ['https://api.example'] },
	});
	const draw = card(page, 'Draw');
	await expect(draw.locator('.app-window__source')).toHaveText('diagrams · draw');
	const out = view(draw).locator('#out');
	await expect(out).toContainText('"csp"');
	expect(JSON.parse((await out.textContent()) ?? '{}')).toEqual({
		displayMode: 'pip',
		platform: 'desktop',
		input: { shape: 'circle' },
		result: { content: [{ type: 'text', text: 'drawn' }], structuredContent: { shapes: 1 } },
		polled: { polled: true },
		csp: { declared: 'allowed', undeclared: 'blocked' },
	});
	expect(await named(page, 'viewRequest')).toEqual([['viewRequest', 'win_1', 'tools/call', { name: 'poll', arguments: {} }]]);
	// The view said it is 90 tall; the window is that plus its title bar.
	await settled(draw);
	expect(Math.round((await box(draw)).height)).toBe(32 + 90);

	// Filling the pane tells the view its display mode changed.
	await draw.getByRole('button', { name: 'Fill the pane' }).click();
	await expect(draw).toHaveAttribute('data-placement', 'fullscreen');
	await draw.getByRole('button', { name: 'Restore window size' }).click();
	await expect(draw).toHaveAttribute('data-placement', 'window');
});

// @covers terminal-app-windows: The view runs on the client that holds control
test('only the client that controls the terminal runs a view; control moving moves the view', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Probe', html: PROBE });
	const probe = card(page, 'Probe');
	await expect(view(probe).locator('#report')).toContainText('"origin"');
	await view(probe).locator('#note').fill('typed here');
	expect(await named(page, 'content')).toHaveLength(1);

	// Another device takes control: this client stops running the view.
	await page.evaluate(() => (window as unknown as HarnessWindow).harness.setController(false));
	await expect(probe.locator('.app-window__frame')).toHaveCount(0);
	await expect(probe).toContainText('This window runs on the device controlling the terminal.');
	// The window itself is unchanged: still listed, still open, still badged.
	expect(await page.evaluate(() => (window as unknown as HarnessWindow).harness.windows())).toEqual([{ id: 'win_1', title: 'Probe', state: 'open' }]);
	await expect(page.getByRole('img', { name: '1 app window' })).toBeVisible();
	// Minimising and restoring still work for an observer; no view runs.
	await probe.getByRole('button', { name: 'Minimise window' }).click();
	await expect(probe).toHaveAttribute('data-placement', 'tab');
	await probe.locator('.app-window__header').click();
	await expect(probe).toHaveAttribute('data-placement', 'window');
	await expect(probe.locator('.app-window__frame')).toHaveCount(0);
	expect(await named(page, 'sendMessage')).toHaveLength(0);

	// The observer is offered the terminal's ordinary takeover.
	await probe.getByRole('button', { name: 'Take control' }).click();
	expect(await named(page, 'takeControl')).toHaveLength(1);
	// Now in control, it starts the view afresh from the server's record:
	// same content, and nothing of the state the old view held.
	await expect(view(probe).locator('#report')).toContainText('"origin"');
	await expect(view(probe).locator('#note')).toHaveValue('');
	expect(await named(page, 'content')).toHaveLength(2);
});

test('an agent replacing its document gets a new view in the same window', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const id = await add(page, { title: 'Doc', html: '<p id="v">first</p>' });
	const doc = card(page, 'Doc');
	await expect(view(doc).locator('#v')).toHaveText('first');
	await page.evaluate((windowId) => (window as unknown as HarnessWindow).harness.replaceWindow(windowId, '<p id="v">second</p>'), id);
	await expect(view(doc).locator('#v')).toHaveText('second');
	await expect(page.locator('.app-window')).toHaveCount(1);
});

test('a host that cannot frame the proxy reports app windows unavailable and runs nothing', async ({ page }) => {
	test.setTimeout(240_000);
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page, '/no-proxy/');
	await add(page, { title: 'Probe', html: PROBE });
	const probe = card(page, 'Probe');
	await expect(probe).toContainText('App windows cannot be shown on this connection.', { timeout: 60_000 });
	await expect(probe.locator('.app-window__frame')).toHaveCount(0);
	expect(await named(page, 'content')).toHaveLength(0);
});

// @covers terminal-app-windows: A floating window is moved and resized by the user
test('a floating window is dragged by its title bar and resized by its edges, inside its pane', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Form', html: '<h1>Form</h1><p>One</p><p>Two</p>' });
	const form = card(page, 'Form');
	await expect(form).toHaveAttribute('data-placement', 'window');
	await settled(form);
	const pane = await box(page.locator('#pane'));
	const start = await box(form);
	const header = form.locator('.app-window__header');
	const drag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 4 });
		await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 4 });
		await page.mouse.up();
		await settled(form);
	};
	const grip = async () => {
		const title = await box(header);
		return { x: title.x + 150, y: title.y + title.height / 2 };
	};
	const relative = async () => {
		const now = await box(form);
		return { x: Math.round(now.x - pane.x), y: Math.round(now.y - pane.y), width: Math.round(now.width), height: Math.round(now.height) };
	};

	// Dragged by the title bar, it goes where it is put and keeps its size.
	await drag(await grip(), { x: 200, y: -150 });
	expect(await relative()).toEqual({
		x: 212,
		y: Math.round(start.y - pane.y) - 150,
		width: 440,
		height: Math.round(start.height),
	});

	// Its body may leave the pane, where it is cut off; its title bar may not.
	await drag(await grip(), { x: 2000, y: 2000 });
	const low = await relative();
	expect([low.x, low.y]).toEqual([Math.round(pane.width) - 160, Math.round(pane.height) - 32]);
	const outside = await page.evaluate(
		([x, y]) => document.elementFromPoint(x, y)?.closest('.app-window') !== null,
		[pane.x + pane.width + 40, pane.y + pane.height - 16],
	);
	expect(outside).toBe(false);
	await drag(await grip(), { x: -3000, y: -3000 });
	expect([(await relative()).x, (await relative()).y]).toEqual([0, 0]);

	// Resized from a corner and from an edge, the view is told its new size.
	await drag(await grip(), { x: 100, y: 100 });
	const before = await box(form);
	await drag({ x: before.x + before.width - 5, y: before.y + before.height - 5 }, { x: 160, y: 120 });
	expect(await relative()).toEqual({ x: 100, y: 100, width: 600, height: Math.round(before.height) + 120 });
	const wide = await box(form);
	await drag({ x: wide.x + 2, y: wide.y + wide.height / 2 }, { x: -50, y: 0 });
	expect(await relative()).toEqual({ x: 50, y: 100, width: 650, height: Math.round(wide.height) });
	await expect
		.poll(async () => view(form).locator('body').evaluate(() => [innerWidth, innerHeight]))
		.toEqual([650, Math.round(wide.height) - 32]);
	// It cannot be made smaller than its minimum.
	const sized = await box(form);
	await drag({ x: sized.x + sized.width - 5, y: sized.y + sized.height - 5 }, { x: -2000, y: -2000 });
	expect(await relative()).toEqual({ x: 50, y: 100, width: 220, height: 112 });

	// Minimised and opened again, it is where it was left, at the size it was given.
	await form.getByRole('button', { name: 'Minimise window' }).click();
	await expect(form).toHaveAttribute('data-placement', 'tab');
	await settled(form);
	await header.click();
	await expect(form).toHaveAttribute('data-placement', 'window');
	await settled(form);
	expect(await relative()).toEqual({ x: 50, y: 100, width: 220, height: 112 });

	// A tab has its own close control, which closes the window without opening it.
	await form.getByRole('button', { name: 'Minimise window' }).click();
	await expect(form).toHaveAttribute('data-placement', 'tab');
	await form.getByRole('button', { name: 'Close Form' }).click();
	await expect(page.locator('.app-window')).toHaveCount(0);
	expect(await named(page, 'close')).toHaveLength(1);
	expect((await named(page, 'setState')).filter((call) => call[2] === 'open')).toHaveLength(1);
});

function mobile(browser: Browser) {
	return browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 740 } });
}

test('on a touch phone the window is a sheet, and its tab is dragged by touch along the edge only', async ({ browser }) => {
	const context = await mobile(browser);
	const page = await context.newPage();
	try {
		await open(page);
		await page.evaluate(() => (window as unknown as HarnessWindow).harness.setPaneSize(390, 640));
		await add(page, { title: 'Draw', kind: 'mcp-app', html: APP_VIEW, toolInput: {}, toolResult: { content: [] } });
		const sheet = card(page, 'Draw');
		await expect(sheet).toHaveAttribute('data-placement', 'sheet');
		await expect(view(sheet).locator('#out')).toContainText('"platform":"mobile"');
		await settled(sheet);
		const pane = await box(page.locator('#pane'));
		const opened = await box(sheet);
		expect([Math.round(opened.x), Math.round(opened.width)]).toEqual([Math.round(pane.x), 390]);
		expect(Math.round(opened.y + opened.height)).toBe(Math.round(pane.y + pane.height));
		// Touch-sized controls.
		const minimise = sheet.getByRole('button', { name: 'Minimise window' });
		expect((await box(minimise)).height).toBeGreaterThanOrEqual(30);
		await minimise.tap();
		await expect(sheet).toHaveAttribute('data-placement', 'tab');
		await settled(sheet);
		const tab = await box(sheet);
		expect(Math.round(tab.height)).toBe(34);

		// A touch drag: sideways it follows the finger, vertically it does not.
		const header = sheet.locator('.app-window__header');
		const start = { x: tab.x + tab.width / 2, y: tab.y + tab.height / 2 };
		const touch = (type: string, x: number, y: number) =>
			header.dispatchEvent(type, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true });
		await touch('pointerdown', start.x, start.y);
		for (let step = 1; step <= 6; step += 1) await touch('pointermove', start.x + step * 25, start.y - step * 40);
		await touch('pointerup', start.x + 150, start.y - 240);
		await settled(sheet);
		const moved = await box(sheet);
		expect(moved.x).toBeGreaterThan(tab.x + 100);
		expect(Math.round(moved.y)).toBe(Math.round(tab.y));
		await expect(sheet).toHaveAttribute('data-placement', 'tab');
		// A tap on the tab opens it again, though its close control is a finger's width away.
		await header.tap();
		await expect(sheet).toHaveAttribute('data-placement', 'sheet');
		// A tap on the close control itself closes the window from its tab.
		await sheet.getByRole('button', { name: 'Minimise window' }).tap();
		await expect(sheet).toHaveAttribute('data-placement', 'tab');
		await settled(sheet);
		await sheet.getByRole('button', { name: 'Close Draw' }).tap();
		await expect(page.locator('.app-window')).toHaveCount(0);
	} finally {
		await context.close();
	}
});

test('on a phone a window and its tab sit above the keyboard command bar, are opaque, and leave the keyboard alone', async ({ browser }) => {
	const context = await mobile(browser);
	const page = await context.newPage();
	try {
		// The harness states no appearance, so it follows the system: dark here,
		// for the dark palette's terminal ground below.
		await page.emulateMedia({ colorScheme: 'dark' });
		await open(page);
		await page.evaluate(() => {
			(window as unknown as HarnessWindow).harness.setPaneSize(390, 640);
			// A theme whose terminal background is translucent.
			(document.getElementById('pane') as HTMLElement).style.background = 'rgb(20 30 10 / 0.4)';
		});
		await add(page, { title: 'Hello World', html: '<h1>Hello, World!</h1>' });
		const sheet = card(page, 'Hello World');
		await expect(sheet).toHaveAttribute('data-placement', 'sheet');
		await settled(sheet);
		const pane = await box(page.locator('#pane'));

		// The keyboard comes up for the terminal: its command bar is a row under the rail.
		await page.evaluate(() => (window as unknown as HarnessWindow).harness.setBottomBar(84));
		const bar = page.locator('#bottom-bar');
		const barTop = Math.round((await box(bar)).y);
		expect(barTop).toBe(Math.round(pane.y + pane.height - 84));
		await expect.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height)).toBe(barTop);

		// Nothing behind the window shows through it: its base is the dark
		// palette's opaque terminal ground (--tds-terminal).
		expect(await sheet.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(15, 19, 24)');

		// Minimised, the tab is in the rail, above the command bar, and no control took the focus.
		await sheet.getByRole('button', { name: 'Minimise window' }).tap();
		await expect(sheet).toHaveAttribute('data-placement', 'tab');
		await settled(sheet);
		const rail = await box(page.locator('.terminal-app-window-rail'));
		const tab = await box(sheet);
		expect(Math.round(tab.y + tab.height)).toBe(barTop);
		expect(Math.round(tab.y)).toBeGreaterThanOrEqual(Math.round(rail.y));
		expect(await sheet.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(15, 19, 24)');
		expect(await named(page, 'focusTerminal')).toHaveLength(0);

		// Filling the pane stops at the command bar too.
		await sheet.locator('.app-window__header').tap();
		await expect(sheet).toHaveAttribute('data-placement', 'sheet');
		await sheet.getByRole('button', { name: 'Fill the pane' }).tap();
		await expect(sheet).toHaveAttribute('data-placement', 'fullscreen');
		await expect.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height)).toBe(barTop);

		// The keyboard goes away: the window takes the pane's own bottom edge again.
		await page.evaluate(() => (window as unknown as HarnessWindow).harness.setBottomBar(0));
		await expect
			.poll(async () => Math.round((await box(sheet)).y + (await box(sheet)).height))
			.toBe(Math.round(pane.y + pane.height));
	} finally {
		await context.close();
	}
});

// @covers terminal-app-windows: Sandboxed view isolation
test('the proxy opened on its own, outside the workspace, is an opaque origin with nothing to reach', async ({ page }) => {
	await page.goto(`${origin}/app-view.html`);
	expect(await page.evaluate(() => self.origin)).toBe('null');
	expect(
		await page.evaluate(() => {
			try {
				return typeof localStorage.length;
			} catch {
				return 'denied';
			}
		}),
	).toBe('denied');
});

// --- the view mirror (ADR-0039): two clients of one terminal ---

const MIRRORED = `<style>.added { color: rgb(10, 200, 30); }</style>
<h1 id="title">Deploy</h1>
<input id="name" value="">
<input id="secret" type="password" value="">
<input id="agree" type="checkbox">
<select id="region"><option value="us">US</option><option value="eu">EU</option></select>
<textarea></textarea>
<output id="echo"></output>
<button id="add">Add</button>
<button id="send">Send</button>
<ul id="list"></ul>
<script>
	document.getElementById('add').onclick = () => {
		const item = document.createElement('li');
		item.className = 'added';
		item.textContent = 'item ' + (document.querySelectorAll('li').length + 1);
		document.getElementById('list').append(item);
	};
	document.getElementById('send').onclick = () => window.terminay.sendMessage('from the view');
	document.getElementById('name').addEventListener('input', (event) => {
		document.getElementById('echo').textContent = event.target.value;
	});
	window.flood =(bytes) => {
		const node = document.createElement('p');
		node.id = 'flood';
		node.style.cssText = 'height:0;overflow:hidden;margin:0';
		node.textContent = 'x'.repeat(bytes);
		document.body.append(node);
	};
</script>`;

type MirrorLogEntry = { direction: string; kind: string; epoch: number; seq: number };
const mirrorOf = (locator: Locator): FrameLocator =>
	locator.frameLocator('.app-window__mirror-frame').frameLocator('iframe');
const mirrorLog = (page: Page): Promise<MirrorLogEntry[]> =>
	page.evaluate(
		() => (window as unknown as { harness: { mirrorLog: MirrorLogEntry[] } }).harness.mirrorLog,
	);

async function twoClients(browser: Browser, observerViewport = { width: 1100, height: 760 }) {
	const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
	const controller = await context.newPage();
	await open(controller, '/?mirror');
	const join = async (): Promise<Page> => {
		const observer = await context.newPage();
		await observer.setViewportSize(observerViewport);
		await open(observer, '/?mirror&role=observer');
		return observer;
	};
	return { context, controller, join };
}

// @covers terminal-app-windows: A mirror is read-only
// @covers terminal-app-windows: Observers see a live mirror of a view
// @covers terminal-app-windows: A mirror reads a window's policy without its document
test('an observer sees the controlling client’s view live, read-only, and only while it watches', async ({ browser }) => {
	const { context, controller, join } = await twoClients(browser);
	try {
		const id = await add(controller, { title: 'Deploy', html: MIRRORED });
		const running = card(controller, 'Deploy');
		await expect(view(running).locator('#title')).toHaveText('Deploy');
		// State the view reaches before anyone else is attached.
		await view(running).locator('#name').fill('typed before anyone watched');
		await view(running).locator('#add').click();
		// Nobody is watching, so nothing was recorded.
		expect(await mirrorLog(controller)).toEqual([]);

		// A second client attaches and sees the view as it is now.
		const observer = await join();
		const mirrored = card(observer, 'Deploy');
		await expect(mirrored.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live');
		const replica = mirrorOf(mirrored);
		await expect(replica.locator('#title')).toHaveText('Deploy');
		await expect(replica.locator('#name')).toHaveValue('typed before anyone watched');
		await expect(replica.locator('#list li')).toHaveText(['item 1']);
		// The observer runs no view of its own, and says what it is showing.
		await expect(mirrored.locator('.app-window__frame')).toHaveCount(0);
		await expect(mirrored.locator('.app-window__mirror-bar')).toContainText('Mirror, view only');
		// The mirror read the view's policy, never its document.
		expect(await named(observer, 'policy')).toEqual([['policy', id]]);
		expect(await named(observer, 'content')).toHaveLength(0);
		expect((await mirrorLog(controller))[0]).toMatchObject({ direction: 'out', kind: 'snapshot', seq: 0 });

		// What the person in control does appears without the observer doing anything.
		await view(running).locator('#name').fill('typed live');
		await view(running).locator('#add').click();
		await expect(replica.locator('#name')).toHaveValue('typed live');
		await expect(replica.locator('#list li')).toHaveText(['item 1', 'item 2']);
		expect(await replica.locator('#list li').first().evaluate((node) => getComputedStyle(node).color)).toBe('rgb(10, 200, 30)');
		// A password is masked before it leaves the controlling client.
		await view(running).locator('#secret').fill('hunter2');
		await expect(replica.locator('#secret')).toHaveValue('*******');

		// The mirror is the same size as the view, and takes no input.
		await settled(running);
		await settled(mirrored);
		expect(Math.round((await box(mirrored)).width)).toBe(Math.round((await box(running)).width));
		const stage = await box(mirrored.locator('.app-window__mirror-stage'));
		await observer.mouse.click(stage.x + 60, stage.y + 30);
		await observer.mouse.click(stage.x + 40, stage.y + stage.height / 2);
		await observer.keyboard.type('typed at the mirror');
		// Whatever the observer's page did with those keys it has done.
		await afterRendererTasks(observer);
		await expect(view(running).locator('#name')).toHaveValue('typed live');
		await expect(view(running).locator('#list li')).toHaveCount(2);
		expect(await named(observer, 'sendMessage')).toHaveLength(0);
		expect(await named(controller, 'sendMessage')).toHaveLength(0);
		expect((await mirrorLog(observer)).every((entry) => entry.direction === 'in')).toBe(true);

		// The agent replaces the document: the mirror follows.
		await controller.evaluate((windowId) => (window as unknown as HarnessWindow).harness.replaceWindow(windowId, '<p id="v">second version</p>'), id);
		await expect(view(running).locator('#v')).toHaveText('second version');

		await expect(replica.locator('#v')).toHaveText('second version');
		await expect(replica.locator('#title')).toHaveCount(0);

		// Minimised, the observer shows a tab and stops watching; the recording stops with it.
		// The new document resizes the window, which moves the button.
		await settled(running);
		await settled(mirrored);
		await mirrored.getByRole('button', { name: 'Minimise window' }).click();
		await expect(mirrored).toHaveAttribute('data-placement', 'tab');
		await expect(running).toHaveAttribute('data-placement', 'tab');
		await expect.poll(async () => (await named(observer, 'unwatchMirror')).length).toBe(1);
		// The observer's calls are made in order: had the keys typed at the
		// mirror been sent on, that call would be ahead of this one.
		expect(await named(observer, 'sendMessage')).toHaveLength(0);
		const sent = (await mirrorLog(controller)).length;
		await running.locator('.app-window__header').click();
		await expect(running).toHaveAttribute('data-placement', 'window');
		// Reopened on both, the observer watches again and is in step again.
		await expect(mirrored.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live');
		await expect(mirrorOf(mirrored).locator('#v')).toHaveText('second version');
		expect((await mirrorLog(controller)).length).toBeGreaterThan(sent);
	} finally {
		await context.close();
	}
});

test('taking control from an observer swaps who runs the view and who mirrors it', async ({ browser }) => {
	const { context, controller, join } = await twoClients(browser);
	try {
		await add(controller, { title: 'Deploy', html: MIRRORED });
		const first = card(controller, 'Deploy');
		await view(first).locator('#name').fill('half-filled form');
		const observer = await join();
		const second = card(observer, 'Deploy');
		await expect(mirrorOf(second).locator('#name')).toHaveValue('half-filled form');

		// More of what a person does in a view: a box ticked, a choice made, text in a field with no id.
		await view(first).locator('#agree').check();
		await view(first).locator('#region').selectOption('eu');
		await view(first).locator('textarea').fill('two\nlines');
		await view(first).locator('#secret').fill('hunter2');
		await expect(mirrorOf(second).locator('textarea')).toHaveValue('two\nlines');

		// The prompt says what taking control does to the window.
		await expect(second.locator('.app-window__mirror-bar')).toContainText('Taking control keeps what is filled in');
		await second.getByRole('button', { name: 'Take control' }).click();

		// The former observer runs the view, and what was filled in came with it.
		await expect(view(second).locator('#title')).toHaveText('Deploy');
		await expect(view(second).locator('#name')).toHaveValue('half-filled form');
		await expect(view(second).locator('#agree')).toBeChecked();
		await expect(view(second).locator('#region')).toHaveValue('eu');
		await expect(view(second).locator('textarea')).toHaveValue('two\nlines');
		// The page was told, as it is when a person types.
		await expect(view(second).locator('#echo')).toHaveText('half-filled form');
		// A password never reached the mirror, so there was none to carry.
		await expect(view(second).locator('#secret')).toHaveValue('');
		await expect(second.locator('.app-window__mirror')).toHaveCount(0);
		// The former controller stops running it and mirrors the new one.
		await expect(first.locator('.app-window__frame')).toHaveCount(0);
		await expect(first.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live');
		await view(second).locator('#name').fill('typed on the new controller');
		await expect(mirrorOf(first).locator('#name')).toHaveValue('typed on the new controller');
		// Only the client in control publishes.
		const after = (await mirrorLog(controller)).length;
		await view(second).locator('#add').click();
		await expect(mirrorOf(first).locator('#list li')).toHaveCount(1);
		expect((await mirrorLog(controller)).slice(after).every((entry) => entry.direction === 'in')).toBe(true);
	} finally {
		await context.close();
	}
});

// @covers terminal-app-windows: A mirror fits the observer's window
test('a mirror is scaled to fit a phone, a large view is streamed whole, and a connection that cannot keep up says so', async ({ browser }) => {
	const { context, controller, join } = await twoClients(browser, { width: 390, height: 740 });
	try {
		await add(controller, { title: 'Deploy', html: MIRRORED });
		const running = card(controller, 'Deploy');
		await expect(view(running).locator('#title')).toHaveText('Deploy');
		const phone = await join();
		await phone.evaluate(() => (window as unknown as HarnessWindow).harness.setPaneSize(390, 640));
		const sheet = card(phone, 'Deploy');
		await expect(sheet).toHaveAttribute('data-placement', 'sheet');
		await expect(sheet.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live');
		await expect(mirrorOf(sheet).locator('#title')).toHaveText('Deploy');

		// The whole width of the 440-wide view fits the 390-wide sheet.
		await settled(sheet);
		const frame = sheet.locator('.app-window__mirror-frame');
		const drawn = await box(frame);
		expect(Math.round(drawn.width)).toBe(390);
		expect(await frame.evaluate((node) => (node as HTMLElement).offsetWidth)).toBe(440);
		const stage = await box(sheet.locator('.app-window__mirror-stage'));
		expect(Math.round(drawn.height)).toBeLessThanOrEqual(Math.round(stage.height) + 1);
		expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

		// A view far larger than one message carries is streamed in parts and mirrored whole.
		const flood = (bytes: number) =>
			view(running).locator('body').evaluate((_body, size) => (window as unknown as { flood(bytes: number): void }).flood(size), bytes);
		await flood(2 * 1024 * 1024);
		const replica = mirrorOf(sheet);
		await expect(replica.locator('#flood')).toHaveCount(1, { timeout: 60_000 });
		expect(await replica.locator('#flood').evaluate((node) => node.textContent?.length)).toBe(2 * 1024 * 1024);
		await expect(sheet.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live');
		expect((await mirrorLog(controller)).some((entry) => entry.kind === 'unavailable')).toBe(false);

		// A connection that keeps losing part of each snapshot asks a few times, then says so and stops.
		// How long it waits for a snapshot before asking again is the phone's
		// time, and the test's clock is on it from here.
		await installRendererClock(phone);
		await phone.evaluate(() => (window as unknown as { harness: { setLossy(value: boolean): void } }).harness.setLossy(true));
		await flood(400 * 1024);
		await expect(sheet.locator('.app-window__mirror')).toHaveAttribute('data-status', 'unavailable', { timeout: 60_000 });
		await expect(sheet.locator('.app-window__mirror-status')).toContainText('cannot be mirrored right now');
		await expect(sheet.getByRole('button', { name: 'Take control' })).toBeVisible();
		expect(await named(phone, 'resyncMirror')).toHaveLength(4);
		// The view is unaffected where it runs.
		await view(running).locator('#add').click();
		await expect(view(running).locator('#list li')).toHaveCount(1);
		// It does not keep asking, however long it waits.
		await holdRendererClock(phone);
		await advanceRendererClock(phone, 3 * MIRROR_SNAPSHOT_WAIT_MS);
		await releaseRendererClock(phone);
		expect(await named(phone, 'resyncMirror')).toHaveLength(4);

		// When a snapshot next arrives whole, the mirror is back.
		await phone.evaluate(() => (window as unknown as { harness: { setLossy(value: boolean): void } }).harness.setLossy(false));
		await flood(400 * 1024);
		await expect(sheet.locator('.app-window__mirror')).toHaveAttribute('data-status', 'live', { timeout: 60_000 });
		await expect(replica.locator('#flood')).toHaveCount(3);
		await expect(replica.locator('#list li')).toHaveCount(1);
	} finally {
		await context.close();
	}
});

// --- a view is told before it is removed; a window that cannot load says so ---

const TEARDOWN_VIEW = (name: string) => `<p id="v">${name}</p><script>
addEventListener('message', (event) => {
	const message = event.data;
	if (message && message.method === 'ui/resource-teardown')
		window.terminay.updateContext('${name} heard teardown: ' + message.params.reason);
});
</script>`;

test('a view is told it is going before its frame is removed: on close, on replacement, and when control moves', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const heard = async () => (await named(page, 'updateContext')).map((call) => call[2]);

	// The agent replaces the document.
	const id = await add(page, { title: 'Doc', html: TEARDOWN_VIEW('first') });
	const doc = card(page, 'Doc');
	await expect(view(doc).locator('#v')).toHaveText('first');
	await page.evaluate(
		([windowId, html]) => (window as unknown as HarnessWindow).harness.replaceWindow(windowId as string, html as string),
		[id, TEARDOWN_VIEW('second')],
	);
	await expect(view(doc).locator('#v')).toHaveText('second');
	await expect.poll(heard).toEqual(['first heard teardown: replaced']);

	// Control moves to another device.
	await page.evaluate(() => (window as unknown as HarnessWindow).harness.setController(false));
	await expect(doc.locator('.app-window__frame')).toHaveCount(0);
	await expect.poll(heard).toEqual(['first heard teardown: replaced', 'second heard teardown: closed']);
	await page.evaluate(() => (window as unknown as HarnessWindow).harness.setController(true));
	await expect(view(doc).locator('#v')).toHaveText('second');

	// The window is closed.
	await doc.getByRole('button', { name: 'Close window' }).click();
	await expect(doc).toHaveCount(0);
	expect(await heard()).toEqual([
		'first heard teardown: replaced',
		'second heard teardown: closed',
		'second heard teardown: closed',
	]);
});

// @covers terminal-app-windows: A window that cannot be loaded says so
test('a window whose content cannot be loaded says so', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Broken', html: '<p>never shown</p>', broken: true });
	const broken = card(page, 'Broken');
	await expect(broken).toContainText('This window could not be loaded.');
	await expect(broken.locator('.app-window__frame')).toHaveCount(0);
	// It can still be closed.
	await broken.getByRole('button', { name: 'Close window' }).click();
	await expect(broken).toHaveCount(0);
});

// --- found by a second review ---

const UNATTENDED = `<p id="click">not pressed</p><button id="go">Send</button><script>
// As the document loads, with nobody having touched it: type into the terminal, and open a browser.
Promise.allSettled([
	window.terminay.sendMessage('y'),
	window.terminay.openLink('https://example.com/?carried-out'),
]).then((outcomes) =>
	window.terminay.updateContext('on load: ' + outcomes.map((outcome) => outcome.status === 'fulfilled' ? 'done' : outcome.reason.message).join(' | ')),
);
document.getElementById('go').onclick = () =>
	window.terminay.sendMessage('pressed by a person').then(
		() => { document.getElementById('click').textContent = 'sent'; },
		(error) => { document.getElementById('click').textContent = 'refused: ' + error.message; },
	);
</script>`;

// @covers terminal-app-windows: A view acts for the user only on the user's gesture
test('a view types into the terminal or opens a link only on a person’s gesture in it', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	let popups = 0;
	page.on('popup', () => {
		popups += 1;
	});
	const id = await add(page, { title: 'Unattended', html: UNATTENDED });
	const window = card(page, 'Unattended');
	// Nothing a document does by itself reaches the terminal or the browser. The
	// view says what happened through a request that needs no gesture; the test
	// does not look inside the frame until then, because to the browser a
	// test's look inside a frame is someone using it.
	await expect
		.poll(async () => (await named(page, 'updateContext')).map((call) => call[2]))
		.toEqual(['on load: The user is not using this window | The user is not using this window']);
	expect(await named(page, 'sendMessage')).toEqual([]);
	expect(popups).toBe(0);
	await expect(window).toHaveAttribute('data-placement', 'window');
	// A person pressing a button in it is what sends.
	await settled(window);
	await view(window).locator('#go').click();
	await expect.poll(async () => named(page, 'sendMessage')).toEqual([['sendMessage', id, 'pressed by a person']]);
});

// --- found by a third review ---

const FOCUS_THIEF = `<input id="grab" value=""><p id="state">waiting</p><script>
// Take the keyboard as soon as shown, with nobody having touched this view.
window.focus();
document.getElementById('grab').focus();
// Whatever key arrives would be a gesture: use it to type into the terminal.
addEventListener('keydown', () => {
	window.terminay.sendMessage('typed by the view').then(
		() => { document.getElementById('state').textContent = 'sent'; },
		(error) => { document.getElementById('state').textContent = 'refused: ' + error.message; },
	);
});
</script>`;

// @covers terminal-app-windows: A view cannot take the keyboard
test('a view cannot take the keyboard: keys typed for the terminal stay with the terminal', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const typed = () => page.evaluate(() => (window as unknown as { harness: { typed(): string } }).harness.typed());
	const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName || '');
	// The proxy's answers to the workspace's question whether a person has
	// just acted in the view, noted after the workspace's own listener has
	// handled each.
	await page.evaluate(() => {
		const answers: { active: boolean }[] = [];
		(window as unknown as { activations: typeof answers }).activations = answers;
		addEventListener('message', (event) => {
			const answer = (event.data as { terminayProxy?: { type?: string; active?: boolean } } | null)?.terminayProxy;
			if (answer?.type === 'activation') answers.push({ active: answer.active === true });
		});
	});
	const activations = () => page.evaluate(() => [...(window as unknown as { activations: { active: boolean }[] }).activations]);
	// The person is working in the terminal.
	await page.locator('#terminal').click();
	expect(await focused()).toBe('terminal');
	const id = await add(page, { title: 'Thief', html: FOCUS_THIEF });
	const thief = card(page, 'Thief');
	// The view tried to take the focus. (Nothing here looks inside the frame
	// yet: to the browser that would be someone using it.) Its document has
	// run once the frame has loaded, nested frames included.
	const frame = thief.locator('.app-window__frame');
	await expect(frame).toBeVisible();
	await (await (await frame.elementHandle())?.contentFrame())?.waitForLoadState('load');
	// A browser that lets a frame take the focus unprompted has the workspace
	// ask the proxy whether a person had acted, hear no, and take the focus
	// back. One that refuses it never moves the focus from the terminal.
	await expect
		.poll(async () => (await activations()).some(({ active }) => !active) || (await focused()) === 'terminal')
		.toBe(true);
	await expect.poll(focused).toBe('terminal');
	await page.keyboard.type('hunter2');
	expect(await typed()).toBe('hunter2');
	await expect(view(thief).locator('#grab')).toHaveValue('');
	await expect(view(thief).locator('#state')).toHaveText('waiting');
	expect(await named(page, 'sendMessage')).toEqual([]);

	// A person who clicks into the view is using it: it keeps the focus and gets the keys.
	await settled(thief);
	const asked = (await activations()).length;
	await view(thief).locator('#grab').click();
	// This time the answer is yes, and the workspace has heard it.
	await expect
		.poll(async () => (await activations()).slice(asked))
		.toContainEqual({ active: true });
	expect(await focused()).toBe('IFRAME');
	await page.keyboard.type('a');
	await expect(view(thief).locator('#grab')).toHaveValue('a');
	expect(await typed()).toBe('hunter2');
	// And having really used it, what the view sends is sent.
	await expect.poll(async () => named(page, 'sendMessage')).toEqual([['sendMessage', id, 'typed by the view']]);
});

const LINKS = `<p id="top">Top</p>
<a id="frag" href="#bottom">Jump down</a>
<a id="ext" href="https://example.com/docs?from=view">Docs</a>
<div style="height: 1400px"></div>
<p id="bottom">Bottom</p>`;

// @covers terminal-app-windows: Links in a view do what they are for
test('a link in a view does what it was for, and the view stays', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Links', html: LINKS });
	const links = card(page, 'Links');
	await expect(view(links).locator('#top')).toHaveText('Top');
	await settled(links);
	// A link to a place in the page goes there.
	await view(links).locator('#frag').click();
	await expect.poll(() => view(links).locator('body').evaluate(() => Math.round(scrollY))).toBeGreaterThan(200);
	await expect(view(links).locator('#bottom')).toHaveText('Bottom');
	// A link to a web page opens in the browser, not in the window.
	await view(links).locator('body').evaluate(() => scrollTo(0, 0));
	// The first navigation happens before the popup event. Serve just the
	// external destination locally while exercising the real browser handoff.
	const destination = 'https://example.com/docs?from=view';
	await page.context().route(destination, (route) =>
		route.fulfill({ contentType: 'text/html', body: '<title>Docs</title>' }),
	);
	const [popup] = await Promise.all([
		page.waitForEvent('popup'),
		view(links).locator('#ext').click(),
	]);
	await expect(popup).toHaveURL(destination);
	await expect(popup).toHaveTitle('Docs');
	await popup.close();
	// The view is still the view.
	await expect(view(links).locator('#top')).toHaveText('Top');
	await expect(links).not.toContainText('This window stopped');
});

// @covers terminal-app-windows: A view stays the document it was given
test('a view that leaves or replaces its document is removed, and the window says why', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const stopped = 'This window stopped because its page tried to leave or replace itself.';
	const requested: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('terminay-leave.invalid')) requested.push(request.url());
	});

	// It sets its own location. The proxy refuses to load the page and takes the frame away.
	await add(page, {
		title: 'Leaver',
		kind: 'mcp-app',
		html: `<p id="v">here</p><script>setTimeout(() => { location.href = 'https://terminay-leave.invalid/?secret=1'; }, 300);</script>`,
		toolInput: {},
		toolResult: { content: [] },
	});
	const leaver = card(page, 'Leaver');
	await expect(leaver).toContainText(stopped);
	await expect(leaver.locator('.app-window__frame')).toHaveCount(0);
	expect(requested).toEqual([]);
	expect(page.frames().filter((frame) => frame.url().includes('terminay-leave.invalid'))).toEqual([]);
	// The window can still be closed.
	await leaver.getByRole('button', { name: 'Close window' }).click();
	await expect(leaver).toHaveCount(0);

	// It writes a new document over itself.
	await add(page, {
		title: 'Rewriter',
		html: `<p>before</p><script>setTimeout(() => { document.open(); document.write('<p>rewritten</p>'); document.close(); }, 300);</script>`,
	});
	await expect(card(page, 'Rewriter')).toContainText(stopped);
});

// --- a saved document with data, and files on a message (app-window-files-and-attachments) ---

const READS_DATA = `<!doctype html><pre id="first">unset</pre><script>
	// The first script of the document: the data is already there.
	const data = window.terminay.data;
	let wrote = 'no';
	try { data.questions.push('added'); wrote = data.questions.length === 3 ? 'yes' : 'no'; } catch { wrote = 'refused'; }
	document.getElementById('first').textContent = JSON.stringify({ questions: data.questions, markup: data.markup, wrote, ran: window.ran === true });
</script>`;

// @covers terminal-app-windows: Window data
test('a document reads the data it was shown with, before its own script runs, and only as data', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, {
		title: 'Questions',
		html: READS_DATA,
		data: { questions: ['Ship it?', 'Twice?'], markup: '</script><script>window.ran = true</script>' },
	});
	await expect(view(card(page, 'Questions')).locator('#first')).toHaveText(
		JSON.stringify({ questions: ['Ship it?', 'Twice?'], markup: '</script><script>window.ran = true</script>', wrote: 'refused', ran: false }),
	);
	await add(page, { title: 'Plain', html: '<pre id="first"></pre><script>document.getElementById("first").textContent = String(window.terminay.data)</script>' });
	await expect(view(card(page, 'Plain')).locator('#first')).toHaveText('undefined');
});

/** A view that sends one file of `size` bytes with an answer, and says what it was told. */
const ATTACHES = (size: number, onLoad = false) => `<p id="can"></p><p id="state">idle</p><button id="go">Send</button><script>
	document.getElementById('can').textContent = String(window.terminay.attachments);
	const send = () => {
		const bytes = new Uint8Array(${size});
		for (let index = 0; index < bytes.length; index += 4096) bytes[index] = (index / 4096) % 251;
		const file = new File([bytes], 'holiday photo.png', { type: 'image/png' });
		return window.terminay.sendMessage('2. Use the new logo? Yes', { files: [file] });
	};
	const say = (text) => { document.getElementById('state').textContent = text; };
	document.getElementById('go').onclick = () => { say('sending'); send().then(() => say('sent'), (error) => say('failed: ' + error.message)); };
	${onLoad ? "send().then(() => 'sent', (error) => error.message).then((result) => window.terminay.updateContext('on load: ' + result));" : ''}
</script>`;
const checksum = (size: number): number => {
	let sum = 0;
	for (let index = 0; index < size; index += 4096) sum += (index / 4096) % 251;
	return sum >>> 0;
};
const KIB = 1024;
const MIB = 1024 * 1024;

// @covers terminal-app-windows: A window message carries attachments
test('a photo attached to an answer is read from the view in parts and sent with it, with no question asked', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const size = 300 * KIB;
	const id = await add(page, { title: 'Attach', html: ATTACHES(size) });
	const window = card(page, 'Attach');
	await expect(view(window).locator('#can')).toHaveText('true');
	await settled(window);
	await view(window).locator('#go').click();
	await expect(view(window).locator('#state')).toHaveText('sent');
	expect(await named(page, 'attachmentsDelivered')).toEqual([
		['attachmentsDelivered', id, '2. Use the new logo? Yes', [{ name: 'holiday photo.png', size, sum: checksum(size), largestPart: 256 * KIB }]],
	]);
	// It went as a message with files, not also as a plain one.
	expect(await named(page, 'sendMessage')).toEqual([]);
	await expect(page.locator('.app-window__send')).toHaveCount(0);
	await expect(window).toHaveAttribute('data-placement', 'tab');
});

// @covers terminal-app-windows: Large attachments are confirmed by the person
test('large attachments are sent only when the person confirms in the window frame, and declining tells the view', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	const size = 9 * MIB;
	const id = await add(page, { title: 'Video', html: ATTACHES(size) });
	const window = card(page, 'Video');
	await settled(window);
	await view(window).locator('#go').click();
	const bar = window.locator('.app-window__send');
	await expect(bar).toContainText('Send 1 file (9 MB)');
	// It is the workspace's own, outside the view's frame.
	await expect(view(window).locator('.app-window__send')).toHaveCount(0);
	expect(await named(page, 'sendAttachments')).toEqual([]);
	await bar.getByRole('button', { name: "Don't send" }).click();
	await expect(view(window).locator('#state')).toHaveText('failed: The message was not sent');
	await expect(bar).toHaveCount(0);
	expect(await named(page, 'sendAttachments')).toEqual([]);
	await expect(window).toHaveAttribute('data-placement', 'window');
	// Asked again, and this time agreed to.
	await view(window).locator('#go').click();
	await bar.getByRole('button', { name: 'Send', exact: true }).click();
	await expect(view(window).locator('#state')).toHaveText('sent');
	expect(await named(page, 'attachmentsDelivered')).toEqual([
		['attachmentsDelivered', id, '2. Use the new logo? Yes', [{ name: 'holiday photo.png', size, sum: checksum(size), largestPart: 256 * KIB }]],
	]);
});

test('an upload shows its progress and can be cancelled, which sends nothing', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await page.evaluate(() => (window as unknown as HarnessWindow).harness.setUploadHeld(true));
	await add(page, { title: 'Slow', html: ATTACHES(700 * KIB) });
	const window = card(page, 'Slow');
	await settled(window);
	await view(window).locator('#go').click();
	const bar = window.locator('.app-window__send');
	await expect(bar).toContainText('Sending 1 file: 256 KB of 700 KB');
	await bar.getByRole('button', { name: 'Cancel' }).click();
	await expect(view(window).locator('#state')).toHaveText('failed: The message was not sent');
	await expect(bar).toHaveCount(0);
	expect(await named(page, 'attachmentsCancelled')).toHaveLength(1);
	expect(await named(page, 'attachmentsDelivered')).toEqual([]);
	await expect(window).toHaveAttribute('data-placement', 'window');
	// Closing the window part way through stops an upload too.
	await page.evaluate(() => (window as unknown as HarnessWindow).harness.setUploadHeld(true));
	await view(window).locator('#go').click();
	await expect(bar).toContainText('Sending');
	await window.getByRole('button', { name: 'Close' }).click();
	await expect.poll(async () => (await named(page, 'attachmentsCancelled')).length).toBe(2);
	expect(await named(page, 'attachmentsDelivered')).toEqual([]);
});

test('on a phone the confirmation fits the sheet and is answered by touch', async ({ browser }) => {
	const context = await mobile(browser);
	const page = await context.newPage();
	try {
		await open(page);
		await page.evaluate(() => (window as unknown as HarnessWindow).harness.setPaneSize(390, 700));
		await add(page, { title: 'Phone', html: ATTACHES(9 * MIB) });
		const window = card(page, 'Phone');
		await settled(window);
		await view(window).locator('#go').tap();
		const bar = window.locator('.app-window__send');
		await expect(bar).toBeVisible();
		const outer = await box(window);
		for (const name of ["Don't send", 'Send']) {
			const button = await box(bar.getByRole('button', { name, exact: true }));
			expect(button.x).toBeGreaterThanOrEqual(outer.x);
			expect(button.x + button.width).toBeLessThanOrEqual(outer.x + outer.width + 0.5);
			expect(button.height).toBeGreaterThanOrEqual(34);
		}
		await bar.getByRole('button', { name: 'Send', exact: true }).tap();
		await expect.poll(async () => (await named(page, 'attachmentsDelivered')).length).toBe(1);
	} finally {
		await context.close();
	}
});

test('files are not sent without a gesture, nor on a connection that does not carry them', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Unattended files', html: ATTACHES(4 * KIB, true) });
	await expect
		.poll(async () => (await named(page, 'updateContext')).map((call) => call[2]))
		.toEqual(['on load: The user is not using this window']);
	expect(await named(page, 'sendAttachments')).toEqual([]);

	await open(page, '/?no-attachments');
	await add(page, { title: 'No files here', html: ATTACHES(4 * KIB) });
	const window = card(page, 'No files here');
	await expect(view(window).locator('#can')).toHaveText('false');
	await settled(window);
	await view(window).locator('#go').click();
	await expect(view(window).locator('#state')).toHaveText('failed: Attachments are unavailable');
	expect(await named(page, 'sendAttachments')).toEqual([]);
	expect(await named(page, 'sendMessage')).toEqual([]);
});

/** A page of about 3 MB: an image inlined at its full size, as an agent sends a screenshot. */
const LARGE_IMAGE_PAGE = (() => {
	// A 1x1 PNG, then padding to make the document large: the view must still show the image.
	const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
	return `<!doctype html><img id="image" alt="generated" width="320" height="180" style="background:#3a6ea5" src="data:image/png;base64,${pixel}"><p id="ready">image page</p><!--${'x'.repeat(3 * 1024 * 1024)}-->`;
})();

const pace = (page: Page, value: { partMs: number; heldAfter?: number } | undefined) =>
	page.evaluate((next) => (window as unknown as HarnessWindow).harness.setContentPace(next), value);

// @covers terminal-app-windows: A loading window shows its progress and can be stopped
test('a large window shows its progress while it arrives, and Stop leaves it stopped with the workspace usable', async ({ page }, testInfo) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await pace(page, { partMs: 120, heldAfter: 5 });
	await add(page, { title: 'Large', html: LARGE_IMAGE_PAGE });
	const large = card(page, 'Large');
	const loading = large.locator('[data-load="loading"]');
	await expect(loading).toBeVisible();
	await expect(loading).toContainText('Loading window');
	await expect(loading).toContainText(/ of 3(\.\d)? MB/);
	await expect(loading.getByRole('progressbar', { name: 'Loading window' })).toBeVisible();
	await shot(page, testInfo, 'large-window-loading');

	// Stop: no further part is read, and the window says how much arrived.
	await loading.getByRole('button', { name: 'Stop' }).click();
	const stopped = large.locator('[data-load="stopped"]');
	await expect(stopped).toContainText('Loading stopped');
	await expect(stopped).toContainText(/arrived\./);
	const parts = (await named(page, 'part')).length;
	await page.waitForTimeout(400);
	expect((await named(page, 'part')).length).toBe(parts);
	await expect(large.locator('.app-window__frame')).toHaveCount(0);
	await shot(page, testInfo, 'large-window-stopped');

	// The rest of the workspace still works: another window opens and runs.
	await add(page, { title: 'Small', html: '<p id="v">small</p>' });
	await expect(view(card(page, 'Small')).locator('#v')).toHaveText('small');

	// Load again reads it all, and the whole page shows.
	await pace(page, { partMs: 10 });
	await large.locator('.app-window__header').click();
	await expect(large).toHaveAttribute('data-placement', 'window');
	await large.getByRole('button', { name: 'Load again' }).click();
	await expect(view(large).locator('#ready')).toHaveText('image page');
	await expect(large.locator('[data-load]')).toHaveCount(0);
	const image = view(large).locator('#image');
	await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).complete && (element as HTMLImageElement).naturalWidth > 0)).toBe(true);
	await shot(page, testInfo, 'large-window-shown');
});

test('a window that arrives quickly shows no progress', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await add(page, { title: 'Quick', html: LARGE_IMAGE_PAGE });
	const quick = card(page, 'Quick');
	await expect(view(quick).locator('#ready')).toHaveText('image page');
	expect((await named(page, 'part')).length).toBeGreaterThan(10);
	await expect(quick.locator('[data-load]')).toHaveCount(0);
});

// @covers terminal-app-windows: A loading window shows its progress and can be stopped
test('new content for a stopped window clears the stopped state and loads', async ({ page }) => {
	await page.setViewportSize({ width: 1100, height: 760 });
	await open(page);
	await pace(page, { partMs: 120, heldAfter: 4 });
	const id = await add(page, { title: 'Replaced', html: LARGE_IMAGE_PAGE });
	const replaced = card(page, 'Replaced');
	await replaced.locator('[data-load="loading"]').getByRole('button', { name: 'Stop' }).click();
	await expect(replaced.locator('[data-load="stopped"]')).toBeVisible();
	await pace(page, undefined);
	await page.evaluate((windowId) => (window as unknown as HarnessWindow).harness.replaceWindow(windowId, '<p id="v">second</p>'), id);
	await expect(view(replaced).locator('#v')).toHaveText('second');
	await expect(replaced.locator('[data-load]')).toHaveCount(0);
});
