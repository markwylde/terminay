import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { activeHome, expectHomeSection } from './support/home-tabs';

/**
 * Rule 44: a list keeps showing what it loaded when a refresh fails, and says
 * how old that is. A fake forge extension, uploaded through Settings ›
 * Extensions, answers with three pull requests until a control file tells it
 * to stop answering.
 */

test.describe.configure({ timeout: 300_000 });

const ALPHA = 'https://alpha.e2e.test';
const SOURCE = 'dev.terminay.e2e-forge-accounts/forge';

const extensionSource = (control: string) => `
import { readFileSync } from 'node:fs';
const failing = () => readFileSync(${JSON.stringify(control)}, 'utf8').trim() === 'fail';
const ALPHA = ${JSON.stringify(ALPHA)};
const at = (day) => '2026-11-' + String(day).padStart(2, '0') + 'T10:00:00Z';
const item = (kind, number, title, day) => ({
  reference: { kind, origin: ALPHA, owner: 'acme', name: 'app', number },
  title,
  url: ALPHA + '/acme/app/pulls/' + number,
  state: 'open',
  author: 'alice',
  labels: [],
  comments: 0,
  createdAt: at(1),
  updatedAt: at(day),
  pullRequest: { headBranch: 'b' + number, baseBranch: 'main', headOwner: 'acme', headName: 'app' },
});
const ITEMS = [
  item('pullRequest', 11, 'Add event stream', 12),
  item('pullRequest', 12, 'Fix flaky test', 10),
  item('pullRequest', 13, 'Speed up parser', 9),
];
export function activate(context) {
  context.subscriptions.add(context.forges.registerSource(${JSON.stringify(SOURCE)}, {
    async accounts() {
      return [{ origin: ALPHA, login: 'alice', credentialSource: 'cli-config', state: 'ready', owners: ['alice', 'acme'] }];
    },
    async claim() { return null; },
    async query(query) {
      if (failing()) throw new Error('alpha.e2e.test did not answer');
      const items = ITEMS.filter((entry) => entry.reference.kind === query.kind);
      return { items, totalCount: items.length };
    },
    async detail(ref) {
      const summary = ITEMS.find((entry) => entry.reference.number === ref.number);
      if (summary === undefined) throw new Error('no such item');
      return { summary, body: 'The body of #' + ref.number + '.', comments: [] };
    },
  }));
}
`;

const PACKAGE_JSON = JSON.stringify({
	name: 'terminay-e2e-forge-accounts',
	version: '1.0.0',
	type: 'module',
	exports: { '.': './dist/extension.js' },
	terminay: {
		manifestVersion: 1,
		id: 'dev.terminay.e2e-forge-accounts',
		displayName: 'E2E Forge Accounts extension',
		api: '^3.7.0',
		engines: { terminay: '>=1', node: '>=22' },
		entrypoint: 'dist/extension.js',
		permissions: ['forge-source'],
		contributes: {
			forgeSources: [
				{
					id: SOURCE,
					displayName: 'E2E Forge',
					kinds: ['pullRequest', 'issue'],
					allReach: 'readable',
				},
			],
		},
	},
});

function npmPackArchive(files: Readonly<Record<string, string>>): Buffer {
	const blocks: Buffer[] = [];
	for (const [path, contents] of Object.entries(files)) {
		const body = Buffer.from(contents);
		const header = Buffer.alloc(512);
		header.write(path, 0, 100, 'utf8');
		writeOctal(header, 100, 8, 0o644);
		writeOctal(header, 108, 8, 0);
		writeOctal(header, 116, 8, 0);
		writeOctal(header, 124, 12, body.length);
		writeOctal(header, 136, 12, 0);
		header.fill(0x20, 148, 156);
		header[156] = 0x30;
		header.write('ustar\0', 257, 6, 'ascii');
		header.write('00', 263, 2, 'ascii');
		writeOctal(header, 148, 8, header.reduce((sum, byte) => sum + byte, 0));
		blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	blocks.push(Buffer.alloc(1024));
	return gzipSync(Buffer.concat(blocks));
}

function writeOctal(target: Buffer, offset: number, length: number, value: number): void {
	const text = value.toString(8).padStart(length - 2, '0');
	target.write(`${text}\0 `, offset, length, 'ascii');
}

function listItem(page: Page, label: string) {
	return page
		.locator('.settings-list-column .settings-list-item')
		.filter({ has: page.locator('.settings-list-item-label', { hasText: label }) });
}


test('a failed refresh keeps the pull requests on show, says when they are from, and Retry clears it', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({ name: 'forge-stale' });
	const control = join(workspace.rootDir, 'forge-control.txt');
	await writeFile(control, 'ok', 'utf8');

	await test.step('install the fake forge extension', async () => {
		const settings = await appHarness.openSettingsWindow({ page: mainWindow, sectionId: 'extensions' });
		await listItem(settings, 'Install extension…').click();
		await settings.locator('input[type="file"][accept*=".tgz"]').setInputFiles({
			name: 'terminay-e2e-forge-accounts-1.0.0.tgz',
			mimeType: 'application/gzip',
			buffer: npmPackArchive({
				'package/package.json': PACKAGE_JSON,
				'package/dist/extension.js': extensionSource(control),
			}),
		});
		await settings.getByRole('button', { name: /Install on/u }).click();
		await expect(settings.getByRole('status').filter({ hasText: /was installed/u })).toBeVisible({ timeout: 30_000 });
		await settings.close();
	});

	const list = () => activeHome(mainWindow).locator('[data-forge-list="pullRequest"]');
	const rows = () => list().locator('[data-forge-row]');
	const stale = () => list().locator('[data-forge-stale]');
	const refresh = () => activeHome(mainWindow).locator('[data-forge-refresh]').first();

	await test.step('the list loads', async () => {
		await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
		await mainWindow.locator('[data-terminay-home-section-tab="pullRequests"]').click();
		await expectHomeSection(mainWindow, 'pullRequests');
		await expect(rows()).toHaveCount(3, { timeout: 30_000 });
		await expect(stale()).toHaveCount(0);
	});

	await test.step('a refresh the forge does not answer keeps the list and says how old it is', async () => {
		await writeFile(control, 'fail', 'utf8');
		await refresh().click();
		await expect(stale()).toBeVisible({ timeout: 30_000 });
		await expect(stale()).toContainText('These pull requests may be out of date');
		await expect(stale()).toContainText(/Last loaded Today \d\d:\d\d\./u);
		await expect(stale()).toContainText('alpha.e2e.test did not answer');
		// Everything that was loaded is still there, and still opens.
		await expect(rows()).toHaveCount(3);
		await expect(rows().first()).toContainText('Add event stream');
		await expect(list().locator('[data-forge-empty]')).toHaveCount(0);
		await testInfo.attach('pull-requests-stale', {
			body: await mainWindow.screenshot(),
			contentType: 'image/png',
		});
	});

	await test.step('a second failure changes nothing', async () => {
		await stale().getByRole('button', { name: 'Retry' }).click();
		await expect(refresh()).not.toHaveAttribute('aria-busy', 'true', { timeout: 30_000 });
		await expect(stale()).toBeVisible();
		await expect(rows()).toHaveCount(3);
	});

	await test.step('Retry that works clears the notice', async () => {
		await writeFile(control, 'ok', 'utf8');
		await stale().getByRole('button', { name: 'Retry' }).click();
		await expect(stale()).toHaveCount(0, { timeout: 30_000 });
		await expect(rows()).toHaveCount(3);
	});
});
