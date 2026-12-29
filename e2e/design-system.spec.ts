import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { build } from 'esbuild';
import { test } from './support/isolated-test';
import { keepReviewImages, reviewImage, saveReviewImage } from './support/review-images';
import { expectBleedsIntoButton } from './support/joined-menu';

/**
 * The design system's layout contract, measured on its own components in the
 * kitchen sink: one left edge, sizes by pointer, and overlays that hold focus.
 */

let directory = '';
let url = '';

test.describe.configure({ mode: 'default' });

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), 'terminay-design-system-'));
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

async function open(page: Page, entry: string, width: number, touch = false) {
	await page.setViewportSize({ width: Math.max(width, 400), height: 820 });
	if (page.url() !== 'about:blank') await page.goto('about:blank');
	await showEntry(page, entry, width, touch);
}

async function showEntry(page: Page, entry: string, width: number, touch: boolean) {
	await page.goto(`${url}#/${entry}?w=${width}&touch=${touch ? 1 : 0}`);
	await expect(
		page.locator(`[data-entry="${entry}"] .tds-page`).first(),
	).toBeVisible();
}

/** Every part that must start on the edge, and how far from it each one starts. */
function measure(page: Page) {
	return page.evaluate(() => {
		const found: string[] = [];
		const frame = document.querySelector('.ks-frame') as HTMLElement;
		const from = (element: Element) =>
			(
				element.closest('.tds-pane, .tds-page') as HTMLElement
			).getBoundingClientRect().left;
		const edge = frame.clientWidth < 600 ? 16 : 24;
		const textLeft = (element: Element) => {
			const style = getComputedStyle(element);
			return (
				element.getBoundingClientRect().left +
				parseFloat(style.paddingLeft) +
				parseFloat(style.borderLeftWidth)
			);
		};
		const check = (
			element: Element,
			left: number,
			want: number,
			what: string,
		) => {
			if ((element as HTMLElement).offsetParent === null) return;
			const off = left - from(element) - want;
			if (Math.abs(off) > 0.6)
				found.push(
					`${what} "${element.textContent?.trim().slice(0, 24)}" is ${off.toFixed(1)}px off`,
				);
		};
		const all = (selector: string) =>
			[...frame.querySelectorAll(selector)].filter(
				(element) =>
					!element.closest(
						'.tds-layer, .tds-tree-row, .tds-toast, .tds-table, .ks-terminal',
					),
			);
		for (const element of all(
			'.tds-sec, .tds-label, .tds-help, .tds-msg, .tds-text, .tds-empty',
		))
			check(element, textLeft(element), edge, 'text');
		for (const element of all('.tds-hd')) {
			const first = element.firstElementChild as HTMLElement;
			// A back link's chevron has its ink on the edge; its box starts before it.
			if (first.matches('.tds-back'))
				check(
					first,
					first.querySelector('span')?.getBoundingClientRect().left ?? 0,
					edge + 17.5,
					'back link',
				);
			else check(first, first.getBoundingClientRect().left, edge, 'header');
		}
		for (const element of all('.tds-row')) {
			const slot = element.querySelector(':scope > .tds-slot');
			const title = element.querySelector('.tds-row-title') as HTMLElement;
			if (slot) check(slot, slot.getBoundingClientRect().left, edge, 'mark');
			check(
				title,
				title.getBoundingClientRect().left,
				slot ? edge + 28 : edge,
				'label',
			);
		}
		for (const element of all('.tds-banner')) {
			const slot = element.querySelector(':scope > .tds-slot');
			const words = element.querySelector('.tds-banner-text') as HTMLElement;
			if (slot) check(slot, slot.getBoundingClientRect().left, edge, 'banner mark');
			check(words, words.getBoundingClientRect().left, slot ? edge + 28 : edge, 'banner words');
		}
		for (const element of all('.tds-notification')) {
			const slot = element.querySelector(':scope > .tds-slot') as HTMLElement;
			const title = element.querySelector('.tds-notification-title') as HTMLElement;
			check(slot, slot.getBoundingClientRect().left, edge, 'mark');
			check(title, title.getBoundingClientRect().left, edge + 28, 'label');
		}
		// In a card a field is a box inside the row, or at the row's end: its label holds the edge.
		for (const element of all('.tds-input'))
			if (!element.closest('.tds-card')) check(element, textLeft(element), edge, 'field text');
		for (const element of all('.tds-choice-label'))
			check(
				element,
				element.getBoundingClientRect().left,
				edge,
				'choice label',
			);
		for (const element of all('.tds-actions')) {
			const first = element.firstElementChild;
			if (first)
				check(first, first.getBoundingClientRect().left, edge, 'button');
		}
		// A dialog's buttons end on its verb, at the trailing edge of its content (rule 30).
		for (const element of document.querySelectorAll('.tds-dialog-actions')) {
			const last = element.lastElementChild;
			const box = element.closest('.tds-dialog') as HTMLElement | null;
			if (!last || !box || (last as HTMLElement).offsetParent === null) continue;
			const content =
				box.getBoundingClientRect().right -
				parseFloat(getComputedStyle(box).paddingRight) -
				parseFloat(getComputedStyle(box).borderRightWidth);
			const off = last.getBoundingClientRect().right - content;
			if (Math.abs(off) > 0.6)
				found.push(`dialog button "${last.textContent?.trim().slice(0, 24)}" is ${off.toFixed(1)}px off the trailing edge`);
		}
		for (const element of all('.tds-tabs')) {
			const first = element.firstElementChild;
			if (first) check(first, first.getBoundingClientRect().left, edge, 'tab');
		}
		for (const element of all('.tds-find > .tds-slot'))
			check(element, element.getBoundingClientRect().left, edge, 'search mark');
		// The trailing edge is a ruler too (rule 3): a header's last action, a
		// group's summary and a card's status end where the page's edge is.
		// Measured inside the page's scroller, so a scrollbar that takes width
		// is not counted as page.
		const to = (element: Element) => {
			const page = element.closest('.tds-pane, .tds-page') as HTMLElement;
			const scroller = element.closest('.tds-page-in') as HTMLElement | null;
			const box = scroller && page.contains(scroller) ? scroller : page;
			return box.getBoundingClientRect().left + box.clientWidth;
		};
		const trailing = (element: Element, right: number, what: string) => {
			if ((element as HTMLElement).offsetParent === null) return;
			const off = right - (to(element) - edge);
			if (Math.abs(off) > 0.6)
				found.push(
					`${what} "${element.textContent?.trim().slice(0, 24)}" is ${off.toFixed(1)}px off the trailing edge`,
				);
		};
		const contentRight = (element: Element) => {
			const style = getComputedStyle(element);
			return (
				element.getBoundingClientRect().right -
				parseFloat(style.paddingRight) -
				parseFloat(style.borderRightWidth)
			);
		};
		const shown = (element: Element) => (element as HTMLElement).offsetParent !== null;
		for (const element of all('.tds-hd-actions')) {
			const last = [...element.children].filter(shown).at(-1);
			if (!last) continue;
			// A bare icon's visible edge is its glyph's ink: its 20px box ends
			// --tds-ink-end past the edge (1.7px for the sidebar's panel icon),
			// and its button hangs further.
			const iconButton = '.tds-icon-button:not([data-kind="primary"]), .tds-sidebar-toggle';
			const button = last.matches(iconButton)
				? last
				: last.querySelector(`:scope > :is(${iconButton})`);
			const glyph = button?.querySelector('svg');
			if (button && glyph) {
				const end = button.matches('.tds-sidebar-toggle')
					? 1.7
					: parseFloat(getComputedStyle(button).getPropertyValue('--tds-ink-end')) || 3;
				trailing(button, glyph.getBoundingClientRect().right - end, 'header icon');
			} else trailing(last, last.getBoundingClientRect().right, 'header action');
		}
		// A group's summary, or the heading's end when it has none.
		for (const element of all('.tds-group-head')) {
			const summary = element.querySelector(':scope > .tds-group-summary');
			if (summary) trailing(summary, summary.getBoundingClientRect().right, 'group summary');
			else trailing(element, contentRight(element), 'group heading');
		}
		// A box hangs as far past the trailing edge as past the leading one.
		const even = (element: Element, left: number, right: number, what: string) => {
			if (!shown(element)) return;
			const off = to(element) - right - (left - from(element));
			if (Math.abs(off) > 0.6)
				found.push(`${what} "${element.textContent?.trim().slice(0, 24)}" hangs ${off.toFixed(1)}px less on the right`);
		};
		for (const card of all('.tds-card'))
			even(card, card.getBoundingClientRect().left, card.getBoundingClientRect().right, 'card');
		// A card that ends a row of the grid ends its words on the edge. With
		// fewer cards than columns no card reaches the grid's end.
		for (const grid of all('.tds-card-grid')) {
			const style = getComputedStyle(grid);
			even(
				grid,
				grid.getBoundingClientRect().left + parseFloat(style.paddingLeft),
				contentRight(grid),
				'card grid',
			);
			for (const card of grid.children)
				if (Math.abs(card.getBoundingClientRect().right - contentRight(grid)) < 1)
					trailing(card, contentRight(card), 'card');
		}
		const sideways = [...frame.querySelectorAll('.tds-page-in, .tds-pane')]
			.filter((element) => element.scrollWidth > element.clientWidth + 1)
			.map((element) => `${element.className} scrolls sideways`);
		return [...found, ...sideways];
	});
}

const ENTRIES = [
	'entity',
	'sidebar',
	'headers',
	'form',
	'card',
	'card-pane',
	'rows',
	'list-card',
	'tree',
	'search',
	'collection',
	'tiles',
	'buttons',
	'fields',
	'menus',
	'confirm',
	'dark',
	'launch',
	'toast',
	'notifications',
	'status',
	'states',
	'terminals',
	'content',
	'chat',
	'format',
];

// Read-only sweeps keep the same viewport and document. Each hash change
// mounts a fresh keyed demo. Wait for its own page before measuring it.
async function* visitEntries(page: Page, width: number, touch = false) {
	await page.setViewportSize({ width: Math.max(width, 400), height: 820 });
	for (const entry of ENTRIES) {
		await showEntry(page, entry, width, touch);
		yield entry;
	}
}

test('the kitchen sink entries under test are all of them', async ({
	page,
}) => {
	await open(page, 'rows', 390);
	expect(
		await page.evaluate(
			() =>
				(window as unknown as { designSystemEntries: string[] })
					.designSystemEntries,
		),
	).toEqual(ENTRIES);
});

for (const width of [320, 390, 599, 600, 960, 1440]) {
	for (const touch of [false, true]) {
		// @covers design-system: One left edge at every width
		// @covers design-system: The card grid never scrolls sideways
		// @covers design-system: Collection parts are shared
		test(`every part starts on the edge at ${width}px with ${touch ? 'touch' : 'a mouse'}`, async ({
			page,
		}) => {
			const problems: string[] = [];
			for await (const entry of visitEntries(page, width, touch)) {
				for (const problem of await measure(page))
					problems.push(`${entry}: ${problem}`);
			}
			expect(problems).toEqual([]);
		});
	}
}

for (const width of [320, 390]) {
	// @covers design-system: Collection header alerts have an independent target
	test(`collection header keeps title, count and alert usable at ${width}px with touch`, async ({
		browser,
	}, info) => {
		const page = await browser.newPage({ hasTouch: true });
		try {
			await open(page, 'collection', width, true);
			await page.setViewportSize({ width, height: 859 });
			const frame = page.locator('.ks-frame');
			const heading = frame.getByRole('heading', { name: /^Bots/ });
			const alert = heading.getByRole('button', { name: '1 needs you' });
			await expect(alert).toBeAttached();
			if (keepReviewImages(info)) {
				await frame.screenshot({ path: info.outputPath('collection-header-touch.png') });
			}

			const title = heading.locator('.tds-cut');
			const titleSize = await title.evaluate((element) => ({
				visible: element.clientWidth,
				required: element.scrollWidth,
			}));
			expect.soft(titleSize.visible, 'Bots title must have room for all its text').toBeGreaterThanOrEqual(titleSize.required);
			const countOverlapsActions = await heading.locator('.tds-hd-note').evaluate((note) => {
				const text = document.createTreeWalker(note, NodeFilter.SHOW_TEXT);
				let node = text.nextNode();
				while (node && node.textContent?.trim() !== '3') node = text.nextNode();
				if (!node) throw new Error('Missing collection count');
				const range = document.createRange();
				range.selectNodeContents(node);
				const count = range.getBoundingClientRect();
				const actions = note.closest('.tds-hd')?.querySelector('.tds-hd-actions')?.getBoundingClientRect();
				if (!actions) throw new Error('Missing header actions');
				return count.width === 0 || count.right > actions.left;
			});
			expect.soft(countOverlapsActions, 'Collection count must fit before the actions').toBe(false);

			const target = await alert.evaluate((element) => {
				const { x, y, width, height } = element.getBoundingClientRect();
				const center = { x: x + width / 2, y: y + height / 2 };
				const hit = document.elementFromPoint(center.x, center.y);
				element.setAttribute('data-test-presses', '0');
				element.addEventListener('click', () => {
					const presses = Number(element.getAttribute('data-test-presses'));
					element.setAttribute('data-test-presses', String(presses + 1));
				});
				return {
					...center,
					width,
					height,
					hit: hit?.closest('button')?.textContent?.trim() || hit?.tagName || null,
				};
			});
			expect.soft(target.hit, 'Alert centre must hit the alert button').toBe('1 needs you');
			expect.soft(Math.min(target.width, target.height), 'Alert touch target in pixels').toBeGreaterThanOrEqual(44);

			await page.touchscreen.tap(target.x, target.y);
			await expect.soft(alert, 'One tap must activate the alert once').toHaveAttribute('data-test-presses', '1', { timeout: 1000 });
			await expect.soft(frame.getByRole('button', { name: 'Remove filter: Needs you' })).toBeVisible({ timeout: 1000 });
			await expect.soft(frame.getByRole('button', { name: /^Filter/ }).filter({ visible: true }).and(frame.locator('[aria-expanded="true"]'))).toHaveCount(0);
			await expect.soft(frame.getByRole('group', { name: 'Filter', exact: true })).toHaveCount(0);
		} finally {
			await page.close();
		}
	});
}

async function expectCollectionHeaderFits(header: Locator, hit: number) {
	const sizing = await header.evaluate((element) => {
		const title = element.querySelector<HTMLElement>('.tds-hd-title .tds-cut');
		const note = element.querySelector('.tds-hd-note');
		const alert = note?.querySelector('button');
		const actions = element.querySelector('.tds-hd-actions');
		if (!title || !note || !alert || !actions) throw new Error('Missing collection header parts');
		const target = alert.getBoundingClientRect();
		const heading = title.getBoundingClientRect();
		const controls = actions.getBoundingClientRect();
		const hitsAlert = document.elementFromPoint(target.right - 2, target.y + target.height / 2);
		return {
			hitSize: Math.min(target.width, target.height),
			textFits: title.clientWidth >= title.scrollWidth && target.right <= controls.left,
			sameRow: heading.top < controls.bottom && heading.bottom > controls.top,
			alertEdgeWorks: alert.contains(hitsAlert),
			pageFits: element.scrollWidth === element.clientWidth,
		};
	});
	expect(sizing).toMatchObject({ textFits: true, sameRow: true, alertEdgeWorks: true, pageFits: true });
	expect(sizing.hitSize).toBeGreaterThanOrEqual(hit);
}

async function expectCollectionPopupJoined(button: Locator, content: Locator) {
	await expect(content).toBeVisible();
	await expect(button).toHaveAttribute('data-joined', 'bottom');
	const popup = content.page().locator('.tds-menu-wrap[data-join="bottom"]').filter({ has: content });
	await expect(popup).toBeVisible();
	const anchor = await button.boundingBox();
	const panel = await popup.boundingBox();
	if (!anchor || !panel) throw new Error('Missing collection popup or anchor');
	await expect(button).toHaveCSS('border-bottom-left-radius', '0px');
	await expect(button).toHaveCSS('border-bottom-right-radius', '0px');
	await expect(button).toHaveCSS('background-color', await popup.locator('.tds-menu').evaluate((menu) => getComputedStyle(menu).backgroundColor));
	expect(Math.abs(panel.y - (anchor.y + anchor.height - 1))).toBeLessThanOrEqual(1);
	expect(Math.min(
		Math.abs(panel.x - anchor.x),
		Math.abs(panel.x + panel.width - (anchor.x + anchor.width)),
	)).toBeLessThanOrEqual(1);
}

// @covers design-system: Collection header alerts have an independent target
// @covers design-system: The Bots collection example adapts its header actions
test('collection header keeps its desktop actions and the mouse alert accepts the keyboard', async ({ page }, info) => {
	await open(page, 'collection', 1120);
	const header = page.locator('.tds-hd');
	const actions = header.locator('.tds-hd-actions');
	await expect(actions.getByRole('button')).toHaveText(['', 'Filter', 'Display', 'New bot']);
	await expect(actions.getByRole('button', { name: 'Search' })).toBeVisible();
	await expectCollectionHeaderFits(header, 32);

	for (const theme of ['dark', 'light']) {
		await page.locator('html').evaluate((root, value) => root.setAttribute('data-tds-theme', value), theme);
		await reviewImage(page.locator('.ks-frame'), info, `desktop-${theme}`);
	}
	const alert = header.getByRole('button', { name: '1 needs you' });
	await page.keyboard.press('Tab');
	await expect(alert).toBeFocused();
	await page.keyboard.press('Space');
	await expect(page.getByRole('button', { name: 'Remove filter: Needs you' })).toBeVisible();
	await actions.getByRole('button', { name: /^Filter/ }).click();
	await expectCollectionPopupJoined(actions.getByRole('button', { name: /^Filter/ }), page.getByRole('group', { name: 'Filter', exact: true }));
	await page.keyboard.press('Escape');
	await actions.getByRole('button', { name: 'Display' }).click();
	await expectCollectionPopupJoined(actions.getByRole('button', { name: 'Display' }), page.getByRole('group', { name: 'Display', exact: true }));
});

// @covers design-system: Collection header alerts have an independent target
test('collection header fits 600px with wide touch controls and an active filter', async ({ page }) => {
	await open(page, 'collection', 600, true);
	await page.getByRole('button', { name: '1 needs you' }).click();
	await expect(page.getByRole('button', { name: 'Filter 1' })).toBeVisible();
	await expectCollectionHeaderFits(page.locator('.tds-hd'), 44);
	await page.locator('html').evaluate((root) => { root.style.fontSize = '125%'; });
	const fits = await page.locator('.tds-hd').evaluate((element) => element.scrollWidth <= element.clientWidth);
	expect(fits, 'larger text keeps the wide actions in the header').toBe(true);
});

// @covers design-system: Collection header alerts have an independent target
// @covers design-system: The Bots collection example adapts its header actions
test('collection header More commands work by touch and keyboard using one sheet', async ({ browser }, info) => {
	const page = await browser.newPage({
		hasTouch: true,
		reducedMotion: 'reduce',
		viewport: { width: 390, height: 859 },
	});
	try {
		await showEntry(page, 'collection', 390, true);
		const frame = page.locator('.ks-frame');
		const header = frame.locator('.tds-hd');
		const more = header.getByRole('button', { name: 'More', exact: true });
		const newBot = header.getByRole('button', { name: 'New bot', exact: true });
		const sheet = frame.locator('.tds-sheet');
		await expect(header.locator('.tds-hd-actions').getByRole('button')).toHaveCount(2);
		await expect(newBot).toBeVisible();
		await expectCollectionHeaderFits(header, 44);

		for (const theme of ['dark', 'light']) {
			await page.locator('html').evaluate((root, value) => root.setAttribute('data-tds-theme', value), theme);
			await reviewImage(frame, info, `mobile-${theme}`);
		}
		await page.locator('html').evaluate((root) => { root.style.fontSize = '125%'; });
		await expectCollectionHeaderFits(header, 44);
		await page.locator('html').evaluate((root) => { root.style.removeProperty('font-size'); });

		await page.keyboard.press('Tab');
		await expect(header.getByRole('button', { name: '1 needs you' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(frame.getByRole('button', { name: 'Remove filter: Needs you' })).toBeVisible();
		await page.keyboard.press('Tab');
		await expect(newBot).toBeFocused();
		await expect(newBot).toHaveCSS('outline-offset', '2px');

		await more.tap();
		const commands = sheet.getByRole('menu', { name: 'More' });
		await expect(commands.getByRole('menuitem')).toHaveCount(3);
		await reviewImage(frame, info, 'mobile-more-light');
		await commands.getByRole('menuitem', { name: 'Filter' }).tap();
		await expect(sheet).toHaveCount(1);
		await expect(commands).toHaveCount(0);
		await sheet.getByText('Status', { exact: true }).tap();
		await page.keyboard.press('/');
		await expect(frame.getByRole('searchbox', { name: 'Search bots' })).toHaveCount(0);
		const working = sheet.getByRole('button', { name: 'Working 1' });
		await working.tap();
		await expect(working).toHaveAttribute('aria-pressed', 'true');
		await sheet.getByRole('button', { name: 'Close' }).tap();
		await expect(frame.getByRole('button', { name: 'Remove filter: Working' })).toBeVisible();

		await more.focus();
		await page.keyboard.press('Enter');
		await expect(commands.getByRole('menuitem', { name: /Search/ })).toBeFocused();
		await page.keyboard.press('ArrowUp');
		await expect(commands.getByRole('menuitem', { name: 'Display' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(sheet).toHaveCount(1);
		await expect(sheet.getByRole('button', { name: 'Grid', exact: true })).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(sheet.getByRole('button', { name: 'List', exact: true })).toBeFocused();
		await page.keyboard.press('Space');
		await expect(sheet.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
		await sheet.getByRole('button', { name: 'Sort', exact: true }).press('Enter');
		await expect(sheet).toHaveCount(1);
		await expect(sheet.getByRole('menuitemradio', { name: 'Name' })).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(sheet.getByText('Most recent', { exact: true })).toBeVisible();
		const sort = sheet.getByRole('button', { name: 'Sort', exact: true });
		await expect(sort).toBeFocused();
		await page.keyboard.press('Enter');
		await sheet.getByRole('button', { name: 'Close' }).tap();
		await expect(sheet).toHaveCount(0);
		await expect(more).toBeFocused();

		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		const search = frame.getByRole('searchbox', { name: 'Search bots' });
		await expect(search).toBeFocused();
		await expect(sheet).toHaveCount(0);
		await more.tap();
		await commands.getByRole('menuitem', { name: /Search/ }).tap();
		await expect(search).toBeFocused();
		await search.fill('bird');
		await frame.getByRole('button', { name: 'Close search' }).tap();
		await expect(search).toHaveCount(0);
		await expect(more).toBeFocused();
		await page.keyboard.press('/');
		await expect(search).toBeFocused();
		await expect(search).toHaveValue('');
		await page.keyboard.press('Escape');
		await expect(more).toBeFocused();
	} finally {
		await page.close();
	}
});

// @covers design-system: The Bots collection example adapts its header actions
test('collection header More joins its button in a narrow desktop pane', async ({ page }) => {
	await open(page, 'collection', 960);
	await page.locator('.tds-page').evaluate((pane) => { pane.style.width = '390px'; });
	const more = page.getByRole('button', { name: 'More', exact: true });
	await more.click();
	const commands = page.getByRole('menu', { name: 'More', exact: true });
	await expectCollectionPopupJoined(more, commands);
	await commands.getByRole('menuitem', { name: 'Filter' }).click();
	await expectCollectionPopupJoined(more, page.getByRole('group', { name: 'Filter', exact: true }));
	await page.keyboard.press('Escape');
	await expect(more).toBeFocused();
	await more.click();
	await commands.getByRole('menuitem', { name: 'Display' }).click();
	await expectCollectionPopupJoined(more, page.getByRole('group', { name: 'Display', exact: true }));
});

test("every native control is one of the package's own, so a host's element styles pass it by", async ({
	page,
}) => {
	const bare: string[] = [];
	for await (const entry of visitEntries(page, 960)) {
		bare.push(
			...(
				await page.evaluate(() =>
					[
						...document.querySelectorAll(
							'.ks-frame :is(button, input, textarea, select, label)',
						),
					]
						.filter(
							(element) =>
								!/(?:^| )tds-/.test(element.getAttribute('class') ?? ''),
						)
						.map(
							(element) =>
								`${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 24)}"`,
						),
				)
			).map((found) => `${entry}: ${found}`),
		);
	}
	expect(bare).toEqual([]);
});

test('a part moved by one pixel is caught', async ({ page }) => {
	await open(page, 'rows', 390);
	await page.addStyleTag({
		content: '.tds-sec { padding-left: 17px !important; }',
	});
	expect((await measure(page)).length).toBeGreaterThan(0);
});

// @covers design-system: Content ends on one trailing edge
// @covers design-system: Content fills its pane
test('a form, prose, a list, search and code fill a wide pane', async ({ page }) => {
	for (const [entry, selector] of [
		['form', '.tds-form'],
		['form', '.tds-form .tds-input'],
		['headers', '.tds-page .tds-hd'],
		['rows', '.tds-row'],
		['search', '.tds-find'],
		['status', '.tds-text'],
		['content', '.tds-code'],
		['launch', '.tds-launch-column'],
	] as const) {
		await open(page, entry, 1440);
		const ends = await page.locator(`.ks-frame ${selector}`).evaluateAll((all) =>
			all
				.filter((each) => each.getClientRects().length > 0 && each.closest('.tds-split, .tds-menu, .tds-dialog, .tds-card') === null)
				.map((each) => {
					const pane = (each.closest('.tds-pane, .tds-page') as HTMLElement).getBoundingClientRect();
					return Math.round(pane.right - each.getBoundingClientRect().right);
				}),
		);
		expect(ends.length, `${entry} shows a ${selector}`).toBeGreaterThan(0);
		const short = ends.filter((end) => end > 24);
		expect(short, `${entry} ${selector}`).toEqual([]);
	}
});

// @covers design-system: Content fills its pane
test('a dialog and a toast shrink to a narrow window', async ({ page }) => {
	for (const [entry, button, part] of [
		['confirm', 'Delete worktree…', '[role="alertdialog"], .tds-dialog'],
		['confirm', 'Update ready…', '.tds-dialog'],
		['toast', 'Remove', '.tds-toast'],
	] as const) {
		await open(page, entry, 320, true);
		await page.setViewportSize({ width: 320, height: 820 });
		await page.getByRole('button', { name: button }).click();
		const shown = page.locator(part).first();
		await expect(shown).toBeVisible();
		await expect
			.poll(() => shown.evaluate((each) => {
				const { left, right } = each.getBoundingClientRect();
				return left >= 0 && right <= window.innerWidth && each.scrollWidth <= each.clientWidth;
			}), `${button} fits a 320px window`)
			.toBe(true);
	}
});

// @covers design-system: Content ends on one trailing edge
test('a card, card grid or header moved one pixel off the trailing edge is caught', async ({ page }) => {
	for (const [entry, style] of [
		['collection', '.tds-card-grid { padding-right: 9px !important; }'],
		['collection', '.tds-hd { padding-right: 25px !important; }'],
		['card', '.tds-card { margin-right: 9px !important; }'],
	]) {
		await open(page, entry, 960);
		await page.addStyleTag({ content: style });
		expect(await measure(page), style).not.toEqual([]);
	}
});

// @covers design-system: The pane decides layout and the pointer decides size
test('the pane decides layout and the pointer decides size', async ({
	page,
}) => {
	const sizes = async () =>
		page.evaluate(() => {
			const height = (selector: string) =>
				document.querySelector(selector)?.getBoundingClientRect().height;
			const row = document.querySelector(
				'.tds-row:not([data-two])',
			) as HTMLElement;
			return {
				one: height('.tds-row:not([data-two])'),
				two: height('.tds-row[data-two]'),
				edge: parseFloat(getComputedStyle(row).getPropertyValue('--tds-g')),
				radius: getComputedStyle(row).borderTopLeftRadius,
			};
		});
	await open(page, 'rows', 360, false);
	expect(await sizes()).toEqual({ one: 36, two: 52, edge: 16, radius: '0px' });
	await open(page, 'rows', 1024, true);
	expect(await sizes()).toEqual({ one: 48, two: 60, edge: 24, radius: '6px' });
	await open(page, 'buttons', 390, true);
	for (const box of await page
		.locator('.tds-button, .tds-icon-button')
		.evaluateAll((all) =>
			all.map((each) => each.getBoundingClientRect().height),
		))
		expect(box).toBeGreaterThanOrEqual(44);
	await open(page, 'buttons', 960, false);
	for (const box of await page
		.locator('.tds-button, .tds-icon-button')
		.evaluateAll((all) =>
			all.map((each) => each.getBoundingClientRect().height),
		))
		expect(box).toBeGreaterThanOrEqual(32);
});

// @covers design-system: Row backgrounds hang outside the edge
test('a selected row keeps its text and hangs its fill and bar', async ({
	page,
}) => {
	await open(page, 'rows', 960);
	const row = page.locator('.tds-row[data-selected]').first();
	const box = await row.boundingBox();
	const title = await row.locator('.tds-row-title').boundingBox();
	expect(title?.x).toBe(24);
	expect(box?.x).toBe(12);
	await expect(row).toHaveCSS('background-image', /linear-gradient/);
});

// @covers design-system: Menus and choices are one shape with their button
test('a menu is joined to its button and works from the keyboard', async ({
	page,
}) => {
	await open(page, 'menus', 960);
	const button = page.getByRole('button', { name: 'Page' });
	await button.focus();
	await page.keyboard.press('Enter');
	const menu = page.getByRole('menu', { name: 'Page' });
	await expect(menu.getByRole('menuitem').first()).toBeFocused();
	await expect(button).toHaveAttribute('data-open', 'bottom');
	const [edge, top] = await Promise.all([
		button.boundingBox(),
		page.locator('.tds-menu').boundingBox(),
	]);
	// One shape: the menu starts where the button ends, and they share a right edge.
	expect(
		Math.abs((edge?.y ?? 0) + (edge?.height ?? 0) - (top?.y ?? 0)),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs(
			(edge?.x ?? 0) + (edge?.width ?? 0) - (top?.x ?? 0) - (top?.width ?? 0),
		),
	).toBeLessThanOrEqual(1);
	await page.keyboard.press('ArrowDown');
	await expect(menu.getByRole('menuitem', { name: 'Copy path' })).toBeFocused();
	await page.keyboard.press('End');
	await expect(menu.getByRole('menuitem', { name: 'Delete…' })).toBeFocused();
	await page.keyboard.press('r');
	await expect(menu.getByRole('menuitem', { name: /Rename/ })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();
	await expect(button).toBeFocused();
	// Only one is open at a time.
	await button.click();
	await page.getByRole('button', { name: 'Actions' }).focus();
	await page
		.getByRole('button', { name: 'Actions' })
		.evaluate((element: HTMLElement) => element.click());
	await expect(page.getByRole('menu')).toHaveCount(1);
	await expect(page.getByRole('menu', { name: 'Actions' })).toBeVisible();
});

// @covers design-system: A menu can grow out of any button, and a long one searches
test('a menu grows out of a plain button, and a long one searches', async ({
	page,
}) => {
	await open(page, 'menus', 960);
	const button = page.getByRole('button', {
		name: 'New terminal with profile',
	});
	await button.click();
	const menu = page.getByRole('menu', { name: 'New terminal with profile' });
	await expectBleedsIntoButton(button, menu, 'a menu from a plain button');

	// Eight items: a search field first, with focus, and group headings.
	const search = page.getByRole('searchbox', {
		name: 'Search new terminal with profile',
	});
	await expect(search).toBeFocused();
	await expect(page.locator('.tds-menu .tds-group')).toHaveText([
		'System default',
		'Discovered on this server',
		'Custom profiles',
	]);

	// Matches anywhere in the label or the detail.
	await search.fill('sh');
	await expect(menu.getByRole('menuitem')).toHaveText([
		/^Bash/,
		/^dash/,
		/^Zsh/,
		/^fish/,
		/^tcsh/,
		/^ksh/,
	]);
	await search.fill("account's");
	await expect(menu.getByRole('menuitem')).toHaveText([/^Bash/]);
	await expect(page.locator('.tds-menu .tds-group')).toHaveText([
		'Discovered on this server',
	]);

	// ArrowDown leaves the field for the first item, and ArrowUp comes back.
	await search.fill('');
	await page.keyboard.press('ArrowDown');
	await expect(menu.getByRole('menuitem').first()).toBeFocused();
	await page.keyboard.press('ArrowUp');
	await expect(search).toBeFocused();

	// Nothing matches.
	await search.fill('nothing like it');
	await expect(menu).toContainText('Nothing matches.');

	// Escape clears what was typed, then closes and gives focus back.
	await page.keyboard.press('Escape');
	await expect(search).toHaveValue('');
	await expect(menu).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();
	await expect(button).toBeFocused();

	// Enter in the field chooses the first match and closes.
	await button.click();
	await page.keyboard.type('zsh');
	await page.keyboard.press('Enter');
	await expect(menu).toBeHidden();

	// Seven items or fewer: no search field.
	await page.getByRole('button', { name: 'Actions' }).click();
	await expect(page.getByRole('menu', { name: 'Actions' })).toBeVisible();
	await expect(page.locator('.tds-menu .tds-find')).toHaveCount(0);
});

test('under 600px a menu is a titled sheet at the bottom', async ({ page }) => {
	await open(page, 'menus', 390, true);
	const button = page.getByRole('button', { name: 'Page' });
	await button.click();
	const sheet = page.locator('.tds-sheet');
	await expect(sheet).toContainText('Page');
	// It rises into place, so wait for it to settle.
	await expect
		.poll(async () => {
			const box = await sheet.boundingBox();
			return [box?.width, (box?.y ?? 0) + (box?.height ?? 0)];
		})
		.toEqual([390, 800]);
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(sheet).toBeHidden();
	await expect(button).toBeFocused();
});

// @covers design-system: Menus and choices are one shape with their button
test('a long choice searches, and Escape clears the search before closing', async ({
	page,
}) => {
	await open(page, 'fields', 960);
	const model = page.getByRole('combobox', { name: 'Model' });
	await model.click();
	const search = page.getByRole('searchbox', { name: 'Search model' });
	await expect(search).toBeFocused();
	await search.fill('son');
	await expect(page.getByRole('option')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(search).toHaveValue('');
	await expect(page.getByRole('listbox')).toBeVisible();
	await search.fill('fable');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('listbox')).toBeHidden();
	await expect(model).toHaveAttribute('data-value', 'Fable 5.2');
	await expect(model).toBeFocused();
	// A short choice has no search and starts on its current option.
	await page.getByRole('combobox', { name: 'Shell' }).click();
	await expect(page.getByRole('searchbox')).toHaveCount(0);
	await expect(page.getByRole('option', { name: 'zsh' })).toBeFocused();
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('combobox', { name: 'Shell' })).toHaveAttribute(
		'data-value',
		'bash',
	);
});

test('a choice in a sentence is only its box and opens the same list', async ({
	page,
}) => {
	await open(page, 'card', 960);
	const key = page.getByRole('combobox', { name: 'Key to press' });
	await expect(key).toHaveText('Enter');
	await key.click();
	await expect(page.getByRole('option', { name: 'Enter' })).toBeFocused();
	await page.getByRole('option', { name: 'Tab' }).click();
	await expect(page.getByRole('listbox')).toBeHidden();
	await expect(key).toHaveAttribute('data-value', 'Tab');
	await expect(key).toBeFocused();
});

// @covers design-system: Text fields line up with their labels
test('a field error is read with its field and its line has contrast', async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	await open(page, 'fields', 390, true);
	const address = page.getByRole('textbox', { name: 'Address' });
	await expect(address).toHaveAttribute('aria-invalid', 'true');
	await expect(address).toHaveAccessibleDescription(
		/Start the address with https/,
	);
	await expect(address).toHaveCSS('border-bottom-color', 'rgb(238, 98, 88)');
	await expect(address).toHaveCSS('font-size', '16px');
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCSS(
		'border-bottom-color',
		'rgb(107, 116, 130)',
	);
});

// @covers design-system: Confirmation starts on the safe answer
test('a confirmation starts on Cancel, holds focus, and follows a closed menu', async ({
	page,
}) => {
	await open(page, 'confirm', 960);
	await page.getByRole('button', { name: 'From a menu' }).click();
	await page.getByRole('menuitem', { name: 'Delete bot…' }).click();
	const dialog = page.getByRole('alertdialog', { name: 'Delete Rainy?' });
	await expect(dialog).toBeVisible();
	await expect(page.getByRole('menu')).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: 'Delete' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	await expect(page.getByRole('status')).toHaveText('Kept');
});

// @covers design-system: Confirmation starts on the safe answer
test('a second answer reads before Cancel, and Escape still cancels', async ({
	page,
}) => {
	await open(page, 'confirm', 960);
	const ask = page.getByRole('button', { name: 'Close unsaved file…' });
	await ask.click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog.getByRole('button')).toHaveText([
		'Discard',
		'Cancel',
		'Save',
	]);
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('status')).toHaveText('Kept');
	await ask.click();
	await dialog.getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('status')).toHaveText('Discarded');
});

async function shot(page: Page, testInfo: TestInfo, name: string) {
	if (!keepReviewImages(testInfo)) return;
	const path = testInfo.outputPath('screenshots', `${name}.png`);
	await page.screenshot({ path, animations: 'disabled' });
	await testInfo.attach(name, { path, contentType: 'image/png' });
}

/** Each dialog button's text, and how far its trailing edge is from the dialog's content edge. */
function dialogButtons(dialog: ReturnType<Page['getByRole']>) {
	return dialog.evaluate((box) => {
		const style = getComputedStyle(box);
		const content =
			box.getBoundingClientRect().right -
			parseFloat(style.paddingRight) -
			parseFloat(style.borderRightWidth);
		const buttons = [...box.querySelectorAll('.tds-dialog-actions > button')].map((button) => {
			const at = button.getBoundingClientRect();
			return { text: button.textContent?.trim() ?? '', top: Math.round(at.top), right: at.right };
		});
		// Every line of buttons ends at the content edge.
		const lines = new Map<number, number>();
		for (const button of buttons) lines.set(button.top, Math.max(lines.get(button.top) ?? 0, button.right));
		return {
			order: buttons.map((button) => button.text),
			lineEnds: [...lines.values()].map((right) => Math.round((right - content) * 10) / 10),
			lines: lines.size,
		};
	});
}

for (const width of [390, 960]) {
	// @covers design-system: A dialog's buttons end on its verb
	test(`a confirmation ends on its verb at the trailing edge, focused on Cancel, at ${width}px`, async ({
		page,
	}, testInfo) => {
		await open(page, 'confirm', width, width < 600);
		await page.getByRole('button', { name: 'Delete recording…' }).click();
		const dialog = page.getByRole('alertdialog', { name: 'Delete Nightly build, 4m 12s?' });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
		const placed = await dialogButtons(dialog);
		expect(placed.order).toEqual(['Cancel', 'Delete']);
		expect(placed.lines).toBe(1);
		for (const end of placed.lineEnds) expect(Math.abs(end)).toBeLessThanOrEqual(0.6);
		await shot(page, testInfo, `confirm-${width}`);
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});
}

// @covers design-system: A dialog's buttons end on its verb
test('a dialog with three buttons ends on its action, and wraps at its trailing edge on a phone', async ({
	page,
}, testInfo) => {
	for (const width of [960, 390]) {
		await open(page, 'confirm', width, width < 600);
		await page.getByRole('button', { name: 'Update ready…' }).click();
		const dialog = page.getByRole('dialog', { name: 'Update ready' });
		await expect(dialog).toBeVisible();
		const placed = await dialogButtons(dialog);
		expect(placed.order).toEqual(['Open release page', 'Later', 'Restart to update']);
		for (const end of placed.lineEnds) expect(Math.abs(end)).toBeLessThanOrEqual(0.6);
		if (width < 600) expect(placed.lines).toBeGreaterThan(1);
		else expect(placed.lines).toBe(1);
		await shot(page, testInfo, `three-buttons-${width}`);
		await dialog.getByRole('button', { name: 'Later' }).click();
		await expect(dialog).toBeHidden();
	}
});

for (const width of [390, 960]) {
	test(`a choice in a confirmation lines up with its words and opens over it at ${width}px`, async ({
		page,
	}) => {
		await open(page, 'confirm', width, width < 600);
		await page.getByRole('button', { name: 'Delete worktree…' }).click();
		const dialog = page.getByRole('alertdialog', { name: 'Delete feat/open-path?' });
		await expect(dialog).toBeVisible();
		const lefts = () =>
			dialog.evaluate((box) => {
				const left = (selector: string) =>
					(box.querySelector(selector) as HTMLElement).getBoundingClientRect().left;
				const band = (box.querySelector('.tds-choice') as HTMLElement).getBoundingClientRect();
				const frame = box.getBoundingClientRect();
				const help = box.querySelector('.tds-help') as HTMLElement | null;
				return {
					title: left('h2'),
					label: left('.tds-choice-label'),
					value: left('.tds-choice-box > .tds-cut'),
					help: help?.getBoundingClientRect().left ?? null,
					bandStart: band.left - frame.left,
					bandEnd: frame.right - band.right,
				};
			});
		const before = await lefts();
		expect(before.label).toBeCloseTo(before.title, 0);
		if (width < 600) {
			// A row from edge to edge of the sheet.
			expect(before.bandStart).toBeCloseTo(0, 0);
			expect(before.bandEnd).toBeCloseTo(0, 0);
		} else {
			// A box under its label, its text on the title's line.
			expect(before.value).toBeCloseTo(before.title, 0);
		}

		// Its options open over the question, joined to its box, and the
		// question keeps its size and place (rule 18).
		const choice = dialog.getByRole('combobox', { name: 'Its 2 panels' });
		const frame = await dialog.boundingBox();
		await choice.click();
		await expect(page.getByRole('option')).toHaveCount(2);
		await expect(dialog.getByRole('option')).toHaveCount(0);
		expect(await dialog.boundingBox()).toEqual(frame);
		if (width >= 600) {
			// One shape with the box: under it, as wide as it, with no gap.
			await expectBleedsIntoButton(choice, page.getByRole('listbox', { name: 'Its 2 panels' }), 'Its 2 panels');
		} else {
			await expect(page.locator('.tds-sheet')).toBeVisible();
		}
		await expect(page.getByRole('option', { name: /^Move to General/ })).toBeFocused();
		await page.getByRole('option', { name: /^Close them/ }).click();
		await expect(page.getByRole('option')).toHaveCount(0);
		await expect(choice).toBeFocused();
		await expect(dialog).toBeVisible();
		await expect(choice).toContainText('Close them');
		const after = await lefts();
		expect(after.help).not.toBeNull();
		expect(after.help ?? 0).toBeCloseTo(after.title, 0);

		// Escape in the open list closes only the list.
		await choice.click();
		await expect(page.getByRole('option', { name: /^Move to General/ })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('option')).toHaveCount(0);
		await expect(dialog).toBeVisible();
		await expect(choice).toBeFocused();
		await dialog.getByRole('button', { name: 'Delete' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByRole('status')).toHaveText('Deleted, panels: close');
	});
}

test('a toast offers Undo on the page that caused it', async ({ page }) => {
	await open(page, 'toast', 390, true);
	await page.getByRole('button', { name: 'Remove' }).click();
	const toast = page.locator('.tds-toast');
	await expect(toast).toContainText('Station scenes removed.');
	await toast.getByRole('button', { name: 'Undo' }).click();
	await expect(toast).toBeHidden();
	await expect(page.getByText('In this list')).toBeVisible();
});

// @covers design-system: A toast says when it left without Undo
test('a toast says when it left without Undo, and never after Undo', async ({ page }) => {
	await open(page, 'toast', 390, true);
	await page.getByRole('button', { name: 'Remove' }).click();
	const toast = page.locator('.tds-toast');
	await expect(page.getByText('Removed, not yet sent')).toBeVisible();
	await toast.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByText('Removed, and the server was told')).toBeVisible();

	await page.getByRole('button', { name: 'Remove' }).click();
	await toast.getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByText('In this list')).toBeVisible();
	await expect(page.getByText('Removed, and the server was told')).toBeHidden();
});

test('list and detail are side by side from 600px and one at a time below it', async ({
	page,
}) => {
	await open(page, 'entity', 960);
	await expect(page.getByRole('tab', { name: 'Memories' })).toHaveAttribute(
		'aria-selected',
		'true',
	);
	await expect(
		page.getByRole('button', { name: 'Station scenes' }),
	).toBeVisible();
	await expect(
		page.getByRole('heading', { name: 'Memory index' }),
	).toBeVisible();
	await open(page, 'entity', 390, true);
	await expect(page.getByRole('tab')).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'Rainy' })).toBeVisible();
	await page.getByRole('button', { name: 'Station scenes' }).click();
	await expect(
		page.getByRole('heading', { name: 'Station scenes' }),
	).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Rainy' })).toBeVisible();
	await page.getByRole('button', { name: 'Memories' }).click();
	await page.locator('.tds-back', { hasText: 'Rainy' }).click();
	await expect(page.getByRole('button', { name: 'Triggers' })).toBeVisible();
});

/**
 * Everything inside a card whose top and bottom corners differ. Only the
 * card's edge parts take its corners; a switch, button, mark or code inside
 * one keeps its own shape.
 */
function bentInCards(page: Page) {
	return page.evaluate(() => {
		const found: string[] = [];
		const edgeParts =
			'.tds-row, .tds-find, .tds-field, .tds-choice-field, .tds-card-part';
		for (const card of document.querySelectorAll('.tds-card')) {
			if ((card as HTMLElement).offsetParent === null) continue;
			for (const element of card.querySelectorAll('*')) {
				if (element.parentElement === card || element.matches(edgeParts))
					continue;
				const style = getComputedStyle(element);
				const top = `${style.borderTopLeftRadius} ${style.borderTopRightRadius}`;
				const bottom = `${style.borderBottomLeftRadius} ${style.borderBottomRightRadius}`;
				if (top !== bottom)
					found.push(
						`${element.tagName.toLowerCase()}.${(element.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} "${element.textContent?.trim().slice(0, 24)}" has top corners ${top} and bottom corners ${bottom}`,
					);
			}
			// The part on each edge, through a list's wrappers, takes the
			// card's corners so its focus ring follows them.
			const radius = getComputedStyle(card).borderTopLeftRadius;
			for (const [end, corner] of [
				['firstElementChild', 'borderTopLeftRadius'],
				['lastElementChild', 'borderBottomLeftRadius'],
			] as const) {
				let part = card[end];
				for (
					let depth = 1;
					part && depth < 3 && !part.matches(edgeParts);
					depth++
				)
					part = part[end];
				if (part?.matches(edgeParts)) {
					const got = getComputedStyle(part)[corner];
					if (got !== radius)
						found.push(
							`edge part .${(part.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} "${part.textContent?.trim().slice(0, 24)}" has ${corner} ${got}, not the card's ${radius}`,
						);
				}
			}
		}
		return found;
	});
}

// @covers design-system: A rounded card's corners belong to its edge parts
test('a rounded card gives its corners to its edge parts and never to what is inside them', async ({
	page,
}, testInfo) => {
	const problems: string[] = [];
	for await (const entry of visitEntries(page, 960)) {
		for (const problem of await bentInCards(page))
			problems.push(`${entry}: ${problem}`);
	}
	await open(page, 'card', 960);
	await page
		.locator('[data-entry="card"] section[aria-label="Behaviour"]')
		.scrollIntoViewIfNeeded();
	await saveReviewImage(page, testInfo, 'card-edge-controls.png');
	expect(problems).toEqual([]);
});

// @covers design-system: Settings are grouped in cards
test('a card of settings is a band to both edges on a phone and a card with controls at its end when wide', async ({
	page,
}) => {
	await open(page, 'card', 390);
	const box = () =>
		page.evaluate(() => {
			const card = document.querySelector(
				'[data-entry="card"] .tds-card',
			) as HTMLElement;
			const pane = card.closest('.tds-pane, .tds-page') as HTMLElement;
			const choice = card.querySelector('.tds-choice-box') as HTMLElement;
			const help = card.querySelector('.tds-help') as HTMLElement;
			return {
				left:
					card.getBoundingClientRect().left - pane.getBoundingClientRect().left,
				right:
					pane.getBoundingClientRect().right -
					card.getBoundingClientRect().right,
				bar: pane.offsetWidth - pane.clientWidth,
				choiceEnd:
					card.getBoundingClientRect().right -
					choice.getBoundingClientRect().right,
				helpInside: card.contains(help),
				radius: getComputedStyle(card).borderTopLeftRadius,
			};
		});
	expect(await box()).toMatchObject({
		left: 0,
		right: 0,
		bar: 0,
		helpInside: true,
		radius: '0px',
	});
	await open(page, 'card', 960);
	const wide = await box();
	expect(wide).toMatchObject({ left: 8, helpInside: true, radius: '10px' });
	// It takes the pane's width: no cap leaves the page bare beside it, and it
	// hangs as far past the trailing edge as past the leading one.
	expect(wide.right).toBe(8);
	expect(wide.choiceEnd).toBeCloseTo(16, 0);
});

// @covers design-system: A choice that cannot be used keeps its reason readable
// @covers design-system: A field's note can hold the action that goes with it
test('a choice that cannot be used is dimmed with a readable reason and its fix beside it', async ({
	page,
}, testInfo) => {
	for (const scheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: scheme });
		for (const [width, touch] of [[320, true], [390, true], [960, false]] as const) {
			await open(page, 'card', width, touch);
			const card = page.locator('[data-entry="card"] section[aria-label="Dictation"]');
			const choice = card.getByRole('combobox', { name: 'Microphone' });
			const allow = card.getByRole('button', { name: 'Allow access' });
			await allow.scrollIntoViewIfNeeded();
			await shot(page, testInfo, `choice-off-${scheme}-${width}`);
			const at = `${scheme} at ${width}px`;
			const drawn = await card.evaluate((section) => {
				const color = (selector: string) =>
					getComputedStyle(section.querySelector(selector) as Element).color;
				const other = document.querySelector(
					'[data-entry="card"] .tds-choice-box:not([aria-disabled])',
				) as Element;
				const probe = document.createElement('i');
				probe.style.color = 'var(--tds-disabled)';
				section.append(probe);
				const dimmed = getComputedStyle(probe).color;
				probe.remove();
				const note = section.querySelector('.tds-help') as HTMLElement;
				const [words, button] = [...note.children].map((each) => each.getBoundingClientRect());
				return {
					dimmed,
					label: color('.tds-choice-label'),
					box: color('.tds-choice-box'),
					reason: color('.tds-help > :first-child'),
					help: getComputedStyle(document.querySelector('[data-entry="card"] .tds-help') as Element).color,
					border: getComputedStyle(section.querySelector('.tds-choice-box') as Element).borderTopColor,
					usable: getComputedStyle(other).borderTopColor,
					boxed: getComputedStyle(other).borderTopWidth !== '0px',
					under: button.top >= words.bottom - 1,
					offset: button.left - words.left,
					height: button.height,
					overflow: note.scrollWidth - note.clientWidth,
				};
			});
			expect(drawn.label, `the label is dimmed, ${at}`).toBe(drawn.dimmed);
			expect(drawn.box, `the box is dimmed, ${at}`).toBe(drawn.dimmed);
			expect(drawn.reason, `the reason is as readable as help, ${at}`).toBe(drawn.help);
			expect(drawn.reason).not.toBe(drawn.dimmed);
			if (drawn.boxed) expect(drawn.border, `no error border, ${at}`).toBe(drawn.usable);
			expect(drawn.overflow, `nothing scrolls sideways, ${at}`).toBeLessThanOrEqual(0);
			if (width < 600) {
				expect(drawn.under, `the fix wraps under the reason, ${at}`).toBe(true);
				expect(Math.abs(drawn.offset), `the fix starts on the reason's edge, ${at}`).toBeLessThanOrEqual(1);
				expect(drawn.height, `the fix is a touch target, ${at}`).toBeGreaterThanOrEqual(44);
			}
			await expect(choice).toHaveAccessibleDescription(
				'Microphone access has not been granted yet. Allow access to choose a microphone.',
			);
			await choice.focus();
			await page.keyboard.press('ArrowDown');
			await choice.press('Enter');
			await expect(page.getByRole('listbox')).toHaveCount(0);
			await page.keyboard.press('Tab');
			await expect(allow).toBeFocused();
			const before = await allow.boundingBox();
			await page.keyboard.press('Enter');
			await expect(allow).toHaveAttribute('aria-busy', 'true');
			expect((await allow.boundingBox())?.width).toBe(before?.width);
			await expect(
				card.locator('.tds-field .tds-help').getByRole('button', { name: 'Detect' }),
			).toBeVisible();
		}
	}
});

// @covers design-system: A field in a card is the same box as a choice
test('a field in a card is the same box as a choice on a light system, and keeps its ground in the dark palette', async ({
	page,
}) => {
	/** The boxes of an entry's card: what its fields and its choice are drawn with, at rest. */
	const boxes = (entry: string) =>
		page.evaluate((id) => {
			const draw = (element: Element) => {
				const style = getComputedStyle(element);
				const lines = (['Top', 'Right', 'Bottom', 'Left'] as const).map(
					(side) => `${style[`border${side}Width`]} ${style[`border${side}Color`]}`,
				);
				return `${style.backgroundColor} | ${[...new Set(lines)].join(', ')} | ${style.borderTopLeftRadius}`;
			};
			const all = (selector: string) =>
				[...document.querySelectorAll(`[data-entry="${id}"] .tds-card ${selector}`)].map(draw);
			return {
				choices: [...new Set(all('.tds-choice-box'))],
				areas: all('textarea').length,
				fields: [...new Set(all('.tds-input:not([aria-invalid="true"])'))],
			};
		}, entry);
	const white = 'rgb(255, 255, 255) | 1px rgb(123, 132, 146) | 6px';
	const sunk = 'rgb(26, 28, 32) | 1px rgb(107, 116, 130) | 6px';
	await page.emulateMedia({ colorScheme: 'light' });
	await open(page, 'card', 960);
	const wide = await boxes('card');
	expect(wide.choices).toEqual([white]);
	expect(wide.areas).toBeGreaterThan(0);
	expect.soft(wide.fields, 'light, 960px').toEqual([white]);
	// On a phone a choice is a row, and a field in a card is still that box.
	await open(page, 'card', 390, true);
	expect.soft((await boxes('card')).fields, 'light, 390px').toEqual([white]);
	// A narrow pane in a wide page stacks them, and they are still one box.
	await open(page, 'card-pane', 700);
	const narrow = await boxes('card-pane');
	expect(narrow.choices).toEqual([white]);
	expect.soft(narrow.fields, 'light, a narrow pane').toEqual([white]);
	// A surface held dark on the same light system keeps the dark ground.
	await open(page, 'dark', 960);
	expect((await boxes('dark')).fields).toEqual([sunk]);
	await page.emulateMedia({ colorScheme: 'dark' });
	for (const width of [390, 960]) {
		await open(page, 'card', width);
		const dark = await boxes('card');
		expect(dark.fields).toEqual([sunk]);
		// Only the ground is the field's own; the line and corners are a choice's.
		if (width === 960)
			expect(dark.choices).toEqual([sunk.replace('rgb(26, 28, 32)', 'rgb(31, 34, 39)')]);
	}
});

// @covers design-system: A long text area in a card is under its label
test('a long text area in a card sits under its label at the full width of the card, with or without help', async ({
	page,
}) => {
	for (const width of [390, 960]) {
		await open(page, 'card', width);
		const areas = await page.evaluate(() =>
			[...document.querySelectorAll('[data-entry="card"] .tds-card textarea')].map((area) => {
				const field = area.closest('.tds-field') as HTMLElement;
				const label = field.querySelector('.tds-label') as HTMLElement;
				return {
					labelAbove: label.getBoundingClientRect().bottom <= area.getBoundingClientRect().top,
					spare: field.clientWidth - area.getBoundingClientRect().width,
				};
			}),
		);
		expect(areas).toHaveLength(2);
		for (const area of areas) {
			expect(area.labelAbove).toBe(true);
			expect(area.spare).toBeLessThanOrEqual(32);
		}
	}
});

// @covers design-system: A card holds more than fields
test('a card beside a list puts each control under its label while the pane is narrow, and at its end once there is room', async ({
	page,
}) => {
	const layout = () =>
		page.evaluate(() => {
			const card = document.querySelector(
				'[data-entry="card-pane"] .tds-card',
			) as HTMLElement;
			const field = card.querySelector('.tds-field') as HTMLElement;
			const label = field.querySelector('.tds-label') as HTMLElement;
			const input = field.querySelector('.tds-input') as HTMLElement;
			const choice = card.querySelector('.tds-choice-box') as HTMLElement;
			const choiceLabel = card.querySelector('.tds-choice-label') as HTMLElement;
			// A field with no help is one line when there is room, and stacks as the others do.
			const bare = [...card.querySelectorAll('.tds-field')].find(
				(each) => !each.querySelector('.tds-help'),
			) as HTMLElement;
			const bareLabel = bare.querySelector('.tds-label') as HTMLElement;
			const bareInput = bare.querySelector('.tds-input') as HTMLElement;
			return {
				bareUnderLabel:
					bareInput.getBoundingClientRect().top >=
					bareLabel.getBoundingClientRect().bottom,
				bareStartsAtLabel: Math.round(
					bareInput.getBoundingClientRect().left -
						bareLabel.getBoundingClientRect().left,
				),
				bareFillsCard:
					Math.round(bareInput.getBoundingClientRect().width) ===
					Math.round(
						(card.querySelector('.tds-field .tds-input') as HTMLElement).getBoundingClientRect()
							.width,
					),
				paneWidth: (card.closest('.tds-pane') as HTMLElement).clientWidth,
				inputUnderLabel:
					input.getBoundingClientRect().top >= label.getBoundingClientRect().bottom,
				inputStartsAtLabel: Math.round(
					input.getBoundingClientRect().left - label.getBoundingClientRect().left,
				),
				labelWidth: Math.round(label.getBoundingClientRect().width),
				choiceUnderLabel:
					choice.getBoundingClientRect().top >=
					choiceLabel.getBoundingClientRect().bottom,
				radius: getComputedStyle(card).borderTopLeftRadius,
			};
		});
	await open(page, 'card-pane', 700);
	const narrow = await layout();
	expect(narrow.paneWidth).toBeLessThan(480);
	expect(narrow).toMatchObject({
		inputUnderLabel: true,
		inputStartsAtLabel: 0,
		bareUnderLabel: true,
		bareStartsAtLabel: 0,
		bareFillsCard: true,
		choiceUnderLabel: true,
		radius: '10px',
	});
	expect(narrow.labelWidth).toBeGreaterThan(200);
	await open(page, 'card-pane', 1100);
	const roomy = await layout();
	expect(roomy.paneWidth).toBeGreaterThanOrEqual(480);
	expect(roomy).toMatchObject({
		inputUnderLabel: false,
		bareUnderLabel: false,
		choiceUnderLabel: false,
	});
});

for (const scheme of ['light', 'dark'] as const) {
	// @covers design-system: Shared parts follow the system's light or dark setting
	test(`text keeps its contrast in the ${scheme} palette`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: scheme });
		await open(page, 'fields', 390, true);
		const ratios = await page.evaluate(() => {
			const style = getComputedStyle(document.documentElement);
			const light = (name: string) => {
				const hex = style.getPropertyValue(name).trim().slice(1, 7);
				const [r, g, b] = [0, 2, 4].map((at) => {
					const part = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
					return part <= 0.04045
						? part / 12.92
						: ((part + 0.055) / 1.055) ** 2.4;
				});
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			};
			const out: Record<string, number> = {};
			for (const text of [
				'--tds-text',
				'--tds-strong',
				'--tds-second',
				'--tds-link',
				'--tds-error-text',
			]) {
				for (const ground of [
					'--tds-page',
					'--tds-row',
					'--tds-overlay',
					'--tds-selected',
				]) {
					const [a, b] = [light(text), light(ground)].sort((x, y) => y - x);
					out[`${text} on ${ground}`] = (a + 0.05) / (b + 0.05);
				}
			}
			// A line needs 3:1; lift it so one floor reads for both.
			const [a, b] = [light('--tds-field-line'), light('--tds-row')].sort(
				(x, y) => y - x,
			);
			out['--tds-field-line on --tds-row'] = ((a + 0.05) / (b + 0.05)) * 1.5;
			return out;
		});
		expect(Object.entries(ratios).filter(([, ratio]) => ratio < 4.5)).toEqual(
			[],
		);
		const ground = await page.evaluate(() =>
			getComputedStyle(document.documentElement)
				.getPropertyValue('--tds-page')
				.trim(),
		);
		expect(ground).toBe(scheme === 'light' ? '#f5f6f8' : '#1a1c20');
	});
}

// @covers design-system: A surface can be held dark
test('a dark surface stays dark in a light system, with the menu and question it opens', async ({
	page,
}) => {
	await page.emulateMedia({ colorScheme: 'light' });
	await open(page, 'dark', 960);
	const token = (selector: string, name: string) =>
		page
			.locator(selector)
			.first()
			.evaluate(
				(element, property) =>
					getComputedStyle(element).getPropertyValue(property).trim(),
				name,
			);
	expect(await token('[data-entry="dark"] .tds-page', '--tds-page')).toBe(
		'#1a1c20',
	);
	// Every colour token the light palette changes is held to its dark value.
	const held = await page.evaluate(() => {
		const dark = getComputedStyle(
			document.querySelector('[data-entry="dark"] .tds-page') as Element,
		);
		const root = getComputedStyle(document.documentElement);
		// The dark set as declared, to skip tokens both sets share.
		let darkSet: CSSStyleDeclaration | undefined;
		for (const sheet of Array.from(document.styleSheets))
			for (const rule of Array.from(sheet.cssRules))
				if (rule instanceof CSSStyleRule && rule.selectorText.includes('.tds-dark') && rule.style.getPropertyValue('--tds-page'))
					darkSet ??= rule.style;
		const same: string[] = [];
		for (const sheet of Array.from(document.styleSheets))
			for (const rule of Array.from(sheet.cssRules))
				if (rule instanceof CSSMediaRule && /light/.test(rule.conditionText))
					for (const inner of Array.from(rule.cssRules))
						if (
							inner instanceof CSSStyleRule &&
							inner.selectorText.startsWith(':root')
						)
							for (const name of Array.from(inner.style))
								if (
									name.startsWith('--tds-') &&
									inner.style.getPropertyValue(name).trim() !==
										darkSet?.getPropertyValue(name).trim() &&
									dark.getPropertyValue(name) === root.getPropertyValue(name)
								)
									same.push(name);
		return same;
	});
	expect(held).toEqual([]);
	await page.getByRole('button', { name: 'View' }).click();
	const menu = page.getByRole('menu', { name: 'View' });
	await expect(
		menu.getByRole('menuitemradio', { name: 'Chat' }),
	).toHaveAttribute('aria-checked', 'true');
	await expect(menu.getByRole('menuitemradio', { name: 'Chat' })).toBeFocused();
	expect(await token('.tds-menu', '--tds-overlay')).toBe('#262a31');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Delete…' }).click();
	await expect(page.getByRole('alertdialog')).toBeVisible();
	expect(await token('.tds-dialog', '--tds-overlay')).toBe('#262a31');
	await page.getByRole('button', { name: 'Cancel' }).click();
	// A page outside the surface follows the system.
	await open(page, 'fields', 960);
	expect(await token('[data-entry="fields"] .tds-page', '--tds-page')).toBe(
		'#f5f6f8',
	);
});

// @covers design-system: Places show counts and views show which is chosen
test('a tab shows how many things its place holds, and a pressed button says it is the view shown', async ({
	page,
}) => {
	await open(page, 'headers', 960);
	const tab = page.getByRole('tab', { name: /^Memories/ });
	await expect(tab.locator('.tds-tab-count')).toHaveText('12 items');
	await open(page, 'buttons', 960);
	const chat = page.getByRole('button', { name: 'Chat', exact: true });
	const configure = page.getByRole('button', { name: 'Configure', exact: true });
	await expect(chat).toHaveAttribute('aria-pressed', 'true');
	await configure.click();
	await expect(configure).toHaveAttribute('aria-pressed', 'true');
	await expect(chat).toHaveAttribute('aria-pressed', 'false');
});

// @covers design-system: Eight status words
test('Needs you is marked in the urgent colour, the same as Failed, and keeps its own shape', async ({
	page,
}) => {
	await open(page, 'status', 390);
	const marks = await page.evaluate(() => {
		const style = (status: string) =>
			getComputedStyle(
				document.querySelector(
					`[data-entry="status"] .tds-dot[data-status="${status}"]`,
				) as HTMLElement,
			);
		const needs = style('needs-you');
		const failed = style('failed');
		return {
			needs: needs.backgroundColor,
			ring: needs.boxShadow,
			failed: failed.backgroundColor,
			needsRadius: needs.borderTopLeftRadius,
			failedRadius: failed.borderTopLeftRadius,
		};
	});
	expect(marks.needs).toBe(marks.failed);
	expect(marks.ring).toContain(marks.failed);
	expect(marks.needsRadius).not.toBe(marks.failedRadius);
});

test('code in a card is as wide as the card, however wide the pane', async ({
	page,
}) => {
	await open(page, 'card', 1440);
	const edges = await page.evaluate(() => {
		const code = document.querySelector(
			'[data-entry="card"] .tds-card .tds-code',
		) as HTMLElement;
		const card = code.closest('.tds-card') as HTMLElement;
		const field = card.querySelector('textarea.tds-input') as HTMLElement;
		return {
			code: code.getBoundingClientRect().right,
			field: field.getBoundingClientRect().right,
			wide: card.getBoundingClientRect().width,
		};
	});
	expect(edges.wide).toBeGreaterThan(1100);
	expect(Math.abs(edges.code - edges.field)).toBeLessThanOrEqual(1);
});

/** Brings a part into view and gives the point at its middle, moved `dx` across. */
async function middleOf(part: Locator, dx = 0) {
	await part.scrollIntoViewIfNeeded();
	const box = await part.boundingBox();
	if (!box) throw new Error('The part is not drawn');
	return { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 };
}

/** Presses where a part is drawn, as a pointer does, whatever element takes the press there. */
async function pressAt(page: Page, part: Locator, dx = 0) {
	const { x, y } = await middleOf(part, dx);
	await page.mouse.click(x, y);
}

/** The cursor over the middle of a part, and whether what is there belongs to its row. */
async function cursorAt(part: Locator) {
	const point = await middleOf(part);
	return part.evaluate((element, { x, y }) => {
		const hit = document.elementFromPoint(x, y);
		return {
			inRow: Boolean(hit && element.closest('.tds-row')?.contains(hit)),
			cursor: hit ? getComputedStyle(hit).cursor : '',
		};
	}, point);
}

// @covers design-system: A switch row changes from anywhere on it
test('a switch row turns over once whether the switch, its words, its detail or the space between are pressed', async ({
	page,
}) => {
	for (const [entry, width, touch] of [
		['fields', 960, false],
		['card', 960, false],
		['card', 390, true],
	] as const) {
		const at = `${entry} at ${width}px`;
		await open(page, entry, width, touch);
		const root = page.locator(`[data-entry="${entry}"]`);
		const copy = root.getByRole('switch', { name: 'Copy on select', exact: true });
		const row = copy.locator('xpath=ancestor::div[contains(@class, "tds-row")][1]');
		const knob = row.locator('.tds-switch');
		await expect(copy, at).toBeChecked();
		// The switch drawn at the end of the row (issue #1005).
		await pressAt(page, knob);
		await expect(copy, `${at}: the switch`).not.toBeChecked();
		await pressAt(page, knob);
		await expect(copy, `${at}: the switch again`).toBeChecked();
		await copy.click();
		await expect(copy, `${at}: its words`).not.toBeChecked();
		// Just before the switch, between it and the words.
		const knobBox = await knob.boundingBox();
		if (!knobBox) throw new Error('The switch is not drawn');
		await pressAt(page, knob, -(knobBox.width / 2 + 6));
		await expect(copy, `${at}: the space before the switch`).toBeChecked();
		expect(await cursorAt(knob), `${at}: the switch looks pressable`).toEqual({ inRow: true, cursor: 'pointer' });
		// The keyboard reaches it and Space changes it.
		await copy.focus();
		await page.keyboard.press('Space');
		await expect(copy, `${at}: Space`).not.toBeChecked();
		await page.keyboard.press('Space');
		await expect(copy, `${at}: Space again`).toBeChecked();
		const detail = row.locator('.tds-row-detail');
		if (await detail.count()) {
			await pressAt(page, detail);
			await expect(copy, `${at}: its detail`).not.toBeChecked();
		}
	}
	// One that cannot be used changes from nothing, and its switch does not look pressable.
	await open(page, 'fields', 960);
	const sync = page.locator('[data-entry="fields"]').getByRole('switch', { name: 'Sync', exact: true });
	const syncKnob = sync.locator('xpath=ancestor::div[contains(@class, "tds-row")][1]').locator('.tds-switch');
	await pressAt(page, syncKnob);
	await pressAt(page, sync);
	await expect(sync).not.toBeChecked();
	expect(await cursorAt(syncKnob)).toEqual({ inRow: true, cursor: 'default' });
	expect(await cursorAt(sync)).toEqual({ inRow: true, cursor: 'default' });
});

// @covers design-system: A row can end in a switch of its own
// @covers design-system: The headings of a list in a card line up with its columns
test('a switch at the end of a row turns on without opening the row, and the headings of a list in a card line up with its columns', async ({
	page,
}) => {
	await open(page, 'list-card', 960);
	const entry = page.locator('[data-entry="list-card"]');
	const tidy = entry.getByRole('switch', { name: 'Tidy branches enabled' });
	await expect(tidy).not.toBeChecked();
	await tidy.click();
	await expect(tidy).toBeChecked();
	await expect(entry.getByText('Opened: nothing')).toBeVisible();
	// Pressed where the switch is drawn, as a pointer does.
	await pressAt(page, tidy.locator('.tds-switch'));
	await expect(tidy).not.toBeChecked();
	await pressAt(page, tidy.locator('.tds-switch'));
	await expect(tidy).toBeChecked();
	await expect(entry.getByText('Opened: nothing')).toBeVisible();
	// The keyboard reaches it and Space changes it.
	await tidy.focus();
	await page.keyboard.press('Space');
	await expect(tidy).not.toBeChecked();
	// The rest of the row still opens.
	await entry.getByRole('button', { name: /^Tidy branches/ }).click();
	await expect(entry.getByText('Opened: Tidy branches')).toBeVisible();
	const offsets = await page.evaluate(() => {
		const card = document.querySelector(
			'[data-entry="list-card"] .tds-card',
		) as HTMLElement;
		const heads = [...card.querySelectorAll('.tds-col-heads > *')].slice(1);
		const cells = [
			...(card.querySelector('.tds-row .tds-cols') as HTMLElement).children,
		];
		return heads.map(
			(head, index) =>
				head.getBoundingClientRect().left -
				(cells[index] as HTMLElement).getBoundingClientRect().left,
		);
	});
	expect(offsets).toHaveLength(2);
	for (const offset of offsets) expect(Math.abs(offset)).toBeLessThanOrEqual(1);
	// The page names the list, so its section has no name and stands off the header itself.
	const gap = await page.evaluate(() => {
		const entry = document.querySelector('[data-entry="list-card"]') as HTMLElement;
		const header = entry.querySelector('.tds-hd') as HTMLElement;
		const card = entry.querySelector('.tds-card') as HTMLElement;
		return {
			named: entry.querySelectorAll('.tds-sec').length,
			off: card.getBoundingClientRect().top - header.getBoundingClientRect().bottom,
		};
	});
	expect(gap.named).toBe(0);
	expect(Math.round(gap.off)).toBe(16);
	// The target is as tall as a finger needs under touch.
	await open(page, 'list-card', 390, true);
	const height = await page
		.locator('[data-entry="list-card"]')
		.getByRole('switch', { name: 'Tidy branches enabled' })
		.evaluate((element) => element.getBoundingClientRect().height);
	expect(height).toBeGreaterThanOrEqual(44);
});

for (const { width, touch, edge, tall } of [
	{ width: 1280, touch: false, edge: 24, tall: 36 },
	{ width: 390, touch: true, edge: 16, tall: 48 },
])
	// @covers design-system: A banner that opens something is one line across its page
	test(`a banner that opens something is one line across a ${width}px page`, async ({ page }) => {
		await open(page, 'states', width, touch);
		const banners = page.locator('[data-entry="states"] .tds-banner[data-press]');
		await expect(banners).toHaveCount(3);
		for (const banner of await banners.all()) {
			const at = await banner.evaluate((element) => {
				const scroller = element.closest('.tds-page-in') as HTMLElement;
				const left = scroller.getBoundingClientRect().left;
				const right = left + scroller.clientWidth;
				const box = element.getBoundingClientRect();
				const slot = element.querySelector('.tds-slot');
				const title = element.querySelector('.tds-row-press') as HTMLElement;
				// A path's box leaves out its stroke, half of which is past its end.
				const chevron = element.querySelector('.tds-end-next') as SVGSVGElement;
				const scale = chevron.getBoundingClientRect().width / chevron.viewBox.baseVal.width;
				const words = document.createRange();
				words.selectNodeContents(title);
				const ink = [...chevron.querySelectorAll('path')].map(
					(path) =>
						path.getBoundingClientRect().right +
						(parseFloat(getComputedStyle(path).strokeWidth) / 2) * scale,
				);
				return {
					left: box.left - left,
					right: right - box.right,
					height: box.height,
					radius: getComputedStyle(element).borderTopLeftRadius,
					mark: slot && slot.getBoundingClientRect().left - left,
					title: title.getBoundingClientRect().left - left,
					end: right - Math.max(...ink),
					// A cut title has a box for its words and one for its ellipsis.
					lines: new Set([...words.getClientRects()].map((line) => Math.round(line.bottom))).size,
					sideways: scroller.scrollWidth > scroller.clientWidth,
				};
			});
			expect(at).toMatchObject({ left: 0, right: 0, height: tall, radius: '0px', lines: 1, sideways: false });
			if (at.mark !== null) expect(at.mark).toBeCloseTo(edge, 0);
			expect(at.title).toBeCloseTo(at.mark === null ? edge : edge + 28, 0);
			expect(Math.abs(at.end - edge)).toBeLessThanOrEqual(1);
		}
		// A title that does not fit is cut, and its button keeps the whole name.
		const name = 'Installing the browser and everything a bot needs to use it on its own desktop';
		const long = banners.getByRole('button', { name, exact: true });
		await expect(long).toBeVisible();
		if (width === 390)
			expect(await long.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
	});

// @covers design-system: A banner can open what it tells of
// @covers design-system: A banner that opens something can be dismissed
test('the whole band opens a banner, and Dismiss does not', async ({ page }) => {
	await open(page, 'states', 960);
	const banner = page
		.locator('[data-entry="states"] .tds-banner[data-press]')
		.filter({ hasText: 'Bot image ready' });
	const press = banner.getByRole('button', { name: 'Bot image ready' });
	const dismiss = banner.getByRole('button', { name: 'Dismiss' });
	await banner.evaluate((element) => {
		const seen: string[] = [];
		(window as unknown as { __pressed: string[] }).__pressed = seen;
		element.addEventListener('click', (event) => {
			const button = (event.target as Element).closest('button');
			seen.push(button?.getAttribute('aria-label') ?? button?.textContent ?? 'nothing');
		});
	});
	const pressed = () =>
		page.evaluate(() => (window as unknown as { __pressed: string[] }).__pressed);
	const box = await banner.boundingBox();
	// On the chevron, and in the space between the words and Dismiss.
	await page.mouse.click(box!.x + box!.width - 28, box!.y + box!.height / 2);
	await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
	await dismiss.click();
	await press.focus();
	await page.keyboard.press('Enter');
	expect(await pressed()).toEqual(['Bot image ready', 'Bot image ready', 'Dismiss', 'Bot image ready']);
	await page.keyboard.press('Tab');
	await expect(dismiss).toBeFocused();
	await page.keyboard.press('Shift+Tab');
	await expect(press).toBeFocused();
	expect(await banner.evaluate((element) => getComputedStyle(element).boxShadow)).toContain('inset');
});

// @covers design-system: A banner can offer two ways out
test('a banner with two ways out offers both as buttons after its words', async ({ page }) => {
	await open(page, 'states', 960);
	const banner = page
		.locator('[data-entry="states"] .tds-banner')
		.filter({ hasText: 'changed on disk' });
	await expect(banner).toHaveAttribute('role', 'alert');
	const buttons = banner.getByRole('button');
	await expect(buttons).toHaveText(['Reload from disk', 'Keep local edits']);
	const text = await banner.locator('.tds-banner-text').boundingBox();
	const first = await buttons.first().boundingBox();
	expect(first!.x).toBeGreaterThanOrEqual(text!.x + text!.width);
});

for (const scheme of ['light', 'dark'] as const)
	for (const width of [960, 390])
		// @covers design-system: A choice in a dialog opens over the dialog
		// @covers design-system: A popup opened from a dialog stacks on it
		test(`a choice in a dialog opens over it without moving it, ${scheme} at ${width}px (#804)`, async ({
			page,
		}, testInfo) => {
			await page.emulateMedia({ colorScheme: scheme });
			await open(page, 'confirm', width, width < 600);
			await page.getByRole('button', { name: 'Delete worktree…' }).click();
			const dialog = page.getByRole('alertdialog', { name: 'Delete feat/open-path?' });
			await expect(dialog).toBeVisible();
			const box = dialog.getByRole('combobox');
			const place = async () => {
				const rect = await dialog.boundingBox();
				return rect && [rect.x, rect.y, rect.width, rect.height].map(Math.round);
			};
			const before = await place();
			await shot(page, testInfo, `dialog-choice-${scheme}-${width}-closed`);
			await box.click();
			await expect(page.getByRole('option')).toHaveCount(2);
			await shot(page, testInfo, `dialog-choice-${scheme}-${width}-open`);
			expect(await place(), 'the dialog keeps its place and size').toEqual(before);
			// Its options float over the dialog, outside it, and assistive
			// technology still reads them while the dialog is modal.
			await expect(dialog.getByRole('option')).toHaveCount(0);
			if (width >= 600)
				await expectBleedsIntoButton(box, page.getByRole('listbox', { name: 'Its 2 panels' }), 'Its 2 panels');
			await expect(page.getByRole('dialog', { name: 'Its 2 panels' })).toHaveAttribute('aria-modal', 'true');
			await expect(page.getByRole('listbox', { name: 'Its 2 panels' })).toMatchAriaSnapshot(`
				- listbox "Its 2 panels":
				  - option /Move to General/ [selected]
				  - option /Close them/
			`);
			await page.keyboard.press('Escape');
			await expect(page.getByRole('option')).toHaveCount(0);
			await expect(dialog).toBeVisible();
			await expect(box).toBeFocused();
			// Tab closes only the options.
			await box.click();
			await expect(page.getByRole('option')).toHaveCount(2);
			await page.keyboard.press('Tab');
			await expect(page.getByRole('option')).toHaveCount(0);
			await expect(dialog).toBeVisible();
			// A press where Delete is closes only the options: nothing is
			// deleted. (On a phone the options' sheet covers the buttons.)
			if (width >= 600) {
				await box.click();
				await expect(page.getByRole('option')).toHaveCount(2);
				const verb = await dialog.getByRole('button', { name: 'Delete' }).boundingBox();
				if (!verb) throw new Error('Delete is not on screen');
				await page.mouse.click(verb.x + verb.width / 2, verb.y + verb.height / 2);
				await expect(page.getByRole('option')).toHaveCount(0);
				await expect(dialog).toBeVisible();
				expect(await place()).toEqual(before);
			}
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(page.getByRole('status')).toHaveText('Kept');
		});

/** The lines the tile's buttons stand on, as how many each holds. */
function actionLines(page: Page): Promise<number[]> {
	return page.locator('.tds-tile-actions > .tds-button').evaluateAll((buttons) => {
		const lines = new Map<number, number>();
		for (const button of buttons) {
			const top = Math.round(button.getBoundingClientRect().top);
			lines.set(top, (lines.get(top) ?? 0) + 1);
		}
		return [...lines.values()];
	});
}

// @covers design-system: A tile grid has no holes
test('a tile grid is placed again as its pane narrows, and never leaves a hole', async ({ page }) => {
	await open(page, 'tiles', 1440);
	const grid = page.locator('.tds-tiles');
	/** Columns, and how much of the grid's content box its tiles and gaps leave bare. */
	const drawn = () =>
		grid.evaluate((element) => {
			const style = getComputedStyle(element);
			const columns = style.gridTemplateColumns.split(' ').map(Number.parseFloat);
			const rows = style.gridTemplateRows.split(' ').map(Number.parseFloat);
			const gap = Number.parseFloat(style.columnGap);
			const span = (tracks: number[]) => tracks.reduce((sum, track) => sum + track + gap, 0);
			// Each tile with one gap on two sides tiles the plane exactly once.
			const covered = [...element.children].reduce((sum, tile) => {
				const box = tile.getBoundingClientRect();
				return sum + (box.width + gap) * (box.height + gap);
			}, 0);
			return {
				columns: columns.length,
				bare: Math.abs(Math.round((span(columns) * span(rows) - covered) / 1000)),
				sideways: element.scrollWidth > element.clientWidth,
			};
		});
	for (const [width, columns] of [
		[1440, 5],
		[1100, 4],
		[900, 3],
		[600, 2],
		[390, 1],
		[240, 1],
	]) {
		await page.locator('[data-entry="tiles"]').evaluate((frame, next) => {
			(frame as HTMLElement).style.width = `${next}px`;
		}, width);
		await expect.poll(drawn, { message: `${width}px` }).toEqual({ columns, bare: 0, sideways: false });
	}
});

// @covers design-system: A tile's actions share their lines
test("a tile's actions stand on one line, then on lines that share them", async ({ page }) => {
	await open(page, 'tiles', 900);
	const actions = page.locator('.tds-tile-actions');
	expect(await actionLines(page)).toEqual([5]);
	const edges = await actions.evaluate((row) => {
		const boxes = [...row.children].map((button) => button.getBoundingClientRect());
		return {
			start: Math.round(boxes[0].left - (row.previousElementSibling as Element).getBoundingClientRect().left),
			gaps: boxes.slice(1).map((box, index) => Math.round(box.left - boxes[index].right)),
		};
	});
	expect(edges).toEqual({ start: 0, gaps: [8, 8, 8, 8] });

	// Just too narrow for the last button, so a greedy line would leave it alone.
	const needed = await actions.evaluate((row) => {
		const last = row.lastElementChild as Element;
		return last.getBoundingClientRect().right - (row.firstElementChild as Element).getBoundingClientRect().left;
	});
	await actions.evaluate((row, width) => {
		(row as HTMLElement).style.width = `${width}px`;
	}, needed - 20);
	await expect.poll(async () => (await actionLines(page)).length).toBe(2);
	expect((await actionLines(page)).at(-1)).toBeGreaterThan(1);
	expect(
		await actions.evaluate((row) => {
			const boxes = [...row.children].map((button) => button.getBoundingClientRect());
			const below = boxes.find((box) => box.top > boxes[0].top) as DOMRect;
			return { start: Math.round(below.left - boxes[0].left), gap: Math.round(below.top - boxes[0].bottom) };
		}),
	).toEqual({ start: 0, gap: 8 });
});
