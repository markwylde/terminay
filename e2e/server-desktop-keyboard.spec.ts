import { keepReviewImages } from './support/review-images';
import { type Browser, expect, type Page } from '@playwright/test';
import { test } from './support/isolated-test';
import {
	type SharedWebShellFixture,
	startSharedWebShellFixture,
} from './support/shared-web-shell-fixture';

/**
 * Typing on the server desktop from a touch device. A headless browser shows no
 * keyboard, so what stands for it is focus on the field the keyboard edits, and
 * the keys the desktop receives.
 */

declare global {
	interface Window {
		setPrimaryPointer: (touch: boolean) => void;
	}
}

const PAGE = '/e2e/fixtures/server-desktop-keyboard.html';
const KEY = {
	Backspace: 0xff08,
	Tab: 0xff09,
	Enter: 0xff0d,
	Escape: 0xff1b,
	Left: 0xff51,
} as const;

let fixture: SharedWebShellFixture;
test.describe.configure({ mode: 'default' });
test.beforeAll(async () => {
	fixture = await startSharedWebShellFixture({ pages: [PAGE] });
});
test.afterAll(async () => {
	await fixture?.close();
});

const PHONE = {
	viewport: { width: 390, height: 740 },
	hasTouch: true,
	isMobile: true,
} as const;

async function open(
	browser: Browser,
	options: Parameters<Browser['newContext']>[0] = PHONE,
	query = '',
): Promise<Page> {
	const context = await browser.newContext(options);
	const page = await context.newPage();
	// A visual viewport the test can shrink, as a device's keyboard does.
	await page.addInitScript(() => {
		const viewport = Object.assign(new EventTarget(), {
			width: window.innerWidth,
			height: window.innerHeight,
			scale: 1,
		});
		Object.defineProperty(window, 'visualViewport', { value: viewport });
		// A pointer query the test can answer, as plugging in a mouse does.
		const real = window.matchMedia.bind(window);
		const pointer = real('(pointer: coarse)');
		let touch = pointer.matches;
		Object.defineProperty(pointer, 'matches', { get: () => touch });
		window.matchMedia = (query) =>
			query === '(pointer: coarse)' ? pointer : real(query);
		window.setPrimaryPointer = (next) => {
			touch = next;
			pointer.dispatchEvent(new Event('change'));
		};
	});
	await page.goto(`${fixture.origin}${PAGE}${query}`, {
		waitUntil: 'commit',
		timeout: 60_000,
	});
	await expect(
		page.locator('[data-server-desktop-viewer="open"]').first(),
	).toBeVisible({ timeout: 60_000 });
	return page;
}

const button = (page: Page) =>
	page.getByRole('button', { name: 'Keyboard', exact: true });
const field = (page: Page) => page.locator('.server-desktop-vnc__keyboard');
const keys = (page: Page) => page.evaluate(() => window.standIn.keys);
const text = (page: Page) => page.evaluate(() => window.standIn.text());
const resizeViewport = (page: Page, height: number) =>
	page.evaluate((next) => {
		Object.assign(window.visualViewport as object, { height: next });
		window.visualViewport?.dispatchEvent(new Event('resize'));
	}, height);

async function raise(page: Page) {
	await button(page).tap();
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
	await expect(field(page)).toBeFocused();
}
async function expectLowered(page: Page) {
	await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
	await expect(field(page)).not.toBeFocused();
}
/** Focus that returns to the field by itself does not raise the keyboard. */
async function expectRaisedOnlyByTap(page: Page) {
	await button(page).tap();
	await expectLowered(page);
	await field(page).evaluate((element: HTMLElement) => element.focus());
	await expectLowered(page);
}
/** Put a screenshot with the results, for the pull request. */
async function shoot(page: Page, name: string) {
	if (!keepReviewImages(test.info())) return;
	const path = test.info().outputPath(`${name}.png`);
	await page.screenshot({ path });
	await test.info().attach(name, { path, contentType: 'image/png' });
}

// @covers server-desktop: A Keyboard button on touch devices
// @covers server-desktop: Typing on the desktop from a touch device
test('Keyboard raises and lowers the keyboard, and what was typed is forgotten', async ({
	browser,
}) => {
	const page = await open(browser);
	await expectLowered(page);
	await raise(page);
	await page.keyboard.insertText('secret');
	await expect.poll(() => text(page)).toBe('secret');
	await button(page).tap();
	await expectLowered(page);
	expect(await field(page).inputValue()).toBe('');
	// A hardware keyboard carries on where the on-screen one left off.
	await page.keyboard.press('x');
	await expect.poll(() => text(page)).toBe('secretx');
	await raise(page);
	await page.context().close();
});

// @covers server-desktop: Typing on the desktop from a touch device
test('text in any script, corrections and the other keys reach the desktop', async ({
	browser,
}) => {
	const page = await open(browser);
	await raise(page);

	for (let press = 0; press < 3; press++) await page.keyboard.press('Backspace');
	await expect
		.poll(() => keys(page))
		.toEqual([KEY.Backspace, KEY.Backspace, KEY.Backspace]);

	for (const character of 'Héllo €😀') await page.keyboard.insertText(character);
	await expect.poll(() => text(page)).toBe('Héllo €😀');

	// Enter, then a word the device corrects in place.
	await page.keyboard.press('Enter');
	await page.keyboard.type('teh');
	await expect.poll(() => text(page)).toBe('Héllo €😀\nteh');
	await field(page).evaluate((element: HTMLTextAreaElement) => {
		const end = element.value.length;
		element.setSelectionRange(end - 3, end);
	});
	await page.keyboard.insertText('the');
	await expect.poll(() => text(page)).toBe('Héllo €😀\nthe');

	// A composing keyboard: intermediate text ends as the composed text.
	await page.keyboard.press('Enter');
	const session = await page.context().newCDPSession(page);
	for (const composed of ['n', 'ni', '你'])
		await session.send('Input.imeSetComposition', {
			text: composed,
			selectionStart: composed.length,
			selectionEnd: composed.length,
		});
	await session.send('Input.insertText', { text: '你' });
	await expect.poll(() => text(page)).toBe('Héllo €😀\nthe\n你');

	const before = (await keys(page)).length;
	for (const key of ['Enter', 'Tab', 'Escape', 'ArrowLeft'])
		await page.keyboard.press(key);
	await expect
		.poll(async () => (await keys(page)).slice(before))
		.toEqual([KEY.Enter, KEY.Tab, KEY.Escape, KEY.Left]);
	await expect(field(page)).toBeFocused();
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
	await page.context().close();
});

// @covers server-desktop: Typing on the desktop from a touch device
test('tapping the desktop clicks there and keeps the keyboard up', async ({
	browser,
}) => {
	const page = await open(browser);
	await raise(page);
	await page.keyboard.insertText('one');
	const canvas = page.locator('.server-desktop-vnc canvas').first();
	await canvas.tap({ position: { x: 120, y: 300 } });
	await expect
		.poll(() => page.evaluate(() => window.standIn.clicks.length))
		.toBe(1);
	await expect(field(page)).toBeFocused();
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.insertText(' two');
	await expect.poll(() => text(page)).toBe('one two');
	await page.context().close();
});

// @covers server-desktop: Typing on the desktop from a touch device
test('pasting sends the clipboard to the desktop and keeps the keyboard up', async ({
	browser,
}) => {
	const page = await open(browser);
	await raise(page);
	const paste = () =>
		page.evaluate(() => {
			const clipboardData = new DataTransfer();
			clipboardData.setData('text/plain', 'pasted');
			document.activeElement?.dispatchEvent(
				new ClipboardEvent('paste', {
					clipboardData,
					bubbles: true,
					cancelable: true,
				}),
			);
		});
	const pastes = () => page.evaluate(() => window.standIn.pastes);

	// The keyboard's own Paste edits the field directly.
	await paste();
	await expect.poll(pastes).toEqual(['pasted']);
	await expect(field(page)).toBeFocused();

	// A paste shortcut borrows focus for an instant, and gives it back.
	await page.keyboard.down('Control');
	await field(page).dispatchEvent('keydown', {
		key: 'v',
		code: 'KeyV',
		ctrlKey: true,
	});
	await expect(page.locator('.server-desktop-vnc__paste-catcher')).toBeFocused();
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
	await paste();
	await page.keyboard.up('Control');
	await expect.poll(pastes).toEqual(['pasted', 'pasted']);
	await expect(field(page)).toBeFocused();
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');

	// One that never brings a paste gives it back too.
	await field(page).dispatchEvent('keydown', {
		key: 'v',
		code: 'KeyV',
		ctrlKey: true,
	});
	await expect(field(page)).toBeFocused({ timeout: 60_000 });
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');

	// The shortcut's modifier is not left held on the desktop, and what was
	// typed before a paste is out of a later correction's reach.
	expect(await page.evaluate(() => window.standIn.held())).toEqual([]);
	await page.keyboard.insertText('teh');
	await expect.poll(() => text(page)).toBe('teh');
	await paste();
	await expect.poll(async () => (await pastes()).length).toBe(3);
	expect((await field(page).inputValue()).trim()).toBe('');
	await page.context().close();
});

// @covers server-desktop: Typing on the desktop from a touch device
test('moving the caret or a shortcut in the field changes nothing on the desktop', async ({
	browser,
}) => {
	const page = await open(browser);
	await raise(page);
	await page.keyboard.insertText('hello');
	await expect.poll(() => text(page)).toBe('hello');

	// Dragging on the space bar can take the caret back among the spaces.
	await field(page).evaluate((element: HTMLTextAreaElement) =>
		element.setSelectionRange(30, 30),
	);
	await expect
		.poll(() =>
			field(page).evaluate(
				(element: HTMLTextAreaElement) =>
					element.selectionStart === element.value.length,
			),
		)
		.toBe(true);
	await page.keyboard.insertText('a');
	await expect.poll(() => text(page)).toBe('helloa');

	// Select all, then Backspace, is one Backspace.
	await page.keyboard.press('Control+a');
	await page.keyboard.press('Backspace');
	await expect.poll(() => text(page)).toBe('hello');
	expect(await page.evaluate(() => window.standIn.held())).toEqual([]);
	await page.context().close();
});

// @covers server-desktop: A Keyboard button on touch devices
test('a keyboard the device dismisses is lowered, and the next tap raises it', async ({
	browser,
}) => {
	const page = await open(browser);
	// iOS: Done takes focus away.
	await raise(page);
	await field(page).evaluate((element: HTMLElement) => element.blur());
	await expectLowered(page);
	// Android: Back leaves focus where it was.
	await raise(page);
	await page.waitForTimeout(1_100); // Past the time a keyboard takes to move.
	await resizeViewport(page, 420);
	await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
	await resizeViewport(page, 740);
	await expectLowered(page);
	await raise(page);
	await expectRaisedOnlyByTap(page);
	await page.context().close();
});

// @covers server-desktop: A Keyboard button on touch devices
test('losing the desktop in any way lowers the keyboard', async ({ browser }) => {
	const page = await open(browser);

	// Leaving the tab.
	await raise(page);
	await page.evaluate(() => window.standIn.showTab(false));
	await expect(button(page)).toHaveCount(0);
	await page.evaluate(() => window.standIn.showTab(true));
	await expectLowered(page);

	// A disconnection, then reconnecting.
	await raise(page);
	await page.evaluate(() => window.standIn.drop());
	await expect(button(page)).toHaveCount(0);
	await page.locator('[data-server-desktop-action="overlay-reconnect"]').tap();
	await expectLowered(page);

	// Reconnecting a desktop that is still there.
	await raise(page);
	await page.getByRole('button', { name: 'Desktop options' }).tap();
	await page.getByRole('menuitem', { name: 'Reconnect' }).tap();
	await expectLowered(page);

	// Giving up control: what is typed goes nowhere.
	await raise(page);
	await page.getByRole('button', { name: 'Give up control' }).tap();
	await expect(button(page)).toHaveCount(0);
	const before = (await keys(page)).length;
	await page.keyboard.type('lost');
	await expect(page.getByRole('button', { name: 'Take control' })).toBeVisible();
	expect((await keys(page)).length).toBe(before);

	// Another device taking control.
	await page.getByRole('button', { name: 'Take control' }).tap();
	await expectLowered(page);
	await raise(page);
	await page.evaluate(() => window.standIn.takeOver());
	await expect(page.getByText('Taken over by Laptop.')).toBeVisible();
	await expect(button(page)).toHaveCount(0);
	await expect(field(page)).toHaveCount(0);
	await page.context().close();
});

// @covers server-desktop: A size too small to show leaves the desktop's size
test('a hidden or collapsed tab never asks the desktop for a size, and asks for its own when it returns', async ({
	browser,
}) => {
	const page = await open(
		browser,
		{ viewport: { width: 1000, height: 700 } },
		'?resize',
	);
	const sizes = () => page.evaluate(() => window.standIn.sizes);
	/** The room the tab gives the desktop. */
	const room = () =>
		page
			.locator('[data-server-desktop-canvas]')
			.evaluate((element) => [element.clientWidth, element.clientHeight]);
	await page.setViewportSize({ width: 1010, height: 710 });
	await expect.poll(async () => (await sizes()).at(-1)).toEqual(await room());

	for (const [width, height] of [
		[900, 650],
		[960, 720],
		[870, 610],
		[1000, 700],
	] as const) {
		const before = (await sizes()).length;
		await page.evaluate(() => window.standIn.showTab(false));
		await page.setViewportSize({ width, height });
		// Longer than the viewer waits between two requests.
		await page.waitForTimeout(300);
		expect((await sizes()).slice(before)).toEqual([]);
		await page.evaluate(() => window.standIn.showTab(true));
		await expect.poll(async () => (await sizes()).at(-1)?.[0]).toBe(width);
		await page.waitForTimeout(300);
		// Nothing in between: not nothing, nor the size of where it was kept.
		expect((await sizes()).slice(before)).toEqual([await room()]);
	}

	// A tab still on screen, but too short to be a desktop.
	const before = (await sizes()).length;
	await page.setViewportSize({ width: 1000, height: 50 });
	await expect.poll(async () => (await room())[1]).toBeLessThan(32);
	await page.waitForTimeout(300);
	expect((await sizes()).slice(before)).toEqual([]);
	await page.setViewportSize({ width: 940, height: 680 });
	await expect.poll(async () => (await sizes()).at(-1)).toEqual(await room());
	await page.context().close();
});

// @covers server-desktop: A Keyboard button on touch devices
test('a tab that shows a copy has no Keyboard button', async ({ browser }) => {
	const page = await open(browser, PHONE, '?copy');
	await expect(page.locator('[data-server-desktop-tab]')).toHaveCount(2);
	await expect(button(page)).toHaveCount(1);
	await expect(
		page
			.locator('[data-server-desktop-live="true"]')
			.getByRole('button', { name: 'Keyboard', exact: true }),
	).toHaveCount(1);

	// Using the copy moves the viewer there, and the keyboard stays behind.
	await raise(page);
	await page.locator('[data-server-desktop-mirror="true"]').tap();
	await expect(
		page.locator('[data-server-desktop-tab="two"]'),
	).toHaveAttribute('data-server-desktop-live', 'true');
	await expectLowered(page);
	await page.context().close();
});

// @covers server-desktop: A Keyboard button on touch devices
test('the button goes when a mouse becomes the primary pointer', async ({
	browser,
}) => {
	const page = await open(browser);
	await raise(page);
	// Emulation cannot swap the pointer, so the query's own answer is changed.
	await page.evaluate(() => window.setPrimaryPointer(false));
	await expect(button(page)).toHaveCount(0);
	await expect(field(page)).not.toBeFocused();
	await page.evaluate(() => window.setPrimaryPointer(true));
	await expectLowered(page);
	await page.context().close();
});

// @covers server-desktop: A Keyboard button on touch devices
for (const width of [320, 390, 820])
	test(`the bar fits a touch screen ${width}px wide`, async ({ browser }) => {
		const page = await open(browser, {
			...PHONE,
			viewport: { width, height: 740 },
		});
		await expect(button(page)).toBeVisible();
		const boxes = await page
			.locator('.server-desktop__bar')
			.evaluate((bar) =>
				[...bar.querySelectorAll('button, [data-server-desktop-sharing]')].map(
					(element) => {
						const box = element.getBoundingClientRect();
						return {
							name: element.textContent?.trim() ?? '',
							left: box.left,
							right: box.right,
							top: box.top,
							height: box.height,
						};
					},
				),
			);
		for (const box of boxes) {
			expect(box.left, box.name).toBeGreaterThanOrEqual(0);
			expect(box.right, box.name).toBeLessThanOrEqual(width);
		}
		expect(boxes[0]?.name).toBe('Give up control');
		expect(boxes[1]?.name).toBe('Keyboard');
		expect(boxes[1]?.height).toBeGreaterThanOrEqual(44);
		// One row: each control starts after the one before it.
		for (let at = 1; at < boxes.length; at++)
			expect(boxes[at]?.left).toBeGreaterThanOrEqual(boxes[at - 1]?.right ?? 0);
		await page.context().close();
	});

// @covers server-desktop: A Keyboard button on touch devices
for (const colorScheme of ['light', 'dark'] as const)
	test(`with the system ${colorScheme}, the bar on a phone and with a mouse`, async ({
		browser,
	}) => {
		const phone = await open(browser, { ...PHONE, colorScheme });
		await shoot(phone, `phone-${colorScheme}-lowered`);
		await raise(phone);
		await phone.keyboard.insertText('Hello from my phone');
		await expect.poll(() => text(phone)).toBe('Hello from my phone');
		await phone.waitForTimeout(300); // The desktop's picture follows the key.
		await shoot(phone, `phone-${colorScheme}-raised`);
		await phone.context().close();

		const desktop = await open(browser, {
			viewport: { width: 1280, height: 800 },
			colorScheme,
		});
		await expect(
			desktop.getByRole('button', { name: 'Give up control' }),
		).toBeVisible();
		await expect(button(desktop)).toHaveCount(0);
		await shoot(desktop, `desktop-${colorScheme}`);
		await desktop.context().close();
	});
