import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from '@playwright/test';
import { build } from 'esbuild';
import { test } from './support/isolated-test';

/**
 * A stated appearance picks the design system's token set whatever the
 * system's colour setting (ADR-0226), measured in the kitchen sink.
 */

let directory = '';
let url = '';

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), 'terminay-design-system-appearance-'));
	await build({
		entryPoints: ['packages/design-system/kitchen-sink/test-entry.tsx'],
		bundle: true,
		format: 'iife',
		jsx: 'automatic',
		outfile: join(directory, 'entry.js'),
		define: { 'process.env.NODE_ENV': '"production"' },
		logLevel: 'silent',
	});
	const css = await readFile('packages/design-system/src/styles.css', 'utf8');
	await writeFile(
		join(directory, 'index.html'),
		`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#000}${css}</style><div id="root"></div><script src="entry.js"></script>`,
	);
	url = pathToFileURL(join(directory, 'index.html')).href;
});

test.afterAll(async () => {
	await rm(directory, { recursive: true, force: true });
});

for (const [stated, system] of [
	['light', 'dark'],
	['dark', 'light'],
] as const) {
	// @covers design-system: Shared parts follow the system's light or dark setting
	test(`a stated ${stated} appearance wins over a ${system} system`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: system });
		await page.setViewportSize({ width: 960, height: 820 });
		await page.goto(`${url}#/fields?w=960&touch=0`);
		const ground = page.locator('[data-entry="fields"] .tds-page').first();
		await expect(ground).toBeVisible();
		const pageToken = () =>
			ground.evaluate((element) => getComputedStyle(element).getPropertyValue('--tds-page').trim());
		await expect.poll(pageToken).toBe(system === 'light' ? '#f5f6f8' : '#1a1c20');
		await page.evaluate((theme) => document.documentElement.setAttribute('data-tds-theme', theme), stated);
		await expect.poll(pageToken).toBe(stated === 'light' ? '#f5f6f8' : '#1a1c20');
	});
}
