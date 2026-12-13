/**
 * A reconnect keeps what automation and bot tabs show (issue #1063): the real
 * per-server projections, over a fake connection that a test can swap, in
 * Chromium (scripts/reconnect-keeps-state-harness.tsx).
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'terminay-reconnect-'));
const bundle = join(directory, 'reconnect-keeps-state-harness.js');
await build({
	entryPoints: ['scripts/reconnect-keeps-state-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	loader: { '.css': 'text', '.woff2': 'dataurl' },
	outfile: bundle,
	define: { 'process.env.NODE_ENV': '"development"' },
	logLevel: 'silent',
});
const css = [
	await readFile('packages/design-system/src/styles.css', 'utf8'),
	await readFile('src/workspace/automations/automations.css', 'utf8'),
].join('\n');
const browser = await chromium.launch({ headless: true });

test.after(async () => {
	await browser.close();
	await rm(directory, { recursive: true, force: true });
});

async function open() {
	const page = await browser.newPage({
		viewport: { width: 1280, height: 900 },
	});
	page.setDefaultTimeout(10_000);
	await page.setContent(`
		<style>html, body, #root { margin: 0; background: #1a1c20; font-family: sans-serif; }${css}</style>
		<div id="root"></div>
	`);
	await page.addScriptTag({ path: bundle, type: 'module' });
	return page;
}

const editor = (page) => page.locator('[data-harness-tab="editor"]');
const nameField = (page) =>
	editor(page).getByRole('textbox', { name: 'Name', exact: true });
/** The draft's name, or why it cannot be read: the editor is not on show. */
async function draftName(page) {
	const field = nameField(page);
	if ((await field.count()) === 0)
		return `(editor unmounted: ${((await editor(page).textContent()) ?? '').replace(/\s+/g, ' ').trim()})`;
	return field.inputValue();
}
const runPage = (page) =>
	page.locator(
		'[data-harness-tab="run"] [data-terminay-automation-run-page="run000000001"]',
	);
const harness = (page, method, ...args) =>
	page.evaluate(({ method, args }) => window.__harness[method](...args), {
		method,
		args,
	});
/** Lets the projections and tabs settle on what has been answered so far. */
const settle = (page) => page.waitForTimeout(400);

// @covers automations: A reconnect keeps automation tabs as they were
test('an unsaved new automation survives a reconnect', async () => {
	const page = await open();
	await nameField(page).fill('Nightly backup');
	await harness(page, 'hold', 'automations.get');
	await harness(page, 'hold', 'automations.runs');
	await harness(page, 'reconnect');
	await settle(page);
	assert.equal(
		await draftName(page),
		'Nightly backup',
		'the editor stays on show with the draft while the new connection reads',
	);
	await harness(page, 'release', 'automations.get');
	await harness(page, 'release', 'automations.runs');
	await settle(page);
	assert.equal(await draftName(page), 'Nightly backup');
	await page.close();
});

// @covers automations: A reconnect keeps automation tabs as they were
test('an unsaved new automation survives the link dropping and coming back', async () => {
	const page = await open();
	await nameField(page).fill('Nightly backup');
	await harness(page, 'disconnect');
	await settle(page);
	assert.equal(await draftName(page), 'Nightly backup');
	await harness(page, 'reconnect');
	await settle(page);
	assert.equal(await draftName(page), 'Nightly backup');
	await page.close();
});

// @covers automations: Runs are unknown until read
test('a Run tab stays open when definitions load before runs after a reconnect', async () => {
	const page = await open();
	await runPage(page).waitFor();
	await harness(page, 'hold', 'automations.runs');
	await harness(page, 'reconnect');
	await settle(page);
	assert.deepEqual(
		await page.evaluate(() => window.__closed),
		[],
		'nothing closed while the runs are still unread',
	);
	assert.equal(await runPage(page).count(), 1);
	await harness(page, 'release', 'automations.runs');
	await settle(page);
	assert.deepEqual(await page.evaluate(() => window.__closed), []);
	assert.equal(await runPage(page).count(), 1);
	await page.close();
});

// @covers terminay-bots: A reconnect keeps bot tabs as they were
test('a bot tab keeps its bot while a reconnect re-reads the list', async () => {
	const page = await open();
	const bots = async () =>
		JSON.parse(
			await page
				.locator('[data-harness-bots]')
				.getAttribute('data-harness-bots'),
		);
	await page.waitForFunction(() =>
		document
			.querySelector('[data-harness-bots]')
			?.getAttribute('data-harness-bots')
			?.includes('birdbot00001'),
	);
	await harness(page, 'hold', 'bots.list');
	await harness(page, 'reconnect');
	await settle(page);
	assert.deepEqual(
		(await bots()).bots,
		['birdbot00001'],
		'the bot stays in the projection, so its tab keeps drafts and edits mounted',
	);
	await harness(page, 'disconnect');
	await settle(page);
	assert.deepEqual((await bots()).bots, ['birdbot00001']);
	await harness(page, 'release', 'bots.list');
	await page.close();
});

// @covers automations: Runs are unknown until read
test('a run removed while reconnecting still closes its Run tab', async () => {
	const page = await open();
	await runPage(page).waitFor();
	await harness(page, 'disconnect');
	await harness(page, 'removeElsewhere');
	await harness(page, 'reconnect');
	await page.waitForFunction(() => window.__closed.length > 0);
	assert.deepEqual(await page.evaluate(() => window.__closed), [
		{ tab: 'run', why: 'the run was removed' },
	]);
	await page.close();
});

// @covers terminay-bots: A reconnect keeps bot tabs as they were
test('a bot deleted while reconnecting leaves the projection once the new list answers', async () => {
	const page = await open();
	await page.waitForFunction(() =>
		document
			.querySelector('[data-harness-bots]')
			?.getAttribute('data-harness-bots')
			?.includes('birdbot00001'),
	);
	await harness(page, 'removeElsewhere');
	await harness(page, 'reconnect');
	await page.waitForFunction(
		() =>
			document
				.querySelector('[data-harness-bots]')
				?.getAttribute('data-harness-bots') ===
			JSON.stringify({ status: 'ready', bots: [] }),
	);
	await page.close();
});

// @covers automations: Runs are unknown until read
test('a Run tab whose runs cannot be read says so and offers Try again', async () => {
	const page = await browser.newPage();
	page.setDefaultTimeout(10_000);
	await page.setContent(`<style>${css}</style><div id="root"></div>`);
	await page.evaluate(() => {
		window.__failRuns = true;
	});
	await page.addScriptTag({ path: bundle, type: 'module' });
	const alert = page.locator('[data-harness-tab="run"] [role="alert"]');
	await alert.waitFor();
	assert.match((await alert.textContent()) ?? '', /runs could not be read/);
	assert.match((await alert.textContent()) ?? '', /Runs refused for testing/);
	await page.evaluate(() => {
		window.__failRuns = false;
	});
	await alert.getByRole('button', { name: 'Try again' }).click();
	await runPage(page).waitFor();
	assert.deepEqual(await page.evaluate(() => window.__closed), []);
	await page.close();
});

// @covers automations: A reconnect keeps automation tabs as they were
test('the automations list and the missed-runs notice stay on show while the link is down', async () => {
	const page = await open();
	const list = page.locator('[data-harness-tab="list"]');
	const notice = page.locator(
		'[data-harness-tab="notice"] [data-terminay-missed-runs]',
	);
	await list.getByText('No automations yet', { exact: false }).waitFor();
	await notice.waitFor();
	await harness(page, 'hold', 'automations.get');
	await harness(page, 'hold', 'automations.runs');
	await harness(page, 'disconnect');
	await settle(page);
	assert.equal(
		await list.getByText('No automations yet', { exact: false }).count(),
		1,
		'the list keeps showing what was read',
	);
	assert.equal(
		await list
			.getByText('once a server is connected', { exact: false })
			.count(),
		0,
	);
	assert.equal(await notice.count(), 1, 'the missed-runs notice stays');
	await harness(page, 'reconnect');
	await settle(page);
	assert.equal(
		await notice.count(),
		1,
		'and stays while the new connection reads',
	);
	assert.equal(
		await list.getByText('No automations yet', { exact: false }).count(),
		1,
	);
	await harness(page, 'release', 'automations.get');
	await harness(page, 'release', 'automations.runs');
	await page.close();
});
