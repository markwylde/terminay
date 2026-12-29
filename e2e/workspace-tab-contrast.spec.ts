import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { sendAppCommand } from './support/app';
import { createStartedProject } from './support/project-start';
import { reviewImage } from './support/review-images';
import { setDeviceAppearance } from './support/settings';
import { openProjectEditWindow, submitEditWindow } from './support/ui';

async function renderedContrast(locator: Locator): Promise<number> {
	return locator.evaluate((element) => {
		const context = document.createElement('canvas').getContext('2d', {
			willReadFrequently: true,
		});
		if (!context) throw new Error('Could not sample the tab colors');

		const paint = (color: string) => {
			context.fillStyle = color;
			context.fillRect(0, 0, 1, 1);
		};
		const luminance = () => {
			const channels = [...context.getImageData(0, 0, 1, 1).data]
				.slice(0, 3)
				.map((value) => value / 255)
				.map((value) =>
					value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
				);
			return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
		};

		const ancestors: Element[] = [];
		for (let node: Element | null = element; node; node = node.parentElement) {
			ancestors.unshift(node);
		}

		// Paint the translucent tab fills over the actual strip. Project tabs put
		// their fill in ::before, and close controls reduce the glyph's opacity.
		paint('white');
		for (const node of ancestors) {
			paint(getComputedStyle(node).backgroundColor);
			if (node.matches('.project-tab')) {
				paint(getComputedStyle(node, '::before').backgroundColor);
			}
		}
		const background = luminance();
		const foregroundStyle = getComputedStyle(element);
		context.globalAlpha = Number(foregroundStyle.opacity);
		paint(foregroundStyle.color);
		const foreground = luminance();
		return (
			(Math.max(background, foreground) + 0.05) /
			(Math.min(background, foreground) + 0.05)
		);
	});
}

async function holdTabTransitionsOnLightSwitch(page: Page): Promise<void> {
	await page.evaluate(() => {
		const root = document.documentElement;
		const observer = new MutationObserver(() => {
			if (root.dataset.tdsTheme !== 'light') return;
			observer.disconnect();

			// Sample a frame during the actual theme switch, independent of how
			// many frames the test runner can observe on a busy host.
			document.body.getBoundingClientRect();
			for (const animation of document.getAnimations()) {
				const target = (animation.effect as KeyframeEffect | null)?.target;
				if (
					animation instanceof CSSTransition &&
					['color', 'background-color', 'opacity', 'box-shadow'].includes(
						animation.transitionProperty,
					) &&
					(target?.closest('.project-tab, .dv-tab') ||
						target?.matches(
							'.app-shell, .project-tabbar, .dv-tabs-and-actions-container',
						))
				) {
					animation.pause();
					animation.currentTime = 50;
				}
			}
		});
		observer.observe(root, {
			attributes: true,
			attributeFilter: ['data-tds-theme'],
		});
	});
}

async function settleTransitions(page: Page) {
	await page.evaluate(() =>
		Promise.allSettled(
			document
				.getAnimations()
				.filter(
					(animation) =>
						animation instanceof CSSTransition &&
						animation.playState === 'running',
				)
				.map((animation) => animation.finished),
		),
	);
}

type ContrastCheck = readonly [name: string, target: Locator, minimum: number];

async function expectContrast(checks: readonly ContrastCheck[], state: string) {
	for (const [name, target, minimum] of checks) {
		await expect(target).toBeVisible();
		expect
			.soft(await renderedContrast(target), `${name} ${state}`)
			.toBeGreaterThanOrEqual(minimum);
	}
}

async function expectSelection(
	active: Locator,
	inactive: Locator,
	fill?: '::before',
) {
	const appearance = (tab: Locator) =>
		tab.evaluate(
			(element, pseudo) => ({
				fill: getComputedStyle(element, pseudo).backgroundColor,
				weight: Number(
					getComputedStyle(
						element.querySelector('.project-tab-title, .terminal-tab-title')!,
					).fontWeight,
				),
			}),
			fill,
		);
	const selected = await appearance(active);
	const unselected = await appearance(inactive);
	expect(selected.fill).not.toBe(unselected.fill);
	expect(selected.weight).toBeGreaterThan(unselected.weight);
}

// @covers workspace-and-project-tabs: Readable tabs in Light appearance
test('light workspace keeps tinted project and terminal tabs readable', async ({
	electronApp,
	mainWindow,
}, testInfo) => {
	await setDeviceAppearance(mainWindow, 'light');
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'light',
	);
	const project = mainWindow.locator('.project-tab--active');
	await expect(project.locator('.project-tab-title')).toHaveText('Project');

	const edit = await openProjectEditWindow(mainWindow);
	await edit.locator('.hue-slider').fill('18');
	await submitEditWindow(edit);
	await sendAppCommand(mainWindow, 'new-terminal');

	const tabs = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content',
	);
	const inactive = tabs.filter({ hasText: 'Terminal 1' });
	const active = tabs.filter({ hasText: 'Terminal 2' });
	await expect(inactive).not.toHaveClass(/terminal-tab-content--active/);
	await expect(active).toHaveClass(/terminal-tab-content--active/);
	await mainWindow.mouse.move(1, 1);

	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window) => {
		window.setBounds({ width: 960, height: 730 });
	});
	await expect
		.poll(() => mainWindow.evaluate(() => window.innerWidth))
		.toBeLessThanOrEqual(960);
	await reviewImage(mainWindow, testInfo, 'light-workspace-tabs');

	const checks = [
		['active project label', project.locator('.project-tab-title'), 4.5],
		['active project close icon', project.locator('.project-tab-close'), 3],
		['inactive terminal label', inactive.locator('.terminal-tab-title'), 4.5],
		[
			'inactive terminal close icon',
			inactive.locator('.terminal-tab-close'),
			3,
		],
		['active terminal label', active.locator('.terminal-tab-title'), 4.5],
		['active terminal close icon', active.locator('.terminal-tab-close'), 3],
	] as const;

	await expectContrast(checks, 'in settled Light');
	await expectSelection(active, inactive);

	await setDeviceAppearance(mainWindow, 'dark');
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'dark',
	);
	await expectSelection(active, inactive);
	// The warm Dark reference measured 4.43:1 before the change.
	await expectContrast(
		[checks[0], checks[1], [checks[4][0], checks[4][1], 4.4], checks[5]],
		'in the Dark reference',
	);
	await reviewImage(mainWindow, testInfo, 'dark-workspace-tabs');

	await createStartedProject(mainWindow);
	const firstProject = mainWindow.locator('.project-tab').filter({
		has: mainWindow.locator('.project-tab-title', { hasText: /^Project$/u }),
	});
	await firstProject.click();
	await expect(active).toBeVisible();
	const inactiveProject = mainWindow.locator(
		'.project-tab:not(.project-tab--active)',
	);
	const projectChecks = [
		[
			'inactive project label',
			inactiveProject.locator('.project-tab-title'),
			4.5,
		],
		[
			'inactive project close icon',
			inactiveProject.locator('.project-tab-close'),
			3,
		],
	] as const;
	const allChecks = [...checks, ...projectChecks];

	await settleTransitions(mainWindow);
	await holdTabTransitionsOnLightSwitch(mainWindow);
	await setDeviceAppearance(mainWindow, 'light');
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'light',
	);
	await expectContrast(allChecks, 'during appearance switch');
	await expectSelection(project, inactiveProject, '::before');

	// Exercise the CSS inputs also used by saved custom hex colors.
	const darkAccents = await mainWindow.addStyleTag({
		content: `
		.app-shell, .project-tab { --project-color: #000000 !important; }
		.terminal-tab-content { --tab-color: #111827 !important; }
		.terminal-tab-content--active { --tab-color: #1e3a8a !important; }
	`,
	});
	await expect(active).toHaveAttribute('data-has-color', 'true');
	await expect(inactive).toHaveAttribute('data-has-color', 'true');
	await mainWindow.mouse.move(1, 1);
	await expectContrast(allChecks, 'with dark custom accents');
	await expectSelection(active, inactive);
	for (const close of allChecks.filter((check) => check[2] === 3)) {
		await close[1].hover();
		await expectContrast([close], 'on hover with dark custom accents');
	}

	await nativeWindow.evaluate((window) => {
		window.setBounds({ width: 390, height: 730 });
	});
	await expect
		.poll(() => mainWindow.evaluate(() => window.innerWidth))
		.toBeLessThanOrEqual(390);
	const breadcrumb = mainWindow.locator('[data-compact-breadcrumb="true"]');
	await breadcrumb.hover();
	await expectContrast(
		[['compact title', breadcrumb.locator('.compact-title__primary'), 4.5]],
		'on hover with a dark project accent',
	);
	await darkAccents.evaluate((style) => style.remove());

	const touch = await mainWindow.context().newCDPSession(mainWindow);
	try {
		await touch.send('Emulation.setTouchEmulationEnabled', {
			enabled: true,
			maxTouchPoints: 1,
		});
		await expect(breadcrumb).toBeVisible();
		const bounds = await breadcrumb.boundingBox();
		if (!bounds) throw new Error('Compact switcher trigger has no layout box');
		await touch.send('Input.dispatchTouchEvent', {
			type: 'touchStart',
			touchPoints: [
				{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
			],
		});
		await touch.send('Input.dispatchTouchEvent', {
			type: 'touchEnd',
			touchPoints: [],
		});
		await expect(
			mainWindow.getByRole('dialog', { name: 'Switch terminal' }),
		).toBeVisible();
		await reviewImage(mainWindow, testInfo, 'light-compact-switcher');
	} finally {
		await touch.detach();
	}
});

// @covers workspace-and-project-tabs: Readable tabs in Light appearance
test('workspace tabs are readable on the first Light render and when System turns light', async ({
	mainWindow,
}) => {
	await setDeviceAppearance(mainWindow, 'light');
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'light',
	);
	await mainWindow.addInitScript(() => {
		const observer = new MutationObserver(() => {
			const project = document.querySelector(
				'.project-tab--active .project-tab-title',
			);
			const panel = document.querySelector(
				'.terminal-tab-content--active .terminal-tab-title',
			);
			if (!project?.getClientRects().length || !panel?.getClientRects().length)
				return;
			observer.disconnect();
			document.documentElement.dataset.firstWorkspaceTabColors = [
				getComputedStyle(project).color,
				getComputedStyle(panel).color,
			].join(';');
		});
		observer.observe(document, { childList: true, subtree: true });
	});
	await mainWindow.reload();
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-first-workspace-tab-colors',
		'rgb(16, 19, 24);rgb(16, 19, 24)',
	);
	const project = mainWindow.locator('.project-tab--active');
	const panel = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content--active',
	);
	const checks = [
		['project label', project.locator('.project-tab-title'), 4.5],
		['project close icon', project.locator('.project-tab-close'), 3],
		['panel label', panel.locator('.terminal-tab-title'), 4.5],
		['panel close icon', panel.locator('.terminal-tab-close'), 3],
	] as const;
	await expectContrast(checks, 'after workspace open');

	await mainWindow.emulateMedia({ colorScheme: 'dark' });
	await setDeviceAppearance(mainWindow, 'system');
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'dark',
	);
	await settleTransitions(mainWindow);
	await holdTabTransitionsOnLightSwitch(mainWindow);
	await mainWindow.emulateMedia({ colorScheme: 'light' });
	await expect(mainWindow.locator('html')).toHaveAttribute(
		'data-tds-theme',
		'light',
	);
	await expectContrast(checks, 'when System turns light');
});
