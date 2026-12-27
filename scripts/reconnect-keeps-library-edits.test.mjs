/**
 * Unsaved macro edits survive a reconnect (issue #1537): the real macro editor,
 * over a fake connection that a test can close and replace, in Chromium
 * (scripts/reconnect-keeps-library-edits-harness.tsx).
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'terminay-library-'));
const bundle = join(directory, 'harness.js');
await build({
	entryPoints: ['scripts/reconnect-keeps-library-edits-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	loader: { '.css': 'text', '.woff2': 'dataurl' },
	outfile: bundle,
	define: { 'process.env.NODE_ENV': '"development"' },
	logLevel: 'silent',
});
const browser = await chromium.launch({ headless: true });

test.after(async () => {
	await browser.close();
	await rm(directory, { recursive: true, force: true });
});

async function typed(t) {
	const page = await browser.newPage();
	t.after(() => page.close());
	page.setDefaultTimeout(10_000);
	await page.setContent('<div id="root"></div>');
	await page.addScriptTag({ path: bundle, type: 'module' });
	const script = page.getByRole('textbox', { name: 'Script' });
	await page.waitForFunction(() => document.querySelector('textarea')?.value === 'old script');
	await script.fill('LONG NEW SCRIPT');
	return { page, script };
}

const harness = (page, name) => page.evaluate((key) => window.__harness[key](), name);
const settle = (page) => page.waitForTimeout(150);
const shown = async (page) => ({
	draft: await page.getByRole('textbox', { name: 'Script' }).inputValue(),
	status: await page.locator('[data-status]').textContent(),
	stored: await harness(page, 'stored'),
});
const leave = (page) => page.getByRole('button', { name: 'Elsewhere' }).focus();

// @covers macros: Unsaved macro edits survive a reconnect
test('a script still being typed is kept through a reconnect and saved when it is left', async (t) => {
	const { page } = await typed(t);
	await harness(page, 'close');
	await harness(page, 'reconnect');
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Not saved yet', stored: 'old script' });
	await leave(page);
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Saved', stored: 'LONG NEW SCRIPT' });
});

// @covers macros: Unsaved macro edits survive a reconnect
test('text in a field outside a script group is not sent while the caret is in it', async (t) => {
	const { page } = await typed(t);
	await leave(page);
	await settle(page);
	await page.getByRole('textbox', { name: 'Prompt' }).fill('half a prom');
	await harness(page, 'reconnect');
	await settle(page);
	assert.equal(await harness(page, 'storedPrompt'), '');
	await leave(page);
	await settle(page);
	assert.equal(await harness(page, 'storedPrompt'), 'half a prom');
});

// @covers macros: Unsaved macro edits survive a reconnect
test('a save the closed connection did not take is sent on the new one', async (t) => {
	const { page } = await typed(t);
	await harness(page, 'close');
	await leave(page);
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Not saved', stored: 'old script' });
	await harness(page, 'reconnect');
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Saved', stored: 'LONG NEW SCRIPT' });
	assert.deepEqual(
		(await harness(page, 'sends')).map(({ client, refused }) => [client, refused]),
		[[1, true], [2, false]],
	);
});

// @covers macros: Unsaved macro edits survive a reconnect
test('another server is never shown or sent the unsaved script', async (t) => {
	const { page } = await typed(t);
	await harness(page, 'close');
	await leave(page);
	await settle(page);
	await harness(page, 'showOther');
	await settle(page);
	assert.equal(await page.getByRole('textbox', { name: 'Script' }).inputValue(), 'old script');
	assert.equal(await harness(page, 'otherSends'), 0);
	await harness(page, 'reconnect');
	await harness(page, 'showFirst');
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Saved', stored: 'LONG NEW SCRIPT' });
	assert.equal(await harness(page, 'otherSends'), 0);
});

// @covers macros: Unsaved macro edits survive a reconnect
test('a workspace that is mounted again still holds the unsaved script and sends it', async (t) => {
	const { page } = await typed(t);
	await harness(page, 'close');
	await harness(page, 'remount');
	await settle(page);
	assert.deepEqual(await shown(page), { draft: 'LONG NEW SCRIPT', status: 'Saved', stored: 'LONG NEW SCRIPT' });
});

// @covers terminal-workflows: Unsaved workflow template edits survive a reconnect
test('a template edit kept while there is no connection is sent on the new one', async (t) => {
	const page = await browser.newPage();
	t.after(() => page.close());
	page.setDefaultTimeout(10_000);
	await page.route('http://harness/**', (route) => route.fulfill({ body: '<div id="root"></div>', contentType: 'text/html' }));
	await page.goto('http://harness/#workflows');
	await page.addScriptTag({ path: bundle, type: 'module' });
	await page.waitForFunction(() => window.__workflows?.shown().name === 'Release');
	const run = async (name, value) => {
		await page.evaluate(([key, argument]) => window.__workflows[key](argument), [name, value]);
		await settle(page);
	};
	const shownTemplate = () => page.evaluate(() => window.__workflows.shown());
	await run('rename', 'Release train');
	await run('close');
	await run('leave');
	await run('drop');
	assert.deepEqual(await shownTemplate(), { name: 'Release train', status: 'Not saved', stored: 'Release' });
	await run('reconnect');
	assert.deepEqual(await shownTemplate(), { name: 'Release train', status: 'Saved', stored: 'Release train' });
});
