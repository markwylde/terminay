import { deflateSync, gzipSync } from 'node:zlib';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';
import { activeHome, expectHomeSection } from './support/home-tabs';

/**
 * An issue's body renders as Markdown with its forge-hosted images (issue
 * #877). A fake forge extension, uploaded through Settings › Extensions, serves
 * one issue whose body is Gitea-style Markdown with an `<img>` attachment tag,
 * and answers that attachment through its `image()` call; an image on another
 * origin is shown as a link and never fetched.
 */

test.describe.configure({ timeout: 300_000 });

const ORIGIN = 'https://forge.e2e.test';
const SOURCE = 'dev.terminay.e2e-forge-markdown/forge';
const ATTACHMENT = `${ORIGIN}/acme/app/attachments/943b201c`;
const FIXTURE_WIDTH = 640;

/**
 * A 640×360 PNG drawn as a stand-in screenshot: a title bar and coloured rows
 * over a fine grain. The grain keeps it from compressing, so at several
 * hundred KiB it is larger than one extension message and far larger than a
 * protocol header, as a real screenshot is.
 */
function fixturePng(): Buffer {
	const width = FIXTURE_WIDTH;
	const height = 360;
	const rows: Buffer[] = [];
	let seed = 877;
	const grain = () => {
		seed ^= seed << 13;
		seed >>>= 0;
		seed ^= seed >>> 17;
		seed ^= seed << 5;
		seed >>>= 0;
		return seed & 15;
	};
	for (let y = 0; y < height; y++) {
		const row = Buffer.alloc(1 + width * 3);
		for (let x = 0; x < width; x++) {
			let colour: [number, number, number] = [24, 28, 36];
			if (y < 36) colour = [52, 60, 76];
			else if (x > 32 && x < width - 32 && y % 64 > 46 && y % 64 < 58)
				colour = [
					[87, 140, 219],
					[87, 219, 140],
					[219, 87, 87],
				][Math.floor(y / 64) % 3] as [number, number, number];
			row.set(
				[colour[0] + grain(), colour[1] + grain(), colour[2] + grain()],
				1 + x * 3,
			);
		}
		rows.push(row);
	}
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const crc = Buffer.alloc(4);
		crc.writeUInt32BE(crc32(body));
		return Buffer.concat([length, body, crc]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(Buffer.concat(rows))),
		chunk('IEND', Buffer.alloc(0)),
	]);
}

function crc32(bytes: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++)
			crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
	}
	return (crc ^ 0xffffffff) >>> 0;
}

const BODY = [
	'<!-- Describe the bug -->',
	'## Steps',
	'',
	'Open the **Issues** view and pick:',
	'',
	'- the first issue',
	'- its `body`',
	'',
	'<img width="1648" alt="CleanShot.png" src="attachments/943b201c">',
	'',
	'It should format the markdown and display the images. See ![the chart](https://images.e2e.test/chart.png).',
].join('\n');

const EXTENSION_SOURCE = `
const ORIGIN = ${JSON.stringify(ORIGIN)};
const PNG = Buffer.from(${JSON.stringify(fixturePng().toString('base64'))}, 'base64');
const ISSUE = {
  reference: { kind: 'issue', origin: ORIGIN, owner: 'acme', name: 'app', number: 877 },
  title: 'Git issues view is not formatted and shows no attachments',
  url: ORIGIN + '/acme/app/issues/877',
  state: 'open',
  author: 'alice',
  labels: [],
  comments: 1,
  createdAt: '2026-12-05T10:00:00Z',
  updatedAt: '2026-12-05T11:00:00Z',
};
globalThis.imageRequests = [];

export function activate(context) {
  context.subscriptions.add(context.forges.registerSource(${JSON.stringify(SOURCE)}, {
    async accounts() {
      return [{ origin: ORIGIN, login: 'alice', credentialSource: 'cli-config', state: 'ready', owners: ['alice', 'acme'] }];
    },
    async claim() {
      return null;
    },
    async query(query) {
      const items = query.kind === 'issue' && query.origin === ORIGIN ? [ISSUE] : [];
      return { items, totalCount: items.length };
    },
    async detail(ref) {
      if (ref.number !== 877) throw new Error('no such item');
      return {
        summary: ISSUE,
        body: ${JSON.stringify(BODY)},
        comments: [{ author: 'bob', createdAt: '2026-12-05T10:30:00Z', body: 'Same here, *with* a [link](https://example.com/x).' }],
      };
    },
    async image(ref, url) {
      if (url !== ${JSON.stringify(ATTACHMENT)}) throw new Error('not an attachment of this issue');
      return { mediaType: 'image/png', bytes: PNG };
    },
  }));
}
`;

const PACKAGE_JSON = JSON.stringify({
	name: 'terminay-e2e-forge-markdown',
	version: '1.0.0',
	type: 'module',
	exports: { '.': './dist/extension.js' },
	terminay: {
		manifestVersion: 1,
		id: 'dev.terminay.e2e-forge-markdown',
		displayName: 'E2E Forge Markdown extension',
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
		writeOctal(
			header,
			148,
			8,
			header.reduce((sum, byte) => sum + byte, 0),
		);
		blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	blocks.push(Buffer.alloc(1024));
	return gzipSync(Buffer.concat(blocks));
}

function writeOctal(
	target: Buffer,
	offset: number,
	length: number,
	value: number,
): void {
	const text = value.toString(8).padStart(length - 2, '0');
	target.write(`${text} \0`, offset, length, 'ascii');
}

function listItem(page: Page, label: string) {
	return page
		.locator('.settings-list-column .settings-list-item')
		.filter({
			has: page.locator('.settings-list-item-label', { hasText: label }),
		});
}

async function shot(
	page: Page,
	testInfo: TestInfo,
	name: string,
): Promise<void> {
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

test('forge item Markdown: an issue body is formatted and shows its attached image', async ({
	appHarness,
	createWorkspace,
	mainWindow,
}, testInfo) => {
	expect(
		fixturePng().byteLength,
		'the fixture must exceed one extension message',
	).toBeGreaterThan(256 * 1024);
	await createWorkspace({ name: 'forge-markdown' });

	await test.step('install the fake forge extension', async () => {
		const settings = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'extensions',
		});
		await listItem(settings, 'Install extension…').click();
		await settings.locator('input[type="file"][accept*=".tgz"]').setInputFiles({
			name: 'terminay-e2e-forge-markdown-1.0.0.tgz',
			mimeType: 'application/gzip',
			buffer: npmPackArchive({
				'package/package.json': PACKAGE_JSON,
				'package/dist/extension.js': EXTENSION_SOURCE,
			}),
		});
		await settings.getByRole('button', { name: /Install on/u }).click();
		await expect(
			settings.getByRole('status').filter({ hasText: /was installed/u }),
		).toBeVisible({ timeout: 30_000 });
		await settings.close();
	});

	const detail = () =>
		activeHome(mainWindow).locator('[data-forge-detail="877"]');
	const description = () => detail().locator('[data-forge-body="true"]');

	await test.step('open the issue from Home › Issues', async () => {
		await mainWindow.getByRole('button', { name: 'Home', exact: true }).click();
		await mainWindow
			.locator('[data-terminay-home-section-tab="issues"]')
			.click();
		await expectHomeSection(mainWindow, 'issues');
		const row = activeHome(mainWindow).locator(
			'[data-forge-list="issue"] [data-forge-row="877"]',
		);
		await expect(row).toBeVisible({ timeout: 30_000 });
		await row.click();
		await expect(description()).toBeVisible({ timeout: 30_000 });
		await expect(description()).toContainText('It should format the markdown');
		// Give the image a moment to arrive, then record what the pane shows
		// before asserting, so a run on unchanged code still captures it.
		await description()
			.locator('img')
			.first()
			.waitFor({ timeout: 10_000 })
			.catch(() => undefined);
		await detail()
			.locator('section[aria-label="Description"]')
			.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		await shot(mainWindow, testInfo, 'issue-877-detail');
	});

	await test.step('the body is Markdown, with no markers, comments, or tags as text', async () => {
		await expect(description().locator('h2')).toHaveText('Steps');
		await expect(description().locator('strong')).toHaveText('Issues');
		await expect(description().locator('li')).toHaveText([
			'the first issue',
			'its body',
		]);
		await expect(description().locator('code')).toHaveText('body');
		await expect(description()).not.toContainText('## Steps');
		await expect(description()).not.toContainText('<img');
		await expect(description()).not.toContainText('Describe the bug');
		await expect(detail().locator('.forge-comment em')).toHaveText('with');
	});

	await test.step('the attachment is loaded through the forge source and shown inline', async () => {
		const image = description().locator('img[alt="CleanShot.png"]');
		await expect(image).toBeVisible({ timeout: 15_000 });
		await expect(image).toHaveAttribute('src', /^blob:/u);
		await expect(image).toHaveAttribute('data-forge-image', ATTACHMENT);
		const size = await image.evaluate((element: HTMLImageElement) => ({
			natural: element.naturalWidth,
			shown: element.getBoundingClientRect().width,
			card: (
				element.closest('[data-forge-body]') as HTMLElement
			).getBoundingClientRect().width,
		}));
		expect(size.natural).toBe(FIXTURE_WIDTH);
		expect(size.shown).toBeLessThanOrEqual(size.card);
	});

	await test.step('an image on another origin is a link and is never loaded', async () => {
		const link = description().locator('a.forge-md__image-link');
		await expect(link).toHaveText('the chart');
		await expect(link).toHaveAttribute(
			'href',
			'https://images.e2e.test/chart.png',
		);
		await expect(description().locator('img[alt="the chart"]')).toHaveCount(0);
	});
});
