/**
 * A reconnect keeps unsaved edits in an open file tab (issue #1456): the real
 * FilePanel over fake file clients that a test can replace, in Chromium
 * (scripts/reconnect-keeps-file-draft-harness.tsx).
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'terminay-file-draft-'));
const bundle = join(directory, 'harness.js');
await build({
	entryPoints: ['scripts/reconnect-keeps-file-draft-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	loader: { '.css': 'empty', '.woff2': 'empty', '.ttf': 'empty' },
	outfile: bundle,
	define: {
		'process.env.NODE_ENV': '"development"',
		'import.meta.env': '{}',
	},
	// Vite's asset imports: nothing here opens a PDF or starts a worker.
	plugins: [
		{
			name: 'asset-urls',
			setup(api) {
				api.onResolve({ filter: /\?(url|worker)$/ }, ({ path }) => ({
					path,
					namespace: 'asset',
				}));
				api.onLoad({ filter: /.*/, namespace: 'asset' }, () => ({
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

const DRAFT = 'MY UNSAVED EDIT';

/** The panel with `DRAFT` typed over the disk text and not saved. */
async function openDirty() {
	const page = await browser.newPage();
	page.setDefaultTimeout(10_000);
	await page.setContent('<div id="root"></div>');
	await page.addScriptTag({ path: bundle, type: 'module' });
	const editor = page.locator('textarea');
	await page.waitForFunction(
		() => document.querySelector('textarea')?.value === 'hello disk\n',
	);
	await editor.fill(DRAFT);
	await page.locator('.file-panel[data-dirty="true"]').waitFor();
	return page;
}

const settle = (page) => page.waitForTimeout(300);
const text = (page) => page.locator('textarea').inputValue();
const conflict = (page) => page.locator('[data-file-conflict]').count();
const call = (page, name, ...args) =>
	page.evaluate(([n, a]) => window.harness[n](...a), [name, args]);

// @covers file-viewer: Unsaved edits survive a reconnect
test('a reconnect keeps the unsaved text and asks nothing when the disk is unchanged', async () => {
	const page = await openDirty();
	await call(page, 'reconnect');
	await settle(page);
	assert.equal(await text(page), DRAFT);
	assert.equal(await conflict(page), 0);
	assert.equal(await page.locator('.file-panel[data-dirty="true"]').count(), 1);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('a reconnect to a changed file keeps the unsaved text and offers the choice', async () => {
	const page = await openDirty();
	await call(page, 'writeDisk', 'written elsewhere\n');
	await call(page, 'reconnect');
	await settle(page);
	assert.equal(await text(page), DRAFT);
	assert.equal(await conflict(page), 1);
	await page.getByRole('button', { name: 'Reload from disk' }).click();
	await page.waitForFunction(
		() => document.querySelector('textarea')?.value === 'written elsewhere\n',
	);
	assert.equal(await conflict(page), 0);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('a remounted panel shows the unsaved text again', async () => {
	const page = await openDirty();
	await call(page, 'remount');
	await settle(page);
	assert.equal(await text(page), DRAFT);
	assert.equal(await conflict(page), 0);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('a remounted panel offers the choice when the file changed meanwhile', async () => {
	const page = await openDirty();
	await call(page, 'writeDisk', 'written elsewhere\n');
	await call(page, 'remount');
	await settle(page);
	assert.equal(await text(page), DRAFT);
	assert.equal(await conflict(page), 1);
	await page.getByRole('button', { name: 'Keep local edits' }).click();
	await settle(page);
	assert.equal(await text(page), DRAFT);
	assert.equal(await conflict(page), 0);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('discarded edits do not come back when the file is opened again', async () => {
	const page = await openDirty();
	await call(page, 'discardAndReopen');
	await page.waitForFunction(
		() => document.querySelector('textarea')?.value === 'hello disk\n',
	);
	await settle(page);
	assert.equal(
		await page.locator('.file-panel[data-dirty="false"]').count(),
		1,
	);
	await page.close();
});

/** The panel in Document view with a word typed and not yet autosaved. */
async function openDirtyDocument() {
	const page = await browser.newPage();
	page.setDefaultTimeout(10_000);
	await page.route('http://harness/', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }),
	);
	await page.goto('http://harness/#document');
	await page.addScriptTag({ path: bundle, type: 'module' });
	const editor = page.locator('[contenteditable="true"]').first();
	await editor.getByText('hello disk').click();
	await page.keyboard.press('End');
	await page.keyboard.type(' typed');
	await page.locator('.file-panel[data-dirty="true"]').waitFor();
	return page;
}

// @covers file-viewer: Unsaved edits survive a reconnect
test('a Document view saves its kept edits through the new connection', async () => {
	const page = await openDirtyDocument();
	await call(page, 'reconnect');
	assert.equal(await call(page, 'save'), true);
	assert.match(await call(page, 'disk'), /hello disk typed/);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('a restored Document view writes its edits when saved', async () => {
	const page = await openDirtyDocument();
	await call(page, 'remount');
	await page.getByText('hello disk typed').waitFor();
	assert.equal(await call(page, 'save'), true);
	assert.match(await call(page, 'disk'), /hello disk typed/);
	await page.close();
});

// @covers file-viewer: Unsaved edits survive a reconnect
test('after a reconnect to a changed file, saving waits for Keep local edits', async () => {
	const page = await openDirty();
	await call(page, 'writeDisk', 'written elsewhere\n');
	await call(page, 'reconnect');
	await page.locator('[data-file-conflict]').waitFor();
	await assert.rejects(call(page, 'save'), /Keep local edits/);
	assert.equal(await call(page, 'disk'), 'written elsewhere\n');
	await page.getByRole('button', { name: 'Keep local edits' }).click();
	await page.locator('[data-file-conflict]').waitFor({ state: 'detached' });
	assert.equal(await call(page, 'save'), true);
	assert.equal(await call(page, 'disk'), DRAFT);
	await page.close();
});
