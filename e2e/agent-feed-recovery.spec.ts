import { reviewImage as shot } from './support/review-images';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from './fixtures';
import { typeInVisibleTerminal } from './support/terminal-input';

/**
 * A session source that fails, then comes back with one harness still starting,
 * then is wholly live. The fake extension reads what to do from a control file,
 * so each state lasts exactly as long as the test needs it to; the host's own
 * retries are what bring it back.
 */

const EXTENSION_ID = 'dev.terminay.e2e-feed';
const SOURCE_ID = `${EXTENSION_ID}/agents`;

const PACKAGE_JSON = JSON.stringify({
	name: 'terminay-e2e-agent-feed',
	version: '1.0.0',
	type: 'module',
	exports: { '.': './dist/extension.js' },
	terminay: {
		manifestVersion: 1,
		id: EXTENSION_ID,
		displayName: 'E2E agent feed',
		api: '^3.8.0',
		engines: { terminay: '>=1', node: '>=22' },
		entrypoint: 'dist/extension.js',
		permissions: ['agent-observation'],
		contributes: {
			agentSessionSources: [
				{
					id: SOURCE_ID,
					displayName: 'E2E agents',
					harnesses: [
						{ id: 'steady', displayName: 'Steady agent' },
						{ id: 'slow', displayName: 'Slow agent' },
					],
				},
			],
		},
	},
});

const extensionSource = (control: string) => `
import { readFileSync } from 'node:fs';
const mode = () => readFileSync(${JSON.stringify(control)}, 'utf8').trim();
export function activate(context) {
	context.agents.registerSessionSource(${JSON.stringify(SOURCE_ID)}, {
		start({ publisher, signal }) {
			if (mode() === 'fail') throw new Error('the fake source cannot start');
			publisher.reset([]);
			let last;
			const report = () => {
				const now = mode();
				if (now === last) return;
				last = now;
				publisher.readiness({ pending: now === 'pending' ? ['slow'] : [], failed: [] });
			};
			report();
			const timer = setInterval(report, 100);
			signal.addEventListener('abort', () => clearInterval(timer), { once: true });
		},
	});
}
`;

function npmPackArchive(files: Readonly<Record<string, string>>): Buffer {
	const blocks: Buffer[] = [];
	for (const [name, contents] of Object.entries(files)) {
		const body = Buffer.from(contents);
		const header = Buffer.alloc(512);
		const octal = (offset: number, length: number, value: number) =>
			header.write(
				`${value.toString(8).padStart(length - 2, '0')} \0`,
				offset,
				length,
				'ascii',
			);
		header.write(name, 0, 100, 'utf8');
		octal(100, 8, 0o644);
		octal(108, 8, 0);
		octal(116, 8, 0);
		octal(124, 12, body.length);
		octal(136, 12, 0);
		header.fill(0x20, 148, 156);
		header[156] = 0x30;
		header.write('ustar\0', 257, 6, 'ascii');
		header.write('00', 263, 2, 'ascii');
		octal(148, 8, header.reduce((sum, byte) => sum + byte, 0));
		blocks.push(header, body, Buffer.alloc((512 - (body.length % 512)) % 512));
	}
	blocks.push(Buffer.alloc(1024));
	return gzipSync(Buffer.concat(blocks));
}

// @covers extension-platform: Session source state in Extensions
// @covers terminal-activity-signals: Unknown activity presentation
// @covers terminal-activity-signals: Unknown activity while agent observation is unsettled
test('a lost agent feed reads as Reconnecting and unknown, and recovers by itself', async ({
	appHarness,
	createWorkspace,
	mainWindow,
	tempDir,
}, testInfo) => {
	// A real extension install precedes the host's recovery backoff. Give the
	// 90s recovery assertion room to run after a cold Desktop launch.
	test.setTimeout(240_000);
	await createWorkspace({ name: 'agent-feed' });
	const control = path.join(tempDir, 'agent-feed.control');
	const set = async (mode: 'fail' | 'pending' | 'ok') => {
		// A host retry can read between truncate and write. An empty value
		// would signal full readiness before the slow harness is ready.
		await writeFile(`${control}.next`, mode);
		await rename(`${control}.next`, control);
	};
	await set('fail');

	const tabIndicator = (state: string) =>
		mainWindow.locator(
			`.project-workspace--active .terminal-tab-content .agent-status-indicator[data-agent-state="${state}"]`,
		);
	// A command that prints nothing is all an idle agent looks like from outside.
	await typeInVisibleTerminal(mainWindow, 'sleep 600\n');
	await expect(tabIndicator('working')).toBeVisible({ timeout: 60_000 });

	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'extensions',
	});
	const item = settings.locator('.settings-list-column .settings-list-item', {
		hasText: 'E2E agent feed',
	});
	const row = (harness: string) =>
		settings.locator(`[data-harness-switch="${SOURCE_ID}/${harness}"]`);
	// An open extension replaces the list; its back link returns to it.
	const back = () => settings.locator('.settings-shell .tds-back').click();

	await test.step('a source that cannot start reads as Reconnecting, not On', async () => {
		await settings.getByRole('button', { name: 'Install extension…', exact: true }).click();
		await settings
			.locator('input[type="file"][accept*=".tgz"]')
			.setInputFiles({
				name: 'terminay-e2e-agent-feed-1.0.0.tgz',
				mimeType: 'application/gzip',
				buffer: npmPackArchive({
					'package/package.json': PACKAGE_JSON,
					'package/dist/extension.js': extensionSource(control),
				}),
			});
		await settings.getByRole('button', { name: /Install on/u }).click();
		await expect(settings.getByRole('status').filter({ hasText: /was installed/u })).toBeVisible({ timeout: 60_000 });
		// The install page replaced the list: back to it, where the new extension is listed.
		await back();
		await expect(item).toContainText('Reconnecting', { timeout: 60_000 });
		await item.click();
		await expect(
			settings.getByRole('article').getByRole('status'),
		).toHaveText('Working, reconnecting');
		await shot(settings, testInfo, 'extension-reconnecting');
	});

	await test.step('the quiet terminal is unknown, not working', async () => {
		await expect(tabIndicator('unknown')).toBeVisible();
		await expect(tabIndicator('unknown')).toHaveAttribute(
			'aria-label',
			'Terminal activity unknown',
		);
		await expect(tabIndicator('working')).toHaveCount(0);
		await shot(mainWindow, testInfo, 'terminal-unknown');
	});

	await test.step('the host retries, and only the slow harness is named', async () => {
		await set('pending');
		await back();
		await expect(item).toContainText('On', { timeout: 90_000 });
		await item.click();
		await expect(row('slow')).toContainText('Starting…');
		await expect(row('steady')).not.toContainText('Starting…');
		await expect(tabIndicator('unknown')).toBeVisible();
		await shot(settings, testInfo, 'extension-harness-starting');
	});

	await test.step('once live, the terminal is working again and nothing read as finished', async () => {
		await set('ok');
		await expect(row('slow')).not.toContainText('Starting…');
		await expect(tabIndicator('working')).toBeVisible();
		await expect(tabIndicator('unknown')).toHaveCount(0);
		await expect(tabIndicator('done')).toHaveCount(0);
		await shot(settings, testInfo, 'extension-on');
		await shot(mainWindow, testInfo, 'terminal-recovered');
	});
});
