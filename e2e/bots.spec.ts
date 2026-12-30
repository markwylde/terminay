import { existsSync } from 'node:fs';
import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect, launchDesktopApp, OWN_APP, test } from './fixtures';
import {
	openMacroLauncher,
	prepareWindow,
	presentNativeRoute,
} from './support/app';
import { createDialogController } from './support/dialogs';
import {
	activeHome,
	closeFrontHomeTab,
	frontHomeTab,
	frontHomeTabId,
	homeTabChip,
} from './support/home-tabs';
import { expectBleedsIntoButton } from './support/joined-menu';
import { createStartedProject } from './support/project-start';
import {
	tabBarScreenPoints,
	tearOffProjectTab,
} from './support/project-tab-drag';
import { setDeviceAppearance, settingsSwitch } from './support/settings';
import {
	chooseNativeMenuItem,
	dismissNativeMenu,
	flaggedWords,
	isNativeMenuOpen,
	lastNativeMenu,
	recordNativeMenus,
	screenShot,
	useTestDictionary,
} from './support/spelling';
import { submitTerminalCommand } from './support/terminal';
import { activeTerminalSessionId, terminalPanelForSession } from './support/terminal-session';
import { openTerminalEditWindow, submitEditWindow } from './support/ui';
import { atWindowWidth } from './support/window-width';

/**
 * Home › Bots, end to end. The suite runs against a Docker-compatible socket API fixture
 * whose containers host a fake native agent, so it
 * needs no container engine, image, or agent account. Writing `engine-down`
 * into the fake root makes the engine unreachable. A message containing
 * `hold` keeps its turn open until it is
 * cancelled, and one containing `ignore-cancel` also ignores the cancel.
 */

// Optional design review images. Pixel assertions call screenshot directly.
async function reviewShot(target: Page | Locator, options: Parameters<Locator['screenshot']>[0]) {
	if (process.env.BOTS_UI_SCREENSHOTS || process.env.TERMINAY_E2E_REVIEW_IMAGES === '1')
		await target.screenshot(options);
}

// Reacquire the hit target after release. Layout can move the separator
// between drags, particularly when no review screenshot intervenes.
async function pressSeparator(page: Page, separator: Locator) {
	await separator.hover();
	const box = await separator.boundingBox();
	if (!box) throw new Error('the separator has no box');
	await page.mouse.down();
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const CLAUDE = 'com.terminay.builtin-agents/claude-code';
const CODEX = 'com.terminay.builtin-agents/codex';
const TOKEN = 'e2e-token-value-7f3a';

const escapeRegExp = (text: string) =>
	text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const fakeRoot = (tempDir: string) => path.join(tempDir, 'fake-bots');

/** A one-page PDF drawn as a green box, with a correct cross-reference table. */
function minimalPdf(): Buffer {
	const stream = '0.2 0.7 0.4 rg 0 0 200 100 re f';
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R >>',
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
	];
	let out = '%PDF-1.4\n';
	const offsets: number[] = [];
	objects.forEach((object, index) => {
		offsets.push(out.length);
		out += `${index + 1} 0 obj\n${object}\nendobj\n`;
	});
	const xref = out.length;
	out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets)
		out += `${String(offset).padStart(10, '0')} 00000 n \n`;
	out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return Buffer.from(out, 'latin1');
}

async function setEngineDown(tempDir: string, down: boolean): Promise<void> {
	await mkdir(fakeRoot(tempDir), { recursive: true });
	const flag = path.join(fakeRoot(tempDir), 'engine-down');
	if (down) await writeFile(flag, '');
	else await rm(flag, { force: true });
}

async function openBots(page: Page): Promise<Locator> {
	// Keyboard activation avoids waiting for pointer geometry during setup.
	const home = page.locator('[data-terminay-home-control="true"]');
	await expect(home).toBeVisible();
	const bots = page.locator('[data-terminay-home-section-tab="bots"]');
	// Right after a (re)launch the restored workspace can land after the
	// press and select its project again; selecting Home is idempotent, so
	// press until Home's sections show.
	await expect(async () => {
		await home.press('Enter');
		await expect(bots).toBeVisible({ timeout: 2_000 });
	}).toPass({ timeout: 15_000 });
	await bots.press('Enter');
	await expect(activeHome(page)).toHaveAttribute(
		'data-terminay-home-view',
		'bots',
	);
	return frontHomeTab(page);
}

/**
 * Chooses an option in a choice, by the value it stores. The options open in
 * the design system's layer, outside `scope`.
 */
async function pick(
	scope: Locator,
	label: string,
	value: string,
): Promise<void> {
	const box = scope.getByRole('combobox', { name: label, exact: true });
	// Record each listbox that comes and goes around the click, and what else
	// changed with it, for the report below.
	await scope
		.page()
		.evaluate(() => {
			const log: string[] = [];
			const start = performance.now();
			const describe = (node: Node) =>
				node instanceof Element
					? `${node.tagName.toLowerCase()}${node.getAttribute('role') ? `[role=${node.getAttribute('role')}]` : ''}.${String(node.className).slice(0, 60)}`
					: '';
			const observer = new MutationObserver((records) => {
				for (const record of records) {
					for (const [kind, nodes] of [
						['+', record.addedNodes],
						['-', record.removedNodes],
					] as const) {
						for (const node of nodes) {
							if (!(node instanceof Element)) continue;
							const lists = node.matches('[role="listbox"]')
								? [node]
								: [...node.querySelectorAll('[role="listbox"]')];
							const big = node.querySelectorAll('*').length > 20;
							if (lists.length || big)
								log.push(
									`${Math.round(performance.now() - start)}ms ${kind}${describe(node)}${lists.length ? ` listbox=${lists.map((list) => list.getAttribute('aria-label')).join(',')}` : ''}`,
								);
						}
					}
					if (record.type === 'attributes' && record.attributeName)
						log.push(
							`${Math.round(performance.now() - start)}ms ${record.attributeName}=${(record.target as Element).getAttribute(record.attributeName)} ${describe(record.target)}`,
						);
				}
			});
			observer.observe(document.body, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ['aria-expanded', 'aria-disabled'],
			});
			const state = window as unknown as { __pickLog?: string[]; __pickObserver?: MutationObserver };
			state.__pickObserver?.disconnect();
			state.__pickObserver = observer;
			state.__pickLog = log;
		})
		.catch(() => undefined);
	// Opened from the keyboard: a pointer press can land as the panel shifts
	// under it (focus moves to the box on press, the click lands elsewhere),
	// and these callers choose a value rather than test the pointer.
	// A choice is off until its options arrive (the new-bot Agent choice waits
	// for the server's agent list), and an off choice ignores the key.
	await expect(box).not.toHaveAttribute('aria-disabled', 'true');
	await box.focus();
	await box.press('ArrowDown');
	const list = scope.page().getByRole('listbox', { name: label, exact: true });
	try {
		await expect(list).toBeVisible({ timeout: 5_000 });
	} catch (cause) {
		// Say what the click met, so an intermittent miss names its cause.
		const state = await scope
			.page()
			.evaluate((name) => {
				const boxes = [...document.querySelectorAll('[role="combobox"]')].filter(
					(element) =>
						element.getAttribute('aria-label') === name ||
						document.getElementById(element.getAttribute('aria-labelledby') ?? '')
							?.textContent === name,
				);
				return {
					boxes: boxes.map((element) => ({
						expanded: element.getAttribute('aria-expanded'),
						disabled: element.getAttribute('aria-disabled'),
						connected: element.isConnected,
					})),
					listboxes: [...document.querySelectorAll('[role="listbox"]')].map((element) =>
						element.getAttribute('aria-label'),
					),
					dialogs: document.querySelectorAll('.tds-dialog').length,
					scrims: document.querySelectorAll('.tds-scrim').length,
					focus: `${document.activeElement?.tagName}.${document.activeElement?.className}`,
					changes: ((window as unknown as { __pickLog?: string[] }).__pickLog ?? []).slice(0, 40),
				};
			}, label)
			.catch((error: unknown) => String(error));
		throw new Error(
			`the "${label}" options did not open from the keyboard: ${JSON.stringify(state)}`,
			{ cause },
		);
	}
	// Chosen from the keyboard for the same reason: when the page settles under
	// an open list, the list moves with its box, and a press that starts on one
	// option and ends on another chooses neither.
	await list
		.locator(`[role="option"][data-value=${JSON.stringify(value)}]`)
		.press('Enter');
	await expect(list).toBeHidden();
	// Keep the log for sign-in diagnostics, but stop scanning the entire
	// shared renderer for changes once this choice has closed.
	await scope.page().evaluate(() => {
		(window as unknown as { __pickObserver?: MutationObserver }).__pickObserver?.disconnect();
	});
}

const readyNotice = (page: Page): Locator =>
	frontHomeTab(page).locator('[data-terminay-build-banner-state="completed"]');

/** What an iOS framed session can do between visits: drop everything stored. */
async function forgetBrowserStorageAndReload(page: Page): Promise<void> {
	await page.evaluate(() => {
		localStorage.clear();
		sessionStorage.clear();
	});
	await page.reload();
}

/** Bots at desktop and phone widths. */
async function notices(
	page: Page,
	testInfo: TestInfo,
	name: string,
): Promise<void> {
	await reviewShot(page, { path: testInfo.outputPath(`${name}-desktop.png`) });
	await page.setViewportSize({ width: 430, height: 850 });
	await expect(
		page.locator('[data-compact-section="bots"]:visible'),
	).toBeVisible();
	await reviewShot(page, { path: testInfo.outputPath(`${name}-phone.png`) });
	await page.setViewportSize({ width: 1280, height: 850 });
}

/**
 * The notice is a band of its page: its ground runs from edge to edge, its dot
 * and words start on the page's left ruler, and its last mark ends on the
 * right one (rules 1, 3, 4 and 20).
 */
async function expectNoticeOnRulers(
	page: Page,
	testInfo: TestInfo,
	name: string,
	state: 'completed' | 'failed' = 'completed',
): Promise<void> {
	const notice = page.locator('[data-terminay-build-banner-state]:visible');
	await expect(notice).toHaveAttribute(
		'data-terminay-build-banner-state',
		state,
	);
	await page.mouse.move(0, 0);
	// After a resize the phone layout can show before its page has shrunk to the
	// window, and the rulers are read against the page's width.
	const viewport = page.viewportSize()?.width;
	await expect
		.poll(() =>
			notice.evaluate((element, width) => {
				const box = element.closest('.tds-page, .cpage');
				return box
					? box.getBoundingClientRect().width - (width ?? window.innerWidth)
					: Number.POSITIVE_INFINITY;
			}, viewport),
		)
		.toBeLessThanOrEqual(1);
	await reviewShot(page, { path: testInfo.outputPath(`${name}.png`) });
	const at = await notice.evaluate((element) => {
		const page = element.closest('.tds-page, .cpage');
		const surface = element.closest('.tds-pane') ?? page;
		const press = element.querySelector('[data-terminay-build-banner]');
		const dot = element.querySelector('.tds-dot');
		const chevron = element.querySelector('.tds-end-next');
		if (!page || !surface || !press || !dot || !chevron)
			throw new Error('the notice is missing a part');
		// The ground is the nearest painted box around the words.
		let ground = press;
		while (
			ground !== surface &&
			getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)'
		)
			ground = ground.parentElement ?? surface;
		const words = document.createRange();
		words.selectNodeContents(press);
		// Inside any scrollbar that takes width.
		const left = surface.getBoundingClientRect().left + surface.clientLeft;
		const frame = { left, right: left + surface.clientWidth };
		const box = ground.getBoundingClientRect();
		const ink = [...chevron.querySelectorAll('path, polyline')].map(
			(shape) => shape.getBoundingClientRect().right,
		);
		return {
			width: page.getBoundingClientRect().width,
			ground: {
				left: box.left - frame.left,
				right: frame.right - box.right,
				radius: getComputedStyle(ground).borderTopLeftRadius,
			},
			dot: dot.getBoundingClientRect().left - frame.left,
			words: words.getBoundingClientRect().left - frame.left,
			end: frame.right - Math.max(...ink),
		};
	});
	const edge = at.width < 600 ? 16 : 24;
	const near = (actual: number, expected: number, what: string) =>
		expect
			.soft(Math.abs(actual - expected), `${name}: ${what} is at ${actual}px, not ${expected}px`)
			.toBeLessThanOrEqual(2);
	near(at.ground.left, 0, 'the left side of the ground');
	near(at.ground.right, 0, 'the right side of the ground');
	expect.soft(at.ground.radius, `${name}: corners of the ground`).toBe('0px');
	near(at.dot, edge, 'the dot');
	near(at.words, edge + 28, 'the label');
	near(at.end, edge, 'the chevron, from the right,');
}

/**
 * Settings › Bots, where the container engine lives, in its own window.
 * Close it when done: a second request would bring this one forward.
 */
async function openEngineSettings(page: Page): Promise<Page> {
	const next = page.context().waitForEvent('page');
	await presentNativeRoute(
		page,
		`/?${new URLSearchParams({ auxiliary: 'settings', section: 'bots' })}`,
		'settings',
	);
	const settings = await next;
	await settings.waitForURL(
		(url) => url.protocol !== 'data:' && url.protocol !== 'about:',
	);
	await prepareWindow(settings);
	await expect(
		settings.locator(
			'[data-terminay-settings-bots] [data-terminay-bots-engine]',
		),
	).toHaveCount(1, { timeout: 20_000 });
	return settings;
}

/** Checks the engine again from Settings › Bots, then closes Settings. */
async function checkEngineAgain(page: Page): Promise<void> {
	const settings = await openEngineSettings(page);
	await settings.getByRole('button', { name: 'Check again' }).click();
	await expect(
		settings.getByRole('button', { name: 'Check again' }),
	).not.toHaveAttribute('aria-disabled', 'true');
	await settings.close();
}

/** What the Bots page knows of the engine: unknown, ready, building, or a problem. */
const engineState = (dashboard: Locator, state: string): Locator =>
	dashboard.locator(`[data-terminay-bots-engine-state="${state}"]`);

async function engineReady(page: Page): Promise<void> {
	const dashboard = await openBots(page);
	// A shared app's engine is ready from the test that first asked for it.
	await expect(engineState(dashboard, 'unknown')).toHaveCount(0);
	if ((await engineState(dashboard, 'ready').count()) === 1) return;
	const settings = await openEngineSettings(page);
	await settings.getByRole('button', { name: 'Check again' }).click();
	await expect(
		settings.locator('[data-terminay-bots-engine="ready"]'),
	).toBeVisible();
	const build = settings.getByRole('button', { name: 'Build image' });
	if (await build.isVisible()) await build.click();
	await expect(
		settings.locator('[data-terminay-bots-image="current"]'),
	).toBeVisible({ timeout: 30_000 });
	await settings.close();
	// The Bots page has nothing to say about a healthy engine.
	await expect(engineState(dashboard, 'ready')).toHaveCount(1);
	await expect(
		dashboard.locator('[data-terminay-bots-engine-banner]'),
	).toHaveCount(0);
}

/** Opens the Bots search row from the header's Search button, then types. */
async function searchBots(dashboard: Locator, text: string): Promise<void> {
	const field = dashboard.locator('[data-terminay-bots-search]');
	if ((await field.count()) === 0)
		await dashboard.locator('[data-terminay-bots-search-toggle]').click();
	await field.fill(text);
}

/**
 * Signs a Claude Code bot in with an API key from its Agent tab: choosing
 * the way shows its field, and saving a value there makes it the sign-in.
 */
async function signInWithApiKey(tab: Locator): Promise<void> {
	const agent = tab.locator('[data-terminay-bot-panel="agent"]');
	await pick(agent, 'Signs in with', 'ANTHROPIC_API_KEY');
	const token = tab.locator('[data-terminay-bot-token="ANTHROPIC_API_KEY"]');
	try {
		await expect(token).toBeVisible({ timeout: 10_000 });
	} catch (cause) {
		// Say whether the pick was lost or its field never came, so an
		// intermittent miss (main CI 34204) names its cause.
		const state = await tab
			.locator('[data-terminay-bot-signin]')
			.evaluateAll((sections) =>
				sections.map((section) => {
					const choice = section.querySelector(
						'[data-terminay-bot-signin-choice]',
					);
					return {
						kind: section.getAttribute('data-terminay-bot-signin'),
						saved: section.getAttribute('data-terminay-bot-signin-saved'),
						shown: section.getAttribute('data-terminay-bot-signin-shown'),
						choice: choice?.getAttribute('data-value'),
						disabled: choice?.getAttribute('aria-disabled'),
						tokens: [
							...section.querySelectorAll('[data-terminay-bot-token]'),
						].map((way) => way.getAttribute('data-terminay-bot-token')),
						text: (section.textContent ?? '').slice(0, 300),
					};
				}),
			)
			.catch((error: unknown) => String(error));
		const changes = await tab
			.page()
			.evaluate(() =>
				(
					(window as unknown as { __pickLog?: string[] }).__pickLog ?? []
				).slice(-40),
			)
			.catch((error: unknown) => String(error));
		throw new Error(
			`the ANTHROPIC_API_KEY field did not appear after choosing it: ${JSON.stringify({ state, changes })}`,
			{ cause },
		);
	}
	await token
		.locator('[data-terminay-bot-token-input="ANTHROPIC_API_KEY"]')
		.fill(TOKEN);
	const save = token.locator('button[type="submit"]');
	await expect(save).toBeEnabled();
	await save.press('Enter');
	await expect(token).toHaveAttribute(
		'data-terminay-bot-token-configured',
		'true',
	);
	await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
		'data-terminay-bot-signin',
		'token',
	);
}

/** Creates a Claude Code bot, signs it in with an API key, and returns its tab. */
async function createBot(
	page: Page,
	name: string,
	signIn: 'token' | 'none' = 'token',
): Promise<Locator> {
	const create = frontHomeTab(page).locator('[data-terminay-bots-new]').first();
	const homeIsActive = (await activeHome(page).count()) !== 0;
	if (!homeIsActive || (await create.count()) === 0) await openBots(page);
	// This helper sets up a bot. The dialog tests exercise the pointer.
	await expect(create).toBeVisible();
	await create.press('Enter');
	const dialog = page.locator('[data-terminay-bots-new-dialog]');
	await dialog.locator('[data-terminay-bots-new-name]').fill(name);
	const agent = dialog.getByRole('combobox', { name: 'Agent', exact: true });
	await expect(agent).not.toHaveAttribute('aria-disabled', 'true');
	if ((await agent.getAttribute('data-value')) !== CLAUDE)
		await pick(dialog, 'Agent', CLAUDE);
	await dialog.locator('[data-terminay-bots-new-create]').press('Enter');
	const tab = frontHomeTab(page);
	// A new bot opens where it signs in.
	await expect(tab.locator('[data-terminay-bot-panel="agent"]')).toBeVisible();
	if (signIn === 'none') {
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'none',
		);
		return tab;
	}
	await signInWithApiKey(tab);
	return tab;
}

/** Saves the bot's profile with Remember rules off, and returns its tab. */
async function withoutRememberRules(tab: Locator): Promise<Locator> {
	await settings(tab);
	await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
	const toggle = tab.locator('[data-terminay-bot-remember-rules]');
	await expect(toggle).toHaveAttribute('aria-checked', 'true');
	// Profile saves as it changes: no Save to press.
	await toggle.click();
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
	await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
	await expect(toggle).toHaveAttribute('aria-checked', 'false');
	return tab;
}

/** Chooses an item from the cog menu at the end of a bot's header. */
async function botMenu(tab: Locator, item: string): Promise<void> {
	await tab.locator('[data-terminay-bot-menu]').click();
	await tab.page().locator(`[data-terminay-bot-menu-item="${item}"]`).click();
}

/** What the bot tab in front shows: `chat`, or `configure` for its settings. */
const botView = (tab: Locator) =>
	tab
		.locator('[data-terminay-bot-mode]')
		.getAttribute('data-terminay-bot-mode');

/** Brings the bot's chat tab forward, from its settings tab if need be. */
async function chat(tab: Locator): Promise<Locator> {
	if ((await botView(tab)) !== 'chat') await botMenu(tab, 'chat');
	await expect(tab.locator('[data-terminay-bot-mode]')).toHaveAttribute(
		'data-terminay-bot-mode',
		'chat',
	);
	return tab;
}

/**
 * Closes the bot's chat tab and opens it again from its settings tab, so Chat
 * starts fresh: the chat tab stays mounted while another tab is in front.
 */
async function reopenChat(tab: Locator): Promise<Locator> {
	const page = tab.page();
	await settings(tab);
	await homeTabChip(page, 'bot:').click();
	await expect(tab.locator('[data-terminay-bot-mode]')).toHaveAttribute(
		'data-terminay-bot-mode',
		'chat',
	);
	await closeFrontHomeTab(page);
	await expect(homeTabChip(page, 'bot:')).toHaveCount(0);
	await homeTabChip(page, 'bot-settings:').click();
	return chat(tab);
}

/** Brings the bot's settings tab forward, from its chat tab if need be. */
async function settings(tab: Locator): Promise<Locator> {
	if ((await botView(tab)) !== 'configure') await botMenu(tab, 'settings');
	await expect(tab.locator('[data-terminay-bot-mode]')).toHaveAttribute(
		'data-terminay-bot-mode',
		'configure',
	);
	return tab;
}

async function send(tab: Locator, text: string): Promise<void> {
	await tab.locator('[data-terminay-bot-composer]').fill(text);
	await tab.locator('[data-terminay-bot-send]').click();
}

/** Sessions for a trigger, from the More menu of its table row. */
async function triggerSessions(row: Locator): Promise<void> {
	await row.getByRole('button', { name: /^More for / }).click();
	await row
		.page()
		.locator('[data-terminay-bot-trigger-more="sessions"]')
		.click();
}

async function newTrigger(
	tab: Locator,
	name: string,
	prompt: string,
): Promise<Locator> {
	await settings(tab);
	await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
	await tab.locator('[data-terminay-bot-trigger-new]').click();
	const page = tab.page();
	const editor = page.locator('[data-terminay-bot-trigger-editor]');
	await editor.locator('[data-terminay-bot-trigger-field="name"]').fill(name);
	await pick(editor, 'Source', 'every');
	await editor
		.locator('[data-terminay-bot-trigger-field="prompt"]')
		.fill(prompt);
	await editor.locator('[data-terminay-bot-trigger-save]').click();
	await expect(editor).toHaveCount(0);
	const row = tab
		.locator('[data-terminay-bot-trigger]')
		.filter({ hasText: name });
	await expect(row).toHaveCount(1);
	return row;
}

/** Leaves an Environment view for the Overview, by the back link in the tabs' row. */
async function backToEnvironment(tab: Locator): Promise<void> {
	await tab
		.locator('.tds-back')
		.and(tab.getByRole('button', { name: 'Environment' }))
		.click();
	await expect(tab.locator('[data-terminay-bot-env-state]')).toBeVisible();
}

async function openBotChat(page: Page, name: string): Promise<Locator> {
	const dashboard = await openBots(page);
	await dashboard
		.locator('[data-terminay-bot-card]')
		.filter({ hasText: name })
		.getByRole('button', { name: /^Open / })
		.click();
	const tab = frontHomeTab(page);
	await expect(tab.locator('[data-terminay-bot-composer]')).toBeVisible();
	return tab;
}

/** A picture drawn in the renderer: a sky, a sun and an outline, so a cropped or stretched one shows. */
async function drawnPicture(page: Page, width: number, height: number, hue: number) {
	return Buffer.from(
		await page.evaluate(
			({ width, height, hue }) => {
				const canvas = document.createElement('canvas');
				canvas.width = width;
				canvas.height = height;
				const g = canvas.getContext('2d')!;
				const sky = g.createLinearGradient(0, 0, 0, height);
				sky.addColorStop(0, `hsl(${hue} 70% 35%)`);
				sky.addColorStop(1, `hsl(${hue + 40} 80% 65%)`);
				g.fillStyle = sky;
				g.fillRect(0, 0, width, height);
				const short = Math.min(width, height);
				g.fillStyle = '#fff6d6';
				g.beginPath();
				g.arc(width / 2, height / 2, short / 4, 0, Math.PI * 2);
				g.fill();
				g.strokeStyle = '#fff';
				g.lineWidth = Math.max(1, short / 25);
				g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, width - g.lineWidth, height - g.lineWidth);
				return canvas.toDataURL('image/png').split(',')[1]!;
			},
			{ width, height, hue },
		),
		'base64',
	);
}

/** Sends pictures, named by their keys, as one message; answers with their images in the transcript. */
async function sendPictures(
	tab: Locator,
	text: string,
	pictures: Readonly<Record<string, readonly [width: number, height: number]>>,
): Promise<Locator[]> {
	const input = tab.locator('[data-terminay-bot-attach-input]');
	let hue = 200;
	for (const [name, [width, height]] of Object.entries(pictures)) {
		await input.setInputFiles({
			name: `${name}.png`,
			mimeType: 'image/png',
			buffer: await drawnPicture(tab.page(), width, height, hue),
		});
		hue += 65;
	}
	await send(tab, text);
	const transcript = tab.locator('.bots-msgs [data-terminay-bot-row]');
	const images = Object.keys(pictures).map((name) =>
		transcript.locator(`img[alt="${name}.png"]`),
	);
	for (const image of images) {
		await expect(image).toBeVisible({ timeout: 30_000 });
		await expect
			.poll(() =>
				image.evaluate((el) => (el as HTMLImageElement).naturalWidth),
			)
			.toBeGreaterThan(0);
	}
	return images;
}

/** The size an image is shown at, to a tenth of a pixel. */
const shownSize = (image: Locator) =>
	image.evaluate((el) => {
		const { width, height } = el.getBoundingClientRect();
		return `${Math.round(width * 10) / 10}x${Math.round(height * 10) / 10}`;
	});

test.describe('Home: Bots', () => {
	// @covers bot-image-build-progress: Build details show an accessible step timeline
	// @covers bot-image-build-progress: Build details survive navigation and connection loss
	// @covers bot-image-build-progress: Image build status uses a compact actionable banner
	test('image build opens a compact banner and a live step timeline with failure and retry', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await prepareWindow(mainWindow);
		await mkdir(fakeRoot(tempDir), { recursive: true });
		const hold = path.join(fakeRoot(tempDir), 'build-hold');
		await writeFile(hold, '');
		await writeFile(path.join(fakeRoot(tempDir), 'build-fail'), '');
		const dashboard = await openBots(mainWindow);
		// The image is built from Settings › Bots; its progress shows on Bots.
		const engineSettings = await openEngineSettings(mainWindow);
		await engineSettings.getByRole('button', { name: 'Check again' }).click();
		await engineSettings.getByRole('button', { name: 'Build image' }).click();
		await engineSettings.close();
		const banner = dashboard.locator('[data-terminay-build-banner]');
		await expect(banner).toBeVisible();
		expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(40);
		await banner.click();
		const progress = mainWindow.locator('[data-terminay-build-page]');
		await expect(
			progress.getByRole('heading', { name: 'Building your bot environment' }),
		).toBeVisible();
		await expect(
			progress.locator('[data-terminay-build-step="cached"]'),
		).toBeVisible();
		await rm(hold);
		await expect(
			progress.getByRole('heading', {
				name: 'Image build failed',
				exact: true,
			}),
		).toBeVisible();
		await expect(
			progress.locator('[data-terminay-build-step="failed"]').first(),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('image-build-failed.png'),
		});
		// A failure stays: its notice cannot be dismissed.
		await expect(
			dashboard.locator('[data-terminay-build-banner-state="failed"]'),
		).toBeVisible();
		const closeProgress = progress.getByRole('button', {
			name: 'Close',
			exact: true,
		});
		await closeProgress.click();
		await expect(progress).toHaveCount(0);
		await expectNoticeOnRulers(
			mainWindow,
			testInfo,
			'failed-notice',
			'failed',
		);
		await banner.click();
		await expect(
			dashboard.locator('[data-terminay-build-banner-dismiss]'),
		).toHaveCount(0);
		await rm(path.join(fakeRoot(tempDir), 'build-fail'));
		await writeFile(hold, '');
		await progress.getByRole('button', { name: 'Retry build' }).click();
		await expect(
			progress.getByRole('heading', { name: 'Building your bot environment' }),
		).toBeVisible();
		await closeProgress.click();
		await expect(progress).toHaveCount(0);
		await dashboard.locator('[data-terminay-build-banner]').click();
		const buildId = await progress.getAttribute('data-terminay-build-id');
		await mainWindow.reload();
		await openBots(mainWindow);
		await mainWindow.locator('[data-terminay-build-banner]').click();
		await expect(progress).toHaveAttribute('data-terminay-build-id', buildId!);
		await expect(
			progress.getByRole('heading', { name: 'Building your bot environment' }),
		).toBeVisible();
		await rm(hold);
		await expect(
			progress.getByRole('heading', { name: 'Your bot image is ready' }),
		).toBeVisible({ timeout: 30000 });
		await expect(
			progress.getByRole('heading', { name: 'Publishing the local bot image' }),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('image-build-completed.png'),
		});
		await mainWindow.setViewportSize({ width: 430, height: 850 });
		expect(
			await progress.evaluate((el) => el.scrollWidth <= el.clientWidth),
		).toBe(true);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('image-build-mobile.png'),
		});
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await progress.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(progress).toHaveCount(0);

		// The success notice can be dismissed, and stays dismissed: the server
		// remembers it, so a client with no stored state does not show it.
		const ready = readyNotice(mainWindow);
		await expect(ready).toContainText('Bot image ready');
		await notices(mainWindow, testInfo, 'ready-notice');
		await ready.locator('[data-terminay-build-banner-dismiss]').click();
		await expect(ready).toHaveCount(0);
		await forgetBrowserStorageAndReload(mainWindow);
		const reopened = await openBots(mainWindow);
		await expect(engineState(reopened, 'ready')).toHaveCount(1);
		await expect(ready).toHaveCount(0);
		await notices(mainWindow, testInfo, 'dismissed-after-reload');
		// The finished build stays reachable from Settings › Bots.
		let engineAgain = await openEngineSettings(mainWindow);
		await expect(
			engineAgain.locator('[data-terminay-bots-image="current"]'),
		).toBeVisible();
		await reviewShot(engineAgain, {
			path: testInfo.outputPath('settings-bots-engine.png'),
		});
		await engineAgain.locator('[data-terminay-build-details]').click();
		const settingsProgress = engineAgain.locator('[data-terminay-build-page]');
		await expect(
			settingsProgress.getByRole('heading', {
				name: 'Your bot image is ready',
			}),
		).toBeVisible();
		await settingsProgress
			.getByRole('button', { name: 'Close', exact: true })
			.click();
		await expect(settingsProgress).toHaveCount(0);
		await engineAgain.close();
		await expect(ready).toHaveCount(0);

		// The same image built again is not news.
		await rm(path.join(fakeRoot(tempDir), 'image-terminay-bot%3Alocal.json'));
		engineAgain = await openEngineSettings(mainWindow);
		await engineAgain.getByRole('button', { name: 'Check again' }).click();
		await engineAgain.getByRole('button', { name: 'Build image' }).click();
		await expect(
			engineAgain.locator('[data-terminay-bots-image="current"]'),
		).toBeVisible({ timeout: 30_000 });
		await engineAgain.close();
		await expect(engineState(reopened, 'ready')).toHaveCount(1);
		await expect(
			reopened.locator('[data-terminay-build-banner-state]'),
		).toHaveCount(0);
	});

	// @covers bot-container-engine: The engine summary names the socket in use
	// @covers bot-container-engine: A socket the user names
	// @covers bot-container-engine: Rebuilding the bot image
	// @covers bot-container-engine: Deleting the bot image
	test('the engine settings name their socket, rebuild from scratch, delete the image and refuse a remote socket', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await prepareWindow(mainWindow);
		await engineReady(mainWindow);
		const settings = await openEngineSettings(mainWindow);
		const summary = settings.locator('[data-terminay-settings-bots]');
		const checkAgain = settings.getByRole('button', { name: 'Check again' });
		await checkAgain.click();
		// Every engine control waits for the check to finish.
		await expect(checkAgain).not.toHaveAttribute('aria-disabled', 'true');

		// The socket in use is named, whole.
		const socket = summary.locator('[data-terminay-bots-engine-socket]');
		await expect(socket).toContainText('unix:///');
		const address = (
			await socket.locator('.bots-engine__address').innerText()
		).trim();
		await reviewShot(settings, {
			path: testInfo.outputPath('settings-bots-engine-controls.png'),
		});

		// Rebuild image asks, then builds with no cache and a fresh base.
		const buildsFile = path.join(fakeRoot(tempDir), 'builds.jsonl');
		const builds = async () =>
			existsSync(buildsFile)
				? (await readFile(buildsFile, 'utf8'))
						.trim()
						.split('\n')
						.filter(Boolean)
						.map((line) => JSON.parse(line))
				: [];
		const before = (await builds()).length;
		// The suite answers design-system confirmations itself and records them.
		const dialogs = createDialogController(settings);
		await dialogs.clearCalls();
		// Rebuild image asks first; declining builds nothing.
		const rebuildButton = summary.getByRole('button', {
			name: 'Rebuild image',
		});
		await dialogs.queueConfirm(false);
		await rebuildButton.click();
		await expect
			.poll(async () => (await dialogs.getCalls()).map((c) => c.message))
			.toEqual([expect.stringMatching(/^Rebuild the bot image\?/)]);
		expect((await builds()).length).toBe(before);
		await expect(rebuildButton).not.toHaveAttribute('aria-disabled', 'true');
		await rebuildButton.click();
		await expect
			.poll(async () => (await builds()).slice(before), { timeout: 30_000 })
			.toEqual([{ nocache: true, pull: true }]);
		await expect(
			summary.locator('[data-terminay-bots-image="current"]'),
		).toBeVisible({ timeout: 30_000 });

		// A remote socket is refused under the field, and changes nothing.
		await summary.getByRole('button', { name: 'Use another socket' }).click();
		const field = summary.getByLabel('Socket path');
		await field.fill('tcp://build-host:2375');
		await summary.getByRole('button', { name: 'Use this socket' }).click();
		await expect(summary.getByRole('alert')).toContainText('local Unix socket');
		await expect(field).toHaveAttribute('aria-invalid', 'true');
		await reviewShot(settings, {
			path: testInfo.outputPath('settings-bots-socket-refused.png'),
		});
		// Naming the socket already in use changes nothing and closes the field.
		await field.fill(address.replace(/^unix:\/\//, ''));
		await field.press('Enter');
		await expect(field).toHaveCount(0);
		await expect(socket).toContainText(address);

		// Delete image asks, then leaves it not built, with Build image.
		await dialogs.clearCalls();
		await summary.getByRole('button', { name: 'Delete image' }).click();
		await expect
			.poll(async () => (await dialogs.getCalls()).map((c) => c.message))
			.toEqual([expect.stringMatching(/^Delete the bot image\?/)]);
		await expect(
			summary.locator('[data-terminay-bots-image="missing"]'),
		).toBeVisible();
		await expect(
			summary.getByRole('button', { name: 'Build image' }),
		).toBeVisible();
		await expect(
			summary.getByRole('button', { name: 'Delete image' }),
		).toHaveCount(0);
		await expect(
			settings.locator('[data-terminay-build-banner-state="completed"]'),
		).toHaveCount(0);
		expect(
			existsSync(
				path.join(fakeRoot(tempDir), 'image-terminay-bot%3Alocal.json'),
			),
		).toBe(false);
		await reviewShot(settings, {
			path: testInfo.outputPath('settings-bots-image-deleted.png'),
		});

		// On a phone the summary and its long socket fit without scrolling sideways.
		await settings.setViewportSize({ width: 390, height: 844 });
		expect(
			await settings.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).toBe(true);
		await reviewShot(settings, {
			path: testInfo.outputPath('settings-bots-engine-phone.png'),
		});
		await settings.close();
	});

	// @covers bot-image-build-progress: The build banner spans its page
	test('the ready notice spans a bot page and sits on its rulers', { tag: OWN_APP }, async ({
		mainWindow,
	}, testInfo) => {
		await prepareWindow(mainWindow);
		// The bot is open before the image is built: a notice seen elsewhere retires.
		await chat(await createBot(mainWindow, 'Wren', 'none'));
		const settings = await openEngineSettings(mainWindow);
		await settings.getByRole('button', { name: 'Check again' }).click();
		await settings.getByRole('button', { name: 'Build image' }).click();
		await expect(
			settings.locator('[data-terminay-bots-image="current"]'),
		).toBeVisible({ timeout: 30_000 });
		await expectNoticeOnRulers(settings, testInfo, 'settings-notice');
		await settings.close();
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expectNoticeOnRulers(mainWindow, testInfo, 'bot-notice-1280');
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		await expectNoticeOnRulers(mainWindow, testInfo, 'bot-notice-390');
	});

	// @covers bot-image-build-progress: The build banner spans its page
	test('the ready notice spans the Bots page and sits on its rulers', { tag: OWN_APP }, async ({
		mainWindow,
	}, testInfo) => {
		await prepareWindow(mainWindow);
		await engineReady(mainWindow);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expectNoticeOnRulers(mainWindow, testInfo, 'bots-notice-1280');
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		await expectNoticeOnRulers(mainWindow, testInfo, 'bots-notice-390');
	});

	// @covers bot-environment: Build progress notice
	test('a ready notice that was seen and left stays retired without any browser storage', { tag: OWN_APP }, async ({
		mainWindow,
	}) => {
		await prepareWindow(mainWindow);
		await engineReady(mainWindow);
		const ready = readyNotice(mainWindow);
		await expect(ready).toBeVisible();
		// Crossing the compact width moves the notice; that is not leaving it.
		const anywhere = mainWindow.locator(
			'[data-terminay-build-banner-state="completed"]:visible',
		);
		await mainWindow.setViewportSize({ width: 430, height: 850 });
		await expect(anywhere).toBeVisible();
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expect(ready).toBeVisible();
		await mainWindow.reload();
		await openBots(mainWindow);
		await expect(ready).toBeVisible();
		await mainWindow.locator('[data-terminay-home-control="true"]').click();
		await mainWindow.locator('[data-terminay-home-section-tab="tabs"]').click();
		// Reload before Bots is shown again: leaving alone told the server.
		await forgetBrowserStorageAndReload(mainWindow);
		const dashboard = await openBots(mainWindow);
		await expect(engineState(dashboard, 'ready')).toHaveCount(1);
		await expect(ready).toHaveCount(0);
	});

	// @covers bot-environment: Build progress notice
	test('dismissing the ready notice in one window removes it from another', { tag: OWN_APP }, async ({
		electronApp,
		mainWindow,
	}) => {
		await prepareWindow(mainWindow);
		// A second window is a second client, with its own connection and memory.
		await createStartedProject(mainWindow);
		const known = new Set(electronApp.windows());
		const projectTab = mainWindow.locator('.project-tab').last();
		const { clearOfBar } = await tabBarScreenPoints(electronApp, mainWindow);
		await tearOffProjectTab(electronApp, mainWindow, projectTab, clearOfBar);
		let other: Page | undefined;
		await expect
			.poll(
				async () => {
					for (const page of electronApp.windows()) {
						if (known.has(page) || page.isClosed()) continue;
						// The drag ghost is a window too, and closes while it is read.
						const homes = await page
							.locator('[data-terminay-home-control="true"]')
							.count()
							.catch(() => 0);
						if (homes > 0) other = page;
					}
					return other !== undefined;
				},
				{ timeout: 30_000 },
			)
			.toBe(true);
		await engineReady(mainWindow);
		await openBots(other!);
		await expect(readyNotice(mainWindow)).toBeVisible();
		await expect(readyNotice(other!)).toBeVisible();
		await readyNotice(mainWindow)
			.locator('[data-terminay-build-banner-dismiss]')
			.click();
		await expect(readyNotice(other!)).toHaveCount(0);
	});

	// @covers collection-pages: The chosen view is remembered per page on the device
	// @covers terminay-bots: Bots section views
	test('Bots switches between Grid and List and keeps the choice across a reload', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		await engineReady(mainWindow);
		await createBot(mainWindow, 'Wren', 'none');
		await createBot(mainWindow, 'Ivy', 'none');
		// Layout lives in the header's Display menu, which stays open while it changes.
		const view = (name: 'grid' | 'list') =>
			mainWindow.locator(`[data-terminay-bots-view="${name}"]`);
		const display = () =>
			frontHomeTab(mainWindow).locator('[data-terminay-bots-display]');
		await atWindowWidth(electronApp, mainWindow, 960, async () => {
			const dashboard = await openBots(mainWindow);
			await expect(dashboard.locator('[data-terminay-bot-card]')).toHaveCount(
				2,
			);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bots-grid-960.png'),
			});
			await display().click();
			await expect(view('grid')).toHaveAttribute('aria-pressed', 'true');
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bots-display-960.png'),
			});
			await view('list').click();
			await expect(view('list')).toHaveAttribute('aria-pressed', 'true');
			await mainWindow.keyboard.press('Escape');
			await expect(view('list')).toHaveCount(0);
			await expect(dashboard.locator('[data-terminay-bot-row]')).toHaveCount(2);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bots-list-960.png'),
			});
			await mainWindow.reload();
			const again = await openBots(mainWindow);
			await expect(again.locator('[data-terminay-bot-row]')).toHaveCount(2);
			await display().click();
			await expect(view('list')).toHaveAttribute('aria-pressed', 'true');
			await view('grid').click();
			await mainWindow.keyboard.press('Escape');
			await expect(again.locator('[data-terminay-bot-card]')).toHaveCount(2);
		});
	});

	// @covers bot-environment: Custom Provider sign-in
	// @covers bot-environment: Custom Provider model lookup
	test('a bot signs in with a Custom Provider and takes a model the provider lists (#1605)', async ({
		mainWindow,
	}, testInfo) => {
		const requests: (string | undefined)[][] = [];
		const provider = createServer((request, response) => {
			requests.push([request.url, request.headers.authorization]);
			response.end(
				JSON.stringify({
					data: [
						{ id: 'qwen/qwen3-coder', name: 'Qwen: Qwen3 Coder' },
						{ id: 'deepseek/deepseek-v3.2', name: 'DeepSeek: V3.2' },
					],
				}),
			);
		});
		await new Promise<void>((resolve) =>
			provider.listen(0, '127.0.0.1', resolve),
		);
		try {
			const base = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/api`;
			await engineReady(mainWindow);
			const tab = await createBot(mainWindow, 'Robin', 'none');
			await pick(
				tab.locator('[data-terminay-bot-panel="agent"]'),
				'Signs in with',
				'custom',
			);
			await tab.locator('[data-terminay-bot-custom-url]').fill(base);
			await tab
				.locator('[data-terminay-bot-custom-key]')
				.fill('sk-or-e2e-key');
			await tab
				.locator('[data-terminay-bot-custom] button[type="submit"]')
				.press('Enter');
			const signIn = tab.locator('[data-terminay-bot-signin]');
			await expect(signIn).toHaveAttribute(
				'data-terminay-bot-signin',
				'custom',
			);
			await expect(
				tab.locator('[data-terminay-bot-custom-models="listed"]'),
			).toBeVisible();
			expect(requests).toContainEqual([
				'/api/v1/models?limit=1000',
				'Bearer sk-or-e2e-key',
			]);
			await pick(signIn, 'Model', 'qwen/qwen3-coder');
			await expect(
				signIn.getByRole('combobox', { name: 'Model', exact: true }),
			).toHaveAttribute('data-value', 'qwen/qwen3-coder');
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bots-custom-provider.png'),
			});
		} finally {
			provider.closeAllConnections();
			provider.close();
		}
	});

	// @covers settings-shortcuts-and-desktop-integration: Command Bar contents
	test('a bot is a Command Bar place, on or turned off, and opens its chat tab (#963)', async ({
		mainWindow,
	}, testInfo) => {
		await engineReady(mainWindow);
		const rainy = await chat(await createBot(mainWindow, 'Rainy', 'none'));
		// Turned off, as in the issue: it is still listed, so still a place.
		const header = rainy.locator('[data-terminay-bot-header]');
		await header.locator('[data-terminay-bot-menu]').click();
		await mainWindow
			.getByRole('menu', { name: 'Bot menu' })
			.getByRole('menuitem', { name: 'Disable bot' })
			.click();
		await expect(header.locator('[data-terminay-bot-status]')).toHaveText(
			'Stopped, turned off',
		);
		// Close its chat tab, so choosing the place has to open one.
		await closeFrontHomeTab(mainWindow);
		await createBot(mainWindow, 'Quackie', 'none');
		// Reload onto a project: Home is not mounted and Bots has not read the
		// agent list, as for someone who never opens Home.
		await createStartedProject(mainWindow);
		await mainWindow.reload();
		await prepareWindow(mainWindow);
		await expect(activeHome(mainWindow)).toHaveCount(0);
		await expect(mainWindow.locator('[data-terminay-home-view]')).toHaveCount(0);

		const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
		const input = mainWindow.getByRole('searchbox', { name: 'Search commands' });
		const botPlaces = commandBar.locator(
			'[data-terminay-command-bar-group="Bots"] .macro-launcher-item',
		);
		const frontBotName = () =>
			frontHomeTab(mainWindow).locator('[data-terminay-bot-name]');
		// The new project's terminal can take focus as the bar opens; type
		// again until the search box holds the text.
		const search = async (text: string) =>
			await expect(async () => {
				await input.fill(text);
				await expect(input).toHaveValue(text, { timeout: 500 });
			}).toPass();

		// A bot that is on is a place too.
		await openMacroLauncher(mainWindow);
		await search('quack');
		await expect(botPlaces).toHaveCount(1);
		await expect(botPlaces.first()).toContainText('Quackie');

		// From a project: typing the bot's name finds it under Bots.
		await search('rainy');
		await expect(botPlaces).toHaveCount(1);
		await expect(botPlaces.first()).toContainText('Rainy');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('command-bar-bot-place.png'),
		});
		await botPlaces.first().click();
		await expect(commandBar).toHaveCount(0);
		await expect(activeHome(mainWindow)).toHaveCount(1);
		await expect(frontBotName()).toHaveText('Rainy');
		// Its chat tab was closed: choosing the place opened a new one.
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-bot-mode]'),
		).toHaveAttribute('data-terminay-bot-mode', 'chat');
		await expect(homeTabChip(mainWindow, 'bot:')).toHaveCount(1);

		// From Home, with another tab in front: the open tab comes forward again.
		await openBots(mainWindow);
		await openMacroLauncher(mainWindow);
		await search('rain');
		await botPlaces.first().click();
		await expect(commandBar).toHaveCount(0);
		await expect(frontBotName()).toHaveText('Rainy');
		await expect(homeTabChip(mainWindow, 'bot:')).toHaveCount(1);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('command-bar-bot-opened.png'),
		});
	});

	// @covers bot-bookmarks: Bookmarked messages are marked
	// @covers settings-shortcuts-and-desktop-integration: Command Bar finds bookmarks
	test('a message is bookmarked with a name, marked, listed in its bot’s Bookmarks, found in the Command Bar and on Home, and kept across a reload (#999)', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(180_000);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Kestrel'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const menu = mainWindow.locator('.context-menu');
		const labels = () =>
			menu
				.locator('.context-menu__item .context-menu__label')
				.allTextContents();
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});

		await send(tab, 'Plan the Friday release checklist');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const userMessage = transcript.locator(':scope > .bots-msg').first();

		// Bookmark… sits before Edit message and asks for an optional name.
		await userMessage.click({ button: 'right' });
		expect(await labels()).toEqual([
			'Quote',
			'Reply in thread',
			'Bookmark…',
			'Edit message',
			'Delete message',
		]);
		await menu.getByRole('menuitem', { name: 'Bookmark…', exact: true }).click();
		const dialog = mainWindow.locator(
			'[data-terminay-bot-bookmark-dialog="create"]',
		);
		await expect(dialog).toBeVisible();
		const name = dialog.locator('[data-terminay-bot-bookmark-name]');
		await expect(name).toBeFocused();
		await name.fill('Release plan');
		await shot('bookmark-dialog');
		await name.press('Enter');
		await expect(dialog).toHaveCount(0);
		const mark = userMessage.locator('[data-terminay-bot-bookmark]');
		await expect(mark).toHaveAttribute('aria-label', 'Bookmarked: Release plan');
		await shot('bookmark-marked-message');

		// The rail's Shortcuts count it and open the bot's Bookmarks.
		const railRow = tab.locator('[data-terminay-bot-rail-bookmarks]');
		await expect(railRow).toHaveAttribute('data-terminay-bot-rail-bookmarks', '1');
		await railRow.locator('.tds-row-press').click();
		const place = tab.locator('[data-terminay-bot-panel="bookmarks"]');
		await expect(place).toBeVisible();
		const row = place.locator('[data-terminay-bot-bookmark-row]');
		await expect(row).toHaveCount(1);
		await expect(row).toContainText('Release plan');
		await expect(row).toContainText('Plan the Friday release checklist');
		await expect(
			tab.locator('[data-terminay-bot-config-tab="bookmarks"]'),
		).toBeVisible();
		await shot('bookmarks-place');
		await atWindowWidth(electronApp, mainWindow, 390, async () => {
			await expect(row).toBeVisible();
			await shot('bookmarks-place-390');
		});

		// The Command Bar finds it by name and by its text, under Bookmarks.
		const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
		const input = mainWindow.getByRole('searchbox', { name: 'Search commands' });
		const bookmarkPlaces = commandBar.locator(
			'[data-terminay-command-bar-group="Bookmarks"] .macro-launcher-item',
		);
		const search = async (text: string) =>
			await expect(async () => {
				await input.fill(text);
				await expect(input).toHaveValue(text, { timeout: 500 });
			}).toPass();
		await openMacroLauncher(mainWindow);
		await search('friday release');
		await expect(bookmarkPlaces).toHaveCount(1);
		await expect(bookmarkPlaces.first()).toContainText('Release plan');
		await search('release plan');
		await expect(bookmarkPlaces).toHaveCount(1);
		await shot('command-bar-bookmarks');
		await bookmarkPlaces.first().click();
		await expect(commandBar).toHaveCount(0);
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-bot-mode]'),
		).toHaveAttribute('data-terminay-bot-mode', 'chat');
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-bot-name]'),
		).toHaveText('Kestrel');

		// Home's Bookmarks widget lists it, and it outlives a reload: the
		// server keeps it.
		await mainWindow.reload();
		await prepareWindow(mainWindow);
		await mainWindow.locator('[data-terminay-home-control="true"]').click();
		await mainWindow.locator('[data-terminay-home-section-tab="home"]').click();
		const widget = frontHomeTab(mainWindow).locator(
			'[data-terminay-home-widget="bookmarks"]',
		);
		await expect(widget).toBeVisible();
		const widgetRow = widget.locator('[data-terminay-home-bookmark]');
		await expect(widgetRow).toHaveCount(1);
		await expect(widgetRow).toContainText('Release plan');
		await expect(widgetRow).toContainText('Kestrel');
		await widget.scrollIntoViewIfNeeded();
		await shot('home-bookmarks-widget');
		await widgetRow.locator('.tds-row-press').click();
		const reopened = frontHomeTab(mainWindow);
		await expect(reopened.locator('[data-terminay-bot-name]')).toHaveText('Kestrel');
		await expect(
			reopened
				.locator('[data-terminay-bot-transcript]')
				.first()
				.locator(':scope > .bots-msg')
				.first()
				.locator('[data-terminay-bot-bookmark]'),
		).toHaveAttribute('aria-label', 'Bookmarked: Release plan');
	});

	// @covers settings-shortcuts-and-desktop-integration: Opening a message result reveals it
	// @covers settings-shortcuts-and-desktop-integration: The Command Bar finds bot messages
	test('the Command Bar finds bot messages, top-level and in threads, and opens them (#998)', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Wren'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});

		// A top-level message, and a reply in its thread.
		await send(tab, 'Check the nightly docs job');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const userMessage = transcript.locator(':scope > .bots-msg').first();
		await userMessage.hover();
		await userMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		const threadPanel = tab.locator('[data-terminay-bot-thread]');
		const threadComposer = threadPanel.locator('[data-terminay-bot-composer]');
		await threadComposer.click();
		await threadComposer.fill('Roll back the nightly release first');
		await threadComposer.press('Enter');
		await expect(threadPanel).toContainText('Roll back the nightly');
		await threadComposer.press('Escape');
		await expect(threadPanel).toHaveCount(0);

		// From a project: the Command Bar lists both under Messages, last.
		await createStartedProject(mainWindow);
		await expect(activeHome(mainWindow)).toHaveCount(0);
		const commandBar = mainWindow.getByRole('dialog', { name: 'Command bar' });
		const input = mainWindow.getByRole('searchbox', { name: 'Search commands' });
		const search = async (text: string) =>
			await expect(async () => {
				await input.fill(text);
				await expect(input).toHaveValue(text, { timeout: 500 });
			}).toPass();
		const messages = commandBar.locator(
			'[data-terminay-command-bar-group="Messages"] .macro-launcher-item',
		);
		const reply = messages.filter({ hasText: 'Roll back the nightly' });
		const topLevel = messages.filter({ hasText: 'Check the nightly docs job' });

		await openMacroLauncher(mainWindow);
		await search('n');
		await expect(
			commandBar.locator('[data-terminay-command-bar-group="Messages"]'),
		).toHaveCount(0);
		await search('nightly');
		await expect(reply).toHaveCount(1);
		await expect(topLevel).toHaveCount(1);
		await expect(reply).toContainText('You in Wren');
		await expect(reply).toContainText('In a thread');
		await expect(reply.locator('mark')).toHaveText('nightly');
		await expect(topLevel).not.toContainText('In a thread');
		const groups = await commandBar
			.locator('[data-terminay-command-bar-group]')
			.evaluateAll((sections) =>
				sections.map((section) =>
					section.getAttribute('data-terminay-command-bar-group'),
				),
			);
		expect(groups.at(-1)).toBe('Messages');
		await shot('command-bar-message-results');

		// A top-level message opens in the bot's chat, in view and highlighted.
		await topLevel.click();
		await expect(commandBar).toHaveCount(0);
		await expect(activeHome(mainWindow)).toHaveCount(1);
		const front = frontHomeTab(mainWindow);
		await expect(front.locator('[data-terminay-bot-name]')).toHaveText('Wren');
		await expect(front.locator('.bots-msg--focus')).toContainText(
			'Check the nightly docs job',
		);
		await shot('command-bar-message-opened');

		// Over Home: a reply opens its thread, highlighted there.
		const openReply = async () => {
			await openMacroLauncher(mainWindow);
			await search('roll back');
			await expect(reply).toHaveCount(1);
			await reply.click();
			await expect(commandBar).toHaveCount(0);
			const thread = front.locator('[data-terminay-bot-thread]');
			await expect(thread).toBeVisible();
			await expect(thread.locator('.bots-msg--focus')).toContainText(
				'Roll back the nightly release first',
			);
			return thread;
		};
		const thread = await openReply();
		await shot('command-bar-message-reply-opened');
		// The highlight fades, and choosing the same reply shows it again.
		await expect(thread.locator('.bots-msg--focus')).toHaveCount(0, {
			timeout: 5_000,
		});
		await openReply();
	});

	// @covers bot-environment: A container engine is required and detected
	// @covers terminay-bots: Creating bots
	test('a bot is created while Docker is down, and chats once Docker is up', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, true);
		const dashboard = await openBots(mainWindow);
		// Only a problem shows on Bots: a banner that says what and opens Settings.
		const banner = dashboard.locator(
			'[data-terminay-bots-engine-banner="unavailable"]',
		);
		await expect(banner).toHaveAttribute(
			'data-terminay-bots-engine-reason',
			'not-running',
		);
		await expect(banner).toContainText('not running');
		const opened = mainWindow.context().waitForEvent('page');
		await banner.getByRole('button', { name: 'Open settings' }).click();
		const settingsWindow = await opened;
		await settingsWindow.waitForURL(
			(url) => url.protocol !== 'data:' && url.protocol !== 'about:',
		);
		await prepareWindow(settingsWindow);
		await expect(
			settingsWindow.locator(
				'[data-terminay-settings-bots] [data-terminay-bots-engine-reason="not-running"]',
			),
		).toBeVisible({ timeout: 20_000 });
		await settingsWindow.close();

		const tab = await createBot(mainWindow, 'Wren');

		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await mainWindow
			.locator('[data-terminay-home-tab^="bot-settings:"]')
			.click();
		await chat(tab);
		await send(tab, 'hello');

		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript).toContainText('hello');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(tab.locator('[data-terminay-bot-typing]')).toHaveCount(0, {
			timeout: 30_000,
		});
		// The token never reaches the page.
		expect(await mainWindow.content()).not.toContain(TOKEN);
	});

	// @covers settings-shortcuts-and-desktop-integration: Desktop spelling corrections
	test('right-clicking a misspelled word in the composer offers corrections', { tag: OWN_APP }, async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		const stopDictionary = await useTestDictionary(electronApp, mainWindow);
		try {
			await engineReady(mainWindow);
			const tab = await chat(await createBot(mainWindow, 'Speller'));
			const composer = tab.locator('[data-terminay-bot-composer]');
			await recordNativeMenus(electronApp, mainWindow);

			const type = async (text: string) => {
				await composer.click();
				await composer.fill('');
				await composer.pressSequentially(text);
			};
			// Right-clicks the first word, once Chromium has flagged it.
			const rightClickWord = async (word: string) => {
				await expect(async () => {
					await dismissNativeMenu(electronApp);
					const before = (await flaggedWords(electronApp)).length;
					await composer.click({ button: 'right', position: { x: 24, y: 14 } });
					await expect
						.poll(async () => (await flaggedWords(electronApp)).slice(before), {
							timeout: 1_000,
						})
						.toEqual([word]);
				}).toPass({ timeout: 30_000 });
			};

			const edit = [
				'Undo',
				'Redo',
				'---',
				'Cut',
				'Copy',
				'Paste',
				'Select all',
			];
			const menu = async () =>
				(await lastNativeMenu(electronApp)).map((label) =>
					label.replace(/ \(off\)$/, ''),
				);

			for (const scheme of ['light', 'dark'] as const) {
				await dismissNativeMenu(electronApp);
				await setDeviceAppearance(mainWindow, scheme);
				await expect(mainWindow.locator('html')).toHaveAttribute(
					'data-tds-theme',
					scheme,
				);
				await type('nessisary to think');
				await rightClickWord('nessisary');
				await expect
					.poll(() => lastNativeMenu(electronApp), {
						message: 'a menu opens on the misspelled word',
						timeout: 5_000,
					})
					.toContain('necessary');
				await screenShot(electronApp, testInfo, `${scheme}-misspelled`);
				expect(await isNativeMenuOpen(electronApp), 'it stays open').toBe(true);
			}
			expect((await menu()).slice(-10)).toEqual([
				'---',
				'Add to dictionary',
				'---',
				...edit,
			]);
			await chooseNativeMenuItem(electronApp, 'necessary');
			await expect(composer).toHaveValue('necessary to think');

			// The corrected word has nothing to correct.
			await rightClickWord('');
			await expect.poll(menu).toEqual(edit);
			await dismissNativeMenu(electronApp);

			// A field that turns spell checking off has nothing to correct either.
			await composer.evaluate((node: HTMLTextAreaElement) => {
				node.spellcheck = false;
			});
			await type('nessisary to think');
			await rightClickWord('');
			await expect.poll(menu).toEqual(edit);
			await dismissNativeMenu(electronApp);
			await composer.evaluate((node: HTMLTextAreaElement) => {
				node.spellcheck = true;
			});

			// A word nothing resembles still offers the dictionary, which ends it.
			await type('xqzzvkj to think');
			await rightClickWord('xqzzvkj');
			await expect
				.poll(() => lastNativeMenu(electronApp))
				.toContain('No suggestions (off)');
			await chooseNativeMenuItem(electronApp, 'Add to dictionary');
			await rightClickWord('');
			await expect.poll(menu).toEqual(edit);
			await dismissNativeMenu(electronApp);
		} finally {
			await stopDictionary();
		}
	});

	// @covers terminal-workspace: Content zoom leaves chrome alone
	// @covers terminay-bots: Bot chat follows content zoom
	test('View zoom scales bot chat text and the composer, but not the chrome around them', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Zoomy'));
		await send(tab, 'hello');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(tab.locator('[data-terminay-bot-typing]')).toHaveCount(0, {
			timeout: 30_000,
		});

		const fontSize = (target: Locator) => () =>
			target.evaluate((node) =>
				Number.parseFloat(getComputedStyle(node).fontSize),
			);
		const box = (target: Locator) => () =>
			target.evaluate((node) => {
				const rect = node.getBoundingClientRect();
				return `${rect.width}x${rect.height}`;
			});
		const message = transcript.locator('.bots-msg__body--plain').first();
		const reply = transcript.locator('.bots-md').first();
		const composer = tab.locator('[data-terminay-bot-composer]').first();
		const chatButton = tab.locator('[data-terminay-bot-menu]');
		const homeTab = mainWindow.locator('[data-terminay-home-tab^="bot:"]');
		const statusBar = mainWindow.getByTestId('workspace-status-bar');
		await expect(statusBar).toBeVisible();

		// The bot's reply, opened in the thread panel.
		const botMessage = transcript.locator(':scope > .bots-msg').nth(1);
		await botMessage.hover();
		await botMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		await expect(panel).toBeVisible();
		const threadText = panel.locator('.bots-md').first();
		await expect(threadText).toContainText('secret');

		// A multi-line draft fits its text.
		await composer.fill('one\ntwo\nthree\nfour\nfive');
		const height = () =>
			composer.evaluate((node) => node.getBoundingClientRect().height);
		const fitsText = () =>
			composer.evaluate((node) => node.scrollHeight <= node.clientHeight + 1);

		const base = {
			message: await fontSize(message)(),
			reply: await fontSize(reply)(),
			thread: await fontSize(threadText)(),
			composer: await fontSize(composer)(),
			composerHeight: await height(),
			chatButton: await fontSize(chatButton)(),
			chatButtonBox: await box(chatButton)(),
			homeTabBox: await box(homeTab)(),
			statusBarBox: await box(statusBar)(),
		};
		expect(await fitsText()).toBe(true);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-zoom-0.png'),
			animations: 'disabled',
		});

		const clickViewMenuItem = (label: string) =>
			electronApp.evaluate(({ Menu }, itemLabel) => {
				const view = Menu.getApplicationMenu()?.items.find(
					(item) => item.label === 'View',
				);
				const item = view?.submenu?.items.find(
					(entry) => entry.label === itemLabel,
				);
				if (!item) throw new Error(`No View menu item: ${itemLabel}`);
				item.click();
			}, label);

		for (let step = 0; step < 3; step++) await clickViewMenuItem('Zoom in');
		// Three steps scale text the way they scale a 13px terminal: 16/13.
		const scale = 16 / 13;
		await expect.poll(fontSize(message)).toBeCloseTo(base.message * scale, 1);
		await expect.poll(fontSize(reply)).toBeCloseTo(base.reply * scale, 1);
		await expect.poll(fontSize(threadText)).toBeCloseTo(base.thread * scale, 1);
		await expect.poll(fontSize(composer)).toBeCloseTo(base.composer * scale, 1);
		// The draft refits to the larger text.
		await expect.poll(height).toBeGreaterThan(base.composerHeight * 1.15);
		expect(await fitsText()).toBe(true);
		// Chrome stays the same size.
		expect(await fontSize(chatButton)()).toBe(base.chatButton);
		expect(await box(chatButton)()).toBe(base.chatButtonBox);
		expect(await box(homeTab)()).toBe(base.homeTabBox);
		expect(await box(statusBar)()).toBe(base.statusBarBox);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-zoom-plus-3.png'),
			animations: 'disabled',
		});

		// A chat opened while zoomed starts zoomed.
		await reopenChat(tab);
		await expect(transcript).toContainText('secret');
		await expect.poll(fontSize(message)).toBeCloseTo(base.message * scale, 1);

		await clickViewMenuItem('Reset zoom');
		await clickViewMenuItem('Zoom out');
		await expect.poll(fontSize(message)).toBeLessThan(base.message);
		await expect.poll(fontSize(composer)).toBeLessThan(base.composer);
		await clickViewMenuItem('Reset zoom');
		await expect.poll(fontSize(message)).toBe(base.message);
		await expect.poll(fontSize(composer)).toBe(base.composer);
	});

	// @covers terminay-bots: Bot transcripts fill their pane
	test('a bot chat transcript fills a wide pane instead of stopping at a reading width', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const original = await nativeWindow.evaluate((window) =>
			window.getBounds(),
		);
		const resizeWindow = (width: number) =>
			nativeWindow.evaluate((window, next) => window.setBounds(next), {
				...original,
				width,
				height: 900,
			});
		await resizeWindow(1600);
		const tab = await chat(await createBot(mainWindow, 'Widescreen'));
		// Long enough to wrap at any width the cap allowed, so a capped
		// transcript shows as a narrow column beside empty space.
		await send(
			tab,
			Array.from(
				{ length: 6 },
				() =>
					'A long message that should run across the whole width of the chat rather than wrapping in a narrow column.',
			).join(' '),
		);
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(tab.locator('[data-terminay-bot-typing]')).toHaveCount(0, {
			timeout: 30_000,
		});
		const toggle = tab.locator('[data-terminay-bot-sidebar-toggle]');
		if ((await toggle.getAttribute('aria-pressed')) === 'true') {
			await toggle.click();
		}
		await expect(tab.locator('aside.bots-rail')).toHaveCount(0);

		// The transcript's width against the width its scroll area offers it,
		// and against the composer under it.
		const widths = () =>
			transcript.evaluate((node) => {
				const area = node.parentElement as HTMLElement;
				const style = getComputedStyle(area);
				const available =
					area.clientWidth -
					Number.parseFloat(style.paddingLeft) -
					Number.parseFloat(style.paddingRight);
				const form = node
					.closest('.bots-chatcol')
					?.querySelector('.bots-composer form');
				return {
					transcript: Math.round(node.getBoundingClientRect().width),
					available: Math.round(available),
					composer: Math.round(form?.getBoundingClientRect().width ?? 0),
				};
			});
		const wide = await widths();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-wide.png'),
			animations: 'disabled',
		});
		expect(wide.available).toBeGreaterThan(1100);
		expect(wide.transcript).toBeGreaterThanOrEqual(wide.available - 1);
		expect(wide.transcript).toBeGreaterThan(wide.composer - 40);

		const fills = (wider: boolean) => async () => {
			const next = await widths();
			return next.transcript >= next.available - 1 &&
				(!wider || next.available > wide.available)
				? 'fills'
				: `${next.transcript} of ${next.available}`;
		};

		// It keeps filling the pane as the window widens.
		await resizeWindow(1900);
		await expect.poll(fills(true)).toBe('fills');

		// Zoom grows the text, not a reading width.
		const clickViewMenuItem = (label: string) =>
			electronApp.evaluate(({ Menu }, itemLabel) => {
				const view = Menu.getApplicationMenu()?.items.find(
					(item) => item.label === 'View',
				);
				const item = view?.submenu?.items.find(
					(entry) => entry.label === itemLabel,
				);
				if (!item) throw new Error(`No View menu item: ${itemLabel}`);
				item.click();
			}, label);
		const message = transcript.locator('.bots-msg__body--plain').first();
		const fontSize = () =>
			message.evaluate((node) =>
				Number.parseFloat(getComputedStyle(node).fontSize),
			);
		const unzoomed = await fontSize();
		await clickViewMenuItem('Zoom in');
		await expect.poll(fontSize).toBeGreaterThan(unzoomed);
		await expect.poll(fills(false)).toBe('fills');
		await clickViewMenuItem('Reset zoom');
		await expect.poll(fontSize).toBe(unzoomed);

		// A session's transcript in Sessions fills its card the same way.
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-session-row]').first().click();
		const session = tab
			.locator('[data-terminay-bot-session] [data-terminay-bot-transcript]')
			.first();
		await expect(session).toContainText('secret');
		await expect
			.poll(() =>
				session.evaluate((node) => {
					const area = node.parentElement as HTMLElement;
					const style = getComputedStyle(area);
					const available =
						area.clientWidth -
						Number.parseFloat(style.paddingLeft) -
						Number.parseFloat(style.paddingRight);
					const width = node.getBoundingClientRect().width;
					return available > 1000 && width >= available - 1
						? 'fills'
						: `${Math.round(width)} of ${Math.round(available)}`;
				}),
			)
			.toBe('fills');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-session-wide.png'),
			animations: 'disabled',
		});
		await nativeWindow.evaluate(
			(window, next) => window.setBounds(next),
			original,
		);
	});

	// @covers bot-environment: A container engine is required and detected
	test('a bot explains an engine outage in place and can still be deleted with its home', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}) => {
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Recoverable');
		await setEngineDown(tempDir, true);
		const dashboard = await openBots(mainWindow);
		await checkEngineAgain(mainWindow);
		await expect(
			dashboard.locator('[data-terminay-bots-engine-reason="not-running"]'),
		).toBeVisible();
		await mainWindow
			.locator('[data-terminay-home-tab^="bot-settings:"]')
			.click();
		await expect(tab.locator('[data-terminay-bot-recovery]')).toContainText(
			'not running',
		);
		await chat(tab);
		await expect(tab.locator('[data-terminay-bot-recovery]')).toContainText(
			'Check again',
		);
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		// The shared confirmation is answered yes by the harness.
		await tab.locator('[data-terminay-bot-delete-home]').check();
		await tab.locator('[data-terminay-bot-delete]').click();
		await expect(await openBots(mainWindow)).toContainText(
			'Removal is pending',
		);
		await expect(
			(await openBots(mainWindow)).locator('[data-terminay-bot-card]'),
		).toHaveCount(0);
	});

	test('a bot opens with no engine card while its engine status is still being read', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		// The engine status is held back up to 20s, then the ready state gets up
		// to 40s: more than the default 30s test budget.
		test.setTimeout(90_000);
		await engineReady(mainWindow);
		await createBot(mainWindow, 'Patient');
		// The engine answers slowly, so every status read stays unread for a while.
		const delay = path.join(fakeRoot(tempDir), 'info-delay');
		await writeFile(delay, '20000');
		await mainWindow.reload();
		const tab = await openBotChat(mainWindow, 'Patient');
		const recovery = tab.locator('[data-terminay-bot-recovery]');
		// Still reading (not ready yet), yet no card, no Check again.
		await expect(
			recovery.locator('[data-terminay-bots-engine="setup"]'),
		).toHaveCount(1);
		await expect(recovery.locator('.bots-engine')).toBeHidden();
		await expect(
			recovery.getByRole('button', { name: 'Check again' }),
		).toBeHidden();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-status-loading.png'),
		});
		await mainWindow.setViewportSize({ width: 430, height: 850 });
		await expect(
			recovery.locator('[data-terminay-bots-engine="setup"]'),
		).toHaveCount(1);
		await expect(
			recovery.getByRole('button', { name: 'Check again' }),
		).toBeHidden();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-status-loading-phone.png'),
		});
		await rm(delay, { force: true });
		// The answer says the engine is fine: the card never appears.
		await expect(
			recovery.locator('[data-terminay-bots-engine="ready"]'),
		).toHaveCount(1, { timeout: 40_000 });
		await expect(recovery.locator('.bots-engine')).toBeHidden();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-status-ready-phone.png'),
		});
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-status-ready.png'),
		});
	});

	test('reset at the same socket shows recovery on old and new bots, then rebuilds in place', { tag: OWN_APP }, async ({
		appHarness,
		mainWindow,
		tempDir,
	}, testInfo) => {
		// This journey builds the image twice and waits for three separate bot
		// executions, including the two on the replacement engine.
		test.setTimeout(90_000);
		await engineReady(mainWindow);
		let tab = await chat(await createBot(mainWindow, 'Before reset'));
		const beforeResetTab = await frontHomeTabId(mainWindow);
		await send(tab, 'before reset');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		await expect(tab.locator('[data-terminay-bot-typing]')).toHaveCount(0);
		// Completion is visible before supervisor/relay cleanup finishes. Reset
		// the fixture only after the original execution has released its processes.
		await expect
			.poll(
				async () =>
					(await readdir(fakeRoot(tempDir))).filter((n) => n.startsWith('pid-'))
						.length,
			)
			.toBe(0);
		await setEngineDown(tempDir, true);
		for (const file of await readdir(fakeRoot(tempDir))) {
			if (/^(container|volume|network|image)-/.test(file))
				await rm(path.join(fakeRoot(tempDir), file));
		}
		await setEngineDown(tempDir, false);
		const dashboard = await openBots(mainWindow);
		await checkEngineAgain(mainWindow);
		await expect(
			dashboard.locator('[data-terminay-bots-engine-reason="engine-changed"]'),
		).toBeVisible();
		tab = await openBotChat(mainWindow, 'Before reset');
		await expect(tab.locator('[data-terminay-bot-recovery]')).toContainText(
			'Use this engine',
		);
		tab = await createBot(mainWindow, 'After reset');
		const recovery = tab.locator('[data-terminay-bot-recovery]');
		await expect(recovery).toContainText('identity marker is missing');
		await expect(
			recovery.getByRole('button', { name: 'Use this engine' }),
		).toBeInViewport({ ratio: 1 });
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-reset-recovery.png'),
		});
		await recovery.getByRole('button', { name: 'Use this engine' }).click();
		// The switch asks through the shared confirmation, which the harness answers.
		const dialogs = await appHarness.dialogs(mainWindow);
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringMatching(/^Switch to /u),
				response: true,
			});
		await expect(
			recovery.getByRole('button', { name: 'Build image' }),
		).toBeVisible();
		await recovery.getByRole('button', { name: 'Build image' }).click();
		await expect(
			recovery.locator('[data-terminay-bots-image="building"]'),
		).toHaveCount(0);
		await expect(
			recovery.getByRole('button', { name: 'Create environment' }),
		).toBeVisible();
		await recovery.getByRole('button', { name: 'Create environment' }).click();
		await chat(tab);
		await send(tab, 'after reset');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		// Revisit the same open tab to check it follows the new engine.
		await homeTabChip(mainWindow, beforeResetTab).click();
		tab = frontHomeTab(mainWindow);
		await expect(tab).toHaveAttribute('data-terminay-home-tab-panel', beforeResetTab);
		await send(tab, 'old bot recovered');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'old bot recovered',
		);
		await expect(tab.locator('[data-terminay-bot-sess]')).toHaveCount(2);
		const recoveredOutcome = tab
			.locator('[data-terminay-bot-sess-state]')
			.first();
		await expect(recoveredOutcome).toContainText(/Done|Failed/, {
			timeout: 30_000,
		});
		if ((await recoveredOutcome.textContent())?.includes('Failed')) {
			await tab.locator('[data-terminay-bot-sess]').first().click();
			const detail = tab.locator('[data-terminay-bot-session]');
			await expect(detail).toBeVisible();
			throw new Error(
				`Recovered execution failed: ${await detail.textContent()}`,
			);
		}
		await expect(recoveredOutcome).toContainText('Done');
		expect(await mainWindow.content()).not.toContain('query failed');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('engine-reset-recovered.png'),
		});
	});

	// @covers bot-environment: The bot image is built locally
	test('first chat builds a missing image and creates its environment without a dashboard build', { tag: OWN_APP }, async ({
		mainWindow,
		tempDir,
	}) => {
		const tab = await chat(await createBot(mainWindow, 'First start'));
		await expect(tab.locator('[data-terminay-bot-recovery]')).toContainText(
			'Build image',
		);
		expect(
			(await readdir(fakeRoot(tempDir))).filter((file) =>
				file.startsWith('image-'),
			),
		).toEqual([]);
		await send(tab, 'build automatically');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		await expect(
			tab.locator('[data-terminay-bot-sess-state]').first(),
		).toContainText('Done', { timeout: 30_000 });
		expect(
			(await readdir(fakeRoot(tempDir))).some((file) =>
				file.startsWith('image-'),
			),
		).toBe(true);
	});

	// @covers workspace-dashboard: Dragging bots in the Home sidebar
	// @covers workspace-dashboard: Moving bots in the Home sidebar with the keyboard
	test('bots reorder in the Home sidebar by drag and Alt+Arrow, and the order is kept', async ({
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		for (const name of ['Ada', 'Bea', 'Cal'])
			await createBot(mainWindow, name, 'none');
		const sidebar = mainWindow.locator('[data-terminay-home-sidebar-bots]');
		const rows = sidebar.locator('[data-terminay-home-sidebar-bot]');
		const row = (name: string) =>
			rows.filter({
				has: mainWindow.locator('.home-sidebar__label', {
					hasText: new RegExp(`^${name}$`),
				}),
			});
		const sidebarOrder = () =>
			rows.locator('.home-sidebar__label').allTextContents();
		const cards = async () => {
			const dashboard = await openBots(mainWindow);
			return dashboard
				.locator('[data-terminay-bots-cards] [data-terminay-bot-card]')
				.evaluateAll((nodes) =>
					nodes.map((node) => node.getAttribute('data-terminay-bot-card')),
				);
		};
		const ids = Object.fromEntries(
			await Promise.all(
				['Ada', 'Bea', 'Cal'].map(
					async (name) =>
						[
							name,
							await row(name).getAttribute('data-terminay-home-sidebar-bot'),
						] as const,
				),
			),
		);
		await openBots(mainWindow);
		await expect.poll(sidebarOrder).toEqual(['Ada', 'Bea', 'Cal']);
		const dashboardTab = await frontHomeTabId(mainWindow);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-reorder-01-before.png'),
		});

		const boxOf = async (name: string) => {
			const box = await row(name).boundingBox();
			if (box === null) throw new Error(`${name} has no box`);
			return box;
		};
		const ada = await boxOf('Ada');
		const cal = await boxOf('Cal');
		const x = cal.x + cal.width / 2;

		// Escape puts a dragged row back, saves nothing, and the next press on
		// a row still opens it.
		await mainWindow.mouse.move(x, cal.y + cal.height / 2);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(x, ada.y + 4, { steps: 8 });
		await mainWindow.keyboard.press('Escape');
		await mainWindow.mouse.up();
		await expect.poll(sidebarOrder).toEqual(['Ada', 'Bea', 'Cal']);
		expect(await frontHomeTabId(mainWindow)).toBe(dashboardTab);
		// Released on the row it started from, a cancelled drag opens nothing.
		await mainWindow.mouse.move(x, cal.y + cal.height / 2);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(x, cal.y + cal.height / 2 - 8, { steps: 4 });
		await mainWindow.keyboard.press('Escape');
		await mainWindow.mouse.move(x, cal.y + cal.height / 2);
		await mainWindow.mouse.up();
		expect(await frontHomeTabId(mainWindow)).toBe(dashboardTab);
		// And the next press on a row opens that bot.
		await row('Ada').click();
		await expect(
			frontHomeTab(mainWindow).locator(`[data-terminay-bot-tab="${ids.Ada}"]`),
		).toBeVisible();
		await openBots(mainWindow);
		expect(await frontHomeTabId(mainWindow)).toBe(dashboardTab);

		// A drag shows the row riding over its neighbours, and opens nothing.
		await mainWindow.mouse.move(x, cal.y + cal.height / 2);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(x, ada.y + 4, { steps: 8 });
		await expect(row('Cal')).toHaveClass(/home-sidebar__bot--dragging/);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-reorder-02-dragging.png'),
		});
		await mainWindow.mouse.up();
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Ada', 'Bea']);
		expect(await frontHomeTabId(mainWindow)).toBe(dashboardTab);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-reorder-03-dropped.png'),
		});
		// The Bots section follows the same order.
		await expect.poll(cards).toEqual([ids.Cal, ids.Ada, ids.Bea]);

		// A press without a drag opens the bot.
		await row('Bea').click();
		await expect(
			frontHomeTab(mainWindow).locator(`[data-terminay-bot-tab="${ids.Bea}"]`),
		).toBeVisible();
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Ada', 'Bea']);

		// Alt+Arrow Down moves the focused bot, keeps focus and says where it
		// went; plain arrows do not reorder; two quick moves both apply.
		await row('Ada').focus();
		await mainWindow.keyboard.press('ArrowDown');
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Ada', 'Bea']);
		await row('Cal').focus();
		await mainWindow.keyboard.press('Alt+ArrowDown');
		await expect.poll(sidebarOrder).toEqual(['Ada', 'Cal', 'Bea']);
		await expect(row('Cal')).toBeFocused();
		await expect(sidebar.locator('[aria-live="polite"]')).toHaveText(
			'Cal moved to position 2 of 3',
		);
		await mainWindow.keyboard.press('Alt+ArrowDown');
		await mainWindow.keyboard.press('Alt+ArrowUp');
		await mainWindow.keyboard.press('Alt+ArrowUp');
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Ada', 'Bea']);
		await expect(row('Cal')).toBeFocused();
		// Moving the first bot earlier does nothing.
		await mainWindow.keyboard.press('Alt+ArrowUp');
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Ada', 'Bea']);
		await row('Bea').focus();
		await mainWindow.keyboard.press('Alt+ArrowUp');
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Bea', 'Ada']);
		await expect(
			sidebar.locator('[data-terminay-home-sidebar-bots-refused]'),
		).toHaveCount(0);

		// The order is the server's: once saved, it survives a reload.
		await expect(sidebar.locator('[aria-busy="true"]')).toHaveCount(0);
		await mainWindow.reload();
		await openBots(mainWindow);
		await expect.poll(sidebarOrder).toEqual(['Cal', 'Bea', 'Ada']);
		await expect.poll(cards).toEqual([ids.Cal, ids.Bea, ids.Ada]);
	});

	// @covers terminay-bots: Bots rail in a narrow window
	// @covers terminay-bots: Bots rail width from the keyboard
	// @covers terminay-bots: Bots rail width is remembered on the device
	// @covers terminay-bots: Resizable Bots rail
	test('a bot tab’s context rail resizes by drag and keyboard, keeps its width across tabs, and has no separator in a narrow window', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		await engineReady(mainWindow);
		await createBot(mainWindow, 'Rail Bot');
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const original = await nativeWindow.evaluate((window) =>
			window.getBounds(),
		);
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...original,
			width: 1280,
			height: 860,
		});
		const remembered = () =>
			mainWindow.evaluate(
				() =>
					JSON.parse(
						localStorage.getItem('terminay.view.column-widths.v1') ?? '{}',
					).botsRail as number | undefined,
			);
		const widthOf = async (locator: Locator) =>
			Math.round((await locator.boundingBox())?.width ?? 0);

		// Bots itself has no rail: its list takes the page's width.
		const dashboard = await openBots(mainWindow);
		await expect(dashboard.locator('[data-terminay-bot-card]')).toHaveCount(1);
		await expect(dashboard.locator('aside.bots-rail')).toHaveCount(0);
		await expect(dashboard.locator('[data-bots-rail-separator]')).toHaveCount(
			0,
		);
		const tab = await openBotChat(mainWindow, 'Rail Bot');
		const rail = tab.locator('aside.bots-rail');
		const separator = tab.locator('[data-bots-rail-separator]');
		await expect(separator).toBeVisible();
		await expect(separator).toHaveAttribute('aria-valuenow', '300');
		await expect(separator).toHaveAttribute('aria-valuemin', '240');
		// The rail stops only where the chat beside it has 420 pixels left.
		const railMax = Math.floor((await widthOf(tab.locator('.bots-chatwrap'))) - 420);
		expect(railMax).toBeGreaterThan(560);
		await expect(separator).toHaveAttribute('aria-valuemax', String(railMax));
		await expect.poll(() => widthOf(rail)).toBe(300);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-rail-01-default.png'),
		});

		// A drag previews live and commits once on release.
		const { x, y } = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(x - 50, y, { steps: 5 });
		await expect.poll(() => widthOf(rail)).toBe(350);
		expect(await remembered()).toBeUndefined();
		await mainWindow.mouse.move(x - 100, y, { steps: 5 });
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(rail)).toBe(400);
		expect(await remembered()).toBe(400);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-rail-02-widened.png'),
		});

		// A press without a move changes nothing.
		await separator.hover();
		await mainWindow.mouse.down();
		await mainWindow.mouse.up();
		expect(await remembered()).toBe(400);
		await expect.poll(() => widthOf(rail)).toBe(400);

		// A cancelled drag returns to the width from before it.
		const cancel = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(cancel.x - 60, cancel.y, { steps: 5 });
		await expect.poll(() => widthOf(rail)).toBe(460);
		await mainWindow.evaluate(() =>
			window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })),
		);
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(rail)).toBe(400);
		expect(await remembered()).toBe(400);

		// The drag stops where the column beside the rail has 420 pixels left.
		const bounds = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(1, bounds.y, { steps: 5 });
		await expect.poll(() => widthOf(rail)).toBe(railMax);
		await mainWindow.mouse.move(bounds.x + 400, bounds.y, { steps: 5 });
		await expect.poll(() => widthOf(rail)).toBe(240);
		await mainWindow.mouse.move(bounds.x, bounds.y, { steps: 5 });
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(rail)).toBe(400);

		// Arrow Left widens and Arrow Right narrows, 16 pixels at a time.
		await separator.focus();
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowRight');
		await expect.poll(() => widthOf(rail)).toBe(416);
		expect(await remembered()).toBe(416);

		// Leaving the tab and coming back draws the same chosen width.
		await openBots(mainWindow);
		const reopened = await openBotChat(mainWindow, 'Rail Bot');
		const context = reopened.locator('aside.bots-rail');
		await expect(
			reopened.locator('[data-bots-rail-separator]'),
		).toHaveAttribute('aria-valuenow', '416');
		await expect.poll(() => widthOf(context)).toBe(416);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-rail-03-chat.png'),
		});

		// A Chat area too narrow to resize, say beside another Home tab, draws
		// the rail at its minimum with no separator, and keeps the choice.
		const wrap = tab.locator('.bots-chatwrap');
		await wrap.evaluate((element) => {
			(element as HTMLElement).style.width = '600px';
		});
		await expect(tab.locator('[data-bots-rail-separator]')).toHaveCount(0);
		await expect.poll(() => widthOf(context)).toBe(240);
		expect(await remembered()).toBe(416);
		await wrap.evaluate((element) => {
			(element as HTMLElement).style.width = '';
		});
		await expect(tab.locator('[data-bots-rail-separator]')).toBeVisible();
		await expect.poll(() => widthOf(context)).toBe(416);

		// In a narrow window Chat hides its rail and its separator.
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...original,
			width: 800,
			height: 860,
		});
		await expect(context).toBeHidden({ timeout: 20_000 });
		await expect(reopened.locator('[data-bots-rail-separator]')).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-rail-04-narrow.png'),
		});
		expect(await remembered()).toBe(416);

		// Widening again brings the chosen width back.
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...original,
			width: 1280,
			height: 860,
		});
		await expect(reopened.locator('[data-bots-rail-separator]')).toBeVisible({
			timeout: 20_000,
		});
		await expect.poll(() => widthOf(context)).toBe(416);
		await nativeWindow.evaluate(
			(window, next) => window.setBounds(next),
			original,
		);
	});

	// @covers terminay-bots: Bot side pane width from the keyboard
	// @covers terminay-bots: Bot side pane widths are remembered on the device
	// @covers terminay-bots: Resizable bot side panes
	// @covers terminay-bots: Sessions and Memories show one level at a time on a narrow page
	// @covers terminay-bots: The bot Files list folds on a narrow pane
	test('a bot tab’s side panes resize: thread panel, Sessions and Memories lists, Files preview', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const original = await nativeWindow.evaluate((window) =>
			window.getBounds(),
		);
		const resizeWindow = (width: number) =>
			nativeWindow.evaluate((window, next) => window.setBounds(next), {
				...original,
				width,
				height: 860,
			});
		await resizeWindow(1280);
		const remembered = (column: string) =>
			mainWindow.evaluate(
				(name) =>
					JSON.parse(
						localStorage.getItem('terminay.view.column-widths.v1') ?? '{}',
					)[name] as number | undefined,
				column,
			);
		const widthOf = async (locator: Locator) =>
			Math.round((await locator.boundingBox())?.width ?? 0);
		const centre = async (locator: Locator) => {
			const box = await locator.boundingBox();
			if (box === null) throw new Error('the separator has no box');
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		const drag = async (separator: Locator, by: number) => {
			// hover() waits until the separator has stopped moving and takes the
			// pointer, so a panel still settling cannot slide it out from under
			// the press; the drag starts from where it then is.
			await separator.hover();
			const { x, y } = await centre(separator);
			await mainWindow.mouse.down();
			await mainWindow.mouse.move(x + by, y, { steps: 5 });
			await mainWindow.mouse.up();
		};
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});
		const openThread = async (tab: Locator) => {
			const message = tab
				.locator('[data-terminay-bot-transcript]')
				.first()
				.locator(':scope > .bots-msg')
				.first();
			// Returning to a long chat follows its end. A real Home gesture
			// releases that pin before the pointer targets the first row's toolbar.
			await message.press('Home');
			await expect(tab.locator('.bots-msgs')).toHaveJSProperty('scrollTop', 0);
			await message.hover();
			await message.locator('[data-terminay-bot-reply-in-thread]').click();
			await expect(tab.locator('[data-terminay-bot-thread]')).toBeFocused();
		};

		await createBot(mainWindow, 'Otter');
		await chat(frontHomeTab(mainWindow));
		await send(
			frontHomeTab(mainWindow),
			'A long message that wraps. '.repeat(150),
		);
		await expect(
			frontHomeTab(mainWindow).locator('[data-terminay-bot-transcript]'),
		).toContainText('secret', { timeout: 30_000 });
		const tab = await chat(await createBot(mainWindow, 'Heron'));
		await send(tab, 'Plan the release');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await openThread(tab);

		// The thread panel: a drag previews live and commits once on release.
		const panel = tab.locator('[data-terminay-bot-thread]');
		const separator = tab.locator('[data-bots-thread-separator]');
		await expect(separator).toHaveAttribute('aria-valuenow', '400');
		await expect(separator).toHaveAttribute('aria-valuemin', '300');
		await expect.poll(() => widthOf(panel)).toBe(400);
		await shot('bot-panes-01-thread-default');
		const { x, y } = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(x - 60, y, { steps: 5 });
		await expect.poll(() => widthOf(panel)).toBe(460);
		expect(await remembered('botThread')).toBeUndefined();
		await mainWindow.mouse.move(x - 100, y, { steps: 5 });
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(panel)).toBe(500);
		expect(await remembered('botThread')).toBe(500);
		await shot('bot-panes-02-thread-widened');

		// A press without a move, and a cancelled drag, change nothing.
		await separator.hover();
		await mainWindow.mouse.down();
		await mainWindow.mouse.up();
		expect(await remembered('botThread')).toBe(500);
		const cancel = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(cancel.x - 30, cancel.y, { steps: 5 });
		await expect.poll(() => widthOf(panel)).toBe(530);
		await mainWindow.evaluate(() =>
			window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })),
		);
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(panel)).toBe(500);
		expect(await remembered('botThread')).toBe(500);

		// The drag stops at the bounds, and the chat keeps its room.
		const row = await widthOf(tab.locator('.bots-chatwrap'));
		const bounds = await pressSeparator(mainWindow, separator);
		await mainWindow.mouse.move(1, bounds.y, { steps: 5 });
		await expect.poll(() => widthOf(panel)).toBe(Math.floor(row - 420));
		await mainWindow.mouse.move(bounds.x + 400, bounds.y, { steps: 5 });
		await expect.poll(() => widthOf(panel)).toBe(300);
		await mainWindow.mouse.move(bounds.x, bounds.y, { steps: 5 });
		await mainWindow.mouse.up();
		await expect.poll(() => widthOf(panel)).toBe(500);

		// Arrow keys step it; Escape on the separator closes the thread, and the
		// rail that returns keeps its own width.
		await separator.focus();
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowLeft');
		await mainWindow.keyboard.press('ArrowRight');
		await expect.poll(() => widthOf(panel)).toBe(516);
		expect(await remembered('botThread')).toBe(516);
		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await expect.poll(() => widthOf(tab.locator('aside.bots-rail'))).toBe(300);
		expect(await remembered('botsRail')).toBeUndefined();
		await openThread(tab);
		await expect.poll(() => widthOf(panel)).toBe(516);

		// The bot tab's own width decides between beside and over the chat, and a
		// drag the layout interrupts commits nothing.
		const setTabWidth = (width: string) =>
			tab.locator('.bots-tab').evaluate((element, next) => {
				(element as HTMLElement).style.width = next;
			}, width);
		await setTabWidth('861px');
		await expect(separator).toBeVisible();
		await expect.poll(() => widthOf(panel)).toBe(441);
		// Record every write of the remembered widths, and what made it, so an
		// intermittent commit during the interrupted drag names its cause.
		await mainWindow.evaluate(() => {
			const log: string[] = [];
			(window as unknown as { __widthWrites: string[] }).__widthWrites = log;
			const set = Storage.prototype.setItem;
			Storage.prototype.setItem = function (key: string, value: string) {
				if (key === 'terminay.view.column-widths.v1')
					log.push(`${value} ${new Error().stack?.split('\n').slice(2, 9).join(' | ')}`);
				return set.call(this, key, value);
			};
			for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'blur'])
				window.addEventListener(type, (event) => log.push(`${type} ${(event.target as Element)?.className ?? ''}`), true);
		});
		const narrowEdge = await centre(separator);
		await mainWindow.mouse.move(narrowEdge.x, narrowEdge.y);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(narrowEdge.x + 40, narrowEdge.y, { steps: 5 });
		await setTabWidth('599px');
		await expect(separator).toHaveCount(0);
		await mainWindow.mouse.up();
		await expect
			.poll(() => panel.evaluate((el) => getComputedStyle(el).position))
			.toBe('absolute');
		await expect.poll(() => widthOf(panel)).toBe(599);
		expect(
			await remembered('botThread'),
			JSON.stringify(await mainWindow.evaluate(() => (window as unknown as { __widthWrites: string[] }).__widthWrites)),
		).toBe(516);
		await shot('bot-panes-03-thread-over-chat');
		// Focus on a separator that goes away stays in the panel.
		await setTabWidth('861px');
		await separator.focus();
		await setTabWidth('599px');
		await expect(separator).toHaveCount(0);
		await expect(panel).toBeFocused();
		// From 600 pixels the panel is beside the chat again, at its minimum.
		await setTabWidth('600px');
		await expect
			.poll(() => panel.evaluate((el) => getComputedStyle(el).position))
			.not.toBe('absolute');
		await expect.poll(() => widthOf(panel)).toBe(300);
		await expect(separator).toHaveCount(0);
		// Widening a panel already at its room keeps the chosen width.
		await setTabWidth('900px');
		await expect.poll(() => widthOf(panel)).toBe(480);
		await separator.focus();
		await mainWindow.keyboard.press('ArrowLeft');
		expect(await remembered('botThread')).toBe(516);
		// Room lost mid-drag bounds what the release sets.
		await setTabWidth('');
		// Measure the edge only once the panel is back at its chosen width.
		await expect.poll(() => widthOf(panel)).toBe(516);
		const edge = await centre(separator);
		await mainWindow.mouse.move(edge.x, edge.y);
		await mainWindow.mouse.down();
		await mainWindow.mouse.move(edge.x - 60, edge.y, { steps: 5 });
		await expect.poll(() => widthOf(panel)).toBe(576);
		await setTabWidth('950px');
		await expect.poll(() => widthOf(panel)).toBe(530);
		await mainWindow.mouse.up();
		await expect.poll(() => remembered('botThread')).toBe(530);
		await setTabWidth('');
		await separator.focus();
		await mainWindow.keyboard.press('ArrowRight');
		await expect.poll(() => widthOf(panel)).toBe(514);
		await panel.focus();
		await expect.poll(() => widthOf(panel)).toBe(514);

		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);

		// Another bot's thread is drawn at the same width.
		const second = await openBotChat(mainWindow, 'Otter');
		await openThread(second);
		await expect
			.poll(() => widthOf(second.locator('[data-terminay-bot-thread]')))
			.toBe(514);

		// A thread read to its end stays there as the panel narrows.
		const body = second.locator('.bots-thread__body');
		const belowTheFold = () =>
			body.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
		const height = () => body.evaluate((el) => el.scrollHeight);
		await body.evaluate((el) => {
			el.scrollTop = el.scrollHeight;
		});
		await expect.poll(belowTheFold).toBeLessThan(2);
		const before = await height();
		const secondSeparator = second.locator('[data-bots-thread-separator]');
		await drag(secondSeparator, 214);
		await expect
			.poll(() => widthOf(second.locator('[data-terminay-bot-thread]')))
			.toBe(300);
		expect(await height()).toBeGreaterThan(before);
		await expect.poll(belowTheFold).toBeLessThan(2);
		await drag(secondSeparator, -214);
		expect(await remembered('botThread')).toBe(514);

		// The Sessions list is on the left: dragging right widens it, and the
		// Memories list shares its width.
		const bot = await openBotChat(mainWindow, 'Heron');
		await settings(bot);
		await bot.locator('[data-terminay-bot-config-tab="sessions"]').click();
		const list = bot.locator('.bots-slist');
		const listSeparator = bot.locator('[data-bots-list-separator]');
		await expect.poll(() => widthOf(list)).toBe(340);
		await drag(listSeparator, 60);
		await expect.poll(() => widthOf(list)).toBe(400);
		expect(await remembered('botList')).toBe(400);
		await listSeparator.focus();
		await mainWindow.keyboard.press('ArrowRight');
		await mainWindow.keyboard.press('ArrowRight');
		await mainWindow.keyboard.press('ArrowLeft');
		await expect.poll(() => widthOf(list)).toBe(416);
		await shot('bot-panes-04-sessions');
		await bot.locator('[data-terminay-bot-config-tab="memories"]').click();
		await expect(
			bot.locator('[data-terminay-bot-panel="memories"]'),
		).toBeVisible();
		await expect.poll(() => widthOf(list)).toBe(416);
		await shot('bot-panes-05-memories');

		// A row with no room for both minimums draws the list at its own.
		const wrap = bot.locator('.bots-sesswrap');
		const setWrapWidth = (width: string) =>
			wrap.evaluate((element, next) => {
				(element as HTMLElement).style.flex = next === '' ? '' : 'none';
				(element as HTMLElement).style.width = next;
			}, width);
		await setWrapWidth('600px');
		await expect(listSeparator).toHaveCount(0);
		await expect.poll(() => widthOf(list)).toBe(240);
		await setWrapWidth('');
		await expect.poll(() => widthOf(list)).toBe(416);

		// The Files preview: no separator without a preview, and a 12px gap.
		await bot.locator('[data-terminay-bot-config-tab="environment"]').click();
		await bot.locator('[data-terminay-bot-env-tab="files"]').click();
		const files = bot.locator('[data-terminay-bot-files]');
		await expect(files.locator('[data-terminay-bot-file="notes"]')).toBeVisible(
			{ timeout: 30_000 },
		);
		const filesSeparator = bot.locator('[data-bots-files-separator]');
		await expect(filesSeparator).toHaveCount(0);
		await files.getByRole('button', { name: 'More actions for notes' }).click();
		await mainWindow
			.getByRole('menuitem', { name: 'Open', exact: true })
			.click();
		await files
			.getByRole('button', { name: 'More actions for todo.md' })
			.click();
		await mainWindow
			.getByRole('menuitem', { name: 'Preview', exact: true })
			.click();
		const preview = bot.getByRole('complementary', { name: 'Preview' });
		const gap = async () => {
			const listBox = await bot.locator('.bots-files__list').boundingBox();
			const previewBox = await preview.boundingBox();
			return listBox === null || previewBox === null
				? undefined
				: Math.round(previewBox.x - listBox.x - listBox.width);
		};
		await expect.poll(() => widthOf(preview)).toBe(360);
		expect(await gap()).toBe(12);
		await drag(filesSeparator, -40);
		await expect.poll(() => widthOf(preview)).toBe(400);
		expect(await gap()).toBe(12);
		expect(await remembered('botFilesPreview')).toBe(400);
		await shot('bot-panes-06-files');

		// Under 600 pixels of the page, whatever the window's width, a preview
		// takes the file list's place and Close brings the list back.
		const setPageWidth = (width: string) =>
			bot.locator('.bots-tab').evaluate((element, next) => {
				(element as HTMLElement).style.width = next;
			}, width);
		await setPageWidth('560px');
		const fileList = bot.locator('.bots-files__list');
		await expect(preview).toBeVisible();
		await expect(fileList).toBeHidden();
		await expect(filesSeparator).toHaveCount(0);
		await shot('bot-panes-07-narrow-preview');
		await preview.getByRole('button', { name: 'Close' }).click();
		await expect(preview).toHaveCount(0);
		// The table folds: a file is its name over its details, with no headings
		// and nothing scrolling sideways.
		const fileRow = files.locator('[data-terminay-bot-file="todo.md"]');
		await expect(fileRow).toBeVisible();
		expect(
			(await files.locator('.bots-tbl thead').boundingBox())?.width ?? 0,
		).toBeLessThanOrEqual(1);
		const nameBox = (await fileRow.locator('td').nth(0).boundingBox())!;
		const sizeBox = (await fileRow.locator('td').nth(1).boundingBox())!;
		expect(sizeBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1);
		expect(
			await fileList.evaluate((el) => el.scrollWidth <= el.clientWidth),
		).toBe(true);
		await shot('bot-panes-07-narrow-files');
		// Files is inside Environment, and a narrow tab lists its places behind the back link.
		await backToEnvironment(bot);
		const sessionsPlace = bot.locator(
			'[data-terminay-bot-config-tab="sessions"]',
		);
		if (!(await sessionsPlace.isVisible()))
			await bot.locator('[data-terminay-bot-header] .tds-back').click();
		await sessionsPlace.click();
		// Sessions shows its list alone, then the session alone with a way back.
		const sessionDetail = bot.locator('[data-terminay-bot-session]');
		await expect(listSeparator).toHaveCount(0);
		await expect(list).toBeVisible();
		await expect(sessionDetail).toHaveCount(0);
		await expect
			.poll(async () => Math.abs((await widthOf(list)) - (await widthOf(wrap))))
			.toBeLessThan(1);
		await shot('bot-panes-07-narrow');
		await bot.locator('[data-terminay-bot-session-row]').first().click();
		await expect(sessionDetail).toBeVisible();
		await expect(list).toBeHidden();
		const sessionsBack = bot
			.locator('[data-terminay-bot-header] .tds-back')
			.filter({ hasText: 'Sessions' });
		await expect(sessionsBack).toBeVisible();
		await expect(
			sessionDetail.getByRole('button', { name: 'Back to messages' }),
		).toBeVisible();
		await shot('bot-panes-08-narrow-session');
		await sessionsBack.click();
		await expect(list).toBeVisible();
		await expect(sessionDetail).toHaveCount(0);
		await setPageWidth('');
		await resizeWindow(1280);
		await expect(listSeparator).toBeVisible({ timeout: 20_000 });
		await expect.poll(() => widthOf(list)).toBe(416);

		// The widths survive a reload.
		await mainWindow.reload();
		const reloaded = await openBotChat(mainWindow, 'Heron');
		await openThread(reloaded);
		await expect
			.poll(() => widthOf(reloaded.locator('[data-terminay-bot-thread]')))
			.toBe(514);
		await nativeWindow.evaluate(
			(window, next) => window.setBounds(next),
			original,
		);
	});

	// @covers terminay-bots: Bot tab sidebar choice is remembered on the device
	// @covers terminay-bots: Bot tab sidebar toggle
	// @covers terminay-bots: Bot tab sidebar toggle and threads
	// @covers terminay-bots: Hiding a bot tab's context rail
	test('a bot tab’s sidebar toggle hides the context rail, is shared by every bot, gives way to a thread, and survives a relaunch', { tag: OWN_APP }, async ({
		electronApp,
		mainWindow,
		tempDir,
		userDataDir,
	}, testInfo) => {
		test.setTimeout(240_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const original = await nativeWindow.evaluate((window) =>
			window.getBounds(),
		);
		const resizeWindow = (width: number) =>
			nativeWindow.evaluate((window, next) => window.setBounds(next), {
				...original,
				width,
				height: 860,
			});
		await resizeWindow(1280);
		const remembered = () =>
			mainWindow.evaluate(() =>
				localStorage.getItem('terminay.view.bot-rail-visible.v1'),
			);
		const widthOf = async (locator: Locator) =>
			Math.round((await locator.boundingBox())?.width ?? 0);
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});
		const toggleOf = (tab: Locator) =>
			tab.locator('[data-terminay-bot-sidebar-toggle]');
		const railOf = (tab: Locator) => tab.locator('aside.bots-rail');

		await createBot(mainWindow, 'Kestrel');
		const tab = await chat(await createBot(mainWindow, 'Wren'));
		const toggle = toggleOf(tab);
		const rail = railOf(tab);
		const column = tab.locator('.bots-chatcol');
		const wrap = tab.locator('.bots-chatwrap');

		// By default the rail shows and the toggle, last after the bot menu, is pressed.
		await expect(rail).toBeVisible();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await expect(toggle).toHaveAccessibleName('Toggle sidebar');
		await expect(toggle).toHaveAttribute('title', 'Toggle sidebar');
		expect(
			await tab
				.locator('[data-terminay-bot-header] .tds-hd-actions')
				.evaluate((actions) => {
					const last = actions.lastElementChild;
					const previous = last?.previousElementSibling;
					return [
						last?.hasAttribute('data-terminay-bot-sidebar-toggle'),
						previous?.matches('[data-terminay-bot-menu]') === true ||
							previous?.querySelector('[data-terminay-bot-menu]') != null,
					];
				}),
		).toEqual([true, true]);
		expect(await remembered()).toBeNull();
		await shot('bot-sidebar-01-shown');

		// Pressing it hides the rail and its separator; the chat takes the row.
		const narrowColumn = await widthOf(column);
		await toggle.focus();
		await mainWindow.keyboard.press('Enter');
		await expect(rail).toHaveCount(0);
		await expect(tab.locator('[data-bots-rail-separator]')).toHaveCount(0);
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		await expect.poll(() => widthOf(column)).toBeGreaterThan(narrowColumn);
		await expect
			.poll(async () =>
				Math.abs((await widthOf(column)) - (await widthOf(wrap))),
			)
			.toBeLessThan(2);
		expect(await remembered()).toBe('false');
		await shot('bot-sidebar-02-hidden');

		// Another bot's tab follows the device's choice.
		const other = await openBotChat(mainWindow, 'Kestrel');
		await expect(railOf(other)).toHaveCount(0);
		await expect(toggleOf(other)).toHaveAttribute('aria-pressed', 'false');

		// Another window on the device changing the choice is followed.
		await mainWindow.evaluate(() => {
			localStorage.setItem('terminay.view.bot-rail-visible.v1', 'true');
			window.dispatchEvent(
				new StorageEvent('storage', {
					key: 'terminay.view.bot-rail-visible.v1',
					newValue: 'true',
				}),
			);
		});
		await expect(railOf(other)).toBeVisible();
		await expect(toggleOf(other)).toHaveAttribute('aria-pressed', 'true');
		await toggleOf(other).click();
		await expect(railOf(other)).toHaveCount(0);
		expect(await remembered()).toBe('false');

		// A thread opens beside the chat with the rail hidden; no toggle shows
		// while it is open, and closing it keeps the rail hidden.
		const wren = await openBotChat(mainWindow, 'Wren');
		await send(wren, 'Plan the release');
		const transcript = wren.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const message = transcript.locator(':scope > .bots-msg').first();
		await message.hover();
		await message.locator('[data-terminay-bot-reply-in-thread]').click();
		const thread = wren.locator('[data-terminay-bot-thread]');
		await expect(thread).toBeVisible();
		await expect(toggleOf(wren)).toHaveCount(0);
		await shot('bot-sidebar-03-thread');
		await wren.locator('[data-terminay-bot-thread-close]').click();
		await expect(thread).toHaveCount(0);
		await expect(railOf(wren)).toHaveCount(0);
		await expect(toggleOf(wren)).toHaveAttribute('aria-pressed', 'false');

		// Configure has no toggle.
		await settings(wren);
		await expect(toggleOf(wren)).toHaveCount(0);
		await chat(wren);
		await expect(toggleOf(wren)).toBeVisible();

		// A narrow page has no rail and no toggle, in the header or its menu.
		await resizeWindow(390);
		await expect(wren.locator('[data-terminay-bot-menu]')).toBeVisible({
			timeout: 20_000,
		});
		await expect(toggleOf(wren)).toHaveCount(0);
		await wren.locator('[data-terminay-bot-menu]').click();
		await expect(
			mainWindow.locator('[data-terminay-bot-menu-item]').first(),
		).toBeVisible();
		await expect(
			mainWindow.getByRole('menu', { name: 'Bot menu' }),
		).not.toContainText('sidebar');
		await mainWindow.keyboard.press('Escape');
		await resizeWindow(1280);
		await expect(toggleOf(wren)).toBeVisible({ timeout: 20_000 });

		// The choice survives a relaunch.
		await electronApp.close();
		const relaunched = await launchDesktopApp({
			tempDir,
			userDataDir,
			testInfo,
		});
		try {
			const window = await prepareWindow(
				await relaunched.electronApp.firstWindow(),
			);
			await expect(window.locator('.project-tabbar')).toBeVisible({ timeout: 30_000 });
			const again = await openBotChat(window, 'Wren');
			await expect(toggleOf(again)).toHaveAttribute('aria-pressed', 'false');
			await expect(railOf(again)).toHaveCount(0);
			await toggleOf(again).click();
			await expect(railOf(again)).toBeVisible();
		} finally {
			await relaunched.close().catch(() => undefined);
		}
	});

	// @covers terminay-bots: Thread panel header
	// @covers terminay-bots: Thread panel on the rulers
	test('the thread panel header is one 48px row whose Close lines up with the bot menu above it (#1180)', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const original = await nativeWindow.evaluate((window) =>
			window.getBounds(),
		);
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...original,
			width: 1280,
			height: 860,
		});
		const tab = await chat(await createBot(mainWindow, 'Plover'));
		await send(tab, 'Plan the release');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const message = transcript.locator(':scope > .bots-msg').first();
		await message.hover();
		await message.locator('[data-terminay-bot-reply-in-thread]').click();
		const thread = tab.locator('[data-terminay-bot-thread]');
		await expect(thread).toBeVisible();

		// Each icon's visible edge is its glyph's ink (rule 3), measured as the
		// design system's ruler check measures a header's last icon.
		const ink = (button: Locator) =>
			button.evaluate((element) => {
				const glyph = element.querySelector('svg') as SVGElement;
				const box = glyph.getBoundingClientRect();
				const end =
					parseFloat(
						getComputedStyle(element).getPropertyValue('--tds-ink-end'),
					) || 3;
				const own = element.getBoundingClientRect();
				return {
					right: box.right - end,
					centreY: box.top + box.height / 2,
					glyph: box.width,
					hit: own.width,
				};
			});
		const close = thread.locator('[data-terminay-bot-thread-close]');
		const menu = tab.locator('[data-terminay-bot-menu]');
		const head = thread.locator('.bots-thread__head');
		const measure = async () => {
			const [x, cog, row] = await Promise.all([
				ink(close),
				ink(menu),
				head.evaluate((element) => {
					const box = element.getBoundingClientRect();
					return { top: box.top, height: box.height };
				}),
			]);
			return { x, cog, row };
		};
		await expect(close).toBeVisible();
		for (const scheme of ['dark', 'light'] as const) {
			await mainWindow.emulateMedia({ colorScheme: scheme });
			await reviewShot(tab, {
				path: testInfo.outputPath(`bot-thread-header-${scheme}.png`),
				animations: 'disabled',
			});
		}
		await mainWindow.emulateMedia({ colorScheme: 'dark' });
		// The panel slides in: measure once two readings in a row agree.
		let last = '';
		await expect
			.poll(async () => {
				const now = JSON.stringify(await measure());
				const settled = now === last;
				last = now;
				return settled;
			})
			.toBe(true);
		const { x, cog, row } = JSON.parse(last) as Awaited<
			ReturnType<typeof measure>
		>;
		const report = JSON.stringify({ x, cog, row });
		testInfo.annotations.push({ type: 'thread header', description: report });
		// The X ends on the same right ruler as the cog above it, at the same size.
		expect.soft(Math.abs(x.right - cog.right), report).toBeLessThanOrEqual(0.6);
		expect.soft(x.glyph, report).toBeCloseTo(cog.glyph, 0);
		expect.soft(x.hit, report).toBeCloseTo(cog.hit, 0);
		// The header is one 48px row (rule 15), the X centred in it.
		expect.soft(row.height, report).toBeCloseTo(48, 0);
		expect
			.soft(Math.abs(x.centreY - (row.top + row.height / 2 - 0.5)), report)
			.toBeLessThanOrEqual(1);

		// It says Thread and the bot's name, and Close is its only action.
		await expect(
			head.getByRole('heading', { name: 'Thread Plover', exact: true }),
		).toBeVisible();
		await expect(head.locator('.tds-hd-actions > *')).toHaveCount(1);

		// Title and messages start on the panel's left ruler, inside its divider.
		const rulers = (panel: Locator) =>
			panel.evaluate((element) => {
				const box = element.getBoundingClientRect();
				const inner =
					box.left + parseFloat(getComputedStyle(element).borderLeftWidth);
				const heading = element.querySelector('.tds-hd-title') as HTMLElement;
				const titleBox = heading.getBoundingClientRect();
				const name = element.querySelector('.bots-thread__name') as HTMLElement;
				const avatar = element.querySelector(
					'.bots-thread__root .bots-msg > :first-child',
				);
				const words = document.createRange();
				words.selectNodeContents(
					element.querySelector('.bots-thread__title > :first-child') as Node,
				);
				const close = element.querySelector(
					'[data-terminay-bot-thread-close]',
				) as HTMLElement;
				const closeBox = close.getBoundingClientRect();
				const glyph = (close.querySelector('svg') as SVGElement)
					.getBoundingClientRect();
				const end = parseFloat(
					getComputedStyle(close).getPropertyValue('--tds-ink-end'),
				);
				const head = element.querySelector('.tds-hd') as HTMLElement;
				return {
					title: titleBox.left - inner,
					avatar: avatar ? avatar.getBoundingClientRect().left - inner : null,
					right: box.right - (glyph.right - end),
					threadWhole: words.getBoundingClientRect().right <= titleBox.right + 0.5,
					cut:
						name.scrollWidth > name.clientWidth &&
						getComputedStyle(name).textOverflow === 'ellipsis',
					closeShown:
						closeBox.right <= box.right + 0.5 &&
						closeBox.left >= titleBox.right - 0.5,
					height: head.getBoundingClientRect().height,
					oneRow:
						Math.abs(
							glyph.top +
								glyph.height / 2 -
								(titleBox.top + titleBox.height / 2),
						) < 4,
				};
			});
		const wide = await rulers(thread);
		expect.soft(wide.title, JSON.stringify(wide)).toBeCloseTo(24, 0);
		expect.soft(wide.avatar, JSON.stringify(wide)).toBeCloseTo(24, 0);
		expect.soft(wide.right, JSON.stringify(wide)).toBeCloseTo(24, 0);

		// A 40-character name in a 300px panel ends in an ellipsis; Thread and
		// Close stay whole on one 48px row.
		const long = await chat(
			await createBot(mainWindow, `Sandpiper ${'x'.repeat(30)}`),
		);
		await send(long, 'Plan the release');
		const longTranscript = long
			.locator('[data-terminay-bot-transcript]')
			.first();
		await expect(longTranscript).toContainText('secret', { timeout: 30_000 });
		const longMessage = longTranscript.locator(':scope > .bots-msg').first();
		await longMessage.hover();
		await longMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		const longThread = long.locator('[data-terminay-bot-thread]');
		await expect(longThread).toBeVisible();
		await longThread.locator('.bots-thread__separator').focus();
		for (let press = 0; press < 10; press += 1)
			await mainWindow.keyboard.press('ArrowRight');
		await expect
			.poll(async () =>
				Math.round((await longThread.boundingBox())?.width ?? 0),
			)
			.toBe(300);
		await expect
			.poll(async () => {
				const now = await rulers(longThread);
				return [now.cut, now.threadWhole, now.closeShown, now.oneRow];
			})
			.toEqual([true, true, true, true]);
		const slim = await rulers(longThread);
		expect.soft(slim.height, JSON.stringify(slim)).toBeCloseTo(48, 0);
		expect.soft(slim.right, JSON.stringify(slim)).toBeCloseTo(24, 0);
		await reviewShot(long, {
			path: testInfo.outputPath('bot-thread-header-long-name.png'),
			animations: 'disabled',
		});

		// In a 390px tab the thread covers the chat, on the phone's 16px rulers.
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...original,
			width: 390,
			height: 860,
		});
		await expect
			.poll(async () => {
				const now = await rulers(longThread);
				const covers = await long.evaluate((tab) => {
					const panel = tab.querySelector(
						'[data-terminay-bot-thread]',
					) as HTMLElement;
					const a = tab.getBoundingClientRect();
					const b = panel.getBoundingClientRect();
					return Math.abs(a.left - b.left) < 1 && Math.abs(a.right - b.right) < 1;
				});
				return [
					Math.round(now.title),
					Math.round(now.avatar ?? 0),
					Math.round(now.right),
					now.oneRow,
					now.closeShown,
					covers,
				];
			})
			.toEqual([16, 16, 16, true, true, true]);
		await reviewShot(long, {
			path: testInfo.outputPath('bot-thread-header-390.png'),
			animations: 'disabled',
		});
	});

	// @covers terminay-bots: The Bots section speaks of the engine only when it needs attention
	test('on a phone, Bots is a compact section page with status tabs and avatar rows, and the engine only as a problem', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		await engineReady(mainWindow);
		await createBot(mainWindow, 'Phone Bot');
		await openBots(mainWindow);
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const wide = await nativeWindow.evaluate((window) => window.getBounds());
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...wide,
			width: 390,
			height: 780,
		});
		const page = frontHomeTab(mainWindow).locator(
			'[data-compact-section="bots"]',
		);
		await expect(page).toBeVisible({ timeout: 20_000 });
		// Four tabs with their counts do not fit 390px, so they are one choice
		// (rule 13); the tabs stay in the page for a wider one.
		for (const id of ['all', 'working', 'needs-you', 'stopped'])
			await expect(page.locator(`[data-compact-tab="${id}"]`)).toHaveCount(1);
		await expect(page.locator('[data-compact-tabs-choice]')).toContainText(
			'All (1)',
		);
		await expect(
			page.locator('[data-compact-tab="all"] [data-compact-tab-count]'),
		).toHaveText('1');
		await expect(page).toContainText('Phone Bot');
		// With a bot to list, New bot is the header's.
		await expect(page.locator('[data-compact-create]')).toHaveAccessibleName(
			'New bot',
		);
		// The engine lives in Settings › Bots: a healthy one draws nothing here.
		await expect(page.locator('[data-terminay-bots-engine-card]')).toHaveCount(
			0,
		);
		await expect(
			page.locator('[data-terminay-bots-engine-banner]'),
		).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-phone.png'),
		});
		// A problem shows as a banner above the rows, with the way to Settings.
		await setEngineDown(tempDir, true);
		await checkEngineAgain(mainWindow);
		const banner = page.locator(
			'[data-terminay-bots-engine-banner="unavailable"]',
		);
		await expect(banner).toBeVisible();
		await expect(
			banner.getByRole('button', { name: 'Open settings' }),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bots-phone-engine.png'),
		});
		await setEngineDown(tempDir, false);
		await checkEngineAgain(mainWindow);
		await expect(banner).toHaveCount(0);
		await nativeWindow.evaluate((window, next) => window.setBounds(next), wide);
		await expect(page).toHaveCount(0, { timeout: 20_000 });
	});

	test('two bots stay responsive and Overview helper lifecycle events do not refetch or spawn more helpers', async ({
		mainWindow,
		tempDir,
	}) => {
		test.setTimeout(60_000);
		await engineReady(mainWindow);
		for (const name of ['Loop One', 'Loop Two']) {
			const tab = await chat(await createBot(mainWindow, name));
			await send(tab, 'hello');
			await expect(
				tab.locator('[data-terminay-bot-sess-state]').first(),
			).toContainText('Done', { timeout: 30_000 });
			await settings(tab);
		}
		const helperCount = async (catalogsOnly = false) =>
			(await readFile(path.join(fakeRoot(tempDir), 'calls.jsonl'), 'utf8'))
				.trim()
				.split('\n')
				.map((line) => JSON.parse(line))
				.filter(
					(call) =>
						call.args?.[0] === 'container' &&
						call.args?.[1] === 'create' &&
						String(call.args?.[3]).startsWith('helper-') &&
						call.args.includes('terminay.role=helper') &&
						(!catalogsOnly || call.args.includes('terminay.purpose=model-catalog')),
				).length;
		// The two Agent tabs share one offline Claude CLI catalog. A shared
		// app may already have it from an earlier test on the same image.
		const catalogs = await helperCount(true);
		expect(catalogs).toBeLessThanOrEqual(1);
		for (let pass = 0; pass < 3; pass++) {
			const dashboard = await openBots(mainWindow);
			await expect(dashboard.locator('[data-terminay-bot-card]')).toHaveCount(
				2,
			);
			await searchBots(dashboard, 'Loop');
			await expect(dashboard.locator('[data-terminay-bot-card]')).toHaveCount(
				2,
			);
		}
		expect(await helperCount()).toBe(catalogs);
		const tab = await openBotChat(mainWindow, 'Loop One');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible();
		await expect.poll(() => helperCount()).toBe(catalogs + 1);
		await tab.locator('[data-terminay-bot-env-refresh]').click();
		await expect.poll(() => helperCount()).toBe(catalogs + 2);
		await expect
			.poll(
				async () =>
					(await readFile(path.join(fakeRoot(tempDir), 'events.jsonl'), 'utf8'))
						.split('\n')
						.filter(
							(line) =>
								line.includes('terminay.role') && line.includes('destroy'),
						).length,
			)
			.toBe(catalogs + 2);
		await openBots(mainWindow);
		// Observe longer than several renderer debounce windows: the old loop
		// repeatedly created helpers throughout this idle period.
		await mainWindow.waitForTimeout(1000);
		expect(await helperCount()).toBe(catalogs + 2);
		const dashboard = await openBots(mainWindow);
		await searchBots(dashboard, 'Two');
		await expect(dashboard.locator('[data-terminay-bot-card]')).toHaveCount(1);
	});

	test('MCP permission failure in the bundled chat path fails visibly before agent launch', async ({
		mainWindow,
		tempDir,
	}) => {
		await engineReady(mainWindow);
		// A remember pass launches the agent with no MCP servers, so it would
		// run here; this test is about the reply path alone.
		const tab = await chat(
			await withoutRememberRules(await createBot(mainWindow, 'MCP denied')),
		);
		await writeFile(
			path.join(fakeRoot(tempDir), 'mcp-state-denied.json'),
			'true',
		);
		await send(tab, 'hello');
		await expect(
			tab.locator('[data-terminay-bot-sess-state]').first(),
		).toContainText('Failed', {
			timeout: 30_000,
		});
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-session-row]').first().click();
		await expect(tab.locator('[data-terminay-bot-session]')).toContainText(
			'adapter could not use its runtime socket',
		);
		await expect(
			tab.locator('[data-terminay-bot-session-lifetime]'),
		).toContainText('Desktop apps stay open');
		await expect(
			tab.locator('[data-terminay-bot-session-lifetime]'),
		).toContainText('Stopping the bot container ends desktop apps');
		await tab.locator('[data-terminay-bot-runner] summary').click();
		await expect(tab.locator('[data-terminay-bot-runner]')).toContainText(
			'runtime socket permission denied',
		);
		const calls = (
			await readFile(path.join(fakeRoot(tempDir), 'calls.jsonl'), 'utf8')
		)
			.trim()
			.split('\n')
			.map((line) => JSON.parse(line));
		expect(calls.filter((call) => call.agent)).toEqual([]);
	});

	test('provider completion without MCP tools shows Failed and actionable Runner output', async ({
		mainWindow,
		tempDir,
	}) => {
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'MCP silent failure'));
		await writeFile(
			path.join(fakeRoot(tempDir), 'mcp-state-silent.json'),
			'true',
		);
		await send(tab, 'hi');
		await expect(
			tab.locator('[data-terminay-bot-sess-state]').first(),
		).toContainText('Failed', {
			timeout: 30_000,
		});
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		// The failure investigation it wakes is active, so it lists above.
		await tab
			.locator(
				'[data-terminay-bot-session-row][data-terminay-bot-session-state="failed"]',
			)
			.first()
			.click();
		await expect(tab.locator('[data-terminay-bot-session]')).toContainText(
			'did not connect to terminay_bot',
		);
		await tab.locator('[data-terminay-bot-runner] summary').click();
		await expect(tab.locator('[data-terminay-bot-runner]')).toContainText(
			'MCP startup details',
		);
	});

	test('a failed session wakes its bot with a failure investigation that links back, and the profile switch turns it off', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Failure aware'));
		await writeFile(
			path.join(fakeRoot(tempDir), 'mcp-state-denied.json'),
			'true',
		);
		await send(tab, 'hello');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		const rows = tab.locator('[data-terminay-bot-session-row]');
		const investigation = rows.filter({ hasText: 'Investigate failure' });
		await expect(investigation).toHaveCount(1, { timeout: 30_000 });
		await pick(tab, 'Origin', 'failure');
		await expect(rows).toHaveCount(1);
		await investigation.click();
		const failures = tab.locator('[data-terminay-bot-session-failures]');
		await expect(failures).toContainText('Execution failed');
		await expect(failures.locator('.bots-failure')).toHaveCount(1);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('failure-investigation.png'),
		});
		const link = failures.locator('[data-terminay-bot-failure-session]');
		const failedId = await link.getAttribute(
			'data-terminay-bot-failure-session',
		);
		await link.click();
		await expect(
			tab.locator(`[data-terminay-bot-session="${failedId}"]`),
		).toBeVisible();
		await expect(
			tab.locator('[data-terminay-bot-sessions-origin]'),
		).toHaveAttribute('data-value', 'all');

		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		const toggle = tab.locator('[data-terminay-bot-investigate-failures]');
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		// Profile saves as it changes: no Save to press.
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('investigate-failures-off.png'),
		});
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		await expect(toggle).toHaveAttribute('aria-checked', 'false');

		await chat(tab);
		await send(tab, 'again');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		// Two failed chats and the one investigation from the first.
		await expect(
			rows.and(tab.locator('[data-terminay-bot-session-state="failed"]')),
		).toHaveCount(3, {
			timeout: 30_000,
		});
		// An investigation would start straight after the failure; give it time to appear.
		await mainWindow.waitForTimeout(2_000);
		await expect(investigation).toHaveCount(1);
	});

	// @covers terminay-bots: A bot's reasoning level follows its model
	test('Reasoning saves only advertised levels and resets with the model', async ({
		electronApp,
		mainWindow,
	}, testInfo) => {
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Reasoning Bot');
		const choice = tab.getByRole('combobox', { name: 'Reasoning', exact: true });
		await expect(choice).toHaveAttribute('aria-disabled', 'true');
		await expect(tab.getByText('Choose a model to set its reasoning level.')).toBeVisible();
		await pick(tab, 'Model', 'future-claude');
		await expect(choice).not.toHaveAttribute('aria-disabled', 'true');
		await expect(choice).toHaveText('Default');

		const options = mainWindow.getByRole('listbox', { name: 'Reasoning', exact: true });
		await choice.press('ArrowDown');
		await expect(options.getByRole('option')).toHaveCount(3);
		await expect(options.getByRole('option', { name: 'Low', exact: true })).toBeVisible();
		await options.getByRole('option', { name: 'High', exact: true }).click();
		await expect(choice).toHaveText('High');
		const profile = tab.locator('[data-terminay-bot-config-tab="profile"]');
		await profile.click();
		await expect(choice).toHaveCount(0);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(choice).toHaveText('High');

		await setDeviceAppearance(mainWindow, 'dark');
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'dark');
		await atWindowWidth(electronApp, mainWindow, 960, async () => {
			await choice.scrollIntoViewIfNeeded();
			// Sample both controls in one layout, after the pane has resized.
			await expect.poll(() => choice.evaluate((box) => {
				const model = box.closest('.tds-card')?.querySelector('[data-terminay-bot-profile="model"]');
				return Math.abs(box.getBoundingClientRect().width - (model?.getBoundingClientRect().width ?? 0));
			})).toBeLessThan(1);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bot-reasoning-dark.png'),
				animations: 'disabled',
			});
		});
		await setDeviceAppearance(mainWindow, 'light');
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', 'light');
		await atWindowWidth(electronApp, mainWindow, 390, async () => {
			await choice.press('ArrowDown');
			await expect(options).toBeVisible();
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('bot-reasoning-narrow-light.png'),
				animations: 'disabled',
			});
			await mainWindow.keyboard.press('Escape');
			await expect(options).toBeHidden();
		});

		await pick(tab, 'Model', 'haiku');
		await expect(choice).toHaveAttribute('aria-disabled', 'true');
		await expect(tab.getByText('This model does not list supported reasoning levels.')).toBeVisible();
		await pick(tab, 'Model', 'future-claude');
		await expect(choice).not.toHaveAttribute('aria-disabled', 'true');
		await expect(choice).toHaveText('Default');
	});

	// @covers bot-environment: Sign-in shows only the chosen way
	// @covers terminay-bots: Profile and Agent tabs divide a bot's settings
	test('Sign-in shows only the chosen way, and agent settings live on the Agent tab, not Profile', async ({
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		// Signs in with an API key.
		const tab = await createBot(mainWindow, 'Keyed');
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'token',
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('signin-api-key-landing.png'),
		});

		// Issue #806: a bot that uses an API key shows no sign-in token form
		// and no Sign in with Claude controls.
		const apiKey = tab.locator('[data-terminay-bot-token="ANTHROPIC_API_KEY"]');
		const signInToken = tab.locator(
			'[data-terminay-bot-token="CLAUDE_CODE_OAUTH_TOKEN"]',
		);
		const device = tab.locator('[data-terminay-bot-device]');
		await expect(apiKey).toBeVisible();
		await expect(signInToken).toHaveCount(0);
		await expect(device).toHaveCount(0);

		// Profile holds who the bot is; nothing about its agent or sign-in.
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		const profile = tab.locator('[data-terminay-bot-panel="profile"]');
		await expect(profile).toBeVisible();
		await expect(
			profile.locator('[data-terminay-bot-profile="name"]'),
		).toBeVisible();
		for (const selector of [
			'[data-terminay-bot-profile="agent"]',
			'[data-terminay-bot-profile="model"]',
			'[data-terminay-bot-approval]',
			'[data-terminay-bot-signin]',
			'[data-terminay-bot-terminay-mcp]',
			'[data-terminay-bot-other-bots]',
			'[data-terminay-bot-summary]',
		])
			await expect(profile.locator(selector)).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('profile.png'),
		});

		// The Agent tab holds the agent, its sign-in and its access.
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const agent = tab.locator('[data-terminay-bot-panel="agent"]');
		await expect(agent).toBeVisible();
		for (const selector of [
			'[data-terminay-bot-profile="agent"]',
			'[data-terminay-bot-profile="model"]',
			'[data-terminay-bot-approval]',
			'[data-terminay-bot-signin]',
			'[data-terminay-bot-terminay-mcp]',
			'[data-terminay-bot-other-bots]',
		])
			await expect(agent.locator(selector)).toHaveCount(1);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('agent-api-key.png'),
		});

		// Choosing a way that is not ready shows only its form, and the bot
		// keeps signing in with the API key until a token is saved there.
		await pick(agent, 'Signs in with', 'CLAUDE_CODE_OAUTH_TOKEN');
		await expect(signInToken).toBeVisible();
		await expect(apiKey).toHaveCount(0);
		await expect(device).toHaveCount(0);
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin-saved',
			'ANTHROPIC_API_KEY',
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('agent-signin-token.png'),
		});
		await signInToken
			.locator('[data-terminay-bot-token-input="CLAUDE_CODE_OAUTH_TOKEN"]')
			.fill(TOKEN);
		await signInToken.locator('button[type="submit"]').click();
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin-saved',
			'CLAUDE_CODE_OAUTH_TOKEN',
		);

		// Sign in with Claude shows only its own controls.
		await pick(agent, 'Signs in with', 'device');
		await expect(device).toBeVisible();
		await expect(signInToken).toHaveCount(0);
		await expect(apiKey).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('agent-sign-in-with-claude.png'),
		});

		// A saved token is ready, so choosing it switches at once.
		await pick(agent, 'Signs in with', 'ANTHROPIC_API_KEY');
		await expect(apiKey).toBeVisible();
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin-saved',
			'ANTHROPIC_API_KEY',
		);
	});

	test('the bot profile has no maximum turn setting and no Save, and saves as it changes', async ({
		mainWindow,
	}, testInfo) => {
		// Issue #891: Profile saves each setting as it changes.
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'No turn limit');
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		const profile = tab.locator('[data-terminay-bot-panel="profile"]');
		await expect(profile).toBeVisible();
		await expect(profile.getByText(/maximum turn/i)).toHaveCount(0);
		await expect(
			profile.getByRole('button', { name: 'Save', exact: true }),
		).toHaveCount(0);
		await expect(profile.getByText('No unsaved changes')).toHaveCount(0);
		const investigate = tab.locator('[data-terminay-bot-investigate-failures]');
		await investigate.click();
		const description = profile.locator(
			'[data-terminay-bot-profile="description"]',
		);
		await description.fill('Checks the nightly build.');
		await description.press('Tab');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-profile-saves-as-it-changes.png'),
		});
		// Both survive leaving Profile and coming back.
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		await expect(investigate).toHaveAttribute('aria-checked', 'false');
		await expect(description).toHaveValue('Checks the nightly build.');
	});

	test('the profile’s last switch and Delete button keep their own corners on their cards’ edges', async ({
		mainWindow,
	}, testInfo) => {
		// Issue #885: the last switch took the card's corners on one side.
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Corners');
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		const profile = tab.locator('[data-terminay-bot-panel="profile"]');
		await expect(profile).toBeVisible();
		const corners = (control: Locator) =>
			control.evaluate((node) => {
				const style = getComputedStyle(node);
				return {
					top: `${style.borderTopLeftRadius} ${style.borderTopRightRadius}`,
					bottom: `${style.borderBottomLeftRadius} ${style.borderBottomRightRadius}`,
				};
			});
		const remember = profile.locator(
			'.tds-row:has([data-terminay-bot-remember-rules]) > .tds-switch',
		);
		const remove = profile.locator('[data-terminay-bot-delete]');
		await remember.scrollIntoViewIfNeeded();
		// The cards are rounded at this width, so their corners are in play.
		await expect(profile.locator('.tds-card').first()).toHaveCSS(
			'border-top-left-radius',
			'10px',
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-profile-corners.png'),
		});
		const switchCorners = await corners(remember);
		expect
			.soft(
				switchCorners.bottom,
				'Remember rules’ switch keeps its own corners',
			)
			.toBe(switchCorners.top);
		const deleteCorners = await corners(remove);
		expect
			.soft(deleteCorners.bottom, 'Delete keeps its own corners')
			.toBe(deleteCorners.top);
	});

	test('Terminay MCP access is off by default, saves on, and explains when the server has MCP off', async ({
		appHarness,
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Workspace helper');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const toggle = tab.locator('[data-terminay-bot-terminay-mcp]');
		const hint = tab.locator('[data-terminay-bot-terminay-mcp-disabled]');
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await expect(hint).toHaveCount(0);
		await toggle.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('terminay-mcp-access-off.png'),
		});

		// The Agent tab saves as it changes: no Save to press.
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await toggle.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('terminay-mcp-access-on.png'),
		});

		const settingsWindow = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'terminay-mcp',
		});
		await settingsSwitch(
			settingsWindow,
			'Enable Terminay MCP server',
		).uncheck();
		await expect(settingsWindow.locator('.settings-status')).toContainText(
			'Saved',
		);
		await settingsWindow.close();
		await expect(hint).toBeVisible();
		await expect(hint).toContainText('Settings › AI › Terminay MCP');
		await expect(toggle).toBeEnabled();
		await hint.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('terminay-mcp-access-server-off.png'),
		});
	});

	test("Other bots starts at Can't see them and saves each level", async ({
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Bot inspector');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const agent = tab.locator('[data-terminay-bot-panel="agent"]');
		const choice = agent.getByRole('combobox', {
			name: 'Other bots',
			exact: true,
		});
		await expect(choice).toHaveText(/Can't see them/);
		await expect(agent).toContainText(
			"a bot you @mention in another bot's channel can read that one thread",
		);
		await choice.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('other-bots-none.png'),
		});

		await pick(agent, 'Other bots', 'post');
		await expect(choice).toHaveText(/Can read them and post/);
		await expect(agent).toContainText("post in any other bot's channel");
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(choice).toHaveText(/Can read them and post/);
		await choice.click();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('other-bots-choice-open.png'),
		});
		await mainWindow.keyboard.press('Escape');
		await choice.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('other-bots-post.png'),
		});
	});

	// @covers bot-mentions: Picking a bot to mention
	// @covers bot-mentions: Mentions are shown in the message
	// @covers bot-mentions: Mentioned bots run after the host, one at a time
	// @covers bot-mentions: A bot's post in another channel names its author
	test("an @mentioned bot answers in the host's thread after the host", async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await createBot(mainWindow, 'Owl');
		await createBot(mainWindow, 'Night Owl', 'none');
		const tab = await chat(await createBot(mainWindow, 'Quackie'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		// Typing @ opens the picker above the composer; the host is never offered.
		const composer = tab.locator('[data-terminay-bot-composer]');
		await composer.click();
		await composer.pressSequentially('@');
		const picker = tab.locator('[data-terminay-bot-mention-picker]');
		await expect(picker).toBeVisible();
		await expect(
			picker.locator('[data-terminay-bot-mention-option="Quackie"]'),
		).toHaveCount(0);
		// Typing narrows it: names starting with "ow" first.
		await composer.pressSequentially('ow');
		await expect(picker.locator('[role="option"]')).toHaveText([
			'Owl',
			'Night Owl',
		]);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('mention-picker-open.png'),
			animations: 'disabled',
		});
		// Escape closes only the list, and it stays closed for that @.
		await composer.press('Escape');
		await expect(picker).toHaveCount(0);
		await expect(composer).toHaveValue('@ow');
		await composer.pressSequentially('l');
		await expect(picker).toHaveCount(0);
		// Starting again: Down then Up comes back to Owl, and Enter picks it.
		await composer.fill('');
		await composer.pressSequentially('@ow');
		await expect(picker).toBeVisible();
		await composer.press('ArrowDown');
		await composer.press('ArrowUp');
		await composer.press('Enter');
		await expect(picker).toHaveCount(0);
		await expect(composer).toHaveValue('@Owl ');
		// Backspace just after a mention removes it whole.
		await composer.press('Backspace');
		await composer.press('Backspace');
		await expect(composer).toHaveValue('');
		// Tab picks too, and the user keeps writing.
		await composer.pressSequentially('@Ow');
		await composer.press('Tab');
		await composer.pressSequentially(
			'can you tell us how you set up the nightly job',
		);
		await expect(composer).toHaveValue(
			'@Owl can you tell us how you set up the nightly job',
		);
		await expect(tab.locator('.bots-composer__mention')).toHaveText('@Owl');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('mention-composer-inline.png'),
			animations: 'disabled',
		});
		await composer.press('Enter');

		// The message sets the mention apart where it is written, not in a row.
		const userMessage = transcript.locator(':scope > .bots-msg').first();
		const body = userMessage.locator('.bots-msg__body--plain');
		await expect(body.locator('.bots-msg__mention')).toHaveText('@Owl');
		await expect(body).toHaveText(
			'@Owl can you tell us how you set up the nightly job',
		);
		await expect(transcript).toContainText('secret', { timeout: 30_000 });

		// Owl runs once Quackie has ended, and answers in the message's thread.
		// Its reply bar, or its pin while the thread is new to this device.
		const replies = transcript.locator('[data-terminay-bot-thread-replies]');
		await expect(replies).toBeVisible({ timeout: 30_000 });
		await expect(
			userMessage.locator('[data-terminay-bot-waiting]'),
		).toHaveCount(0, { timeout: 30_000 });
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('mention-host-channel.png'),
			animations: 'disabled',
		});
		// The composer is still open from sending; a press held as a hand holds
		// it still opens the thread, though the composer folds (#1091).
		await expect(
			tab.locator('[data-terminay-bot-composer-form]').first(),
		).toHaveAttribute('data-folded', 'false');
		// Owl's reply enables Quackie's closing turn (ADR-0232). The
		// reply bar can be replaced between pointerdown and pointerup if
		// the press starts while that second reply is still arriving.
		await expect(replies).toHaveAttribute('data-terminay-bot-thread-replies', '2', {
			timeout: 30_000,
		});
		await replies.click({ delay: 150 });
		const panel = tab.locator('[data-terminay-bot-thread]');
		await expect(panel).toBeVisible();
		await expect(
			tab.locator('[data-terminay-bot-composer-form]').first(),
		).toHaveAttribute('data-folded', 'true');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('held-press-opens-thread.png'),
			animations: 'disabled',
		});
		const guest = panel.locator('[data-terminay-bot-guest]');
		await expect(guest).toHaveCount(1);
		await expect(guest).toContainText('Owl');
		await expect(guest).toContainText('Answer from the mentioned bot');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('mention-guest-reply-thread.png'),
			animations: 'disabled',
		});
	});

	// @covers bot-message-log: Bot messages can reference terminal tabs
	// @covers bot-message-log: A terminal reference follows its tab
	// @covers bot-message-log: Opening a terminal reference focuses its exact tab
	test('terminal links in bot chat and replies open the exact tab across projects (#1886)', async ({
		mainWindow,
		electronApp,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const prepareProject = async (name: string) => {
			const folder = path.join(tempDir, name);
			await mkdir(folder);
			await createStartedProject(mainWindow, { folder });
			const sessionId = await activeTerminalSessionId(mainWindow);
			await openTerminalEditWindow(mainWindow);
			const form = mainWindow.getByRole('form', { name: 'Edit terminal tab' });
			await form.getByLabel('Name', { exact: true }).fill('Build');
			await submitEditWindow(mainWindow);
			return sessionId;
		};
		const apiSession = await prepareProject('api-build');
		const webSession = await prepareProject('web-build');
		expect(apiSession).not.toBe(webSession);
		const tab = await withoutRememberRules(await createBot(mainWindow, 'Build bot'));
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const access = tab.locator('[data-terminay-bot-terminay-mcp]');
		await access.click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(access).toHaveAttribute('aria-checked', 'true');
		await chat(tab);
		await send(tab, 'Show the web-build and api-build terminals.');

		const thread = tab.locator('[data-terminay-bot-thread]');
		const main = tab.locator('[data-terminay-bot-transcript]').first();
		const web = main.getByRole('button', { name: 'Open terminal Build in web-build', exact: true });
		const api = thread.getByRole('button', { name: 'Open terminal Build in api-build', exact: true });
		const unavailable = thread.locator('[data-message-terminal="unavailable"]');
		const replyBar = main.locator('[data-terminay-bot-thread-replies]');
		await expect(web).toBeVisible({ timeout: 20_000 }).catch(async (error) => {
			const trace = await readFile(path.join(fakeRoot(tempDir), 'terminay-actions.log'), 'utf8').catch(() => '');
			throw new Error(`Terminal link did not render. Listing trace: ${trace}`, { cause: error });
		});
		await expect(replyBar).toHaveAttribute('data-terminay-bot-thread-replies', '1', { timeout: 30_000 });

		const openThread = async () => {
			if (!(await thread.isVisible())) await replyBar.click();
			await expect(api).toBeVisible();
			await expect(unavailable).toHaveText('Terminal unavailable');
			await expect(unavailable).not.toHaveAttribute('tabindex');
		};
		const home = mainWindow.locator('[data-terminay-home-control="true"]');
		const webName = await web.getAttribute('aria-label');
		await openThread();
		expect(await api.getAttribute('aria-label')).not.toBe(webName);
		const expectFill = async (row: Locator) => {
			await expect.poll(() => row.evaluate((element) => {
				const parent = element.parentElement!;
				return Math.abs(element.getBoundingClientRect().width - parent.getBoundingClientRect().width);
			})).toBeLessThanOrEqual(1);
		};

		// Keyboard opens the exact API tab, then a command there changes only
		// its own link. Returning to Chat keeps the posted message in place.
		await api.press('Enter');
		await expect(terminalPanelForSession(mainWindow, apiSession)).toBeVisible();
		await expect(terminalPanelForSession(mainWindow, apiSession).locator('.xterm-helper-textarea')).toBeFocused();
		await submitTerminalCommand(mainWindow, 'for i in $(seq 1 75); do printf "Building API…\n"; sleep 1; done');
		await home.press('Enter');
		await openThread();
		await expect(api.locator('[data-agent-state="working"]')).toBeVisible();
		await expect(web.locator('[data-agent-state="working"]')).toHaveCount(0);
		await expectFill(api);
		await expectFill(unavailable);
		await atWindowWidth(electronApp, mainWindow, 960, async () => {
			for (const scheme of ['light', 'dark'] as const) {
				await setDeviceAppearance(mainWindow, scheme);
				await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
				await reviewShot(mainWindow, { path: testInfo.outputPath(`terminal-links-${scheme}-960.png`), animations: 'disabled' });
			}
		});

		// Pointer activation anywhere on the main card shows the other tab.
		await web.click({ position: { x: 4, y: 5 } });
		await expect(terminalPanelForSession(mainWindow, webSession)).toBeVisible();
		await home.press('Enter');
		await openThread();
		await atWindowWidth(electronApp, mainWindow, 390, async () => {
			const touch = await mainWindow.context().newCDPSession(mainWindow);
			try {
				await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
				await expect.poll(() => mainWindow.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
				await expectFill(api);
				await expectFill(unavailable);
				for (const scheme of ['light', 'dark'] as const) {
					await setDeviceAppearance(mainWindow, scheme);
					await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
					await reviewShot(mainWindow, { path: testInfo.outputPath(`terminal-links-${scheme}-390.png`), animations: 'disabled' });
				}
				const box = await api.boundingBox();
				if (box === null) throw new Error('The terminal link has no touch target');
				await touch.send('Input.dispatchTouchEvent', {
					type: 'touchStart',
					touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
				});
				await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
				await expect(terminalPanelForSession(mainWindow, apiSession)).toBeVisible();
			} finally {
				await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
				await touch.detach();
			}
		});

		await openTerminalEditWindow(mainWindow);
		const name = 'Build API packages and verify all generated artifacts before publishing';
		const edit = mainWindow.getByRole('form', { name: 'Edit terminal tab' });
		await edit.getByLabel('Name', { exact: true }).fill(name);
		await edit.getByLabel('Tab icon').fill('⚙');
		await settingsSwitch(edit, 'Track activity').click();
		await submitEditWindow(mainWindow);
		await home.press('Enter');
		if (!(await thread.isVisible())) await replyBar.click();
		const updated = thread.getByRole('button', { name: `Open terminal ${name} in api-build` });
		await expect(updated).toContainText('⚙');
		await expect(updated.locator('.agent-status-indicator')).toHaveCount(0);
		await atWindowWidth(electronApp, mainWindow, 390, async () => {
			await expectFill(updated);
			await expect(updated.locator('.message-terminal__title')).toHaveText(name);
			await expect.poll(() => updated.locator('.message-terminal__title').evaluate(
				(element) => element.scrollWidth > element.clientWidth,
			)).toBe(true);
		});
	});

	// @covers bot-workflows: Pointing at a shown workflow keeps it readable
	test('a shown workflow stays drawn while the pointer is on it, and opens from anywhere on it (#1421)', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Pointer'));
		await send(tab, 'show-workflow please');
		const card = tab.locator('[data-terminay-bot-transcript] [data-workflow-embed]').first();
		await expect(card).toContainText('Ship the hover fix', { timeout: 60_000 });
		await expect(tab.locator('[data-terminay-bot-transcript]').first()).toContainText('That is all.');

		const parts = ['.workflow-embed__title', '.workflow-embed__map', '.workflow-strip-now'];
		/** Pixels of each part that are not its top left one, 0 when nothing is drawn, all in one frame. */
		const ink = async (name: string) => {
			const boxes = await Promise.all(parts.map((part) => card.locator(part).first().boundingBox()));
			const png = await mainWindow.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled', scale: 'css' });
			return mainWindow.evaluate(async ({ bytes, boxes }) => {
				const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
				const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
				if (context === null) throw new Error('no canvas');
				context.drawImage(image, 0, 0);
				return boxes.map((box) => {
					if (box === null) return 0;
					const { data } = context.getImageData(Math.ceil(box.x), Math.ceil(box.y), Math.floor(box.width), Math.floor(box.height));
					let drawn = 0;
					for (let at = 0; at < data.length; at += 4)
						if ([0, 1, 2].some((each) => Math.abs((data[at + each] ?? 0) - (data[each] ?? 0)) > 24)) drawn += 1;
					return drawn;
				});
			}, { bytes: [...png], boxes });
		};
		const fill = () => card.locator('.workflow-embed__face').evaluate((node) => getComputedStyle(node).backgroundColor);
		await mainWindow.mouse.move(2, 2);
		const restFill = await fill();
		const rest = await ink('workflow-rest');
		for (const count of rest) expect(count).toBeGreaterThan(0);
		const restBox = await card.boundingBox();

		await card.locator('.workflow-embed__title').hover();
		await mainWindow.waitForTimeout(200);
		const pointed = await ink('workflow-hover');
		for (const [index, part] of parts.entries())
			expect(pointed[index], `${part} is still drawn`).toBeGreaterThan((rest[index] ?? 0) * 0.7);
		expect(await fill(), 'it answers the pointer').not.toBe(restFill);
		// The app's fill for a hovered button would be a strip behind the title.
		await expect(card.locator('.workflow-embed__toggle')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		expect(await card.boundingBox()).toEqual(restBox);

		const map = await card.locator('.workflow-embed__map').boundingBox();
		if (map === null) throw new Error('the dots are not drawn');
		await mainWindow.mouse.click(map.x + map.width / 2, map.y + map.height / 2);
		await expect(card.locator('.workflow-embed__steps > li')).toHaveCount(3);
	});

	// @covers bot-workflows: A bot's Workflows page
	// @covers terminay-bots: Bot settings tab
	test("Workflows in Shortcuts opens that bot's workflows, in the settings tab already open (#1429)", async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(240_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const front = () => frontHomeTab(mainWindow);
		const shortcut = () =>
			front().locator('[data-terminay-bot-rail-shortcut="workflows"]');
		const entry = () =>
			front().locator('[data-terminay-bot-config-tab="workflows"]');
		const card = () =>
			front().locator('[data-terminay-bot-panel="workflows"] [data-terminay-bot-workflow]');
		/** One picture in each appearance, once its fade is over. */
		const shots = async (name: string) => {
			for (const scheme of ['light', 'dark'] as const) {
				await setDeviceAppearance(mainWindow, scheme);
				await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
				await reviewShot(mainWindow, {
					path: testInfo.outputPath(`${name}-${scheme}.png`),
					animations: 'disabled',
				});
			}
		};

		const tab = await chat(await createBot(mainWindow, 'Worker'));
		await send(tab, 'show-workflow please');
		await expect(shortcut()).toHaveText(/^Workflows\s*1$/, { timeout: 60_000 });

		// Another bot is offered its own page, with no count and none of Worker's.
		await chat(await createBot(mainWindow, 'Idle'));
		await expect(shortcut()).toHaveText('Workflows');
		await shortcut().locator('.tds-row-press').click();
		await expect(front().getByText(/No workflows yet\./)).toBeVisible();
		await expect(card()).toHaveCount(0);

		await mainWindow
			.locator('[data-terminay-home-sidebar-bot]', { hasText: 'Worker' })
			.click();
		await expect(front().locator('[data-terminay-bot-name]')).toHaveText('Worker');
		await settings(tab);
		await front().locator('[data-terminay-bot-config-tab="triggers"]').click();
		const settingsTab = await frontHomeTabId(mainWindow);
		await chat(tab);
		await shortcut().scrollIntoViewIfNeeded();
		await shots('shortcuts-wide');

		await shortcut().locator('.tds-row-press').click();
		await expect(entry()).toHaveAttribute('aria-selected', 'true');
		expect(await frontHomeTabId(mainWindow), 'the open settings tab came forward').toBe(settingsTab);
		await expect(card()).toHaveCount(1);
		await expect(card()).toContainText('Ship the hover fix');
		await shots('workflows-wide');

		// Under 600px Chat has no rail: Bot settings' places lead there.
		await atWindowWidth(electronApp, mainWindow, 390, async () => {
			await expect(card()).toBeVisible();
			await shots('workflows-narrow');
			await chat(front());
			await expect(shortcut()).toBeHidden();
			await botMenu(front(), 'settings');
			await expect(entry()).toBeVisible();
			await shots('places-narrow');
			await entry().click();
			await expect(card()).toContainText('Ship the hover fix');
		});
	});

	// @covers bot-message-log: Actions are recorded in the execution's thread
	// @covers bot-message-log: Action links
	// @covers bot-message-log: Action rows in Chat
	test("a bot's Terminay actions show as compact rows in the thread of the message it answers, fold repeats, explain failures, and link to what they touched", async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Builder');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const toggle = tab.locator('[data-terminay-bot-terminay-mcp]');
		await toggle.click();
		// Saved once the tab shows the server's value after coming back.
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');

		await chat(tab);
		await send(tab, 'set up terminay-actions');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		await expect(transcript).toContainText('secret', { timeout: 60_000 });
		const trace = path.join(fakeRoot(tempDir), 'terminay-actions.log');
		// A failed poll prints the trace of what the agent's calls returned.
		// The streamed text shows before the agent acts; its posted reply after.
		await expect(transcript.locator('.bots-msg')).toHaveCount(2, {
			timeout: 60_000,
		});
		await expect
			.poll(async () =>
				existsSync(trace) ? await readFile(trace, 'utf8') : '(no trace)',
			)
			.toContain('"id":6');
		console.log(`terminay-actions trace:\n${await readFile(trace, 'utf8')}`);
		// The execution answers the user's message, so its actions are in that
		// message's thread and the main stream shows only the two messages.
		const request = transcript.locator(':scope > .bots-msg--user').first();
		await expect(async () => {
			expect(
				await tab
					.locator(
						'[data-terminay-bot-action], [data-terminay-bot-thread-actions]',
					)
					.count(),
			).toBeGreaterThan(0);
		}).toPass({ timeout: 15_000 });
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-actions-top-level.png'),
		});
		await request.hover();
		await request.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		await expect(panel.locator('.bots-thread__root')).toContainText(
			'set up terminay-actions',
		);
		await expect(panel.getByText('Loading replies…')).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-actions-thread.png'),
			// Not halfway through the panel's opening.
			animations: 'disabled',
		});
		await expect(
			transcript.locator('[data-terminay-bot-action]'),
		).toHaveCount(0);
		await expect(
			request.locator('[data-terminay-bot-thread-actions="5"]'),
		).toContainText('5 actions');
		const actions = panel.locator('[data-terminay-bot-action]');
		const row = (tool: string) =>
			panel.locator(`[data-terminay-bot-action="${tool}"]`);
		// One run of four actions (the repeated keystrokes fold into one counted
		// row) shows its latest three until the earlier one is asked for.
		await expect(actions).toHaveCount(3, { timeout: 15_000 });
		const more = panel.locator('.bots-actions__more');
		await expect(more).toHaveText('Show 1 earlier action');
		await expect(row('open_terminal')).toContainText('Opened a terminal');
		await expect(
			row('write_terminal').locator('[data-terminay-bot-action-count]'),
		).toHaveText('×2');
		await expect(row('close_terminal')).toHaveAttribute(
			'data-terminay-bot-action-outcome',
			'failed',
		);
		await expect(row('close_terminal')).toContainText("Couldn't close");
		await expect(
			row('close_terminal').locator('.bots-action__open'),
		).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-terminay-actions.png'),
		});
		await more.click();
		await expect(actions).toHaveCount(4);
		await expect(more).toHaveCount(0);
		await expect(row('create_project')).toContainText(
			'Created the project “fixture-api”',
		);
		// Actions are not posts: only the request and the reply are messages,
		// and no unread divider opens for them.
		await expect(transcript.locator('.bots-msg')).toHaveCount(2);
		await expect(tab.locator('[data-terminay-bot-unread]')).toHaveCount(0);
		await expect(
			row('create_project').getByRole('button', {
				name: /Created the project “fixture-api”/,
			}),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-terminay-actions-expanded.png'),
		});
		await row('close_terminal').hover();
		await reviewShot(row('close_terminal'), {
			path: testInfo.outputPath('bot-chat-terminay-action-failed-row.png'),
		});

		// Hide tool calls takes the rows out of Chat; Show tool calls brings them back.
		await botMenu(tab, 'tool-calls');
		await expect(actions).toHaveCount(0);
		await expect(transcript.locator('.bots-msg')).toHaveCount(2);
		await tab.locator('[data-terminay-bot-menu]').click();
		await expect(
			mainWindow.locator('[data-terminay-bot-menu-item="tool-calls"]'),
		).toContainText('Show tool calls');
		await mainWindow.keyboard.press('Escape');
		await botMenu(tab, 'tool-calls');
		await expect(actions).toHaveCount(4);

		// Activating a row reveals what it touched: the terminal the bot opened.
		await row('open_terminal').locator('.bots-action__open').click();
		await expect(
			mainWindow.getByText('build', { exact: true }).first(),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-chat-terminay-action-opened.png'),
		});
	});

	// @covers bot-message-log: Action rows in Chat
	// @covers bot-message-log: Narrow Chat gives its width to the words
	test('narrow Chat puts the avatar on the header line, uses the full width, and folds a message’s actions into one row inside it; wide Chat keeps the column', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Spacer');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		const toggle = tab.locator('[data-terminay-bot-terminay-mcp]');
		await toggle.click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');

		// A message, then a run of a trigger without a thread: its actions stay
		// top-level, right under that message once the bot's answer is deleted.
		await chat(tab);
		await send(tab, 'hello');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const messages = transcript.locator(':scope > .bots-msg');
		await expect(messages).toHaveCount(2, { timeout: 60_000 });
		await messages
			.nth(1)
			.locator('[data-terminay-message-key]')
			.click({ button: 'right' });
		await mainWindow
			.getByRole('menuitem', { name: 'Delete message', exact: true })
			.click();
		await expect(messages).toHaveCount(1);
		const trigger = await newTrigger(tab, 'Act', 'set up terminay-actions');
		await trigger.locator('[data-terminay-bot-trigger-run]').click();
		await chat(tab);
		await expect(messages).toHaveCount(2, { timeout: 60_000 });
		const group = transcript.locator(':scope > .bots-actions');
		await expect(group).toHaveAttribute('data-terminay-bot-actions', '4', {
			timeout: 30_000,
		});
		const userMessage = transcript.locator(':scope > .bots-msg--user').first();
		await userMessage.hover();
		await userMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		const panelComposer = panel.locator('[data-terminay-bot-composer]');
		await panelComposer.click();
		await panelComposer.fill('Is it set up?');
		await panelComposer.press('Enter');
		await expect(
			panel.locator('[data-terminay-bot-thread-count]'),
		).toHaveAttribute('data-terminay-bot-thread-count', '2', {
			timeout: 30_000,
		});
		await panelComposer.press('Escape');
		await expect(panel).toHaveCount(0);
		const bar = userMessage.locator('[data-terminay-bot-thread-replies]');
		await expect(bar).toBeVisible();
		const summary = group.locator('[data-terminay-bot-actions-summary]');
		const list = group.locator('.bots-actions__list');
		const rows = group.locator('[data-terminay-bot-action]');

		/** Every box the checks need, read in one pass after layout settles. */
		const measure = () =>
			transcript.evaluate((tx) => {
				const box = (el: Element | null | undefined) => {
					if (!el) return null;
					const r = el.getBoundingClientRect();
					if (r.width === 0 && r.height === 0) return null;
					return { x: r.x, y: r.y, w: r.width, h: r.height };
				};
				const textLeft = (el: Element | null) => {
					if (!el) return null;
					const range = document.createRange();
					range.selectNodeContents(el);
					return range.getBoundingClientRect().left;
				};
				const row = tx.querySelector(':scope > .bots-msg--user');
				const group = tx.querySelector(':scope > .bots-actions');
				const style = (el: Element | null) =>
					el ? getComputedStyle(el) : null;
				return {
					chatGap: Number.parseFloat(getComputedStyle(tx).rowGap),
					row: box(row),
					rowBackground: style(row)?.backgroundColor ?? null,
					rowPadding: `${style(row)?.paddingTop} ${style(row)?.paddingBottom}`,
					avatar: box(row?.querySelector(':scope > .bots-msg__you')),
					head: box(row?.querySelector('.bots-msg__head')),
					name: box(row?.querySelector('.bots-msg__who')),
					body: textLeft(row?.querySelector('.bots-msg__body--plain') ?? null),
					pill: box(row?.querySelector('[data-terminay-bot-thread-replies]')),
					group: box(group),
					groupBackground: style(group)?.backgroundColor ?? null,
					groupPadding: `${style(group)?.paddingTop} ${style(group)?.paddingBottom}`,
					summary: box(group?.querySelector('.bots-actions__summary')),
					summaryIcon: box(
						group?.querySelector('.bots-actions__summary .bots-action__icon'),
					),
					more: textLeft(group?.querySelector('.bots-actions__more') ?? null),
					icons: [
						...(group?.querySelectorAll('.bots-actions__list .bots-action__icon') ??
							[]),
					]
						.map((el) => box(el))
						.filter((b) => b !== null)
						.map((b) => b.x),
					next: box(group?.nextElementSibling),
				};
			});
		const capture = async (label: string) => {
			await group.scrollIntoViewIfNeeded();
			const found = await measure();
			console.log(`${label} chat layout: ${JSON.stringify(found)}`);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`bot-chat-action-rows-${label}.png`),
				animations: 'disabled',
			});
			return found;
		};
		const near = (a: number | null | undefined, b: number, slack = 1) =>
			expect(Math.abs((a ?? Number.NaN) - b)).toBeLessThanOrEqual(slack);
		/** The group wears its message's tint and fill, once fades settle. */
		const sharesTint = () =>
			expect
				.poll(() =>
					transcript.evaluate((tx) => {
						const row = tx.querySelector(':scope > .bots-msg--user');
						const group = tx.querySelector(':scope > .bots-actions');
						return (
							!!row &&
							!!group &&
							getComputedStyle(row).backgroundColor ===
								getComputedStyle(group).backgroundColor
						);
					}),
				)
				.toBe(true);

		// Phone width: the words take the width, and the actions fold inside
		// the message they came from.
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		const sidebar = mainWindow.locator('[data-compact-sidebar-toggle="true"]');
		if (
			(await sidebar.count()) > 0 &&
			(await sidebar.getAttribute('aria-pressed')) === 'true'
		) {
			await sidebar.click();
			await expect(sidebar).toHaveAttribute('aria-pressed', 'false');
		}
		const phone = await capture('390');
		const row = phone.row!;
		// The text starts on the row's 16px edge, not past an avatar column.
		expect((phone.body ?? Number.POSITIVE_INFINITY) - row.x).toBeLessThanOrEqual(
			16,
		);
		// The avatar is a small mark on the header line, before the name.
		expect(phone.avatar!.w).toBeLessThanOrEqual(20);
		expect(phone.avatar!.y).toBeGreaterThanOrEqual(phone.head!.y - 1);
		expect(phone.avatar!.y + phone.avatar!.h).toBeLessThanOrEqual(
			phone.head!.y + phone.head!.h + 1,
		);
		expect(phone.name!.x).toBeGreaterThanOrEqual(
			phone.avatar!.x + phone.avatar!.w,
		);
		// Collapsed by default: one summary row naming the count, the latest
		// action and the failure; the list is folded away.
		await expect(summary).toBeVisible();
		await expect(summary).toHaveAttribute('aria-expanded', 'false');
		await expect(summary).toContainText('4 actions');
		await expect(summary).toContainText("Couldn't close a terminal");
		await expect(
			summary.locator('[data-terminay-bot-actions-failed]'),
		).toHaveText('1 failed');
		await expect(list).toBeHidden();
		expect(phone.icons).toHaveLength(0);
		// Inside the message's block: flush under it, edge to edge, same tint.
		near(phone.group!.y, row.y + row.h);
		near(phone.group!.x, row.x);
		near(phone.group!.w, row.w);
		await sharesTint();
		expect((phone.summaryIcon?.x ?? Number.POSITIVE_INFINITY) - row.x).toBeLessThanOrEqual(16);
		// A keyboard ring on the message goes round its group too.
		const ring = await transcript.evaluate((tx) => {
			const row = tx.querySelector(':scope > .bots-msg--user');
			const group = tx.querySelector(':scope > .bots-actions');
			return {
				ringed: !!row?.matches(
					':focus-visible, :has([data-terminay-message-key]:focus-visible)',
				),
				group: group ? getComputedStyle(group).boxShadow : '',
			};
		});
		if (ring.ringed) expect(ring.group).not.toBe('none');
		// Nothing overlaps: thread bar, then summary, then the next message.
		expect(phone.summary!.y).toBeGreaterThanOrEqual(
			phone.pill!.y + phone.pill!.h,
		);
		expect(phone.next!.y).toBeGreaterThanOrEqual(
			phone.group!.y + phone.group!.h,
		);

		// Desktop width keeps the avatar column: rows on the message text, the
		// group a row of its own spaced like a message.
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expect(summary).toBeHidden();
		await expect(rows).toHaveCount(3);
		const desktop = await capture('1280');
		const checkDesktop = (found: typeof desktop) => {
			if (found.more !== null) near(found.more, found.body!);
			for (const left of found.icons) near(left, found.body!);
			near(found.group!.y - (found.row!.y + found.row!.h), found.chatGap);
			near(found.next!.y - (found.group!.y + found.group!.h), found.chatGap);
			expect(found.groupPadding).toBe(found.rowPadding);
		};
		expect(desktop.body! - desktop.row!.x).toBeGreaterThan(16);
		checkDesktop(desktop);
		await group.locator('.bots-actions__more').click();
		await expect(rows).toHaveCount(4);
		checkDesktop(await capture('1280-expanded'));

		// Back on a phone, tapping the summary opens every row in place, each
		// starting on the same edge as the text.
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		await expect(list).toBeHidden();
		await summary.click();
		await expect(summary).toHaveAttribute('aria-expanded', 'true');
		await expect(list).toBeVisible();
		await expect(rows).toHaveCount(4);
		const opened = await capture('390-expanded');
		expect(opened.icons).toHaveLength(4);
		for (const left of opened.icons) near(left, opened.body!);
		near(opened.group!.y, opened.row!.y + opened.row!.h);
		await sharesTint();
		expect(opened.next!.y).toBeGreaterThanOrEqual(
			opened.group!.y + opened.group!.h,
		);
		await summary.click();
		await expect(list).toBeHidden();
	});

	// @covers terminay-bots: Remembering rules
	test('Remember rules records a standing rule as a Remembered row, keeps it in the memory index, and lists its sessions only under Remember', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(240_000);
		// The fake agent answers a remember prompt with what follows
		// `remember: ` in the new message, and NONE otherwise.
		const line = '- When asked to watch a pull request: create a bot trigger.';
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Keeper');

		// A Claude Code bot remembers rules unless its profile turns it off.
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		const toggle = tab.locator('[data-terminay-bot-remember-rules]');
		await expect(toggle).toHaveAttribute(
			'data-terminay-bot-remember-rules',
			'true',
		);
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expect(toggle).toBeEnabled();
		await expect(toggle).not.toHaveAccessibleDescription(/Unavailable/);
		await toggle.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('remember-rules-profile.png'),
		});

		const transcript = tab.locator('[data-terminay-bot-transcript]');
		const remembered = transcript.locator(
			'[data-terminay-bot-action="remember"]',
		);
		const sessionRows = tab.locator('[data-terminay-bot-session-row]');
		const openSessions = async () => {
			await settings(tab);
			await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		};

		// A message with no standing rule: its remember pass answers NONE and
		// records nothing.
		await chat(tab);
		await send(tab, 'hello');
		await expect(transcript).toContainText('secret', { timeout: 60_000 });
		await openSessions();
		await pick(tab, 'Origin', 'remember');
		await expect(sessionRows).toHaveCount(1, { timeout: 60_000 });
		await expect(sessionRows.first()).toHaveAttribute(
			'data-terminay-bot-session-state',
			'completed',
			{ timeout: 60_000 },
		);
		await expect(
			tab.locator('[data-terminay-bot-session-remember]'),
		).toHaveAttribute('data-terminay-bot-session-remember', 'nothing');
		await chat(tab);
		await expect(remembered).toHaveCount(0);

		// A standing rule is recorded once, as a Remembered row in Chat.
		await send(tab, `Always use a trigger to watch PRs. remember: ${line}`);
		await expect(remembered).toHaveCount(1, { timeout: 60_000 });
		await expect(remembered).toContainText(`Remembered: ${line}`);
		await expect(remembered).toHaveAttribute(
			'data-terminay-bot-action-outcome',
			'done',
		);
		await remembered.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('remember-remembered-row.png'),
		});

		// Activating the row selects the index, which holds the line.
		await remembered.locator('.bots-action__open').click();
		await expect(
			tab.locator(
				'[data-terminay-bot-config-tab="memories"][aria-selected="true"]',
			),
		).toBeVisible();
		const indexRow = tab.locator('[data-terminay-bot-memory-index]');
		await expect(indexRow).toHaveAttribute(
			'data-terminay-bot-memory-index',
			'true',
		);
		await expect(indexRow).toHaveAttribute('data-selected', '');
		await expect(
			indexRow.locator('[data-terminay-bot-memory-index-size]'),
		).toHaveText(/^1 line ·/);
		const editor = tab.locator('[data-terminay-bot-memory-editor="MEMORY.md"]');
		const text = editor.locator('[data-terminay-bot-memory-text]');
		await expect(text).toHaveValue(new RegExp(`^${escapeRegExp(line)}$`, 'm'));
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('remember-memory-index.png'),
		});

		// Editing the line out of the index leaves the Remembered row.
		const kept = (await text.inputValue())
			.split('\n')
			.filter((l) => l !== line)
			.join('\n');
		await text.fill(kept);
		await editor.locator('[data-terminay-bot-memory-save]').click();
		await expect(
			editor.locator('[data-terminay-bot-memory-save]'),
		).toBeDisabled();
		await expect(text).not.toHaveValue(
			new RegExp(`^${escapeRegExp(line)}$`, 'm'),
		);
		await chat(tab);
		await expect(remembered).toHaveCount(1);
		await expect(remembered).toContainText(`Remembered: ${line}`);

		// Remember sessions are listed only under the Remember filter, each
		// saying what it recorded.
		await openSessions();
		await pick(tab, 'Origin', 'all');
		await expect(sessionRows.first()).toBeVisible();
		await expect(sessionRows.filter({ hasText: 'Remember rules' })).toHaveCount(
			0,
		);
		await pick(tab, 'Origin', 'remember');
		await expect(sessionRows).toHaveCount(2, { timeout: 30_000 });
		await expect(sessionRows.filter({ hasText: 'Remember rules' })).toHaveCount(
			2,
		);
		await sessionRows.first().click();
		const recorded = tab.locator(
			'[data-terminay-bot-session-remember="recorded"]',
		);
		await expect(
			recorded.locator('[data-terminay-bot-session-remember-line]'),
		).toHaveText(line);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('remember-session.png'),
		});
		await sessionRows.nth(1).click();
		await expect(
			tab.locator('[data-terminay-bot-session-remember]'),
		).toHaveAttribute('data-terminay-bot-session-remember', 'nothing');

		// An index past 200 lines warns that sessions see only its start.
		await tab.locator('[data-terminay-bot-config-tab="memories"]').click();
		await indexRow.click();
		await expect(text).toBeVisible();
		await text.fill(
			Array.from(
				{ length: 201 },
				(_, n) => `- When step ${n + 1} runs: note it.`,
			).join('\n') + '\n',
		);
		await editor.locator('[data-terminay-bot-memory-save]').click();
		await expect(indexRow).toHaveAttribute(
			'data-terminay-bot-memory-index',
			'over-limit',
		);
		await expect(
			indexRow.locator('[data-terminay-bot-memory-index-size]'),
		).toHaveText(/^201 lines ·/);
		await expect(
			indexRow.locator('[data-terminay-bot-memory-index-warning]'),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('remember-memory-index-over-limit.png'),
		});
	});

	// @covers terminay-bots: Deleting a memory offers Undo
	test('deleting a memory offers Undo, and its file goes only when the toast has gone', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Scribe');
		await tab.locator('[data-terminay-bot-config-tab="memories"]').click();
		const panel = tab.locator('[data-terminay-bot-panel="memories"]');
		await panel.locator('[data-terminay-bot-memory-new]').click();
		const draft = panel.locator('[data-terminay-bot-memory-editor="new"]');
		await draft
			.locator('[data-terminay-bot-memory-title]')
			.fill('Deploy notes');
		await draft
			.locator('[data-terminay-bot-memory-text]')
			.fill('Deploy on Fridays.\n');
		await draft.locator('[data-terminay-bot-memory-save]').click();
		const row = panel.locator('[data-terminay-bot-memory]', {
			hasText: 'Deploy notes',
		});
		await expect(row).toBeVisible();

		// Nothing is asked: the memory leaves the list and the toast offers Undo.
		await row.click();
		await panel.getByRole('button', { name: 'Delete', exact: true }).click();
		const toast = mainWindow.locator('.tds-toast');
		await expect(toast).toContainText('Deploy notes deleted.');
		await expect(row).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('memory-delete-undo.png'),
		});
		// While Undo is offered the file is still there, so its name is taken.
		await panel.locator('[data-terminay-bot-memory-new]').click();
		const again = panel.locator('[data-terminay-bot-memory-editor="new"]');
		await again
			.locator('[data-terminay-bot-memory-title]')
			.fill('Deploy notes');
		await again.locator('[data-terminay-bot-memory-save]').click();
		await expect(again).toContainText(
			'deploy-notes.md already exists and was not changed.',
		);
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect(toast).toHaveCount(0);
		await expect(row).toBeVisible();

		// Deleted again and the toast closed, the file is gone for good.
		await row.click();
		await panel.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(row).toHaveCount(0);
		await toast.getByRole('button', { name: 'Close' }).click();
		await expect(toast).toHaveCount(0);
		await panel.getByRole('searchbox').fill('Deploy');
		await expect(panel.getByText('No memories match.')).toBeVisible();
	});

	// @covers terminay-bots: A taken memory name is reported on the Title field
	test('creating a memory whose title matches an existing one refuses and keeps the existing memory', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Archivist');
		await tab.locator('[data-terminay-bot-config-tab="memories"]').click();
		const panel = tab.locator('[data-terminay-bot-panel="memories"]');
		const create = async (body: string) => {
			await panel.locator('[data-terminay-bot-memory-new]').click();
			const draft = panel.locator('[data-terminay-bot-memory-editor="new"]');
			await draft
				.locator('[data-terminay-bot-memory-title]')
				.fill('Deploy notes');
			await draft.locator('[data-terminay-bot-memory-text]').fill(body);
			await draft.locator('[data-terminay-bot-memory-save]').click();
			return draft;
		};
		// No final line break: a create carries any text, not only whole lines.
		await create('Deploy on Fridays.');
		const row = panel.locator('[data-terminay-bot-memory="deploy-notes.md"]');
		await expect(row).toBeVisible();

		// The same title again slugs to the same file: Create refuses it on the
		// Title field and the draft stays open with what was typed.
		const draft = await create('Never deploy.\n');
		const title = draft.locator('[data-terminay-bot-memory-title]');
		await expect
			.soft(draft)
			.toContainText(
				'deploy-notes.md already exists and was not changed. Choose another title.',
			);
		await expect.soft(title).toBeFocused();
		await expect
			.soft(draft.locator('[data-terminay-bot-memory-text]'))
			.toHaveValue('Never deploy.\n');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('memory-create-duplicate-refused.png'),
		});

		// The existing memory still holds what it held.
		await row.click();
		await expect(
			panel
				.locator('[data-terminay-bot-memory-editor="deploy-notes.md"]')
				.locator('[data-terminay-bot-memory-text]'),
		).toHaveValue('# Deploy notes\n\nDeploy on Fridays.');
		await expect(row).toHaveCount(1);

		// Another title creates a second memory beside it.
		const again = await create('Never deploy.\n');
		await again
			.locator('[data-terminay-bot-memory-title]')
			.fill('Deploy checklist');
		await expect(again).not.toContainText('already exists');
		await again.locator('[data-terminay-bot-memory-save]').click();
		await expect(
			panel.locator('[data-terminay-bot-memory="deploy-checklist.md"]'),
		).toBeVisible();
		await row.click();
		await expect(
			panel
				.locator('[data-terminay-bot-memory-editor="deploy-notes.md"]')
				.locator('[data-terminay-bot-memory-text]'),
		).toHaveValue('# Deploy notes\n\nDeploy on Fridays.');
	});

	test('Stop ends a held turn, whether the agent honours the cancel or not', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Kite'));

		for (const prompt of ['hold', 'hold ignore-cancel']) {
			await send(tab, prompt);
			const stop = tab.locator('[data-terminay-bot-stop]');
			await expect(stop).toBeVisible({ timeout: 30_000 });
			await stop.click();
			await expect(stop).toHaveCount(0, { timeout: 30_000 });
			await expect(
				tab.locator('[data-terminay-bot-sess-state]').first(),
			).toContainText('Stopped');
		}
		// No session process is left behind in the fake engine.
		await expect
			.poll(async () =>
				(await readdir(fakeRoot(tempDir))).filter((n) => n.startsWith('pid-')),
			)
			.toEqual([]);
	});

	// @covers bot-environment: Files
	test('Files row actions live in the app context menu, by button, right-click and keyboard', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(90_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Filer');
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		await tab.locator('[data-terminay-bot-env-tab="files"]').click();
		const files = tab.locator('[data-terminay-bot-files]');
		const row = (name: string) =>
			files.locator(`[data-terminay-bot-file="${name}"]`);
		const more = (name: string) =>
			files.getByRole('button', { name: `More actions for ${name}` });
		const menu = mainWindow.locator('.context-menu');
		const labels = () =>
			menu
				.locator('.context-menu__item .context-menu__label')
				.allTextContents();
		await expect(row('hello')).toBeVisible({ timeout: 30_000 });
		await expect(row('notes')).toBeVisible();

		// The row has one menu button and none of the old inline actions.
		for (const name of ['hello', 'notes']) {
			await expect(more(name)).toBeVisible();
			for (const old of ['Download', 'Rename', 'Delete'])
				await expect(
					row(name).getByRole('button', { name: `${old} ${name}` }),
				).toHaveCount(0);
		}
		const button = (await more('hello').boundingBox())!;
		expect(button.width).toBeGreaterThanOrEqual(24);
		expect(button.height).toBeGreaterThanOrEqual(24);
		const icon = (await more('hello').locator('svg').boundingBox())!;
		expect(icon.width).toBe(16);
		expect(icon.height).toBe(16);
		// The button sits at the table's right edge, inside the cell padding.
		const table = (await files.locator('table.bots-tbl').boundingBox())!;
		expect(
			table.x + table.width - (button.x + button.width),
		).toBeLessThanOrEqual(16);

		// The name column takes the free width; size, changed and actions keep
		// to their content on one line at the right.
		const headers = files.locator('table.bots-tbl thead th');
		const nameHeader = (await headers.nth(0).boundingBox())!;
		expect(nameHeader.width).toBeGreaterThan(table.width * 0.6);
		for (const i of [1, 2, 3]) {
			const box = (await headers.nth(i).boundingBox())!;
			expect(box.width).toBeLessThan(table.width * 0.2);
			expect(box.height).toBeLessThanOrEqual(nameHeader.height + 1);
		}

		// A file's menu, from its button, joined to it with its right edge on
		// the button's (issue #805). The shared popup's frame is the menu's shape.
		await more('hello').click();
		await expect(menu).toBeVisible();
		await expectBleedsIntoButton(more('hello'), menu, 'Bot file ⋯ menu');
		const opened = (await menu
			.locator(
				'xpath=ancestor::*[contains(concat(" ", @class, " "), " tds-menu-wrap ")]',
			)
			.boundingBox())!;
		expect(opened.x).toBeLessThan(button.x);
		expect(
			Math.abs(opened.x + opened.width - (button.x + button.width)),
		).toBeLessThanOrEqual(2);
		await expect(more('hello')).toHaveAttribute('aria-expanded', 'true');
		expect(await labels()).toEqual(['Preview', 'Download', 'Rename', 'Delete']);
		await expect(
			menu.locator('.context-menu__item--danger .context-menu__label'),
		).toHaveText('Delete');
		for (const scheme of ['dark', 'light'] as const) {
			await mainWindow.emulateMedia({ colorScheme: scheme });
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`bot-files-row-menu-${scheme}.png`),
			});
		}
		await mainWindow.emulateMedia({ colorScheme: 'dark' });
		// A press on the open menu's own button closes it. The open popup's
		// scrim takes that press, so it is made where the button is.
		await mainWindow.mouse.click(
			button.x + button.width / 2,
			button.y + button.height / 2,
		);
		await expect(menu).toHaveCount(0);

		// Download goes through the Desktop host save (ADR-0130): the user picks
		// the destination, then the bytes stream from the Files helper.
		const saves = path.join(tempDir, 'saves');
		await mkdir(saves, { recursive: true });
		await electronApp.evaluate(({ dialog }, dir) => {
			dialog.showSaveDialog = (async (
				_window: unknown,
				options: { defaultPath?: string },
			) => ({
				canceled: false,
				filePath: `${dir}/${String(options?.defaultPath).split('/').pop()}`,
			})) as typeof dialog.showSaveDialog;
		}, saves);
		await more('hello').click();
		await menu.locator('.context-menu__item', { hasText: 'Download' }).click();
		await expect
			.poll(() => readFile(path.join(saves, 'hello'), 'utf8').catch(() => ''))
			.toBe('hello');
		await row('notes').click({ button: 'right' });
		await menu.locator('.context-menu__item', { hasText: 'Download' }).click();
		await expect
			.poll(() => existsSync(path.join(saves, 'notes.tar')))
			.toBe(true);
		await expect(files.getByRole('alert')).toHaveCount(0);

		// A folder's menu, by right-click at the pointer.
		await row('notes').click({ button: 'right', position: { x: 60, y: 8 } });
		await expect(menu).toBeVisible();
		expect(await labels()).toEqual(['Open', 'Download', 'Rename', 'Delete']);
		const rowBox = (await row('notes').boundingBox())!;
		const menuBox = (await menu.boundingBox())!;
		expect(Math.abs(menuBox.x - (rowBox.x + 60))).toBeLessThanOrEqual(2);
		await menu.locator('.context-menu__item', { hasText: 'Open' }).click();
		await expect(files).toHaveAttribute('data-terminay-bot-files', 'notes');
		await expect(row('todo.md')).toBeVisible();
		await expect(files.locator('[data-terminay-bot-file]')).toHaveCount(1);
		// No menu on the parent-folder row.
		await expect(
			files.locator('tr', { hasText: '..' }).getByRole('button', {
				name: /More actions/,
			}),
		).toHaveCount(0);
		await more('todo.md').click();
		await menu.locator('.context-menu__item', { hasText: 'Preview' }).click();
		await expect(
			tab.getByRole('complementary', { name: 'Preview' }),
		).toContainText('try the row menu');
		await files.getByRole('button', { name: '/home/bot' }).click();
		await expect(files).toHaveAttribute('data-terminay-bot-files', '.');

		// A credential link is locked and opens no menu by any means.
		const locked = row('.credentials.json');
		await expect(locked).toContainText('Locked');
		await expect(
			locked.getByRole('button', { name: /More actions/ }),
		).toHaveCount(0);
		await locked.click({ button: 'right' });
		await expect(menu).toHaveCount(0);

		// The keyboard: Enter opens with the first item focused, the arrows
		// wrap, Home and End jump, and Escape returns focus to the button.
		await more('hello').focus();
		await mainWindow.keyboard.press('Enter');
		await expect(
			mainWindow.getByRole('menu', { name: 'Actions for hello' }),
		).toBeVisible();
		const item = (name: string) => menu.getByRole('menuitem', { name });
		await expect(item('Preview')).toBeFocused();
		expect(
			await item('Preview').evaluate((el) => getComputedStyle(el).outlineStyle),
		).not.toBe('none');
		await mainWindow.keyboard.press('ArrowDown');
		await expect(item('Download')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await mainWindow.keyboard.press('ArrowUp');
		await expect(item('Delete')).toBeFocused();
		await mainWindow.keyboard.press('ArrowDown');
		await expect(item('Preview')).toBeFocused();
		await mainWindow.keyboard.press('End');
		await expect(item('Delete')).toBeFocused();
		await mainWindow.keyboard.press('Home');
		await expect(item('Preview')).toBeFocused();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-files-row-menu-keyboard.png'),
		});
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(more('hello')).toBeFocused();

		// Shift+F10 on a focused row opens the menu at the row, first item focused.
		await files.getByRole('button', { name: 'hello', exact: true }).focus();
		await mainWindow.keyboard.press('Shift+F10');
		await expect(item('Preview')).toBeFocused();
		const nameBox = (await files
			.getByRole('button', { name: 'hello', exact: true })
			.boundingBox())!;
		expect(
			Math.abs((await menu.boundingBox())!.y - (nameBox.y + nameBox.height)),
		).toBeLessThanOrEqual(2);
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		// The row's controls are disabled, so send the keyboard's contextmenu.
		await locked.dispatchEvent('contextmenu', { button: 0 });
		await expect(menu).toHaveCount(0);

		// Rename through the menu; the field keeps focus.
		await more('hello').click();
		await menu.locator('.context-menu__item', { hasText: 'Rename' }).click();
		const field = row('hello').locator('input[name="name"]');
		await expect(field).toBeFocused();
		await field.fill('greeting.txt');
		await field.press('Enter');
		await expect(row('greeting.txt')).toBeVisible();
		await expect(row('hello')).toHaveCount(0);

		// Delete asks first: Cancel and Escape both keep the file.
		await more('greeting.txt').click();
		await menu.locator('.context-menu__item', { hasText: 'Delete' }).click();
		const confirm = row('greeting.txt').getByRole('button', {
			name: 'Delete greeting.txt',
		});
		// Focus starts on Cancel, so Enter never deletes by accident.
		const cancel = row('greeting.txt').getByRole('button', { name: 'Cancel' });
		await expect(confirm).toBeVisible();
		await expect(cancel).toBeFocused();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-files-row-delete-confirm.png'),
		});
		await row('greeting.txt').getByRole('button', { name: 'Cancel' }).click();
		await expect(row('greeting.txt')).toBeVisible();
		await expect(more('greeting.txt')).toBeFocused();
		await more('greeting.txt').click();
		await menu.locator('.context-menu__item', { hasText: 'Delete' }).click();
		await expect(cancel).toBeFocused();
		await mainWindow.keyboard.press('Escape');
		await expect(confirm).toHaveCount(0);
		await expect(more('greeting.txt')).toBeFocused();
		await more('greeting.txt').click();
		await menu.locator('.context-menu__item', { hasText: 'Delete' }).click();
		await confirm.click();
		await expect(row('greeting.txt')).toHaveCount(0);

		// A confirmation does not survive a change of folder.
		await more('notes').click();
		await menu.locator('.context-menu__item', { hasText: 'Delete' }).click();
		await expect(
			row('notes').getByRole('button', { name: 'Delete notes' }),
		).toBeVisible();
		await files.getByRole('button', { name: 'notes', exact: true }).click();
		await expect(files).toHaveAttribute('data-terminay-bot-files', 'notes');
		await files.getByRole('button', { name: '/home/bot' }).click();
		await expect(more('notes')).toBeVisible();
		await expect(
			row('notes').getByRole('button', { name: 'Delete notes' }),
		).toHaveCount(0);

		// An entry removed elsewhere takes its open menu with it.
		await more('notes').click();
		await expect(menu).toBeVisible();
		await writeFile(path.join(fakeRoot(tempDir), 'files-remove'), 'notes\n');
		await expect(row('notes')).toHaveCount(0, { timeout: 10_000 });
		await expect(menu).toHaveCount(0);
	});

	test('Files rows stay bound to their folder while listing replies arrive late', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Delayed files');
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		await tab.locator('[data-terminay-bot-env-tab="files"]').click();
		const files = tab.locator('[data-terminay-bot-files]');
		const row = (name: string) =>
			files.locator(`[data-terminay-bot-file="${name}"]`);
		await expect(row('hello')).toBeVisible({ timeout: 30_000 });
		const root = fakeRoot(tempDir);
		await writeFile(
			path.join(root, 'files-list-delay'),
			JSON.stringify({ '.': 2000, notes: 800 }),
		);
		// A watch invalidation starts a slow refresh of the old folder.
		await writeFile(path.join(root, 'files-remove'), 'missing-entry\n');
		await expect
			.poll(() => existsSync(path.join(root, 'files-list-pending-home')))
			.toBe(true);
		await files.getByRole('button', { name: 'More actions for notes' }).click();
		await mainWindow
			.getByRole('menuitem', { name: 'Open', exact: true })
			.click();
		await expect(files).toHaveAttribute('data-terminay-bot-files', 'notes');
		// Previous-folder rows must disappear immediately, before the reply.
		expect(await row('hello').count()).toBe(0);
		await expect(row('todo.md')).toBeVisible();
		await expect
			.poll(() => existsSync(path.join(root, 'files-list-delivered-home')))
			.toBe(true);
		await rm(path.join(root, 'files-list-delay'));
		// A transport round trip fences the delivered old reply.
		await files
			.getByRole('button', { name: 'More actions for todo.md' })
			.click();
		await mainWindow
			.getByRole('menuitem', { name: 'Preview', exact: true })
			.click();
		await expect(
			tab.getByRole('complementary', { name: 'Preview' }),
		).toContainText('try the row menu');
		await expect(row('todo.md')).toBeVisible();
		await expect(row('hello')).toHaveCount(0);
	});

	// @covers bot-environment: Containers follow the current image
	test('an out-of-date container offers Update now even with Files open, and updates itself before the next run', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(120_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Wren'));
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await send(tab, 'hello');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const shot = (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });

		// The bot's container, as the fake engine stores it.
		// Absent while a recreate is between removal and creation.
		const containerFile = async () => {
			const names = (await readdir(fakeRoot(tempDir))).filter((name) =>
				/^container-terminay-bot-[a-z0-9]+\.json$/.test(name),
			);
			return names.length === 1
				? path.join(fakeRoot(tempDir), names[0]!)
				: undefined;
		};
		const fingerprint = async () => {
			const file = await containerFile();
			if (!file) return undefined;
			try {
				return JSON.parse(await readFile(file, 'utf8')).Config.Labels[
					'terminay.fingerprint'
				] as string;
			} catch {
				return undefined;
			}
		};
		// A release changed the image: the running container is now out of date.
		const makeStale = async () => {
			const file = await containerFile();
			if (!file) throw new Error('the bot has no container');
			const container = JSON.parse(await readFile(file, 'utf8'));
			container.Config.Labels['terminay.fingerprint'] = 'stale';
			if (container.Labels) container.Labels['terminay.fingerprint'] = 'stale';
			await writeFile(file, JSON.stringify(container));
		};
		const current = await fingerprint();
		expect(current).toBeTruthy();
		await makeStale();

		// Above Chat, an update is not an engine problem: no engine card.
		await settings(tab);
		await chat(tab);
		await expect(
			tab.locator('[data-terminay-bot-recovery] .bots-engine'),
		).toBeHidden();
		await expect(tab.getByRole('button', { name: 'Check again' })).toBeHidden();

		// The Overview says an update is ready, in plain words.
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		const outdated = tab.locator('[data-terminay-bot-env-outdated]');
		await expect(outdated).toContainText('An update is ready');
		await expect(outdated).toContainText(
			'It installs before the next run, while no shell or desktop is open.',
		);
		await shot('update-ready-overview');

		// With Files open, the engine is already removing the helper when the
		// update asks it to: Update now still succeeds, with no conflict.
		await writeFile(path.join(fakeRoot(tempDir), 'helper-rm-race'), '');
		await tab.locator('[data-terminay-bot-env-tab="files"]').click();
		await expect(
			tab.locator('[data-terminay-bot-files] [data-terminay-bot-file="hello"]'),
		).toBeVisible({ timeout: 30_000 });
		await backToEnvironment(tab);
		await outdated.getByRole('button', { name: 'Update now' }).click();
		await expect(outdated).toHaveCount(0, { timeout: 30_000 });
		await expect(
			tab.locator('[data-terminay-bot-panel="environment"]').getByRole('alert'),
		).toHaveCount(0);
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible();
		await expect.poll(fingerprint, { timeout: 30_000 }).toBe(current);
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible({ timeout: 30_000 });
		await expect(outdated).toHaveCount(0);
		await shot('updated-overview');
		await rm(path.join(fakeRoot(tempDir), 'helper-rm-race'), { force: true });

		// Out of date again: the next run applies the update by itself.
		await makeStale();
		await chat(tab);
		await send(tab, 'again');
		await expect(tab.locator('[data-terminay-bot-sess]')).toHaveCount(2, {
			timeout: 30_000,
		});
		await expect(transcript).toContainText('again');
		await expect.poll(fingerprint, { timeout: 30_000 }).toBe(current);
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible();
		// The settings tab stayed open through the run; it catches up live.
		await expect(outdated).toHaveCount(0, { timeout: 30_000 });
	});

	// @covers bot-environment: Machine not running
	test('Shell and Desktop keep an unstarted machine idle and Start machine is explicit', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(60_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Quiet machine');
		await tab.locator('[data-terminay-bot-config-tab="environment"]').click();
		for (const view of ['shell', 'desktop']) {
			await tab.locator(`[data-terminay-bot-env-tab="${view}"]`).click();
			await expect(
				tab.locator('[data-terminay-bot-machine="not-created"]'),
			).toContainText('Machine not created yet.');
			await expect(
				tab.getByRole('button', { name: 'Create machine', exact: true }),
			).toBeVisible();
			await backToEnvironment(tab);
		}
		await tab.locator('[data-terminay-bot-env-tab="desktop"]').click();
		await tab
			.getByRole('button', { name: 'Create machine', exact: true })
			.click();
		await expect(tab.locator('[data-terminay-bot-machine]')).toHaveCount(0);
		await backToEnvironment(tab);
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible();
		await tab.locator('[data-terminay-bot-env-action="stop"]').click();
		await expect(
			tab.locator('[data-terminay-bot-env-state="stopped"]'),
		).toBeVisible();
		for (const view of ['shell', 'desktop']) {
			await tab.locator(`[data-terminay-bot-env-tab="${view}"]`).click();
			const panel = tab.locator(
				`[data-terminay-bot-machine="stopped"][data-terminay-bot-machine-view="${view}"]`,
			);
			await expect(panel).toContainText('Machine not started.');
			await expect(
				panel.getByRole('button', { name: 'Start machine', exact: true }),
			).toBeVisible();
			await expect(
				tab
					.locator('[data-terminay-bot-panel="environment"]')
					.getByRole('alert'),
			).toHaveCount(0);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`environment-${view}-stopped.png`),
			});
			await backToEnvironment(tab);
		}
		await tab.locator('[data-terminay-bot-env-tab="desktop"]').click();
		await tab
			.getByRole('button', { name: 'Start machine', exact: true })
			.click();
		await expect(tab.locator('[data-terminay-bot-machine]')).toHaveCount(0);
		await backToEnvironment(tab);
		await expect(
			tab.locator('[data-terminay-bot-env-state="running"]'),
		).toBeVisible();
	});

	// @covers terminay-bots: Deleting bots
	test('deleting a bot can keep its home', async ({
		appHarness,
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Moth'));
		await send(tab, 'hello');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		const botId = await tab
			.locator('[data-terminay-bot-tab]')
			.getAttribute('data-terminay-bot-tab');
		expect(botId).toMatch(/^[a-z0-9]{12}$/);
		const home = path.join(
			fakeRoot(tempDir),
			`volume-terminay-bot-${botId}-home.json`,
		);
		expect(existsSync(home)).toBe(true);

		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="profile"]').click();
		// The shared confirmation is answered yes by the harness.
		await expect(
			tab.locator('[data-terminay-bot-delete-home]'),
		).not.toBeChecked();
		await tab.locator('[data-terminay-bot-delete]').click();
		const dialogs = await appHarness.dialogs(mainWindow);
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringMatching(
					/^Delete Moth\?[\s\S]*home volume, with its files and memories, is kept/u,
				),
				response: true,
			});

		const dashboard = await openBots(mainWindow);
		await expect(
			dashboard.locator(`[data-terminay-bot-card="${botId}"]`),
		).toHaveCount(0);
		expect(existsSync(home)).toBe(true);
	});
	// @covers terminay-bots: Chatting with a bot
	test('Run now and later messages use separate executions with one shared log', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Finch'));
		await send(tab, 'hello');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);

		const row = await newTrigger(tab, 'Nightly check', 'check the build');
		await row.locator('[data-terminay-bot-trigger-run]').click();

		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		const fired = tab
			.locator('[data-terminay-bot-session-row]')
			.filter({ hasText: 'Nightly check' });
		await expect(fired).toHaveCount(1, { timeout: 30_000 });
		await expect(fired).toHaveAttribute(
			'data-terminay-bot-session-state',
			'completed',
			{ timeout: 30_000 },
		);

		await chat(tab);
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'hello',
		);
		await send(tab, 'again');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'again',
		);
		await expect(tab.locator('[data-terminay-bot-sess]')).toHaveCount(3);
	});

	test('older chat history loads as the reader scrolls up, down to the start of the conversation', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(300_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Archivist'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const messages = transcript.locator(':scope > .bots-msg');
		// The fixture sends 27 replies through normal posting on one turn.
		await send(tab, 'note 1 fixture-history');
		await expect(messages).toHaveCount(28, { timeout: 30_000 });

		// A fresh tab reads the newest page first.
		await closeFrontHomeTab(mainWindow);
		const reopened = await openBotChat(mainWindow, 'Archivist');
		const history = reopened.locator('.bots-msgs');
		const shown = reopened
			.locator('[data-terminay-bot-transcript]')
			.first()
			.locator(':scope > .bots-msg');
		await expect(shown.last()).toContainText('secret');
		await expect(shown).toHaveCount(25);
		await expect(
			reopened.getByRole('button', { name: /load older/i }),
		).toHaveCount(0);
		await expect
			.poll(() =>
				history.evaluate(
					(el) => el.scrollHeight - el.scrollTop - el.clientHeight,
				),
			)
			.toBeLessThan(2);

		// Scrolling up brings the rest in; there is nothing to press.
		const start = reopened.locator('[data-terminay-bot-history="start"]');
		const box = await history.boundingBox();
		if (!box) throw new Error('Chat history is not visible');
		await mainWindow.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await expect(async () => {
			await mainWindow.mouse.wheel(0, -2_000);
			await expect(start).toHaveText('Start of conversation', { timeout: 250 });
		}).toPass({ timeout: 5_000 });
		await expect(shown).toHaveCount(28);
		await expect(shown.first()).toContainText('note 1');
		// The last page kept the reader in place; show the top for the screenshot.
		await history.evaluate((el) => el.scrollTo({ top: 0 }));
		await expect(start).toBeInViewport();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-history-start-of-conversation.png'),
		});

		// Back at the bottom, a new exchange is followed.
		await history.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
		await send(reopened, 'note 15');
		await expect(shown).toHaveCount(30, { timeout: 30_000 });
		await expect
			.poll(() =>
				history.evaluate(
					(el) => el.scrollHeight - el.scrollTop - el.clientHeight,
				),
			)
			.toBeLessThan(2);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-history-following.png'),
		});
	});

	// @covers bot-message-log: Communication UI
	test('chat times every message, marks unread replies until left, and lists a repeating trigger once', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Wren'));
		await send(tab, 'hello');
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		// A reply read as it arrives opens no divider.
		await expect(tab.locator('[data-terminay-bot-unread]')).toHaveCount(0);
		await expect(transcript.locator('.bots-msg')).toHaveCount(2);
		await expect(transcript.locator('.bots-msg time')).toHaveCount(2);

		const row = await newTrigger(tab, 'Every so often', 'check in');
		await row.locator('[data-terminay-bot-trigger-run]').click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(
			tab
				.locator('[data-terminay-bot-session-row]')
				.filter({ hasText: 'Every so often' }),
		).toHaveAttribute('data-terminay-bot-session-state', 'completed', {
			timeout: 30_000,
		});

		await chat(tab);
		await expect(transcript.locator('.bots-msg')).toHaveCount(3);
		const divider = tab.locator('[data-terminay-bot-unread]');
		await expect(divider).toHaveText('1 new message');
		await expect(
			transcript.locator('[data-terminay-bot-unread] + .bots-msg'),
		).toContainText('Wren');

		const upcoming = tab.locator('[data-terminay-bot-upcoming] li');
		await expect(upcoming).toHaveCount(1);
		await expect(upcoming).toContainText('Every so often');
		await expect(upcoming.getByLabel('Repeats')).toBeVisible();

		await reopenChat(tab);
		await expect(transcript.locator('.bots-msg')).toHaveCount(3);
		await expect(divider).toHaveCount(0);
	});

	test('a held session shows background diagnostics live and after stopping', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Osprey'));
		await send(tab, 'hold-background still-waiting cancel-stops-background');
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-session-row]').first().click();
		const detail = tab.locator('[data-terminay-bot-session]');
		const background = detail.locator('[data-terminay-bot-session-background]');
		await expect(background).toHaveAttribute(
			'data-terminay-bot-session-background',
			'waiting',
			{ timeout: 30_000 },
		);
		await expect(background).toContainText(
			'Held open by background work since',
		);
		await expect(background).toContainText('Shell or Monitor');
		await expect(background).toContainText('Watch the CI build');
		await expect(background).toContainText('Last activity at');
		await expect(background).toContainText('Not asked yet whether it is done.');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-background-wait.png'),
		});
		await detail.locator('[data-terminay-bot-session-stop]').click();
		await expect(
			tab.locator('[data-terminay-bot-session-row]').first(),
		).toHaveAttribute('data-terminay-bot-session-state', 'stopped', {
			timeout: 30_000,
		});
		await expect(background).toHaveAttribute(
			'data-terminay-bot-session-background',
			'over',
		);
		await expect(background).toContainText(
			'Waited on background work after a turn ended.',
		);
		await expect(background).toContainText('Watch the CI build');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-background-wait-ended.png'),
		});
	});

	// @covers terminay-bots: Session transcript shows entry times
	test('a session transcript shows when its prompt, replies and tool calls happened', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Kestrel'));
		const before = Date.now();
		await send(tab, 'hello');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		const after = Date.now();
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await tab.locator('[data-terminay-bot-session-row]').first().click();
		const detail = tab.locator('[data-terminay-bot-session]');
		const transcript = detail.locator('[data-terminay-bot-transcript]');
		await expect(transcript).toContainText('secret');
		// The prompt and the reply each carry the server's recorded time.
		await expect(
			transcript.locator('.bots-msg--user .bots-msg__time'),
		).toHaveCount(1);
		await expect(
			transcript
				.locator('.bots-msg:not(.bots-msg--user)')
				.first()
				.locator('.bots-msg__head .bots-msg__time'),
		).toHaveCount(1);
		const stamps = await transcript
			.locator('[data-terminay-bot-entry-time]')
			.evaluateAll((nodes) =>
				nodes.map((n) => ({
					at: Number(n.getAttribute('data-terminay-bot-entry-time')),
					iso: n.getAttribute('datetime'),
					title: n.getAttribute('title') ?? '',
					text: n.textContent ?? '',
				})),
			);
		expect(stamps.length).toBeGreaterThanOrEqual(2);
		for (const stamp of stamps) {
			expect(stamp.at).toBeGreaterThanOrEqual(before - 1000);
			expect(stamp.at).toBeLessThanOrEqual(after + 1000);
			expect(stamp.iso).toBe(new Date(stamp.at).toISOString());
			expect(stamp.title).toContain(String(new Date(stamp.at).getFullYear()));
			expect(stamp.title).toMatch(/\d{1,2}:\d{2}:\d{2}/);
			expect(stamp.text).toMatch(/\d{1,2}:\d{2}/);
		}
		// Every tool call the agent made shows its own time.
		for (const tool of await transcript
			.locator('[data-terminay-bot-tool], [data-terminay-bot-tool-group]')
			.all())
			await expect(
				tool.locator('.bots-tool__head').first().locator('.bots-tool__time'),
			).toHaveCount(1);
		await reviewShot(detail, {
			path: testInfo.outputPath('session-transcript-times.png'),
		});
		// Chat keeps its message-log times.
		await chat(tab);
		await expect(
			tab.locator('[data-terminay-bot-transcript] .bots-msg time'),
		).toHaveCount(2);
	});

	// @covers terminay-bots: Unread thread pins
	// @covers terminay-bots: Unread thread count is announced
	// @covers terminay-bots: Message hover toolbar
	// @covers terminay-bots: Your messages hang as a tinted row
	// @covers bot-message-log: A reply bar says whether it is new
	test('a thread answered while away shows a new reply bar that opening makes plain, and each message has a toolbar on its top edge', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Plover'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const panel = tab.locator('[data-terminay-bot-thread]');
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});

		await send(tab, 'Check the nightly docs job');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		const userMessage = transcript.locator(':scope > .bots-msg').first();
		const botMessage = transcript.locator(':scope > .bots-msg').nth(1);

		// Your message is a tinted row; the bot's is not.
		const ground = (row: Locator) =>
			row.evaluate((el) => getComputedStyle(el).backgroundColor);
		expect(await ground(userMessage)).not.toBe('rgba(0, 0, 0, 0)');
		expect(await ground(botMessage)).toBe('rgba(0, 0, 0, 0)');

		// Hovering shows Reply and More as a tab on the message's top edge.
		await botMessage.hover();
		const toolbar = botMessage.locator('[data-terminay-bot-toolbar]');
		await expect(toolbar).toBeVisible();
		await expect(
			toolbar.getByRole('button', { name: 'Reply in thread' }),
		).toBeVisible();
		const more = toolbar.getByRole('button', { name: 'More actions' });
		await expect(more).toBeVisible();
		const [tabBox, rowBox] = await Promise.all([
			toolbar.boundingBox(),
			botMessage.boundingBox(),
		]);
		expect(Math.round(tabBox!.y + tabBox!.height)).toBe(Math.round(rowBox!.y));
		await shot('message-toolbar');

		// More opens the message menu joined to it.
		await more.click();
		const menu = mainWindow.locator('.context-menu');
		await expect(menu).toBeVisible();
		await expect(more).toHaveAttribute('aria-expanded', 'true');
		await expect(botMessage).toHaveAttribute('data-menu-open', 'true');
		await shot('message-more-menu');
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);

		// Start a thread on your message, then leave Chat while the bot answers.
		await userMessage.hover();
		await userMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		const panelComposer = panel.locator('[data-terminay-bot-composer]');
		await panelComposer.click();
		// The bot holds its answer until the user has left Chat.
		await panelComposer.fill('Is it fixed? wait-release');
		await panelComposer.press('Enter');
		await expect(panel).toContainText('Is it fixed?');
		await panelComposer.press('Escape');
		await expect(panel).toHaveCount(0);
		await settings(tab);
		await writeFile(path.join(fakeRoot(tempDir), 'release'), '');
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(
			tab.locator('[data-terminay-bot-session-row]').first(),
		).toHaveAttribute('data-terminay-bot-session-state', 'completed', {
			timeout: 30_000,
		});

		// Back in Chat the thread is new: its bar is a pin, settled under the root.
		await chat(tab);
		const pin = transcript.locator('.bots-pin');
		await expect(pin).toHaveCount(1, { timeout: 30_000 });
		await expect(pin.locator('.bots-replies__count')).toHaveText(
			'2 replies · new',
		);
		await expect(tab.locator('[data-terminay-bot-unread-threads]')).toHaveText(
			'1 thread with new replies',
		);
		await shot('thread-new-reply-bar');

		// Opening the thread makes its bar plain.
		await pin.locator('button').click();
		await expect(panel).toBeVisible();
		await expect(pin).toHaveCount(0);
		const bar = userMessage.locator('[data-terminay-bot-thread-replies]');
		await expect(bar.locator('.bots-replies__count')).toHaveText('2 replies');
		await expect(userMessage).toHaveAttribute('data-thread-open', 'true');
		await shot('thread-read-reply-bar');
	});

	// @covers bot-message-log: Opening a thread leaves the reply composer unfocused
	// @covers bot-message-log: Reply in thread
	// @covers bot-message-log: Thread panel
	test('any message can grow a thread: reply action, reply bar, panel, drafts and deletion', async ({
		appHarness,
		mainWindow,
		electronApp,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Weaver'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const panel = tab.locator('[data-terminay-bot-thread]');
		const panelComposer = panel.locator('[data-terminay-bot-composer]');
		const panelReplies = panel.locator('.bots-thread__body > .bots-tx').last();
		const menu = mainWindow.locator('.context-menu');
		const labels = () =>
			menu
				.locator('.context-menu__item .context-menu__label')
				.allTextContents();
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				// The panel fades in; capture it settled.
				animations: 'disabled',
			});

		// A top-level exchange: the user's message and the bot's reply.
		await send(tab, 'Plan the release');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(transcript.locator(':scope > .bots-msg')).toHaveCount(2);
		const botMessage = transcript.locator(':scope > .bots-msg').nth(1);
		const userMessage = transcript.locator(':scope > .bots-msg').first();

		// Hovering a message reveals Reply in thread.
		await botMessage.hover();
		const action = botMessage.locator('[data-terminay-bot-reply-in-thread]');
		await expect(action).toBeVisible();
		await shot('thread-hover-action');
		await action.click();
		await expect(panel).toBeVisible();
		// Opening focuses the panel, never the composer: no on-screen keyboard.
		await expect(panel).toBeFocused();
		await expect(panelComposer).not.toBeFocused();
		await expect(panel.locator('[data-terminay-bot-thread-count]')).toHaveText(
			'No replies yet',
		);
		await shot('thread-opened-unfocused');
		await panelComposer.click();
		await expect(panelComposer).toBeFocused();
		await expect(panel.locator('[data-terminay-bot-thread-count]')).toHaveText(
			'No replies yet',
		);
		await expect(tab.locator('.bots-rail')).toHaveCount(0);

		// A reply from the panel starts an execution, which answers in the thread.
		await panelComposer.fill('Ship it to staging');
		await panelComposer.press('Enter');
		await expect(panelReplies).toContainText('Ship it to staging');
		await expect(panelReplies.locator(':scope > .bots-msg')).toHaveCount(2, {
			timeout: 30_000,
		});
		await expect(panelReplies).toContainText('secret');
		await expect(
			panel.locator('[data-terminay-bot-thread-count]'),
		).toHaveAttribute('data-terminay-bot-thread-count', '2');
		// The main stream keeps its two messages and gains a reply bar.
		await expect(transcript.locator(':scope > .bots-msg')).toHaveCount(2);
		const bar = botMessage.locator('[data-terminay-bot-thread-replies]');
		await expect(bar).toHaveAttribute('data-terminay-bot-thread-replies', '2');
		await expect(bar).toContainText('2 replies');
		await expect(bar).toContainText('Last reply');
		await shot('thread-panel');

		// Quote a reply inside the panel: it goes to the thread's draft.
		await panelReplies
			.locator('.bots-md[data-terminay-message-key]')
			.filter({ hasText: 'secret' })
			.click({ button: 'right' });
		expect(await labels()).toEqual([
			'Quote',
			'Bookmark…',
			'Edit message',
			'Delete message',
		]);
		await menu.getByRole('menuitem', { name: 'Quote', exact: true }).click();
		await expect(panelComposer).toHaveValue('> secret\n\n');
		await expect(panelComposer).toBeFocused();
		await panelComposer.fill('draft A');

		// Edit and delete a reply inside the panel.
		await panelReplies
			.locator('[data-terminay-message-key]')
			.filter({ hasText: 'Ship it to staging' })
			.click({ button: 'right' });
		await menu
			.getByRole('menuitem', { name: 'Edit message', exact: true })
			.click();
		const editor = mainWindow.getByRole('dialog', { name: 'Edit message' });
		await editor.getByLabel('Message text').fill('Ship it to production');
		await editor.getByRole('button', { name: 'Save message' }).click();
		await expect(editor).toHaveCount(0);
		await expect(panelReplies).toContainText('Ship it to production');
		await panelReplies
			.locator('.bots-md[data-terminay-message-key]')
			.filter({ hasText: 'secret' })
			.click({ button: 'right' });
		await menu
			.getByRole('menuitem', { name: 'Delete message', exact: true })
			.click();
		await expect(panelReplies.locator(':scope > .bots-msg')).toHaveCount(1);
		await expect(bar).toHaveAttribute('data-terminay-bot-thread-replies', '1');
		await expect(bar).toContainText('1 reply');
		await expect(panelComposer).toHaveValue('draft A');

		// Escape closes the panel and returns focus to the root.
		await panelComposer.press('Escape');
		await expect(panel).toHaveCount(0);
		await expect(tab.locator('.bots-rail')).toBeVisible();
		await expect(
			botMessage.locator('.bots-md[data-terminay-message-key]'),
		).toBeFocused();
		await bar.hover();
		await shot('thread-reply-bar');

		// By keyboard: the menu opens the thread with the panel focused, Tab
		// reaches the composer, and Escape closes a menu before the panel.
		const rootMessage = botMessage.locator(
			'.bots-md[data-terminay-message-key]',
		);
		await rootMessage.focus();
		await mainWindow.keyboard.press('Shift+F10');
		await expect(
			menu.getByRole('menuitem', { name: 'Quote', exact: true }),
		).toBeFocused();
		await mainWindow.keyboard.press('ArrowDown');
		await mainWindow.keyboard.press('Enter');
		await expect(menu).toHaveCount(0);
		await expect(panel).toBeFocused();
		await shot('thread-opened-keyboard');
		const threadMessage = panel
			.locator('.bots-md[data-terminay-message-key]')
			.first();
		await threadMessage.focus();
		await mainWindow.keyboard.press('Shift+F10');
		await expect(menu).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(panel).toBeVisible();
		await expect(threadMessage).toBeFocused();
		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await expect(rootMessage).toBeFocused();

		// A pointer menu leaves focus in the panel; Escape dismisses only it.
		await bar.click();
		await expect(panel).toBeFocused();
		await threadMessage.click({ button: 'right' });
		await expect(menu).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(panel).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await expect(rootMessage).toBeFocused();

		await bar.click();
		await expect(panel).toBeFocused();
		for (let presses = 0; presses < 30; presses++) {
			await mainWindow.keyboard.press('Tab');
			if (await panelComposer.evaluate((el) => el === document.activeElement))
				break;
		}
		await expect(panelComposer).toBeFocused();
		await panel.focus();
		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await expect(rootMessage).toBeFocused();

		// Each thread keeps its own draft.
		await userMessage.click({ button: 'right' });
		expect(await labels()).toEqual([
			'Quote',
			'Reply in thread',
			'Bookmark…',
			'Edit message',
			'Delete message',
		]);
		await menu
			.getByRole('menuitem', { name: 'Reply in thread', exact: true })
			.click();
		await expect(panel).toBeFocused();
		await expect(panelComposer).toHaveValue('');
		// A pending file belongs to the thread it was attached in.
		await panel.locator('[data-terminay-bot-attach-input]').setInputFiles({
			name: 'notes.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('notes'),
		});
		await expect(
			panel.locator('[data-terminay-bot-pending-images] li'),
		).toHaveCount(1);
		// Switching threads from a focused composer leaves the new one unfocused.
		await panelComposer.click();
		await expect(panelComposer).toBeFocused();
		await bar.click();
		await expect(panelComposer).toHaveValue('draft A');
		await expect(panel).toBeFocused();
		await expect(panelComposer).not.toBeFocused();
		await expect(
			panel.locator('[data-terminay-bot-pending-images] li'),
		).toHaveCount(0);

		// On a narrow window the panel covers the chat.
		const nativeWindow = await electronApp.browserWindow(mainWindow);
		const bounds = await nativeWindow.evaluate((window) => window.getBounds());
		await nativeWindow.evaluate((window, next) => window.setBounds(next), {
			...bounds,
			width: 760,
		});
		await expect
			.poll(() => panel.evaluate((el) => getComputedStyle(el).position))
			.toBe('absolute');
		await mainWindow.keyboard.press('Escape');
		await expect(panel).toHaveCount(0);
		await bar.click();
		await expect(panel).toBeFocused();
		await expect(panelComposer).not.toBeFocused();
		await shot('thread-panel-narrow');
		await nativeWindow.evaluate(
			(window, next) => window.setBounds(next),
			bounds,
		);

		// Deleting the root deletes its thread and closes the panel.
		await botMessage
			.locator('.bots-md[data-terminay-message-key]')
			.click({ button: 'right' });
		expect(await labels()).toEqual([
			'Quote',
			'Reply in thread',
			'Bookmark…',
			'Edit message',
			'Delete message and replies',
		]);
		await menu
			.getByRole('menuitem', {
				name: 'Delete message and replies',
				exact: true,
			})
			.click();
		await expect(panel).toHaveCount(0);
		await expect(transcript.locator(':scope > .bots-msg')).toHaveCount(1);

		// Clearing the chat closes an open thread.
		await userMessage.hover();
		await userMessage.locator('[data-terminay-bot-reply-in-thread]').click();
		await expect(panel).toBeVisible();
		// Clear chat asks through the shared confirmation, which the harness
		// answers yes and records.
		const dialogs = await appHarness.dialogs();
		await dialogs.clearCalls();
		await botMenu(tab, 'clear');
		await expect(panel).toHaveCount(0);
		await expect(transcript.locator(':scope > .bots-msg')).toHaveCount(0);
		expect(
			(await dialogs.getCalls())
				.filter((call) => call.kind === 'confirm')
				.map((call) => call.message),
		).toEqual([
			'Clear chat history?\n\nThe shared message log is cleared and active sessions stop. Files and memories remain.',
		]);
	});

	// @covers bot-message-log: Quote in the message menu
	test('Quote puts any message into the composer as a blockquote, by pointer and keyboard', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(120_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Quill'));
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		const composer = tab.locator('[data-terminay-bot-composer]');
		const menu = mainWindow.locator('.context-menu');
		const item = (name: string) =>
			menu.getByRole('menuitem', { name, exact: true });
		const labels = () =>
			menu
				.locator('.context-menu__item .context-menu__label')
				.allTextContents();
		const shot = (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });
		const caretAtEnd = () =>
			composer.evaluate(
				(el: HTMLTextAreaElement) =>
					el.selectionStart === el.value.length &&
					el.selectionEnd === el.value.length,
			);
		const select = (target: Locator, word: string) =>
			target.evaluate((el, text) => {
				const walker = el.ownerDocument.createTreeWalker(
					el,
					NodeFilter.SHOW_TEXT,
				);
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					const at = node.textContent?.indexOf(text) ?? -1;
					if (at < 0) continue;
					const range = el.ownerDocument.createRange();
					range.setStart(node, at);
					range.setEnd(node, at + text.length);
					const selection = el.ownerDocument.getSelection()!;
					selection.removeAllRanges();
					selection.addRange(range);
					return;
				}
				throw new Error(`no ${text}`);
			}, word);
		const clearSelection = () =>
			mainWindow.evaluate(() => document.getSelection()?.removeAllRanges());

		await send(tab, 'Build passed.\r\n\r\nDeployed to staging.');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(transcript.locator('.bots-msg')).toHaveCount(2);
		const mine = transcript.locator('.bots-msg--user').first();
		const reply = transcript
			.locator('.bots-md[data-terminay-message-key]')
			.filter({ hasText: 'secret' });

		// Right-click a bot message: Quote comes first, above Edit and Delete.
		await reply.click({ button: 'right' });
		await expect(menu).toBeVisible();
		expect(await labels()).toEqual([
			'Quote',
			'Reply in thread',
			'Bookmark…',
			'Edit message',
			'Delete message',
		]);
		await shot('bot-message-quote-menu');
		await item('Quote').click();
		await expect(menu).toHaveCount(0);
		await expect(composer).toHaveValue('> secret\n\n');
		await expect(composer).toBeFocused();
		expect(await caretAtEnd()).toBe(true);
		await mainWindow.keyboard.type('Thanks');
		await expect(composer).toHaveValue('> secret\n\nThanks');

		// The user's own multi-line message is appended after the draft.
		await mine.click({ button: 'right' });
		await item('Quote').click();
		await expect(composer).toHaveValue(
			'> secret\n\nThanks\n\n> Build passed.\n>\n> Deployed to staging.\n\n',
		);
		await expect(composer).toBeFocused();
		expect(await caretAtEnd()).toBe(true);
		await mainWindow.keyboard.type('Which staging?');
		// Quoting sends nothing.
		await expect(transcript.locator('.bots-msg')).toHaveCount(2);

		// A selection inside the message quotes only that; Edit still edits all of it.
		await composer.fill('');
		await select(mine, 'Deployed');
		await mine.click({ button: 'right' });
		await item('Quote').click();
		await expect(composer).toHaveValue('> Deployed\n\n');
		await select(mine, 'Deployed');
		await mine.click({ button: 'right' });
		await item('Edit message').click();
		const editor = mainWindow.getByRole('dialog', { name: 'Edit message' });
		await expect(editor.getByLabel('Message text')).toHaveValue(
			'Build passed.\n\nDeployed to staging.',
		);
		await mainWindow.keyboard.press('Escape');
		await expect(editor).toHaveCount(0);

		// A selection in another message is ignored: the whole reply is quoted.
		await composer.fill('');
		await select(mine, 'Build');
		await reply.click({ button: 'right' });
		await item('Quote').click();
		await expect(composer).toHaveValue('> secret\n\n');
		await clearSelection();

		// Keyboard: Shift+F10 opens the menu at the message with Quote focused.
		await composer.fill('');
		await reply.focus();
		await mainWindow.keyboard.press('Shift+F10');
		await expect(item('Quote')).toBeFocused();
		const box = (await reply.boundingBox())!;
		expect(
			Math.abs((await menu.boundingBox())!.y - (box.y + box.height)),
		).toBeLessThanOrEqual(2);
		await mainWindow.keyboard.press('ArrowDown');
		await expect(item('Reply in thread')).toBeFocused();
		await mainWindow.keyboard.press('End');
		await expect(item('Delete message')).toBeFocused();
		await mainWindow.keyboard.press('ArrowDown');
		await expect(item('Quote')).toBeFocused();
		await mainWindow.keyboard.press('ArrowUp');
		await expect(item('Delete message')).toBeFocused();
		await mainWindow.keyboard.press('Home');
		await expect(item('Quote')).toBeFocused();
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(reply).toBeFocused();
		await mainWindow.keyboard.press('Shift+F10');
		await expect(item('Quote')).toBeFocused();
		await mainWindow.keyboard.press('Enter');
		await expect(composer).toHaveValue('> secret\n\n');
		await expect(composer).toBeFocused();

		// Pending files are kept; a message with no text offers no Quote.
		const input = tab.locator('[data-terminay-bot-attach-input]');
		const image = Buffer.from(
			await mainWindow.evaluate(() => {
				const canvas = document.createElement('canvas');
				canvas.width = 40;
				canvas.height = 40;
				const g = canvas.getContext('2d')!;
				g.fillStyle = '#3a7';
				g.fillRect(0, 0, 40, 40);
				return canvas.toDataURL('image/png').split(',')[1]!;
			}),
			'base64',
		);
		await input.setInputFiles({
			name: 'pic.png',
			mimeType: 'image/png',
			buffer: image,
		});
		const thumbs = tab.locator('[data-terminay-bot-pending-images] li');
		await expect(thumbs).toHaveCount(1);
		await reply.click({ button: 'right' });
		await item('Quote').click();
		await expect(composer).toHaveValue('> secret\n\n> secret\n\n');
		await expect(thumbs).toHaveCount(1);
		await composer.fill('');
		await tab.locator('[data-terminay-bot-send]').click();
		await expect(thumbs).toHaveCount(0);
		const imageOnly = transcript.locator('.bots-msg--user').nth(1);
		await expect(imageOnly.locator('img')).toBeVisible({ timeout: 30_000 });
		await imageOnly.click({ button: 'right' });
		await expect(menu).toBeVisible();
		expect(await labels()).toEqual([
			'Reply in thread',
			'Bookmark…',
			'Edit message',
			'Delete message',
		]);
		await mainWindow.keyboard.press('Escape');

		// A quoted reply, in the composer and once sent.
		await mine.click({ button: 'right' });
		await item('Quote').click();
		await mainWindow.keyboard.type('Which staging?');
		await composer.evaluate((el) => {
			el.scrollTop = 0;
		});
		await shot('bot-message-quote-composer');
		await tab.locator('[data-terminay-bot-send]').click();
		await expect(
			transcript
				.locator('.bots-msg--user')
				.filter({ hasText: 'Which staging?' }),
		).toContainText('> Build passed.');
		await expect(composer).toHaveValue('');
		await shot('bot-message-quote-sent');
	});

	// @covers terminay-bots: Bot tab header
	test('a narrow bot tab keeps its header to the avatar, name, status and the bot menu', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(
			mainWindow,
			'Codexia with a rather long name that cannot fit on a phone',
		);
		await chat(tab);
		await mainWindow.setViewportSize({ width: 390, height: 800 });
		// A phone-width Home may open its sidebar as a drawer over the tab;
		// close it. A compact Home has no sidebar toggle at all.
		const sidebar = mainWindow.locator('[data-compact-sidebar-toggle="true"]');
		if (
			(await sidebar.count()) > 0 &&
			(await sidebar.getAttribute('aria-pressed')) === 'true'
		) {
			await sidebar.click();
			await expect(sidebar).toHaveAttribute('aria-pressed', 'false');
		}

		const botTab = tab.locator('[data-terminay-bot-tab]');
		const header = botTab.locator('[data-terminay-bot-header]');
		const name = header.getByRole('heading', { level: 1 });
		const line = header.locator('[data-terminay-bot-status-line]');
		const cog = header.locator('[data-terminay-bot-menu]');
		await expect(cog).toBeVisible();
		await expect(line).toBeVisible();
		await expect(header.getByRole('button')).toHaveCount(1);
		// The status is read out once, from its hidden chip.
		const chip = header.locator('[data-terminay-bot-status]');
		expect((await chip.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);
		await expect(chip).toHaveText(/\S/);
		// The name and status end before the cog, the name in an ellipsis.
		const nameBox = (await name.boundingBox())!;
		const cogBox = (await cog.boundingBox())!;
		expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(cogBox.x);
		expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
			true,
		);
		expect(
			await header.evaluate((el) => el.scrollWidth <= el.clientWidth),
		).toBe(true);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-header-narrow.png'),
		});

		// The menu opens in the design system's layer, as a sheet on a phone,
		// and focuses its first item.
		await cog.click();
		const menu = mainWindow.getByRole('menu', { name: 'Bot menu' });
		await expect(menu).toBeVisible();
		await expect(cog).toHaveAttribute('aria-expanded', 'true');
		await expect(
			menu.getByRole('menuitem', { name: 'Bot settings' }),
		).toBeFocused();
		await expect(
			menu.getByRole('menuitem', { name: 'Disable bot' }),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-header-narrow-menu.png'),
		});
		await mainWindow.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(cog).toBeFocused();

		// Bot settings opens its own tab, which names no place, so a phone
		// opens on the list of its places.
		await settings(tab);
		const placeRows = tab.locator('[data-terminay-bot-config-tab]');
		await expect(placeRows).toHaveCount(8);
		await expect(tab.locator('[data-terminay-bot-panel]')).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-configure-phone-places.png'),
		});
		await placeRows.filter({ hasText: 'Triggers' }).click();
		await expect(
			tab.locator('[data-terminay-bot-panel="triggers"]'),
		).toBeVisible();
		await expect(placeRows).toHaveCount(0);
		await chat(tab);

		// Disabling from the menu shows the bot as Stopped, turned off; enabling
		// shows its activity again.
		await cog.click();
		await menu.getByRole('menuitem', { name: 'Disable bot' }).click();
		await expect(chip).toHaveText('Stopped, turned off');
		await expect(line).toContainText('turned off');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-header-narrow-disabled.png'),
		});
		await cog.click();
		await menu.getByRole('menuitem', { name: 'Enable bot' }).click();
		await expect(chip).not.toHaveText('Stopped, turned off');

		// A wide tab has the same header, with its sidebar toggle beside the cog.
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expect(cog).toBeVisible();
		await expect(line).toBeVisible();
		await expect(
			header.getByRole('button', { name: 'Disable bot' }),
		).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-header-wide.png'),
		});
	});

	// @covers bot-triggers: Gate field in the trigger editor
	test('a trigger keeps the gate it is saved with, and clearing the field removes it', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Plover');
		const row = await newTrigger(tab, 'Nightly docs sync', 'sync the docs');
		const editor = mainWindow.locator('[data-terminay-bot-trigger-editor]');
		const gate = editor.locator('[data-terminay-bot-trigger-field="gate"]');

		await row.locator('td').first().click();
		await expect(gate).toHaveValue('');
		await gate.fill('./check-new-pulls.sh');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-gate-field.png'),
		});
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await expect(editor).toHaveCount(0);

		await row.locator('td').first().click();
		await expect(gate).toHaveValue('./check-new-pulls.sh');
		await gate.fill('');
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await expect(editor).toHaveCount(0);

		await row.locator('td').first().click();
		await expect(gate).toHaveValue('');
	});

	// @covers bot-triggers: Triggers are listed by name
	test('triggers are listed by name, and switching one off and on never moves it', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Kestrel');
		for (const name of ['charlie check', 'Bravo check', 'alpha check'])
			await newTrigger(tab, name, 'check in');
		const rows = tab.locator('[data-terminay-bot-trigger]');
		const order = ['alpha check', 'Bravo check', 'charlie check'];
		const expectOrder = async () => {
			await expect(rows).toHaveCount(order.length);
			for (const [i, name] of order.entries())
				await expect(rows.nth(i)).toContainText(name);
		};
		await expectOrder();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-order-before-toggle.png'),
		});

		const first = rows.filter({ hasText: 'alpha check' });
		const toggle = first.getByRole('switch');
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await expectOrder();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-order-after-toggle-off.png'),
		});

		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expectOrder();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-order-after-toggle-on.png'),
		});
	});

	// @covers bot-triggers: Trigger status pill agrees with the switches
	test('a trigger status says Disabled only when the trigger or its bot is off', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Kestrel');
		const row = await newTrigger(tab, 'Every so often', 'check in');
		const status = row.locator('[data-terminay-bot-trigger-status]');
		const toggle = row.getByRole('switch');

		// Enabled and armed, before it has ever fired.
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expect(status).toHaveText('Idle, waiting');
		await expect(status).toHaveAttribute(
			'data-terminay-bot-trigger-status',
			'done',
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-enabled-waiting.png'),
		});

		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'false');
		await expect(status).toHaveText('Stopped, turned off');
		await expect(status).toHaveAttribute(
			'data-terminay-bot-trigger-status',
			'idle',
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-disabled.png'),
		});

		// Re-enabling never leaves a Disabled status beside a switch that is on.
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await expect(status).toHaveText('Idle, waiting');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-reenabled-waiting.png'),
		});

		// Disabling the bot shows its switched-on trigger as Disabled.
		await botMenu(tab, 'availability');
		await expect(status).toHaveText('Stopped, turned off');
		await expect(status).toHaveAttribute(
			'data-terminay-bot-trigger-status',
			'idle',
		);
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-bot-disabled.png'),
		});
		// The bot menu; a disabled bot also offers Enable bot in its notice.
		await botMenu(tab, 'availability');
		await expect(status).toHaveText('Idle, waiting');
	});

	test('a phone-width Triggers page shows closed cards whose details open in place', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Sandpiper');
		await newTrigger(tab, 'Nightly docs sync', 'sync the docs');
		const row = await newTrigger(
			tab,
			'Check the open issues and their workflows',
			'check the issues',
		);
		await row.locator('[data-terminay-bot-trigger-run]').click();
		await expect(row).toContainText('Completed', { timeout: 30_000 });

		await mainWindow.setViewportSize({ width: 390, height: 844 });
		const sidebar = mainWindow.locator('[data-compact-sidebar-toggle="true"]');
		if (
			(await sidebar.count()) > 0 &&
			(await sidebar.getAttribute('aria-pressed')) === 'true'
		) {
			await sidebar.click();
			await expect(sidebar).toHaveAttribute('aria-pressed', 'false');
		}
		const rows = tab.locator('[data-terminay-bot-trigger]');
		await expect(rows).toHaveCount(2);
		const list = tab.locator('[data-terminay-bot-trigger-list]');
		// Closed: name, switch and details; the rest is out of sight.
		const run = row.locator('[data-terminay-bot-trigger-run]');
		await expect(run).toBeHidden();
		await expect(
			row.locator('[data-terminay-bot-trigger-part="state"]'),
		).toBeHidden();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-phone.png'),
		});
		const details = row.locator('[data-terminay-bot-trigger-details]');
		await details.click();
		await expect(details).toHaveAttribute('aria-expanded', 'true');
		await expect(run).toBeVisible();
		const edge = (await list.boundingBox())!;
		// The card names each action in words; the table's More menu is not drawn.
		for (const name of ['Run now', 'Sessions', 'Delete'])
			await expect(
				row.getByRole('button', { name: new RegExp(`^${name}`) }),
			).toBeVisible();
		await expect(row.getByRole('button', { name: /^More for / })).toBeHidden();
		for (const control of await row.locator('button:visible').all()) {
			const box = (await control.boundingBox())!;
			expect(box.x).toBeGreaterThanOrEqual(edge.x);
			expect(box.x + box.width).toBeLessThanOrEqual(edge.x + edge.width);
		}
		const panel = tab.locator('[data-terminay-bot-panel="triggers"]');
		expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
			true,
		);
		const firings = tab.locator('[data-terminay-bot-upcoming-strip] li');
		await expect(firings.nth(0)).toBeVisible();
		await expect(firings.nth(1)).toBeHidden();
		await row.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-phone-open.png'),
		});
		await row
			.getByRole('button', { name: 'Delete Check the open issues' })
			.click();
		await expect(
			row.getByRole('button', { name: 'Cancel delete' }),
		).toBeVisible();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('triggers-phone-delete.png'),
		});
		await row.getByRole('button', { name: 'Cancel delete' }).click();

		// Sessions on the card opens the sessions of its own trigger.
		const id = (await row.getAttribute('data-terminay-bot-trigger')) ?? '';
		await row.locator('[data-terminay-bot-trigger-sessions]').click();
		// A narrow tab names the place it shows in its header, in place of tabs.
		await expect(
			tab
				.locator('[data-terminay-bot-header]')
				.getByText('Sessions', { exact: true }),
		).toBeVisible();
		await expect(
			tab.locator('[data-terminay-bot-panel="sessions"]'),
		).toBeVisible();
		await expect(
			tab.locator('[data-terminay-bot-sessions-trigger]'),
		).toHaveAttribute('data-terminay-bot-sessions-trigger', id);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
	});

	// @covers bot-triggers: Needs you is shown on the trigger
	test('a trigger the bot reports as needing a human pauses as Needs you, posts once, and Resume clears it', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await createBot(mainWindow, 'Plover');
		// The fake agent reports needs-human when its prompt names fixture-portal-refused.
		const row = await newTrigger(
			tab,
			'Support tickets',
			'fixture-portal-refused check',
		);
		const id = (await row.getAttribute('data-terminay-bot-trigger')) ?? '';
		const status = row.locator('[data-terminay-bot-trigger-status]');
		const editor = mainWindow.locator('[data-terminay-bot-trigger-editor]');

		// The editor offers the failure settings, with their defaults.
		await row.locator('[data-terminay-bot-trigger-edit]').click();
		const failureSettings = editor.locator(
			'section[aria-label="If something goes wrong"]',
		);
		await expect(
			failureSettings.getByRole('combobox', {
				name: 'Startup retries',
				exact: true,
			}),
		).toContainText('3');
		await pick(editor, 'Startup retries', '1');
		await failureSettings.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-failure-settings.png'),
		});
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await expect(editor).toHaveCount(0);

		// One run: the bot reports it needs a human, so the trigger pauses.
		await row.locator('[data-terminay-bot-trigger-run]').click();
		await expect(status).toHaveText('Needs you', { timeout: 30_000 });
		await expect(status).toHaveAttribute(
			'data-terminay-bot-trigger-status',
			'need',
		);
		const needsYou = row.locator(
			`[data-terminay-bot-trigger-needs-you="${id}"]`,
		);
		await expect(needsYou).toContainText('refused the login');
		await expect(needsYou).toContainText('Add the support portal password');
		// Its firings are skipped while it waits, so nothing is coming up.
		await expect(
			row.locator('[data-terminay-bot-trigger-part="next"]'),
		).toHaveText('Paused');
		await expect(tab.locator('[data-terminay-bot-upcoming-strip]')).toHaveCount(
			0,
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-needs-you.png'),
		});

		// The editor explains the pause, and saving keeps it.
		await row.locator('[data-terminay-bot-trigger-edit]').click();
		await expect(
			editor.locator(`[data-terminay-bot-trigger-needs-you="${id}"]`),
		).toContainText('paused until you choose Resume');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-editor-needs-you.png'),
		});
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await expect(editor).toHaveCount(0);
		await expect(status).toHaveText('Needs you');

		// The bot told the user once, in Chat.
		await chat(tab);
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript).toContainText('refused the login');
		await expect(
			transcript.getByText('The support portal refused the login.', {
				exact: false,
			}),
		).toHaveCount(1);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('chat-needs-you-post.png'),
		});

		// Resume clears it.
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await row.locator(`[data-terminay-bot-trigger-resume="${id}"]`).click();
		await expect(status).toHaveText('Idle, waiting');
		await expect(needsYou).toHaveCount(0);
		await expect(
			row.locator('[data-terminay-bot-trigger-part="next"]'),
		).not.toHaveText('Paused');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-resumed.png'),
		});
	});

	// @covers bot-message-log: What acknowledges bot posts
	// @covers workspace-dashboard: Unread bot counts clear on acknowledgement
	// @covers workspace-dashboard: Unread bot posts are counted in the Home sidebar
	// @covers workspace-dashboard: Unread bot posts are counted on the Home control
	test('a bot post raises a notification until the user acts on its Chat, and the row opens that Chat', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(120_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Lark'));
		const bell = mainWindow.getByRole('button', { name: /^Notifications/ });
		const menu = mainWindow.getByRole('menu', { name: 'Notifications' });
		const botRow = menu.locator('[data-notification-bot]');
		const transcript = tab.locator('[data-terminay-bot-transcript]');

		// Being on screen is not reading: a reply that lands while Chat is in
		// front and the user does nothing is published after the settle period,
		// as an agent's terminal finishing is.
		await send(tab, 'hello');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(mainWindow.locator('.notifications-count')).toHaveText('1', {
			timeout: 15_000,
		});
		// Clicking into the Chat is acting on it, and clears the notification.
		await transcript.click();
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);

		// So does asking for the bot from its sidebar row, though its Chat is
		// already in front.
		await send(tab, 'again');
		await expect(transcript.locator('.bots-msg')).toHaveCount(4, {
			timeout: 30_000,
		});
		await expect(mainWindow.locator('.notifications-count')).toHaveText('1', {
			timeout: 15_000,
		});
		await mainWindow.locator('[data-terminay-home-sidebar-bot]').click();
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
		await bell.click();
		await expect(botRow).toHaveCount(0);
		await bell.click();

		// A post while the tab shows Configure is not read, so it raises a row.
		const trigger = await newTrigger(tab, 'Ping', 'check in');
		await trigger.locator('[data-terminay-bot-trigger-run]').click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		const sessions = tab
			.locator('[data-terminay-bot-session-row]')
			.filter({ hasText: 'Ping' });
		await expect(sessions.first()).toHaveAttribute(
			'data-terminay-bot-session-state',
			'completed',
			{ timeout: 30_000 },
		);
		await expect(mainWindow.locator('.notifications-count')).toHaveText('1', {
			timeout: 15_000,
		});
		// Home's control, the Bots item and the bot's own sidebar row count
		// posts, so a second unread post from the same bot reads 2 there while
		// the header still counts one notification.
		const homeControl = mainWindow.locator(
			'[data-terminay-home-control="true"]',
		);
		const homeUnread = mainWindow.locator(
			'[data-terminay-home-control-unread]',
		);
		const botsUnread = mainWindow.locator(
			'[data-terminay-home-section-badge="bots"]',
		);
		const larkUnread = mainWindow.locator(
			'[data-terminay-home-sidebar-bot-unread]',
		);
		await expect(homeUnread).toHaveText('1');
		await expect(botsUnread).toHaveText('1');
		await expect(larkUnread).toHaveText('1');
		await expect(homeControl).toHaveAccessibleName('Home, 1 unread message');
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await trigger.locator('[data-terminay-bot-trigger-run]').click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(
			sessions.and(
				tab.locator('[data-terminay-bot-session-state="completed"]'),
			),
		).toHaveCount(2, { timeout: 30_000 });
		await expect(homeUnread).toHaveText('2', { timeout: 15_000 });
		await expect(botsUnread).toHaveText('2');
		await expect(larkUnread).toHaveText('2');
		await expect(mainWindow.locator('.notifications-count')).toHaveText('1');
		await expect(homeControl).toHaveAccessibleName('Home, 2 unread messages');
		await expect(
			mainWindow.locator('[data-terminay-home-section-tab="bots"]'),
		).toHaveAccessibleName('Bots, 2 unread messages');
		await expect(
			mainWindow.locator('[data-terminay-home-sidebar-bot]'),
		).toHaveAccessibleName('Lark, 2 unread messages');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-unread-counts.png'),
		});
		await bell.click();
		await expect(botRow).toHaveCount(1);
		await expect(botRow).toContainText('2 new messages');
		await expect(botRow).toContainText('Lark');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-notification-row.png'),
			animations: 'disabled',
		});

		// Dismissing it changes no tab, and the device's own divider still
		// marks the post when Chat is opened.
		await botRow.getByRole('button', { name: 'Dismiss Lark' }).click();
		await expect(botRow).toHaveCount(0);
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
		await expect(homeUnread).toHaveCount(0);
		await expect(botsUnread).toHaveCount(0);
		await expect(larkUnread).toHaveCount(0);
		await expect(tab.locator('[data-terminay-bot-mode]')).toHaveAttribute(
			'data-terminay-bot-mode',
			'configure',
		);
		await bell.click();
		await expect(menu).toHaveCount(0);
		await chat(tab);
		await expect(tab.locator('[data-terminay-bot-unread]')).toHaveText(
			'2 new messages',
		);

		// Activating a row opens the bot's Chat and clears the notification.
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await trigger.locator('[data-terminay-bot-trigger-run]').click();
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(mainWindow.locator('.notifications-count')).toHaveText('1', {
			timeout: 30_000,
		});
		await expect(larkUnread).toHaveText('1');
		await bell.click();
		await botRow.locator('.tds-row-press').click();
		await expect(menu).toHaveCount(0);
		await expect(tab.locator('[data-terminay-bot-mode]')).toHaveAttribute(
			'data-terminay-bot-mode',
			'chat',
		);
		await expect(tab.locator('[data-terminay-bot-composer]')).toBeVisible();
		await expect(mainWindow.locator('.notifications-count')).toHaveCount(0);
		// Reading the post in Chat clears every count.
		await expect(homeUnread).toHaveCount(0);
		await expect(botsUnread).toHaveCount(0);
		await expect(larkUnread).toHaveCount(0);
		await expect(homeControl).toHaveAccessibleName('Home');
		await bell.click();
		await expect(botRow).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-notification-cleared.png'),
			animations: 'disabled',
		});
	});

	// @covers bot-triggers: Trigger table and editor sheet
	test('a trigger opens its own sessions, and the filter clears from the chip, the tab and a session request', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Wren'));
		await send(tab, 'hello');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30_000 },
		);
		const alpha = await newTrigger(tab, 'Alpha check', 'check alpha');
		const beta = await newTrigger(tab, 'Beta check', 'check beta');
		const alphaId = await alpha.getAttribute('data-terminay-bot-trigger');
		const betaId = await beta.getAttribute('data-terminay-bot-trigger');
		await alpha.locator('[data-terminay-bot-trigger-run]').click();
		await beta.locator('[data-terminay-bot-trigger-run]').click();

		const rows = tab.locator('[data-terminay-bot-session-row]');
		const chip = tab.locator('[data-terminay-bot-sessions-trigger]');
		const outcome = tab.locator('[data-terminay-bot-sessions-outcome]');
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(
			rows.and(tab.locator('[data-terminay-bot-session-state="completed"]')),
		).toHaveCount(3, { timeout: 30_000 });

		// The row action lists only that trigger's sessions, newest selected.
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await triggerSessions(alpha);
		await expect(chip).toHaveAttribute(
			'data-terminay-bot-sessions-trigger',
			alphaId ?? '',
		);
		await expect(chip).toContainText('Alpha check');
		await expect(rows).toHaveCount(1);
		await expect(rows).toContainText('Alpha check');
		await expect(
			tab.locator('[data-terminay-bot-session-row][data-selected]'),
		).toContainText('Alpha check');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-sessions-filtered.png'),
		});

		// Removing the chip keeps the other filters.
		await pick(tab, 'Outcome', 'completed');
		await tab.locator('[data-terminay-bot-sessions-trigger-clear]').click();
		await expect(chip).toHaveCount(0);
		await expect(outcome).toHaveAttribute('data-value', 'completed');
		await expect(rows).toHaveCount(3);

		// Choosing the Sessions tab clears only the trigger filter.
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await triggerSessions(alpha);
		await expect(chip).toHaveCount(1);
		await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await expect(chip).toHaveCount(0);
		await expect(rows).toHaveCount(3);

		// A saved trigger's sheet offers Sessions; a new trigger's does not.
		await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await tab.locator('[data-terminay-bot-trigger-new]').click();
		const editor = mainWindow.locator('[data-terminay-bot-trigger-editor]');
		await expect(editor).toBeVisible();
		await expect(
			editor.locator('[data-terminay-bot-trigger-editor-sessions]'),
		).toHaveCount(0);
		await editor.getByRole('button', { name: 'Cancel' }).click();
		await beta.locator('[data-terminay-bot-trigger-edit]').click();
		await expect(editor).toBeVisible();
		await editor.evaluate((node) =>
			Promise.all(
				(node.closest('[data-terminay-bot-trigger-sheet]') ?? node)
					.getAnimations({ subtree: true })
					.map((animation) => animation.finished),
			),
		);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-editor-sessions-action.png'),
		});
		await editor
			.locator(`[data-terminay-bot-trigger-editor-sessions="${betaId}"]`)
			.click();
		await expect(chip).toHaveAttribute(
			'data-terminay-bot-sessions-trigger',
			betaId ?? '',
		);
		await expect(rows).toHaveCount(1);
		await expect(rows).toContainText('Beta check');

		// A trigger that never ran keeps its filter and says nothing matches.
		const gamma = await newTrigger(tab, 'Gamma check', 'check gamma');
		await triggerSessions(gamma);
		await expect(chip).toContainText('Gamma check');
		await expect(rows).toHaveCount(0);
		await expect(
			tab.locator('[data-terminay-bot-panel="sessions"]'),
		).toContainText('No sessions match.');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('trigger-sessions-empty.png'),
		});

		// Opening another trigger's session from the rail clears the filter.
		await chat(tab);
		await tab
			.locator('[data-terminay-bot-sess]')
			.filter({ hasText: 'Alpha check' })
			.click();
		await expect(
			tab.locator('[data-terminay-bot-panel="sessions"]'),
		).toBeVisible();
		await expect(chip).toHaveCount(0);
		await expect(
			tab.locator('[data-terminay-bot-session-row][data-selected]'),
		).toContainText('Alpha check');
	});

	// @covers terminay-bots: Active recent sessions marked as live
	test('a new message completes while an older execution is held, and the held session stays pinned at the top', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Wagtail'));
		await send(tab, 'hold');
		await expect(tab.locator('[data-terminay-bot-stop]')).toBeVisible({
			timeout: 30000,
		});
		await send(tab, 'next');
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'secret',
			{ timeout: 30000 },
		);
		await expect(tab.locator('[data-terminay-bot-sess]')).toHaveCount(2);
		await send(tab, 'later');
		await expect(tab.locator('[data-terminay-bot-sess]')).toHaveCount(3, {
			timeout: 30000,
		});
		await expect(tab.locator('[data-terminay-bot-stop]')).toHaveCount(1);

		// The held session is the oldest, yet it is pinned above the newer
		// finished ones, which keep newest-first order beneath it.
		const rows = tab.locator('.bots-sesslist > li');
		const states = tab.locator('[data-terminay-bot-sess-state]');
		await expect(rows.nth(0)).toHaveAttribute(
			'data-terminay-bot-sess-active',
			'true',
		);
		await expect(states).toHaveText([/^Working/, /^Done/, /^Done/], {
			timeout: 30000,
		});
		const held = await rows.nth(0).getAttribute('data-terminay-bot-sess');
		expect(held).toBeTruthy();
		await expect(rows.nth(0).locator('[data-terminay-bot-stop]')).toBeVisible();
		await expect(tab.locator('[data-terminay-bot-sess-active]')).toHaveCount(1);

		// Only the live row's dot pulses, and not under reduced motion.
		const dotAnimation = (index: number) =>
			tab
				.locator('.bots-sess__dot')
				.nth(index)
				.evaluate((el) => getComputedStyle(el).animationName);
		expect(await dotAnimation(0)).toBe('bots-pulse');
		expect(await dotAnimation(1)).toBe('none');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('recent-sessions-active-pinned.png'),
		});
		await mainWindow.emulateMedia({ reducedMotion: 'reduce' });
		await expect.poll(() => dotAnimation(0)).toBe('none');
		await mainWindow.emulateMedia({ reducedMotion: 'no-preference' });

		// Once stopped, it drops into the ended group at its newest-first place.
		await tab.locator('[data-terminay-bot-stop]').click();
		await expect(tab.locator('[data-terminay-bot-stop]')).toHaveCount(0, {
			timeout: 30000,
		});
		await expect(states).toHaveText([/^Done/, /^Done/, /^Stopped/]);
		await expect(rows.nth(2)).toHaveAttribute(
			'data-terminay-bot-sess',
			held ?? '',
		);
		await expect(tab.locator('[data-terminay-bot-sess-active]')).toHaveCount(0);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('recent-sessions-after-stop.png'),
		});
	});

	test('the bot screen stays quiet until used: one-line composers, status in the header, one bot menu, and settings in a tab of their own', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(150_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		const tab = await chat(await createBot(mainWindow, 'Plover'));
		const header = tab.locator('[data-terminay-bot-header]');
		const form = tab.locator('[data-terminay-bot-composer-form]').first();
		const composer = form.locator('[data-terminay-bot-composer]');
		const shot = (name: string) =>
			reviewShot(mainWindow, {
				path: testInfo.outputPath(`${name}.png`),
				animations: 'disabled',
			});
		const line = await composer.evaluate((el) =>
			Number.parseFloat(getComputedStyle(el).lineHeight),
		);
		const height = () =>
			composer.evaluate((el) => el.getBoundingClientRect().height);

		// Empty and unfocused, the message box is one line with no controls,
		// and Clear chat and the status words are not in the composer.
		await expect.poll(height).toBeLessThan(1.5 * line);
		await expect(form.locator('[data-terminay-bot-attach]')).toBeHidden();
		await expect(form.locator('[data-terminay-bot-send]')).toBeHidden();
		await expect(tab.getByRole('button', { name: 'Clear chat' })).toHaveCount(
			0,
		);
		await shot('quiet-folded');

		// Focusing opens it to three lines, with Attach as a bare paperclip.
		await composer.click();
		await expect.poll(height).toBeGreaterThan(2.9 * line);
		const attach = form.locator('[data-terminay-bot-attach]');
		await expect(attach).toBeVisible();
		await expect(attach).toHaveAccessibleName('Attach files');
		await expect(attach).toHaveText('');
		await expect(form.locator('[data-terminay-bot-send]')).toBeVisible();
		await shot('quiet-open');

		// Leaving it empty folds it; a draft keeps it open.
		await header.locator('[data-terminay-bot-name]').click();
		await expect.poll(height).toBeLessThan(1.5 * line);
		await composer.fill('a draft');
		await header.locator('[data-terminay-bot-name]').click();
		await expect(form.locator('[data-terminay-bot-send]')).toBeVisible();
		await composer.fill('');

		// The header says what the bot is doing where the agent line was, and
		// has no Disable bot or Chat/Configure switch.
		await expect(header.locator('[data-terminay-bot-agent-line]')).toHaveCount(
			0,
		);
		await expect(
			header.getByRole('button', { name: 'Disable bot' }),
		).toHaveCount(0);
		await expect(header.locator('[data-terminay-bot-mode-button]')).toHaveCount(
			0,
		);
		await send(tab, 'hold');
		const status = header.locator('[data-terminay-bot-status-line]');
		await expect(status).toHaveText('Working · 1 session active', {
			timeout: 30_000,
		});

		// One cog opens the bot menu, joined to it.
		const menuButton = header.locator('[data-terminay-bot-menu]');
		await expect(menuButton).toHaveAccessibleName('Bot menu');
		await menuButton.click();
		const menu = mainWindow.getByRole('menu', { name: 'Bot menu' });
		await expectBleedsIntoButton(menuButton, menu, 'bot menu');
		await expect(menu.locator('.tds-item-label')).toHaveText([
			'Bot settings',
			'Clear all unreads',
			'Hide tool calls',
			'Stop all sessions',
			'Disable bot',
			'Clear chat…',
		]);
		await shot('quiet-menu');

		// Stop all sessions stops the held one.
		await menu.getByRole('menuitem', { name: /Stop all sessions/ }).click();
		await expect(status).not.toContainText('active', { timeout: 30_000 });

		// Bot settings opens the bot's settings in a tab of their own, and the
		// chat's tab stays open.
		await menuButton.click();
		await menu.getByRole('menuitem', { name: /Bot settings/ }).click();
		await expect(homeTabChip(mainWindow, 'bot-settings:')).toHaveCount(1);
		await expect(homeTabChip(mainWindow, 'bot-settings:')).toContainText(
			'Plover settings',
		);
		await expect(homeTabChip(mainWindow, 'bot:')).toHaveCount(1);
		const settingsTab = frontHomeTab(mainWindow);
		await expect(
			settingsTab.locator('[data-terminay-bot-config-tab="profile"]'),
		).toBeVisible();
		await expect(
			settingsTab.locator('[data-terminay-bot-sidebar-toggle]'),
		).toHaveCount(0);
		await shot('quiet-settings-tab');
	});

	test('the composer grows with its text to a maximum, then scrolls, and shrinks when sent', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		const tab = await chat(await createBot(mainWindow, 'Heron'));
		const composer = tab.locator('[data-terminay-bot-composer]');
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		const box = () =>
			composer.evaluate((el) => ({
				height: el.getBoundingClientRect().height,
				scrolls: el.scrollHeight > el.clientHeight + 1,
				line: Number.parseFloat(getComputedStyle(el).lineHeight),
			}));
		const shot = (name: string) =>
			reviewShot(tab.locator('[data-terminay-bot-composer-form]'), {
				path: testInfo.outputPath(`${name}.png`),
			});
		// Heights are written as whole pixels, so allow rounding.
		const near = (target: number) =>
			expect
				.poll(async () => Math.abs((await box()).height - target))
				.toBeLessThan(2);
		const lines = (count: number) =>
			Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');

		// Empty and focused: three lines, nothing to scroll.
		await composer.click();
		await expect(
			tab.locator('[data-terminay-bot-composer-form]'),
		).toHaveAttribute('data-folded', 'false');
		await expect
			.poll(async () => (await box()).height)
			.toBeGreaterThan(2.9 * 19.5);
		const empty = await box();
		expect(empty.line).toBeCloseTo(19.5, 0);
		expect(Math.abs(empty.height - 3 * empty.line)).toBeLessThan(2);
		expect(empty.scrolls).toBe(false);
		await shot('composer-empty');

		// Shift+Enter adds lines and grows the box; nothing is sent.
		await composer.click();
		for (let i = 1; i <= 5; i++) {
			if (i > 1) await mainWindow.keyboard.press('Shift+Enter');
			await mainWindow.keyboard.type(`line ${i}`);
		}
		await expect(composer).toHaveValue(lines(5));
		await near(5 * empty.line);
		expect((await box()).scrolls).toBe(false);
		await expect(transcript.locator('.bots-msg')).toHaveCount(0);
		await shot('composer-grown');

		// One long line wraps and grows the box.
		await composer.fill('');
		await composer.fill('wrap '.repeat(400).trim());
		await expect
			.poll(async () => (await box()).height)
			.toBeGreaterThan(4 * empty.line);

		// Forty inserted lines stop at twelve, then scroll.
		await composer.fill('');
		await composer.click();
		await mainWindow.keyboard.insertText(lines(40));
		await near(12 * empty.line);
		expect((await box()).scrolls).toBe(true);
		await composer.evaluate((el) => {
			el.scrollTop = el.scrollHeight;
		});
		await shot('composer-max');

		// A short window lowers the maximum to 40vh with no text change.
		await mainWindow.setViewportSize({ width: 1280, height: 400 });
		await near(160);
		expect((await box()).scrolls).toBe(true);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await near(12 * empty.line);

		// Delete the selected tail of the draft. Using Backspace keeps this
		// step a single edit even if layout is still processing the resize.
		const deleteTail = async (kept: string) => {
			await composer.focus();
			await composer.evaluate((element, from) => {
				const input = element as HTMLTextAreaElement;
				input.setSelectionRange(from, input.value.length);
			}, kept.length);
			await composer.press('Backspace');
			await expect(composer).toHaveValue(kept);
		};
		await deleteTail(lines(4));
		await near(4 * empty.line);
		await deleteTail(lines(2));
		await near(3 * empty.line);
		await deleteTail('');
		await near(empty.height);

		// Narrowing re-wraps the text and grows the box.
		await composer.fill('narrow '.repeat(60).trim());
		const wide = (await box()).height;
		await tab.locator('[data-terminay-bot-composer-form]').evaluate((el) => {
			(el as HTMLElement).style.width = '320px';
		});
		await expect
			.poll(async () => (await box()).height)
			.toBeGreaterThan(wide + empty.line);
		await tab.locator('[data-terminay-bot-composer-form]').evaluate((el) => {
			(el as HTMLElement).style.width = '';
		});
		await near(wide);

		// A multi-line draft comes back at its height.
		await composer.fill(lines(6));
		await near(6 * empty.line);
		await openBots(mainWindow);
		await openBotChat(mainWindow, 'Heron');
		await expect(composer).toHaveValue(lines(6));
		await near(6 * empty.line);

		// Enter sends and the box returns to three lines.
		await composer.press('Enter');
		await expect(transcript).toContainText('line 6', { timeout: 30_000 });
		await expect(composer).toHaveValue('');
		await near(empty.height);
	});

	test('images are attached by button, paste and drop, refused when invalid, and sent inline', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Magpie'));
		const composer = tab.locator('[data-terminay-bot-composer]');
		const form = tab.locator('[data-terminay-bot-composer-form]');
		const thumbs = tab.locator(
			'[data-terminay-bot-pending-images] [data-terminay-bot-pending-kind="image"]',
		);
		const refusal = tab.locator('[data-terminay-bot-attach-error]');
		const shot = async (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });
		const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');
		// Real PNGs, drawn in the renderer, so thumbnails have something to show.
		const png = async (color: string): Promise<Buffer> =>
			Buffer.from(
				await mainWindow.evaluate((fill) => {
					const canvas = document.createElement('canvas');
					canvas.width = 160;
					canvas.height = 100;
					const g = canvas.getContext('2d')!;
					g.fillStyle = fill;
					g.fillRect(0, 0, 160, 100);
					g.fillStyle = '#fff';
					g.font = 'bold 28px sans-serif';
					g.fillText('IMG', 50, 60);
					return canvas.toDataURL('image/png').split(',')[1]!;
				}, color),
				'base64',
			);
		const transfer = (
			target: Locator,
			kind: 'paste' | 'drop',
			file: { name: string; type: string; base64: string },
		) =>
			target.evaluate(
				(el, { kind, file }) => {
					const bytes = Uint8Array.from(atob(file.base64), (c) =>
						c.charCodeAt(0),
					);
					const data = new DataTransfer();
					data.items.add(new File([bytes], file.name, { type: file.type }));
					if (kind === 'paste')
						el.dispatchEvent(
							new ClipboardEvent('paste', {
								clipboardData: data,
								bubbles: true,
								cancelable: true,
							}),
						);
					else {
						for (const type of ['dragenter', 'dragover', 'drop'])
							el.dispatchEvent(
								new DragEvent(type, {
									dataTransfer: data,
									bubbles: true,
									cancelable: true,
								}),
							);
					}
				},
				{ kind, file },
			);

		// Attach with the paperclip button, through the file picker.
		// The composer opens, and shows its controls, when focused.
		await tab.locator('[data-terminay-bot-composer]').first().focus();
		const chooser = mainWindow.waitForEvent('filechooser');
		await tab.locator('[data-terminay-bot-attach]').first().click();
		await (await chooser).setFiles({
			name: 'blue.png',
			mimeType: 'image/png',
			buffer: await png('#3b82f6'),
		});
		await expect(thumbs).toHaveCount(1);
		// Paste a screenshot; plain-text paste still reaches the draft.
		await transfer(composer, 'paste', {
			name: 'image.png',
			type: 'image/png',
			base64: (await png('#e8b931')).toString('base64'),
		});
		await expect(thumbs).toHaveCount(2);
		await expect(
			tab.getByRole('button', { name: 'Remove pasted-1.png' }),
		).toBeVisible();
		await composer.fill('');
		await composer.focus();
		await mainWindow.keyboard.insertText('typed text');
		await expect(composer).toHaveValue('typed text');
		// Drop an image onto the composer.
		await transfer(form, 'drop', {
			name: 'green.png',
			type: 'image/png',
			base64: (await png('#45c874')).toString('base64'),
		});
		await expect(thumbs).toHaveCount(3);
		await shot('composer-pending-images');

		// An oversized image asks and can be removed; an oversized file is refused.
		const input = tab.locator('[data-terminay-bot-attach-input]');
		await input.setInputFiles({
			name: 'huge.png',
			mimeType: 'image/png',
			buffer: Buffer.concat([pngHeader, Buffer.alloc(2 * 1024 * 1024)]),
		});
		const asks = tab.locator('[data-terminay-bot-pending-asks]');
		await expect(asks).toHaveCount(1);
		await expect(tab.locator('[data-terminay-bot-send]')).toBeDisabled();
		await expect(
			asks.locator('[data-terminay-bot-image-original]'),
		).toBeEnabled();
		await shot('composer-large-image');
		await tab.getByRole('button', { name: 'Remove huge.png' }).click();
		await expect(asks).toHaveCount(0);
		await expect(thumbs).toHaveCount(3);
		await input.setInputFiles({
			name: 'huge.zip',
			mimeType: 'application/zip',
			buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
		});
		await expect(refusal).toContainText('Files must be 5 MiB');
		await expect(thumbs).toHaveCount(3);
		await input.setInputFiles({
			name: 'red.png',
			mimeType: 'image/png',
			buffer: await png('#ee6258'),
		});
		await expect(thumbs).toHaveCount(4);
		await input.setInputFiles({
			name: 'fifth.png',
			mimeType: 'image/png',
			buffer: await png('#a3abb9'),
		});
		await expect(refusal).toContainText('at most 4');
		await expect(thumbs).toHaveCount(4);
		await shot('composer-refusal');

		// Removing a thumbnail drops that image.
		for (const name of ['red.png', 'green.png', 'pasted-1.png'])
			await tab.getByRole('button', { name: `Remove ${name}` }).click();
		await expect(thumbs).toHaveCount(1);

		// A send the server refuses (its name is too long to store) leaves the
		// composer empty at once and shows the message as not sent, with the
		// reason, Retry and Discard.
		const longName = `${'n'.repeat(300)}.png`;
		await input.setInputFiles({
			name: longName,
			mimeType: 'image/png',
			buffer: await png('#a3abb9'),
		});
		await expect(thumbs).toHaveCount(2);
		await tab.locator('[data-terminay-bot-send]').click();
		await expect(composer).toHaveValue('');
		await expect(thumbs).toHaveCount(0);
		const failed = tab.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		await expect(
			failed.locator('[data-terminay-bot-chat-error]'),
		).toContainText('file name');
		await expect(failed).toContainText('typed text');
		await shot('chat-message-not-sent');
		await failed.locator('[data-terminay-bot-outgoing-discard]').click();
		await expect(tab.locator('[data-terminay-bot-outgoing]')).toHaveCount(0);

		// An image-only message posts with Enter and shows the image inline.
		await input.setInputFiles({
			name: 'blue.png',
			mimeType: 'image/png',
			buffer: await png('#3b82f6'),
		});
		await expect(thumbs).toHaveCount(1);
		await expect(tab.locator('[data-terminay-bot-send]')).toBeEnabled();
		await composer.press('Enter');
		await expect(thumbs).toHaveCount(0);
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript.locator('img[alt="blue.png"]')).toBeVisible({
			timeout: 30_000,
		});
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await expect(tab.locator('[data-terminay-bot-send]')).toBeDisabled();
		await shot('chat-image-sent');
	});

	// @covers bot-message-log: Large images ask before they are sent
	test('a large image is resized to fit or sent as it is', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		// Encoding and sending several megabytes takes over 20s on a busy runner.
		test.setTimeout(120_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Jay'));
		const input = tab.locator('[data-terminay-bot-attach-input]');
		const send = tab.locator('[data-terminay-bot-send]');
		const asks = tab.locator('[data-terminay-bot-pending-asks]');
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const shot = (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });
		// Noise does not compress, so these PNGs are over 2 MiB.
		const noise = async (width: number, height: number): Promise<Buffer> =>
			Buffer.from(
				await mainWindow.evaluate(
					({ width, height }) => {
						const canvas = document.createElement('canvas');
						canvas.width = width;
						canvas.height = height;
						const g = canvas.getContext('2d')!;
						const image = g.createImageData(width, height);
						for (let i = 0; i < image.data.length; i++)
							image.data[i] = i % 4 === 3 ? 255 : Math.random() * 256;
						g.putImageData(image, 0, 0);
						return canvas.toDataURL('image/png').split(',')[1]!;
					},
					{ width, height },
				),
				'base64',
			);
		const original = await noise(1300, 900);
		expect(original.length).toBeGreaterThan(2 * 1024 * 1024);
		expect(original.length).toBeLessThan(7 * 1024 * 1024);
		await input.setInputFiles([
			{ name: 'shrink.png', mimeType: 'image/png', buffer: original },
			{ name: 'keep.png', mimeType: 'image/png', buffer: original },
			{
				name: 'too-big.png',
				mimeType: 'image/png',
				buffer: Buffer.concat([original, Buffer.alloc(5 * 1024 * 1024)]),
			},
		]);
		await expect(asks).toHaveCount(3);
		await expect(send).toBeDisabled();
		const tooBig = asks.filter({ hasText: 'too-big.png' });
		await expect(
			tooBig.locator('[data-terminay-bot-image-original]'),
		).toBeDisabled();
		await expect(tooBig).toContainText('over 7 MiB');
		await shot('large-image-choices');
		await tab.getByRole('button', { name: 'Remove too-big.png' }).click();
		await asks
			.filter({ hasText: 'shrink.png' })
			.locator('[data-terminay-bot-image-resize]')
			.click();
		await expect(asks).toHaveCount(1);
		await expect(send).toBeDisabled();
		await asks.locator('[data-terminay-bot-image-original]').click();
		await expect(asks).toHaveCount(0);
		await expect(send).toBeEnabled();
		await shot('large-image-answered');
		await send.click();
		// Both arrive: the resized one under its actual type, the other as it was.
		for (const name of ['shrink.webp', 'keep.png']) {
			const image = transcript.locator(`img[alt="${name}"]`);
			await expect(image).toBeVisible({ timeout: 30_000 });
		}
		const sizeOf = (name: string) =>
			transcript.locator(`img[alt="${name}"]`).evaluate((el) =>
				fetch((el as HTMLImageElement).src)
					.then((response) => response.arrayBuffer())
					.then((bytes) => bytes.byteLength),
			);
		expect(await sizeOf('keep.png')).toBe(original.length);
		expect(await sizeOf('shrink.webp')).toBeLessThanOrEqual(2 * 1024 * 1024);
		await shot('large-image-sent');
	});

	// @covers bot-message-log: Image attachments show as fixed-size thumbnails
	test('an attached image keeps its size when the window or the message box changes height', async ({
		electronApp,
		mainWindow,
		tempDir,
	}) => {
		test.setTimeout(180_000);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Heron'));
		const [image] = await sendPictures(tab, 'Look at this', {
			portrait: [600, 1200],
		});
		const messages = tab.locator('.bots-msgs');
		const height = () => messages.evaluate((el) => el.clientHeight);
		const size = await shownSize(image!);
		const tall = await height();

		await mainWindow.setViewportSize({ width: 1280, height: 560 });
		await expect.poll(height).toBeLessThan(tall - 100);
		expect(await shownSize(image!), 'in a shorter window').toBe(size);

		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await expect.poll(height).toBe(tall);
		await tab
			.locator('[data-terminay-bot-composer]')
			.fill(Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n'));
		await expect.poll(height).toBeLessThan(tall - 60);
		expect(await shownSize(image!), 'above a longer draft').toBe(size);

		const zoom = (label: string) =>
			electronApp.evaluate(({ Menu }, itemLabel) => {
				Menu.getApplicationMenu()
					?.items.find((item) => item.label === 'View')
					?.submenu?.items.find((item) => item.label === itemLabel)
					?.click();
			}, label);
		const words = tab.locator('.bots-msgs .bots-msg__body--plain').first();
		const letters = () =>
			words.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
		const unzoomed = await letters();
		await zoom('Zoom in');
		await expect.poll(letters).toBeGreaterThan(unzoomed);
		expect(await shownSize(image!), 'zoomed in').toBe(size);
		await zoom('Reset zoom');

		expect(size).toBe('50x100');
	});

	// @covers bot-message-log: Image attachments show as fixed-size thumbnails
	test('attached images are thumbnails on one line that wraps, and open full size', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(300_000);
		await mainWindow.setViewportSize({ width: 1280, height: 850 });
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await setDeviceAppearance(mainWindow, 'dark');
		await chat(await createBot(mainWindow, 'Heron'));
		const chatId = await frontHomeTabId(mainWindow);
		const tab = mainWindow.locator(
			`[data-terminay-home-tab-panel="${chatId}"]`,
		);
		// A change of appearance fades, so a picture waits for it to finish.
		const shot = async (name: string) => {
			if (!process.env.BOTS_UI_SCREENSHOTS) return;
			await mainWindow.evaluate(() =>
				Promise.allSettled(
					document
						.getAnimations()
						.filter(
							(each) => each.effect?.getComputedTiming().iterations !== Infinity,
						)
						.map((each) => each.finished),
				),
			);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath('thumbnails', `${name}.png`),
			});
		};
		// Read a whole row in one layout pass. While the chat scrolls to a new
		// message, separate boundingBox calls can see different scroll offsets.
		const tops = async (prefix: 'three' | 'four') => {
			const pictures = tab.locator(
				`.bots-msgs [data-terminay-bot-row] img[alt^="${prefix}-"]`,
			);
			const positions = await pictures.evaluateAll((images) =>
				images.map((image) => Math.round(image.getBoundingClientRect().top)),
			);
			expect(positions).toHaveLength(prefix === 'three' ? 3 : 4);
			return positions;
		};

		// Every shape: the longer side is 100px and the shape is the picture's own.
		// expect.soft, so one run of this test pictures every scenario.
		const shapes: [string, string, readonly [number, number], string][] = [
			['landscape', 'One landscape photo', [1200, 800], '100x67'],
			['portrait', 'One portrait photo', [800, 1200], '67x100'],
			['square', 'One square picture', [640, 640], '100x100'],
			['tiny', 'A tiny 16 by 16 icon', [16, 16], '100x100'],
			['huge', 'A huge 5000 by 3000 picture', [5000, 3000], '100x60'],
			['strip', 'A very long strip', [3000, 100], '100x32'],
			['ribbon', 'A very tall ribbon', [100, 3000], '32x100'],
		];
		for (const [name, text, size, shown] of shapes) {
			const [image] = await sendPictures(tab, text, { [name]: size });
			await image!.scrollIntoViewIfNeeded();
			expect.soft(await shownSize(image!), name).toBe(shown);
			await shot(`one-${name}`);
		}

		const three = await sendPictures(tab, 'Three pictures', {
			'three-a': [1200, 800],
			'three-b': [800, 1200],
			'three-c': [640, 640],
		});
		await three[2]!.scrollIntoViewIfNeeded();
		await shot('three-wide-dark');
		expect.soft(new Set(await tops('three')).size, 'three on one line').toBe(1);

		// Four is the most a message carries.
		const four = await sendPictures(tab, 'Four pictures', {
			'four-a': [1600, 900],
			'four-b': [900, 1600],
			'four-c': [1000, 1000],
			'four-d': [1500, 1000],
		});
		await four[3]!.scrollIntoViewIfNeeded();
		await shot('four-wide-dark');
		expect.soft(new Set(await tops('four')).size, 'four on one line').toBe(1);

		// A bot's own picture is a thumbnail too.
		const files = path.join(fakeRoot(tempDir), 'attachments');
		await mkdir(files, { recursive: true });
		await writeFile(
			path.join(files, 'bot-chart.png'),
			await drawnPicture(mainWindow, 1000, 500, 280),
		);
		await send(tab, 'post-file:bot-chart.png');
		const botImage = tab.locator(
			'.bots-msgs [data-terminay-bot-row] img[alt="bot-chart.png"]',
		);
		await expect(botImage).toBeVisible({ timeout: 30_000 });
		await botImage.scrollIntoViewIfNeeded();
		await shot('bot-posted-dark');
		expect.soft(await shownSize(botImage), 'a bot picture').toBe('100x50');

		await setDeviceAppearance(mainWindow, 'light');
		await four[3]!.scrollIntoViewIfNeeded();
		await shot('four-wide-light');

		// A phone's width: the line wraps inside the message.
		await mainWindow.setViewportSize({ width: 390, height: 844 });
		await four[3]!.scrollIntoViewIfNeeded();
		await shot('four-narrow-light');
		await setDeviceAppearance(mainWindow, 'dark');
		await four[3]!.scrollIntoViewIfNeeded();
		await shot('four-narrow-dark');
		expect
			.soft(new Set(await tops('four')).size, 'four wrap at 390px')
			.toBeGreaterThan(1);
		for (const image of four) {
			const box = (await image.boundingBox())!;
			expect.soft(box.x + box.width, 'inside the window').toBeLessThan(390);
		}
		await mainWindow.setViewportSize({ width: 1280, height: 850 });

		// In a thread the same message shows the same thumbnails.
		const row = tab
			.locator('.bots-msgs [data-terminay-bot-row]')
			.filter({ has: mainWindow.locator('img[alt="four-a.png"]') });
		await row.hover();
		await row.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		// Each attachment that resolves replaces the message's entire Markdown
		// subtree. A visible thumbnail can detach before it is measured. Wait
		// for all four pictures in this message to load in the same render.
		const threadPictures = panel.locator('.bots-md img[alt^="four-"]');
		await expect.poll(() => threadPictures.evaluateAll((pictures) =>
			pictures.filter((image) =>
				image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
			).length,
		)).toBe(4);
		const inThread = panel.locator('img[alt="four-b.png"]');
		await expect(inThread).toBeVisible();
		await shot('four-thread-dark');
		expect.soft(await shownSize(inThread), 'in a thread').toBe('56x100');

		// Clicking a thumbnail opens the picture itself.
		await four[0]!.click();
		const preview = frontHomeTab(mainWindow).locator(
			'[data-terminay-bot-attachment-preview="four-a.png"]',
		);
		await expect(preview).toBeVisible();
		const full = preview.locator('img').first();
		await expect(full).toBeVisible();
		await expect
			.poll(async () => (await full.boundingBox())?.width ?? 0)
			.toBeGreaterThan(400);
		await shot('opened-dark');
		await setDeviceAppearance(mainWindow, 'light');
		await shot('opened-light');
	});

	test('any file is attached as a chip, sent beside an image and downloaded intact', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Jackdaw'));
		const composer = tab.locator('[data-terminay-bot-composer]');
		const form = tab.locator('[data-terminay-bot-composer-form]');
		const pending = (kind: 'image' | 'file') =>
			tab.locator(
				`[data-terminay-bot-pending-images] [data-terminay-bot-pending-kind="${kind}"]`,
			);
		const input = tab.locator('[data-terminay-bot-attach-input]');
		const shot = async (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });
		const zip = Buffer.concat([
			Buffer.from('504b0304', 'hex'),
			Buffer.from('terminay zip payload '.repeat(4000)),
		]);
		const image = Buffer.from(
			await mainWindow.evaluate(() => {
				const canvas = document.createElement('canvas');
				canvas.width = 160;
				canvas.height = 100;
				const g = canvas.getContext('2d')!;
				g.fillStyle = '#7c5cff';
				g.fillRect(0, 0, 160, 100);
				g.fillStyle = '#fff';
				g.font = 'bold 28px sans-serif';
				g.fillText('IMG', 50, 60);
				return canvas.toDataURL('image/png').split(',')[1]!;
			}),
			'base64',
		);

		// The picker has no type filter; a zip shows as a chip with its size.
		// A file that becomes unreadable reports an inline error and keeps the composer usable.
		await form.evaluate((el) => {
			const file = new File(['unreadable'], 'gone.zip');
			file.slice = () => {
				const head = new Blob();
				head.arrayBuffer = async () => {
					throw new Error('File is no longer available');
				};
				return head;
			};
			const data = new DataTransfer();
			data.items.add(file);
			el.dispatchEvent(
				new DragEvent('drop', {
					dataTransfer: data,
					bubbles: true,
					cancelable: true,
				}),
			);
		});
		await expect(tab.locator('[data-terminay-bot-attach-error]')).toContainText(
			'could not be read',
		);
		await expect(pending('file')).toHaveCount(0);
		await expect(input).not.toHaveAttribute('accept', /.+/);
		// The composer opens, and shows its controls, when focused.
		await tab.locator('[data-terminay-bot-composer]').first().focus();
		const chooser = mainWindow.waitForEvent('filechooser');
		await tab.locator('[data-terminay-bot-attach]').first().click();
		await (await chooser).setFiles({
			name: 'logs.zip',
			mimeType: 'application/zip',
			buffer: zip,
		});
		await expect(pending('file')).toHaveCount(1);
		await expect(pending('file')).toContainText('logs.zip');
		await expect(pending('file')).toContainText('KB');
		// A dropped PDF is a chip too.
		await form.evaluate((el) => {
			const data = new DataTransfer();
			data.items.add(
				new File(['%PDF-1.7 report'], 'report.pdf', {
					type: 'application/pdf',
				}),
			);
			for (const type of ['dragenter', 'dragover', 'drop'])
				el.dispatchEvent(
					new DragEvent(type, {
						dataTransfer: data,
						bubbles: true,
						cancelable: true,
					}),
				);
		});
		await expect(pending('file')).toHaveCount(2);
		// A zip claiming to be a PNG is still a chip: content decides.
		await input.setInputFiles({
			name: 'x.png',
			mimeType: 'image/png',
			buffer: zip,
		});
		await expect(pending('file')).toHaveCount(3);
		await tab.getByRole('button', { name: 'Remove x.png' }).click();
		await tab.getByRole('button', { name: 'Remove report.pdf' }).click();
		await input.setInputFiles({
			name: 'purple.png',
			mimeType: 'image/png',
			buffer: image,
		});
		await expect(pending('image')).toHaveCount(1);
		await expect(pending('file')).toHaveCount(1);
		await composer.fill('Here are the logs');
		await shot('composer-image-and-zip');

		// Sent: the image inline and the zip as a download chip.
		await composer.press('Enter');
		await expect(pending('file')).toHaveCount(0);
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript.locator('img[alt="purple.png"]')).toBeVisible({
			timeout: 30_000,
		});
		const chip = transcript.locator('[data-terminay-bot-file-chip="logs.zip"]');
		await expect(chip).toBeVisible();
		await expect(chip).toContainText('KB');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		await shot('chat-image-and-zip-sent');

		// Activating the chip saves the exact bytes through the host save.
		const target = path.join(tempDir, 'saved-logs.zip');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({
				canceled: false,
				filePath,
			})) as typeof dialog.showSaveDialog;
		}, target);
		await chip.click();
		await expect
			.poll(async () =>
				existsSync(target) ? (await readFile(target)).length : 0,
			)
			.toBe(zip.length);
		expect((await readFile(target)).equals(zip)).toBe(true);
	});

	// @covers bot-message-log: Communication UI
	// @covers bot-message-log: Attachment preview tabs
	// @covers bot-message-log: Attachment previews open no other file
	// @covers workspace-dashboard: Home tab arrangement is per-device and remembered
	test('a previewable attachment opens a sandboxed preview tab, its download control still saves, and the tab is not restored', { tag: OWN_APP }, async ({
		electronApp,
		mainWindow,
		tempDir,
		userDataDir,
	}, testInfo) => {
		test.setTimeout(240_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await chat(await createBot(mainWindow, 'Magpie'));
		const chatId = await frontHomeTabId(mainWindow);
		const tab = mainWindow.locator(
			`[data-terminay-home-tab-panel="${chatId}"]`,
		);
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const shots = path.join(testInfo.outputDir, 'preview-message-attachments');
		const shot = (name: string) =>
			reviewShot(mainWindow, { path: path.join(shots, `${name}.png`) });
		const backToChat = async () => {
			await homeTabChip(mainWindow, 'bot:').click();
			await expect(tab).toHaveAttribute(
				'data-terminay-home-tab-visible',
				'true',
			);
		};
		const preview = frontHomeTab(mainWindow);
		const previewPage = () =>
			preview
				.frameLocator('.file-preview-html__frame:not([hidden])')
				.frameLocator('iframe');
		const files = path.join(fakeRoot(tempDir), 'attachments');
		await mkdir(files, { recursive: true });
		const html = `<!doctype html><html><body>
<h1 id="heading">Rack 3D</h1>
<p id="script">script did not run</p>
<p id="fetch">pending</p>
<script>
document.getElementById('script').textContent = 'script ran';
fetch('https://terminay-external.invalid/data').then(
	() => { document.getElementById('fetch').textContent = 'reached'; },
	() => { document.getElementById('fetch').textContent = 'blocked'; },
);
</script>
</body></html>`;
		await writeFile(path.join(files, 'rack.html'), html);
		await writeFile(
			path.join(files, 'thread.html'),
			'<h1 id="heading">Thread page</h1>',
		);
		const zip = Buffer.concat([
			Buffer.from('504b0304', 'hex'),
			Buffer.from('terminay zip payload '.repeat(200)),
		]);
		await writeFile(path.join(files, 'logs.zip'), zip);
		await writeFile(path.join(files, 'fake.pdf'), zip);
		await writeFile(path.join(files, 'report.pdf'), minimalPdf());
		await writeFile(
			path.join(files, 'chart.svg'),
			'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#3fb37f"/><script>parent.document.title = "svg ran"</script></svg>',
		);
		await writeFile(
			path.join(files, 'notes.md'),
			'# Notes\n\nSee [the other notes](other.md) and ![a picture](pic.png).\n',
		);
		await writeFile(
			path.join(files, 'dot.png'),
			Buffer.from(
				await mainWindow.evaluate(() => {
					const canvas = document.createElement('canvas');
					canvas.width = 80;
					canvas.height = 40;
					const g = canvas.getContext('2d')!;
					g.fillStyle = '#e8b931';
					g.fillRect(0, 0, 80, 40);
					return canvas.toDataURL('image/png').split(',')[1]!;
				}),
				'base64',
			),
		);

		// An HTML file is a chip whose name opens a preview and whose arrow
		// downloads; its page runs in the sandbox with no network.
		await send(tab, 'post-file:rack.html');
		const chip = transcript.locator(
			'[data-terminay-bot-file-chip="rack.html"]',
		);
		await expect(chip).toBeVisible({ timeout: 30_000 });
		await expect(
			chip.locator('[data-terminay-bot-file-open="rack.html"]'),
		).toHaveAccessibleName('Preview rack.html');
		await expect(
			chip.locator('[data-terminay-bot-file-download="rack.html"]'),
		).toHaveAccessibleName('Download rack.html');
		await chip.scrollIntoViewIfNeeded();
		await shot('chip');
		await chip.locator('[data-terminay-bot-file-open]').click();
		await expect(homeTabChip(mainWindow, 'bot-attachment:')).toHaveCount(1);
		await expect(homeTabChip(mainWindow, 'bot-attachment:')).toContainText(
			'rack.html',
		);
		await expect(
			preview.locator('[data-terminay-bot-attachment-preview="rack.html"]'),
		).toBeVisible();
		await expect(previewPage().locator('#heading')).toHaveText('Rack 3D', {
			timeout: 30_000,
		});
		await expect(previewPage().locator('#script')).toHaveText('script ran');
		await expect(previewPage().locator('#fetch')).toHaveText('blocked');
		await shot('html-preview-tab');

		// Activating it again brings the same tab forward.
		await backToChat();
		await chip.locator('[data-terminay-bot-file-open]').click();
		await expect(homeTabChip(mainWindow, 'bot-attachment:')).toHaveCount(1);
		await expect(
			preview.locator('[data-terminay-bot-attachment-preview="rack.html"]'),
		).toBeVisible();

		// The download control saves the exact bytes.
		await backToChat();
		const savedHtml = path.join(tempDir, 'saved-rack.html');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({
				canceled: false,
				filePath,
			})) as typeof dialog.showSaveDialog;
		}, savedHtml);
		await chip.locator('[data-terminay-bot-file-download]').click();
		await expect
			.poll(async () =>
				existsSync(savedHtml) ? await readFile(savedHtml, 'utf8') : '',
			)
			.toBe(html);
		await expect(homeTabChip(mainWindow, 'bot-attachment:')).toHaveCount(1);

		// A zip has no preview: the whole chip saves.
		await send(tab, 'post-file:logs.zip');
		const zipChip = transcript.locator(
			'[data-terminay-bot-file-chip="logs.zip"]',
		);
		await expect(zipChip).toBeVisible({ timeout: 30_000 });
		await expect(zipChip).toHaveAccessibleName('Download logs.zip');
		await expect(zipChip.locator('[data-terminay-bot-file-open]')).toHaveCount(
			0,
		);

		// A bot's inline image opens an image preview.
		await send(tab, 'post-file:dot.png');
		const dot = transcript.locator('img[alt="dot.png"]');
		await expect(dot).toBeVisible({ timeout: 30_000 });
		await expect(dot).toHaveAttribute('role', 'button');
		await dot.click();
		await expect(
			preview.locator('[data-terminay-bot-attachment-preview="dot.png"]'),
		).toBeVisible();
		await expect
			.poll(() =>
				preview
					.locator('.file-preview-image__asset')
					.evaluate((img: HTMLImageElement) => img.naturalWidth),
			)
			.toBe(80);

		// An SVG is an image: it is drawn, and its script never runs.
		await backToChat();
		const title = await mainWindow.title();
		await send(tab, 'post-file:chart.svg');
		await transcript
			.locator('[data-terminay-bot-file-open="chart.svg"]')
			.click({ timeout: 30_000 });
		await expect
			.poll(() =>
				preview
					.locator('.file-preview-image__asset')
					.evaluate((img: HTMLImageElement) => img.naturalWidth),
			)
			.toBe(120);
		expect(await mainWindow.title()).toBe(title);

		// Markdown renders, and a relative link or image reaches nothing.
		await backToChat();
		await send(tab, 'post-file:notes.md');
		await transcript
			.locator('[data-terminay-bot-file-open="notes.md"]')
			.click({ timeout: 30_000 });
		const markdown = preview.locator('.file-preview-markdown');
		await expect(markdown.locator('h1')).toHaveText('Notes');
		const tabsBefore = await mainWindow
			.locator('[data-terminay-home-tab]')
			.count();
		await markdown.getByText('the other notes').click();
		await expect(mainWindow.locator('[data-terminay-home-tab]')).toHaveCount(
			tabsBefore,
		);
		await expect(frontHomeTab(mainWindow)).toHaveAttribute(
			'data-terminay-home-tab-panel',
			/^bot-attachment:/,
		);

		// A PDF renders its first page.
		await backToChat();
		await send(tab, 'post-file:report.pdf');
		await transcript
			.locator('[data-terminay-bot-file-open="report.pdf"]')
			.click({ timeout: 30_000 });
		await expect
			.poll(
				() =>
					preview.locator('.file-preview-pdf canvas').evaluate((canvas) => {
						const c = canvas as HTMLCanvasElement;
						const g = c.getContext('2d');
						if (!g || c.width === 0) return false;
						const [r, gr, b] = g.getImageData(
							Math.floor(c.width / 2),
							Math.floor(c.height / 2),
							1,
							1,
						).data;
						return gr! > r! && gr! > b!;
					}),
				{ timeout: 30_000 },
			)
			.toBe(true);

		// A file named .pdf that is not one says so, and still downloads.
		await backToChat();
		await send(tab, 'post-file:fake.pdf');
		await transcript
			.locator('[data-terminay-bot-file-open="fake.pdf"]')
			.click({ timeout: 30_000 });
		await expect(preview).toContainText("This file can't be previewed.");
		const savedFake = path.join(tempDir, 'saved-fake.pdf');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({
				canceled: false,
				filePath,
			})) as typeof dialog.showSaveDialog;
		}, savedFake);
		await preview.locator('[data-terminay-bot-attachment-download]').click();
		await expect
			.poll(async () =>
				existsSync(savedFake) ? (await readFile(savedFake)).length : 0,
			)
			.toBe(zip.length);
		expect((await readFile(savedFake)).equals(zip)).toBe(true);

		// A reply's chip in a thread opens a preview too.
		await backToChat();
		const root = transcript
			.locator(':scope > .bots-msg')
			.filter({
				has: mainWindow.locator('[data-terminay-bot-file-chip="rack.html"]'),
			})
			.first();
		await root.hover();
		await root.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		await expect(panel).toBeVisible();
		const panelComposer = panel.locator('[data-terminay-bot-composer]');
		await panelComposer.fill('post-file:thread.html');
		await panelComposer.press('Enter');
		const before = await homeTabChip(mainWindow, 'bot-attachment:').count();
		await panel
			.locator('[data-terminay-bot-file-open="thread.html"]')
			.click({ timeout: 30_000 });
		await expect(homeTabChip(mainWindow, 'bot-attachment:')).toHaveCount(
			before + 1,
		);
		await expect(previewPage().locator('#heading')).toHaveText('Thread page', {
			timeout: 30_000,
		});

		// Preview tabs are passing looks: a relaunch does not bring them back.
		await electronApp.close();
		const relaunched = await launchDesktopApp({
			tempDir,
			userDataDir,
			testInfo,
		});
		try {
			const window = await prepareWindow(
				await relaunched.electronApp.firstWindow(),
			);
			await expect(homeTabChip(window, 'bot:')).toHaveCount(1, {
				timeout: 30_000,
			});
			await expect(homeTabChip(window, 'bot-attachment:')).toHaveCount(0);
		} finally {
			await relaunched.close().catch(() => undefined);
		}
	});

	// @covers bot-message-log: Saved attachments can be revealed or opened
	// @covers agent-status-and-sidebar: Saved file notification rows
	// @covers agent-status-and-sidebar: Dismissing notifications
	// @covers workspace-dashboard: Home overview section
	test('a saved attachment is a notification that shows the file in its folder or opens it', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		await chat(await createBot(mainWindow, 'Rook'));
		const chatId = await frontHomeTabId(mainWindow);
		const tab = mainWindow.locator(
			`[data-terminay-home-tab-panel="${chatId}"]`,
		);
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const shots = path.join(testInfo.outputDir, 'preview-message-attachments');
		const files = path.join(fakeRoot(tempDir), 'attachments');
		await mkdir(files, { recursive: true });
		await writeFile(path.join(files, 'rack.html'), '<h1>Rack</h1>');
		await writeFile(
			path.join(files, 'logs.zip'),
			Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(64, 1)]),
		);
		await electronApp.evaluate(({ shell }) => {
			const calls: string[][] = [];
			(globalThis as { shellCalls?: string[][] }).shellCalls = calls;
			shell.showItemInFolder = (target: string) => {
				calls.push(['reveal', target]);
			};
			shell.openPath = async (target: string) => {
				calls.push(['open', target]);
				return '';
			};
		});
		const shellCalls = () =>
			electronApp.evaluate(
				() => (globalThis as { shellCalls?: string[][] }).shellCalls ?? [],
			);
		const saveTo = (filePath: string | undefined) =>
			electronApp.evaluate(({ dialog }, target) => {
				dialog.showSaveDialog = (async () =>
					target === undefined
						? { canceled: true, filePath: '' }
						: {
								canceled: false,
								filePath: target,
							}) as typeof dialog.showSaveDialog;
			}, filePath);
		const bell = mainWindow.getByRole('button', { name: /^Notifications/ });
		const menu = mainWindow.getByRole('menu', { name: 'Notifications' });
		const count = mainWindow.locator('.notifications-count');
		const savedRow = (name: string) =>
			menu.locator(`[data-terminay-saved-file-notification="${name}"]`);

		await send(tab, 'post-file:rack.html');
		await send(tab, 'post-file:logs.zip');
		const htmlChip = transcript.locator(
			'[data-terminay-bot-file-chip="rack.html"]',
		);
		const zipChip = transcript.locator(
			'[data-terminay-bot-file-chip="logs.zip"]',
		);
		await expect(htmlChip).toBeVisible({ timeout: 30_000 });
		await expect(zipChip).toBeVisible({ timeout: 30_000 });
		// Start from an empty list, so the count is the saved rows alone.
		await bell.click();
		const clearAll = menu.getByRole('button', { name: 'Clear all' });
		// The bot's own message notifications can still arrive after a clear.
		await expect(async () => {
			if (await clearAll.count()) await clearAll.click({ timeout: 1_000 });
			await expect(count).toHaveCount(0, { timeout: 1_000 });
		}).toPass({ timeout: 20_000 });
		await mainWindow.keyboard.press('Escape');
		const countBefore = 0;

		// Cancelling the save adds nothing.
		await saveTo(undefined);
		await htmlChip.locator('[data-terminay-bot-file-download]').click();
		await expect(
			htmlChip.locator('[data-terminay-bot-file-download]'),
		).toBeEnabled();
		await bell.click();
		await expect(savedRow('rack.html')).toHaveCount(0);
		await mainWindow.keyboard.press('Escape');

		// A saved HTML file is a row counted in the header.
		const savedHtml = path.join(tempDir, 'Downloads', 'rack.html');
		await mkdir(path.dirname(savedHtml), { recursive: true });
		await saveTo(savedHtml);
		await htmlChip.locator('[data-terminay-bot-file-download]').click();
		await expect(count).toHaveText(String(countBefore + 1));
		await bell.click();
		const row = savedRow('rack.html');
		await expect(row).toContainText('File saved');
		await expect(row).toContainText('rack.html');
		await expect(row).toContainText('now');
		// Its actions are in More, as every row's are.
		const openMore = (name: string) =>
			savedRow(name).getByRole('button', { name: `More for ${name}` }).click();
		const reveal = mainWindow.locator('[data-terminay-saved-file-reveal]');
		const open = mainWindow.locator('[data-terminay-saved-file-open]');
		await openMore('rack.html');
		await expect(reveal).toHaveText(
			/^Show in (Finder|Explorer|Files)$/,
		);
		await expect(open).toHaveText(
			'Open in browser',
		);
		await mkdir(shots, { recursive: true });
		await reviewShot(mainWindow, {
			path: path.join(shots, 'saved-file-notification.png'),
		});

		// Its actions reach the saved file through the host, never the page.
		await reveal.click();
		await expect.poll(shellCalls).toEqual([['reveal', savedHtml]]);
		await openMore('rack.html');
		await open.click();
		await expect.poll(shellCalls).toEqual([
			['reveal', savedHtml],
			['open', savedHtml],
		]);

		// A file moved away says so instead of opening something else.
		await rename(savedHtml, `${savedHtml}.moved`);
		await openMore('rack.html');
		await reveal.click();
		await expect(row).toContainText('Moved or deleted');
		expect(await shellCalls()).toHaveLength(2);
		await mainWindow.keyboard.press('Escape');

		// A zip can be shown in its folder but not opened.
		await saveTo(path.join(tempDir, 'Downloads', 'logs.zip'));
		await zipChip.click();
		await expect(count).toHaveText(String(countBefore + 2));
		await bell.click();
		await openMore('logs.zip');
		await expect(reveal).toBeVisible();
		await expect(open).toHaveCount(0);
		// Escape closes the menu and leaves the list open.
		await mainWindow.keyboard.press('Escape');
		await expect(reveal).toHaveCount(0);
		await expect(savedRow('logs.zip')).toBeVisible();

		// Dismissing a row drops the count.
		await savedRow('logs.zip')
			.getByRole('button', { name: 'Dismiss logs.zip' })
			.click();
		await expect(savedRow('logs.zip')).toHaveCount(0);
		await expect(count).toHaveText(String(countBefore + 1));
		await mainWindow.keyboard.press('Escape');

		// Home's Notifications widget shows the row and its actions.
		await mainWindow.locator('[data-terminay-home-section-tab="home"]').click();
		const widgetRow = frontHomeTab(mainWindow).locator(
			'[data-terminay-home-saved-file="rack.html"]',
		);
		await expect(widgetRow).toBeVisible();
		await expect(widgetRow).toContainText('File saved');
		await widgetRow.getByRole('button', { name: 'More for rack.html' }).click();
		await expect(reveal).toBeVisible();
		await mainWindow.keyboard.press('Escape');
		await expect(reveal).toHaveCount(0);

		// Clear all takes saved rows with it.
		await bell.click();
		await menu.getByRole('button', { name: 'Clear all' }).click();
		await expect(savedRow('rack.html')).toHaveCount(0);
		await expect(widgetRow).toHaveCount(0);
	});

	// @covers bot-message-log: Inline video attachments
	test('videos play inline in bot, user and thread messages, with their download kept', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Starling'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const input = tab.locator('[data-terminay-bot-attach-input]').first();
		const composer = tab.locator('[data-terminay-bot-composer]').first();
		const player = (scope: Locator, name: string) =>
			scope.locator(`[data-terminay-bot-video="${name}"] video`);
		const playable = (video: Locator) =>
			expect
				.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState), {
					timeout: 30_000,
				})
				.toBeGreaterThanOrEqual(1);

		// A real WebM, recorded here so the test needs no binary fixture.
		const webm = Buffer.from(
			await mainWindow.evaluate(async () => {
				const canvas = document.createElement('canvas');
				canvas.width = 320;
				canvas.height = 180;
				const g = canvas.getContext('2d')!;
				const recorder = new MediaRecorder(canvas.captureStream(15), {
					mimeType: 'video/webm;codecs=vp8',
				});
				const chunks: Blob[] = [];
				recorder.ondataavailable = (event) => chunks.push(event.data);
				const stopped = new Promise((done) => {
					recorder.onstop = done;
				});
				recorder.start();
				for (let frame = 0; frame < 15; frame++) {
					g.fillStyle = `hsl(${frame * 24} 70% 45%)`;
					g.fillRect(0, 0, 320, 180);
					g.fillStyle = '#fff';
					g.font = 'bold 36px sans-serif';
					g.fillText('Terminay', 70, 100);
					await new Promise((next) => setTimeout(next, 66));
				}
				recorder.stop();
				await stopped;
				const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
				let text = '';
				for (const byte of bytes) text += String.fromCharCode(byte);
				return btoa(text);
			}),
			'base64',
		);
		const files = path.join(fakeRoot(tempDir), 'attachments');
		await mkdir(files, { recursive: true });
		await writeFile(path.join(files, 'clip.webm'), webm);
		// A recognised MP4 header with nothing playable behind it.
		await writeFile(
			path.join(files, 'broken.mp4'),
			Buffer.concat([
				Buffer.from([0, 0, 0, 24]),
				Buffer.from('ftypisom'),
				Buffer.alloc(2048, 7),
			]),
		);

		// A bot posts a video: an inline player that waits to be started.
		await send(tab, 'post-file:clip.webm');
		const video = player(transcript, 'clip.webm').first();
		await expect(video).toBeVisible({ timeout: 30_000 });
		await playable(video);
		expect(
			await video.evaluate((el: HTMLVideoElement) => ({
				controls: el.controls,
				loop: el.loop,
				muted: el.muted,
				inline: el.playsInline,
				autoplay: el.autoplay,
				paused: el.paused,
				blob: el.currentSrc.startsWith('blob:'),
			})),
		).toEqual({
			controls: true,
			loop: true,
			muted: true,
			inline: true,
			autoplay: false,
			paused: true,
			blob: true,
		});
		await video.evaluate((el: HTMLVideoElement) => el.play());
		await expect
			.poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
			.toBeGreaterThan(0);
		await video.evaluate((el: HTMLVideoElement) => el.pause());
		await video.scrollIntoViewIfNeeded();
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-inline-video.png'),
		});

		// Its download saves the exact bytes.
		const target = path.join(tempDir, 'saved-clip.webm');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({
				canceled: false,
				filePath,
			})) as typeof dialog.showSaveDialog;
		}, target);
		await transcript
			.locator('[data-terminay-bot-file-chip="clip.webm"]')
			.first()
			.click();
		await expect
			.poll(async () =>
				existsSync(target) ? (await readFile(target)).length : 0,
			)
			.toBe(webm.length);
		expect((await readFile(target)).equals(webm)).toBe(true);

		// Scrolled far away, a paused player lets go of its bytes and reloads.
		await transcript.evaluate((el) => {
			let scroller = el.parentElement as HTMLElement;
			while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY))
				scroller = scroller.parentElement as HTMLElement;
			const spacer = document.createElement('div');
			spacer.id = 'e2e-video-spacer';
			spacer.style.height = `${scroller.clientHeight * 8}px`;
			el.append(spacer);
			scroller.scrollTop = scroller.scrollHeight;
		});
		await expect(player(transcript, 'clip.webm')).toHaveCount(0);
		await transcript.evaluate((el) => {
			el.querySelector('#e2e-video-spacer')?.remove();
		});
		await video.scrollIntoViewIfNeeded().catch(() => undefined);
		await expect(player(transcript, 'clip.webm').first()).toBeVisible();
		await playable(player(transcript, 'clip.webm').first());

		// A tall video is shown whole: its frame takes the video's own shape.
		const tall = Buffer.from(
			await mainWindow.evaluate(async () => {
				const canvas = document.createElement('canvas');
				canvas.width = 180;
				canvas.height = 360;
				const g = canvas.getContext('2d')!;
				const recorder = new MediaRecorder(canvas.captureStream(15), {
					mimeType: 'video/webm;codecs=vp8',
				});
				const chunks: Blob[] = [];
				recorder.ondataavailable = (event) => chunks.push(event.data);
				const stopped = new Promise((done) => {
					recorder.onstop = done;
				});
				recorder.start();
				for (let frame = 0; frame < 10; frame++) {
					g.fillStyle = `hsl(${frame * 36} 70% 45%)`;
					g.fillRect(0, 0, 180, 360);
					await new Promise((next) => setTimeout(next, 66));
				}
				recorder.stop();
				await stopped;
				const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
				let text = '';
				for (const byte of bytes) text += String.fromCharCode(byte);
				return btoa(text);
			}),
			'base64',
		);
		await writeFile(path.join(files, 'tall.webm'), tall);
		await send(tab, 'post-file:tall.webm');
		const tallVideo = player(transcript, 'tall.webm').first();
		await expect(tallVideo).toBeVisible({ timeout: 30_000 });
		await playable(tallVideo);
		await expect
			.poll(() =>
				tallVideo.evaluate((el: HTMLVideoElement) => {
					const shown = el.getBoundingClientRect();
					const box = (el.parentElement as HTMLElement).getBoundingClientRect();
					return (
						Math.abs(shown.width / shown.height - 0.5) < 0.02 &&
						Math.abs(box.width / box.height - 0.5) < 0.02 &&
						shown.bottom <= box.bottom + 1 &&
						box.height <= window.innerHeight * 0.7 + 1
					);
				}),
			)
			.toBe(true);

		// A user's video plays too; its type comes from content, not its name.
		await input.setInputFiles({
			name: 'mine.bin',
			mimeType: 'text/plain',
			buffer: webm,
		});
		await composer.fill('My clip');
		await composer.press('Enter');
		await expect(player(transcript, 'mine.bin')).toBeVisible({
			timeout: 30_000,
		});
		await expect(transcript.locator('.bots-msg').last()).toContainText(
			'secret',
			{ timeout: 30_000 },
		);

		// A text file named like a video is only a download.
		await input.setInputFiles({
			name: 'fake.mp4',
			mimeType: 'video/mp4',
			buffer: Buffer.from('just some text'),
		});
		await composer.fill('Not a video');
		await composer.press('Enter');
		await expect(
			transcript.locator('[data-terminay-bot-file-chip="fake.mp4"]'),
		).toBeVisible({ timeout: 30_000 });
		await expect(
			transcript.locator('[data-terminay-bot-video="fake.mp4"]'),
		).toHaveCount(0);

		// A video that cannot be decoded falls back to its download chip.
		await send(tab, 'post-file:broken.mp4');
		const brokenChip = transcript.locator(
			'[data-terminay-bot-file-chip="broken.mp4"]',
		);
		await expect(brokenChip).toBeVisible({ timeout: 30_000 });
		await expect(
			transcript.locator('[data-terminay-bot-video="broken.mp4"]'),
		).toHaveCount(0, { timeout: 30_000 });

		// A reply in a thread plays the same way.
		const root = transcript.locator(':scope > .bots-msg').first();
		await root.hover();
		await root.locator('[data-terminay-bot-reply-in-thread]').click();
		const panel = tab.locator('[data-terminay-bot-thread]');
		const panelComposer = panel.locator('[data-terminay-bot-composer]');
		await panelComposer.fill('post-file:clip.webm');
		await panelComposer.press('Enter');
		const threaded = player(panel, 'clip.webm').last();
		await expect(threaded).toBeVisible({ timeout: 30_000 });
		await playable(threaded);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('thread-inline-video.png'),
		});
	});

	// @covers bot-message-log: Inline audio attachments
	test('audio plays in a mini player in bot and user messages, with its download', async ({
		electronApp,
		mainWindow,
		tempDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Nightingale'));
		const transcript = tab.locator('[data-terminay-bot-transcript]').first();
		const input = tab.locator('[data-terminay-bot-attach-input]').first();
		const composer = tab.locator('[data-terminay-bot-composer]').first();
		const card = (name: string) =>
			transcript.locator(`[data-terminay-bot-audio="${name}"]`).first();
		const element = (name: string) => card(name).locator('audio');
		const time = (name: string) => card(name).locator('.bots-audio__time');

		// Three seconds of 8 kHz mono 16-bit PCM, which every build decodes.
		const rate = 8000;
		const samples = rate * 3;
		const wav = Buffer.alloc(44 + samples * 2);
		wav.write('RIFF', 0, 'latin1');
		wav.writeUInt32LE(36 + samples * 2, 4);
		wav.write('WAVEfmt ', 8, 'latin1');
		wav.writeUInt32LE(16, 16);
		wav.writeUInt16LE(1, 20);
		wav.writeUInt16LE(1, 22);
		wav.writeUInt32LE(rate, 24);
		wav.writeUInt32LE(rate * 2, 28);
		wav.writeUInt16LE(2, 32);
		wav.writeUInt16LE(16, 34);
		wav.write('data', 36, 'latin1');
		wav.writeUInt32LE(samples * 2, 40);
		for (let i = 0; i < samples; i++)
			wav.writeInt16LE(
				Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 6000),
				44 + i * 2,
			);
		const files = path.join(fakeRoot(tempDir), 'attachments');
		await mkdir(files, { recursive: true });
		await writeFile(path.join(files, 'take.wav'), wav);

		// A bot posts a WAV: a compact player that waits to be started.
		await send(tab, 'post-file:take.wav');
		await expect(card('take.wav')).toBeVisible({ timeout: 30_000 });
		await expect(time('take.wav')).toHaveText('0:00 / 0:03', {
			timeout: 30_000,
		});
		expect(
			await element('take.wav').evaluate((el: HTMLAudioElement) => ({
				autoplay: el.autoplay,
				loop: el.loop,
				muted: el.muted,
				paused: el.paused,
				blob: el.currentSrc.startsWith('blob:'),
			})),
		).toEqual({
			autoplay: false,
			loop: false,
			muted: false,
			paused: true,
			blob: true,
		});
		await card('take.wav').scrollIntoViewIfNeeded();
		await reviewShot(card('take.wav'), {
			path: testInfo.outputPath('bot-audio-idle.png'),
		});

		// Play, then seek to the middle with the seek bar.
		await card('take.wav')
			.getByRole('button', { name: 'Play take.wav' })
			.click();
		await expect(
			card('take.wav').getByRole('button', { name: 'Pause take.wav' }),
		).toBeVisible();
		await expect
			.poll(() =>
				element('take.wav').evaluate((el: HTMLAudioElement) => el.currentTime),
			)
			.toBeGreaterThan(0.3);
		await card('take.wav')
			.getByRole('slider', { name: 'Seek take.wav' })
			.fill('1.5');
		await expect
			.poll(() =>
				element('take.wav').evaluate((el: HTMLAudioElement) => el.currentTime),
			)
			.toBeGreaterThanOrEqual(1.5);
		await expect(time('take.wav')).toContainText('/ 0:03');
		await reviewShot(card('take.wav'), {
			path: testInfo.outputPath('bot-audio-playing.png'),
		});
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('bot-audio-chat.png'),
		});

		// Leaving Chat stops the sound.
		await settings(tab);
		await chat(tab);
		await expect(card('take.wav')).toBeVisible({ timeout: 30_000 });
		await expect(
			card('take.wav').getByRole('button', { name: 'Play take.wav' }),
		).toBeVisible({ timeout: 30_000 });

		// Its download saves the exact bytes.
		const target = path.join(tempDir, 'saved-take.wav');
		await electronApp.evaluate(({ dialog }, filePath) => {
			dialog.showSaveDialog = (async () => ({
				canceled: false,
				filePath,
			})) as typeof dialog.showSaveDialog;
		}, target);
		await card('take.wav')
			.getByRole('button', { name: 'Download take.wav' })
			.click();
		await expect
			.poll(async () =>
				existsSync(target) ? (await readFile(target)).length : 0,
			)
			.toBe(wav.length);
		expect((await readFile(target)).equals(wav)).toBe(true);

		// A user's audio plays too; its type comes from content, not its name.
		await input.setInputFiles({
			name: 'voice.bin',
			mimeType: 'application/zip',
			buffer: wav,
		});
		await composer.fill('My voice note');
		await composer.press('Enter');
		await expect(card('voice.bin')).toBeVisible({ timeout: 30_000 });
		await expect(time('voice.bin')).toHaveText('0:00 / 0:03', {
			timeout: 30_000,
		});

		// Starting it pauses any other clip.
		await card('take.wav')
			.getByRole('button', { name: 'Play take.wav' })
			.click();
		await expect(
			card('take.wav').getByRole('button', { name: 'Pause take.wav' }),
		).toBeVisible();
		await card('voice.bin')
			.getByRole('button', { name: 'Play voice.bin' })
			.click();
		await expect(
			card('take.wav').getByRole('button', { name: 'Play take.wav' }),
		).toBeVisible();
		expect(
			await element('take.wav').evaluate((el: HTMLAudioElement) => el.paused),
		).toBe(true);
		await card('voice.bin')
			.getByRole('button', { name: 'Pause voice.bin' })
			.click();

		// A text file named like a song is only a download.
		await input.setInputFiles({
			name: 'song.mp3',
			mimeType: 'audio/mpeg',
			buffer: Buffer.from('just some text'),
		});
		await composer.fill('Not a song');
		await composer.press('Enter');
		await expect(
			transcript.locator('[data-terminay-bot-file-chip="song.mp3"]'),
		).toBeVisible({ timeout: 30_000 });
		await expect(
			transcript.locator('[data-terminay-bot-audio="song.mp3"]'),
		).toHaveCount(0);
	});

	test('a turn running when Terminay is killed comes back interrupted', { tag: OWN_APP }, async ({
		electronApp,
		mainWindow,
		tempDir,
		userDataDir,
	}, testInfo) => {
		test.setTimeout(180_000);
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Plover'));
		await send(tab, 'hold');
		await expect(tab.locator('[data-terminay-bot-stop]')).toBeVisible({
			timeout: 30_000,
		});
		// Stop shows while the turn is still queued; wait until the agent is
		// actually holding it.
		await expect
			.poll(
				async () =>
					(await readdir(fakeRoot(tempDir))).some((n) => n.startsWith('pid-')),
				{ timeout: 30_000 },
			)
			.toBe(true);

		// A crash, not a quit: a quit ends sessions cleanly as stopped.
		// The launched process can be a wrapper; kill Electron's main process.
		const mainPid = await electronApp.evaluate(() => process.pid);
		// Playwright starts the app as a process group. A crash takes the whole
		// group: helpers and engine children left behind would hold the app's
		// pipes open, and the test worker could never finish.
		const group = electronApp.process().pid;
		try {
			if (group) process.kill(-group, 'SIGKILL');
			process.kill(mainPid, 'SIGKILL');
		} catch {
			/* already gone */
		}
		await expect
			.poll(() => {
				try {
					process.kill(mainPid, 0);
					return true;
				} catch {
					return false;
				}
			})
			.toBe(false);
		const relaunched = await launchDesktopApp({
			tempDir,
			userDataDir,
			testInfo,
		});
		try {
			const window = await prepareWindow(
				await relaunched.electronApp.firstWindow(),
			);
			const again = await openBotChat(window, 'Plover');
			await settings(again);
			await again.locator('[data-terminay-bot-config-tab="sessions"]').click();
			await expect(
				again.locator('[data-terminay-bot-session-state="interrupted"]'),
			).toHaveCount(1, { timeout: 30_000 });
			// The held agent did not survive the restart.
			await expect
				.poll(async () =>
					(await readdir(fakeRoot(tempDir))).filter((n) =>
						n.startsWith('pid-'),
					),
				)
				.toEqual([]);
		} finally {
			await relaunched.close().catch(() => undefined);
		}
	});

	// @covers terminay-bots: New bot dialog controls
	// @covers design-system: A dialog outside a page lays out its form as a pane does
	test('the New bot dialog’s Agent dropdown is the design system’s boxed choice, as tall as a field (#1604)', async ({
		mainWindow,
	}, testInfo) => {
		test.setTimeout(120_000);
		await engineReady(mainWindow);
		const dashboard = await openBots(mainWindow);
		await dashboard.locator('[data-terminay-bots-new]').first().click();
		const dialog = mainWindow.locator('[data-terminay-bots-new-dialog]');
		const name = dialog.locator('[data-terminay-bots-new-name]');
		const agent = dialog.getByRole('combobox', { name: 'Agent', exact: true });
		const list = mainWindow.getByRole('listbox', { name: 'Agent' });
		await name.fill('Wren');
		await pick(dialog, 'Agent', CLAUDE);

		for (const appearance of ['light', 'dark'] as const) {
			await setDeviceAppearance(mainWindow, appearance);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`new-bot-closed-${appearance}.png`),
			});
			await agent.press('Enter');
			await expect(list).toBeVisible();
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`new-bot-open-${appearance}.png`),
			});
			await mainWindow.keyboard.press('Escape');
			await expect(list).toBeHidden();
			await expect(dialog).toBeVisible();
		}

		const nameBox = (await name.boundingBox())!;
		const agentBox = (await agent.boundingBox())!;
		const label = (await dialog.getByText('Agent', { exact: true }).boundingBox())!;
		await expect(agent).toHaveCSS('border-top-width', '1px');
		expect(Math.round(agentBox.height)).toBe(32);
		expect(Math.round(nameBox.height)).toBe(32);
		expect(Math.abs(agentBox.width - nameBox.width)).toBeLessThanOrEqual(1);
		expect(Math.abs(agentBox.x - nameBox.x)).toBeLessThanOrEqual(1);
		expect(label.y + label.height).toBeLessThanOrEqual(agentBox.y + 1);
		// The header starts on the same edge as the card's words.
		const avatarBox = (await dialog.locator('header > :first-child').boundingBox())!;
		expect(Math.abs(avatarBox.x - label.x)).toBeLessThanOrEqual(1);

		await agent.press('Enter');
		await expect(list).toBeVisible();
		await expectBleedsIntoButton(agent, list, 'New bot Agent list');
		const frame = (await mainWindow.locator('.tds-menu-wrap').boundingBox())!;
		expect(Math.abs(frame.width - agentBox.width)).toBeLessThanOrEqual(1);
		await mainWindow.keyboard.press('ArrowDown');
		await mainWindow.keyboard.press('Enter');
		await expect(list).toBeHidden();
		await expect(agent).toHaveAttribute('data-value', CODEX);
		await expect(agent).toBeFocused();

		// Every choice is boxed, and the verb ends on their edge.
		const create = dialog.locator('[data-terminay-bots-new-create]');
		const createBox = (await create.boundingBox())!;
		expect(
			Math.abs(createBox.x + createBox.width - (agentBox.x + agentBox.width)),
		).toBeLessThanOrEqual(1);
		await pick(dialog, 'Avatar', 'character');
		for (const label of ['Avatar', 'Colour'])
			await expect(
				dialog.getByRole('combobox', { name: label, exact: true }),
			).toHaveCSS('border-top-width', '1px');

		// A Bots page just over 600px is wide too.
		const host = mainWindow.locator('.tds-dialog-host');
		const full = mainWindow.viewportSize() ?? { width: 1280, height: 850 };
		const beside = full.width - (await host.boundingBox())!.width;
		await mainWindow.setViewportSize({
			width: Math.round(beside) + 610,
			height: 850,
		});
		await expect
			.poll(async () => Math.round((await host.boundingBox())!.width))
			.toBe(610);
		await expect(agent).toHaveCSS('border-top-width', '1px');

		// Narrow, the choice is a row with its value.
		await mainWindow.setViewportSize({ width: 430, height: 850 });
		await expect(dialog).toBeVisible();
		await expect(agent).toHaveCSS('border-top-width', '0px');
		await reviewShot(mainWindow, {
			path: testInfo.outputPath('new-bot-narrow.png'),
		});
	});

	// @covers builtin-agents-extension: Built-in bot models come from the installed CLI
	// @covers bot-environment: Copy a ChatGPT sign-in between Codex bots
	// @covers bot-environment: Sign-in shows only the chosen way
	test('native bot models follow the CLI and a ChatGPT login can be copied to another Codex bot', async ({
		appHarness,
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const source = await createBot(mainWindow, 'Sandpiper', 'none');
		await pick(source, 'Model', 'future-claude');
		const model = source.getByRole('combobox', { name: 'Model', exact: true });
		await expect(model).toContainText('Next Claude');
		await pick(source, 'Agent', CODEX);
		await pick(source, 'Model', 'future-gpt');
		await expect(model).toContainText('Next GPT');
		await pick(source, 'Signs in with', 'device');
		await source.locator('[data-terminay-bot-device-start]').click();
		await expect(
			source.locator('[data-terminay-bot-device="signed-in"]'),
		).toBeVisible({ timeout: 30_000 });
		await source
			.locator('[data-terminay-bot-device-terminal]')
			.getByText('Close')
			.click();
		await expect(model).toContainText('Next GPT');

		const destination = await createBot(mainWindow, 'Pipit', 'none');
		await pick(destination, 'Agent', CODEX);
		await pick(destination, 'Signs in with', 'device');
		await destination
			.getByRole('button', { name: 'Copy from another bot' })
			.click();
		await mainWindow.getByRole('menuitem', { name: 'Sandpiper' }).click();
		const dialogs = await appHarness.dialogs(mainWindow);
		await expect
			.poll(async () => (await dialogs.getCalls()).at(-1))
			.toMatchObject({
				kind: 'confirm',
				message: expect.stringMatching(
					/Copy the ChatGPT login from Sandpiper to Pipit/u,
				),
				response: true,
			});
		await expect(
			destination.locator('[data-terminay-bot-device="signed-in"]'),
		).toBeVisible({ timeout: 30_000 });
		await expect(
			destination.locator('[data-terminay-bot-device-terminal]'),
		).toHaveCount(0);
	});

	// @covers bot-environment: Device sign-in runs in the bot's own container
	test('a Codex bot signs in with ChatGPT in its own container, and signs out', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const dashboard = await openBots(mainWindow);
		await dashboard.locator('[data-terminay-bots-new]').first().click();
		const dialog = mainWindow.locator('[data-terminay-bots-new-dialog]');
		await dialog.locator('[data-terminay-bots-new-name]').fill('Tern');
		await pick(dialog, 'Agent', CODEX);
		await dialog.locator('[data-terminay-bots-new-create]').click();
		const tab = frontHomeTab(mainWindow);
		// A new bot shows only the choice until a way is chosen.
		const device = tab.locator('[data-terminay-bot-device]');
		await expect(device).toHaveCount(0);
		await pick(
			tab.locator('[data-terminay-bot-panel="agent"]'),
			'Signs in with',
			'device',
		);
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-out',
		);

		// The fake `codex login --device-auth` prints its code and succeeds.
		await tab.locator('[data-terminay-bot-device-start]').click();
		await expect(
			tab.locator('[data-terminay-bot-device-terminal]'),
		).toContainText('TEST-CODE', { timeout: 30_000 });
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-in',
			{
				timeout: 30_000,
			},
		);
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'device',
		);
		await tab
			.locator('[data-terminay-bot-device-terminal] button', {
				hasText: 'Close',
			})
			.click();

		await tab.locator('[data-terminay-bot-device-signout]').click();
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-out',
			{
				timeout: 30_000,
			},
		);
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'none',
		);
	});

	// @covers bot-environment: Device sign-in runs in the bot's own container
	// @covers claude-bot-sign-in: Explicit Claude credential selection and sign-out
	// @covers claude-bot-sign-in: Guided Claude subscription sign-in
	test('a Claude bot signs in with Claude in its own container, and signs out', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const dashboard = await openBots(mainWindow);
		await dashboard.locator('[data-terminay-bots-new]').first().click();
		const dialog = mainWindow.locator('[data-terminay-bots-new-dialog]');
		await dialog.locator('[data-terminay-bots-new-name]').fill('Claudia');
		await pick(dialog, 'Agent', CLAUDE);
		await dialog.locator('[data-terminay-bots-new-create]').click();
		const tab = frontHomeTab(mainWindow);
		// A new bot shows only the choice until a way is chosen.
		const device = tab.locator('[data-terminay-bot-device]');
		await expect(device).toHaveCount(0);
		await pick(
			tab.locator('[data-terminay-bot-panel="agent"]'),
			'Signs in with',
			'device',
		);
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-out',
		);

		// The fake Claude CLI waits for the browser authorization code.
		await tab.locator('[data-terminay-bot-device-start]').click();
		await expect(
			tab.locator('[data-terminay-bot-device-terminal]'),
		).toContainText('TEST-CODE', { timeout: 30_000 });
		await expect(
			tab.locator('[data-terminay-bot-device-terminal]'),
		).toContainText('Paste code here:');
		const codeInput = tab.locator(
			'[data-terminay-bot-device-terminal] .xterm-helper-textarea',
		);
		await codeInput.pressSequentially('TEST-CODE');
		await codeInput.press('Enter');
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-in',
			{
				timeout: 30_000,
			},
		);
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'device',
		);
		await tab
			.locator('[data-terminay-bot-device-terminal] button', {
				hasText: 'Close',
			})
			.click();

		await tab.locator('[data-terminay-bot-device-signout]').click();
		await expect(device).toHaveAttribute(
			'data-terminay-bot-device',
			'signed-out',
			{
				timeout: 30_000,
			},
		);
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'none',
		);
	});

	// @covers bot-environment: Bot sign-in choice
	test('a bot that is not signed in refuses a message and links to Sign-in', async ({
		mainWindow,
		tempDir,
	}) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Shrike', 'none'));
		await send(tab, 'hello');
		const note = tab.locator('[data-terminay-bot-chat-error]');
		await expect(note).toContainText('not signed in');
		await tab.locator('[data-terminay-bot-open-signin]').click();
		await expect(
			tab.locator('[data-terminay-bot-panel="agent"]'),
		).toBeVisible();
		await expect(tab.locator('[data-terminay-bot-signin]')).toHaveAttribute(
			'data-terminay-bot-signin',
			'none',
		);
	});

	test('a message that failed to start can be dismissed or retried in place', async ({
		mainWindow,
		tempDir,
	}, testInfo) => {
		await setEngineDown(tempDir, false);
		await engineReady(mainWindow);
		const tab = await chat(await createBot(mainWindow, 'Kestrel', 'none'));
		const warnings = tab.locator('[data-terminay-bot-start-failure]');
		const shot = async (name: string) =>
			reviewShot(mainWindow, { path: testInfo.outputPath(`${name}.png`) });

		// A failed start leaves a warning with Retry and Dismiss.
		await send(tab, 'first try');
		await expect(warnings).toHaveCount(1);
		await expect(warnings).toContainText('not signed in');
		await shot('start-failure-warning');

		// Dismiss hides it, and it stays hidden after reopening Chat.
		await warnings.locator('[data-terminay-bot-start-failure-dismiss]').click();
		await expect(warnings).toHaveCount(0);
		await reopenChat(tab);
		await expect(tab.locator('[data-terminay-bot-transcript]')).toContainText(
			'first try',
		);
		await expect(warnings).toHaveCount(0);
		await shot('start-failure-dismissed');

		// Fail again, sign in, then Retry the same message.
		await send(tab, 'hello again');
		await expect(warnings).toHaveCount(1);
		await settings(tab);
		await tab.locator('[data-terminay-bot-config-tab="agent"]').click();
		await signInWithApiKey(tab);
		await chat(tab);
		await expect(warnings).toHaveCount(1);
		await warnings.locator('[data-terminay-bot-start-failure-retry]').click();
		await expect(warnings).toHaveCount(0);
		const transcript = tab.locator('[data-terminay-bot-transcript]');
		await expect(transcript).toContainText('secret', { timeout: 30_000 });
		// Retry posts no second copy of the message.
		await expect(transcript.getByText('hello again')).toHaveCount(1);
		await expect(tab.locator('[data-terminay-bot-typing]')).toHaveCount(0, {
			timeout: 30_000,
		});
		await shot('start-failure-retried');
	});
});

test('generic command source editor tests without sessions and Disable blocks manual wakes', async ({
	mainWindow,
}, testInfo) => {
	await engineReady(mainWindow);
	const tab = await createBot(mainWindow, 'Source watcher');
	await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
	await expect(tab.locator('[data-terminay-bot-trigger-empty]')).toBeVisible();
	await reviewShot(mainWindow, {
		path: testInfo.outputPath('triggers-empty.png'),
	});
	await tab.locator('[data-terminay-bot-trigger-start="command"]').click();
	const editor = tab.locator('[data-terminay-bot-trigger-editor]');
	await expect(
		editor.getByRole('combobox', { name: 'Source', exact: true }),
	).toContainText('Command result');
	await editor.getByRole('combobox', { name: 'Source', exact: true }).click();
	await reviewShot(mainWindow, {
		path: testInfo.outputPath('triggers-source-picker.png'),
		animations: 'disabled',
	});
	// The open list has the focus; Escape closes it and leaves the editor.
	await mainWindow.keyboard.press('Escape');
	await expect(mainWindow.getByRole('option')).toHaveCount(0);
	await editor.getByLabel('Name', { exact: true }).fill('Watch incoming items');
	await editor.getByLabel('Command / shell script').fill('fixture-items');
	await editor.getByLabel('Check every', { exact: true }).fill('1');
	await pick(editor, 'Unit', 'minutes');
	await pick(editor, 'Fire when', 'items');
	await editor
		.getByLabel('Prompt', { exact: true })
		.fill('Inspect each item for risks.');
	await editor
		.getByRole('button', { name: 'Test source', exact: true })
		.click();
	await expect(editor).toContainText('2 events would fire');
	await editor.locator('[data-terminay-bot-trigger-save]').click();
	const row = tab
		.locator('[data-terminay-bot-trigger]')
		.filter({ hasText: 'Watch incoming items' });
	await expect(row).toBeVisible();
	await row.getByRole('button', { name: 'Run now', exact: true }).click();
	await expect(row).toContainText('Completed', { timeout: 30000 });
	await botMenu(tab, 'availability');
	await expect(tab).toContainText('Sources and automatic wake-ups are paused');
	await expect(
		row.getByRole('button', { name: 'Run now', exact: true }),
	).toBeDisabled();
	await botMenu(tab, 'availability');
	await expect(
		row.getByRole('button', { name: 'Run now', exact: true }),
	).toBeEnabled();
});

test('generic network and file sources preview real checks without starting sessions', async ({
	mainWindow,
}) => {
	test.setTimeout(90000);
	await engineReady(mainWindow);
	const tab = await createBot(mainWindow, 'Network watcher');
	await tab.locator('[data-terminay-bot-config-tab="triggers"]').click();
	await tab.locator('[data-terminay-bot-trigger-new]').click();
	const editor = tab.locator('[data-terminay-bot-trigger-editor]');
	await editor.getByLabel('Name', { exact: true }).fill('Observe status');
	await editor.getByLabel('Prompt', { exact: true }).fill('Inspect the event.');
	await pick(editor, 'Source', 'http');
	await editor
		.getByLabel('URL', { exact: true })
		.fill('https://fixture.invalid/status');
	await pick(editor, 'If Terminay Server was offline', 'once');
	await editor
		.getByRole('button', { name: 'Test source', exact: true })
		.click();
	await expect(editor).toContainText('0 events would fire');
	await pick(editor, 'Source', 'sse');
	await editor
		.getByLabel('URL', { exact: true })
		.fill('https://fixture.invalid/one-event');
	await editor
		.getByRole('button', { name: 'Test source', exact: true })
		.click();
	await expect(editor).toContainText('1 event would fire', { timeout: 20000 });
	await pick(editor, 'Source', 'files');
	await editor
		.getByLabel('File or folder path', { exact: true })
		.fill('/home/bot/watch-once');
	await editor
		.getByRole('button', { name: 'Test source', exact: true })
		.click();
	await expect(editor).toContainText('0 events would fire', { timeout: 20000 });
	await expect(editor).toContainText('Continuous watching keeps it running.');
	await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
	await tab.locator('[data-terminay-bot-config-tab="sessions"]').click();
	await expect(tab.getByText(/^No sessions yet\./u)).toBeVisible();
});

/**
 * Banner pages written the way the style guide asks: Terminay's kit, no
 * colours or sizes of their own, one main action at most.
 */
const BANNER_EXAMPLES = {
	quackie: `<!doctype html>
<div class="t-head"><h2>Issues in flight</h2><span class="t-meta">Next check <span id="time"></span></span></div>
<div class="t-tiles">
  <div class="t-tile">
    <span class="t-label">#879 · Settings row clipping</span>
    <span class="t-row"><i class="t-dot" data-tone="info"></i>Ready to solve</span>
    <span class="t-meta">Reproduced at 390 px · 2 files</span>
    <div class="t-actions"><button id="solve" class="t-primary" onclick="terminay.act('solve',{issue:879})">Solve #879</button></div>
  </div>
  <div class="t-tile">
    <span class="t-label">#885 · Card corners</span>
    <span class="t-row"><i class="t-dot" data-tone="warn"></i>CI running</span>
    <span class="t-meta">14 of 30 checks</span>
    <div class="t-bar"><span data-tone="warn" style="width:47%"></span></div>
  </div>
  <div class="t-tile wide-only">
    <span class="t-label">#871 · Tab overflow menu</span>
    <span class="t-row"><i class="t-dot" data-tone="good"></i>Merged</span>
    <span class="t-meta">2 h ago · closed #868 too</span>
  </div>
</div>
<style>@media (width <= 599px) { .wide-only { display: none } }</style>
<script>document.getElementById('time').textContent = terminay.data.next;</script>`,
	sally: `<!doctype html>
<div class="t-head"><h2>Groceries</h2><span class="t-meta">Last shop Tuesday</span></div>
<div class="t-tiles">
  <div class="t-tile">
    <span class="t-label">Since the last shop</span>
    <span class="t-value">4 days</span>
    <span class="t-meta">You usually shop every 6</span>
  </div>
  <div class="t-tile">
    <span class="t-label">Running low</span>
    <ul class="t-list">
      <li>Milk<span class="t-end t-meta" data-tone="warn">1 left</span></li>
      <li>Eggs<span class="t-end t-meta">2 left</span></li>
      <li>Coffee<span class="t-end t-meta">this week</span></li>
    </ul>
  </div>
  <div class="t-tile">
    <span class="t-label">Basket</span>
    <span class="t-value">£38.40</span>
    <span class="t-meta">12 items · delivery Sat 9–10</span>
    <div class="t-actions"><button class="t-primary" onclick="terminay.act('solve',{issue:'basket'})">Book Saturday</button><button onclick="terminay.act('solve',{issue:'list'})">Edit list</button></div>
  </div>
</div>`,
	journey: `<!doctype html>
<div class="t-head"><h2>Next departure</h2><span class="t-row t-meta"><i class="t-dot" data-tone="good"></i>Live · 07:31</span></div>
<div class="t-tiles">
  <div class="t-tile">
    <span class="t-label">08:02 to Leeds · platform 3</span>
    <span class="t-value">in 31 min</span>
    <span class="t-meta">Leave by 07:50 · 12 min walk</span>
    <div class="t-bar"><span data-tone="good" style="width:72%"></span></div>
  </div>
  <div class="t-tile">
    <span class="t-label">Later</span>
    <ul class="t-list">
      <li>08:17<span class="t-meta">Leeds</span><span class="t-end" data-tone="warn">+6 min</span></li>
      <li>08:32<span class="t-meta">Leeds</span><span class="t-end t-meta">On time</span></li>
      <li>08:47<span class="t-meta">York</span><span class="t-end t-meta">On time</span></li>
    </ul>
  </div>
  <div class="t-tile">
    <span class="t-label">Home tonight</span>
    <span class="t-value">17:45</span>
    <span class="t-meta">Last direct train 22:10</span>
    <div class="t-actions"><button onclick="terminay.act('solve',{issue:'return'})">Plan the way home</button></div>
  </div>
</div>`,
	newsy: `<!doctype html>
<div class="t-head"><h2>Top stories</h2><span class="t-meta">6 new since 08:00</span><button class="t-quiet" onclick="terminay.act('solve',{issue:'brief'})">Brief me</button></div>
<div class="t-cols">
  <ul class="t-list">
    <li><a href="https://example.com/rates">Central bank holds rates for a third month</a><span class="t-end t-meta">08:40</span></li>
    <li><a href="https://example.com/rail">Rail strike called off after late talks</a><span class="t-end t-meta">08:12</span></li>
    <li><a href="https://example.com/chips">Chip makers lift forecasts on data-centre demand</a><span class="t-end t-meta">07:55</span></li>
  </ul>
  <ul class="t-list">
    <li><a href="https://example.com/storm">Storm warning for the north coast tonight</a><span class="t-end t-meta" data-tone="warn">Weather</span></li>
    <li><a href="https://example.com/cup">Late winner sends the hosts through</a><span class="t-end t-meta">Sport</span></li>
    <li><a href="https://example.com/library">City library reopens after a two-year rebuild</a><span class="t-end t-meta">Local</span></li>
  </ul>
</div>`,
};

// @covers bot-banner: The banner sits under the bot tab header
// @covers bot-banner: The banner is a card across the tab
// @covers bot-banner: Every banner page starts with Terminay's kit
// @covers bot-banner: The banner's height follows its content up to a cap
// @covers bot-banner: The user collapses the banner to its summary
// @covers bot-banner: Collapsed state is remembered on the device
// @covers bot-banner: Banner actions post messages as the user
// @covers bot-message-log: A banner action's message records its origin
test('a bot banner shows under the header, collapses to its summary, and its action posts as the user', async ({
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(240_000);
	await mainWindow.setViewportSize({ width: 1280, height: 850 });
	await setEngineDown(tempDir, false);
	await engineReady(mainWindow);
	const tab = await chat(
		await withoutRememberRules(await createBot(mainWindow, 'Quackie')),
	);
	const shot = (name: string) =>
		reviewShot(mainWindow, { path: testInfo.outputPath(`banner-${name}.png`) });

	// A wide page that reflows under 600 px, with one button for an action.
	const files = path.join(fakeRoot(tempDir), 'attachments');
	await mkdir(files, { recursive: true });
	await writeFile(path.join(files, 'banner.html'), BANNER_EXAMPLES.quackie);
	await send(tab, 'set-banner');

	const banner = tab.locator('[data-terminay-bot-banner]');
	await expect(banner).toHaveAttribute(
		'data-terminay-bot-banner-state',
		'expanded',
		{
			timeout: 60_000,
		},
	);
	const frame = banner.locator('[data-terminay-bot-banner-frame]');
	const page = tab
		.frameLocator('[data-terminay-bot-banner-frame]')
		.frameLocator('iframe');
	await expect(page.locator('#time')).toHaveText('07:42', { timeout: 30_000 });
	// The banner is a dark card across the pane, and its page draws with
	// Terminay's kit: a filled primary button, not the browser's white one.
	expect(
		await banner.evaluate((el) => {
			const [r, g, b, a = 1] = (
				getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []
			).map(Number);
			return a === 1 && r + g + b < 200;
		}),
	).toBe(true);
	await expect
		.poll(() =>
			page.locator('#solve').evaluate((el) => {
				const [r, g, b] = (
					getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []
				).map(Number);
				return b > r && b > g && r + g + b < 600;
			}),
		)
		.toBe(true);
	// The page's edge is the strip's: its heading starts where "Updated" does.
	const updated = await banner.locator('.bots-banner__updated').boundingBox();
	const heading = await page.locator('h2').first().boundingBox();
	expect(Math.abs(heading!.x - updated!.x)).toBeLessThanOrEqual(1);
	// Under the header, above the transcript, the full width of the tab.
	const header = await tab.locator('[data-terminay-bot-mode]').boundingBox();
	const strip = await banner.boundingBox();
	const transcript = await tab.locator('.bots-msgs').boundingBox();
	expect(strip!.y + strip!.height).toBeLessThanOrEqual(transcript!.y + 1);
	expect(strip!.width).toBeGreaterThan((header?.width ?? 0) * 0.9);
	// Grows to its content and stops at the 400 px cap.
	await expect
		.poll(async () => (await frame.boundingBox())?.height ?? 0)
		.toBeGreaterThan(100);
	expect((await frame.boundingBox())!.height).toBeLessThanOrEqual(400);
	await shot('expanded');

	// The action, on a real click: posted as the user, labelled from banner.
	await page.locator('#solve').click();
	const messages = tab.locator('[data-terminay-bot-transcript]').first();
	await expect(messages).toContainText('Solve issue #879', { timeout: 30_000 });
	await expect(
		messages.locator('[data-terminay-message-origin="banner"]'),
	).toHaveCount(1);
	// It starts a session that answers like any other.
	await expect(messages.locator('.bots-msg')).toHaveCount(4, {
		timeout: 60_000,
	});
	await shot('action-posted');

	// Collapsed: one line of summary, no page running.
	const toggle = banner.locator('[data-terminay-bot-banner-toggle]');
	await toggle.click();
	await expect(banner).toHaveAttribute(
		'data-terminay-bot-banner-state',
		'collapsed',
	);
	await expect(frame).toHaveCount(0);
	const summary = banner.locator('[data-terminay-bot-banner-summary]');
	await expect(summary).toContainText('2 issues in flight');
	await expect(summary.locator('[data-tone="good"]')).toContainText(
		'#879 ready',
	);
	expect((await banner.boundingBox())!.height).toBeLessThan(60);
	await shot('collapsed');

	// The collapse holds when the bot replaces its banner.
	await send(tab, 'set-banner again');
	await expect(banner).toHaveAttribute(
		'data-terminay-bot-banner-content-revision',
		'2',
		{
			timeout: 60_000,
		},
	);
	await expect(banner).toHaveAttribute(
		'data-terminay-bot-banner-state',
		'collapsed',
	);

	// On a phone the page reflows and is cut at 300 px, never scrolled.
	await toggle.click();
	await mainWindow.setViewportSize({ width: 390, height: 844 });
	await expect(page.locator('#time')).toHaveText('07:42', { timeout: 30_000 });
	await expect
		.poll(async () => (await frame.boundingBox())?.height ?? 0)
		.toBeGreaterThan(200);
	expect((await frame.boundingBox())!.height).toBeLessThanOrEqual(300);
	const phoneUpdated = await banner
		.locator('.bots-banner__updated')
		.boundingBox();
	const phoneHeading = await page.locator('h2').first().boundingBox();
	expect(Math.abs(phoneHeading!.x - phoneUpdated!.x)).toBeLessThanOrEqual(1);
	await shot('phone');
	await mainWindow.setViewportSize({ width: 1280, height: 850 });
});

// @covers bot-live-messages: A message can carry MDX
// @covers bot-live-messages: A message renders its MDX as the bot wrote it
// @covers bot-live-messages: Message MDX runs in the app-view sandbox
// @covers bot-live-messages: Message MDX has no network
// @covers bot-live-messages: Message MDX fits its message
test('a bot posts MDX, which runs in its sandbox under the message in both appearances', async ({
	electronApp,
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(180_000);
	await mainWindow.setViewportSize({ width: 1280, height: 850 });
	await setEngineDown(tempDir, false);
	await engineReady(mainWindow);
	const tab = await chat(await createBot(mainWindow, 'Personelly'));
	await send(tab, 'post-mdx: a fun CSS hello world');

	const message = tab.locator('[data-terminay-message-mdx]').first();
	const content = message.frameLocator('iframe').frameLocator('iframe');
	await expect(content.locator('h1')).toHaveText('Hello, world', { timeout: 60_000 });
	await expect(content.locator('h1')).toHaveCSS('animation-name', 'drift');
	await expect(content.locator('#reach')).toHaveText('Network: offline');
	await content.locator('#count').click();
	await content.locator('#count').click();
	await expect(content.locator('#count')).toHaveText('Pressed 2');
	// A press on its link opens the user's browser, and Chat stays.
	await electronApp.evaluate(({ shell }) => {
		const state = globalThis as typeof globalThis & { __mdxOpened?: string[] };
		state.__mdxOpened = [];
		shell.openExternal = async (url: string) => {
			state.__mdxOpened?.push(url);
		};
	});
	await content.getByRole('link', { name: 'link' }).click();
	await expect
		.poll(() =>
			electronApp.evaluate(
				() => (globalThis as typeof globalThis & { __mdxOpened?: string[] }).__mdxOpened,
			),
		)
		.toEqual(['https://example.com/pulls/1353']);
	await expect(content.locator('#count')).toHaveText('Pressed 2');
	// The whole content shows, without a scroll bar of its own.
	await expect
		.poll(() => content.locator('html').evaluate((el) => el.scrollHeight - el.clientHeight))
		.toBe(0);
	expect(await message.evaluate((el) => el.innerHTML.includes('Hello, world'))).toBe(false);

	const colours = new Set<string>();
	for (const scheme of ['dark', 'light'] as const) {
		await setDeviceAppearance(mainWindow, scheme);
		await expect(mainWindow.locator('html')).toHaveAttribute('data-tds-theme', scheme);
		for (const width of [1280, 390]) {
			await mainWindow.setViewportSize({ width, height: 850 });
			await message.scrollIntoViewIfNeeded();
			await expect(content.locator('#count')).toBeVisible();
			const outer = await message.boundingBox();
			const inner = await message.locator('iframe').boundingBox();
			expect(Math.abs(outer!.width - inner!.width)).toBeLessThanOrEqual(1);
			await reviewShot(mainWindow, {
				path: testInfo.outputPath(`message-mdx-${scheme}-${width}.png`),
			});
		}
		colours.add(await content.locator('li').first().evaluate((el) => getComputedStyle(el).color));
	}
	expect(colours.size).toBe(2);
});

// @covers bot-banner: The banner is a card across the tab
test('bot banners for three more kinds of bot look like part of Terminay', async ({
	mainWindow,
	tempDir,
}, testInfo) => {
	test.setTimeout(300_000);
	await mainWindow.setViewportSize({ width: 1280, height: 850 });
	await setEngineDown(tempDir, false);
	await engineReady(mainWindow);
	const files = path.join(fakeRoot(tempDir), 'attachments');
	await mkdir(files, { recursive: true });
	for (const [name, example] of [
		['Sally Shopper', 'sally'],
		['Journey', 'journey'],
		['Newsy', 'newsy'],
	] as const) {
		const tab = await chat(await createBot(mainWindow, name));
		await writeFile(path.join(files, 'banner.html'), BANNER_EXAMPLES[example]);
		await send(tab, 'set-banner');
		const banner = tab.locator('[data-terminay-bot-banner]');
		await expect(banner).toHaveAttribute(
			'data-terminay-bot-banner-state',
			'expanded',
			{
				timeout: 60_000,
			},
		);
		const frame = banner.locator('[data-terminay-bot-banner-frame]');
		const page = tab
			.frameLocator('[data-terminay-bot-banner-frame]')
			.frameLocator('iframe');
		await expect(page.locator('h2')).toBeVisible({ timeout: 30_000 });
		// Sized to its content, well inside the cap, and on the strip's edge.
		await expect
			.poll(async () => (await frame.boundingBox())?.height ?? 0)
			.toBeGreaterThan(100);
		expect((await frame.boundingBox())!.height).toBeLessThan(300);
		const updated = await banner.locator('.bots-banner__updated').boundingBox();
		const heading = await page.locator('h2').boundingBox();
		expect(Math.abs(heading!.x - updated!.x)).toBeLessThanOrEqual(1);
		await reviewShot(mainWindow, {
			path: testInfo.outputPath(`banner-${example}.png`),
		});
	}
});
