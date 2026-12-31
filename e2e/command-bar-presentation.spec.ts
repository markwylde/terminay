import type { Locator } from '@playwright/test';
import { expect, test } from './support/browser-workspace';
import { expectHomeSection } from './support/home-tabs';
import { reviewImage } from './support/review-images';
import { chooseOption } from './support/settings';

async function textContrast(text: Locator, pseudo?: string): Promise<number> {
	return text.evaluate((element, pseudoElement) => {
		const surface = element.closest('[role="dialog"]');
		if (!surface) throw new Error('Missing Command bar surface');
		const foregroundStyle = getComputedStyle(element, pseudoElement);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = 1;
		const pixel = canvas.getContext('2d', { willReadFrequently: true });
		if (!pixel) throw new Error('Cannot measure the composited search colours');

		const luminance = () => {
			const [red, green, blue] = Array.from(pixel.getImageData(0, 0, 1, 1).data)
				.slice(0, 3)
				.map((value) => {
					const channel = value / 255;
					return channel <= 0.04045
						? channel / 12.92
						: ((channel + 0.055) / 1.055) ** 2.4;
				});
			return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
		};

		const backgrounds = [];
		for (
			let node: Element | null = element;
			node && node !== surface.parentElement;
			node = node.parentElement
		) {
			backgrounds.unshift(getComputedStyle(node).backgroundColor);
		}
		for (const colour of backgrounds) {
			pixel.fillStyle = colour;
			pixel.fillRect(0, 0, 1, 1);
		}
		if (pixel.getImageData(0, 0, 1, 1).data[3] !== 255)
			throw new Error('Command Bar contrast requires an opaque surface');
		const background = luminance();
		pixel.globalAlpha = Number(foregroundStyle.opacity);
		pixel.fillStyle = foregroundStyle.color;
		pixel.fillRect(0, 0, 1, 1);
		const foreground = luminance();
		return (
			(Math.max(background, foreground) + 0.05) /
			(Math.min(background, foreground) + 0.05)
		);
	}, pseudo);
}

async function expectPointerPresentation(
	bar: Locator,
	hasTouch: boolean,
	width: number,
) {
	const close = bar.getByRole('button', { name: 'Close command bar' });
	const prompt = bar.getByRole('searchbox', { name: 'Search commands' });
	const esc = close.getByText('ESC', { exact: true });
	const closeText = close.getByText('Close', { exact: true });
	const hints = [
		bar.getByText(/^(Ctrl\+|⌘)0$/u, { exact: true }),
		bar.getByText('to navigate', { exact: false }),
		bar.getByText('⏎', { exact: true }).first(),
	];

	await expect(bar).toHaveCSS('opacity', '1');
	const [barBox, promptBox, closeBox] = await Promise.all([
		bar.boundingBox(),
		prompt.boundingBox(),
		close.boundingBox(),
	]);
	if (!barBox || !promptBox || !closeBox)
		throw new Error('The search row is not fully visible');
	expect.soft(barBox.x, 'left overlay gutter').toBeGreaterThan(0);
	expect
		.soft(barBox.x + barBox.width, 'right overlay gutter')
		.toBeLessThan(width);
	expect
		.soft(promptBox.x + promptBox.width, 'search fits beside Close')
		.toBeLessThanOrEqual(closeBox.x);
	expect
		.soft(closeBox.x + closeBox.width, 'Close fits inside the dialog')
		.toBeLessThan(barBox.x + barBox.width);

	const shown = hasTouch ? [closeText] : [esc, ...hints];
	const hidden = hasTouch ? [esc, ...hints] : [closeText];
	await Promise.all([
		...shown.map((locator) =>
			expect.soft(locator).toBeVisible({ timeout: 1000 }),
		),
		...hidden.map((locator) =>
			expect.soft(locator).toBeHidden({ timeout: 1000 }),
		),
	]);
	if (hasTouch) {
		expect
			.soft(closeBox.height, 'Close touch target height')
			.toBeGreaterThanOrEqual(44);
		expect
			.soft(closeBox.width, 'Close touch target width')
			.toBeGreaterThanOrEqual(44);
	}
}

for (const colorScheme of ['dark', 'light'] as const) {
	for (const hasTouch of [false, true]) {
		const device = hasTouch ? 'touch' : 'mouse';
		test.describe(`${colorScheme}, ${device}`, () => {
			test.use({ hasTouch, reducedMotion: 'reduce' });

			// @covers settings-shortcuts-and-desktop-integration: Command Bar contents
			test('the Command bar fits its pointer and keeps the search prompt readable', async ({
				mainWindow,
				browserCommand,
			}, testInfo) => {
				await mainWindow.setViewportSize({ width: 1120, height: 780 });
				await mainWindow
					.getByRole('menubar')
					.getByRole('menuitem', { name: 'Terminay', exact: true })
					.click();
				await mainWindow
					.getByRole('menu', { name: 'Terminay', exact: true })
					.getByRole('menuitem', { name: 'Settings', exact: true })
					.click();
				const settings = mainWindow.locator('[data-in-page-window="settings"]');
				await settings
					.getByRole('button', { name: 'This device', exact: true })
					.click();
				await settings
					.getByRole('button', { name: 'Appearance', exact: true })
					.click();
				await chooseOption(settings, 'Appearance', colorScheme);
				await settings
					.getByRole('button', { name: 'Close', exact: true })
					.click();
				await mainWindow
					.getByRole('button', { name: 'Home', exact: true })
					.click();
				await expectHomeSection(mainWindow, 'home');
				await expect(mainWindow.locator('html')).toHaveAttribute(
					'data-tds-theme',
					colorScheme,
				);
				if (hasTouch) {
					await mainWindow.setViewportSize({ width: 390, height: 844 });
					await mainWindow
						.getByRole('button', { name: 'Open command bar', exact: true })
						.tap();
				} else {
					await browserCommand('open-command-bar');
				}
				const bar = mainWindow.getByRole('dialog', { name: 'Command bar' });
				const prompt = bar.getByRole('searchbox', { name: 'Search commands' });
				const close = bar.getByRole('button', { name: 'Close command bar' });
				await expect(prompt).toHaveValue('');
				await expect(bar).toHaveCSS('opacity', '1');
				await reviewImage(
					mainWindow,
					testInfo,
					`command-bar-${colorScheme}-${device}`,
				);
				const contrast = await textContrast(prompt, '::placeholder');
				await testInfo.attach('Search placeholder contrast', {
					body: contrast.toFixed(2),
					contentType: 'text/plain',
				});
				expect
					.soft(contrast, 'search placeholder contrast')
					.toBeGreaterThanOrEqual(4.5);
				await expectPointerPresentation(bar, hasTouch, hasTouch ? 390 : 1120);
				const activeRow = bar.locator('.macro-launcher-item--active');
				const activeDescription = activeRow.getByText(
					'Open a new project in this window.',
					{ exact: true },
				);
				expect
					.soft(
						await textContrast(activeDescription),
						'active description contrast',
					)
					.toBeGreaterThanOrEqual(4.5);

				if (hasTouch) {
					const description = bar.getByText(
						'Run something on a schedule or when something happens.',
						{ exact: true },
					);
					const layout = await description.evaluate((element) => {
						const text = document.createRange();
						text.selectNodeContents(element);
						return {
							lines: new Set(
								Array.from(text.getClientRects(), (rect) => rect.top),
							).size,
							clipped: element.scrollWidth > element.clientWidth + 1,
						};
					});
					expect
						.soft(
							layout.lines,
							'the automation description wraps onto multiple lines',
						)
						.toBeGreaterThan(1);
					expect
						.soft(
							layout.clipped,
							'the description fits without horizontal clipping',
						)
						.toBe(false);
					await prompt.fill('show tabs');
					await close.tap();
					await expect(bar).toBeHidden();
					await expectHomeSection(mainWindow, 'home');
				} else {
					const shortcut = activeRow.getByText(/^(Ctrl\+|⌘)P$/u, {
						exact: true,
					});
					expect
						.soft(
							await textContrast(shortcut),
							'active shortcut keycap contrast',
						)
						.toBeGreaterThanOrEqual(4.5);
					await mainWindow.keyboard.press('Escape');
					await expect(bar).toBeHidden();
				}

				const alternate = hasTouch
					? { width: 1120, height: 780 }
					: { width: 390, height: 844 };
				await mainWindow.setViewportSize(alternate);
				await browserCommand('open-command-bar');
				await expectPointerPresentation(bar, hasTouch, alternate.width);
				await mainWindow.keyboard.press('ArrowDown');
				await expect(bar.locator('.macro-launcher-item--active')).toContainText(
					'New automation',
				);
				await mainWindow.keyboard.press('ArrowUp');
				await expect(bar.locator('.macro-launcher-item--active')).toContainText(
					'New project',
				);
				await mainWindow.keyboard.press('Escape');
				await expect(bar).toBeHidden();
				await expectHomeSection(mainWindow, 'home');
				await browserCommand('open-command-bar');
				await prompt.fill('show tabs');
				await mainWindow.keyboard.press('Enter');
				await expect(bar).toBeHidden();
				await expectHomeSection(mainWindow, 'tabs');
			});
		});
	}
}
