import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { chromium } from 'playwright';

// What takes the place of a width cap: content fills its pane, and what cannot
// fit is cut or shrunk inside it. Chromium lays out the app's own styles.

const SHEETS = [
	'packages/design-system/src/styles.css',
	'src/App.css',
	'src/workspace/homeView.css',
	'src/workspace/bots/bots.css',
	'src/workspace/bots/botPanels.css',
	'src/forge/forge.css',
	'src/components/file-viewer/fileViewer.css',
	'src/components/folders/foldersTree.css',
	'src/components/settings/ImportExportCategory.css',
];
const LONG = 'quarterly-infrastructure-cost-report-2026-12-20-final-reviewed-by-everyone-concerned';
const picture = (width, height) =>
	`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="red"/></svg>`)}`;

let browser;
let css;
before(async () => {
	browser = await chromium.launch();
	css = (await Promise.all(SHEETS.map((path) => readFile(path, 'utf8')))).join('\n').replace(/@import[^;]+;/g, '');
});
after(() => browser.close());

/** The box of every element `selector` matches, inside a pane this wide. */
async function boxes(html, selector, width, height = 900) {
	const page = await browser.newPage({ viewport: { width, height } });
	try {
		await page.setContent(`<!doctype html><style>${css}\nhtml,body{margin:0}*{animation:none!important}</style><div id="pane" class="bots-ui tds-dark" style="position:relative">${html}</div>`);
		await page.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
		return await page.locator(selector).evaluateAll((all) =>
			all.map((each) => {
				const { left, right, width: w, height: h } = each.getBoundingClientRect();
				return { left, right, width: w, height: h };
			}));
	} finally {
		await page.close();
	}
}
const near = (actual, expected, message) =>
	assert.ok(Math.abs(actual - expected) <= 2, `${message}: ${actual}, not ${expected}`);

// @covers bot-message-log: Inline video attachments
test('a tall video keeps its shape, and a wide one is as wide as its message', async () => {
	const video = (ratio) => `<ul class="bots-msg__files"><li class="bots-msg__file--video"><div class="bots-video-line"><div class="bots-video" style="--bots-video-ratio:${ratio}"></div></div></li></ul>`;
	const [tall] = await boxes(video(0.5), '.bots-video', 800);
	near(tall.height, 630, 'a tall video is 70% of the window tall');
	near(tall.width, 315, 'and half as wide');
	const [wide] = await boxes(video(2), '.bots-video', 800);
	near(wide.width, 800, 'a wide video fills the message');
	near(wide.height, 400, 'in its own shape');
});

// @covers design-system: Content fills its pane
test('a picture shrinks to its line, a small one keeps its size, and a percentage is of the line', async () => {
	const preview = (image) => `<div class="file-preview-markdown"><p style="margin:0"><span class="file-preview-markdown__image"><span>${image}</span></span></p></div>`;
	const message = (image) => `<div class="bots-md"><p style="margin:0"><span class="bots-inline-image__box">${image.replace('<img', '<img class="bots-inline-image"')}</span></p></div>`;
	const forge = (image) => `<div class="forge-md"><p style="margin:0"><span class="forge-md__image-box">${image.replace('<img', '<img class="forge-md__image"')}</span></p></div>`;
	const pane = async (html) => (await boxes(html, 'p', 600))[0].width;
	for (const [name, wrap] of [['a document', preview], ['a message', message], ['a pull request', forge]]) {
		const room = await pane(wrap(''));
		const [wide] = await boxes(wrap(`<img src="${picture(2000, 100)}">`), 'img', 600);
		near(wide.width, room, `a wide picture in ${name}`);
		near(wide.width / wide.height, 20, `its shape in ${name}`);
		const [small] = await boxes(wrap(`<img src="${picture(120, 80)}">`), 'img', 600);
		near(small.width, 120, `a small picture in ${name}`);
		near(small.height, 80, `its height in ${name}`);
	}
	const room = await pane(preview(''));
	for (const share of [50, 100]) {
		const [image] = await boxes(preview(`<img src="${picture(200, 100)}" width="${share}%">`), 'img', 600);
		near(image.width, (room * share) / 100, `width="${share}%"`);
	}
});

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test('thumbnails keep their size in any pane, share a line and wrap inside it', async () => {
	const thumb = (width, height) => `<img class="bots-thumb" width="${width}" height="${height}" src="${picture(width * 9, height * 9)}">`;
	const four = `<div class="tds-root bots-md"><p>${[[100, 56], [56, 100], [100, 100], [100, 67]].map((size) => thumb(...size)).join(' ')}</p></div>`;
	for (const [pane, height, lines] of [[800, 900, 1], [800, 300, 1], [300, 900, 2]]) {
		const shown = await boxes(four, '.bots-thumb', pane, height);
		assert.deepEqual(shown.map((box) => [box.width, box.height]), [[100, 56], [56, 100], [100, 100], [100, 67]], `in ${pane} by ${height}`);
		assert.equal(shown.filter((box) => box.left === 0).length, lines, `lines in ${pane}px`);
		for (const box of shown) assert.ok(box.right <= pane, `a thumbnail ends at ${box.right} in ${pane}px`);
	}
	for (const [size, box] of [[[100, 3], [100, 32]], [[3, 100], [32, 100]]]) {
		const [strip] = await boxes(`<div class="tds-root bots-md"><p>${thumb(...size)}</p></div>`, '.bots-thumb', 390);
		assert.deepEqual([strip.width, strip.height], box, 'a strip can be pressed');
	}
});

// @covers design-system: Content fills its pane
test('a long name is cut inside its pane and leaves its neighbours their room', async () => {
	const [title] = await boxes(`<div class="tds-page"><div class="tds-hd"><button class="tds-back"><span class="tds-cut">${LONG}</span></button><span class="tds-back-sep">/</span><h2 class="tds-hd-title tds-cut">Memories</h2></div></div>`, '.tds-hd-title', 390);
	assert.ok(title.width >= 140 && title.right <= 390, `a title beside a long parent is ${title.width}px wide`);

	const [chip] = await boxes(`<ul class="bots-msg__files"><li><button class="bots-file-chip"><span class="bots-file-chip__text"><span class="bots-file-chip__name">${LONG}.pdf</span></span></button></li></ul>`, '.bots-file-chip', 390);
	assert.ok(chip.right <= 390, `a file chip ends at ${chip.right}`);

	const [label] = await boxes(`<div class="import-export__column" style="display:flex;width:160px"><div class="import-export__column-label">${LONG}</div></div>`, '.import-export__column-label', 390);
	assert.ok(label.left >= 0 && label.right <= 160, 'a server name stays in its column');

	const [details] = await boxes(`<div class="folders-tree-details" style="left:8px;top:0"><dl class="folders-tree-details__lines"><dt>Branch</dt><dd>${LONG}${LONG}</dd></dl></div>`, '.folders-tree-details', 390);
	assert.ok(details.right <= 384, `folder details end at ${details.right}`);

	const [drag] = await boxes(`<div class="file-explorer-tree-drag-preview" style="left:100px;top:0"><span>${LONG}${LONG}</span></div>`, '.file-explorer-tree-drag-preview', 390);
	assert.ok(drag.right <= 384, `a dragged file's name ends at ${drag.right}`);
});

// @covers bot-triggers: Trigger table and editor sheet
test("a trigger's last reason has room for its words", async () => {
	const [reason] = await boxes('<table><tr><td><span>Skipped</span><span class="bots-trigrow__reason">Skipped because a session was already running</span></td></tr></table>', '.bots-trigrow__reason', 900);
	assert.ok(reason.width >= 150, `the reason is ${reason.width}px wide`);
});

// @covers design-system: Content fills its pane
test('a long tab name is cut before its close button, and short tabs keep their size', async () => {
	for (const [content, title, close] of [['terminal-tab-content', 'terminal-tab-title', 'terminal-tab-close'], ['home-tab', 'home-tab__title', 'home-tab__close']]) {
		const tab = (name) => `<div class="dv-tab"><div class="dv-tab-content"><div class="${content}"><span class="${title}">${name}</span><button class="${close}" style="width:20px;flex:none">x</button></div></div></div>`;
		const strip = (...names) => `<div class="workspace"><div class="dv-tabs-container" style="width:500px;height:30px!important">${names.map(tab).join('')}</div></div>`;
		const closes = await boxes(strip(LONG + LONG, 'Terminal 2'), `.${close}`, 800);
		assert.equal(closes.length, 2);
		for (const box of closes) assert.ok(box.right <= 500, `${content}: a close button ends at ${box.right}`);
		const [, short] = await boxes(strip('One', 'Two'), '.dv-tab', 800);
		near(short.width, 120, `${content}: a short tab`);
	}
});

// @covers design-system: Content fills its pane
test('a dialog shrinks to a narrow window whatever it holds', async () => {
	for (const dialog of ['bots-dialog', 'bots-sheet', 'bots-trigsheet__panel', 'project-edit-modal']) {
		const [box] = await boxes(`<div style="display:flex;justify-content:center;width:100vw"><div class="${dialog}"><div style="white-space:nowrap;overflow:auto">${LONG}${LONG}</div></div></div>`, `.${dialog}`, 320);
		assert.ok(box.left >= 0 && box.right <= 320, `${dialog} spans ${box.left} to ${box.right}`);
	}
});

// @covers design-system: Content fills its pane
test("the app's own start and recovery pages never scroll sideways", async () => {
	for (const [path, open, close] of [['electron/canonicalLaunchRecovery.ts', '<style>html{', '</style>'], ['electron/startupLoadingDocument.ts', '<style>:root{', '</style>']]) {
		const source = await readFile(path, 'utf8');
		const start = source.indexOf(open) + '<style>'.length;
		const style = source.slice(start, source.indexOf(close, start));
		const page = await browser.newPage({ viewport: { width: 320, height: 600 } });
		try {
			await page.setContent(`<!doctype html><style>${style}</style><main class="panel"><h1>Terminay could not open this workspace</h1></main><div class="phases"><p class="phase" style="display:block">${LONG}${LONG}</p></div>`);
			const wide = await page.evaluate(() => [...document.querySelectorAll('.panel, .phase')].filter((each) => each.getBoundingClientRect().right > window.innerWidth).map((each) => each.className));
			assert.deepEqual(wide, [], path);
			assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path);
		} finally {
			await page.close();
		}
	}
});
