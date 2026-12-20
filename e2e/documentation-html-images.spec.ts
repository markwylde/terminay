import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	advanceRendererClock,
	holdRendererClock,
	installRendererClock,
	releaseRendererClock,
} from './support/renderer-clock';
import {
	fileExplorerItem,
	openFileExplorer,
	selectFileView,
	setProjectRoot,
} from './support/ui';

const square = (fill: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" rx="6" fill="${fill}"/></svg>`;

/**
 * The README a project keeps in a subfolder, sizing and placing its images
 * with raw `<img>` tags: self-closing and not, relative to the file's folder
 * and to the folder above, unquoted, inside a paragraph, in a centred HTML
 * block, and from the web.
 */
const tags = {
	selfClosing: '<img src="images/shot.svg" width="160" height="80" alt="Self closing" />',
	open: "<img src='./images/shot.svg' alt='Open tag' width=120>",
	inline: '<img src="../logo.svg" alt="Inline logo" height="20">',
	centred: '<img src="images/shot.svg" alt="Centred" width="80" />',
	remote: '<img src="https://example.invalid/badge.svg" alt="Remote badge" />',
	multiLine: '<img\n  src="images/shot.svg"\n  alt="Multi line"\n  width=60\n/>',
	bold: '**Bold <img src="../logo.svg" alt="Bold logo" height="16"> text**',
	rootRelative: '<img src="/logo.svg" alt="Root logo" height="24">',
	wide: '<img src="images/shot.svg" alt="Wide" width="1600" height="800">',
};
const README = [
	'# HTML images',
	'',
	tags.selfClosing,
	'',
	tags.open,
	'',
	`Made with ${tags.inline} by the team.`,
	'',
	'<p align="center">',
	`  ${tags.centred}`,
	'</p>',
	'',
	tags.remote,
	'',
	tags.multiLine,
	'',
	tags.bold,
	'',
	tags.rootRelative,
	'',
	'Edit here.',
	'',
	tags.wide,
	'',
].join('\n');

const local = [
	'Self closing',
	'Open tag',
	'Inline logo',
	'Centred',
	'Multi line',
	'Bold logo',
	'Root logo',
	'Wide',
];

/** A wide image fits its pane and keeps its 2:1 shape. */
async function expectScaledToFit(image: Locator, pane: Locator): Promise<void> {
	await expect
		.poll(async () => {
			const box = await image.boundingBox();
			const paneBox = await pane.boundingBox();
			if (!box || !paneBox) return 'not laid out';
			if (box.width > paneBox.width + 1) return `wider than pane: ${box.width}`;
			return Math.abs(box.height - box.width / 2) <= 2 ? 'fits' : `${box.width}x${box.height}`;
		})
		.toBe('fits');
}

async function expectLoaded(image: Locator): Promise<void> {
	await expect(image).toBeVisible();
	await expect
		.poll(() =>
			image.evaluate(
				(element) =>
					(element as HTMLImageElement).complete &&
					(element as HTMLImageElement).naturalWidth > 0,
			),
		)
		.toBe(true);
}

/** The rendered height in CSS pixels, so a `height` attribute is honoured. */
async function renderedHeight(image: Locator): Promise<number> {
	return Math.round((await image.boundingBox())?.height ?? 0);
}

async function settleAutosave(page: Page): Promise<void> {
	await holdRendererClock(page);
	await advanceRendererClock(page, 2_500);
	await releaseRendererClock(page);
}

// @covers documentation-sidebar-and-editor: HTML images in Markdown open as images
// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
// @covers file-viewer: Markdown preview renders HTML images
// @covers file-viewer: Markdown preview HTML image attributes
test('HTML image tags render in Document and Preview, and save unchanged', async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({
		name: 'documentation-html-images',
		seed: {
			directories: ['docs/images'],
			files: {
				'docs/README.md': README,
				'docs/images/shot.svg': square('#3b82f6'),
				'logo.svg': square('#f97316'),
			},
		},
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await fileExplorerItem(mainWindow, 'docs').click();
	await installRendererClock(mainWindow);
	await fileExplorerItem(mainWindow, 'README.md').dblclick();

	const editor = mainWindow.locator('.documentation-editor:visible');
	await expect(editor.getByRole('heading', { name: 'HTML images' })).toBeVisible();
	await expect(editor).not.toContainText('Editor parser error');
	const content = editor.locator('.documentation-editor__content');
	for (const alt of local)
		await expectLoaded(content.locator(`img[alt="${alt}"]`));
	await expect(content.locator('img[alt="Self closing"]')).toHaveAttribute('width', '160');
	await expect(content.locator('img[alt="Open tag"]')).toHaveAttribute('width', '120');
	// MDXEditor swaps an unreachable source for its broken-image picture.
	await expect(content.locator('img[alt="Remote badge"]')).toHaveCount(1);
	await expect.poll(() => renderedHeight(content.locator('img[alt="Inline logo"]'))).toBe(20);
	await expectScaledToFit(content.locator('img[alt="Wide"]'), content);
	// One narrower than the canvas keeps its own size.
	expect((await content.locator('img[alt="Self closing"]').boundingBox())?.width).toBe(160);
	await expect(content).not.toContainText('<img');
	for (const scheme of ['light', 'dark'] as const) {
		await mainWindow.emulateMedia({ colorScheme: scheme });
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', `document-${scheme}.png`),
		});
	}
	await mainWindow.emulateMedia({ colorScheme: 'light' });

	// Opening writes nothing; an edit elsewhere saves every tag as written.
	await settleAutosave(mainWindow);
	expect(await workspace.readText('docs/README.md')).toBe(README);
	await content.getByText('Edit here.', { exact: true }).click();
	await mainWindow.keyboard.press('End');
	await mainWindow.keyboard.type(' Edited');
	await settleAutosave(mainWindow);
	await expect
		.poll(() => workspace.readText('docs/README.md'))
		.toContain('Edit here. Edited');
	const saved = await workspace.readText('docs/README.md');
	for (const tag of Object.values(tags)) expect(saved).toContain(tag);

	await selectFileView(mainWindow, 'Preview');
	const preview = mainWindow.locator('.file-preview-markdown:visible');
	await expect(preview).toContainText('Made with');
	await expect(preview).not.toContainText('<img');
	for (const alt of local) await expectLoaded(preview.locator(`img[alt="${alt}"]`));
	await expect(preview.locator('img[alt="Self closing"]')).toHaveAttribute('width', '160');
	await expect(preview.locator('img[alt="Inline logo"]')).toHaveAttribute('height', '20');
	await expect.poll(() => renderedHeight(preview.locator('img[alt="Inline logo"]'))).toBe(20);
	await expectScaledToFit(preview.locator('img[alt="Wide"]'), preview);
	expect((await preview.locator('img[alt="Self closing"]').boundingBox())?.width).toBe(160);
	await expect(preview.locator('img[alt="Remote badge"]')).toHaveAttribute(
		'src',
		'https://example.invalid/badge.svg',
	);
	for (const scheme of ['light', 'dark'] as const) {
		await mainWindow.emulateMedia({ colorScheme: scheme });
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', `preview-${scheme}.png`),
		});
	}
	await mainWindow.emulateMedia({ colorScheme: 'light' });
});
