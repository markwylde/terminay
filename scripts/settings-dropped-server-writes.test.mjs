/**
 * A dropped server takes no settings change to another one (issue #1536): the
 * real Settings over two fake servers, in Chromium
 * (scripts/settings-dropped-server-writes-harness.tsx).
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'terminay-dropped-'));
const bundle = join(directory, 'harness.js');
await build({
	entryPoints: ['scripts/settings-dropped-server-writes-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	loader: { '.css': 'empty', '.woff2': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
	outfile: bundle,
	define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env': '{}' },
	plugins: [
		{
			// Vite's `?url` imports: asset addresses nothing here asks for.
			name: 'asset-url',
			setup(esbuild) {
				esbuild.onResolve({ filter: /\?url$/ }, ({ path }) => ({ path, namespace: 'asset-url' }));
				esbuild.onLoad({ filter: /.*/, namespace: 'asset-url' }, () => ({
					contents: 'export default ""',
				}));
			},
		},
	],
	logLevel: 'silent',
});
const browser = await chromium.launch({ headless: true });

test.after(async () => {
	await browser.close();
	await rm(directory, { recursive: true, force: true });
});

/** Settings as it opens on the active tab's server, B. */
async function opened(t, query = '') {
	const page = await browser.newPage();
	t.after(() => page.close());
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.route('**/*', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
	);
	await page.goto(`http://settings.test/?auxiliary=settings${query}`);
	await page.addScriptTag({ path: bundle, type: 'module' });

	const tile = page.locator('[data-settings-place-name="Server B"]');
	await tile.waitFor();
	assert.equal(await tile.getAttribute('aria-pressed'), 'true');
	return { page, errors, tile };
}

/** The same, and then B drops. */
async function dropped(t) {
	const { page, errors, tile } = await opened(t);
	await page.evaluate(() => window.__harness.drop());
	await page.locator('[data-settings-server-unavailable]').waitFor();
	await page.waitForTimeout(150);
	assert.equal(await tile.getAttribute('aria-pressed'), 'true');
	return { page, errors, tile };
}

const requests = (page) => page.evaluate(() => window.__harness.requests());
const reset = async (page) => {
	await page.locator('[data-settings-more]').click();
	await page.getByRole('menuitem', { name: 'Reset to defaults…' }).click();
	await page.getByRole('button', { name: 'Reset', exact: true }).click();
	await page.waitForTimeout(300);
};

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('nothing in Settings reaches another server while the shown one is away', async (t) => {
	const { page, errors } = await dropped(t);

	// Take whatever the header still offers, confirming if it asks.
	const offered = await page.locator('[data-settings-more]').count();
	if (offered > 0) await reset(page);

	assert.deepEqual(errors, []);
	assert.deepEqual({ offered, requests: await requests(page) }, { offered: 0, requests: [] });
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('this device is still changed and reset while the server is away', async (t) => {
	const { page, errors } = await dropped(t);
	await page.locator('[data-settings-place="device"]').click();
	await page.locator('[data-settings-category="interaction"]').click();
	const toggle = page.getByRole('switch').first();
	const before = await toggle.isChecked();
	await toggle.click();
	await page.waitForTimeout(300);
	assert.equal(await toggle.isChecked(), !before);

	await reset(page);
	assert.equal(await toggle.isChecked(), before);
	assert.deepEqual(errors, []);
	assert.deepEqual(await requests(page), []);
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('the returned server is offered its reset again', async (t) => {
	const { page, errors } = await dropped(t);
	await page.evaluate(() => window.__harness.back());
	await page.locator('[data-settings-more]').waitFor();
	await reset(page);

	const sent = await requests(page);
	assert.deepEqual(errors, []);
	assert.deepEqual(sent.filter((request) => request.server !== 'b'), []);
	assert.ok(sent.some((request) => request.operation === 'settings.reset'));
	assert.equal(await page.locator('[data-settings-problem]').count(), 0);
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('opened on a server already away, Settings asks no other one', async (t) => {
	const { page, errors } = await opened(t, '&away');
	await page.locator('[data-settings-server-unavailable]').waitFor();
	await page.waitForTimeout(150);
	assert.deepEqual(errors, []);
	assert.equal(await page.locator('[data-settings-more]').count(), 0);
	assert.deepEqual(await requests(page), []);
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('open Settings does not follow the active tab to a server that is away', async (t) => {
	const page = await browser.newPage();
	t.after(() => page.close());
	page.setDefaultTimeout(10_000);
	await page.route('**/*', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
	);
	await page.goto('http://settings.test/?auxiliary=settings&away&active=a');
	await page.addScriptTag({ path: bundle, type: 'module' });
	const tile = page.locator('[data-settings-place-name="Server A"]');
	await tile.waitFor();
	assert.equal(await tile.getAttribute('aria-pressed'), 'true');

	await page.evaluate(() => window.__harness.activate('b'));
	await page.waitForTimeout(150);
	assert.equal(await tile.getAttribute('aria-pressed'), 'true');
	assert.equal(await page.locator('[data-settings-server-unavailable]').count(), 0);
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('a returned server is not written what was shown while it was away', async (t) => {
	const { page, errors, tile } = await dropped(t);
	await page.locator('[data-settings-place="device"]').click();
	await page.locator('[data-settings-category="interaction"]').click();
	await page.getByRole('switch').first().click();
	await page.waitForTimeout(300);

	await page.evaluate(() => {
		window.__harness.hold(true);
		window.__harness.back();
	});
	await tile.click();
	await page.locator('[data-settings-category="interaction"]').click();
	await page.waitForTimeout(300);
	// What the page asked for on arrival stays unanswered; a save would not.
	await page.evaluate(() => window.__harness.hold(false));
	await page.getByRole('switch').first().click();
	await page.waitForTimeout(300);

	assert.deepEqual(errors, []);
	const written = (await requests(page)).filter((request) => request.operation === 'settings.update');
	assert.deepEqual(written, []);
});

// @covers settings-shortcuts-and-desktop-integration: A dropped server stays the one Settings shows
test('a client made while the server is away keeps this Desktop device\'s settings', async (t) => {
	const outfile = join(directory, 'client.js');
	await build({
		entryPoints: ['src/hooks/useTerminalSettings.ts'],
		bundle: true,
		format: 'iife',
		globalName: 'settingsClients',
		outfile,
		logLevel: 'silent',
	});
	const page = await browser.newPage();
	t.after(() => page.close());
	await page.setContent('<div></div>');
	// A Desktop host: the device's settings arrive as events, never from storage.
	await page.evaluate(() => {
		const listeners = new Set();
		window.terminayHost = {
			subscribeEvent(listener) {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
		};
		window.tell = (cursorStyle) => {
			for (const listener of listeners)
				listener({ event: { type: 'device.settings.changed', settings: { cursorStyle } } });
		};
	});
	await page.addScriptTag({ path: outfile });

	const seen = await page.evaluate(async () => {
		const refuse = async () => {
			throw new Error('out of reach');
		};
		const away = { get: refuse, update: refuse, reset: refuse, onChanged: () => () => {} };
		const { createServerTerminalSettingsClient: create } = window.settingsClients;
		const stop = create(away).onChanged(() => {});
		window.tell('underline');
		stop();
		const later = create(away, { serverAway: true });
		const kept = (await later.getDevice()).cursorStyle;
		let told;
		later.onChanged((value) => {
			told = value.cursorStyle;
		});
		window.tell('bar');
		await new Promise((resolve) => setTimeout(resolve, 50));
		return { kept, told };
	});
	assert.deepEqual(seen, { kept: 'underline', told: 'bar' });
});
