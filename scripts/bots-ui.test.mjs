/**
 * Home › Bots components in Chromium, against a fake server projection
 * (scripts/bots-ui-harness.tsx). Set BOTS_UI_SCREENSHOTS=<dir> to also save
 * screenshots for review against the design demo.
 */

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nodeTest from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// BOTS_UI_SHARD=<n>/<total> registers only every total-th test, starting at
// the n-th, so CI can split this suite across jobs that each stay within
// their time limit. Unset, every test runs.
const [shardIndex, shardTotal] = (process.env.BOTS_UI_SHARD ?? '1/1')
	.split('/')
	.map(Number);
assert.ok(
	Number.isInteger(shardIndex) &&
		Number.isInteger(shardTotal) &&
		shardIndex >= 1 &&
		shardIndex <= shardTotal,
	`BOTS_UI_SHARD must be <n>/<total>, not ${process.env.BOTS_UI_SHARD}`,
);
let registered = 0;
const test = (...args) =>
	registered++ % shardTotal === shardIndex - 1 ? nodeTest(...args) : undefined;

const SHOTS = process.env.BOTS_UI_SCREENSHOTS;
const directory = await mkdtemp(join(tmpdir(), 'terminay-bots-ui-'));
const bundle = join(directory, 'bots-ui-harness.js');
await build({
	entryPoints: ['scripts/bots-ui-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	jsxImportSource: 'bots-ui',
	alias: { 'bots-ui/jsx-runtime': './scripts/bots-ui-jsx-runtime.mjs' },
	loader: { '.css': 'text', '.woff2': 'dataurl' },
	outfile: bundle,
	define: { 'process.env.NODE_ENV': '"development"' },
	logLevel: 'silent',
});
const css = [
	await readFile('packages/design-system/src/styles.css', 'utf8'),
	await readFile('src/workspace/homeView.css', 'utf8'),
	await readFile('src/workspace/bots/bots.css', 'utf8'),
	(await readFile('src/App.css', 'utf8')).slice(
		(await readFile('src/App.css', 'utf8')).indexOf('.context-menu {'),
	),
	await readFile('src/workspace/bots/botPanels.css', 'utf8'),
	await readFile('src/workspace/workflows/WorkflowPanel.css', 'utf8'),
	await readFile('src/workspace/workflows/WorkflowPullRequest.css', 'utf8'),
	await readFile('src/workspace/workflows/WorkflowEmbed.css', 'utf8'),
].join('\n');
// The server's MDX compiler, so that messages hold what a server would send.
const compilerFile = join(directory, 'message-mdx.mjs');
await build({
	entryPoints: ['packages/server-core/src/botService/messageMdxCompile.ts'],
	bundle: true,
	platform: 'node',
	format: 'esm',
	outfile: compilerFile,
	banner: {
		js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
	},
	logLevel: 'silent',
});
const { compileMessageMdx } = await import(compilerFile);
const PROXY_PAGE = await readFile('public/app-view.html', 'utf8');
const browser = await chromium.launch({ headless: true });

nodeTest.after(async () => {
	await browser.close();
	await rm(directory, { recursive: true, force: true });
});

/**
 * Chooses an option in a choice, by the value it stores. The options open in
 * the design system's layer, outside `scope`.
 */
async function pick(scope, label, value) {
	const page = typeof scope.page === 'function' ? scope.page() : scope;
	await scope.getByRole('combobox', { name: label, exact: true }).click();
	const list = page.getByRole('listbox', { name: label, exact: true });
	await list
		.locator(`[role="option"][data-value=${JSON.stringify(value)}]`)
		.click();
}

/** The value a choice currently holds. */
async function picked(scope, label) {
	const box = scope.getByRole('combobox', { name: label, exact: true });
	return box.getAttribute('data-value');
}

const NOW = Date.now();
const BIRD = 'birdbot00001';
const OWL = 'owlbot000002';
const FINCH = 'finchbot0003';

function bot(id, name, patch = {}) {
	return {
		id,
		name,
		avatar: '',
		colour: '#7cc4f5',
		description: `${name} keeps things tidy.`,
		instructions: '',
		agentId: 'codex',
		modelId: null,
		signIn: { kind: 'none' },
		approvalMode: 'autonomous',
		pinnedMemories: [],
		createdAt: NOW - 86_400_000,
		updatedAt: NOW - 86_400_000,
		...patch,
	};
}

function session(id, botId, patch = {}) {
	return {
		id,
		botId,
		origin: { kind: 'chat' },
		snapshot: {
			agentId: 'codex',
			modelId: null,
			signIn: { kind: 'none' },
			approvalMode: 'autonomous',
			instructions: '',
			context: '',
		},
		state: 'completed',
		startedAt: NOW - 600_000,
		endedAt: null,
		durationMs: 0,
		open: true,
		acpSessionId: 'acp',
		canLoad: true,
		segments: 1,
		transcriptBytes: 10,
		truncated: false,
		runnerOutput: '',
		permission: null,
		permissions: [],
		queuedMessage: null,
		firing: null,
		reason: null,
		recoveryMayHaveLostUpdates: false,
		...patch,
	};
}

const AGENTS = [
	{
		extensionId: 'terminay.builtin-agents',
		extensionName: 'Built-in agents',
		id: 'codex',
		displayName: 'Codex',
		autonomousOnly: true,
		canLoad: true,
		signInMethods: ['device', 'token'],
		models: [{ id: 'gpt-luna', displayName: 'GPT Luna' }],
		modelsAvailable: true,
		status: { state: 'ready' },
		remember: {
			available: false,
			reason:
				'This agent cannot run without tools, so it cannot check messages for rules to remember.',
		},
	},
	{
		extensionId: 'terminay.builtin-agents',
		extensionName: 'Built-in agents',
		id: 'claude-code',
		displayName: 'Claude Code',
		autonomousOnly: false,
		canLoad: true,
		signInMethods: ['token'],
		models: [{ id: 'haiku', displayName: 'Claude Haiku' }],
		modelsAvailable: true,
		remember: { available: true },
		status: {
			state: 'not-signed-in',
			action: { label: 'Add a sign-in token', kind: 'sign-in' },
		},
	},
	{
		extensionId: 'acme.agents',
		extensionName: 'Acme agents',
		id: 'acme',
		displayName: 'Acme',
		autonomousOnly: false,
		canLoad: false,
		signInMethods: [],
		models: [],
		modelsAvailable: false,
		status: { state: 'not-installed' },
	},
];

/** A scenario's `now` fixes the page's date, for text that depends on the day. */
async function open(
	scenario,
	viewport = { width: 1280, height: 820 },
	device = {},
) {
	const page = await browser.newPage({ viewport, ...device });
	page.setDefaultTimeout(10_000);
	if (scenario.now !== undefined) await page.clock.setFixedTime(scenario.now);
	await page.setContent(`
		<style>html, body, #root { width: 100%; height: 100%; margin: 0; background: #1a1c20; font-family: sans-serif; }${css}</style>
		<div id="root"></div>
	`);
	await page.evaluate((s) => {
		window.__scenario = s;
	}, scenario);
	await page.addScriptTag({ path: bundle, type: 'module' });
	return page;
}

async function shot(page, name) {
	if (!SHOTS) return;
	await mkdir(SHOTS, { recursive: true });
	await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const calls = (page, op) =>
	page.evaluate((name) => window.__calls.filter((c) => c.op === name), op);

const FLEET = {
	view: 'dashboard',
	bots: [
		bot(BIRD, 'Bird'),
		bot(OWL, 'Owl', { agentId: 'claude-code', approvalMode: 'ask' }),
		bot(FINCH, 'Finch'),
	],
	sessions: {
		[BIRD]: [session('s-bird', BIRD, { state: 'running' })],
		[OWL]: [
			session('s-owl', OWL, {
				state: 'needs-you',
				permission: {
					id: 'p1',
					options: [
						{ optionId: 'allow', name: 'Allow once', kind: 'allow_once' },
					],
					toolCall: { title: 'Edit deploy.sh' },
				},
			}),
		],
		[FINCH]: [],
	},
	environments: { [BIRD]: 'running', [OWL]: 'running', [FINCH]: 'stopped' },
	agents: AGENTS,
};

/** Turns a status on or off in the dashboard's Filter, then closes it. */
async function filterStatus(page, status) {
	await page.locator('[data-terminay-bots-filter]').click();
	await page.locator(`[data-terminay-bots-filter-status="${status}"]`).click();
	await page.keyboard.press('Escape');
	await page.locator(`[data-terminay-bots-filter-status="${status}"]`).waitFor({
		state: 'detached',
	});
}

/** Chooses Grid or List in the dashboard's Display, then closes it. */
async function chooseLayout(page, view) {
	await page.locator('[data-terminay-bots-display]').click();
	await page.locator(`[data-terminay-bots-view="${view}"]`).click();
	assert.equal(
		await page
			.locator(`[data-terminay-bots-view="${view}"]`)
			.getAttribute('aria-pressed'),
		'true',
	);
	await page.keyboard.press('Escape');
	await page.locator(`[data-terminay-bots-view="${view}"]`).waitFor({
		state: 'detached',
	});
}

/** Opens the search row from the header's Search button and types. */
async function searchBots(page, text) {
	const field = page.locator('[data-terminay-bots-search]');
	if ((await field.count()) === 0)
		await page.locator('[data-terminay-bots-search-toggle]').click();
	await field.fill(text);
}

const cardIds = (page) =>
	page
		.locator('[data-terminay-bot-card]')
		.evaluateAll((cards) => cards.map((c) => c.dataset.terminayBotCard));

// @covers terminay-bots: Bots section
// @covers terminay-bots: The Bots section shows a card for each bot
// @covers collection-pages: Collection pages share one frame
// @covers collection-pages: Filter narrows, and shows what it narrowed
// @covers collection-pages: Search opens on demand
// @covers terminay-bots: The Bots section speaks of the engine only when it needs attention
test('the dashboard shows each bot as a card, and filters them', async () => {
	const page = await open(FLEET);
	try {
		await page.locator('[data-terminay-bot-card]').first().waitFor();
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 3);
		assert.equal(
			await page
				.locator(`[data-terminay-bot-card="${OWL}"]`)
				.getAttribute('data-terminay-bot-activity'),
			'needs-you',
		);
		// One quiet header: no search row, no filter chips, no rail.
		assert.equal(await page.locator('[data-terminay-bots-search]').count(), 0);
		assert.equal(await page.locator('.tds-coll-bar').count(), 0);
		assert.equal(await page.locator('.bots-rail').count(), 0);
		assert.equal(await page.locator('[data-terminay-bots-engine]').count(), 0);
		// Healthy engine: nothing about it on the page.
		assert.equal(
			await page.locator('[data-terminay-bots-engine-banner]').count(),
			0,
		);
		// Each bot is a card of its own, with its actions as named buttons.
		const owl = page.locator(`[data-terminay-bot-card="${OWL}"]`);
		assert.equal(await owl.evaluate((card) => card.tagName), 'ARTICLE');
		for (const name of ['Disable bot', 'Chat', 'Configure'])
			await owl.getByRole('button', { name, exact: true }).waitFor();
		await page
			.locator('[data-terminay-bots-cards]')
			.getByRole('button', { name: 'New bot', exact: true })
			.waitFor();
		await shot(page, 'dashboard');
		// Filter lists each status with its count.
		await page.locator('[data-terminay-bots-filter]').click();
		assert.match(
			await page
				.locator('[data-terminay-bots-filter-status="working"]')
				.innerText(),
			/Working\s*1/,
		);
		assert.match(
			await page
				.locator('[data-terminay-bots-filter-status="needs-you"]')
				.innerText(),
			/Needs you\s*1/,
		);
		await shot(page, 'dashboard-filter');
		await page.keyboard.press('Escape');
		await filterStatus(page, 'needs-you');
		assert.deepEqual(await cardIds(page), [OWL]);
		// The filter that is on shows as a chip, and the button counts it.
		const chip = page.locator('[data-terminay-bots-filter-chip="needs-you"]');
		await chip.waitFor();
		assert.match(
			await page.locator('[data-terminay-bots-filter]').innerText(),
			/1/,
		);
		// Two filters show bots that match either.
		await filterStatus(page, 'stopped');
		assert.deepEqual((await cardIds(page)).sort(), [OWL, FINCH].sort());
		await page.getByRole('button', { name: 'Clear', exact: true }).click();
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 3);
		await searchBots(page, 'finch');
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 1);
		// Escape clears the text, and Escape again closes the search row.
		await page.locator('[data-terminay-bots-search]').press('Escape');
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 3);
		await page.locator('[data-terminay-bots-search]').press('Escape');
		await page
			.locator('[data-terminay-bots-search]')
			.waitFor({ state: 'detached' });
		// `/` opens it again, focused.
		await page.locator('body').press('/');
		await page.locator('[data-terminay-bots-search]:focus').waitFor();
	} finally {
		await page.close();
	}
});

// @covers collection-pages: The header names what needs the user
test('the header names what needs you, and pressing it shows just those bots', async () => {
	const page = await open(FLEET);
	try {
		const alert = page.locator('[data-terminay-bots-needs-you]');
		await alert.waitFor();
		assert.equal(await alert.innerText(), '1 needs you');
		await alert.click();
		assert.deepEqual(await cardIds(page), [OWL]);
		await page.locator('[data-terminay-bots-filter-chip="needs-you"]').click();
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 3);
		// Nothing waiting: the header has only its count.
		await page.evaluate(
			([id, s]) => window.__harness.setSessions(id, [s]),
			[OWL, session('s-owl', OWL, { state: 'completed' })],
		);
		await alert.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers collection-pages: One view vocabulary
// @covers terminay-bots: Bots section views
test('List shows each bot as a row under its headings, with the same filters', async () => {
	const page = await open(FLEET);
	try {
		await page.locator('[data-terminay-bot-card]').first().waitFor();
		// Layout lives in Display, Grid first.
		await page.locator('[data-terminay-bots-display]').click();
		const views = page.getByRole('group', { name: 'Bots view' });
		const grid = views.getByRole('button', { name: 'Grid', exact: true });
		const list = views.getByRole('button', { name: 'List', exact: true });
		assert.equal(await grid.getAttribute('aria-pressed'), 'true');
		assert.equal(await list.getAttribute('aria-pressed'), 'false');
		await shot(page, 'dashboard-display');
		await page.keyboard.press('Escape');

		await filterStatus(page, 'needs-you');
		await chooseLayout(page, 'list');
		assert.equal(await page.locator('[data-terminay-bot-card]').count(), 0);
		// The filter still applies: only Owl needs you.
		assert.deepEqual(
			await page
				.locator('[data-terminay-bot-row]')
				.evaluateAll((rows) => rows.map((r) => r.dataset.terminayBotRow)),
			[OWL],
		);
		await page.locator('[data-terminay-bots-filter-chip="needs-you"]').click();
		const rows = page.locator('[data-terminay-bot-row]');
		assert.equal(await rows.count(), 3);
		// The list takes the page's width, and has no New bot card.
		assert.equal(await page.locator('.bots-rail').count(), 0);
		assert.equal(
			await page
				.locator('[data-terminay-bots-list]')
				.getByRole('button', { name: 'New bot', exact: true })
				.count(),
			0,
		);
		const heads = await page
			.locator('[data-terminay-bots-list] .tds-col-heads')
			.innerText();
		for (const word of ['Bot', 'Status', 'Last session', 'Next trigger'])
			assert.match(heads, new RegExp(word));
		const owl = page.locator(`[data-terminay-bot-row="${OWL}"]`);
		assert.match(await owl.innerText(), /Owl/);
		assert.match(await owl.innerText(), /Claude Code/);
		assert.match(await owl.innerText(), /No upcoming triggers/);
		await shot(page, 'dashboard-list');

		// Pressing the name opens the bot's chat, as the card's name does.
		await owl.getByRole('button', { name: 'Open Owl', exact: true }).click();
		assert.deepEqual((await page.evaluate(() => window.__opened)).at(-1), {
			serverId: 'local',
			botId: OWL,
			mode: 'chat',
		});
		// More offers the waiting session, Chat, Configure and Disable bot.
		await owl.getByRole('button', { name: 'More for Owl' }).click();
		const menu = page.getByRole('menu');
		for (const name of [
			'Open waiting session',
			'Chat',
			'Configure',
			'Disable bot',
		])
			await menu.getByRole('menuitem', { name }).waitFor();
		await menu.getByRole('menuitem', { name: 'Open waiting session' }).click();
		assert.deepEqual((await page.evaluate(() => window.__opened)).at(-1), {
			serverId: 'local',
			botId: OWL,
			sessionId: 's-owl',
		});
		await owl.getByRole('button', { name: 'More for Owl' }).click();
		await page
			.getByRole('menu')
			.getByRole('menuitem', { name: 'Configure' })
			.click();
		assert.deepEqual((await page.evaluate(() => window.__opened)).at(-1), {
			serverId: 'local',
			botId: OWL,
			mode: 'configure',
		});
		await owl.getByRole('button', { name: 'More for Owl' }).click();
		await page
			.getByRole('menu')
			.getByRole('menuitem', { name: 'Disable bot' })
			.click();
		assert.deepEqual(
			(await calls(page, 'enableBot')).map((c) => c.args),
			[[OWL, false]],
		);

		await searchBots(page, 'finch');
		assert.equal(await rows.count(), 1);
		assert.equal(
			await page.evaluate(() =>
				window.localStorage.getItem('terminay.view.bots-section.v1'),
			),
			'list',
		);
	} finally {
		await page.close();
	}
});

// @covers collection-pages: The chosen view is remembered per page on the device
// @covers terminay-bots: Bots section views
test('the Bots view is remembered, and an unknown one opens Grid', async () => {
	const remembered = await open({
		...FLEET,
		storage: { 'terminay.view.bots-section.v1': 'list' },
	});
	try {
		await remembered.locator('[data-terminay-bot-row]').first().waitFor();
		assert.equal(
			await remembered.locator('[data-terminay-bot-row]').count(),
			3,
		);
		await remembered.locator('[data-terminay-bots-display]').click();
		assert.equal(
			await remembered
				.locator('[data-terminay-bots-view="list"]')
				.getAttribute('aria-pressed'),
			'true',
		);
	} finally {
		await remembered.close();
	}
	const unknown = await open({
		...FLEET,
		storage: { 'terminay.view.bots-section.v1': 'columns' },
	});
	try {
		await unknown.locator('[data-terminay-bot-card]').first().waitFor();
		assert.equal(await unknown.locator('[data-terminay-bot-card]').count(), 3);
		await unknown.locator('[data-terminay-bots-display]').click();
		assert.equal(
			await unknown
				.locator('[data-terminay-bots-view="grid"]')
				.getAttribute('aria-pressed'),
			'true',
		);
	} finally {
		await unknown.close();
	}
});

// @covers terminay-bots: Bots section
test('cards update live, and a waiting bot’s status opens the session in its bot settings tab', async () => {
	const page = await open(FLEET);
	try {
		const finch = page.locator(`[data-terminay-bot-card="${FINCH}"]`);
		await finch.waitFor();
		assert.equal(
			await finch.getAttribute('data-terminay-bot-activity'),
			'stopped',
		);
		await page.evaluate(
			([id, s]) => window.__harness.setSessions(id, [s]),
			[FINCH, session('s-finch', FINCH, { state: 'running' })],
		);
		await page.waitForFunction(
			(id) =>
				document.querySelector(`[data-terminay-bot-card="${id}"]`)?.dataset
					.terminayBotActivity === 'working',
			FINCH,
		);
		// Only the waiting bot's status is a link.
		assert.equal(
			await page.locator('[data-terminay-bots-needs-session]').count(),
			1,
		);
		await page
			.locator(`[data-terminay-bot-card="${OWL}"]`)
			.locator('[data-terminay-bots-needs-session="s-owl"]')
			.click();
		const opened = await page.evaluate(() => window.__opened);
		assert.deepEqual(opened.at(-1), {
			serverId: 'local',
			botId: OWL,
			sessionId: 's-owl',
		});
	} finally {
		await page.close();
	}
});

const ENGINE_DOWN = {
	engine: null,
	available: false,
	reason: 'not-running',
	detail: '',
	pinned: null,
	candidates: [],
	runningContainers: 0,
	botContainers: 0,
	image: { state: 'missing', fingerprint: null, builtAt: null, error: null },
};

// @covers terminay-bots: The Bots section speaks of the engine only when it needs attention
test('an engine problem shows as a banner on the dashboard that opens Settings', async () => {
	const page = await open({ ...FLEET, engine: ENGINE_DOWN });
	try {
		const banner = page.locator(
			'[data-terminay-bots-engine-banner="unavailable"]',
		);
		await banner.waitFor();
		assert.match(await banner.innerText(), /container engine is unavailable/);
		assert.match(await banner.innerText(), /not running/);
		assert.equal(
			await banner.getAttribute('data-terminay-bots-engine-reason'),
			'not-running',
		);
		await shot(page, 'dashboard-engine-banner');
		await banner.getByRole('button', { name: 'Open settings' }).click();
		assert.deepEqual(
			(await calls(page, 'open-settings')).map((c) => c.args),
			[['bots']],
		);
		await banner.getByRole('button', { name: 'Check again' }).click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.command' && c.args[0] === 'bots.engine.check',
			),
		);
	} finally {
		await page.close();
	}
	const unbuilt = await open({
		...FLEET,
		engine: { ...ENGINE_DOWN, engine: 'podman', available: true, reason: null },
	});
	try {
		const banner = unbuilt.locator(
			'[data-terminay-bots-engine-banner="missing"]',
		);
		await banner.waitFor();
		assert.match(await banner.innerText(), /bot image is not built/);
	} finally {
		await unbuilt.close();
	}
});

// @covers terminay-bots: Container engine in Settings
test('Settings › Bots shows the engine, its containers and image, with Check again', async () => {
	const page = await open({ ...FLEET, view: 'engine' });
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="current"]').waitFor();
		const text = await engine.innerText();
		assert.match(text, /Container engine/);
		assert.match(text, /Podman/);
		assert.match(text, /1 \/ 2 running/);
		assert.match(text, /Built and current/);
		await shot(page, 'settings-bots');
		await engine.getByRole('button', { name: 'Check again' }).click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.command' && c.args[0] === 'bots.engine.check',
			),
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: An unavailable engine is explained once
// @covers terminay-bots: The Engine row names what an unavailable engine needs
test('with no container engine, Settings › Bots says so once, in sentences, beside a real status mark', async () => {
	for (const [name, viewport] of [
		['wide', { width: 1280, height: 820 }],
		['phone', { width: 390, height: 780 }],
	]) {
		const page = await open(
			{
				...FLEET,
				view: 'engine',
				engine: {
					...ENGINE_DOWN,
					reason: 'not-installed',
					// What the server really sends beside this reason.
					detail: 'Install Docker or Podman on the server',
				},
			},
			viewport,
		);
		try {
			const note = page.locator(
				'[data-terminay-bots-engine-reason="not-installed"]',
			);
			await note.waitFor();
			await shot(page, `settings-bots-no-engine-${name}`);
			const row = page.locator('.tds-row', { hasText: 'Engine' }).first();
			const mark = await row.locator('.tds-dot').boundingBox();
			const words = (await note.innerText()).trim();
			const problems = [];
			if (words.match(/Install Docker or Podman/g)?.length !== 1)
				problems.push(`message repeats itself: ${words}`);
			if (!words.endsWith('.'))
				problems.push(`message has no closing full stop: ${words}`);
			if (mark === null || mark.height < 6 || mark.width < 6)
				problems.push(
					`status mark is a bare dash: ${mark?.width}×${mark?.height}`,
				);
			const status = (await row.locator('.tds-status').innerText()).trim();
			if (status !== 'Needs you, install an engine')
				problems.push(`status reads: ${status}`);
			if (!(await row.innerText()).includes('None found'))
				problems.push(`row reads: ${await row.innerText()}`);
			assert.deepEqual(problems, []);
		} finally {
			await page.close();
		}
	}
});

const TWO_ENGINES = {
	...ENGINE_DOWN,
	detail: 'Choose a local engine',
	candidates: ['docker', 'podman'].map((kind) => ({
		kind,
		address: `unix:///${kind}.sock`,
		available: true,
		reason: null,
	})),
};

// @covers terminay-bots: An unavailable engine is explained once
// @covers terminay-bots: The Engine row names what an unavailable engine needs
test('several engines and no choice asks for one, in the card, a bot’s recovery and the banner', async () => {
	const ask =
		'More than one container engine is running. Choose the one bots should use.';
	const card = await open({ ...FLEET, view: 'engine', engine: TWO_ENGINES });
	try {
		const note = card.locator('[data-terminay-bots-engine-reason]');
		await note.waitFor();
		assert.equal((await note.innerText()).trim(), ask);
		const row = card.locator('.tds-row', { hasText: 'Engine' }).first();
		assert.match(
			await row.innerText(),
			/Needs you, choose an engine[\s\S]*None in use/,
		);
		assert.equal(
			await card.getByRole('button', { name: 'Use this engine' }).count(),
			2,
		);
	} finally {
		await card.close();
	}
	const tab = await open(TAB({ engine: TWO_ENGINES }));
	try {
		const note = tab.locator(
			'[data-terminay-bot-recovery] [data-terminay-bots-engine-reason]',
		);
		await note.waitFor();
		assert.equal((await note.innerText()).trim(), ask);
	} finally {
		await tab.close();
	}
	const dashboard = await open({ ...FLEET, engine: TWO_ENGINES });
	try {
		const banner = dashboard.locator('[data-terminay-bots-engine-banner]');
		await banner.waitFor();
		const text = await banner.innerText();
		assert.match(text, /No container engine is chosen/);
		assert.ok(text.includes(ask), text);
		assert.doesNotMatch(text, /not running|unavailable/);
	} finally {
		await dashboard.close();
	}
});

for (const reason of ['not-running', 'not-installed'])
	// @covers bot-container-engine: The engine summary names the socket in use
	// @covers terminay-bots: The Engine row names what an unavailable engine needs
	test(`a chosen engine that stopped (${reason}) keeps its name and socket and reads Stopped`, async () => {
		const address = 'unix:///run/user/1000/podman/podman.sock';
		const page = await open({
			...FLEET,
			view: 'engine',
			engine: {
				...ENGINE_DOWN,
				reason,
				engine: 'podman',
				pinned: { kind: 'podman', address },
				detail: 'Start the selected container engine',
			},
		});
		try {
			const row = page.locator('.tds-row', { hasText: 'Engine' }).first();
			await row.locator('.tds-dot[data-status="stopped"]').waitFor();
			assert.match(await row.innerText(), /Stopped[\s\S]*Podman/);
			const socket = page.locator('[data-terminay-bots-engine-socket]');
			assert.ok((await socket.innerText()).includes(address));
		} finally {
			await page.close();
		}
	});

// @covers terminay-bots: An unavailable engine is explained once
test('an engine unavailable for no known reason still says so', async () => {
	const page = await open({
		...FLEET,
		view: 'engine',
		engine: { ...ENGINE_DOWN, reason: null },
	});
	try {
		const note = page.locator('[data-terminay-bots-engine-reason="unknown"]');
		await note.waitFor();
		assert.equal(
			(await note.innerText()).trim(),
			'The container engine cannot be used. Check again.',
		);
		await page.locator('.tds-dot[data-status="failed"]').waitFor();
	} finally {
		await page.close();
	}
});

for (const [reason, text, mark] of [
	['not-installed', /Install Docker or Podman/, 'needs-you'],
	['not-running', /not running/, 'stopped'],
	['permission-denied', /not allowed to use/, 'needs-you'],
	['remote-engine', /another machine/, 'needs-you'],
	['unsupported-engine-mode', /such as rootless Docker/, 'needs-you'],
	['unsupported-platform', /not supported on this platform/, 'failed'],
	['engine-changed', /connection changed/, 'needs-you'],
]) {
	test(`the engine summary explains ${reason}`, async () => {
		const page = await open({
			...FLEET,
			view: 'engine',
			engine: {
				engine: reason === 'unsupported-engine-mode' ? 'docker' : null,
				available: false,
				reason,
				detail: 'A fragment from the server',
				pinned: null,
				candidates:
					reason === 'unsupported-engine-mode'
						? [
								{
									kind: 'podman',
									address: 'unix:///p.sock',
									available: true,
									reason: null,
								},
							]
						: [],
				runningContainers: 0,
				botContainers: 0,
				image: {
					state: 'missing',
					fingerprint: null,
					builtAt: null,
					error: null,
				},
			},
		});
		try {
			const note = page.locator(
				`[data-terminay-bots-engine-reason="${reason}"]`,
			);
			await note.waitFor();
			assert.match(await note.innerText(), text);
			assert.doesNotMatch(await note.innerText(), /fragment/);
			await page
				.locator(`.tds-status .tds-dot[data-status="${mark}"]`)
				.first()
				.waitFor();
			if (reason === 'unsupported-engine-mode') {
				await page.getByRole('button', { name: 'Use this engine' }).click();
				await page.waitForFunction(() =>
					window.__calls.some(
						(c) =>
							c.op === 'transport.command' && c.args[0] === 'bots.engine.use',
					),
				);
			}
		} finally {
			await page.close();
		}
	});
}

// @covers terminay-bots: A bots form's button always answers
// @covers terminay-bots: Creating bots
test('New bot creates a bot with a name and an agent, then opens Configure', async () => {
	const page = await open(FLEET);
	try {
		await page.locator('[data-terminay-bots-new]').click();
		// Create bot always answers: it says what is missing and goes there.
		const create = page.locator('[data-terminay-bots-new-create]');
		assert.equal(await create.isDisabled(), false);
		await page.locator('[data-terminay-bots-new-name]').fill('');
		await create.click();
		await page
			.locator('[data-terminay-bots-new-dialog]')
			.getByText('Give the bot a name.')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bots-new-name]')
				.evaluate((field) => field === document.activeElement),
			true,
		);
		assert.equal((await calls(page, 'save')).length, 0);
		await page.locator('[data-terminay-bots-new-name]').fill('Wren');
		await create.click();
		await page.waitForFunction(() => window.__opened.length > 0);
		const [save] = await calls(page, 'save');
		assert.equal(save.args[0].name, 'Wren');
		assert.equal(save.args[0].agentId, 'codex');
		assert.equal(save.args[0].approvalMode, 'autonomous');
		// A new bot opens where it signs in.
		const opened = await page.evaluate(() => window.__opened.at(-1));
		assert.equal(opened.configTab, 'agent');
	} finally {
		await page.close();
	}
});

const TAB = (patch = {}) => ({
	view: 'tab',
	bots: [bot(BIRD, 'Bird', { agentId: 'claude-code', approvalMode: 'ask' })],
	sessions: {
		[BIRD]: [
			session('s1', BIRD, {
				state: 'running',
				snapshot: { ...session('x', BIRD).snapshot, agentId: 'claude-code' },
			}),
		],
	},
	transcripts: {
		s1: [
			{ kind: 'user', text: 'Check the build' },
			{
				sessionUpdate: 'agent_message_chunk',
				content: { type: 'text', text: 'Looking ' },
			},
			{
				sessionUpdate: 'agent_message_chunk',
				content: { type: 'text', text: 'now.' },
			},
			{
				sessionUpdate: 'tool_call',
				toolCallId: 't1',
				title: 'npm test',
				kind: 'execute',
				status: 'in_progress',
				rawInput: { command: 'npm test' },
			},
			{
				sessionUpdate: 'tool_call_update',
				toolCallId: 't1',
				status: 'completed',
				content: [
					{ type: 'content', content: { type: 'text', text: '12 passing' } },
				],
			},
			{
				sessionUpdate: 'plan',
				entries: [
					{ content: 'Run tests', status: 'completed' },
					{ content: 'Summarise', status: 'in_progress' },
				],
			},
		],
	},
	environments: { [BIRD]: 'running' },
	agents: AGENTS,
	...patch,
});

// @covers bot-message-log: Communication UI
test('shared chat shows communication without provider traces; sessions open separate diagnostics', async () => {
	const page = await open(TAB());
	try {
		await page.getByText('Looking now.', { exact: true }).waitFor();
		assert.equal(await page.locator('[data-terminay-bot-tool]').count(), 0);
		assert.equal(await page.locator('[data-terminay-bot-new-chat]').count(), 0);
		await page.locator('[data-terminay-bot-sess]').first().click();
		await page.locator('[data-terminay-bot-session]').waitFor();
		await page.locator('[data-terminay-bot-tool="t1"]').waitFor();
	} finally {
		await page.close();
	}
});
// @covers terminay-bots: A session can be opened again
// @covers terminay-bots: Sessions list keeps up with streaming sessions
test('Chat can reopen the same session after another session was selected', async () => {
	const page = await open(
		TAB({
			keepBotTabsMounted: true,
			sessionPages: true,
			sessions: { [BIRD]: [session('s1', BIRD), session('s2', BIRD)] },
		}),
	);
	try {
		const openFromChat = page.locator('[data-terminay-bot-sess-open="s1"]');
		const detail = page.locator('[data-terminay-bot-session="s1"]');
		await openFromChat.click();
		await detail.waitFor();

		await page.locator('[data-terminay-bot-session-row="s2"]').click();
		await page.locator('[data-terminay-bot-session="s2"]').waitFor();
		const reads = (await calls(page, 'sessionPage')).length;
		await page.getByRole('button', { name: 'Back to messages' }).click();
		await openFromChat.click();

		await detail.waitFor({ timeout: 2_000 });
		await page.waitForFunction(
			(before) =>
				window.__calls.filter((call) => call.op === 'sessionPage').length > before,
			reads,
			{ timeout: 2_000 },
		);
		assert.equal((await calls(page, 'sessionPage')).length, reads + 1);
	} finally {
		await page.close();
	}
});

test('sending remains available while another execution is running', async () => {
	const page = await open(
		TAB({ sessions: { [BIRD]: [session('s1', BIRD, { state: 'running' })] } }),
	);
	try {
		await page.locator('[data-terminay-bot-composer]').fill('New correction');
		await page.locator('[data-terminay-bot-send]').click();
		await page.getByText('New correction', { exact: true }).waitFor();
		const posted = (await calls(page, 'transport.command')).filter(
			(c) => c.args[0] === 'bots.messages.post',
		);
		assert.equal(posted.length, 1);
		assert.equal(posted[0].args[1].text, 'New correction');
	} finally {
		await page.close();
	}
});

/** Opens a bot item from the cog menu at the end of the bot's header. */
async function botMenu(page, item) {
	await page.locator('[data-terminay-bot-menu]').click();
	await page.locator(`[data-terminay-bot-menu-item="${item}"]`).click();
}

// @covers terminay-bots: Bot tabs
test('the tab keeps its mode, configure tab, and unsent text', async () => {
	const page = await open(TAB());
	try {
		await page.locator('[data-terminay-bot-composer]').fill('half a thought');
		await botMenu(page, 'settings');
		assert.equal(
			await page
				.locator('[data-terminay-bot-config-tab="profile"]')
				.getAttribute('aria-selected'),
			'true',
		);
		assert.equal(await page.locator('.bots-rail').count(), 0);
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await botMenu(page, 'chat');
		assert.equal(
			await page.locator('[data-terminay-bot-composer]').inputValue(),
			'half a thought',
		);
		await botMenu(page, 'settings');
		assert.equal(
			await page
				.locator('[data-terminay-bot-config-tab="memories"]')
				.getAttribute('aria-selected'),
			'true',
		);
	} finally {
		await page.close();
	}
});

/** The words a control is described by: its help, or why it cannot be used. */
function described(control) {
	return control.evaluate(
		(el) =>
			document.getElementById(el.getAttribute('aria-describedby') ?? '')
				?.innerText ?? '',
	);
}

/** Configure › Agent: the agent, its sign-in and its access. */
async function agentTab(patch) {
	const page = await open(TAB(patch));
	await botMenu(page, 'settings');
	await page.locator('[data-terminay-bot-config-tab="agent"]').click();
	await page.locator('[data-terminay-bot-panel="agent"]').waitFor();
	return page;
}

test('an Autonomous-only agent shows the approval mode fixed, with the reason', async () => {
	const page = await agentTab({ bots: [bot(BIRD, 'Bird')] });
	try {
		const approval = page.getByRole('combobox', {
			name: 'Approval',
			exact: true,
		});
		assert.equal(await approval.getAttribute('data-value'), 'autonomous');
		assert.match(
			await page.locator('[data-terminay-bot-approval-note]').innerText(),
			/cannot ask permission inside a container/,
		);
		await approval.click();
		const ask = page.locator('[role="option"][data-value="ask"]');
		assert.equal(await ask.getAttribute('aria-disabled'), 'true');
		assert.match(
			await ask.innerText(),
			/cannot ask permission inside a container/,
		);
		// Pressing it changes nothing.
		assert.equal(await ask.isDisabled(), true);
		await ask.click({ force: true });
		assert.equal(await approval.getAttribute('data-value'), 'autonomous');
		await shot(page, 'profile');
	} finally {
		await page.close();
	}
});

test('the agent picker groups agents by extension with their status and action', async () => {
	const page = await agentTab({});
	try {
		await page.locator('[data-terminay-bot-profile="agent"]').click();
		const list = page.getByRole('listbox', { name: 'Agent', exact: true });
		const groups = await list.locator('.tds-group').allInnerTexts();
		assert.deepEqual(groups, ['Built-in agents', 'Acme agents']);
		assert.match(
			await list
				.locator('[role="option"][data-value="claude-code"]')
				.innerText(),
			/Not signed in · Add a sign-in token/,
		);
		await list.locator('[role="option"][data-value="codex"]').click();
		assert.equal(
			await page
				.locator('[data-terminay-bot-profile="model"]')
				.getAttribute('data-value'),
			'',
		);
	} finally {
		await page.close();
	}
});

test('Claude Code offers only tokens, shows only the chosen one, and a saved secret is never shown', async () => {
	const page = await agentTab({
		signIn: {
			device: null,
			tokens: [
				{
					variable: 'CLAUDE_CODE_OAUTH_TOKEN',
					kind: 'sign-in-token',
					label: 'Sign-in token',
					help: '',
					configured: false,
				},
				{
					variable: 'ANTHROPIC_API_KEY',
					kind: 'api-key',
					label: 'API key',
					help: '',
					configured: false,
				},
			],
		},
	});
	try {
		// Not signed in: only the choice, until a way is chosen.
		await page.locator('[data-terminay-bot-signin-choice]').waitFor();
		assert.equal(await page.locator('[data-terminay-bot-token]').count(), 0);
		await pick(page, 'Signs in with', 'ANTHROPIC_API_KEY');
		await page
			.locator('[data-terminay-bot-token="ANTHROPIC_API_KEY"]')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-signin-option="host-login"]')
				.count(),
			0,
		);
		// Only the chosen way's controls are shown.
		assert.equal(await page.locator('[data-terminay-bot-token]').count(), 1);
		// Save always answers: with nothing pasted it says so and goes to the field.
		const tokenSave = page.locator(
			'[data-terminay-bot-token="ANTHROPIC_API_KEY"] button[type="submit"]',
		);
		assert.equal(await tokenSave.isDisabled(), false);
		await tokenSave.click();
		await page
			.locator('[data-terminay-bot-token="ANTHROPIC_API_KEY"]')
			.getByText('Paste the API key first.')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-token-input="ANTHROPIC_API_KEY"]')
				.evaluate((field) => field === document.activeElement),
			true,
		);
		const secret = 'sk-ant-secret-value-123';
		await page
			.locator('[data-terminay-bot-token-input="ANTHROPIC_API_KEY"]')
			.fill(secret);
		await page
			.locator(
				'[data-terminay-bot-token="ANTHROPIC_API_KEY"] button[type="submit"]',
			)
			.click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.commandWithBody' &&
					c.args[0] === 'bots.credentials.save',
			),
		);
		assert.equal(
			await page
				.locator('[data-terminay-bot-token-input="ANTHROPIC_API_KEY"]')
				.inputValue(),
			'',
		);
		const html = await page.content();
		assert.equal(html.includes(secret), false);
		assert.match(
			await page
				.locator('[data-terminay-bot-token="ANTHROPIC_API_KEY"]')
				.innerText(),
			/agent and the tools it runs can read this token/,
		);
	} finally {
		await page.close();
	}
});

test('Copy from another bot lists only bots with that token saved', async () => {
	const token = (variable, copySources) => ({
		variable,
		kind: 'sign-in-token',
		label: variable,
		help: '',
		configured: false,
		copySources,
	});
	const page = await agentTab({
		bots: [
			bot(BIRD, 'Bird', { agentId: 'claude-code', approvalMode: 'ask' }),
			bot(OWL, 'Owl', { agentId: 'claude-code', approvalMode: 'ask' }),
			bot(FINCH, 'Finch', { agentId: 'claude-code', approvalMode: 'ask' }),
		],
		signIn: {
			device: null,
			tokens: [
				token('CLAUDE_CODE_OAUTH_TOKEN', [OWL]),
				token('ANTHROPIC_API_KEY', []),
			],
		},
	});
	try {
		await pick(page, 'Signs in with', 'CLAUDE_CODE_OAUTH_TOKEN');
		const withSource = page.locator(
			'[data-terminay-bot-token="CLAUDE_CODE_OAUTH_TOKEN"]',
		);
		await withSource.waitFor();
		// One menu beside Save lists the bots to copy from.
		await withSource
			.getByRole('button', { name: 'Copy from another bot', exact: true })
			.click();
		const names = await page
			.getByRole('menu', { name: 'Copy from another bot', exact: true })
			.getByRole('menuitem')
			.allInnerTexts();
		assert.deepEqual(names, ['Owl']);
		await page.keyboard.press('Escape');
		await pick(page, 'Signs in with', 'ANTHROPIC_API_KEY');
		const without = page.locator(
			'[data-terminay-bot-token="ANTHROPIC_API_KEY"]',
		);
		await without.waitFor();
		assert.equal(
			await without
				.getByRole('button', { name: 'Copy from another bot', exact: true })
				.count(),
			0,
		);
	} finally {
		await page.close();
	}
});

test('Chat shows the not-signed-in refusal with a link to Sign-in', async () => {
	const page = await open(
		TAB({
			bots: [{ ...bot(BIRD, 'Bird'), signIn: { kind: 'none' } }],
			sessions: {},
			sendRefusal:
				'This bot is not signed in. Choose how it signs in under Configure › Agent › Sign-in.',
		}),
	);
	try {
		await page.locator('[data-terminay-bot-composer]').fill('hello');
		await page.locator('[data-terminay-bot-send]').click();
		const note = page.getByRole('alert');
		await note.waitFor();
		assert.match(await note.innerText(), /not signed in/);
		await page
			.locator('[data-terminay-bot-open-signin]')
			.evaluate((el) => el.click());
		await page.locator('[data-terminay-bot-panel="agent"]').waitFor();
	} finally {
		await page.close();
	}
});

const START_FAILED =
	'The execution could not start. Check sign-in and the container engine, then retry.';
const failedChat = (starts) =>
	TAB({ bots: [bot(BIRD, 'Bird')], sessions: {}, starts });
async function sendChat(page, text) {
	await page.locator('[data-terminay-bot-composer]').fill(text);
	await page.locator('[data-terminay-bot-send]').click();
	await page.getByText(text, { exact: true }).waitFor();
}
const startFailures = (page) =>
	page.locator('[data-terminay-bot-start-failure]');

// @covers bot-message-log: Start-failure warning in Chat
test('a start failure warning hides once a later message starts', async () => {
	const page = await open(failedChat([START_FAILED, null]));
	try {
		await sendChat(page, 'first try');
		await startFailures(page).first().waitFor();
		assert.match(await startFailures(page).innerText(), /then retry\./);
		await shot(page, 'start-failure-warning');
		await sendChat(page, 'second try');
		await startFailures(page).first().waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Start-failure warning in Chat
test('each unresolved start failure shows its own warning until deleted', async () => {
	const page = await open(failedChat([START_FAILED, START_FAILED]));
	try {
		await sendChat(page, 'first try');
		await sendChat(page, 'second try');
		await page.waitForFunction(
			() =>
				document.querySelectorAll('[data-terminay-bot-start-failure]')
					.length === 2,
		);
		await page
			.getByText('first try', { exact: true })
			.click({ button: 'right' });
		await page.getByText('Delete message').click();
		await page.waitForFunction(
			() =>
				document.querySelectorAll('[data-terminay-bot-start-failure]')
					.length === 1,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Dismissing a start failure
test('Dismiss hides a start failure through the server', async () => {
	const page = await open(failedChat([START_FAILED]));
	try {
		await sendChat(page, 'first try');
		await page.locator('[data-terminay-bot-start-failure-dismiss]').click();
		await startFailures(page).first().waitFor({ state: 'detached' });
		await shot(page, 'start-failure-dismissed');
		const sent = (await calls(page, 'transport.command')).filter(
			(c) => c.args[0] === 'bots.messages.dismiss',
		);
		assert.equal(sent.length, 1);
		assert.equal(sent[0].args[1].revision, 1);
		assert.equal(sent[0].args[1].attempt, 1);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Retrying a start failure
test('Retry hides the warning when the execution starts', async () => {
	const page = await open(failedChat([START_FAILED, null]));
	try {
		await sendChat(page, 'first try');
		await page.locator('[data-terminay-bot-start-failure-retry]').click();
		await startFailures(page).first().waitFor({ state: 'detached' });
		await shot(page, 'start-failure-retried');
		const commands = (await calls(page, 'transport.command')).map(
			(c) => c.args[0],
		);
		assert.equal(
			commands.filter((op) => op === 'bots.messages.retry').length,
			1,
		);
		assert.equal(
			commands.filter((op) => op === 'bots.messages.post').length,
			1,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Retrying a start failure
test('Retry keeps the warning with the new reason when it fails again', async () => {
	const page = await open(
		failedChat([START_FAILED, 'This bot is not signed in.']),
	);
	try {
		await sendChat(page, 'first try');
		await page.locator('[data-terminay-bot-start-failure-retry]').click();
		await page
			.locator('[data-terminay-bot-start-failure]', {
				hasText: 'This bot is not signed in.',
			})
			.waitFor();
		assert.equal(await startFailures(page).count(), 1);
		await shot(page, 'start-failure-retry-failed-again');
		await page.locator('[data-terminay-bot-start-failure-retry]').click();
		const retries = (await calls(page, 'transport.command')).filter(
			(c) => c.args[0] === 'bots.messages.retry',
		);
		assert.deepEqual(
			retries.map((c) => c.args[1].attempt),
			[1, 2],
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Dismissing a start failure
test('a dismissal from another client hides the warning', async () => {
	const page = await open(failedChat([START_FAILED]));
	try {
		await sendChat(page, 'first try');
		const id = await startFailures(page)
			.first()
			.getAttribute('data-terminay-bot-start-failure');
		await page.evaluate(
			([botId, messageId]) => window.__dismissElsewhere(botId, messageId),
			[BIRD, id],
		);
		await startFailures(page).first().waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

const CODEX_SIGN_IN = (signedIn) => ({
	device: {
		label: 'Sign in with ChatGPT',
		help: 'Opens a code to enter on chatgpt.com.',
		signedIn,
	},
	tokens: [
		{
			variable: 'OPENAI_API_KEY',
			kind: 'api-key',
			label: 'API key',
			help: '',
			configured: false,
		},
	],
});

// @covers terminay-bots: Profile and Agent tabs divide a bot's settings
test('the Agent tab saves only its own setting, and Profile saves no agent setting', async () => {
	const page = await agentTab({});
	try {
		await pick(page, 'Approval', 'autonomous');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'save'),
		);
		const [agentSave] = await calls(page, 'save');
		assert.equal(agentSave.args[0].approvalMode, 'autonomous');
		for (const key of [
			'description',
			'instructions',
			'rememberRules',
			'modelId',
			'terminayMcpAccess',
			'inspectOtherBots',
			'signIn',
		])
			assert.equal(key in agentSave.args[0], false, key);
		await page.locator('[data-terminay-bot-config-tab="profile"]').click();
		const name = page.locator('[data-terminay-bot-profile="name"]');
		await name.fill('Robin');
		await name.press('Tab');
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'save').length === 2,
		);
		const profileSave = (await calls(page, 'save'))[1].args[0];
		assert.equal(profileSave.name, 'Robin');
		for (const key of [
			'modelId',
			'approvalMode',
			'terminayMcpAccess',
			'inspectOtherBots',
			'signIn',
		])
			assert.equal(key in profileSave, false, key);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot's reasoning level follows its model
test('Reasoning lets a device-signed-in bot clear a stale level without rereading its catalog', async () => {
	const page = await agentTab({
		agents: [{ ...AGENTS[0], nativeModels: true }],
		bots: [bot(BIRD, 'Bird', {
			modelId: 'gpt-luna',
			reasoningEffort: 'high',
			signIn: { kind: 'device' },
			deviceSignInRevision: 12,
		})],
		holdModelCatalog: true,
	});
	try {
		await page.setViewportSize({ width: 1440, height: 820 });
		const row = page.getByRole('combobox', { name: 'Reasoning', exact: true });
		await page.getByText('Loading reasoning levels…').waitFor();
		assert.equal(await row.textContent(), 'High');
		assert.equal(await page.getByText(/is no longer listed/).count(), 0);
		await page.evaluate(() => window.__releaseModelCatalog());
		await page.getByText('High is no longer listed. Choose Default to clear it.').waitFor();
		const model = page.getByRole('combobox', { name: 'Model', exact: true });
		assert.ok((await row.boundingBox()).width > 320);
		assert.equal((await row.boundingBox()).width, (await model.boundingBox()).width);
		await pick(page, 'Reasoning', '');
		await page.getByText('This model does not list supported reasoning levels.').waitFor();
		assert.equal(await row.getAttribute('aria-disabled'), 'true');
		assert.equal((await calls(page, 'models')).length, 1);
		const [save] = await calls(page, 'save');
		assert.equal(save.args[0].reasoningEffort, null);
		assert.equal('modelId' in save.args[0], false);
		assert.equal(typeof save.args[0].expectedReasoningContext, 'string');
	} finally {
		await page.close();
	}
});

test('Reasoning keeps a saved level visible when the catalog fails', async () => {
	const page = await agentTab({
		agents: [{ ...AGENTS[0], nativeModels: true }],
		bots: [bot(BIRD, 'Bird', { modelId: 'gpt-luna', reasoningEffort: 'high' })],
		modelCatalogUnavailable: true,
	});
	try {
		const row = page.getByRole('combobox', { name: 'Reasoning', exact: true });
		await page.getByText('Model details could not load. Try again under Model.').waitFor();
		assert.equal(await row.textContent(), 'High');
		assert.equal(await row.getAttribute('aria-disabled'), 'true');
		assert.equal(await page.getByText(/is no longer listed/).count(), 0);
	} finally {
		await page.close();
	}
});

test('an Agent tab change made while the agent is still saving names the new agent', async () => {
	const page = await agentTab({ saveDelayMs: 400 });
	try {
		await pick(page, 'Agent', 'codex');
		// Pressed while the agent's save is still on its way.
		await page.locator('[data-terminay-bot-terminay-mcp]').click();
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'save').length === 2,
		);
		const [agentSave, accessSave] = (await calls(page, 'save')).map(
			(c) => c.args[0],
		);
		assert.equal(agentSave.agentId, 'codex');
		assert.equal(accessSave.agentId, 'codex');
		assert.equal(accessSave.terminayMcpAccess, true);
	} finally {
		await page.close();
	}
});

test('a new bot shows Not signed in, and has no shared-login option', async () => {
	const page = await agentTab({
		bots: [{ ...bot(BIRD, 'Bird'), signIn: { kind: 'none' } }],
		signIn: CODEX_SIGN_IN(false),
	});
	try {
		const section = page.locator('[data-terminay-bot-signin="none"]');
		await section.waitFor();
		assert.match(await section.innerText(), /not signed in/i);
		assert.equal(
			await page
				.locator('[data-terminay-bot-signin-option="host-login"]')
				.count(),
			0,
		);
		// Only the choice shows until a way is chosen.
		const choice = page.locator('[data-terminay-bot-signin-choice]');
		assert.equal(await choice.getAttribute('data-value'), '');
		assert.equal(await page.locator('[data-terminay-bot-device]').count(), 0);
		assert.equal(await page.locator('[data-terminay-bot-token]').count(), 0);
		// Choosing the device sign-in shows Sign in and saves nothing yet.
		await pick(page, 'Signs in with', 'device');
		await page.locator('[data-terminay-bot-device="signed-out"]').waitFor();
		assert.equal(
			(await calls(page, 'save')).some((c) => c.args[0]?.signIn !== undefined),
			false,
		);
	} finally {
		await page.close();
	}
});

test('device sign-in opens an inline terminal for the sign-in command, and Close abandons it', async () => {
	const page = await agentTab({
		bots: [{ ...bot(BIRD, 'Bird'), signIn: { kind: 'none' } }],
		signIn: CODEX_SIGN_IN(false),
	});
	try {
		await pick(page, 'Signs in with', 'device');
		await page.locator('[data-terminay-bot-device="signed-out"]').waitFor();
		await page.locator('[data-terminay-bot-device-start]').click();
		await page.locator('[data-terminay-bot-device-terminal]').waitFor();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'transport.command' && c.args[0] === 'bots.shell.open',
			),
		);
		const open = (await calls(page, 'transport.command')).find(
			(c) => c.args[0] === 'bots.shell.open',
		);
		assert.equal(open.args[1].purpose, 'sign-in');
		await page
			.locator('[data-terminay-bot-device-terminal] button', {
				hasText: 'Close',
			})
			.click();
		assert.equal(
			await page.locator('[data-terminay-bot-device-terminal]').count(),
			0,
		);
		// Abandoning changes nothing: the bot is still not signed in.
		assert.equal(
			(await calls(page, 'save')).some((c) => c.args[0]?.signIn !== undefined),
			false,
		);
	} finally {
		await page.close();
	}
});

test('a refused Agent tab save shows the saved value again, with why at the control', async () => {
	const page = await agentTab({ saveRefusal: 'The server is read-only.' });
	try {
		await pick(page, 'Approval', 'autonomous');
		const error = page.getByText('Still Ask me. The server is read-only.');
		await error.waitFor();
		assert.equal(await picked(page, 'Approval'), 'ask');
	} finally {
		await page.close();
	}
});

test('changing the model keeps an open device sign-in terminal and its way', async () => {
	const page = await agentTab({
		bots: [{ ...bot(BIRD, 'Bird'), signIn: { kind: 'none' } }],
		signIn: CODEX_SIGN_IN(false),
	});
	try {
		await pick(page, 'Signs in with', 'device');
		await page.locator('[data-terminay-bot-device-start]').click();
		await page.locator('[data-terminay-bot-device-terminal]').waitFor();
		await pick(page, 'Model', 'gpt-luna');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'save' && c.args[0]?.modelId),
		);
		await page.waitForTimeout(200);
		assert.equal(
			await page.locator('[data-terminay-bot-device-terminal]').count(),
			1,
		);
		assert.equal(await picked(page, 'Signs in with'), 'device');
	} finally {
		await page.close();
	}
});

test('a device-signed-in bot can choose it and sign out', async () => {
	const page = await agentTab({
		bots: [{ ...bot(BIRD, 'Bird'), signIn: { kind: 'device' } }],
		signIn: CODEX_SIGN_IN(true),
	});
	try {
		await page.locator('[data-terminay-bot-device="signed-in"]').waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-signin-choice]')
				.getAttribute('data-value'),
			'device',
		);
		await page.locator('[data-terminay-bot-device-signout]').click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.command' &&
					c.args[0] === 'bots.credentials.device-sign-out',
			),
		);
	} finally {
		await page.close();
	}
});

async function environment(sub, patch = {}) {
	const page = await open(TAB(patch));
	await botMenu(page, 'settings');
	await page.locator('[data-terminay-bot-config-tab="environment"]').click();
	// Overview is the Environment place itself; the other views open from its rows.
	if (sub !== 'overview')
		await page.locator(`[data-terminay-bot-env-tab="${sub}"]`).click();
	return page;
}

/** Leaves an Environment view for the Overview, by the back link in the tabs' row. */
async function backToEnvironment(page) {
	await page
		.locator('[data-terminay-bot-tab]')
		.locator('.tds-back')
		.and(page.getByRole('button', { name: 'Environment' }))
		.click();
	await page.locator('[data-terminay-bot-env-state]').waitFor();
}

test('Environment views open from rows on the Overview and return by the back link, with no tabs inside the tab', async () => {
	const page = await environment('overview');
	try {
		await page.locator('[data-terminay-bot-env-state="running"]').waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-panel="environment"] [role="tablist"]')
				.count(),
			0,
		);
		for (const [sub, shown] of [
			['files', '[data-terminay-bot-files]'],
			['containers', '[data-terminay-bot-env-containers]'],
		]) {
			await page.locator(`[data-terminay-bot-env-tab="${sub}"]`).click();
			await page.locator(shown).waitFor();
			assert.equal(
				await page.locator('[data-terminay-bot-env-state]').count(),
				0,
			);
			await backToEnvironment(page);
			assert.equal(await page.locator(shown).count(), 0);
		}
	} finally {
		await page.close();
	}
});

test('Environment › Overview shows state, image, limits and usage, with Update now for an out-of-date container', async () => {
	const page = await environment('overview');
	try {
		await page.locator('[data-terminay-bot-env-state="running"]').waitFor();
		const text = await page
			.locator('[data-terminay-bot-env-state]')
			.innerText();
		assert.match(text, /terminay-bot-birdbot00001-home/);
		assert.match(text, /2 CPU/);
		await page
			.locator('[data-terminay-bot-env-state]')
			.getByText('12.5%')
			.waitFor();
		const reads = (await calls(page, 'overview')).map((c) => c.args[2]);
		// State first, then usage: the Overview never waits on usage to render.
		assert.deepEqual(reads.slice(0, 2), [{ usage: false }, undefined]);
		const outdated = page.locator('[data-terminay-bot-env-outdated]');
		await outdated.waitFor();
		assert.match(
			await outdated.innerText(),
			/An update is ready\s+It installs before the next run, while no shell or desktop is open\./,
		);
		await outdated.getByRole('button', { name: 'Update now' }).click();
		await page.getByRole('alertdialog').waitFor();
		assert.match(
			await page.getByRole('alertdialog').innerText(),
			/home volume is kept/,
		);
		await page.getByRole('button', { name: 'Cancel' }).click();
		const before = (await calls(page, 'overview')).length;
		await page.locator('[data-terminay-bot-env-refresh]').click();
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'overview').length > n,
			before,
		);
		await shot(page, 'environment-overview');
	} finally {
		await page.close();
	}
});

test('Start from the Overview re-reads state only, never usage', async () => {
	const page = await environment('overview', {
		environments: { [BIRD]: 'stopped' },
	});
	try {
		await page.locator('[data-terminay-bot-env-state="stopped"]').waitFor();
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'overview').length >= 2,
		);
		const before = (await calls(page, 'overview')).length;
		await page.locator('[data-terminay-bot-env-action="start"]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'refreshBot'),
		);
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'overview').length > n,
			before,
		);
		await page.waitForTimeout(200);
		const after = (await calls(page, 'overview')).slice(before);
		assert.ok(after.length > 0);
		for (const call of after) assert.deepEqual(call.args[2], { usage: false });
	} finally {
		await page.close();
	}
});

test('a state read that lands after the full read does not replace it', async () => {
	const page = await environment('overview', {
		overviewDelayMs: { state: 500 },
	});
	try {
		const panel = page.locator('[data-terminay-bot-env-state]');
		await panel.getByText('12.5%').waitFor();
		await page.waitForTimeout(700);
		assert.match(await panel.innerText(), /12\.5%/);
		assert.match(await panel.innerText(), /container started/);
	} finally {
		await page.close();
	}
});

test('when usage cannot be read, the Overview keeps its state and shows the figures as unavailable', async () => {
	const page = await environment('overview', {
		overviewFullRefusal: 'The container engine is not answering.',
	});
	try {
		const panel = page.locator('[data-terminay-bot-env-state="running"]');
		await panel.waitFor();
		await panel.getByText('The container engine is not answering.').waitFor();
		const text = await panel.innerText();
		assert.doesNotMatch(text, /Reading…/);
		assert.match(text, /Home size\s+—/);
		assert.match(text, /The log could not be read\./);
		assert.equal(
			await page.locator('[data-terminay-bot-env-refresh]').isDisabled(),
			false,
		);
	} finally {
		await page.close();
	}
});

test('a usage failure before the state response still renders state and its error', async () => {
	const page = await environment('overview', {
		overviewDelayMs: { state: 200 },
		overviewFullRefusal: 'Usage failed before state arrived.',
	});
	try {
		const panel = page.locator('[data-terminay-bot-env-state="running"]');
		await panel.waitFor();
		await panel.getByText('Usage failed before state arrived.').waitFor();
		assert.match(await panel.innerText(), /Home size\s+—/);
		assert.doesNotMatch(await panel.innerText(), /Reading…/);
	} finally {
		await page.close();
	}
});

test('a failed Refresh clears old figures and keeps the state visible', async () => {
	const page = await environment('overview');
	try {
		const panel = page.locator('[data-terminay-bot-env-state="running"]');
		await panel.getByText('12.5%').waitFor();
		await page.evaluate(() => {
			window.__scenario.overviewFullRefusal = 'Refresh failed.';
		});
		await page.locator('[data-terminay-bot-env-refresh]').click();
		await panel.getByText('Refresh failed.').waitFor();
		assert.match(await panel.innerText(), /Home size\s+—/);
		assert.doesNotMatch(
			await panel.innerText(),
			/12\.5%|Reading…|container started/,
		);
	} finally {
		await page.close();
	}
});

test('a stopped out-of-date bot shows no update notice: it updates when it starts', async () => {
	const page = await environment('overview', {
		environments: { [BIRD]: 'stopped' },
	});
	try {
		await page.locator('[data-terminay-bot-env-state="stopped"]').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-env-outdated]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

test('an out-of-date image alone shows no engine card or update notice above Chat', async () => {
	const page = await open(
		TAB({
			engine: {
				engine: 'docker',
				available: true,
				reason: null,
				detail: '',
				pinned: { kind: 'docker', address: 'unix:///var/run/docker.sock' },
				candidates: [],
				runningContainers: 1,
				botContainers: 1,
				image: {
					state: 'outdated',
					fingerprint: 'abc',
					builtAt: 1,
					error: null,
				},
			},
		}),
	);
	try {
		await page.getByText('Looking now.', { exact: true }).waitFor();
		const recovery = page.locator('[data-terminay-bot-recovery]');
		assert.equal(await recovery.locator('.bots-engine').isVisible(), false);
		assert.equal(
			await recovery.locator('[data-terminay-bot-recovery-notice]').count(),
			0,
		);
		assert.equal(
			await recovery.getByRole('button', { name: 'Check again' }).isVisible(),
			false,
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot's limits save on their own
test('Environment › Overview settings: default proxy, limits and idle stop save, pending changes offer Recreate', async () => {
	const page = await environment('overview', { limitsChangePending: true });
	try {
		const settings = page.locator('[data-terminay-bot-env-settings]');
		await settings.waitFor();
		await page.locator('[data-terminay-bot-env-pending]').waitFor();
		assert.match(
			await page.locator('[data-terminay-bot-env-pending]').innerText(),
			/new limits apply when the container is recreated/,
		);

		await settings
			.locator('[data-terminay-bot-engine-access="proxy"]')
			.waitFor();
		assert.equal(
			await settings
				.getByRole('switch', { name: 'Share engine socket' })
				.count(),
			0,
		);
		assert.equal((await calls(page, 'setSettings')).length, 0);

		// Limits: invalid input is explained, valid input saves.
		const cpus = settings.locator('[data-terminay-bot-env-limit="cpus"]');
		await cpus.fill('0');
		assert.match(await settings.innerText(), /CPUs must be more than 0/);
		// Limits save on leaving the field (rule 33): there is no Save button,
		// and a wrong value saves nothing and is marked not saved.
		assert.equal(
			await settings.locator('[data-terminay-bot-env-limits-save]').count(),
			0,
		);
		await cpus.press('Tab');
		const limitsState = settings.locator(
			'[data-terminay-bot-env-limits-state]',
		);
		assert.equal(
			await limitsState.getAttribute('data-terminay-bot-env-limits-state'),
			'unsaved',
		);
		assert.equal((await calls(page, 'setSettings')).length, 0);
		await cpus.fill('4');
		assert.match(await limitsState.innerText(), /Not saved yet/);
		assert.equal((await calls(page, 'setSettings')).length, 0);
		await cpus.press('Tab');
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'setSettings').length === 1,
		);
		const limits = (await calls(page, 'setSettings'))[0].args[0];
		assert.deepEqual(limits.limits, {
			cpus: 4,
			memoryBytes: 4 * 1024 ** 3,
			pids: 512,
		});

		assert.equal(
			await settings
				.locator('[data-terminay-bot-env-idle]')
				.getAttribute('data-value'),
			String(30 * 60_000),
		);
		await pick(settings, 'Stop when idle for', 'null');
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'setSettings').length === 2,
		);
		assert.equal(
			(await calls(page, 'setSettings'))[1].args[0].idleStopMs,
			null,
		);
		await shot(page, 'environment-settings');

		// A limit also saves a second after the last key, with focus still in it.
		const pids = settings.locator('[data-terminay-bot-env-limit="pids"]');
		await pids.fill('256');
		assert.equal((await calls(page, 'setSettings')).length, 2);
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'setSettings').length === 3,
		);
		assert.equal(
			(await calls(page, 'setSettings'))[2].args[0].limits.pids,
			256,
		);
		assert.equal(
			await pids.evaluate((field) => field === document.activeElement),
			true,
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot's limits save on their own
test('Environment › Overview preserves the saved bot memory limit', async () => {
	const page = await environment('overview', {
		savedMemoryBytes: 256 * 1024 ** 2,
	});
	try {
		const settings = page.locator('[data-terminay-bot-env-settings]');
		await settings.waitFor();
		// Leave the loaded settings alone past the one-second autosave delay.
		await page.waitForTimeout(1_200);
		assert.deepEqual(
			(await calls(page, 'setSettings')).map((call) => call.args[0]),
			[],
		);
		const memory = settings.getByRole('textbox', { name: 'Memory, in GiB' });
		assert.equal(await memory.inputValue(), '0.25');
		if (SHOTS) {
			await page.addStyleTag({
				content: 'html, body, #root { background: var(--tds-bg); }',
			});
			for (const [colorScheme, width] of [
				['dark', 960],
				['light', 390],
			]) {
				await page.setViewportSize({ width, height: 900 });
				await page.emulateMedia({ colorScheme });
				await memory.scrollIntoViewIfNeeded();
				await shot(page, `environment-memory-${colorScheme}`);
			}
		}
	} finally {
		await page.close();
	}
});

test('Environment › Overview round-trips memory at both supported bounds', async () => {
	for (const savedMemoryBytes of [16 * 1024 ** 2, Number.MAX_SAFE_INTEGER]) {
		const page = await environment('overview', { savedMemoryBytes });
		try {
			const settings = page.locator('[data-terminay-bot-env-settings]');
			const memory = settings.getByRole('textbox', { name: 'Memory, in GiB' });
			assert.equal(
				Math.round(Number(await memory.inputValue()) * 1024 ** 3),
				savedMemoryBytes,
			);
			assert.equal(
				await settings
					.locator('[data-terminay-bot-env-limits-state]')
					.getAttribute('data-terminay-bot-env-limits-state'),
				'saved',
			);
			await page.waitForTimeout(1_200);
			assert.deepEqual(await calls(page, 'setSettings'), []);
		} finally {
			await page.close();
		}
	}
});

test('Environment › Overview keeps the exact memory byte count when CPUs change', async () => {
	const savedMemoryBytes = 256 * 1024 ** 2 + 1;
	const page = await environment('overview', { savedMemoryBytes });
	try {
		const settings = page.locator('[data-terminay-bot-env-settings]');
		const cpus = settings.getByRole('textbox', { name: 'CPUs' });
		await cpus.fill('4');
		await cpus.press('Tab');
		await page.waitForFunction(() =>
			window.__calls.some((call) => call.op === 'setSettings'),
		);
		assert.deepEqual((await calls(page, 'setSettings'))[0].args[0].limits, {
			cpus: 4,
			memoryBytes: savedMemoryBytes,
			pids: 512,
		});
	} finally {
		await page.close();
	}
});

test('Environment › Overview saves intentional memory edits once each', async () => {
	const page = await environment('overview', {
		savedMemoryBytes: 256 * 1024 ** 2,
	});
	try {
		const memory = page.getByRole('textbox', { name: 'Memory, in GiB' });
		const edits = [
			['1.25', 1_342_177_280],
			['0.3', 322_122_547],
		];
		for (const [index, [input, memoryBytes]] of edits.entries()) {
			await memory.fill(input);
			await memory.press('Tab');
			await page
				.locator(`[data-terminay-bot-env-settings="${index + 2}"]`)
				.waitFor();
			assert.equal(
				(await calls(page, 'setSettings'))[index].args[0].limits.memoryBytes,
				memoryBytes,
			);
		}
		await page.waitForTimeout(1_200);
		assert.equal((await calls(page, 'setSettings')).length, edits.length);
		await page.locator('[data-terminay-bot-env-tab="files"]').click();
		await memory.waitFor({ state: 'detached' });
		await backToEnvironment(page);
		assert.equal(await memory.inputValue(), '0.3');
		await page.waitForTimeout(1_200);
		assert.equal((await calls(page, 'setSettings')).length, edits.length);
	} finally {
		await page.close();
	}
});

test('Environment › Overview: a stale save is read again, not overwritten', async () => {
	const page = await environment('overview', { settingsRefusal: 'conflict' });
	try {
		const settings = page.locator('[data-terminay-bot-env-settings]');
		await settings.waitFor();
		const before = (await calls(page, 'settings')).length;
		await pick(settings, 'Stop when idle for', String(60 * 60_000));
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'settings').length > n,
			before,
		);
		await settings.getByText(/changed elsewhere/).waitFor();
	} finally {
		await page.close();
	}
});

test('Environment › Files lists the home and shows credential links as locked', async () => {
	const page = await environment('files', {
		files: [
			{ name: '.codex', kind: 'dir', size: 0, mtime: NOW },
			{ name: 'auth.json', kind: 'credential-link', size: 0, mtime: NOW },
			{ name: 'notes.md', kind: 'file', size: 120, mtime: NOW },
			{ name: 'shortcut', kind: 'link', size: 0, mtime: NOW },
			{ name: 'pipe', kind: 'other', size: 0, mtime: NOW },
		],
	});
	try {
		await page.locator('[data-terminay-bot-file="notes.md"]').waitFor();
		const locked = page.locator('[data-terminay-bot-file="auth.json"]');
		assert.equal(await locked.locator('button.bots-rowbtn').isDisabled(), true);
		assert.match(await locked.innerText(), /Locked/);
		for (const name of ['shortcut', 'pipe']) {
			await page
				.getByRole('button', { name: `More actions for ${name}` })
				.click();
			assert.deepEqual(await page.getByRole('menuitem').allTextContents(), [
				'Rename',
				'Delete',
			]);
			await page.keyboard.press('Escape');
		}
		// Switching directly between two keyboard menus must focus the new
		// menu even when autoFocus was already true on the previous one.
		await page
			.getByRole('button', { name: 'More actions for notes.md' })
			.focus();
		await page.keyboard.press('Enter');
		await page
			.getByRole('button', { name: 'More actions for shortcut' })
			.focus();
		await page.keyboard.press('Shift+F10');
		await page.waitForFunction(
			() => document.activeElement?.textContent === 'Rename',
		);
		assert.equal(
			await page.getByRole('menu', { name: 'Actions for shortcut' }).count(),
			1,
		);
	} finally {
		await page.close();
	}
});

test('Environment › Shell opens a shell stream sized to the terminal', async () => {
	const page = await environment('shell');
	try {
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'transport.command' && c.args[0] === 'bots.shell.open',
			),
		);
		const open = (await calls(page, 'transport.command')).find(
			(c) => c.args[0] === 'bots.shell.open',
		);
		assert.equal(open.args[1].botId, BIRD);
		assert.ok(open.args[1].cols > 0 && open.args[1].rows > 0);
		await page.locator('[data-terminay-bot-shell="ended"]').waitFor();
	} finally {
		await page.close();
	}
});

for (const sub of ['shell', 'desktop'])
	test(`Environment › ${sub} on a stopped machine offers Start and never starts it by itself`, async () => {
		const page = await environment(sub, {
			environments: { [BIRD]: 'stopped' },
		});
		try {
			const panel = page.locator(
				`[data-terminay-bot-machine="stopped"][data-terminay-bot-machine-view="${sub}"]`,
			);
			await panel.waitFor();
			assert.match(await panel.innerText(), /Machine not started\./);
			assert.equal(
				await page
					.locator('[data-terminay-bot-panel="environment"]')
					.getByRole('alert')
					.count(),
				0,
			);
			assert.equal(
				(await calls(page, 'transport.command')).filter((c) =>
					/^bots\.(shell|desktop)\.open$/.test(c.args[0]),
				).length,
				0,
			);
			assert.equal((await calls(page, 'lifecycle')).length, 0);
			await shot(page, `environment-${sub}-stopped`);
			await panel.locator('[data-terminay-bot-machine-start]').click();
			await page.waitForFunction(() =>
				window.__calls.some((c) => c.op === 'refreshBot'),
			);
			const [start] = await calls(page, 'lifecycle');
			assert.deepEqual(start.args.slice(0, 2), [BIRD, 'start']);
		} finally {
			await page.close();
		}
	});

for (const [state, title, action, disabled] of [
	['not-created', /Machine not created yet\./, 'Create machine', false],
	['failed', /The machine failed to start\./, 'Try again', false],
	['starting', /Starting the machine…/, 'Starting…', true],
	['stopping', /The machine is stopping\./, 'Start machine', true],
])
	test(`Environment › Shell on a ${state} machine says so and offers ${action}`, async () => {
		const page = await environment('shell', {
			environments: { [BIRD]: state },
		});
		try {
			const panel = page.locator(`[data-terminay-bot-machine="${state}"]`);
			await panel.waitFor();
			assert.match(await panel.innerText(), title);
			const button = panel.locator('[data-terminay-bot-machine-start]');
			assert.equal(await button.innerText(), action);
			assert.equal(await button.isDisabled(), disabled);
			assert.equal(
				await page
					.locator('[data-terminay-bot-panel="environment"]')
					.getByRole('alert')
					.count(),
				0,
			);
		} finally {
			await page.close();
		}
	});

test('a refused start shows its cause in the panel', async () => {
	const page = await environment('desktop', {
		environments: { [BIRD]: 'stopped' },
		startRefusal: 'The bot image could not be built.',
	});
	try {
		const panel = page.locator('[data-terminay-bot-machine="stopped"]');
		await panel.locator('[data-terminay-bot-machine-start]').click();
		await panel
			.getByRole('alert')
			.getByText('The bot image could not be built.')
			.waitFor();
	} finally {
		await page.close();
	}
});

test('Desktop opens when the machine runs, whatever started it, and gives way when it stops', async () => {
	const page = await environment('desktop', {
		environments: { [BIRD]: 'stopped' },
	});
	try {
		await page.locator('[data-terminay-bot-machine="stopped"]').waitFor();
		await page.evaluate(
			(bot) => window.__harness.setEnvironment(bot, 'running'),
			BIRD,
		);
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.args[0] === 'bots.desktop.open'),
		);
		assert.equal(await page.locator('[data-terminay-bot-machine]').count(), 0);
		await page.evaluate(
			(bot) => window.__harness.setEnvironment(bot, 'stopped'),
			BIRD,
		);
		const panel = page.locator('[data-terminay-bot-machine="stopped"]');
		await panel.waitFor();
		assert.match(await panel.innerText(), /Machine not started\./);
	} finally {
		await page.close();
	}
});

test('Environment › Desktop opens view-only, and Control opens a new stream', async () => {
	const page = await environment('desktop');
	try {
		const opens = () =>
			page.evaluate(() =>
				window.__calls
					.filter(
						(c) =>
							c.op === 'transport.command' && c.args[0] === 'bots.desktop.open',
					)
					.map((c) => c.args[1]),
			);
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.args[0] === 'bots.desktop.open'),
		);
		assert.equal((await opens()).at(-1).mode, 'view-only');
		await page
			.locator('[data-terminay-bot-desktop-mode-button="control"]')
			.click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.args[0] === 'bots.desktop.open' && c.args[1].mode === 'control',
			),
		);
		const all = await opens();
		assert.notEqual(all.at(-1).generation, all[0].generation);
	} finally {
		await page.close();
	}
});

test('Environment › Containers explains proxy attribution without an opt-in setting', async () => {
	const page = await environment('containers');
	try {
		const panel = page.locator('[data-terminay-bot-env-containers]');
		assert.match(
			await panel.innerText(),
			/created through this bot’s engine proxy/,
		);
		assert.match(await panel.innerText(), /control other containers/);
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'overview'),
		);
		const overviewReads = await calls(page, 'overview');
		// Entering Configure initially opens Overview, which is allowed to measure.
		assert.deepEqual(overviewReads.at(-1).args[2], { usage: false });
		const before = overviewReads.length;
		await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'overview').length > n,
			before,
		);
		for (const call of (await calls(page, 'overview')).slice(before))
			assert.deepEqual(call.args[2], { usage: false });
		assert.equal(
			await page.locator('[data-terminay-bot-socket-off]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

const WORKLOAD = {
	id: 'a'.repeat(64),
	name: 'hello-world-bb73c3b01ad6-hello-world-1',
	image: 'docker.io/library/python:3.13-alpine',
	state: 'running',
	ports: JSON.stringify({
		'8080/tcp': [
			{ HostIp: '0.0.0.0', HostPort: '8080' },
			{ HostIp: '::', HostPort: '8080' },
		],
	}),
	createdAt: new Date(NOW - 120_000).toISOString(),
};

test('Containers presents readable workloads without overflow or stacked actions at wide and narrow sizes', async () => {
	const page = await environment('containers', {
		containers: [
			{ ...WORKLOAD, createdAt: new Date(Date.now() - 120_000).toISOString() },
			{
				...WORKLOAD,
				id: 'b'.repeat(64),
				name: 'database',
				state: 'exited',
				ports: '{}',
				createdAt: '',
			},
			{
				...WORKLOAD,
				id: 'c'.repeat(64),
				name: 'dns',
				ports: JSON.stringify({
					'53/udp': [{ HostIp: '127.0.0.1', HostPort: '5353' }],
					'9000/tcp': null,
				}),
			},
		],
	});
	try {
		const row = page.locator(`[data-terminay-bot-sibling="${WORKLOAD.id}"]`);
		await row.waitFor();
		assert.equal(
			await row.locator('[data-terminay-bot-sibling-port]').count(),
			1,
		);
		assert.equal(
			await row.locator('[data-terminay-bot-sibling-port]').innerText(),
			'8080 → 8080',
		);
		assert.match(await row.locator('time').innerText(), /^2m$/);
		assert.ok(await row.locator('time').getAttribute('title'));
		assert.match(
			await page
				.locator(`[data-terminay-bot-sibling="${'b'.repeat(64)}"]`)
				.innerText(),
			/None published/,
		);
		assert.match(
			await page
				.locator(`[data-terminay-bot-sibling="${'b'.repeat(64)}"] time`)
				.innerText(),
			/Unknown/,
		);
		const dns = page.locator(`[data-terminay-bot-sibling="${'c'.repeat(64)}"]`);
		assert.match(await dns.innerText(), /127.0.0.1:5353 → 53\/udp/);
		assert.match(await dns.innerText(), /9000\/tcp \(internal\)/);
		for (const width of [1920, 1000, 760, 480]) {
			await page.setViewportSize({ width, height: 900 });
			const layout = await row.evaluate((node) => {
				const bounds = node.getBoundingClientRect();
				const actions = [
					...node.querySelectorAll('[data-terminay-bot-sibling-action]'),
				].map((button) => button.getBoundingClientRect());
				return {
					overflow: node.scrollWidth > node.clientWidth,
					// Their middles: the menu button is taller than the text button.
					actions: actions.map((a) => ({
						top: (a.top + a.bottom) / 2,
						right: a.right,
					})),
					right: bounds.right,
				};
			});
			assert.equal(layout.overflow, false, `row overflow at ${width}`);
			assert.equal(layout.actions.length, 2, `actions at ${width}`);
			assert.ok(
				layout.actions.every(
					(a) => Math.abs(a.top - layout.actions[0].top) < 1,
				),
				`stacked actions at ${width}`,
			);
			assert.ok(
				layout.actions.every((a) => a.right <= layout.right),
				`clipped actions at ${width}`,
			);
			assert.equal(
				await row
					.locator('[data-terminay-bot-sibling-name]')
					.getAttribute('title'),
				WORKLOAD.name,
			);
			await shot(page, `containers-${width}`);
		}
	} finally {
		await page.close();
	}
});

test('Containers keeps actions scoped and removal uses a cancelable confirmation', async () => {
	const page = await environment('containers', { containers: [WORKLOAD] });
	try {
		const row = page.locator(`[data-terminay-bot-sibling="${WORKLOAD.id}"]`);
		const more = async (item) => {
			await row
				.getByRole('button', {
					name: `Actions for ${WORKLOAD.name}`,
					exact: true,
				})
				.click();
			await page.getByRole('menuitem', { name: item, exact: true }).click();
		};
		await row.getByRole('button', { name: 'Stop', exact: true }).click();
		await more('Restart');
		await more('View logs');
		await more('Remove…');
		const dialog = page.getByRole('alertdialog');
		await dialog.waitFor();
		assert.equal(await dialog.getAttribute('aria-modal'), 'true');
		assert.match(await dialog.innerText(), new RegExp(WORKLOAD.name));
		assert.match(await dialog.innerText(), /cannot be undone/);
		assert.equal(
			await dialog
				.getByRole('button', { name: 'Cancel', exact: true })
				.evaluate((node) => node === document.activeElement),
			true,
		);
		await shot(page, 'containers-remove-dialog');
		assert.deepEqual(
			(await calls(page, 'containerAction')).map((c) => c.args.slice(1, 3)),
			[
				[WORKLOAD.id, 'stop'],
				[WORKLOAD.id, 'restart'],
				[WORKLOAD.id, 'logs'],
			],
		);
		await page.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		assert.equal((await calls(page, 'containerAction')).length, 3);
		await more('Remove…');
		await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
		await page.waitForFunction(
			() => window.__calls.filter((c) => c.op === 'containerAction').length > 3,
		);
		assert.deepEqual((await calls(page, 'containerAction')).at(-1).args, [
			BIRD,
			WORKLOAD.id,
			'remove',
			true,
		]);
	} finally {
		await page.close();
	}
});

async function configure(tab, patch = {}) {
	const page = await open(TAB(patch));
	await botMenu(page, 'settings');
	await page.locator(`[data-terminay-bot-config-tab="${tab}"]`).click();
	return page;
}

// While any bot streams, the server's revision moves several times a second.
// Each move is a reason to re-read, not a reason to cancel the read (#1066).
const streamRevision = (page, everyMs) =>
	page.evaluate((ms) => {
		window.__stream = setInterval(() => window.__harness.bump(), ms);
	}, everyMs);
const stopStream = (page) =>
	page.evaluate(() => clearInterval(window.__stream)).catch(() => {});

// @covers terminay-bots: Memories keeps up with streaming sessions
test('Memories loads while a bot streams, and re-reads about once a second', async () => {
	const page = await open(TAB());
	try {
		await botMenu(page, 'settings');
		await streamRevision(page, 40);
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await page
			.locator('[data-terminay-bot-memory="deploy-notes.md"]')
			.waitFor({ timeout: 2_000 });
		const before = (await calls(page, 'memories')).length;
		await page.waitForTimeout(2_000);
		const during = (await calls(page, 'memories')).length - before;
		assert.ok(
			during >= 1 && during <= 3,
			`re-read ${during} times in two streaming seconds`,
		);
	} finally {
		await stopStream(page);
		await page.close();
	}
});

// @covers terminay-bots: Memories keeps up with streaming sessions
test('Memories reads at once after a save while a bot streams', async () => {
	const page = await open(TAB());
	try {
		await botMenu(page, 'settings');
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await page.locator('[data-terminay-bot-memory="deploy-notes.md"]').click();
		await page.locator('[data-terminay-bot-memory-text]').waitFor();
		await streamRevision(page, 40);
		// A server change starts the once-a-second wait.
		await page.waitForTimeout(150);
		const before = (await calls(page, 'memories')).length;
		await page
			.locator('[data-terminay-bot-memory-text]')
			.fill('# Deploy notes\n\nUse canaries.');
		await page.locator('[data-terminay-bot-memory-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'writeMemory'),
		);
		// Read for the save, not at the end of the second.
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'memories').length > n,
			before,
			{ timeout: 250 },
		);
		assert.ok(
			await page.locator('[data-terminay-bot-memory-text]').isVisible(),
			'the saved memory stays open',
		);
	} finally {
		await stopStream(page);
		await page.close();
	}
});

// @covers bot-triggers: Triggers tab keeps up with streaming sessions
test('Triggers re-reads about once a second while a bot streams, not three lists per move', async () => {
	const page = await configure('triggers');
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr1"]');
		await row.waitFor();
		await page.waitForTimeout(1_100);
		const OPS = ['triggers', 'triggerFirings', 'upcomingTriggers'];
		const count = async () =>
			Promise.all(OPS.map(async (op) => (await calls(page, op)).length));
		const before = await count();
		// Ten moves, 30 ms apart.
		await page.evaluate(async () => {
			for (let i = 0; i < 10; i++) {
				window.__harness.bump();
				await new Promise((resolve) => setTimeout(resolve, 30));
			}
		});
		await page.waitForTimeout(1_300);
		const reads = (await count()).map((n, i) => n - before[i]);
		for (const [i, n] of reads.entries())
			assert.ok(
				n >= 1 && n <= 2,
				`${OPS[i]} read ${n} times for ten moves in 300 ms`,
			);
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Triggers tab keeps up with streaming sessions
test('Triggers never lets a slow read for an older change replace the read after Run now', async () => {
	const page = await configure('triggers');
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr1"]');
		await row.waitFor();
		// A slow read for a server change is still out when Run now reads
		// again; the slow read answers last.
		await page.waitForTimeout(1_100);
		await page.evaluate(() => {
			window.__triggerReplies = [
				{ delayMs: 600, name: 'Older answer' },
				{ delayMs: 0, name: 'Newer answer' },
			];
			window.__harness.bump();
		});
		await page.waitForFunction(() => window.__triggerReplies.length === 1);
		await row.getByRole('button', { name: 'Run now', exact: true }).click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'runTrigger'),
		);
		await page.waitForTimeout(1_500);
		const text = await row.innerText();
		assert.match(text, /Newer answer/);
		assert.doesNotMatch(text, /Older answer/);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Saving a memory keeps later typing
test('typing during a memory save is kept, and shows as unsaved', async () => {
	const page = await open(TAB({ holdMemoryWrite: true }));
	try {
		await botMenu(page, 'settings');
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await page.locator('[data-terminay-bot-memory="deploy-notes.md"]').click();
		const text = page.locator('[data-terminay-bot-memory-text]');
		const save = page.locator('[data-terminay-bot-memory-save]');
		await text.fill('First');
		await save.click();
		await page.waitForFunction(() => window.__releaseMemoryWrite !== undefined);
		await text.fill('First and more typed while saving');
		const before = (await calls(page, 'memory')).length;
		await page.evaluate(() => window.__releaseMemoryWrite());
		// The save re-reads the list, then the memory it changed.
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'memory').length > n,
			before,
		);
		assert.equal(await text.inputValue(), 'First and more typed while saving');
		assert.equal(await save.isEnabled(), true, 'the later typing is unsaved');

		await save.click();
		await page.waitForFunction(() => window.__releaseMemoryWrite !== undefined);
		await page.evaluate(() => window.__releaseMemoryWrite());
		await page.waitForFunction(() =>
			document
				.querySelector('[data-terminay-bot-memory-save]')
				.matches(':disabled, [aria-disabled="true"]'),
		);
		assert.equal(
			(await calls(page, 'writeMemory')).at(-1).args[2],
			'First and more typed while saving',
		);
		assert.equal(await text.inputValue(), 'First and more typed while saving');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Memories
test('Memories lists, pins and edits memories', async () => {
	const page = await configure('memories');
	try {
		await page.locator('[data-terminay-bot-memory="deploy-notes.md"]').click();
		await page.locator('[data-terminay-bot-memory-text]').waitFor();
		await page
			.locator('[data-terminay-bot-memory-text]')
			.fill('# Deploy notes\n\nUse canaries.');
		await page.locator('[data-terminay-bot-memory-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'writeMemory'),
		);
		await page.locator('[data-terminay-bot-memory-pin="on"]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'pinMemory'),
		);
		const [pin] = await calls(page, 'pinMemory');
		assert.deepEqual(pin.args.slice(0, 3), [BIRD, 'deploy-notes.md', false]);
		// Create memory always answers: without a title it says so and goes there.
		const written = (await calls(page, 'writeMemory')).length;
		await page.locator('[data-terminay-bot-memory-new]').click();
		const make = page.locator('[data-terminay-bot-memory-save]');
		await page.locator('[data-terminay-bot-memory-title]').waitFor();
		assert.equal(await make.innerText(), 'Create memory');
		// Once the empty memory is shown the button is on, with nothing typed.
		await page.waitForFunction(() => {
			const button = document.querySelector('[data-terminay-bot-memory-save]');
			return (
				!button.disabled && button.getAttribute('aria-disabled') !== 'true'
			);
		});
		await make.click();
		await page.getByText('Give the memory a title.').waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-memory-title]')
				.evaluate((field) => field === document.activeElement),
			true,
		);
		assert.equal((await calls(page, 'writeMemory')).length, written);
		// Saving an existing memory wrote in place, without asking for a create.
		const [edit] = await calls(page, 'writeMemory');
		assert.deepEqual(edit.args.slice(0, 2), [BIRD, 'deploy-notes.md']);
		assert.ok(edit.args[3] == null);
		// A title whose file name is taken is refused on the Title field, with
		// nothing sent and the draft kept (#1062).
		const title = page.locator('[data-terminay-bot-memory-title]');
		await title.fill('Deploy  Notes!');
		await page.locator('[data-terminay-bot-memory-text]').fill('Never deploy.');
		await make.click();
		await page
			.getByText(
				'deploy-notes.md already exists and was not changed. Choose another title.',
			)
			.waitFor();
		assert.equal(
			await title.evaluate((field) => field === document.activeElement),
			true,
		);
		assert.equal((await calls(page, 'writeMemory')).length, written);
		assert.equal(
			await page.locator('[data-terminay-bot-memory-text]').inputValue(),
			'Never deploy.',
		);
		// Another title clears the message and creates, asking the server for a
		// create so it refuses a file it has and the tab has not listed.
		await title.fill('Deploy checklist');
		assert.equal(await page.getByText('already exists').count(), 0);
		await make.click();
		await page.waitForFunction(
			(n) => window.__calls.filter((c) => c.op === 'writeMemory').length > n,
			written,
		);
		const made = (await calls(page, 'writeMemory')).at(-1);
		assert.deepEqual(made.args, [
			BIRD,
			'deploy-checklist.md',
			'# Deploy checklist\n\nNever deploy.',
			{ create: true },
		]);
		// The server's refusal of a name the tab had not listed lands on the
		// Title field too; any other conflict stays a banner.
		await page.locator('[data-terminay-bot-memory-new]').click();
		await title.fill('Written meanwhile');
		await page.locator('[data-terminay-bot-memory-text]').fill('Mine.');
		await make.click();
		await page
			.getByText(
				'written-meanwhile.md already exists and was not changed. Choose another title.',
			)
			.waitFor();
		await title.fill('Engine busy');
		await make.click();
		await page
			.getByRole('alert')
			.getByText('The container engine is busy with this bot.')
			.waitFor();
		assert.equal(await page.getByText('already exists').count(), 0);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Memories
test('Memories shows the index above the memories, with Edit only, its size, and no warning under the limit', async () => {
	const page = await configure('memories', {
		memoryIndex: { modifiedAt: NOW, lines: 42, bytes: 3_200, overLimit: false },
	});
	try {
		const row = page.locator('[data-terminay-bot-memory-index]');
		await row.waitFor();
		assert.equal(
			await row.getAttribute('data-terminay-bot-memory-index'),
			'true',
		);
		assert.equal(
			await page.locator('[data-terminay-bot-memory-index-size]').innerText(),
			'42 lines · 3.1 KB',
		);
		assert.equal(
			await page.locator('[data-terminay-bot-memory-index-warning]').count(),
			0,
		);
		// The index comes first and is not one of the listed memories.
		const order = await page
			.locator(
				'[data-terminay-bot-panel="memories"] .bots-slist__rows .tds-row',
			)
			.evaluateAll((rows) =>
				rows.map(
					(r) =>
						r.getAttribute('data-terminay-bot-memory') ??
						(r.hasAttribute('data-terminay-bot-memory-index') ? 'index' : ''),
				),
			);
		assert.deepEqual(order, ['index', 'deploy-notes.md']);
		await row.click();
		const editor = page.locator(
			'[data-terminay-bot-memory-editor="MEMORY.md"]',
		);
		await editor.waitFor();
		assert.match(
			await page.locator('[data-terminay-bot-memory-text]').inputValue(),
			/When deploying: use canaries\./,
		);
		assert.equal(
			await editor.locator('[data-terminay-bot-memory-pin]').count(),
			0,
		);
		assert.equal(
			await editor.getByRole('button', { name: 'Delete', exact: true }).count(),
			0,
		);
		await page
			.locator('[data-terminay-bot-memory-text]')
			.fill('- When deploying: use canaries and say so.\n');
		await page.locator('[data-terminay-bot-memory-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'writeMemory'),
		);
		const [write] = await calls(page, 'writeMemory');
		assert.deepEqual(write.args.slice(0, 3), [
			BIRD,
			'MEMORY.md',
			'- When deploying: use canaries and say so.\n',
		]);
		await shot(page, 'memories-index');
	} finally {
		await page.close();
	}
});

test('Memories warns beside an index past 200 lines or 25 KB', async () => {
	const page = await configure('memories', {
		memoryIndex: {
			modifiedAt: NOW,
			lines: 240,
			bytes: 18_000,
			overLimit: true,
		},
	});
	try {
		await page
			.locator('[data-terminay-bot-memory-index="over-limit"]')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-memory-index-warning]')
				.innerText(),
			'Only the first 200 lines, up to 25 KB, reach a session.',
		);
		await shot(page, 'memories-index-over-limit');
	} finally {
		await page.close();
	}
});

test('Memories says an index past the 1 MiB it counts has more lines than it counted', async () => {
	const page = await configure('memories', {
		memoryIndex: {
			modifiedAt: NOW,
			lines: 74_898,
			bytes: 1_050_034,
			overLimit: true,
			linesCapped: true,
		},
	});
	try {
		await page
			.locator('[data-terminay-bot-memory-index="over-limit"]')
			.waitFor();
		assert.match(
			await page.locator('[data-terminay-bot-memory-index-size]').innerText(),
			/^More than 74,898 lines · 1 MB$/,
		);
	} finally {
		await page.close();
	}
});

test('Memories shows no index row when the bot has no index yet', async () => {
	const page = await configure('memories', { memoryIndex: null });
	try {
		await page
			.locator('[data-terminay-bot-memory="deploy-notes.md"]')
			.waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-memory-index]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Remembered entries
test('a Remembered row shows the memory icon and opens the memory index', async () => {
	const line = '- When asked to watch a pull request: create a bot trigger.';
	const page = await open(
		TAB({
			messages: {
				[BIRD]: [
					{ author: 'user', text: 'Always use a trigger to watch PRs' },
					{
						author: 'bot',
						text: `Remembered: ${line}`,
						activity: {
							tool: 'remember',
							outcome: 'done',
							target: { kind: 'memory' },
							count: 1,
						},
					},
				],
			},
		}),
	);
	try {
		const row = page.locator('[data-terminay-bot-action="remember"]');
		await row.waitFor();
		assert.equal(
			await row.locator('.bots-action__text').innerText(),
			`Remembered: ${line}`,
		);
		assert.equal(
			await row
				.locator('svg.bots-action__icon')
				.getAttribute('class')
				.then((c) => /lucide-brain/.test(c ?? '')),
			true,
		);
		await shot(page, 'remembered-row');
		// The row itself is the control that reveals what it touched.
		await row.locator('button.bots-action__open').click();
		await page
			.locator(
				'[data-terminay-bot-config-tab="memories"][aria-selected="true"]',
			)
			.waitFor();
		await page
			.locator('[data-terminay-bot-memory-index][data-selected]')
			.waitFor();
		await page
			.locator('[data-terminay-bot-memory-editor="MEMORY.md"]')
			.waitFor();
		// Choosing the tab again leaves the index request behind.
		await page.locator('[data-terminay-bot-memory="deploy-notes.md"]').click();
		await page.locator('[data-terminay-bot-config-tab="profile"]').click();
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await page.locator('[data-terminay-bot-memory-index]').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-memory-editor]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Triggers tab
test('Triggers shows plain words, missed firings, upcoming, and Run now on a disabled trigger', async () => {
	const page = await configure('triggers');
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr1"]');
		await row.waitFor();
		for (const width of [1920, 760]) {
			await page.setViewportSize({ width, height: 900 });
			const layout = await page
				.locator('[data-terminay-bot-panel="triggers"]')
				.evaluate((panel) => {
					const list = panel
						.querySelector('[data-terminay-bot-trigger-list]')
						.getBoundingClientRect();
					const button = panel
						.querySelector('[data-terminay-bot-trigger-new]')
						.getBoundingClientRect();
					// The heading's first letter, not its box (rule 3).
					const range = document.createRange();
					range.selectNodeContents(
						panel.querySelector('.bots-trig__head .tds-sec'),
					);
					const heading = range.getBoundingClientRect();
					const bounds = panel.getBoundingClientRect();
					return {
						window: document.documentElement.clientWidth,
						panel: bounds.width,
						// The card's gutters and its two lines.
						gutters: bounds.width - list.width,
						left: list.left - bounds.left,
						// The page's leading and trailing rulers (rule 3).
						leadingRuler: heading.left - bounds.left,
						trailingRuler: bounds.right - button.right,
						// How far the card's box hangs past each ruler.
						leadingHang: heading.left - list.left,
						trailingHang: list.right - button.right,
						overflow: panel.scrollWidth > panel.clientWidth,
					};
				});
			assert.equal(layout.panel, layout.window, `fills ${width}px`);
			assert.ok(
				layout.left > 0 && layout.left <= 17 && layout.gutters <= 34,
				`Triggers fills a ${width}px panel`,
			);
			// New trigger ends on the trailing ruler, as far in as the heading
			// starts, and the card hangs past both rulers by the same amount.
			assert.ok(
				Math.abs(layout.trailingRuler - layout.leadingRuler) < 2,
				`New trigger ends on the trailing ruler ${JSON.stringify(layout)}`,
			);
			assert.ok(
				layout.trailingHang > 0 &&
					Math.abs(layout.trailingHang - layout.leadingHang) < 2,
				`the list hangs equally past both rulers ${JSON.stringify(layout)}`,
			);
			assert.equal(layout.overflow, false);
		}
		await page.setViewportSize({ width: 1280, height: 820 });
		assert.match(await row.innerText(), /weekday/i);
		await page.locator('[data-terminay-bot-trigger-missed="1"]').waitFor();
		await page.locator('[data-terminay-bot-trigger-run="tr1"]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'runTrigger'),
		);
		assert.equal((await calls(page, 'enableTrigger')).length, 0);
		assert.match(
			await page.locator('[data-terminay-bot-upcoming-strip]').innerText(),
			/Nightly build/,
		);
		await shot(page, 'triggers-table');
		await page.locator('[data-terminay-bot-trigger-new]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		await pick(editor, 'Source', 'every');
		await page.locator('[data-terminay-bot-trigger-field="every"]').fill('0.5');
		await pick(editor, 'Unit', 'minutes');
		assert.match(
			await page.locator('[data-terminay-bot-trigger-preview]').innerText(),
			/at least 1 minute/,
		);
		await shot(page, 'triggers');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Needs you is shown on the trigger
test('Resume in the trigger editor keeps it open with the unsaved prompt', async () => {
	const page = await configure('triggers', {
		extraTriggers: [
			{
				id: 'tr2',
				botId: BIRD,
				name: 'Stuck check',
				enabled: true,
				prompt: 'Old prompt',
				condition: { kind: 'cron', cron: '0 9 * * 1-5' },
				evaluatedThrough: 0,
				missedCount: 0,
				blocker: { reason: 'No password', action: 'Add the password' },
			},
		],
	});
	try {
		await page.locator('[data-terminay-bot-trigger="tr2"]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const prompt = editor.locator('textarea[name="prompt"]');
		await prompt.fill('Rewritten prompt');
		const ops = ['triggers', 'triggerFirings', 'upcomingTriggers'];
		const before = [];
		for (const op of ops) before.push((await calls(page, op)).length);
		await editor.locator('[data-terminay-bot-trigger-resume="tr2"]').click();
		// The banner goes once the triggers are read again.
		await editor
			.locator('[data-terminay-bot-trigger-needs-you="tr2"]')
			.waitFor({ state: 'detached' });
		assert.deepEqual(
			(await calls(page, 'resumeTrigger')).map((c) => c.args),
			[[BIRD, 'tr2']],
		);
		for (const [i, op] of ops.entries())
			assert.ok((await calls(page, op)).length > before[i], `${op} is re-read`);
		assert.equal(await editor.isVisible(), true, 'the editor stays open');
		assert.equal(await prompt.inputValue(), 'Rewritten prompt');
		assert.deepEqual(await calls(page, 'updateTrigger'), []);
	} finally {
		await page.close();
	}
});

/** Configure › Triggers with one enabled trigger, `tr2`, the test can change. */
const watchedTrigger = () =>
	configure('triggers', {
		extraTriggers: [
			{
				id: 'tr2',
				botId: BIRD,
				name: 'Watch pulls',
				enabled: true,
				prompt: 'Old prompt',
				condition: { kind: 'cron', cron: '0 9 * * 1-5' },
				evaluatedThrough: 0,
				missedCount: 0,
			},
		],
	});

// @covers bot-triggers: A reopened trigger sheet is current
test('a trigger reopened without unsaved edits shows the trigger as it is now', async () => {
	const page = await watchedTrigger();
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr2"]');
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const enabled = editor.getByRole('switch', { name: 'Enabled' });
		const prompt = editor.locator('textarea[name="prompt"]');
		await row.click();
		assert.equal(await enabled.getAttribute('aria-checked'), 'true');
		await editor.getByRole('button', { name: 'Close editor' }).click();
		// The bot rewrites its own prompt, and the user switches the trigger off.
		await page.evaluate(() => {
			window.__scenario.extraTriggers[0].prompt = 'Rewritten by the bot';
		});
		await row.getByRole('switch').click();
		await row
			.getByRole('switch', { name: 'Enable Watch pulls', exact: true })
			.waitFor();
		await row.click();
		assert.equal(await enabled.getAttribute('aria-checked'), 'false');
		assert.equal(await prompt.inputValue(), 'Rewritten by the bot');
		await editor.locator('input[name="name"]').fill('Watch pull requests');
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'updateTrigger'),
		);
		const [, , draft] = (await calls(page, 'updateTrigger'))[0].args;
		assert.equal(draft.enabled, false);
		assert.equal(draft.prompt, 'Rewritten by the bot');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: A reopened trigger sheet is current
test('a trigger reopened with unsaved edits keeps them', async () => {
	const page = await watchedTrigger();
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr2"]');
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const prompt = editor.locator('textarea[name="prompt"]');
		await row.click();
		await prompt.fill('Half written');
		await page.keyboard.press('Escape');
		await editor.waitFor({ state: 'hidden' });
		await page.evaluate(() => {
			window.__scenario.extraTriggers[0].prompt = 'Rewritten by the bot';
		});
		await row.getByRole('switch').click();
		await row
			.getByRole('switch', { name: 'Enable Watch pulls', exact: true })
			.waitFor();
		await row.click();
		assert.equal(await prompt.inputValue(), 'Half written');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: A reopened trigger sheet is current
test('a trigger opened before the list is read again catches up when it is', async () => {
	const page = await watchedTrigger();
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr2"]');
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		await row.waitFor();
		await page.evaluate(() => {
			window.__triggerReplies = [{ delayMs: 1500, name: 'Nightly build' }];
		});
		await row.getByRole('switch').click();
		await row.locator('[data-terminay-bot-trigger-edit="tr2"]').click();
		await editor
			.getByRole('switch', { name: 'Enabled', checked: false })
			.waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: A reopened trigger sheet is current
test('a trigger reopened after an edit was undone shows it as it is now', async () => {
	const page = await watchedTrigger();
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr2"]');
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const prompt = editor.locator('textarea[name="prompt"]');
		await row.click();
		await prompt.fill('Half written');
		await prompt.fill('Old prompt');
		await editor.getByRole('button', { name: 'Close editor' }).click();
		await page.evaluate(() => {
			window.__scenario.extraTriggers[0].prompt = 'Rewritten by the bot';
		});
		await row.getByRole('switch').click();
		await row
			.getByRole('switch', { name: 'Enable Watch pulls', exact: true })
			.waitFor();
		await row.click();
		assert.equal(await prompt.inputValue(), 'Rewritten by the bot');
	} finally {
		await page.close();
	}
});

test('Sessions filters and reads diagnostics without conversation continuation', async () => {
	const page = await configure('sessions', {
		sessions: {
			[BIRD]: [
				session('s2', BIRD, {
					state: 'failed',
					open: false,
					canLoad: false,
					reason: 'agent crashed',
					runnerOutput: 'boom',
				}),
				session('s1', BIRD, { state: 'running', startedAt: NOW - 900_000 }),
			],
		},
		transcripts: { s2: [{ kind: 'user', text: 'Run it' }] },
	});
	try {
		// The running session is listed, and shown, above the newer failed one.
		await page.locator('[data-terminay-bot-session="s1"]').waitFor();
		await page.locator('[data-terminay-bot-session-row="s2"]').click();
		await page.locator('[data-terminay-bot-session="s2"]').waitFor();
		assert.match(
			await page.locator('[data-terminay-bot-session-lifetime]').innerText(),
			/Desktop apps stay open/,
		);
		assert.match(
			await page.locator('[data-terminay-bot-session-lifetime]').innerText(),
			/Stopping the bot container ends desktop apps/,
		);
		assert.match(
			await page.locator('[data-terminay-bot-session-lifetime]').innerText(),
			/detached into a session of its own with setsid/,
		);
		assert.equal(
			await page.locator('[data-terminay-bot-session-continue]').count(),
			0,
		);
		await page.locator('[data-terminay-bot-runner] summary').click();
		assert.match(
			await page.locator('[data-terminay-bot-runner]').innerText(),
			/boom/,
		);
		await pick(page, 'Outcome', 'failed');
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'sessions' && c.args[1]?.state === 'failed',
			),
		);
		await page.locator('[data-terminay-bot-session-row="s1"]').click();
		await page.locator('[data-terminay-bot-session-stop]').waitFor();
		await shot(page, 'sessions');
	} finally {
		await page.close();
	}
});

test('A long Sessions list loads older pages as it scrolls, without repeating a row', async () => {
	const many = Array.from({ length: 120 }, (_, n) =>
		session(`p${String(n).padStart(23, '0')}`, BIRD, {
			startedAt: NOW - 1_000_000 - n * 1_000,
		}),
	);
	const live = session('live', BIRD, { state: 'running', startedAt: NOW - 1e9 });
	const page = await configure('sessions', {
		sessionPages: true,
		sessions: { [BIRD]: [...many, live] },
	});
	try {
		const rows = page.locator('[data-terminay-bot-session-row]');
		await page.locator('[data-terminay-bot-session-row="live"]').waitFor();
		// The active session leads; the first page is one page, not the history.
		assert.equal(
			await rows.first().getAttribute('data-terminay-bot-session-row'),
			'live',
		);
		assert.equal(await rows.count(), 50);
		for (const expected of [100, 121]) {
			await page.locator('[data-terminay-bot-sessions-more]').scrollIntoViewIfNeeded();
			await page.waitForFunction(
				(n) =>
					document.querySelectorAll('[data-terminay-bot-session-row]').length >=
					n,
				expected,
			);
		}
		const ids = await rows.evaluateAll((els) =>
			els.map((el) => el.getAttribute('data-terminay-bot-session-row')),
		);
		assert.equal(ids.length, 121);
		assert.equal(new Set(ids).size, 121);
		assert.deepEqual(ids.slice(1), many.map((s) => s.id));
		// Every row is loaded: nothing more to ask for.
		assert.equal(await page.locator('[data-terminay-bot-sessions-more]').count(), 0);
		const reads = await page.evaluate(() =>
			window.__calls.filter((c) => c.op === 'sessionPage'),
		);
		assert.ok(reads.every((c) => c.args[1]?.hideRemember === true));
		assert.ok(reads.some((c) => c.args[2]?.cursor === '50'));
		assert.equal(
			await page.evaluate(() =>
				window.__calls.some((c) => c.op === 'sessions'),
			),
			false,
		);
		// A live change re-reads every loaded row, so none is dropped, and the
		// session that ended moves to its newest-first place: here, last.
		await page.evaluate(
			({ bot, rows }) => window.__harness.setSessions(bot, rows),
			{
				bot: BIRD,
				rows: [...many, { ...live, state: 'completed', open: false }],
			},
		);
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'sessionPage' && c.args[2]?.limit === 121,
			),
		);
		await page.waitForFunction(
			() =>
				document
					.querySelectorAll('[data-terminay-bot-session-row]')
					[120]?.getAttribute('data-terminay-bot-session-row') === 'live',
		);
		assert.equal(await rows.count(), 121);
	} finally {
		await page.close();
	}
});

const PHONE = { width: 390, height: 844 };

// @covers terminay-bots: A session can be opened again
test('Needs you can reopen the same waiting session after going back on a phone', async () => {
	const page = await open(
		TAB({
			keepBotTabsMounted: true,
			sessions: { [BIRD]: [session('s1', BIRD, { state: 'needs-you' })] },
		}),
		PHONE,
	);
	try {
		const openWaitingSession = () =>
			page.evaluate((botId) => {
				window.__harness.openBot({ serverId: 'local', botId, sessionId: 's1' });
			}, BIRD);
		const detail = page.locator('[data-terminay-bot-session="s1"]');
		const list = page.locator('[data-terminay-bot-panes="list"]');
		const backToSessions = page.getByRole('button', {
			name: 'Sessions',
			exact: true,
		});

		await page.locator('[data-terminay-bot-mode="chat"]').waitFor();
		await openWaitingSession();
		await detail.waitFor();
		await backToSessions.click();
		await list.waitFor();

		await openWaitingSession();
		await detail.waitFor({ timeout: 2_000 });

		await backToSessions.click();
		await page.getByRole('button', { name: 'Bird', exact: true }).click();
		await page.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await list.waitFor();
		await page.locator('[data-terminay-bot-session-row="s1"]').waitFor();
		assert.equal(await detail.isVisible(), false);
	} finally {
		await page.close();
	}
});

/** A bot's Sessions tab on a phone, where the list fills the page. */
async function phoneSessions(patch) {
	const page = await open(TAB(patch), PHONE);
	await botMenu(page, 'settings');
	await page.locator('[data-terminay-bot-config-tab="sessions"]').click();
	return page;
}

const listedIds = (page) =>
	page
		.locator('[data-terminay-bot-session-row]')
		.evaluateAll((rows) =>
			rows.map((r) => r.getAttribute('data-terminay-bot-session-row')),
		);

// @covers terminay-bots: Sessions
test('Sessions lists active sessions above ended ones, each newest first', async () => {
	const fired = (name) => ({
		kind: 'trigger',
		triggerId: 't1',
		triggerName: name,
	});
	const rows = [
		session('paused', BIRD, { state: 'suspended', startedAt: NOW - 40_000 }),
		session('wait', BIRD, { state: 'queued', startedAt: NOW - 50_000 }),
		session('done1', BIRD, { startedAt: NOW - 60_000, durationMs: 69_000 }),
		session('done2', BIRD, { startedAt: NOW - 70_000, durationMs: 38_000 }),
		session('done3', BIRD, { startedAt: NOW - 100_000, durationMs: 80_000 }),
		session('work', BIRD, { state: 'running', startedAt: NOW - 120_000 }),
		session('ask', BIRD, { state: 'needs-you', startedAt: NOW - 110_000 }),
		session('done4', BIRD, { startedAt: NOW - 900_000, durationMs: 9_000 }),
	].map((s) => ({ ...s, origin: fired(`Check issue ${s.id}`) }));
	const page = await phoneSessions({ sessions: { [BIRD]: rows } });
	try {
		await page.locator('[data-terminay-bot-session-row="done4"]').waitFor();
		await shot(page, 'sessions-active-first-phone');
		assert.deepEqual(await listedIds(page), [
			'wait',
			'ask',
			'work',
			'paused',
			'done1',
			'done2',
			'done3',
			'done4',
		]);
		// A session that ends leaves the active group for its newest-first place.
		await page.evaluate(
			({ botId, next }) => window.__harness.setSessions(botId, next),
			{
				botId: BIRD,
				next: rows.map((s) =>
					s.id === 'work' ? { ...s, state: 'completed', durationMs: 5_000 } : s,
				),
			},
		);
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-session-row="work"]')
					?.getAttribute('data-terminay-bot-session-state') === 'completed',
		);
		assert.deepEqual(await listedIds(page), [
			'wait',
			'ask',
			'paused',
			'done1',
			'done2',
			'done3',
			'work',
			'done4',
		]);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Sessions list keeps up with streaming sessions
test('a streaming session does not refetch and re-render the whole Sessions list on each update', async () => {
	const ended = Array.from({ length: 200 }, (_, i) =>
		session(`d${i}`, BIRD, {
			startedAt: NOW - 120_000 - i * 60_000,
			durationMs: 30_000 + i * 1_000,
			origin: { kind: 'trigger', triggerId: 't1', triggerName: 'Watch PRs' },
		}),
	);
	const live = session('live', BIRD, {
		state: 'running',
		startedAt: NOW - 60_000,
	});
	const page = await phoneSessions({ sessions: { [BIRD]: [live, ...ended] } });
	try {
		await page.locator('[data-terminay-bot-session-row="d199"]').waitFor();
		// Verify the probe saw every row before measuring subsequent renders.
		const mounted = await page.evaluate(() => window.__sessionRowRenders);
		assert.deepEqual(
			new Set(mounted),
			new Set(['live', ...ended.map((s) => s.id)]),
		);
		// A phone's CPU, roughly: six times slower than this one.
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
		const before = (await calls(page, 'sessions')).length;
		const countsBefore =
			(await calls(page, 'memories')).length +
			(await calls(page, 'triggers')).length;
		const streamedFrom = performance.now();
		// While a session streams, every transcript update re-reads the bot,
		// about eight times a second, each a new copy of its recent sessions.
		// Meanwhile the user scrolls the list, a frame at a time.
		const frames = await page.evaluate(
			async ({ botId, live, ended }) => {
				window.__sessionRowRenders.length = 0;
				const list = document.querySelector('.bots-slist__rows');
				const gaps = [];
				let scrolling = true;
				let last = performance.now();
				const frame = (t) => {
					gaps.push(t - last);
					last = t;
					list.scrollTop += 24;
					if (scrolling) requestAnimationFrame(frame);
				};
				requestAnimationFrame(frame);
				for (let i = 1; i <= 24; i += 1) {
					window.__harness.setSessions(botId, [
						{ ...live, transcriptBytes: 10 + i * 500 },
						...ended,
					]);
					await new Promise((resolve) => setTimeout(resolve, 125));
				}
				scrolling = false;
				return {
					count: gaps.length,
					over50ms: gaps.filter((g) => g > 50).length,
					worstMs: Math.round(Math.max(...gaps)),
				};
			},
			{ botId: BIRD, live, ended },
		);
		// It completes inside the throttle window, so only a trailing read
		// can show it.
		await page.evaluate(
			({ botId, live, ended }) =>
				window.__harness.setSessions(botId, [
					{ ...live, state: 'completed', durationMs: 61_000 },
					...ended,
				]),
			{ botId: BIRD, live, ended },
		);
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-session-row="live"]')
					?.getAttribute('data-terminay-bot-session-state') === 'completed',
			undefined,
			{ timeout: 3_000 },
		);
		await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
		// A busy host stretches the updates out, so the reads are held to how
		// long they really took. One leads, one trails.
		const readLimit =
			Math.ceil((performance.now() - streamedFrom) / 1_000) + 2;
		const fetched = (await calls(page, 'sessions')).length - before;
		const counted =
			(await calls(page, 'memories')).length +
			(await calls(page, 'triggers')).length -
			countsBefore;
		const rendered = await page.evaluate(() => window.__sessionRowRenders);
		const unchanged = rendered.filter((id) => id !== 'live');
		console.log(
			`[sessions-perf] list refetches: ${fetched} for 25 updates; ` +
				`tab count reads: ${counted}; ` +
				`row renders: ${rendered.length}, unchanged: ${unchanged.length}; ` +
				`frames: ${frames.count}, over 50ms: ${frames.over50ms}, worst ${frames.worstMs}ms`,
		);
		// The list is re-read at most about once a second while updates stream.
		assert.ok(
			fetched <= readLimit,
			`refetched the list ${fetched} times, over ${readLimit}`,
		);
		// The tab counts (two reads each) are re-read at most about once a
		// second too, not on every update.
		assert.ok(
			counted <= readLimit * 2,
			`re-read the tab counts ${counted / 2} times, over ${readLimit}`,
		);
		// Completion must redraw the live row. Every ended row is unchanged.
		assert.ok(rendered.includes('live'), 'missing completed row render');
		assert.equal(
			unchanged.length,
			0,
			`unchanged rows rendered ${unchanged.length} times: ${unchanged.slice(0, 5).join(', ')}`,
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Sessions list keeps up with streaming sessions
test('a filter changed while a session streams is answered at once, and an older read never replaces it', async () => {
	const rows = [
		session('live', BIRD, { state: 'running', startedAt: NOW - 30_000 }),
		session('ok', BIRD, { startedAt: NOW - 60_000, durationMs: 5_000 }),
		session('bad', BIRD, {
			state: 'failed',
			startedAt: NOW - 90_000,
			reason: 'agent crashed',
		}),
	];
	for (const refuse of [undefined, 'connection lost']) {
		const page = await phoneSessions({
			filterSessions: true,
			sessions: { [BIRD]: rows },
		});
		try {
			await page.locator('[data-terminay-bot-session-row="bad"]').waitFor();
			await page.waitForTimeout(1_200);
			// A live update's read, for every outcome, is slow to answer.
			await page.evaluate(
				({ botId, next, refuse }) => {
					window.__holdSessions = { state: 'all', refuse };
					window.__harness.setSessions(botId, next);
				},
				{
					botId: BIRD,
					refuse,
					next: rows.map((s) =>
						s.id === 'live' ? { ...s, transcriptBytes: 99 } : s,
					),
				},
			);
			await page.waitForFunction(() => window.__releaseSessions !== undefined);
			await pick(page, 'Outcome', 'failed');
			await page.waitForFunction(
				() =>
					document.querySelectorAll('[data-terminay-bot-session-row]')
						.length === 1,
			);
			assert.deepEqual(await listedIds(page), ['bad']);
			await page.evaluate(() => window.__releaseSessions());
			await page.waitForTimeout(300);
			assert.deepEqual(await listedIds(page), ['bad']);
			assert.equal(await page.locator('[role="alert"]').count(), 0);
		} finally {
			await page.close();
		}
	}
});

// @covers terminay-bots: Sessions list keeps up with streaming sessions
test('a slow read is never overlapped by live reads, and the list catches up once it answers', async () => {
	const rows = [
		session('live', BIRD, { state: 'running', startedAt: NOW - 30_000 }),
		session('ok', BIRD, { startedAt: NOW - 60_000, durationMs: 5_000 }),
	];
	const page = await phoneSessions({ sessions: { [BIRD]: rows } });
	try {
		await page.locator('[data-terminay-bot-session-row="ok"]').waitFor();
		await page.waitForTimeout(1_200);
		const before = (await calls(page, 'sessions')).length;
		// The next read takes three seconds to answer while the session
		// streams on, then completes.
		await page.evaluate(
			async ({ botId, rows }) => {
				window.__holdSessions = { state: 'all' };
				for (let i = 1; i <= 24; i += 1) {
					window.__harness.setSessions(
						botId,
						rows.map((s) =>
							s.id === 'live'
								? {
										...s,
										transcriptBytes: 10 + i,
										...(i === 24
											? { state: 'completed', durationMs: 31_000 }
											: {}),
									}
								: s,
						),
					);
					await new Promise((resolve) => setTimeout(resolve, 125));
				}
			},
			{ botId: BIRD, rows },
		);
		assert.equal(
			(await calls(page, 'sessions')).length - before,
			1,
			'no read starts while the slow one is out',
		);
		await page.evaluate(() => window.__releaseSessions());
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-session-row="live"]')
					?.getAttribute('data-terminay-bot-session-state') === 'completed',
			undefined,
			{ timeout: 3_000 },
		);
		assert.equal((await calls(page, 'sessions')).length - before, 2);
	} finally {
		await page.close();
	}
});

test('the session being read follows the bot while a list read is still out', async () => {
	const rows = [
		session('work', BIRD, { state: 'running', startedAt: NOW - 30_000 }),
		session('ok', BIRD, { startedAt: NOW - 60_000, durationMs: 5_000 }),
	];
	const page = await configure('sessions', { sessions: { [BIRD]: rows } });
	try {
		await page.locator('[data-terminay-bot-session="work"]').waitFor();
		await page.waitForTimeout(1_200);
		// The list's next read is slow; the bot's own copy asks for permission.
		await page.evaluate(
			({ botId, next }) => {
				window.__holdSessions = { state: 'all' };
				window.__harness.setSessions(botId, next);
			},
			{
				botId: BIRD,
				next: rows.map((s) =>
					s.id === 'work'
						? {
								...s,
								state: 'needs-you',
								permission: {
									id: 'p9',
									options: [
										{
											optionId: 'allow',
											name: 'Allow once',
											kind: 'allow_once',
										},
									],
									toolCall: { title: 'Edit deploy.sh' },
								},
							}
						: s,
				),
			},
		);
		await page.locator('[data-terminay-bot-permission="p9"]').waitFor();
		// The row still waits for the list's answer.
		assert.equal(
			await page
				.locator('[data-terminay-bot-session-row="work"]')
				.getAttribute('data-terminay-bot-session-state'),
			'running',
		);
		await page.evaluate(() => window.__releaseSessions());
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-session-row="work"]')
					?.getAttribute('data-terminay-bot-session-state') === 'needs-you',
		);
	} finally {
		await page.close();
	}
});

test('the session shown first stays shown when it ends, and a trigger filter selects its running session', async () => {
	const fired = {
		kind: 'trigger',
		triggerId: 'tr1',
		triggerName: 'Nightly build',
	};
	const rows = [
		session('newer', BIRD, {
			startedAt: NOW - 30_000,
			durationMs: 9_000,
			origin: fired,
		}),
		session('chat', BIRD, { startedAt: NOW - 40_000, durationMs: 4_000 }),
		session('work', BIRD, {
			state: 'running',
			startedAt: NOW - 120_000,
			origin: fired,
		}),
	];
	const page = await configure('sessions', {
		filterSessions: true,
		sessions: { [BIRD]: rows },
	});
	try {
		// Nothing chosen: the first listed, the running session, is shown.
		await page.locator('[data-terminay-bot-session="work"]').waitFor();
		await page.evaluate(
			({ botId, next }) => window.__harness.setSessions(botId, next),
			{
				botId: BIRD,
				next: rows.map((s) =>
					s.id === 'work'
						? { ...s, state: 'completed', durationMs: 90_000 }
						: s,
				),
			},
		);
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-session-row="work"]')
					?.getAttribute('data-terminay-bot-session-state') === 'completed',
		);
		assert.deepEqual(await listedIds(page), ['newer', 'chat', 'work']);
		assert.equal(
			await page.locator('[data-terminay-bot-session="work"]').count(),
			1,
		);
		// Start it again: a trigger filter selects that trigger's running session.
		await page.evaluate(
			({ botId, next }) => window.__harness.setSessions(botId, next),
			{ botId: BIRD, next: rows },
		);
		await page.locator('[data-terminay-bot-config-tab="triggers"]').click();
		// Wide, a trigger row keeps Sessions in its More menu.
		await page.getByRole('button', { name: 'More for Nightly build' }).click();
		await page.locator('[data-terminay-bot-trigger-more="sessions"]').click();
		await page.locator('[data-terminay-bot-sessions-trigger="tr1"]').waitFor();
		await page.waitForFunction(
			() =>
				document.querySelectorAll('[data-terminay-bot-session-row]').length ===
				2,
		);
		assert.deepEqual(await listedIds(page), ['work', 'newer']);
		await page.locator('[data-terminay-bot-session="work"]').waitFor();
	} finally {
		await page.close();
	}
});

const REMEMBER_LINE =
	'- When asked to watch a pull request: create a bot trigger.';
const REMEMBER_SESSIONS = {
	sessions: {
		[BIRD]: [
			session('r2', BIRD, {
				origin: { kind: 'remember', messageId: 'm3' },
				startedAt: NOW - 100_000,
			}),
			session('r1', BIRD, {
				origin: { kind: 'remember', messageId: 'm1' },
				startedAt: NOW - 200_000,
				remember: {
					line: REMEMBER_LINE,
					preexisting: false,
					epoch: 'e1',
					step: 'done',
					attempts: 1,
				},
			}),
			session('c1', BIRD, { startedAt: NOW - 300_000 }),
		],
	},
	messages: {
		[BIRD]: [
			{ author: 'user', text: 'Always use a trigger to watch PRs' },
			{ author: 'bot', text: 'Will do.' },
			{ author: 'user', text: 'Thanks, that is all', threadId: 'm1' },
		],
	},
};

// @covers terminay-bots: Sessions
test('Sessions hides remember sessions until the Remember origin filter is set', async () => {
	const page = await configure('sessions', REMEMBER_SESSIONS);
	try {
		await page.locator('[data-terminay-bot-session-row="c1"]').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-session-row]').count(),
			1,
		);
		await pick(page, 'Origin', 'remember');
		await page.locator('[data-terminay-bot-session-row="r1"]').waitFor();
		assert.deepEqual(
			await page
				.locator('[data-terminay-bot-session-row]')
				.evaluateAll((rows) =>
					rows.map((r) => r.getAttribute('data-terminay-bot-session-row')),
				),
			['r2', 'r1'],
		);
		// The newest is selected first: it recorded nothing.
		const nothing = page.locator('[data-terminay-bot-session-remember]');
		await page.locator('[data-terminay-bot-session="r2"]').waitFor();
		assert.equal(
			await nothing.getAttribute('data-terminay-bot-session-remember'),
			'nothing',
		);
		assert.match(await nothing.innerText(), /^Nothing recorded\./);
		await page.locator('[data-terminay-bot-session-row="r1"]').click();
		await page.locator('[data-terminay-bot-session="r1"]').waitFor();
		const recorded = page.locator(
			'[data-terminay-bot-session-remember="recorded"]',
		);
		assert.equal(
			await recorded
				.locator('[data-terminay-bot-session-remember-line]')
				.innerText(),
			REMEMBER_LINE,
		);
		await shot(page, 'remember-session');
		await recorded.locator('[data-terminay-bot-remember-message="m1"]').click();
		await page
			.locator('[data-terminay-message-key="m1"].bots-msg--focus')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-tab]')
				.getAttribute('data-terminay-bot-mode'),
			'chat',
		);
	} finally {
		await page.close();
	}
});

test('a remember session whose line could not be written says it was not recorded', async () => {
	const page = await configure('sessions', {
		...REMEMBER_SESSIONS,
		sessions: {
			[BIRD]: [
				session('r4', BIRD, {
					origin: { kind: 'remember', messageId: 'm1' },
					startedAt: NOW - 100_000,
					// What the server persists after the last failed append.
					remember: {
						line: REMEMBER_LINE,
						preexisting: false,
						epoch: 'e1',
						step: 'dropped',
						attempts: 3,
					},
				}),
			],
		},
	});
	try {
		await pick(page, 'Origin', 'remember');
		await page.locator('[data-terminay-bot-session="r4"]').waitFor();
		const outcome = page.locator('[data-terminay-bot-session-remember]');
		assert.equal(
			await outcome.getAttribute('data-terminay-bot-session-remember'),
			'dropped',
		);
		assert.match(
			await outcome.innerText(),
			/^Not recorded\. The line could not be written to the memory index\./,
		);
		assert.equal(
			await outcome
				.locator('[data-terminay-bot-session-remember-line]')
				.innerText(),
			REMEMBER_LINE,
		);
		assert.doesNotMatch(
			await outcome.innerText(),
			/Recorded in the memory index/,
		);
	} finally {
		await page.close();
	}
});

test('a remember session about a thread reply opens that thread', async () => {
	const page = await configure('sessions', REMEMBER_SESSIONS);
	try {
		await pick(page, 'Origin', 'remember');
		await page.locator('[data-terminay-bot-session="r2"]').waitFor();
		await page.locator('[data-terminay-bot-remember-message="m3"]').click();
		await page.locator('[data-terminay-bot-thread="m1"]').waitFor();
	} finally {
		await page.close();
	}
});

test('a remember session about a message older than the loaded history loads through it and shows it', async () => {
	const page = await configure('sessions', {
		sessions: {
			[BIRD]: [
				session('r5', BIRD, {
					origin: { kind: 'remember', messageId: 'm1' },
					startedAt: NOW - 100_000,
				}),
			],
		},
		// Chat loads the newest 25 first; m1 is two older pages back.
		messages: {
			[BIRD]: Array.from({ length: 60 }, (_, i) => ({
				author: i % 2 ? 'bot' : 'user',
				text: `Earlier message ${i}`,
			})),
		},
	});
	try {
		await pick(page, 'Origin', 'remember');
		await page.locator('[data-terminay-bot-session="r5"]').waitFor();
		await page.locator('[data-terminay-bot-remember-message="m1"]').click();
		await page
			.locator('[data-terminay-message-key="m1"].bots-msg--focus')
			.waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-tab]')
				.getAttribute('data-terminay-bot-mode'),
			'chat',
		);
		assert.ok(
			await page
				.locator('[data-terminay-message-key="m1"]')
				.first()
				.evaluate((el) => {
					const box = el.getBoundingClientRect();
					const view = el.closest('.bots-msgs').getBoundingClientRect();
					return box.bottom > view.top && box.top < view.bottom;
				}),
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A session can be opened again
test('opening a remember session by request shows it without the Remember filter', async () => {
	const page = await configure('sessions', REMEMBER_SESSIONS);
	try {
		await page.locator('[data-terminay-bot-session-row="c1"]').waitFor();
		const requestRememberSession = () =>
			page.evaluate((botId) => {
				window.__focusBot({ serverId: 'local', botId, sessionId: 'r1' });
			}, BIRD);
		await requestRememberSession();
		await page.locator('[data-terminay-bot-session="r1"]').waitFor();
		await page.locator('[data-terminay-bot-session-row="r1"]').waitFor();
		assert.equal(await picked(page, 'Origin'), 'all');
		assert.equal(
			await page.locator('[data-terminay-bot-session-row="r2"]').count(),
			0,
		);
		// Choosing an origin again lists by the filter alone.
		await pick(page, 'Origin', 'chat');
		await pick(page, 'Origin', 'all');
		await page.waitForFunction(
			() =>
				document.querySelectorAll('[data-terminay-bot-session-row]').length ===
				1,
		);
		await page.locator('[data-terminay-bot-session-row="c1"]').click();
		await page.locator('[data-terminay-bot-session="c1"]').waitFor();
		await requestRememberSession();
		await page.locator('[data-terminay-bot-session="r1"]').waitFor();
		await page.locator('[data-terminay-bot-session-row="r1"]').waitFor();
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Session transcript shows entry times
test('Sessions shows when each transcript entry happened, with the full time on hover', async () => {
	// The page's clock is fixed too, so "today" is the same day in the fixtures
	// and on screen even when the suite runs across midnight (#1409).
	const day = new Date(2026, 5, 15, 15);
	const now = day.getTime();
	const at = (h, m, sec) =>
		new Date(
			day.getFullYear(),
			day.getMonth(),
			day.getDate(),
			h,
			m,
			sec,
		).getTime();
	const tool = (id, title, receivedAt, status = 'completed') => [
		{
			sessionUpdate: 'tool_call',
			toolCallId: id,
			title,
			status: 'in_progress',
			rawInput: { command: `${title} --run` },
			receivedAt,
		},
		{
			sessionUpdate: 'tool_call_update',
			toolCallId: id,
			status,
			content: [{ type: 'content', content: { type: 'text', text: 'ok' } }],
			receivedAt: receivedAt + 40_000,
		},
	];
	const text = (sessionUpdate, value, receivedAt) => ({
		sessionUpdate,
		content: { type: 'text', text: value },
		receivedAt,
	});
	const page = await configure('sessions', {
		now,
		sessions: {
			[BIRD]: [
				session('s2', BIRD, {
					state: 'completed',
					open: false,
					startedAt: at(14, 2, 5),
				}),
				session('s3', BIRD, {
					state: 'completed',
					open: false,
					truncated: true,
					startedAt: now - 86_400_000 * 20,
				}),
				session('s1', BIRD, {
					state: 'completed',
					open: false,
					startedAt: now - 86_400_000 * 30,
				}),
			],
		},
		transcripts: {
			s2: [
				{ kind: 'user', text: 'Check the deploy', receivedAt: at(14, 2, 5) },
				text('agent_thought_chunk', 'Looking at the logs', at(14, 2, 7)),
				text('agent_message_chunk', 'Checking ', at(14, 2, 9)),
				text('agent_message_chunk', 'now.', at(14, 2, 30)),
				{
					sessionUpdate: 'plan',
					entries: [{ content: 'Read logs', status: 'completed' }],
					receivedAt: at(14, 2, 10),
				},
				...tool('bash', 'Bash', at(14, 2, 11)),
				...tool('read', 'Read', at(14, 3, 0)),
				...tool('grep', 'Grep', at(14, 5, 0)),
				text('agent_message_chunk', 'All green.', at(14, 9, 30)),
			],
			s3: [
				{ kind: 'user', text: 'Weeks ago', receivedAt: now - 86_400_000 * 20 },
				{ kind: 'truncated', receivedAt: now - 86_400_000 * 20 + 5000 },
			],
			s1: [
				{ kind: 'user', text: 'Old prompt' },
				text('agent_message_chunk', 'Old reply', undefined),
			],
		},
	});
	try {
		const detail = page.locator('[data-terminay-bot-session="s2"]');
		await detail.locator('[data-terminay-bot-tool-group="3"]').waitFor();
		const times = detail.locator('[data-terminay-bot-entry-time]');
		const stamps = await times.evaluateAll((nodes) =>
			nodes.map((n) => Number(n.getAttribute('data-terminay-bot-entry-time'))),
		);
		// Prompt; first turn head, thought, second message; plan; second turn
		// head, its tool group and its closing message.
		assert.deepEqual(stamps, [
			at(14, 2, 5),
			at(14, 2, 7),
			at(14, 2, 7),
			at(14, 2, 9),
			at(14, 2, 10),
			at(14, 2, 11),
			at(14, 2, 11),
			at(14, 9, 30),
		]);
		const first = times.first();
		assert.equal(
			await first.getAttribute('datetime'),
			new Date(at(14, 2, 5)).toISOString(),
		);
		assert.match(await first.innerText(), /^\d{1,2}:02(\s?[AP]M)?$/);
		const title = await first.getAttribute('title');
		assert.match(title, /2:02:05/);
		assert.ok(title.includes(String(day.getFullYear())), title);
		const group = detail.locator('[data-terminay-bot-tool-group="3"]');
		await group.locator('.bots-tool__time').waitFor();
		await shot(page, 'session-times');
		await group.locator('.bots-tool__head').first().click();
		const inner = group.locator('[data-terminay-bot-tool] .bots-tool__time');
		assert.deepEqual(
			await inner.evaluateAll((nodes) =>
				nodes.map((n) =>
					Number(n.getAttribute('data-terminay-bot-entry-time')),
				),
			),
			[at(14, 2, 11), at(14, 3, 0), at(14, 5, 0)],
		);
		await group
			.locator('[data-terminay-bot-tool="bash"] .bots-tool__head')
			.click();
		await group
			.locator('[data-terminay-bot-tool="bash"] .bots-tool__body')
			.waitFor();
		await shot(page, 'session-times-expanded');
		await page.locator('[data-terminay-bot-session-row="s1"]').click();
		const old = page.locator('[data-terminay-bot-session="s1"]');
		await old.getByText('Old reply').waitFor();
		assert.equal(
			await old.locator('[data-terminay-bot-entry-time]').count(),
			0,
		);
		await old.getByText('Old prompt').waitFor();
		// An entry from an earlier day more than a week ago shows its date, and
		// the truncation notice shows when the limit was reached.
		await page.locator('[data-terminay-bot-session-row="s3"]').click();
		const weeks = page.locator('[data-terminay-bot-session="s3"]');
		const promptTime = weeks.locator('.bots-msg--user .bots-msg__time');
		await promptTime.waitFor();
		const date = await page.evaluate(
			(t) =>
				new Date(t).toLocaleDateString(undefined, {
					day: 'numeric',
					month: 'short',
				}),
			now - 86_400_000 * 20,
		);
		assert.ok((await promptTime.innerText()).startsWith(date));
		assert.equal(
			Number(
				await weeks
					.locator(
						'[data-terminay-bot-truncated] [data-terminay-bot-entry-time]',
					)
					.getAttribute('data-terminay-bot-entry-time'),
			),
			now - 86_400_000 * 20 + 5000,
		);
	} finally {
		await page.close();
	}
});

test('Chat times come from the message log, never from transcript times', async () => {
	const posted = [NOW - 3_600_000, NOW - 3_000_000];
	const page = await open(
		TAB({
			sessions: { [BIRD]: [session('s1', BIRD, { state: 'completed' })] },
			transcripts: {
				s1: [
					{ kind: 'user', text: 'Ping', receivedAt: NOW - 60_000 },
					{
						sessionUpdate: 'agent_message_chunk',
						content: { type: 'text', text: 'Pong' },
						receivedAt: NOW - 30_000,
					},
				],
			},
			messages: {
				[BIRD]: [
					{ author: 'user', text: 'Ping', createdAt: posted[0] },
					{ author: 'bot', text: 'Pong', createdAt: posted[1] },
				],
			},
		}),
	);
	try {
		const transcript = page.locator('[data-terminay-bot-transcript]');
		await transcript.getByText('Pong').waitFor();
		assert.deepEqual(
			await transcript
				.locator('[data-terminay-bot-entry-time]')
				.evaluateAll((nodes) =>
					nodes.map((n) =>
						Number(n.getAttribute('data-terminay-bot-entry-time')),
					),
				),
			posted,
		);
	} finally {
		await page.close();
	}
});

test('a session whose background work was stopped shows failed with the reason', async () => {
	const reason =
		'The agent stopped its background work at a time limit before it finished, so this task may be incomplete.';
	const page = await configure('sessions', {
		sessions: {
			[BIRD]: [
				session('s3', BIRD, {
					state: 'failed',
					open: false,
					canLoad: false,
					reason,
				}),
			],
		},
		transcripts: { s3: [{ kind: 'user', text: 'Watch CI' }] },
	});
	try {
		await page.locator('[data-terminay-bot-session="s3"]').waitFor();
		const text = await page
			.locator('[data-terminay-bot-session="s3"]')
			.innerText();
		assert.ok(text.includes(`Reason: ${reason}`));
		assert.equal(/completed/i.test(text), false);
	} finally {
		await page.close();
	}
});

test('a check-in session names and opens the session it watches', async () => {
	const page = await configure('sessions', {
		sessions: {
			[BIRD]: [
				session('c1', BIRD, {
					state: 'completed',
					open: false,
					canLoad: false,
					origin: {
						kind: 'check-in',
						watchedSessionId: 'w1',
						runningMinutes: 30,
					},
				}),
				session('w1', BIRD, { state: 'running', startedAt: NOW - 1_800_000 }),
			],
		},
		transcripts: { c1: [{ kind: 'user', text: 'Check on it' }] },
	});
	try {
		// The running session it watches is listed, and shown, first.
		await page.locator('[data-terminay-bot-session="w1"]').waitFor();
		await page.locator('[data-terminay-bot-session-row="c1"]').click();
		await page.locator('[data-terminay-bot-session="c1"]').waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-session-check-in]')
				.getAttribute('data-terminay-bot-session-check-in'),
			'w1',
		);
		await shot(page, 'check-in-session');
		await page.locator('[data-terminay-bot-check-in-session]').click();
		await page.locator('[data-terminay-bot-session="w1"]').waitFor();
	} finally {
		await page.close();
	}
});

test('Remember rules is on by default for a Claude bot, with its note, and saves off', async () => {
	const page = await configure('profile');
	try {
		const toggle = page.locator('[data-terminay-bot-remember-rules]');
		await toggle.waitFor();
		assert.equal(
			await toggle.getAttribute('data-terminay-bot-remember-rules'),
			'true',
		);
		assert.equal(await toggle.getAttribute('aria-checked'), 'true');
		assert.equal(await toggle.isDisabled(), false);
		assert.match(
			await described(toggle),
			/a small separate session on the bot’s own sign-in checks it for a rule/,
		);
		assert.doesNotMatch(await described(toggle), /Unavailable/);
		await shot(page, 'profile-remember-rules');
		await toggle.click();
		assert.equal(await toggle.getAttribute('aria-checked'), 'false');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'save'),
		);
		const saved = (await calls(page, 'save')).at(-1)?.args[0];
		assert.equal(saved.rememberRules, false);
	} finally {
		await page.close();
	}
});

test('saving another Profile setting leaves Remember rules untouched', async () => {
	const page = await configure('profile');
	try {
		const description = page.locator(
			'[data-terminay-bot-profile="description"]',
		);
		await description.fill('Keeps an eye on builds.');
		await description.press('Tab');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'save'),
		);
		const saved = (await calls(page, 'save')).at(-1)?.args[0];
		assert.equal('rememberRules' in saved, false);
		assert.equal(
			await page
				.locator('[data-terminay-bot-remember-rules]')
				.getAttribute('aria-checked'),
			'true',
		);
	} finally {
		await page.close();
	}
});

test('Remember rules is unavailable for a Codex bot, with the reason', async () => {
	const page = await configure('profile', {
		bots: [bot(BIRD, 'Bird')],
	});
	try {
		const toggle = page.locator(
			'[data-terminay-bot-remember-rules="unavailable"]',
		);
		await toggle.waitFor();
		assert.equal(await toggle.isDisabled(), true);
		assert.equal(await toggle.getAttribute('aria-checked'), 'false');
		assert.equal(
			await described(toggle),
			'Unavailable: This agent cannot run without tools, so it cannot check messages for rules to remember.',
		);
		await shot(page, 'profile-remember-rules-unavailable');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Deleting bots
test('deleting a bot asks first, names what is kept, and keeps or deletes its home as chosen', async () => {
	const page = await configure('profile', {
		containers: [{ id: 'c1', name: 'side', image: 'x', state: 'running' }],
	});
	try {
		const home = page.locator('[data-terminay-bot-delete-home]');
		assert.equal(await home.getAttribute('aria-checked'), 'false');
		await page.locator('[data-terminay-bot-delete]').click();
		const dialog = page.getByRole('alertdialog');
		assert.match(await dialog.innerText(), /Delete Bird\?/);
		assert.match(await dialog.innerText(), /home volume.*is kept/);
		assert.match(
			await dialog.innerText(),
			/Bird started 1 container through the engine socket\. It keeps running\./,
		);
		// Cancelling deletes nothing.
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		assert.equal((await calls(page, 'remove')).length, 0);

		await home.click();
		await page.locator('[data-terminay-bot-delete]').click();
		assert.match(
			await page.getByRole('alertdialog').innerText(),
			/home volume.*is deleted too/,
		);
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Delete bot and home' })
			.click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'remove'),
		);
		assert.deepEqual((await calls(page, 'remove')).at(-1).args, [
			BIRD,
			true,
			true,
		]);
	} finally {
		await page.close();
	}
});

/** The profile saves the harness recorded, newest last. */
async function profileSaves(page) {
	return (await calls(page, 'save')).map((call) => call.args[0]);
}

/** Waits up to `timeout` ms for the harness to record `count` saves. */
async function waitForSaves(page, count, timeout = 3_000) {
	await page.waitForFunction(
		(n) => window.__calls.filter((c) => c.op === 'save').length >= n,
		count,
		{ timeout },
	);
}

// Issue #891: Profile saves each setting as it changes, with no Save.
// @covers terminay-bots: A bot's settings save as they change
test('Profile saves a switched behaviour at once and an edited name on leaving its field, with no Save', async () => {
	const page = await configure('profile');
	try {
		const remember = page.locator('[data-terminay-bot-remember-rules]');
		await remember.waitFor();
		await remember.click();
		await waitForSaves(page, 1);
		const [behaviour] = await profileSaves(page);
		assert.equal(behaviour.rememberRules, false);
		// Only that setting, with the name and agent every save names.
		assert.deepEqual(Object.keys(behaviour).sort(), [
			'agentId',
			'id',
			'name',
			'rememberRules',
		]);

		const name = page.locator('[data-terminay-bot-profile="name"]');
		await name.fill('Robin');
		await name.press('Tab');
		await waitForSaves(page, 2);
		const named = (await profileSaves(page))[1];
		assert.equal(named.name, 'Robin');
		for (const key of ['rememberRules', 'description', 'instructions'])
			assert.equal(key in named, false, key);

		assert.equal(
			await page.locator('[data-terminay-bot-profile-save]').count(),
			0,
		);
		assert.equal(
			await page.getByRole('button', { name: 'Save', exact: true }).count(),
			0,
		);
		assert.equal(await page.getByText('No unsaved changes').count(), 0);
		await shot(page, 'profile-saves-as-it-changes');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot's settings save as they change
test('Profile saves typed text a second after the last key', async () => {
	const page = await configure('profile');
	try {
		await page
			.locator('[data-terminay-bot-profile="description"]')
			.fill('Keeps an eye on builds.');
		await waitForSaves(page, 1, 2_500);
		const [saved] = await profileSaves(page);
		assert.equal(saved.description, 'Keeps an eye on builds.');
		assert.equal('instructions' in saved, false);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot setting that fails to save keeps the user's work
test('a refused Profile switch shows its saved value again, with why at the switch', async () => {
	const page = await configure('profile', {
		saveRefusal: 'The server is read-only.',
	});
	try {
		const toggle = page.locator('[data-terminay-bot-investigate-failures]');
		await toggle.waitFor();
		await toggle.click();
		await page.getByText('Still on. The server is read-only.').waitFor();
		assert.equal(await toggle.getAttribute('aria-checked'), 'true');
		await shot(page, 'profile-switch-refused');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot setting that fails to save keeps the user's work
test('refused typed text stays, marked not saved, and Try again saves it again', async () => {
	const page = await configure('profile', {
		saveRefusal: 'The server is read-only.',
	});
	try {
		const description = page.locator(
			'[data-terminay-bot-profile="description"]',
		);
		await description.fill('Watches the nightly build.');
		await description.press('Tab');
		await page.getByText('Not saved. The server is read-only.').waitFor();
		assert.equal(await description.inputValue(), 'Watches the nightly build.');
		await shot(page, 'profile-text-refused');
		const before = (await profileSaves(page)).length;
		await page.getByRole('button', { name: 'Try again' }).click();
		await waitForSaves(page, before + 1);
		assert.equal(
			(await profileSaves(page)).at(-1).description,
			'Watches the nightly build.',
		);
	} finally {
		await page.close();
	}
});

test('Instructions save only when their field is left', async () => {
	const page = await configure('profile');
	try {
		const instructions = page.locator(
			'[data-terminay-bot-profile="instructions"]',
		);
		await instructions.fill('Always run the tests first.');
		await page.waitForTimeout(1_500);
		assert.equal((await profileSaves(page)).length, 0);
		await instructions.press('Tab');
		await waitForSaves(page, 1);
		assert.equal(
			(await profileSaves(page))[0].instructions,
			'Always run the tests first.',
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A bot's settings save as they change
test('leaving Profile straight after typing saves the text', async () => {
	const page = await configure('profile');
	try {
		await page
			.locator('[data-terminay-bot-profile="description"]')
			.fill('Leaves in a hurry.');
		await page.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await waitForSaves(page, 1);
		assert.equal(
			(await profileSaves(page))[0].description,
			'Leaves in a hurry.',
		);
	} finally {
		await page.close();
	}
});

test('a refused colour shows its saved colour again, named, with why', async () => {
	const page = await configure('profile', {
		bots: [
			bot(BIRD, 'Bird', {
				agentId: 'claude-code',
				avatarStyle: 'character',
				avatar: 'B',
			}),
		],
		saveRefusal: 'The server is read-only.',
	});
	try {
		const picker = page.locator('[data-terminay-bot-avatar-picker]');
		await picker.waitFor();
		await pick(picker, 'Colour', '#f5a97c');
		await page.getByText('Still Blue. The server is read-only.').waitFor();
		assert.equal(await picked(picker, 'Colour'), '#7cc4f5');
	} finally {
		await page.close();
	}
});

test('a name another bot has stays, marked not saved, with the server’s reason', async () => {
	const page = await configure('profile', {
		saveRefusal: 'a bot with that name already exists',
	});
	try {
		const name = page.locator('[data-terminay-bot-profile="name"]');
		await name.fill('Robin');
		await name.press('Tab');
		await page
			.getByText('Not saved. a bot with that name already exists', {
				exact: false,
			})
			.waitFor();
		assert.equal(await name.inputValue(), 'Robin');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A wrong bot setting saves nothing
test('a description over 200 characters saves nothing and says why', async () => {
	const page = await configure('profile');
	try {
		const description = page.locator(
			'[data-terminay-bot-profile="description"]',
		);
		// The field stops typing at 200; a paste or older value can still be longer.
		await description.evaluate((node) => node.removeAttribute('maxlength'));
		await description.fill('x'.repeat(201));
		await description.press('Tab');
		await page.getByText('A description is at most 200 characters.').waitFor();
		await page.waitForTimeout(1_500);
		assert.equal((await profileSaves(page)).length, 0);
	} finally {
		await page.close();
	}
});

test('Profile says its settings apply to sessions that start after them', async () => {
	const page = await configure('profile');
	try {
		const note = page.locator('[data-terminay-bot-profile-applies]');
		await note.waitFor();
		assert.match(
			await note.innerText(),
			/apply to sessions that start after them/,
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Each bot setting saves on its own
test('an Agent tab save and a Profile save made together both land, one at a time', async () => {
	const page = await agentTab({ saveDelayMs: 400 });
	try {
		await pick(page, 'Approval', 'autonomous');
		await page.locator('[data-terminay-bot-config-tab="profile"]').click();
		await page.locator('[data-terminay-bot-investigate-failures]').click();
		await waitForSaves(page, 2);
		const [agentSave, profileSave] = await profileSaves(page);
		assert.equal(agentSave.approvalMode, 'autonomous');
		assert.equal('investigateFailures' in agentSave, false);
		assert.equal(profileSave.investigateFailures, false);
		assert.equal('approvalMode' in profileSave, false);
		assert.equal(profileSave.agentId, 'claude-code');
	} finally {
		await page.close();
	}
});

test('a pause after a space in the name keeps the space', async () => {
	const page = await configure('profile');
	try {
		const name = page.locator('[data-terminay-bot-profile="name"]');
		await name.fill('Code ');
		await waitForSaves(page, 1);
		await page.waitForTimeout(300);
		assert.equal(await name.inputValue(), 'Code ');
		await name.pressSequentially('Bot');
		await name.press('Tab');
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'save' && c.args[0]?.name === 'Code Bot',
			),
		);
	} finally {
		await page.close();
	}
});

test('refused text is still there, marked not saved, after leaving Profile and coming back', async () => {
	const page = await configure('profile', {
		saveRefusal: 'The server is read-only.',
	});
	try {
		const description = page.locator(
			'[data-terminay-bot-profile="description"]',
		);
		await description.fill('Kept through a tab switch.');
		await description.press('Tab');
		await page.getByText('Not saved. The server is read-only.').waitFor();
		await page.locator('[data-terminay-bot-config-tab="sessions"]').click();
		await page.locator('[data-terminay-bot-config-tab="profile"]').click();
		await page.getByText('Not saved. The server is read-only.').waitFor();
		assert.equal(await description.inputValue(), 'Kept through a tab switch.');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A wrong bot setting saves nothing
test('an empty name saves nothing and says why on its field', async () => {
	const page = await configure('profile');
	try {
		const name = page.locator('[data-terminay-bot-profile="name"]');
		await name.fill('');
		await name.press('Tab');
		await page.getByText('Give the bot a name.').waitFor();
		await page.waitForTimeout(1_500);
		assert.equal((await profileSaves(page)).length, 0);
	} finally {
		await page.close();
	}
});

test('the bot profile has no maximum turn setting', async () => {
	const source = await readFile(
		new URL('../src/workspace/bots/BotProfilePanel.tsx', import.meta.url),
		'utf8',
	);
	assert.equal(/maximum turn|maxTurn/i.test(source), false);
});

test('Use this engine asks before replacing a pinned engine', async () => {
	const page = await open({
		...FLEET,
		view: 'engine',
		engine: {
			engine: 'docker',
			available: true,
			reason: null,
			detail: '',
			pinned: { kind: 'docker', address: 'unix:///var/run/docker.sock' },
			candidates: [
				{
					kind: 'docker',
					address: 'unix:///var/run/docker.sock',
					available: true,
					reason: null,
				},
				{
					kind: 'podman',
					address: 'unix:///p.sock',
					available: true,
					reason: null,
				},
			],
			runningContainers: 0,
			botContainers: 0,
			image: { state: 'current', fingerprint: 'abc', builtAt: 1, error: null },
		},
	});
	try {
		const uses = () =>
			page.evaluate(() =>
				window.__calls
					.filter(
						(c) =>
							c.op === 'transport.command' && c.args[0] === 'bots.engine.use',
					)
					.map((c) => c.args[1]),
			);
		await page.locator('[data-terminay-bots-engine-use="podman"]').click();
		await page
			.getByRole('alertdialog', { name: 'Switch to Podman?' })
			.waitFor();
		assert.deepEqual(await uses(), []);
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Switch', exact: true })
			.click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'transport.command' && c.args[0] === 'bots.engine.use',
			),
		);
		assert.deepEqual(await uses(), [
			{ kind: 'podman', address: 'unix:///p.sock', confirmed: true },
		]);
	} finally {
		await page.close();
	}
});

const engineCommands = (page, op) =>
	page.evaluate(
		(name) =>
			window.__calls
				.filter((c) => c.op === 'transport.command' && c.args[0] === name)
				.map((c) => c.args[1]),
		op,
	);

// @covers bot-container-engine: The engine summary names the socket in use
// @covers bot-container-engine: Rebuilding the bot image
test('Settings › Bots names the socket in use, and Rebuild image asks before building from scratch', async () => {
	const page = await open({ ...FLEET, view: 'engine' });
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="current"]').waitFor();
		assert.equal(
			await engine.locator('[data-terminay-bots-engine-socket]').innerText(),
			'Socket\nunix:///run/podman.sock',
		);
		assert.match(await engine.innerText(), /Available/);
		await engine.getByRole('button', { name: 'Rebuild image' }).click();
		const dialog = page.getByRole('alertdialog', {
			name: 'Rebuild the bot image?',
		});
		await dialog.waitFor();
		assert.match(await dialog.innerText(), /from scratch/);
		assert.deepEqual(await engineCommands(page, 'bots.image.build'), []);
		await dialog.getByRole('button', { name: 'Rebuild', exact: true }).click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'transport.command' && c.args[0] === 'bots.image.build',
			),
		);
		assert.deepEqual(await engineCommands(page, 'bots.image.build'), [
			{ clean: true },
		]);
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Deleting the bot image
test('Delete image asks first, and a refusal is said on the summary', async () => {
	const refusal =
		'A bot container still uses the image, so it cannot be deleted. Rebuild image replaces it instead.';
	const page = await open({
		...FLEET,
		view: 'engine',
		imageRemoveRefusal: refusal,
	});
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="current"]').waitFor();
		await engine.getByRole('button', { name: 'Delete image' }).click();
		const dialog = page.getByRole('alertdialog', {
			name: 'Delete the bot image?',
		});
		await dialog.waitFor();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		assert.deepEqual(await engineCommands(page, 'bots.image.remove'), []);
		await engine.getByRole('button', { name: 'Delete image' }).click();
		await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
		await engine.getByText(refusal).waitFor();
		assert.equal((await engineCommands(page, 'bots.image.remove')).length, 1);
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Rebuilding the bot image
test('no image offers Build image, not Rebuild or Delete', async () => {
	const page = await open({
		...FLEET,
		view: 'engine',
		engine: {
			engine: 'docker',
			available: true,
			reason: null,
			detail: '',
			pinned: { kind: 'docker', address: 'unix:///var/run/docker.sock' },
			candidates: [],
			runningContainers: 0,
			botContainers: 0,
			image: {
				state: 'missing',
				fingerprint: null,
				builtAt: null,
				error: null,
			},
		},
	});
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="missing"]').waitFor();
		await engine.getByRole('button', { name: 'Build image' }).waitFor();
		assert.equal(
			await engine.getByRole('button', { name: 'Rebuild image' }).count(),
			0,
		);
		assert.equal(
			await engine.getByRole('button', { name: 'Delete image' }).count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Deleting the bot image
test('a deleted image is said as not built, and its ready notice goes with it', async () => {
	const page = await open({
		...FLEET,
		view: 'engine',
		engine: {
			engine: 'podman',
			available: true,
			reason: null,
			detail: '',
			pinned: { kind: 'podman', address: 'unix:///run/podman.sock' },
			candidates: [],
			runningContainers: 0,
			botContainers: 0,
			image: { state: 'current', fingerprint: 'abc', builtAt: 1, error: null },
			build: {
				id: 'kept-build',
				engineIdentity: 'engine',
				fingerprint: 'abc',
				revision: 1,
				startedAt: 1,
				endedAt: 2,
				state: 'completed',
				previousImageAvailable: false,
				steps: [],
				truncated: false,
				acknowledged: false,
			},
		},
	});
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		const notice = page.locator(
			'[data-terminay-build-banner-state="completed"]',
		);
		await notice.waitFor();
		await engine.getByRole('button', { name: 'Delete image' }).click();
		await page
			.getByRole('alertdialog', { name: 'Delete the bot image?' })
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		await engine.locator('[data-terminay-bots-image="missing"]').waitFor();
		await notice.waitFor({ state: 'detached' });
		await engine.getByRole('button', { name: 'Build image' }).waitFor();
		await shot(page, 'settings-bots-image-deleted');
	} finally {
		await page.close();
	}
});

test('after a failed build the full summary stays, with its other actions', async () => {
	const page = await open({
		...FLEET,
		view: 'engine',
		engine: {
			engine: 'podman',
			available: true,
			reason: null,
			detail: '',
			pinned: { kind: 'podman', address: 'unix:///run/podman.sock' },
			candidates: [],
			runningContainers: 0,
			botContainers: 1,
			image: {
				state: 'failed',
				fingerprint: 'abc',
				builtAt: 1,
				error: 'Step 4 failed.',
			},
		},
	});
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-engine-socket]').waitFor();
		for (const name of ['Rebuild image', 'Use another socket', 'Delete image'])
			await engine.getByRole('button', { name }).waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: A socket the user names
// @covers bot-container-engine: A named socket is pinned like a discovered one
test('Use another socket says a refusal under its field, and asks before switching engines', async () => {
	const page = await open({ ...FLEET, view: 'engine' });
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="current"]').waitFor();
		await engine.getByRole('button', { name: 'Use another socket' }).click();
		const field = engine.getByLabel('Socket path');
		await field.fill('tcp://build-host:2375');
		await engine.getByRole('button', { name: 'Use this socket' }).click();
		const alert = engine.getByRole('alert');
		await alert.waitFor();
		assert.match(await alert.innerText(), /local Unix socket/);
		assert.equal(await field.getAttribute('aria-invalid'), 'true');
		await shot(page, 'settings-bots-socket-refused');

		await field.fill('/Users/ada/.colima/default/docker.sock');
		assert.equal(await alert.count(), 0, 'typing clears the refusal');
		await field.press('Enter');
		const dialog = page.getByRole('alertdialog', {
			name: 'Switch to Docker at this socket?',
		});
		await dialog.waitFor();
		await dialog.getByRole('button', { name: 'Switch', exact: true }).click();
		await field.waitFor({ state: 'detached' });
		await page.waitForFunction(() =>
			document
				.querySelector('[data-terminay-bots-engine-socket]')
				?.textContent?.includes('colima'),
		);
		assert.deepEqual(await engineCommands(page, 'bots.engine.use-socket'), [
			{ address: 'tcp://build-host:2375', confirmed: false },
			{ address: '/Users/ada/.colima/default/docker.sock', confirmed: false },
			{ address: '/Users/ada/.colima/default/docker.sock', confirmed: true },
		]);
		await shot(page, 'settings-bots-socket-used');
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: The engine summary names the socket in use
test('on a phone the engine summary, its socket and its socket field fit without scrolling sideways', async () => {
	const page = await open(
		{
			...FLEET,
			view: 'engine',
			engine: {
				engine: 'podman',
				available: true,
				reason: null,
				detail: '',
				pinned: {
					kind: 'podman',
					address: `unix:///Users/ada/.local/share/containers/podman/machine/${'podman-machine-default-'.repeat(3)}api.sock`,
				},
				candidates: [],
				runningContainers: 1,
				botContainers: 2,
				image: {
					state: 'current',
					fingerprint: 'abc',
					builtAt: 1,
					error: null,
				},
			},
		},
		{ width: 390, height: 844 },
		{ hasTouch: true, isMobile: true },
	);
	try {
		const engine = page.locator('[data-terminay-settings-bots]');
		await engine.locator('[data-terminay-bots-image="current"]').waitFor();
		await shot(page, 'settings-bots-phone');
		await engine.getByRole('button', { name: 'Use another socket' }).click();
		await engine.getByLabel('Socket path').fill('tcp://build-host:2375');
		await engine.getByRole('button', { name: 'Use this socket' }).click();
		await engine.getByRole('alert').waitFor();
		await shot(page, 'settings-bots-phone-socket-refused');
		const overflow = await page.evaluate(
			() =>
				[...document.querySelectorAll('[data-terminay-settings-bots] *')].some(
					(element) =>
						element.scrollWidth > element.clientWidth + 1 &&
						getComputedStyle(element).overflowX !== 'visible',
				) || document.documentElement.scrollWidth > window.innerWidth,
		);
		assert.equal(overflow, false);
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: The engine summary names the socket in use
test('a stopped pinned engine still names its whole socket, without scrolling sideways', async () => {
	const address = `unix:///Users/ada/.local/share/containers/podman/machine/${'podman-machine-default-'.repeat(3)}api.sock`;
	const page = await open(
		{
			...FLEET,
			view: 'engine',
			engine: {
				engine: null,
				available: false,
				reason: 'not-running',
				detail: '',
				pinned: { kind: 'podman', address },
				candidates: [],
				runningContainers: 0,
				botContainers: 0,
				image: {
					state: 'missing',
					fingerprint: null,
					builtAt: null,
					error: null,
				},
			},
		},
		{ width: 390, height: 844 },
		{ hasTouch: true, isMobile: true },
	);
	try {
		const socket = page.locator('[data-terminay-bots-engine-socket]');
		await socket.waitFor();
		assert.match(
			await socket.innerText(),
			new RegExp(address.slice(-40).replace(/[.-]/g, '\\$&')),
		);
		assert.equal(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
			true,
		);
		await shot(page, 'settings-bots-pinned-stopped-phone');
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Engine controls need bot authority
test('a bot’s compact engine card offers none of the engine controls', async () => {
	const source = await readFile(
		new URL('../src/workspace/bots/BotEngineSummary.tsx', import.meta.url),
		'utf8',
	);
	for (const marker of [
		'data-terminay-bots-image-rebuild',
		'data-terminay-bots-image-delete',
		'data-terminay-bots-engine-name-socket',
	]) {
		const at = source.indexOf(marker);
		assert.ok(at > 0, marker);
		const guard = source.lastIndexOf('{!compact', at);
		assert.ok(guard > 0 && at - guard < 1200, `${marker} is behind !compact`);
	}
});

test('changed engine at the same long socket address keeps its recovery action visible in Settings', async () => {
	const address = `unix:///private/var/folders/${'long-machine-socket-path-'.repeat(8)}/podman-machine-default-api.sock`;
	const page = await open(
		{
			...FLEET,
			view: 'engine',
			engine: {
				engine: 'podman',
				available: false,
				reason: 'engine-changed',
				detail: 'Select the engine again',
				pinned: { kind: 'podman', address },
				candidates: [
					{ kind: 'podman', address, available: true, reason: null },
				],
				runningContainers: 0,
				botContainers: 0,
				image: {
					state: 'missing',
					fingerprint: null,
					builtAt: null,
					error: null,
				},
			},
		},
		// As narrow as a Settings page beside its categories.
		{ width: 360, height: 820 },
	);
	try {
		const use = page.getByRole('button', { name: 'Use this engine' });
		await use.waitFor({ state: 'visible' });
		const pane = page.locator('[data-terminay-settings-bots]');
		const box = await use.boundingBox(),
			frame = await pane.boundingBox();
		assert.ok(box && frame);
		assert.ok(
			box.x >= frame.x && box.x + box.width <= frame.x + frame.width,
			'button stays inside the page',
		);
		const overflow = await pane.evaluate(
			(el) => el.scrollWidth > el.clientWidth,
		);
		assert.equal(
			overflow,
			false,
			'socket path cannot force horizontal scrolling',
		);
		await use.click();
		await page
			.getByRole('alertdialog', { name: 'Switch to Podman?' })
			.waitFor();
		await shot(page, 'engine-pin-recovery-long-socket');
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Chat messages can be revised and cleared
test('right-click edits user messages, deletes assistant messages, and clear chat confirms or cancels', async () => {
	const page = await open(
		TAB({
			sessions: { [BIRD]: [session('s1', BIRD, { state: 'completed' })] },
		}),
	);
	try {
		// Match Dockview's offset, transformed pane, which creates a fixed-position containing block.
		await page.locator('.bots-tab').evaluate((el) => {
			el.style.transform = 'translate(70px, 35px)';
			el.style.width = 'calc(100% - 140px)';
			el.style.height = 'calc(100% - 70px)';
		});
		const target = await page
			.locator('[data-terminay-message-key="user:0"]')
			.boundingBox();
		const pointer = { x: target.x + 35, y: target.y + 20 };
		await page.mouse.click(pointer.x, pointer.y, { button: 'right' });
		const menuBox = await page.locator('.context-menu').boundingBox();
		assert.ok(
			Math.abs(menuBox.x - pointer.x) < 2 &&
				Math.abs(menuBox.y - pointer.y) < 2,
			'menu opens at the pointer even inside an offset transformed pane',
		);
		await page.getByRole('menuitem', { name: 'Edit message' }).click();
		const editor = page.getByRole('dialog', { name: 'Edit message' });
		assert.equal(
			await editor.evaluate((el) => getComputedStyle(el).gap),
			'14px',
		);
		await editor
			.getByRole('textbox', { name: 'Message text' })
			.fill('Updated request');
		await editor.getByRole('button', { name: 'Save message' }).click();
		await page.getByText('Updated request', { exact: true }).waitFor();
		assert.equal(
			(await calls(page, 'transport.command')).find(
				(c) => c.args[0] === 'bots.messages.edit',
			).args[1].text,
			'Updated request',
		);
		await page
			.locator('[data-terminay-message-key="agent:1"]')
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Delete message' }).click();
		await page.waitForFunction(
			() => !document.querySelector('[data-terminay-message-key="agent:1"]'),
		);
		assert.equal(
			(await calls(page, 'transport.command')).filter(
				(c) => c.args[0] === 'bots.messages.remove',
			).length,
			1,
		);
		await botMenu(page, 'clear');
		const dialogBox = await page.getByRole('alertdialog').boundingBox();
		const viewport = page.viewportSize();
		assert.ok(
			Math.abs(dialogBox.x + dialogBox.width / 2 - viewport.width / 2) < 2,
			'dialog centers in the viewport',
		);
		// The shared confirmation names what is cleared and starts on Cancel.
		await page
			.getByRole('alertdialog', { name: 'Clear chat history?' })
			.waitFor();
		assert.equal(
			await page.evaluate(() => document.activeElement?.textContent),
			'Cancel',
		);
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Cancel' })
			.click();
		assert.equal(
			(await calls(page, 'transport.command')).filter(
				(c) => c.args[0] === 'bots.messages.clear',
			).length,
			0,
		);
		await botMenu(page, 'clear');
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Clear chat', exact: true })
			.click();
		await page.locator('[data-terminay-bot-chat="empty"]').waitFor();
		assert.equal(
			(await calls(page, 'transport.command')).filter(
				(c) => c.args[0] === 'bots.messages.clear',
			).length,
			1,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-container-engine: Unreported tool outcomes remain explicit
test('completed turns keep unreported tool outcomes neutral instead of spinning or claiming success', async () => {
	for (const state of ['running', 'completed', 'stopped', 'failed']) {
		const page = await open(
			TAB({
				sessions: { [BIRD]: [session('s1', BIRD, { state })] },
				transcripts: {
					s1: [
						{ kind: 'user', text: 'Open browser' },
						{
							sessionUpdate: 'tool_call',
							toolCallId: 'browser',
							title: 'chromium',
							status: 'in_progress',
						},
					],
				},
			}),
		);
		try {
			await page.locator('[data-terminay-bot-sess]').first().click();
			const tool = page.locator('[data-terminay-bot-tool="browser"]');
			await tool.waitFor();
			assert.equal(
				await tool.locator('.bots-spin').count(),
				state === 'running' ? 1 : 0,
			);
			if (state !== 'running')
				await tool
					.getByText('chromium · No final status reported', { exact: true })
					.waitFor();
		} finally {
			await page.close();
		}
	}
});

// @covers bot-container-engine: Container image previews in chat
test('chat renders container screenshots inline and blocks remote images and host paths', async () => {
	const page = await open(
		TAB({
			sessions: { [BIRD]: [session('s1', BIRD, { state: 'completed' })] },
			transcripts: {
				s1: [
					{ kind: 'user', text: 'Show screenshot' },
					{
						sessionUpdate: 'agent_message_chunk',
						content: {
							type: 'text',
							text: '![BBC screenshot](/tmp/desktop-after.png)\n![Missing](/tmp/missing.png)\n![Remote](https://example.com/track.png)\n![Host](/etc/secret.png)',
						},
					},
				],
			},
		}),
	);
	try {
		const image = page.getByRole('img', {
			name: 'BBC screenshot',
			exact: true,
		});
		await image.waitFor();
		await page.waitForFunction(
			() => document.querySelector('.bots-inline-image')?.naturalWidth === 1,
		);
		assert.ok((await image.getAttribute('src')).startsWith('blob:'));
		await page
			.getByText('Image unavailable: Missing', { exact: true })
			.waitFor();
		assert.equal(await page.locator('img[src^="https://"]').count(), 0);
		const requests = (await calls(page, 'transport.queryWithBody')).filter(
			(c) => c.args[0] === 'bots.image.read',
		);
		assert.deepEqual(requests.map((c) => c.args[1].path).sort(), [
			'/tmp/desktop-after.png',
			'/tmp/missing.png',
		]);
	} finally {
		await page.close();
	}
});
// Older history loads as the reader scrolls up (bot-chat-loads-history-on-scroll).
const HISTORY = (count, patch = () => ({})) =>
	Array.from({ length: count }, (_, i) => ({
		author: i % 2 ? 'bot' : 'user',
		text: `Historical message ${i}`,
		...patch(i),
	}));
const olderCalls = async (page, threadId) =>
	(await calls(page, 'transport.query')).filter(
		(c) =>
			c.args[0] === 'bots.messages.list' &&
			c.args[1].cursor !== undefined &&
			c.args[1].threadId === threadId,
	);
/** How many distinct messages a scroller shows (a message may key several elements). */
const shownMessages = (page, scope = '.bots-msgs') =>
	page.evaluate(
		(s) =>
			new Set(
				[...document.querySelectorAll(`${s} [data-terminay-message-key]`)].map(
					(el) => el.dataset.terminayMessageKey,
				),
			).size,
		scope,
	);
/** Wheel up over a scroller: a real gesture, so following stops. */
async function wheelUp(page, selector = '.bots-msgs', by = 100_000) {
	const box = await page.locator(selector).boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, -by);
}
/** The first message visible in a scroller, and its offset from the top. */
const firstVisible = (page, selector = '.bots-msgs') =>
	page.locator(selector).evaluate((viewport) => {
		const top = viewport.getBoundingClientRect().top;
		for (const el of viewport.querySelectorAll('[data-terminay-message-key]')) {
			const box = el.getBoundingClientRect();
			if (box.bottom > top)
				return { key: el.dataset.terminayMessageKey, offset: box.top - top };
		}
		return null;
	});
const offsetOf = (page, key, selector = '.bots-msgs') =>
	page
		.locator(selector)
		.evaluate(
			(viewport, k) =>
				viewport
					.querySelector(`[data-terminay-message-key="${k}"]`)
					.getBoundingClientRect().top - viewport.getBoundingClientRect().top,
			key,
		);
const atBottom = (page, selector = '.bots-msgs') =>
	page
		.locator(selector)
		.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 2);
const waitForCount = (page, count, scope = '.bots-msgs') =>
	page.waitForFunction(
		([s, n]) =>
			new Set(
				[...document.querySelectorAll(`${s} [data-terminay-message-key]`)].map(
					(el) => el.dataset.terminayMessageKey,
				),
			).size === n,
		[scope, count],
	);

test('scrolling up loads older messages without a button, and never renders provider traces', async () => {
	const entries = Array.from({ length: 60 }, (_, i) => ({
		kind: 'user',
		text: `Historical message ${i}`,
	}));
	const page = await open(TAB({ transcripts: { s1: entries } }));
	try {
		await page.getByText('Historical message 59', { exact: true }).waitFor();
		assert.equal(await shownMessages(page), 25);
		assert.equal(await atBottom(page), true);
		assert.equal((await olderCalls(page)).length, 0);
		assert.equal(
			await page.getByRole('button', { name: /load older/i }).count(),
			0,
		);
		await wheelUp(page);
		await page.getByText('Historical message 10', { exact: true }).waitFor();
		await wheelUp(page);
		await page.getByText('Historical message 0', { exact: true }).waitFor();
		await page.locator('[data-terminay-bot-history="start"]').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-history="start"]').innerText(),
			'Start of conversation',
		);
		await wheelUp(page);
		await shot(page, 'history-start-of-conversation');
		await page.waitForTimeout(300);
		assert.equal((await olderCalls(page)).length, 2);
		assert.equal(await shownMessages(page), 60);
		await page.evaluate(() =>
			window.__harness.setTranscript('s1', [
				{
					sessionUpdate: 'agent_message_chunk',
					content: { type: 'text', text: 'Private live output' },
				},
			]),
		);
		assert.equal(
			await page.getByText('Private live output', { exact: true }).count(),
			0,
		);
	} finally {
		await page.close();
	}
});

test('one older page is in flight at a time, with a loading row, and the message being read stays put', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(60) } }));
	try {
		await page.getByText('Historical message 59', { exact: true }).waitFor();
		await page.evaluate(() => {
			window.__older.delayMs = 1200;
		});
		await wheelUp(page);
		await page.locator('[data-terminay-bot-history="loading"]').waitFor();
		assert.equal(
			await page
				.locator('[data-terminay-bot-history="loading"] [role="status"]')
				.innerText(),
			'Loading earlier messages…',
		);
		await shot(page, 'history-loading');
		for (let i = 0; i < 4; i++) {
			await wheelUp(page, '.bots-msgs', 400);
			await page.waitForTimeout(50);
		}
		const anchor = await firstVisible(page);
		assert.equal((await olderCalls(page)).length, 1);
		await waitForCount(page, 50);
		assert.ok(
			Math.abs((await offsetOf(page, anchor.key)) - anchor.offset) < 2,
			'the message being read stays where it was',
		);
		assert.equal(await atBottom(page), false);
		await page.locator('[data-terminay-bot-history="idle"]').waitFor();
		assert.equal((await olderCalls(page)).length, 1);
	} finally {
		await page.close();
	}
});

test('a tall view fills older pages and stays at the bottom', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(60) } }), {
		width: 1280,
		height: 2600,
	});
	try {
		await page.locator('[data-terminay-bot-history="start"]').waitFor();
		assert.equal(await shownMessages(page), 60);
		assert.equal((await olderCalls(page)).length, 2);
		assert.equal(await atBottom(page), true);
		await page.getByText('Historical message 59', { exact: true }).waitFor();
	} finally {
		await page.close();
	}
});

test('a failed older page waits for Retry', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(40) } }));
	try {
		await page.getByText('Historical message 39', { exact: true }).waitFor();
		await page.evaluate(() => {
			window.__older.failures = 1;
		});
		await wheelUp(page);
		const failed = page.locator('[data-terminay-bot-history="error"]');
		await failed.waitFor();
		assert.match(await failed.innerText(), /Couldn’t load earlier messages/);
		await shot(page, 'history-error');
		for (let i = 0; i < 3; i++) {
			await wheelUp(page, '.bots-msgs', 300);
			await page.waitForTimeout(150);
		}
		assert.equal((await olderCalls(page)).length, 1);
		// The chat-wide error banner, which reloads everything, stays away.
		assert.equal(
			await page.locator('[data-terminay-bot-chat-error]').count(),
			0,
		);
		await page.locator('[data-terminay-bot-history-retry]').click();
		await page.locator('[data-terminay-bot-history="start"]').waitFor();
		assert.equal(await shownMessages(page), 40);
		assert.deepEqual(
			(await olderCalls(page)).map((c) => c.args[1].cursor),
			['25', '25'],
		);
	} finally {
		await page.close();
	}
});

test('an older page that lands after Clear chat leaves no trace', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(40) } }));
	try {
		await page.getByText('Historical message 39', { exact: true }).waitFor();
		await page.evaluate(() => {
			window.__older.delayMs = 1000;
		});
		await wheelUp(page);
		await page.locator('[data-terminay-bot-history="loading"]').waitFor();
		await botMenu(page, 'clear');
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Clear chat', exact: true })
			.click();
		await page.locator('[data-terminay-bot-chat="empty"]').waitFor();
		await page.waitForTimeout(1300);
		assert.equal(await shownMessages(page), 0);
		assert.equal(await page.locator('[data-terminay-bot-history]').count(), 0);
		await page.locator('[data-terminay-bot-chat="empty"]').waitFor();
	} finally {
		await page.close();
	}
});

test('an older page dropped by a deletion mid-flight is requested again while the top is still near', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(40) } }));
	try {
		await page.getByText('Historical message 39', { exact: true }).waitFor();
		await page.evaluate(() => {
			window.__older.delayMs = 600;
		});
		await wheelUp(page);
		await page.locator('[data-terminay-bot-history="loading"]').waitFor();
		// A deletion elsewhere (of a message not yet loaded) resets the view's
		// generation, so the in-flight page is dropped.
		await page.evaluate((id) => window.__deleteElsewhere(id, 'm1'), BIRD);
		await page.locator('[data-terminay-bot-history="start"]').waitFor();
		assert.equal(await shownMessages(page), 39);
		assert.equal((await olderCalls(page)).length, 2);
	} finally {
		await page.close();
	}
});

test('a new message while reading older history does not move the reader; at the bottom it follows', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(60) } }));
	try {
		await page.getByText('Historical message 59', { exact: true }).waitFor();
		await wheelUp(page);
		await waitForCount(page, 50);
		const anchor = await firstVisible(page);
		const scrolled = await page
			.locator('.bots-msgs')
			.evaluate((el) => el.scrollTop);
		await page.evaluate((id) => window.__botPosts(id, 'Fresh news'), BIRD);
		await page.getByText('Fresh news', { exact: true }).waitFor();
		assert.equal(
			await page.locator('.bots-msgs').evaluate((el) => el.scrollTop),
			scrolled,
		);
		assert.ok(Math.abs((await offsetOf(page, anchor.key)) - anchor.offset) < 2);
		// Back at the bottom, the next post is followed.
		await page
			.locator('.bots-msgs')
			.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
		await page.evaluate((id) => window.__botPosts(id, 'Fresher news'), BIRD);
		await page.getByText('Fresher news', { exact: true }).waitFor();
		await page.waitForFunction(() => {
			const el = document.querySelector('.bots-msgs');
			return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
		});
	} finally {
		await page.close();
	}
});

test('an older root with a newer reply stays new and is not acknowledged by scrolling back', async () => {
	// m2 is an old root; its only reply (m61) is newer than every top-level message.
	const rows = HISTORY(61, (i) =>
		i === 1
			? {
					thread: {
						replyCount: 1,
						lastReplyAt: 0,
						lastReplySequence: 61,
						lastBotReplySequence: 61,
						authors: ['bot'],
					},
				}
			: i === 60
				? { threadId: 'm2', text: 'A late reply' }
				: {},
	);
	const page = await open(TAB({ messages: { [BIRD]: rows } }));
	try {
		await page.getByText('Historical message 59', { exact: true }).waitFor();
		await wheelUp(page);
		await waitForCount(page, 50);
		await wheelUp(page);
		await page.locator('[data-terminay-bot-history="start"]').waitFor();
		const bar = page.locator('[data-terminay-bot-thread-replies="1"]');
		await bar.waitFor();
		assert.equal(
			await bar.getAttribute('data-terminay-bot-thread-new'),
			'true',
		);
		// Something the user does acknowledges what Chat observed, not the reply.
		await page.locator('[data-terminay-bot-composer]').click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.command' &&
					c.args[0] === 'bots.messages.acknowledge',
			),
		);
		const through = (await calls(page, 'transport.command'))
			.filter((c) => c.args[0] === 'bots.messages.acknowledge')
			.map((c) => c.args[1].throughSequence);
		assert.ok(
			through.every((n) => n < 61),
			`acknowledged ${through}`,
		);
	} finally {
		await page.close();
	}
});

/** Three roots: replies and actions, new actions alone, and actions already read. */
function actingThreads() {
	const at = NOW - 3_600_000;
	const thread = (replyCount, count, lastSequence) => ({
		replyCount,
		lastReplyAt: replyCount ? at : null,
		lastReplySequence: replyCount ? 4 : null,
		lastBotReplySequence: replyCount ? 4 : null,
		authors: replyCount ? ['bot'] : [],
		replyBots: replyCount ? [BIRD] : [],
		actions: { count, lastAt: at + 60_000, lastSequence },
	});
	const root = (text, summary) => ({
		author: 'user',
		text,
		createdAt: at,
		thread: summary,
	});
	return [
		root('Fix the build', thread(3, 5, 5)),
		root('Watch issue 1374', thread(0, 2, 60)),
		root('Tidy the logs', thread(0, 1, 6)),
	];
}

// @covers bot-message-log: Reply bar shows a thread's actions
test("a reply bar counts its thread's actions, marks new ones where it stands, and drops them with tool calls hidden", async () => {
	const rows = actingThreads();
	const reads = { [BIRD]: 20 };
	const page = await open(TAB({ messages: { [BIRD]: rows }, botReads: reads }));
	const bar = (on, text) =>
		on
			.locator('.bots-msg')
			.filter({ hasText: text })
			.locator('[data-terminay-bot-thread-replies]');
	const count = (on, text) =>
		bar(on, text).locator('.bots-replies__count').textContent();
	try {
		await bar(page, 'Fix the build').waitFor();
		assert.equal(await count(page, 'Fix the build'), '3 replies · 5 actions');
		assert.match(
			await bar(page, 'Fix the build')
				.locator('.bots-replies__time')
				.textContent(),
			/^Last action /,
		);
		assert.equal(await count(page, 'Watch issue'), '2 actions · new');
		assert.equal(await count(page, 'Tidy the logs'), '1 action');
		assert.equal(
			await bar(page, 'Watch issue')
				.locator(`[data-terminay-bot-thread-replier="${BIRD}"]`)
				.count(),
			1,
		);
		// New actions are not new replies: nothing is pinned or announced.
		assert.equal(await page.locator('.bots-pin').count(), 0);
		assert.equal(
			await page.locator('[data-terminay-bot-unread-threads]').textContent(),
			'',
		);
		await shot(page, 'thread-actions-reply-bars');
		await bar(page, 'Watch issue').click();
		await page.locator('[data-terminay-bot-thread="m2"]').waitFor();
		await page.waitForFunction(
			() =>
				document.querySelector('[data-terminay-bot-thread-actions-new]') ===
				null,
		);
	} finally {
		await page.close();
	}
	const hidden = await open(
		TAB({
			messages: { [BIRD]: rows },
			botReads: reads,
			storage: { 'terminay.bots.tool-calls-shown.v1': 'false' },
		}),
	);
	try {
		await bar(hidden, 'Fix the build').waitFor();
		assert.equal(await count(hidden, 'Fix the build'), '3 replies');
		assert.equal(await bar(hidden, 'Watch issue').count(), 0);
		assert.equal(await bar(hidden, 'Tidy the logs').count(), 0);
		// The panel asks for posts alone, never paging through hidden actions.
		await bar(hidden, 'Fix the build').click();
		await hidden.locator('[data-terminay-bot-thread="m1"]').waitFor();
		await hidden.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.query' &&
					c.args[0] === 'bots.messages.list' &&
					c.args[1].threadId === 'm1' &&
					c.args[1].actions === false,
			),
		);
	} finally {
		await hidden.close();
	}
});

// @covers bot-message-log: Reply bar shows a thread's actions
test('actions read in a thread found by scrolling back stay read after leaving Chat', async () => {
	const rows = HISTORY(60, (i) =>
		i === 1
			? {
					thread: {
						replyCount: 0,
						lastReplyAt: null,
						lastReplySequence: null,
						lastBotReplySequence: null,
						authors: [],
						replyBots: [],
						actions: { count: 5, lastAt: NOW, lastSequence: 90 },
					},
				}
			: {},
	);
	const page = await open(
		TAB({ messages: { [BIRD]: rows }, botReads: { [BIRD]: 60 } }),
	);
	const show = (state) =>
		page.evaluate((state) => {
			Object.defineProperty(document, 'visibilityState', {
				configurable: true,
				get: () => state,
			});
			document.dispatchEvent(new Event('visibilitychange'));
		}, state);
	try {
		await page.getByText('Historical message 59', { exact: true }).waitFor();
		await wheelUp(page);
		await waitForCount(page, 50);
		await wheelUp(page);
		await page.locator('[data-terminay-bot-thread-actions-new]').click();
		await page.locator('[data-terminay-bot-thread="m2"]').waitFor();
		await page.locator('[data-terminay-bot-thread-close]').click();
		await show('hidden');
		await show('visible');
		await page.locator('[data-terminay-bot-thread-actions="5"]').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-thread-actions-new]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Reply bar shows a thread's actions
test('actions read in one bot’s thread never move another bot’s read position', async () => {
	const page = await open(
		TAB({
			bots: [bot(BIRD, 'Bird'), bot(OWL, 'Owl')],
			messages: {
				[BIRD]: HISTORY(1, () => ({
					thread: {
						replyCount: 0,
						lastReplyAt: null,
						lastReplySequence: null,
						lastBotReplySequence: null,
						authors: [],
						replyBots: [],
						actions: { count: 5, lastAt: NOW, lastSequence: 900 },
					},
				})),
				[OWL]: HISTORY(4),
			},
			botReads: { [BIRD]: 1, [OWL]: 2 },
		}),
	);
	try {
		await page.locator('[data-terminay-bot-thread-actions="5"]').click();
		await page.locator('[data-terminay-bot-thread="m1"]').waitFor();
		await page.evaluate((id) => window.__harness.showBot(id), OWL);
		await page.getByText('Historical message 3', { exact: true }).waitFor();
		await page.evaluate((id) => window.__harness.showBot(id), BIRD);
		await page.locator('[data-terminay-bot-thread-actions="5"]').waitFor();
		const reads = await page.evaluate(() =>
			JSON.parse(localStorage.getItem('terminay.view.bot-chat-read.v1')),
		);
		assert.equal(reads[BIRD], 900);
		assert.equal(reads[OWL], 4);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Thread panel shows a thread's actions
test('an open thread shows actions as they are recorded and folded, and counts them', async () => {
	for (const width of [390, 960]) {
		const page = await open(
			TAB({ messages: { [BIRD]: [{ author: 'user', text: 'Watch it' }] } }),
			{ width, height: 820 },
		);
		try {
			// The module can still be loading when open returns. Wait for m1
			// before recording an action in its thread.
			await page.getByText('Watch it', { exact: true }).first().waitFor();
			const id = await page.evaluate((b) => window.__botActs(b, 'm1'), BIRD);
			const bar = page.locator('[data-terminay-bot-thread-actions="1"]');
			await bar.click();
			const thread = page.locator('[data-terminay-bot-thread="m1"]');
			const divider = thread.locator('.bots-thread__divider');
			await divider.getByText('1 action', { exact: true }).waitFor();
			const row = thread.locator('[data-terminay-bot-action]');
			assert.equal(await row.count(), 1);
			await page.evaluate(([b, id]) => window.__botActs(b, 'm1', id), [
				BIRD,
				id,
			]);
			await divider.getByText('2 actions', { exact: true }).waitFor();
			await row
				.locator('[data-terminay-bot-action-count]')
				.getByText('×2')
				.waitFor();
			assert.equal(await row.count(), 1);
			await row.getByRole('button', { name: /Typed into/ }).waitFor();
			await page.evaluate((b) => window.__botPosts(b, 'Done', 'm1'), BIRD);
			await thread.getByText('Done', { exact: true }).waitFor();
			assert.equal(
				await page.evaluate(
					() => document.documentElement.scrollWidth <= innerWidth,
				),
				true,
			);
			await shot(page, `thread-actions-panel-${width}`);
		} finally {
			await page.close();
		}
	}
});

// @covers bot-message-log: Reply bar shows each replier
test("a reply bar shows the avatar of each bot that replied, not the channel bot's", async () => {
	// Bird's channel; Owl and Finch answer mentions in its threads (ADR-0177).
	const at = NOW - 3_600_000;
	const root = (
		text,
		replyBots,
		authors = ['bot'],
		replyCount = replyBots.length,
	) => ({
		author: 'user',
		text,
		createdAt: at,
		thread: {
			replyCount,
			lastReplyAt: at + 60_000,
			lastReplySequence: 99,
			lastBotReplySequence: 99,
			authors,
			replyBots,
		},
	});
	const rows = [
		root('Same bot: Bird answers in its own channel', [BIRD]),
		root("Different bot: @Owl answers in Bird's channel", [OWL]),
		root('Both: @Owl answers, then Bird', [BIRD, OWL]),
		root('Three bots: @Owl @Finch answer, then Bird', [BIRD, FINCH, OWL]),
		root('Three bots and you', [OWL, FINCH, BIRD], ['user', 'bot'], 4),
	];
	const page = await open(
		TAB({
			bots: [
				bot(BIRD, 'Bird', { agentId: 'claude-code', approvalMode: 'ask' }),
				bot(OWL, 'Owl'),
				bot(FINCH, 'Finch'),
			],
			botsLoaded: true,
			messages: { [BIRD]: rows },
		}),
		{ width: 960, height: 820 },
	);
	try {
		const repliers = async (text) =>
			page
				.locator('.bots-msg')
				.filter({ hasText: text })
				.locator('[data-terminay-bot-thread-replier]')
				.evaluateAll((els) =>
					els.map((el) => el.getAttribute('data-terminay-bot-thread-replier')),
				);
		await page.locator('[data-terminay-bot-thread-replies]').nth(4).waitFor();
		assert.deepEqual(await repliers('Same bot'), [BIRD]);
		assert.deepEqual(await repliers('Different bot'), [OWL]);
		assert.deepEqual(await repliers('Both'), [BIRD, OWL]);
		assert.deepEqual(await repliers('Three bots:'), [BIRD, FINCH, OWL]);
		const mixed = page.locator('.bots-msg').filter({ hasText: 'and you' });
		assert.deepEqual(await repliers('and you'), [OWL, FINCH, BIRD]);
		assert.equal(await mixed.locator('.bots-replies__you').count(), 1);
		// Other bots are drawn by their own profile once the bot list loads.
		await mixed
			.locator(`[data-terminay-bot-thread-replier="${OWL}"][title="Owl"]`)
			.waitFor();
		await shot(page, 'thread-reply-bar-repliers');
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Thread panel
test('a thread loads older replies by scrolling, keeps the reply being read, and follows at the bottom', async () => {
	const rows = [
		{
			author: 'user',
			text: 'Thread root',
			thread: {
				replyCount: 40,
				lastReplyAt: 0,
				lastReplySequence: 41,
				lastBotReplySequence: 41,
				authors: ['bot', 'user'],
			},
		},
		...Array.from({ length: 40 }, (_, i) => ({
			threadId: 'm1',
			author: i % 2 ? 'bot' : 'user',
			text: `Reply ${i}`,
		})),
	];
	const page = await open(TAB({ messages: { [BIRD]: rows } }));
	const body = '.bots-thread__body';
	try {
		await page.locator('[data-terminay-bot-thread-replies="40"]').click();
		await page.locator(body).getByText('Reply 39', { exact: true }).waitFor();
		assert.equal(await shownMessages(page, body), 26);
		assert.equal(
			await page.getByRole('button', { name: /load older/i }).count(),
			0,
		);
		await page.evaluate(() => {
			window.__older.delayMs = 400;
		});
		await wheelUp(page, body);
		await page
			.locator(`${body} [data-terminay-bot-history="loading"]`)
			.waitFor();
		const anchor = await firstVisible(page, body);
		await page.locator(body).getByText('Reply 0', { exact: true }).waitFor();
		assert.ok(
			Math.abs((await offsetOf(page, anchor.key, body)) - anchor.offset) < 2,
		);
		assert.equal((await olderCalls(page, 'm1')).length, 1);
		// Older replies sit between the divider and the replies already loaded.
		const order = await page
			.locator(body)
			.evaluate((el) =>
				[...el.querySelectorAll('.bots-thread__divider, .bots-msg')].map(
					(n) => n.textContent,
				),
			);
		const divider = order.findIndex((t) => /40 replies/.test(t));
		const first = order.findIndex((t) => /Reply 0(?!\d)/.test(t));
		const later = order.findIndex((t) => /Reply 30(?!\d)/.test(t));
		assert.ok(divider >= 0 && divider < first && first < later, `${order}`);
		// A reply arriving while the reader is up in the thread leaves them there.
		const reading = await firstVisible(page, body);
		const scrolled = await page.locator(body).evaluate((el) => el.scrollTop);
		await page.evaluate(
			(id) => window.__botPosts(id, 'A reply while reading', 'm1'),
			BIRD,
		);
		await page
			.locator(body)
			.getByText('A reply while reading', { exact: true })
			.waitFor();
		assert.equal(
			await page.locator(body).evaluate((el) => el.scrollTop),
			scrolled,
		);
		assert.ok(
			Math.abs((await offsetOf(page, reading.key, body)) - reading.offset) < 2,
		);
		// Back at the bottom, a new reply is followed.
		await page
			.locator(body)
			.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
		await page.locator('[data-terminay-bot-thread] textarea').fill('One more');
		await page.locator('[data-terminay-bot-thread] textarea').press('Enter');
		await page.locator(body).getByText('One more', { exact: true }).waitFor();
		await page.waitForFunction((s) => {
			const el = document.querySelector(s);
			return el.scrollHeight - el.scrollTop - el.clientHeight < 2;
		}, body);
	} finally {
		await page.close();
	}
});

const composerLines = (count) =>
	Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
const composerHeight = (composer) =>
	composer.evaluate((el) => el.getBoundingClientRect().height);

// These are browser component tests, not the Electron E2E suite.
// @covers terminay-bots: Bot chat composers fold until focused
test('an empty composer folds to one line until focused, then stays at three lines with a wrapped placeholder and a tiny viewport', async () => {
	const page = await open(TAB({ bots: [bot(BIRD, 'W'.repeat(40))] }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.waitFor();
		await page.locator('[data-terminay-bot-composer-form]').evaluate((el) => {
			el.style.width = '200px';
		});
		// Folded: one line, its controls hidden and out of the Tab order.
		await page.waitForFunction(() => {
			const el = document.querySelector('[data-terminay-bot-composer]');
			return (
				Math.abs(
					el.getBoundingClientRect().height -
						Number.parseFloat(getComputedStyle(el).lineHeight),
				) < 1
			);
		});
		assert.equal(
			await page
				.locator('[data-terminay-bot-composer-form]')
				.getAttribute('data-folded'),
			'true',
		);
		assert.equal(
			await page.locator('[data-terminay-bot-send]').isVisible(),
			false,
		);
		await composer.click();
		assert.equal(
			await page
				.locator('[data-terminay-bot-composer-form]')
				.getAttribute('data-folded'),
			'false',
		);
		await page.waitForFunction(() => {
			const el = document.querySelector('[data-terminay-bot-composer]');
			return (
				Math.abs(
					el.getBoundingClientRect().height -
						3 * Number.parseFloat(getComputedStyle(el).lineHeight),
				) < 1
			);
		});
		assert.equal(
			await composer.evaluate((el) => getComputedStyle(el).overflowY),
			'hidden',
		);
		await composer.fill(composerLines(6));
		assert.ok((await composerHeight(composer)) > 5 * 19.5);
		await composer.fill('');
		assert.ok(Math.abs((await composerHeight(composer)) - 3 * 19.5) < 1);
		await page.setViewportSize({ width: 1280, height: 100 });
		await composer.fill(composerLines(40));
		assert.ok(Math.abs((await composerHeight(composer)) - 3 * 19.5) < 1);
	} finally {
		await page.close();
	}
});

// #1091: pressing a control in Chat while the composer is open blurs it, and
// the composer folds. The fold must wait for the press to end, or the
// transcript moves under the pointer and the click lands somewhere else.
// @covers terminay-bots: A press beside an open bot chat composer clicks what it started on
test('pressing a reply bar while the composer is open opens the thread, though the composer folds', async () => {
	const rows = HISTORY(30, (i) =>
		i === 29
			? {
					author: 'user',
					text: 'Root with replies',
					thread: {
						replyCount: 30,
						lastReplyAt: 0,
						lastReplySequence: 60,
						lastBotReplySequence: 60,
						authors: ['bot'],
					},
				}
			: {},
	).concat(
		// Enough replies that the thread panel scrolls and keeps to its bottom.
		Array.from({ length: 30 }, (_, i) => ({
			threadId: 'm30',
			author: 'bot',
			text: `Thread reply ${i}`,
		})),
	);
	const page = await open(TAB({ messages: { [BIRD]: rows } }));
	try {
		const form = page.locator('[data-terminay-bot-composer-form]');
		const bar = page.locator('[data-terminay-bot-thread-replies="30"]');
		await bar.waitFor();
		await page.locator('[data-terminay-bot-composer]').click();
		assert.equal(await form.getAttribute('data-folded'), 'false');
		// Let the transcript settle at the bottom with the composer open.
		await page.waitForTimeout(300);
		await shot(page, 'composer-open-before-press');
		const box = await bar.boundingBox();
		assert.ok(box);
		// A real press: down, held a moment as a hand holds it, then up.
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await page.waitForTimeout(120);
		const held = await bar.boundingBox();
		await shot(page, 'reply-bar-held');
		await page.mouse.up();
		// Nothing moved under the pointer while it was down.
		assert.ok(
			held && Math.abs(held.y - box.y) < 1,
			`reply bar moved from ${box.y} to ${held?.y} while pressed`,
		);
		await page
			.locator('.bots-thread__body')
			.getByText('Thread reply 29', { exact: true })
			.waitFor({ timeout: 3_000 });
		// Once the press has ended, the composer folds as before.
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-composer-form]')
					?.getAttribute('data-folded') === 'true',
		);
		await shot(page, 'composer-folded-thread-open');
		// The thread's own reply box: what sits above it stays put while held.
		const reply = page.locator(
			'[data-terminay-bot-composer-thread] [data-terminay-bot-composer]',
		);
		const replyForm = page.locator(
			'[data-terminay-bot-composer-thread] [data-terminay-bot-composer-form]',
		);
		await reply.click();
		assert.equal(await replyForm.getAttribute('data-folded'), 'false');
		await page.waitForTimeout(300);
		const last = page
			.locator('.bots-thread__body')
			.getByText('Thread reply 29', { exact: true });
		const before = await last.boundingBox();
		assert.ok(before);
		await page.mouse.move(before.x + 4, before.y + before.height / 2);
		await page.mouse.down();
		await page.waitForTimeout(120);
		const during = await last.boundingBox();
		assert.equal(await replyForm.getAttribute('data-folded'), 'false');
		await page.mouse.up();
		assert.ok(
			during && Math.abs(during.y - before.y) < 1,
			`thread reply moved from ${before.y} to ${during?.y} while pressed`,
		);
		await page.waitForFunction(
			() =>
				document
					.querySelector(
						'[data-terminay-bot-composer-thread] [data-terminay-bot-composer-form]',
					)
					?.getAttribute('data-folded') === 'true',
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A press beside an open bot chat composer clicks what it started on
test('a press ends on release, cancel, a buttonless move or the window blur, and Tab folds at once', async () => {
	const page = await open(TAB({ messages: { [BIRD]: HISTORY(30) } }));
	const folded = () =>
		page
			.locator('[data-terminay-bot-composer-form]')
			.getAttribute('data-folded');
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await page.getByText('Historical message 29', { exact: true }).waitFor();
		await composer.click();
		assert.equal(await folded(), 'false');
		// A press on the transcript, held, then taken over by the browser.
		const message = await page
			.getByText('Historical message 20', { exact: true })
			.boundingBox();
		assert.ok(message);
		await page.mouse.move(message.x + 4, message.y + message.height / 2);
		await page.mouse.down();
		await page.waitForTimeout(100);
		assert.equal(await folded(), 'false');
		await page.evaluate(() =>
			window.dispatchEvent(
				new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }),
			),
		);
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-composer-form]')
					?.getAttribute('data-folded') === 'true',
		);
		await page.mouse.up();
		const isFolded = () =>
			page.waitForFunction(
				() =>
					document
						.querySelector('[data-terminay-bot-composer-form]')
						?.getAttribute('data-folded') === 'true',
			);
		const pressElsewhere = async () => {
			await composer.click();
			assert.equal(await folded(), 'false');
			const at = await page
				.getByText('Historical message 20', { exact: true })
				.boundingBox();
			assert.ok(at);
			await page.mouse.move(at.x + 4, at.y + at.height / 2);
			await page.mouse.down();
			await page.waitForTimeout(100);
			assert.equal(await folded(), 'false');
		};
		const fire = (script) => page.evaluate(script);
		// Another pointer's release, a move with the button still held, and an
		// element's own blur do not end the press; the window's blur does.
		await pressElsewhere();
		await fire(() => {
			window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 99 }));
			window.dispatchEvent(
				new PointerEvent('pointermove', { pointerId: 1, buttons: 1 }),
			);
			document.body.dispatchEvent(new FocusEvent('blur'));
		});
		await page.waitForTimeout(100);
		assert.equal(await folded(), 'false');
		await fire(() => window.dispatchEvent(new FocusEvent('blur')));
		await isFolded();
		await page.mouse.up();
		// A release the window never saw shows as a move with nothing held.
		await pressElsewhere();
		await fire(() =>
			window.dispatchEvent(
				new PointerEvent('pointermove', { pointerId: 1, buttons: 0 }),
			),
		);
		await isFolded();
		await page.mouse.up();
		// Keyboard: Shift+Tab out of the open box folds it with no pointer.
		await composer.click();
		assert.equal(await folded(), 'false');
		await composer.press('Shift+Tab');
		await page.waitForFunction(
			() =>
				document
					.querySelector('[data-terminay-bot-composer-form]')
					?.getAttribute('data-folded') === 'true',
		);
		assert.equal(
			await composer.evaluate((el) => document.activeElement === el),
			false,
		);
	} finally {
		await page.close();
	}
});

test('a refused post shows its message as not sent and leaves the composer empty', async () => {
	const page = await open(TAB({ sendRefusal: 'Post refused for testing' }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill(composerLines(6));
		await composer.press('Enter');
		const failed = page.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		await failed.waitFor();
		assert.match(
			await failed.locator('[data-terminay-bot-chat-error]').textContent(),
			/Post refused for testing/,
		);
		assert.equal(await composer.inputValue(), '');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A reconnect keeps bot tabs as they were
test('a reconnect keeps the chat, its open thread, an unsent message and a new memory', async () => {
	const page = await open(
		TAB({
			sendRefusal: 'Post refused for testing',
			messages: {
				[BIRD]: [
					{
						author: 'user',
						text: 'Watch the deploy',
						thread: {
							replyCount: 1,
							lastReplyAt: NOW,
							lastReplySequence: 3,
							lastBotReplySequence: 0,
							authors: ['user'],
							replyBots: [],
						},
					},
					{ author: 'bot', text: 'Watching it.' },
					{ author: 'user', text: 'Tell me when done', threadId: 'm1' },
				],
			},
		}),
	);
	try {
		await page.getByText('Watching it.', { exact: true }).waitFor();
		await page.locator('[data-terminay-bot-thread-replies="1"]').click();
		await page.locator('[data-terminay-bot-thread="m1"]').waitFor();
		const composer = page.locator('[data-terminay-bot-composer]').first();
		await composer.fill('First try');
		await composer.press('Enter');
		const failed = page.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		await failed.waitFor();
		await composer.fill('A draft in progress');

		const thread = page.locator('[data-terminay-bot-thread="m1"]');
		await thread.getByText('Tell me when done', { exact: true }).waitFor();
		// The new connection's reads of the thread's first page wait, so what
		// shows meanwhile is what the reconnect kept.
		await page.evaluate(() => {
			window.__holdThreadList = new Promise((resolve) => {
				window.__releaseThreadList = resolve;
			});
		});
		await page.evaluate(() => window.__harness.reconnect());
		await page.waitForTimeout(300);
		// Straight after the reconnect, before any re-read could answer.
		assert.equal(
			await page.getByText('Watching it.', { exact: true }).count(),
			1,
			'the chat keeps its messages while it re-reads',
		);
		assert.equal(await thread.count(), 1, 'the open thread stays open');
		assert.equal(
			await thread.getByText('Tell me when done', { exact: true }).count(),
			1,
			'the thread keeps its replies',
		);
		assert.equal(
			await thread.getByText('Loading replies', { exact: false }).count(),
			0,
		);
		await page.evaluate(() => {
			window.__holdThreadList = undefined;
			window.__releaseThreadList();
		});
		await page.waitForTimeout(300);
		assert.equal(await thread.count(), 1);
		assert.equal(await failed.count(), 1, 'the unsent message stays');
		assert.equal(await composer.inputValue(), 'A draft in progress');

		// Retrying it goes over the new connection.
		await page.evaluate(() => {
			window.__scenario.sendRefusal = undefined;
		});
		await failed.locator('[data-terminay-bot-outgoing-retry]').click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'server.command' &&
					c.args[1] === 'bots.messages.post' &&
					c.via === 2,
			),
		);
		await failed.waitFor({ state: 'detached' });

		// A new memory being written keeps its text across a reconnect.
		await botMenu(page, 'settings');
		await page.locator('[data-terminay-bot-config-tab="memories"]').click();
		await page.locator('[data-terminay-bot-memory-new]').click();
		await page.locator('[data-terminay-bot-memory-title]').fill('Deploy steps');
		await page.locator('[data-terminay-bot-memory-text]').fill('Run it twice.');
		await page.evaluate(() => window.__harness.reconnect());
		await page.waitForTimeout(300);
		assert.equal(
			await page.locator('[data-terminay-bot-memory-title]').inputValue(),
			'Deploy steps',
		);
		assert.equal(
			await page.locator('[data-terminay-bot-memory-text]').inputValue(),
			'Run it twice.',
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot Chat recovers from failed message event reads
test('chat keeps a message after its read fails and replays its edit on reconnect', async () => {
	const page = await open(TAB({ messages: { [BIRD]: [{}, {}, {}] } }));
	try {
		const original = page.getByText('Message 2', { exact: true });
		await original.waitFor();
		await page.getByText('Message 3', { exact: true }).waitFor();
		const getEvents = () =>
			page.evaluate(() =>
				window.__calls
					.filter(
						(c) =>
							c.op === 'transport.query' &&
							c.args[0] === 'bots.messages.events',
					)
					.map((c) => c.args[1].cursor),
			);
		const beforeEdit = await getEvents();

		await page.evaluate((botId) => {
			window.__failMessageRead = 'm2';
			window.__botEdits(botId, 'm2', { text: 'Edited message 2' });
		}, BIRD);
		await page.waitForFunction(() => window.__failMessageRead === undefined);
		// Let the rejected request settle and React paint before swapping clients.
		await page.evaluate(
			() =>
				new Promise((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(resolve)),
				),
		);
		const visibleAfterFailure = await original.count();

		const beforeReconnect = (await getEvents()).length;
		await page.evaluate(() => window.__harness.reconnect());
		await page.waitForFunction(
			(count) =>
				window.__calls.filter(
					(c) =>
						c.op === 'transport.query' && c.args[0] === 'bots.messages.events',
				).length > count,
			beforeReconnect,
		);
		assert.deepEqual(
			{
				visibleAfterFailure,
				reconnectCursor: (await getEvents())[beforeReconnect],
			},
			{ visibleAfterFailure: 1, reconnectCursor: beforeEdit.at(-1) },
			'the existing message stays visible and reconnect can replay the failed edit',
		);
		await page.getByText('Edited message 2', { exact: true }).waitFor();
		assert.equal(await original.count(), 0);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot Chat recovers from failed message event reads
test('chat replays a new post whose first read failed', async () => {
	const page = await open(TAB({ messages: { [BIRD]: [{}] } }));
	try {
		await page.getByText('Message 1', { exact: true }).waitFor();
		await page.evaluate((botId) => {
			window.__failMessageRead = window.__botPosts(botId, 'A new post');
		}, BIRD);
		const post = page.getByText('A new post', { exact: true });
		await page.getByRole('button', { name: 'Reload messages' }).waitFor();
		assert.equal(await post.count(), 0);
		await page.evaluate(() => window.__harness.reconnect());
		await post.waitFor();
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot Chat recovers from failed message event reads
test('chat retries a failed thread summary read on the next notification', async () => {
	const page = await open(TAB({ messages: { [BIRD]: [{}] } }));
	try {
		const root = page.getByText('Message 1', { exact: true });
		const summary = page.locator('[data-terminay-bot-thread-actions="1"]');
		await root.waitFor();
		await page.evaluate((botId) => {
			window.__failMessageRead = 'm1';
			window.__botActs(botId, 'm1');
		}, BIRD);
		const reload = page.getByRole('button', { name: 'Reload messages' });
		await reload.waitFor();
		assert.equal(await root.count(), 1);
		assert.equal(await summary.count(), 0);

		await page.evaluate(
			(botId) => window.__botPosts(botId, 'Later post'),
			BIRD,
		);
		await summary.waitFor();
		await page.getByText('Later post', { exact: true }).waitFor();
		await reload.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot Chat recovers from failed message event reads
test('chat can reload after a message read fails without reconnecting', async () => {
	const page = await open(TAB({ messages: { [BIRD]: [{}] } }));
	try {
		await page.getByText('Message 1', { exact: true }).waitFor();
		await page.evaluate((botId) => {
			window.__failMessageRead = 'm1';
			window.__botEdits(botId, 'm1', { text: 'Edited message' });
		}, BIRD);
		const reload = page.getByRole('button', { name: 'Reload messages' });
		await reload.click();
		await page.getByText('Edited message', { exact: true }).waitFor();
		await reload.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot Chat recovers from failed message event reads
test('chat drops a confirmed missing message and applies later events', async () => {
	const page = await open(TAB({ messages: { [BIRD]: [{}, {}] } }));
	try {
		const original = page.getByText('Message 2', { exact: true });
		await original.waitFor();
		await page.evaluate((botId) => {
			window.__holdMessageRead = 'm1';
			window.__botEdits(botId, 'm1', { text: 'Held edit' });
		}, BIRD);
		await page.waitForFunction(() => window.__releaseMessageRead !== undefined);
		await page.evaluate((botId) => {
			// Queue the edit and later post in the same event page.
			window.__botEdits(botId, 'm2', { text: 'Edited before deletion' });
			window.__deleteElsewhere(botId, 'm2', false);
			window.__botPosts(botId, 'Posted after deletion');
			window.__releaseMessageRead();
		}, BIRD);
		await page.getByText('Posted after deletion', { exact: true }).waitFor();
		assert.equal(await original.count(), 0);
	} finally {
		await page.close();
	}
});

for (const outcome of ['resolves', 'rejects']) {
	// @covers terminay-bots: Bot Chat recovers from failed message event reads
	test(`chat keeps its reconnect progress when an old message read ${outcome} late`, async () => {
		const page = await open(TAB({ messages: { [BIRD]: [{}] } }));
		try {
			await page.getByText('Message 1', { exact: true }).waitFor();
			await page.evaluate((botId) => {
				window.__holdMessageRead = 'm1';
				window.__botEdits(botId, 'm1', { text: 'Old connection edit' });
			}, BIRD);
			await page.waitForFunction(
				() => window.__releaseMessageRead !== undefined,
			);
			await page.evaluate((botId) => {
				window.__botEdits(botId, 'm1', { text: 'New connection edit' });
				window.__harness.reconnect();
			}, BIRD);
			const updated = page.getByText('New connection edit', { exact: true });
			await updated.waitFor();

			await page.evaluate(
				({ botId, fail }) => {
					window.__releaseMessageRead(fail);
					// Issue the next notification after the old read has settled.
					return new Promise((resolve) =>
						setTimeout(() => resolve(window.__botPosts(botId, 'Next post')), 0),
					);
				},
				{ botId: BIRD, fail: outcome === 'rejects' },
			);
			await page.getByText('Next post', { exact: true }).waitFor();
			const queries = await calls(page, 'transport.query');
			const events = queries.filter(
				(c) => c.args[0] === 'bots.messages.events',
			);
			assert.equal(events.at(-1).args[1].cursor, '2');
			assert.equal(await updated.count(), 1);
			assert.equal(
				await page.getByRole('button', { name: 'Reload messages' }).count(),
				0,
			);
		} finally {
			await page.close();
		}
	});
}

test('composing Enter preserves the grown composer and sends nothing', async () => {
	const page = await open(TAB());
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill(composerLines(6));
		const height = await composerHeight(composer);
		await composer.dispatchEvent('keydown', {
			key: 'Enter',
			code: 'Enter',
			isComposing: true,
			bubbles: true,
		});
		// Some input methods report the composition only by its key code.
		assert.equal(await imeKey(composer, 'Enter', { keyCode: 229 }), false);
		assert.equal(await composer.inputValue(), composerLines(6));
		assert.equal(await composerHeight(composer), height);
		assert.equal(
			(await calls(page, 'transport.command')).filter(
				(c) => c.args[0] === 'bots.messages.post',
			).length,
			0,
		);
	} finally {
		await page.close();
	}
});

test('composer keeps the caret visible while editing past its height cap', async () => {
	const page = await open(TAB());
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill(composerLines(40));
		await composer.press('ControlOrMeta+End');
		await composer.press('End');
		await composer.press('x');
		const position = await composer.evaluate((el) => ({
			top: el.scrollTop,
			height: el.clientHeight,
			full: el.scrollHeight,
		}));
		assert.ok(
			position.top + position.height >= position.full - 1,
			`caret scrolled out of view: ${JSON.stringify(position)}`,
		);
	} finally {
		await page.close();
	}
});

test('a pending post preserves text typed for the next message', async () => {
	const page = await open(TAB({ postDelayMs: 400 }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('First message');
		await page.locator('[data-terminay-bot-send]').click();
		await composer.fill(composerLines(7));
		const height = await composerHeight(composer);
		assert.equal(await composer.inputValue(), composerLines(7));
		await page.getByText('First message', { exact: true }).waitFor();
		assert.equal(await composerHeight(composer), height);
		assert.ok(height > 6 * 19.5);
	} finally {
		await page.close();
	}
});

/** The texts of every post the fake server was asked for, in order. */
const postedTexts = async (page) =>
	(await calls(page, 'transport.command'))
		.filter((c) => c.args[0] === 'bots.messages.post')
		.map((c) => c.args[1].text);
/** Each held post's key, in order. */
const postedKeys = async (page) =>
	(await calls(page, 'transport.command'))
		.filter((c) => c.args[0] === 'bots.messages.post')
		.map((c) => c.args[1].key);
const heldPosts = (page, count) =>
	page.waitForFunction((n) => window.__heldPosts.length === n, count);
const postCount = (page, count) =>
	page.waitForFunction(
		(n) =>
			window.__calls.filter(
				(c) =>
					c.op === 'transport.command' && c.args[0] === 'bots.messages.post',
			).length === n,
		count,
	);
const releasePost = (page, fail) =>
	page.evaluate((reason) => window.__releasePost(reason), fail);
/** Waits briefly for the composer to read `text`; a test fails rather than
 * hangs when it never does. */
const composerReads = (page, text, timeout = 1500) =>
	page.waitForFunction(
		(want) =>
			document.querySelector('[data-terminay-bot-composer]')?.value === want,
		text,
		{ timeout },
	);
/** Messages in the log whose text is exactly `text`, sent or still going. */
const shownTimes = (page, text) =>
	page.locator('.bots-msgs').getByText(text, { exact: true }).count();

// @covers bot-message-log: Messages send at once
test('Enter clears the composer at once, before the post is answered', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.click();
		await page.keyboard.type('first');
		await page.keyboard.press('Enter');
		await heldPosts(page, 1);
		await composerReads(page, '');
	} finally {
		await page.close();
	}
});

test('text typed while a post is answered is sent on its own, never with the earlier message', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.click();
		await page.keyboard.type('first');
		await page.keyboard.press('Enter');
		await heldPosts(page, 1);
		await page.keyboard.type('second');
		await releasePost(page);
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('first', { exact: true })
			.waitFor();
		await page.keyboard.press('Enter');
		await postCount(page, 2);
		assert.deepEqual(await postedTexts(page), ['first', 'second']);
		assert.equal(await composer.inputValue(), '');
	} finally {
		await page.close();
	}
});

test('Enter pressed again while a post is answered sends the new text next, in order', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.click();
		await page.keyboard.type('first');
		await page.keyboard.press('Enter');
		await heldPosts(page, 1);
		await page.keyboard.type('second');
		await page.keyboard.press('Enter');
		await composerReads(page, '');
		await releasePost(page);
		await heldPosts(page, 1);
		await releasePost(page);
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('second', { exact: true })
			.waitFor({ timeout: 3000 });
		assert.deepEqual(await postedTexts(page), ['first', 'second']);
		assert.equal(await shownTimes(page, 'first'), 1);
		assert.equal(await shownTimes(page, 'second'), 1);
	} finally {
		await page.close();
	}
});

test('a message shows in the log as sending until its post is answered, then once as sent', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		await outgoing
			.getByText('first', { exact: true })
			.waitFor({ timeout: 3000 });
		assert.equal(await outgoing.getAttribute('data-state'), 'sending');
		assert.match(await outgoing.textContent(), /Sending…/);
		await shot(page, 'chat-message-sending');
		await releasePost(page);
		await outgoing.waitFor({ state: 'detached' });
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('first', { exact: true })
			.waitFor();
		assert.equal(await shownTimes(page, 'first'), 1);
		await shot(page, 'chat-message-sent');
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: A sent message shows once
test('a message the server stores before it answers shows once', async () => {
	const page = await open(TAB({ holdPosts: 'stored' }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		// The stored copy is announced while the post is still unanswered.
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('first', { exact: true })
			.waitFor({ timeout: 3000 });
		await page.waitForTimeout(200);
		assert.equal(await page.locator('[data-terminay-bot-outgoing]').count(), 0);
		assert.equal(await shownTimes(page, 'first'), 1);
		await releasePost(page);
		await page.waitForTimeout(200);
		assert.equal(await shownTimes(page, 'first'), 1);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: A message that fails to send stays in the log
test('a post that fails shows the message as failed with Retry, which sends it again under the same key', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await page.keyboard.type('later');
		await releasePost(page, 'The server could not be reached');
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
		assert.match(
			await outgoing.textContent(),
			/The server could not be reached/,
		);
		// What was typed since stays the user's; the failed text is not put back.
		assert.equal(await composer.inputValue(), 'later');
		await shot(page, 'chat-message-failed');
		await outgoing.getByRole('button', { name: 'Retry' }).click();
		await heldPosts(page, 1);
		assert.equal(await outgoing.getAttribute('data-state'), 'sending');
		await releasePost(page);
		await outgoing.waitFor({ state: 'detached' });
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('first', { exact: true })
			.waitFor();
		const keys = await postedKeys(page);
		assert.equal(keys.length, 2);
		assert.equal(keys[0], keys[1]);
		assert.equal(await shownTimes(page, 'first'), 1);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: A message that fails to send stays in the log
test('Discard takes a failed message away without sending it', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await releasePost(page, 'Post refused for testing');
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
		await outgoing.getByRole('button', { name: 'Discard' }).click();
		await outgoing.waitFor({ state: 'detached' });
		assert.deepEqual(await postedTexts(page), ['first']);
	} finally {
		await page.close();
	}
});

test('a thread reply typed while the last reply is answered is sent on its own', async () => {
	const page = await open(
		TAB({
			holdPosts: true,
			messages: { [BIRD]: [{ id: 'root', author: 'bot', text: 'Root' }] },
		}),
	);
	try {
		await page
			.locator('.bots-msgs [data-terminay-bot-row="root"]')
			.getByText('Root', { exact: true })
			.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Reply in thread' }).click();
		const reply = page.locator(
			'[data-terminay-bot-composer-thread="root"] [data-terminay-bot-composer]',
		);
		await reply.click();
		await page.keyboard.type('one');
		await page.keyboard.press('Enter');
		await heldPosts(page, 1);
		await page.keyboard.type('two');
		await releasePost(page);
		await page
			.locator('.bots-thread [data-terminay-bot-row]')
			.getByText('one', { exact: true })
			.waitFor({ timeout: 3000 });
		await page.keyboard.press('Enter');
		await postCount(page, 2);
		assert.deepEqual(await postedTexts(page), ['one', 'two']);
	} finally {
		await page.close();
	}
});

test('a failed post does not hold up the message sent after it', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await composer.fill('second');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await releasePost(page, 'The server could not be reached');
		await heldPosts(page, 1);
		await releasePost(page);
		await page
			.locator('.bots-msgs [data-terminay-bot-row]')
			.getByText('second', { exact: true })
			.waitFor({ timeout: 3000 });
		const failed = page.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		assert.equal(await failed.count(), 1);
		assert.match(await failed.textContent(), /first/);
		assert.deepEqual(await postedTexts(page), ['first', 'second']);
	} finally {
		await page.close();
	}
});

test('Retry waits behind a message already waiting', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await releasePost(page, 'Unreachable');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
		await composer.fill('second');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await page.locator('[data-terminay-bot-outgoing-retry]').click();
		await releasePost(page);
		await heldPosts(page, 1);
		await releasePost(page);
		await postCount(page, 3);
		assert.deepEqual(await postedTexts(page), ['first', 'second', 'first']);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test('Retry of a message with an image reuses its upload', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		await addImages(page, [
			{ name: 'small.png', small: true, width: 40, height: 20 },
		]);
		await page
			.locator('[data-terminay-bot-pending-images] img')
			.waitFor({ timeout: 3000 });
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.press('Enter');
		await heldPosts(page, 1);
		// The files went with the message: the composer holds none.
		assert.equal(
			await page.locator('[data-terminay-bot-pending-images]').count(),
			0,
		);
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		await outgoing.locator('img[alt="small.png"]').waitFor();
		// It is already the size it has once stored.
		await page.waitForFunction(
			() =>
				document.querySelector('[data-terminay-bot-outgoing] img')?.style
					.visibility === '',
		);
		const { width, height } = await outgoing
			.locator('img[alt="small.png"]')
			.boundingBox();
		assert.deepEqual([width, height], [100, 50]);
		await shot(page, 'chat-image-sending');
		await releasePost(page, 'Unreachable');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
		await page.locator('[data-terminay-bot-outgoing-retry]').click();
		await heldPosts(page, 1);
		await releasePost(page);
		await outgoing.waitFor({ state: 'detached' });
		assert.equal((await uploads(page)).length, 1);
		const posts = (await calls(page, 'transport.command')).filter(
			(c) => c.args[0] === 'bots.messages.post',
		);
		assert.equal(posts.length, 2);
		assert.deepEqual(posts[0].args[1].uploads, posts[1].args[1].uploads);
	} finally {
		await page.close();
	}
});

test('a refused post that names sign-in offers Open Sign-in on the message', async () => {
	const page = await open(
		TAB({
			sendRefusal:
				'This bot is not signed in. Choose how it signs in under Configure › Agent › Sign-in.',
		}),
	);
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('hello');
		await composer.press('Enter');
		const failed = page.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		await failed.waitFor();
		await failed.locator('[data-terminay-bot-open-signin]').click();
		await page.locator('[data-terminay-bot-panel="agent"]').waitFor();
	} finally {
		await page.close();
	}
});

test('a failed thread reply waits in its thread until the panel reopens', async () => {
	const page = await open(
		TAB({
			holdPosts: true,
			messages: { [BIRD]: [{ id: 'root', author: 'bot', text: 'Root' }] },
		}),
	);
	try {
		const rootText = page
			.locator('.bots-msgs [data-terminay-bot-row="root"]')
			.getByText('Root', { exact: true });
		await rootText.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Reply in thread' }).click();
		const reply = page.locator(
			'[data-terminay-bot-composer-thread="root"] [data-terminay-bot-composer]',
		);
		await reply.fill('one');
		await reply.press('Enter');
		await heldPosts(page, 1);
		await page.locator('[data-terminay-bot-thread-close]').click();
		await releasePost(page, 'Unreachable');
		// Not in the main stream.
		await page.waitForTimeout(200);
		assert.equal(
			await page.locator('.bots-msgs [data-terminay-bot-outgoing]').count(),
			0,
		);
		await rootText.click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Reply in thread' }).click();
		await page
			.locator('.bots-thread [data-terminay-bot-outgoing][data-state="failed"]')
			.getByText('one', { exact: true })
			.waitFor({ timeout: 3000 });
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Unsent messages follow the log
test('clearing the chat discards a message that was not sent', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await releasePost(page, 'Unreachable');
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
		await botMenu(page, 'clear');
		await page
			.getByRole('alertdialog', { name: 'Clear chat history?' })
			.getByRole('button', { name: 'Clear chat' })
			.click();
		await outgoing.waitFor({ state: 'detached' });
		assert.deepEqual(await postedTexts(page), ['first']);
	} finally {
		await page.close();
	}
});

test('a failed message is still there after Configure and back', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('keep me');
		await composer.press('Enter');
		await heldPosts(page, 1);
		await releasePost(page, 'Unreachable');
		const failed = page.locator(
			'[data-terminay-bot-outgoing][data-state="failed"]',
		);
		await failed.waitFor({ timeout: 3000 });
		await botMenu(page, 'settings');
		await failed.waitFor({ state: 'detached' });
		await botMenu(page, 'chat');
		await failed.waitFor({ timeout: 3000 });
		assert.match(await failed.innerText(), /keep me/);
		await failed.locator('[data-terminay-bot-outgoing-retry]').click();
		await heldPosts(page, 1);
		await releasePost(page);
		await failed.waitFor({ state: 'detached' });
		// The first try and the retry, under one key.
		assert.deepEqual(await postedTexts(page), ['keep me', 'keep me']);
		const [first, again] = await postedKeys(page);
		assert.equal(first, again);
	} finally {
		await page.close();
	}
});

test('a message sent right after Clear chat is kept', async () => {
	const page = await open(TAB({ holdPosts: true }));
	try {
		await botMenu(page, 'clear');
		await page
			.getByRole('alertdialog', { name: 'Clear chat history?' })
			.getByRole('button', { name: 'Clear chat' })
			.click();
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('after clear');
		await composer.press('Enter');
		await heldPosts(page, 1);
		// The cleared event arrives while the new message is being sent.
		await page.waitForTimeout(300);
		const outgoing = page.locator('[data-terminay-bot-outgoing]');
		assert.equal(await outgoing.count(), 1);
		await releasePost(page, 'Unreachable');
		await page
			.locator('[data-terminay-bot-outgoing][data-state="failed"]')
			.waitFor({ timeout: 3000 });
	} finally {
		await page.close();
	}
});

const imageHistory = () => [
	...Array.from({ length: 20 }, (_, i) => ({
		kind: 'user',
		text: `Earlier request ${i}`,
	})),
	{
		sessionUpdate: 'agent_message_chunk',
		content: { type: 'text', text: '![Delayed screenshot](/tmp/late.png)' },
	},
];
const atChatBottom = (page) =>
	page.waitForFunction(() => {
		const el = document.querySelector('.bots-msgs');
		const image = el?.querySelector('img');
		return (
			image?.naturalHeight === 1200 &&
			el.scrollHeight - el.clientHeight - el.scrollTop <= 1
		);
	});
test('Chat opens at the bottom without animation and follows delayed image layout on re-entry', async () => {
	const page = await open(
		TAB({
			imageDelayMs: 350,
			imageSize: { width: 800, height: 1200 },
			transcripts: { s1: imageHistory() },
		}),
	);
	try {
		await atChatBottom(page);
		assert.equal(
			await page
				.locator('.bots-msgs')
				.evaluate((el) => getComputedStyle(el).scrollBehavior),
			'auto',
		);
		await page.locator('.bots-msgs').evaluate((el) => (el.scrollTop = 0));
		await botMenu(page, 'settings');
		await botMenu(page, 'chat');
		await atChatBottom(page);
		// Returning from a hidden Home tab also starts at the latest message.
		await page.locator('.bots-msgs').evaluate((el) => (el.scrollTop = 0));
		await page.evaluate(() => window.__harness.setVisible(false));
		await page.evaluate(() => window.__harness.setVisible(true));
		await atChatBottom(page);
	} finally {
		await page.close();
	}
});
test('a delayed image does not pull readers away from older messages', async () => {
	const page = await open(
		TAB({
			imageDelayMs: 700,
			imageSize: { width: 800, height: 1200 },
			transcripts: { s1: imageHistory() },
		}),
	);
	try {
		await page.getByText('Earlier request 19', { exact: true }).waitFor();
		await page.locator('.bots-msgs').hover();
		await page.mouse.wheel(0, -10000);
		await page.waitForFunction(
			() => document.querySelector('.bots-msgs').scrollTop === 0,
		);
		await page.waitForFunction(
			() =>
				document.querySelector('.bots-inline-image')?.naturalHeight === 1200,
		);
		await page.waitForFunction(
			() => document.querySelector('.bots-msgs').scrollTop === 0,
		);
		assert.equal(
			await page.locator('.bots-msgs').evaluate((el) => el.scrollTop),
			0,
		);
	} finally {
		await page.close();
	}
});

test('layout scroll events before a delayed screenshot do not disable bottom following', async () => {
	const page = await open(
		TAB({
			imageDelayMs: 700,
			imageSize: { width: 1440, height: 900 },
			transcripts: { s1: imageHistory() },
		}),
	);
	try {
		await page.getByText('Earlier request 19', { exact: true }).waitFor();
		await page.locator('.bots-msgs').evaluate((el) => {
			el.scrollTop = 0;
			el.dispatchEvent(new Event('scroll'));
		});
		await page.waitForFunction(() => {
			const el = document.querySelector('.bots-msgs');
			return (
				el.querySelector('img')?.naturalWidth === 1440 &&
				el.scrollHeight - el.clientHeight - el.scrollTop <= 1
			);
		});
		await page
			.getByRole('heading', { name: 'Recent sessions', exact: true })
			.waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Inline transcript images are bounded by their transcript
test('a container image in Markdown is bounded by 40% of its transcript and keeps its shape', async () => {
	for (const [name, width, height] of [
		['large', 1600, 2400],
		['tall', 300, 1800],
		['wide', 2400, 300],
		['small', 120, 80],
	]) {
		const page = await open(
			TAB({
				imageSize: { width, height },
				transcripts: { s1: imageHistory() },
			}),
		);
		const measure = (within) =>
			page.locator(`${within}.bots-inline-image`).evaluate((image) => {
				const area = image.closest('.bots-msgs, .bots-thread__body');
				const style = getComputedStyle(area);
				const box = image.getBoundingClientRect();
				return {
					width: box.width,
					height: box.height,
					room: image.parentElement.clientWidth,
					limit:
						(area.clientHeight -
							Number.parseFloat(style.paddingTop) -
							Number.parseFloat(style.paddingBottom)) *
						0.4,
				};
			});
		const bounded = async (when, within = '.bots-msgs ') => {
			const shown = await measure(within);
			assert.ok(shown.height <= shown.limit + 1, `${name} height ${when}`);
			assert.ok(shown.width <= shown.room + 1, `${name} width ${when}`);
			assert.ok(
				Math.abs(shown.width / shown.height / (width / height) - 1) < 0.02,
				`${name} shape ${when}`,
			);
			return shown;
		};
		try {
			await page.locator('.bots-inline-image').waitFor();
			const first = await bounded('at first');
			if (name === 'small') assert.equal(first.width, 120);
			if (name === 'tall') assert.ok(first.height > first.limit - 2);
			if (name === 'wide') assert.ok(first.width > first.room - 2);
			const viewport = page.viewportSize();
			await page.setViewportSize({ ...viewport, height: 500 });
			const short = await bounded('in a short window');
			if (name === 'tall') assert.ok(short.height < first.height);
			await page.setViewportSize(viewport);
			await page
				.locator('[data-terminay-bot-composer]')
				.fill(Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n'));
			const drafted = await bounded('above a long draft');
			if (name === 'tall') assert.ok(drafted.height < first.height);
			await page.locator('[data-terminay-bot-composer]').fill('');
			const row = page
				.locator('.bots-msgs [data-terminay-bot-row]')
				.filter({ has: page.locator('.bots-inline-image') });
			await row.hover();
			await row.locator('[data-terminay-bot-reply-in-thread]').click();
			await page.locator('.bots-thread__body .bots-inline-image').waitFor();
			await bounded('in a thread', '.bots-thread__body ');
		} finally {
			await page.close();
		}
	}
});

for (const reason of ['not-running', 'engine-changed'])
	// @covers bot-engine-recovery: Individual bot views expose recovery
	test(`individual bot shows actionable ${reason} recovery across Chat and Configure`, async () => {
		const engine = {
			engine: 'podman',
			available: false,
			reason,
			detail: '',
			pinned: { kind: 'podman', address: 'unix:///tmp/podman.sock' },
			candidates: [
				{
					kind: 'podman',
					address: 'unix:///tmp/podman.sock',
					available: reason === 'engine-changed',
					reason: null,
				},
			],
			runningContainers: 0,
			botContainers: 0,
			image: {
				state: 'missing',
				fingerprint: null,
				builtAt: null,
				error: null,
			},
		};
		const page = await open(TAB({ engine }));
		try {
			const recovery = page.locator('[data-terminay-bot-recovery]');
			await recovery
				.locator(`[data-terminay-bots-engine-reason="${reason}"]`)
				.waitFor();
			assert.match(
				await recovery.innerText(),
				reason === 'not-running' ? /Start it/ : /Use this engine/,
			);
			await recovery.getByRole('button', { name: 'Check again' }).click();
			await botMenu(page, 'settings');
			for (const tab of ['environment', 'sessions']) {
				await page.locator(`[data-terminay-bot-config-tab="${tab}"]`).click();
				assert.equal(await recovery.isVisible(), true);
			}
			if (reason === 'engine-changed') {
				await recovery.getByRole('button', { name: 'Use this engine' }).click();
				assert.equal(
					(await calls(page, 'transport.command')).filter(
						(c) => c.args[0] === 'bots.engine.use',
					).length,
					0,
				);
				await page
					.getByRole('alertdialog', { name: 'Switch to Podman?' })
					.getByRole('button', { name: 'Switch', exact: true })
					.click();
				assert.equal(
					(await calls(page, 'transport.command')).filter(
						(c) => c.args[0] === 'bots.engine.use',
					).length,
					1,
				);
			}
		} finally {
			await page.close();
		}
	});

test('bot summary refresh source uses the cheap state API and no overview measurements', async () => {
	const source = await readFile('src/workspace/bots/useServerBots.ts', 'utf8');
	assert.ok(source.includes('environment.state(botId)'));
	assert.ok(!source.includes('environment.overview('));
});

// @covers bot-triggers: Trigger table and editor sheet
test('generic source editor groups fields, preserves a narrow draft, and tests without starting AI', async () => {
	const page = await configure('triggers');
	try {
		await page.setViewportSize({ width: 760, height: 900 });
		await page.locator('[data-terminay-bot-trigger-new]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		// Escape closes the open list of sources, not the editor under it.
		const source = editor.getByRole('combobox', {
			name: 'Source',
			exact: true,
		});
		await source.click();
		await page.getByRole('option', { name: /Command result/ }).waitFor();
		await page.keyboard.press('Escape');
		await page
			.getByRole('option', { name: /Command result/ })
			.waitFor({ state: 'detached' });
		assert.equal(await editor.isVisible(), true);
		await editor.getByLabel('Name', { exact: true }).fill('Incoming items');
		await pick(editor, 'Source', 'command');
		await editor.getByLabel('Command / shell script').fill('list --json');
		await editor.getByLabel('Check every', { exact: true }).fill('1');
		await pick(editor, 'Unit', 'minutes');
		await pick(editor, 'Fire when', 'items');
		await editor
			.getByLabel('Prompt', { exact: true })
			.fill('Inspect risks in this item.');
		assert.equal(
			await picked(editor, 'If Terminay Server was offline'),
			'once',
		);
		assert.equal(await picked(editor, 'First successful check'), 'process');
		await editor.getByRole('button', { name: 'Close editor' }).click();
		await page.locator('[data-terminay-bot-trigger-new]').click();
		assert.equal(
			await editor.getByLabel('Command / shell script').inputValue(),
			'list --json',
		);
		await editor
			.getByRole('button', { name: 'Test source', exact: true })
			.click();
		await page.getByText('1 event would fire', { exact: true }).waitFor();
		assert.equal((await calls(page, 'send')).length, 0);
		await shot(page, 'command-source');
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		const created = (await calls(page, 'createTrigger'))[0].args[1];
		assert.equal(created.condition.kind, 'command');
		assert.equal(created.condition.intervalMs, 60000);
		assert.equal(created.condition.match.identity, '/id');
		assert.equal(created.recovery, 'once');
	} finally {
		await page.close();
	}
});

const blockerFor = (id) => ({
	id: id.padEnd(24, '0'),
	reason: 'The support portal refused the login.',
	action: 'Add the support portal password to the bot’s secrets',
	sessionId: 's'.repeat(24),
	at: NOW - 600_000,
	notice: 'posted',
});
const waitingTrigger = (id, patch = {}) => ({
	id,
	botId: BIRD,
	name: id === 'tr2' ? 'Support tickets' : 'Weekly report',
	enabled: true,
	prompt: 'Check new tickets',
	condition: { kind: 'every', intervalMs: 3_600_000, anchor: 0 },
	evaluatedThrough: 0,
	missedCount: 0,
	missedLatest: null,
	blocker: blockerFor(id),
	...patch,
});

test('a narrow Triggers page shows quiet closed cards that open one at a time', async () => {
	const LONG_NAME = `watch-${'unbroken'.repeat(12)}`;
	const page = await configure('triggers', {
		extraTriggers: [
			waitingTrigger('tr2'),
			{
				id: 'tr4',
				botId: BIRD,
				name: 'Terminay new issue check',
				enabled: true,
				prompt: 'Check issues',
				condition: { kind: 'every', intervalMs: 14_400_000, anchor: 0 },
				evaluatedThrough: 0,
				missedCount: 2,
				missedLatest: 1,
			},
			{
				id: 'tr5',
				botId: BIRD,
				name: LONG_NAME,
				enabled: true,
				prompt: 'Check output',
				condition: { kind: 'every', intervalMs: 900_000, anchor: 0 },
				evaluatedThrough: 0,
				missedCount: 0,
				missedLatest: null,
				health: {
					state: 'waiting',
					lastAttempt: NOW - 180_000,
					error: `The source could not be read: ${'/var/lib/x'.repeat(12)}`,
				},
			},
		],
		extraFirings: [
			{
				id: 'f4',
				botId: BIRD,
				triggerId: 'tr4',
				firedAt: NOW - 7_200_000,
				outcome: 'skipped',
				reason:
					"gate: no eligible open issues that aren't already being worked on ".repeat(
						6,
					),
			},
			{
				id: 'f5',
				botId: BIRD,
				triggerId: 'tr5',
				firedAt: NOW - 180_000,
				outcome: 'completed',
			},
		],
		extraUpcoming: [
			{ triggerId: 'tr4', triggerName: 'New issue check', at: NOW + 4_000_000 },
			{ triggerId: 'tr5', triggerName: LONG_NAME, at: NOW + 5_000_000 },
		],
	});
	try {
		const list = page.locator('[data-terminay-bot-trigger-list]');
		const card = (id) => page.locator(`[data-terminay-bot-trigger="${id}"]`);
		await card('tr5').waitFor();
		const outside = () =>
			list.evaluate((wrap) => {
				const edge = wrap.getBoundingClientRect();
				return [...wrap.querySelectorAll('tbody *')]
					.filter((el) => {
						const box = el.getBoundingClientRect();
						return (
							box.width > 0 &&
							(box.left < edge.left - 0.5 || box.right > edge.right + 0.5)
						);
					})
					.map((el) => `${el.tagName}.${el.className}`);
			});
		const details = (id) =>
			page.locator(`[data-terminay-bot-trigger-details="${id}"]`);
		const mark = (id) =>
			page.locator(`[data-terminay-bot-trigger-attention="${id}"]`);
		for (const width of [320, 390]) {
			await page.setViewportSize({ width, height: 844 });
			assert.deepEqual(await outside(), [], `${width}px closed`);
			assert.equal(
				await page
					.locator('[data-terminay-bot-panel="triggers"]')
					.evaluate((el) => el.scrollWidth > el.clientWidth),
				false,
			);
			// Closed cards: no status, times, reasons or actions.
			for (const hidden of [
				'[data-terminay-bot-trigger-part="state"]',
				'[data-terminay-bot-trigger-part="fired"]',
				'[data-terminay-bot-trigger-part="checked"]',
				'[data-terminay-bot-trigger-part="next"]',
				'[data-terminay-bot-trigger-part="actions"]',
				'[data-terminay-bot-trigger-part="problem"]',
				'[data-terminay-bot-trigger-count]',
			]) {
				assert.deepEqual(
					await page
						.locator(hidden)
						.evaluateAll((all) =>
							all
								.filter((el) => el.getBoundingClientRect().height > 0)
								.map(String),
						),
					[],
					hidden,
				);
			}
			assert.match(
				await card('tr4')
					.locator('[data-terminay-bot-trigger-part="summary"]')
					.innerText(),
				/^Every 4 hours · Next /,
			);
			assert.ok((await card('tr4').boundingBox()).height < 110);
			assert.equal(await mark('tr1').innerText(), 'Queued, 1 missed');
			assert.equal(await mark('tr2').innerText(), 'Needs you');
			assert.equal(await mark('tr4').innerText(), 'Queued, 2 missed');
			assert.equal(await mark('tr5').innerText(), 'Needs you, problem');
			const heading = await page
				.locator('[data-terminay-bot-panel="triggers"]')
				.getByRole('heading', { name: 'Triggers', exact: true })
				.boundingBox();
			const create = await page
				.locator('[data-terminay-bot-trigger-new]')
				.boundingBox();
			assert.ok(create.y < heading.y + heading.height);
			await shot(page, `triggers-cards-${width}`);
			// Opened cards keep everything inside the list.
			for (const id of ['tr2', 'tr5', 'tr4']) {
				await details(id).click();
				assert.deepEqual(await outside(), [], `${width}px ${id} open`);
				assert.equal(
					await page
						.locator(
							'[data-terminay-bot-trigger-details][aria-expanded="true"]',
						)
						.count(),
					1,
					'one card is open',
				);
				assert.equal(await details(id).getAttribute('aria-expanded'), 'true');
				await shot(page, `triggers-cards-${width}-${id}`);
			}
			await details('tr4').click();
			assert.equal(
				await page
					.locator('[data-terminay-bot-trigger-details][aria-expanded="true"]')
					.count(),
				0,
			);
		}
		// Coming up: the next firing, then all of them on one line each.
		const firings = page.locator('[data-terminay-bot-upcoming-strip] li');
		assert.equal(
			(
				await firings.evaluateAll((all) =>
					all.filter((el) => el.getBoundingClientRect().height > 0),
				)
			).length,
			1,
		);
		await page.getByRole('button', { name: 'Show all' }).click();
		const heights = await firings.evaluateAll((all) =>
			all.map((el) => el.getBoundingClientRect().height),
		);
		assert.equal(heights.length, 3);
		assert.ok(heights.every((height) => height > 0 && height < 24));
		await page.getByRole('button', { name: 'Show less' }).click();
		// Open details: labels replace the column headers, empty times are omitted.
		const label = (id, part) =>
			card(id)
				.locator(`td[data-terminay-bot-trigger-part="${part}"]`)
				.evaluate((el) =>
					el.getBoundingClientRect().height > 0
						? getComputedStyle(el, '::before').content
						: null,
				);
		await details('tr5').click();
		assert.equal(await label('tr5', 'checked'), '"Last checked"');
		await details('tr2').click();
		assert.equal(await label('tr2', 'next'), '"Next"');
		assert.equal(
			await card('tr2')
				.locator('td[data-terminay-bot-trigger-part="next"]')
				.innerText(),
			'Paused',
		);
		await card('tr2').locator('[data-terminay-bot-trigger-resume]').waitFor();
		await details('tr4').click();
		assert.equal(await label('tr4', 'fired'), '"Last fired"');
		assert.equal(await label('tr4', 'next'), '"Next"');
		assert.equal(await label('tr4', 'checked'), null);
		const reason = await card('tr4')
			.locator('[data-terminay-bot-trigger-part="reason"]')
			.evaluate((el) => [el.clientHeight, el.scrollHeight]);
		assert.ok(reason[0] > 20 && reason[0] < 64 && reason[1] > reason[0]);
		const tall = (scope) =>
			scope.evaluateAll((all) =>
				all.every((el) => el.getBoundingClientRect().height >= 36),
			);
		const buttons = card('tr4').locator(
			'[data-terminay-bot-trigger-part="actions"] button:visible',
		);
		// A card names each action in words; the table's More menu is not drawn.
		assert.deepEqual(
			(await buttons.allInnerTexts()).map((text) => text.trim()),
			['Run now', 'Sessions', 'Delete'],
		);
		assert.ok(await tall(buttons));
		assert.ok(await tall(details('tr4')));
		// Chromium's own tree: getByRole reads the tag, whatever its display.
		const cdp = await page.context().newCDPSession(page);
		const { nodes } = await cdp.send('Accessibility.getFullAXTree');
		assert.equal(
			nodes.filter((node) => !node.ignored && node.role?.value === 'row')
				.length,
			4,
			'cards stay rows for assistive technology',
		);
		// The switch's target is 36px high: a press beside the drawn switch lands.
		const drawn = await card('tr4').getByRole('switch').boundingBox();
		for (const y of [drawn.y - 8, drawn.y + drawn.height + 8]) {
			const before = (await calls(page, 'enableTrigger')).length;
			await page.mouse.click(drawn.x + drawn.width / 2, y);
			await page.waitForFunction(
				(n) =>
					window.__calls.filter((c) => c.op === 'enableTrigger').length > n,
				before,
			);
		}
		assert.equal(
			await page.locator('[data-terminay-bot-trigger-editor]').count(),
			0,
		);
		// Delete asks first, inside the card.
		await card('tr4')
			.getByRole('button', { name: 'Delete Terminay new issue check' })
			.click();
		await card('tr4').getByRole('button', { name: 'Cancel delete' }).waitFor();
		assert.deepEqual(await outside(), []);
		assert.ok(await tall(buttons));
		await shot(page, 'triggers-cards-delete');
		await card('tr4').getByRole('button', { name: 'Cancel delete' }).click();
		// The container decides, not the window: cards at 520px, table at 521px.
		await page.setViewportSize({ width: 1280, height: 844 });
		for (const [width, display] of [
			[520, 'grid'],
			[521, 'table-row'],
		]) {
			// The pane the panel fills is what the list measures.
			const drawnAs = await page.evaluate((w) => {
				const panel = document.querySelector(
					'[data-terminay-bot-panel="triggers"]',
				);
				panel.parentElement.style.width = `${w}px`;
				return getComputedStyle(
					panel.querySelector('[data-terminay-bot-trigger]'),
				).display;
			}, width);
			assert.equal(drawnAs, display, `${width}px`);
			assert.equal(await details('tr4').isVisible(), display === 'grid');
		}
		await page.evaluate(() => {
			document.querySelector(
				'[data-terminay-bot-panel="triggers"]',
			).parentElement.style.width = '';
		});
		// Pressing a card opens its editor.
		await page.setViewportSize({ width: 390, height: 844 });
		await card('tr5')
			.locator('[data-terminay-bot-trigger-part="summary"]')
			.click();
		await page.locator('[data-terminay-bot-trigger-editor]').waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Needs you is shown on the trigger
test('a trigger waiting for the user shows Needs you with the action and Resume, also when disabled', async () => {
	const page = await configure('triggers', {
		extraTriggers: [
			waitingTrigger('tr2'),
			waitingTrigger('tr3', { enabled: false }),
		],
	});
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr2"]');
		await row.waitFor();
		assert.equal(
			await row.locator('[data-terminay-bot-trigger-status]').innerText(),
			'Needs you',
		);
		assert.equal(
			await row
				.locator('[data-terminay-bot-trigger-status]')
				.getAttribute('data-terminay-bot-trigger-status'),
			'need',
		);
		assert.match(await row.innerText(), /Add the support portal password/);
		assert.match(await row.innerText(), /refused the login/);
		// Disabled takes precedence in the status; Resume is still offered.
		const off = page.locator('[data-terminay-bot-trigger="tr3"]');
		assert.equal(
			await off.locator('[data-terminay-bot-trigger-status]').innerText(),
			'Stopped, turned off',
		);
		await off.locator('[data-terminay-bot-trigger-resume="tr3"]').waitFor();
		await shot(page, 'triggers-needs-you');
		await row.locator('[data-terminay-bot-trigger-resume="tr2"]').click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'resumeTrigger' && c.args[1] === 'tr2',
			),
		);
		// The editor sheet of a trigger still waiting shows the same.
		await off.locator('[data-terminay-bot-trigger-edit]').click();
		const sheet = page
			.locator('[data-terminay-bot-trigger-needs-you="tr3"]')
			.first();
		await page
			.locator(
				'[data-terminay-bot-trigger-editor] [data-terminay-bot-trigger-needs-you="tr3"]',
			)
			.waitFor();
		assert.match(
			await page
				.locator(
					'[data-terminay-bot-trigger-editor] [data-terminay-bot-trigger-needs-you="tr3"]',
				)
				.innerText(),
			/paused until you choose Resume/,
		);
		assert.ok(await sheet.count());
		await shot(page, 'trigger-editor-needs-you');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Trigger failure settings
test('the trigger editor offers Startup retries and When the bot needs you, with defaults', async () => {
	const page = await configure('triggers');
	try {
		await page.locator('[data-terminay-bot-trigger-new]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		assert.equal(await picked(editor, 'Startup retries'), '3');
		assert.equal(await picked(editor, 'When the bot needs you'), 'pause');
		// Save always answers: the first field that is wrong gets the focus.
		const saveTrigger = editor.locator('[data-terminay-bot-trigger-save]');
		assert.equal(await saveTrigger.isDisabled(), false);
		await saveTrigger.click();
		await page.waitForFunction(
			() => document.activeElement?.getAttribute('aria-invalid') === 'true',
		);
		assert.equal((await calls(page, 'createTrigger')).length, 0);
		await editor
			.locator('[data-terminay-bot-trigger-field="name"]')
			.fill('Tickets');
		await editor
			.locator('[data-terminay-bot-trigger-field="prompt"]')
			.fill('Check tickets');
		await pick(editor, 'Source', 'every');
		await editor.locator('[data-terminay-bot-trigger-field="every"]').fill('5');
		await pick(editor, 'Startup retries', '1');
		await pick(editor, 'When the bot needs you', 'keep-running');
		await editor
			.locator('section[aria-label="If something goes wrong"]')
			.scrollIntoViewIfNeeded();
		await shot(page, 'trigger-editor-failure-settings');
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'createTrigger'),
		);
		const [created] = await calls(page, 'createTrigger');
		const draft = created.args.find(
			(a) => a && typeof a === 'object' && 'condition' in a,
		);
		assert.equal(draft.startupRetries, 1);
		assert.equal(draft.onNeedsHuman, 'keep-running');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Gate field in the trigger editor
test('the trigger editor saves a gate for any source and explains it', async () => {
	const page = await configure('triggers');
	try {
		await page.locator('[data-terminay-bot-trigger-new]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const gate = editor.locator('[data-terminay-bot-trigger-field="gate"]');
		assert.equal(await gate.inputValue(), '');
		assert.match(
			await editor.locator('[data-terminay-bot-trigger-gate-hint]').innerText(),
			/prints any text, the run is skipped[\s\S]*Run now ignores the gate/,
		);
		await editor
			.locator('[data-terminay-bot-trigger-field="name"]')
			.fill('Nightly docs sync');
		await editor
			.locator('[data-terminay-bot-trigger-field="prompt"]')
			.fill('Sync the docs with merged pull requests');
		await pick(editor, 'Source', 'files');
		assert.equal(await gate.count(), 1, 'offered for file sources');
		await pick(editor, 'Source', 'cron');
		await gate.fill('./check-new-pulls.sh');
		await editor
			.locator('section[aria-label="Only if"]')
			.scrollIntoViewIfNeeded();
		await shot(page, 'trigger-editor-gate');
		await editor.locator('[data-terminay-bot-trigger-save]').click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'createTrigger'),
		);
		const [created] = await calls(page, 'createTrigger');
		const draft = created.args.find(
			(a) => a && typeof a === 'object' && 'condition' in a,
		);
		assert.equal(draft.gate, './check-new-pulls.sh');
	} finally {
		await page.close();
	}
});

// @covers bot-triggers: Gate field in the trigger editor
// @covers bot-triggers: Gated firings are skipped, not failed
test('a gated firing shows its reason, and the gate reopens in the editor', async () => {
	const page = await configure('triggers', {
		extraTriggers: [
			{
				id: 'tr4',
				botId: BIRD,
				name: 'Nightly docs sync',
				enabled: true,
				prompt: 'Sync the docs with merged pull requests',
				condition: { kind: 'cron', cron: '0 0 * * *' },
				gate: './check-new-pulls.sh',
				evaluatedThrough: 0,
				missedCount: 0,
				missedLatest: null,
			},
		],
		extraFirings: [
			{
				id: 'f4',
				botId: BIRD,
				triggerId: 'tr4',
				triggerName: 'Nightly docs sync',
				firedAt: NOW - 3_600_000,
				origin: 'trigger',
				sessionId: null,
				outcome: 'skipped',
				reason: 'gate: no pull requests today',
			},
		],
	});
	try {
		const row = page.locator('[data-terminay-bot-trigger="tr4"]');
		await row.waitFor();
		await page.waitForFunction(() =>
			document
				.querySelector('[data-terminay-bot-trigger="tr4"]')
				?.textContent?.includes('gate: no pull requests today'),
		);
		await shot(page, 'triggers-gated-firing');
		await row.locator('td').first().click();
		const gate = page.locator(
			'[data-terminay-bot-trigger-editor] [data-terminay-bot-trigger-field="gate"]',
		);
		await gate.waitFor();
		assert.equal(await gate.inputValue(), './check-new-pulls.sh');
	} finally {
		await page.close();
	}
});

test('Sessions shows startup attempts and the outcome the bot reported', async () => {
	const attempt = (i) => ({
		stage: 'adapter-check',
		temporary: true,
		code: 'adapter-timeout',
		at: NOW - 300_000 + i * 30_000,
		cause:
			'The terminay_bot adapter check timed out. The host may be overloaded.',
	});
	const page = await configure('sessions', {
		sessions: {
			[BIRD]: [
				session('s2', BIRD, {
					state: 'failed',
					open: false,
					canLoad: false,
					reason:
						'The terminay_bot adapter check timed out. The host may be overloaded.',
					dispatchedAt: null,
					retryLimit: 3,
					attempts: [0, 1, 2, 3].map(attempt),
					startupFailure: {
						stage: 'adapter-check',
						temporary: true,
						code: 'adapter-timeout',
					},
				}),
				session('s1', BIRD, {
					state: 'completed',
					open: false,
					dispatchedAt: NOW - 200_000,
					retryLimit: 3,
					attempts: [attempt(0)],
					outcome: {
						disposition: 'needs-human',
						reason: 'The support portal refused the login.',
						action: 'Add the support portal password to the bot’s secrets',
						triggerId: null,
						at: NOW - 100_000,
					},
				}),
			],
		},
	});
	try {
		await page.locator('[data-terminay-bot-session="s2"]').waitFor();
		const attempts = page.locator('[data-terminay-bot-session-attempts]');
		assert.match(await attempts.innerText(), /Failed after 4 attempts\./);
		assert.equal(await attempts.locator('li').count(), 4);
		await shot(page, 'session-retry-attempts');
		await page.locator('[data-terminay-bot-session-row="s1"]').click();
		await page
			.locator('[data-terminay-bot-session-outcome="needs-human"]')
			.waitFor();
		assert.match(
			await page.locator('[data-terminay-bot-session-attempts]').innerText(),
			/Started on attempt 2 of 4\./,
		);
		assert.match(
			await page.locator('[data-terminay-bot-session-outcome]').innerText(),
			/Needs you\.\s+The support portal refused the login[\s\S]*What to do: Add the support portal password/,
		);
		await shot(page, 'session-outcome');
	} finally {
		await page.close();
	}
});

test('bot Markdown cannot render an opaque durable attachment as an image', async () => {
	const page = await open(
		TAB({
			attachmentMime: 'application/octet-stream',
			transcripts: {
				s1: [
					{
						sessionUpdate: 'agent_message_chunk',
						content: {
							type: 'text',
							text: `![Opaque file](bot-attachment:${'a'.repeat(24)})`,
						},
					},
				],
			},
		}),
	);
	try {
		await page
			.getByText('Image unavailable: Opaque file', { exact: true })
			.waitFor();
		assert.equal(
			await page.locator('.bots-inline-image, .bots-thumb').count(),
			0,
		);
		assert.equal(
			(await calls(page, 'transport.queryWithBody')).filter(
				(c) => c.args[0] === 'bots.messages.attachment',
			).length,
			1,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test('an attachment holds a square while it loads, and one that does not decode says so', async () => {
	const page = await open(
		TAB({
			attachmentCorrupt: true,
			imageDelayMs: 1500,
			transcripts: {
				s1: [
					{
						sessionUpdate: 'agent_message_chunk',
						content: {
							type: 'text',
							text: `![Torn photo](bot-attachment:${'b'.repeat(24)})`,
						},
					},
				],
			},
		}),
	);
	try {
		const { width, height } = await page
			.getByRole('img', { name: 'Loading image: Torn photo' })
			.boundingBox();
		assert.deepEqual([width, height], [100, 100]);
		await page
			.getByText('Image unavailable: Torn photo', { exact: true })
			.waitFor();
		assert.equal(await page.locator('.bots-thumb').count(), 0);
	} finally {
		await page.close();
	}
});

// @covers workspace-dashboard: Home sidebar bot avatars are 36 pixels square
test('bots default to Chara Critter avatars, Profile switches between Critter and Character, and sidebar avatars are 36px', async () => {
	// 1. Sidebar roster: 36x36 Chara Critter avatars by default, with clear row height.
	const sidebarPage = await open(
		{
			...FLEET,
			view: 'sidebar',
			bots: [
				bot(BIRD, 'Imagine'),
				bot(OWL, 'Infrado'),
				bot(FINCH, 'Terminay', {
					avatarStyle: 'character',
					avatar: 'T',
					colour: '#7cf5b4',
				}),
			],
		},
		{ width: 320, height: 480 },
	);
	try {
		const rows = sidebarPage.locator('[data-terminay-home-sidebar-bot]');
		await rows.first().waitFor();
		assert.equal(await rows.count(), 3);
		const imagineAvatar = sidebarPage.locator(
			`[data-terminay-home-sidebar-bot="${BIRD}"] .bots-avatar`,
		);
		assert.equal(
			await imagineAvatar.getAttribute('data-terminay-bot-avatar-style'),
			'critter',
		);
		assert.equal(await imagineAvatar.locator('svg').count(), 1);
		assert.equal(
			await imagineAvatar
				.locator('svg rect[width="100"][height="100"]')
				.count(),
			0,
			'Critter avatars must render without a background tile rect',
		);
		const terminayAvatar = sidebarPage.locator(
			`[data-terminay-home-sidebar-bot="${FINCH}"] .bots-avatar`,
		);
		assert.equal(
			await terminayAvatar.getAttribute('data-terminay-bot-avatar-style'),
			'character',
		);
		assert.equal(await terminayAvatar.locator('svg').count(), 0);
		assert.equal((await terminayAvatar.textContent())?.trim(), 'T');
		const avatarBox = await imagineAvatar.boundingBox();
		assert.ok(avatarBox);
		assert.equal(Math.round(avatarBox.width), 36);
		assert.equal(Math.round(avatarBox.height), 36);
		const row0 = await rows.nth(0).boundingBox();
		const row1 = await rows.nth(1).boundingBox();
		assert.ok(row0 && row1);
		assert.ok(
			row0.height >= 44,
			`expected sidebar bot row >= 44px, got ${row0.height}`,
		);
		assert.ok(
			row1.y >= row0.y + row0.height,
			'sidebar bot rows must not overlap',
		);
		await shot(sidebarPage, 'bots-sidebar-critter-36px');
	} finally {
		await sidebarPage.close();
	}

	// 2. Profile: Critter default with live preview on rename, switch to Character & save.
	const profilePage = await open(TAB());
	try {
		await botMenu(profilePage, 'settings');
		await profilePage.locator('[data-terminay-bot-panel="profile"]').waitFor();
		const picker = profilePage.locator('[data-terminay-bot-avatar-picker]');
		assert.equal(await picked(picker, 'Avatar'), 'critter');
		assert.equal(
			await profilePage.locator('[data-terminay-bot-profile="avatar"]').count(),
			0,
		);
		const previewBefore = await picker
			.locator('.bots-avatar svg')
			.evaluate((el) => el.outerHTML);
		// The tab header and Profile preview both render the same Critter bot;
		// each must have distinct internal SVG clipPath ids.
		const clipIds = await profilePage
			.locator('.bots-avatar svg clipPath[id]')
			.evaluateAll((els) => els.map((el) => el.id));
		assert.ok(clipIds.length >= 2, 'expected clipPaths on header and preview');
		assert.equal(
			new Set(clipIds).size,
			clipIds.length,
			'repeated Critter avatars on one page must not collide on SVG ids',
		);
		await shot(profilePage, 'bot-profile-critter');
		await profilePage
			.locator('[data-terminay-bot-profile="name"]')
			.fill('Quail');
		const previewAfter = await picker
			.locator('.bots-avatar svg')
			.evaluate((el) => el.outerHTML);
		assert.notEqual(
			previewAfter,
			previewBefore,
			'renaming a Critter bot updates the live avatar preview',
		);
		// Each avatar setting saves as it changes.
		const savedWith = (key, value) =>
			profilePage.waitForFunction(
				([k, v]) =>
					window.__calls.some((c) => c.op === 'save' && c.args[0]?.[k] === v),
				[key, value],
			);
		await pick(picker, 'Avatar', 'character');
		await savedWith('avatarStyle', 'character');
		const character = profilePage.locator(
			'[data-terminay-bot-profile="avatar"]',
		);
		await character.fill('🦅');
		await character.press('Tab');
		await savedWith('avatar', '🦅');
		await pick(picker, 'Colour', '#f5a97c');
		await savedWith('colour', '#f5a97c');
		assert.equal(
			await picker
				.locator('.bots-avatar')
				.getAttribute('data-terminay-bot-avatar-style'),
			'character',
		);
		await shot(profilePage, 'bot-profile-character');
		const colourSave = (await calls(profilePage, 'save')).at(-1)?.args[0];
		assert.deepEqual(Object.keys(colourSave).sort(), [
			'agentId',
			'colour',
			'id',
			'name',
		]);
		// Back to Critter saves only the style.
		await pick(picker, 'Avatar', 'critter');
		await savedWith('avatarStyle', 'critter');
		assert.equal(await character.count(), 0);
	} finally {
		await profilePage.close();
	}

	// 3. New Bot dialog: defaults to Critter and supports choosing Character.
	const newBotPage = await open(FLEET);
	try {
		await newBotPage.getByRole('button', { name: 'New bot' }).first().click();
		const dialog = newBotPage.locator('[data-terminay-bots-new-dialog]');
		await dialog.waitFor();
		assert.equal(await picked(dialog, 'Avatar'), 'critter');
		assert.equal(
			await dialog
				.locator('.bots-avatar')
				.getAttribute('data-terminay-bot-avatar-style'),
			'critter',
		);
		await dialog.locator('[data-terminay-bots-new-name]').fill('Kestrel');
		await shot(newBotPage, 'bot-new-dialog-critter');
		await dialog.locator('[data-terminay-bots-new-create]').click();
		const created = (await calls(newBotPage, 'save')).at(-1)?.args[0];
		assert.equal(created.name, 'Kestrel');
		assert.equal(created.avatarStyle, 'critter');
		assert.equal(created.colour, '#7cc4f5');
		// Creating a Character bot sends its chosen character and swatch colour.
		await newBotPage.getByRole('button', { name: 'New bot' }).first().click();
		await dialog.waitFor();
		await dialog.locator('[data-terminay-bots-new-name]').fill('Wren');
		await pick(dialog, 'Avatar', 'character');
		await dialog.locator('[data-terminay-bots-new-avatar]').fill('🐦');
		await pick(dialog, 'Colour', '#7cf5b4');
		await dialog.locator('[data-terminay-bots-new-create]').click();
		const createdChar = (await calls(newBotPage, 'save')).at(-1)?.args[0];
		assert.equal(createdChar.name, 'Wren');
		assert.equal(createdChar.avatarStyle, 'character');
		assert.equal(createdChar.avatar, '🐦');
		assert.equal(createdChar.colour, '#7cf5b4');
	} finally {
		await newBotPage.close();
	}
});

test('switching servers retires the ready notice on its owner and waits for the new status', async () => {
	const page = await open({
		view: 'dashboard',
		bots: [],
		sessions: {},
		agents: [],
		engine: {
			engine: 'podman',
			available: true,
			reason: null,
			detail: '',
			pinned: { kind: 'podman', address: 'unix:///run/podman.sock' },
			candidates: [],
			runningContainers: 0,
			botContainers: 0,
			image: { state: 'current', fingerprint: 'abc', builtAt: 1, error: null },
			build: {
				id: 'retained-build',
				engineIdentity: 'engine',
				fingerprint: 'abc',
				revision: 1,
				startedAt: 1,
				endedAt: 2,
				state: 'completed',
				previousImageAvailable: false,
				steps: [],
				truncated: false,
				acknowledged: false,
			},
		},
	});
	try {
		const notice = page.locator(
			'[data-terminay-build-banner-state="completed"]',
		);
		await notice.waitFor({ state: 'visible' });
		// Wait for the browser to observe the notice on screen.
		await page.evaluate(
			() =>
				new Promise((resolve) => {
					const observer = new IntersectionObserver(([entry]) => {
						if (entry.isIntersecting) {
							observer.disconnect();
							resolve();
						}
					});
					observer.observe(
						document.querySelector(
							'[data-terminay-build-banner-state="completed"]',
						),
					);
				}),
		);
		await page.evaluate(() => window.__harness.switchServer('second'));
		await notice.waitFor({ state: 'detached' });
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'server.command' && c.args[1] === 'bots.image.acknowledge',
			),
		);
		assert.deepEqual(
			(await calls(page, 'server.command'))
				.filter((c) => c.args[1] === 'bots.image.acknowledge')
				.map((c) => c.args[0]),
			['local'],
		);
		await page.evaluate(() => window.__harness.releaseEngineStatus());
		// Identical build ids on two servers must still have independent notices.
		await notice.waitFor({ state: 'visible' });
		await notice.getByRole('button', { name: 'Dismiss', exact: true }).click();
		await notice.waitFor({ state: 'detached' });
		assert.deepEqual(
			(await calls(page, 'server.command'))
				.filter((c) => c.args[1] === 'bots.image.acknowledge')
				.map((c) => c.args[0]),
			['local', 'second'],
		);
	} finally {
		await page.close();
	}
});

/** Adds images drawn in the page to the composer. `noise` makes them large;
 * `pad` appends bytes, and `broken` keeps only the PNG signature. */
async function addImages(page, specs) {
	await page.evaluate(async (specs) => {
		const data = new DataTransfer();
		for (const spec of specs) {
			const canvas = document.createElement('canvas');
			canvas.width = spec.width ?? 1300;
			canvas.height = spec.height ?? 900;
			const context = canvas.getContext('2d');
			const image = context.createImageData(canvas.width, canvas.height);
			for (let i = 0; i < image.data.length; i += 4) {
				const x = (i / 4) % canvas.width;
				for (let c = 0; c < 3; c++)
					image.data[i + c] = spec.small ? 90 : Math.random() * 256;
				image.data[i + 3] = spec.clear && x < canvas.width / 2 ? 0 : 255;
			}
			context.putImageData(image, 0, 0);
			const blob = await new Promise((resolve) =>
				canvas.toBlob(resolve, spec.type ?? 'image/png', 0.95),
			);
			// EXIF orientation 6: shown a quarter turn clockwise.
			const exif = new Uint8Array([
				0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0,
				0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0,
			]);
			const parts = spec.turned
				? [blob.slice(0, 2), exif, blob.slice(2)]
				: spec.broken
					? [
							new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
							new Uint8Array(spec.pad),
						]
					: [blob, new Uint8Array(spec.pad ?? 0)];
			data.items.add(new File(parts, spec.name, { type: blob.type }));
		}
		const input = document.querySelector('[data-terminay-bot-attach-input]');
		input.files = data.files;
		input.dispatchEvent(new Event('change', { bubbles: true }));
	}, specs);
}
const uploads = (page) =>
	page.evaluate(() =>
		Promise.all(
			window.__uploads.map(async ({ name, bytes }) => {
				const bitmap = await createImageBitmap(new Blob([bytes]));
				const canvas = document.createElement('canvas');
				canvas.width = bitmap.width;
				canvas.height = bitmap.height;
				const context = canvas.getContext('2d');
				context.drawImage(bitmap, 0, 0);
				return {
					name,
					size: bytes.length,
					width: bitmap.width,
					height: bitmap.height,
					cornerAlpha: context.getImageData(2, 2, 1, 1).data[3],
					head: [...bytes.slice(0, 4)],
				};
			}),
		),
	);
const MIB = 1024 * 1024;
const choiceOf = (page) => page.locator('[data-terminay-bot-pending-asks]');

// @covers bot-message-log: A large image can be resized or sent as it is
test('a large image is resized to fit, keeping shape and transparency', async () => {
	const page = await open(TAB());
	try {
		const send = page.locator('[data-terminay-bot-send]');
		await page.locator('[data-terminay-bot-composer]').fill('look');
		await addImages(page, [
			{ name: 'clear.png', clear: true, width: 1600, height: 1200 },
			{ name: 'small.png', small: true, width: 80, height: 60 },
		]);
		await choiceOf(page).waitFor();
		// The small image is pending without a question; the large one blocks.
		assert.equal(
			await page.locator('[data-terminay-bot-pending-kind]').count(),
			2,
		);
		assert.equal(await choiceOf(page).count(), 1);
		assert.equal(await send.isDisabled(), true);
		await shot(page, 'composer-large-image-choice');
		await page.locator('[data-terminay-bot-composer]').press('Enter');
		assert.equal((await calls(page, 'transport.commandWithBody')).length, 0);
		await page.locator('[data-terminay-bot-image-resize]').focus();
		await page.keyboard.press('Enter');
		await choiceOf(page).waitFor({ state: 'detached' });
		await shot(page, 'composer-large-image-resized');
		assert.match(
			await page.locator('.bots-composer__image-size').innerText(),
			/^\d+(\.\d)? [KM]B$/,
		);
		// The keyboard stays in the composer once the choice has gone.
		assert.equal(
			await page.evaluate(() => document.activeElement?.tagName),
			'TEXTAREA',
		);
		assert.equal(await send.isDisabled(), false);
		await send.click();
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.args[0] === 'bots.messages.post'),
		);
		const [resized, small] = await uploads(page);
		assert.equal(resized.name, 'clear.webp');
		assert.ok(resized.size <= 2 * MIB);
		assert.ok(Math.abs(resized.width / resized.height - 1600 / 1200) < 0.01);
		assert.equal(resized.cornerAlpha, 0);
		assert.equal(small.name, 'small.png');
	} finally {
		await page.close();
	}
});

test('a resized JPEG stays a JPEG', async () => {
	const page = await open(TAB());
	try {
		await addImages(page, [
			{ name: 'photo.jpeg', type: 'image/jpeg', width: 2400, height: 1600 },
		]);
		await page.locator('[data-terminay-bot-image-resize]').click();
		await choiceOf(page).waitFor({ state: 'detached' });
		await page.locator('[data-terminay-bot-send]').click();
		await page.waitForFunction(() => window.__uploads.length === 1);
		const [photo] = await uploads(page);
		assert.equal(photo.name, 'photo.jpg');
		assert.deepEqual(photo.head.slice(0, 3), [0xff, 0xd8, 0xff]);
		assert.ok(photo.size <= 2 * MIB);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: A large image can be resized or sent as it is
test('a large original is sent as it is, and each image is answered alone', async () => {
	const page = await open(TAB());
	try {
		await addImages(page, [
			{ name: 'as-is.png' },
			{ name: 'huge.png', pad: 8 * MIB },
		]);
		const first = choiceOf(page).filter({ hasText: 'as-is.png' });
		const huge = choiceOf(page).filter({ hasText: 'huge.png' });
		await huge.waitFor();
		assert.equal(
			await huge.locator('[data-terminay-bot-image-original]').isDisabled(),
			true,
		);
		await huge.getByText('over 7 MiB').waitFor();
		await shot(page, 'composer-large-image-over-limit');
		await first.locator('[data-terminay-bot-image-original]').click();
		assert.equal(await choiceOf(page).count(), 1);
		assert.equal(
			await page.locator('[data-terminay-bot-send]').isDisabled(),
			true,
		);
		await page.getByRole('button', { name: 'Remove huge.png' }).click();
		await page.locator('[data-terminay-bot-send]').click();
		await page.waitForFunction(() => window.__uploads.length === 1);
		const [original] = await uploads(page);
		assert.equal(original.name, 'as-is.png');
		assert.ok(original.size > 2 * MIB);
		assert.deepEqual(original.head, [0x89, 0x50, 0x4e, 0x47]);
	} finally {
		await page.close();
	}
});

test('an image that cannot be decoded keeps asking with an error', async () => {
	const page = await open(TAB());
	try {
		await addImages(page, [{ name: 'broken.png', broken: true, pad: 3 * MIB }]);
		await page.locator('[data-terminay-bot-image-resize]').click();
		await choiceOf(page).getByRole('alert').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-send]').isDisabled(),
			true,
		);
		assert.equal(
			await page.locator('[data-terminay-bot-image-original]').isDisabled(),
			false,
		);
	} finally {
		await page.close();
	}
});

test('an image removed while it is resizing is not attached', async () => {
	const page = await open(TAB());
	try {
		await addImages(page, [{ name: 'gone.png' }]);
		await choiceOf(page).waitFor();
		await page.evaluate(() => {
			const decode = window.createImageBitmap.bind(window);
			window.createImageBitmap = async (source) => {
				await new Promise((resolve) => {
					window.__decode = resolve;
				});
				const bitmap = await decode(source);
				window.__decoded = true;
				return bitmap;
			};
		});
		await page.locator('[data-terminay-bot-image-resize]').click();
		await choiceOf(page).getByText('Resizing…').waitFor();
		assert.equal(
			await page.locator('[data-terminay-bot-image-original]').isDisabled(),
			true,
		);
		await page.getByRole('button', { name: 'Remove gone.png' }).click();
		await page.evaluate(() => window.__decode());
		await page.waitForFunction(() => window.__decoded);
		await page.waitForTimeout(500);
		assert.equal(
			await page.locator('[data-terminay-bot-pending-kind]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

test('finishing one resize leaves the focus on another image, and four images keep Send in view', async () => {
	const page = await open(TAB(), { width: 1280, height: 520 });
	try {
		await addImages(
			page,
			['a', 'b', 'c', 'd'].map((n) => ({ name: `${n}.png` })),
		);
		await choiceOf(page).nth(3).waitFor();
		const send = await page.locator('[data-terminay-bot-send]').boundingBox();
		assert.ok(send.y + send.height <= 520);
		await page.evaluate(() => {
			const decode = window.createImageBitmap.bind(window);
			window.createImageBitmap = async (source) => {
				await new Promise((resolve) => {
					window.__decode = resolve;
				});
				return decode(source);
			};
		});
		const resize = page.locator('[data-terminay-bot-image-resize]');
		await resize.nth(0).focus();
		await page.keyboard.press('Enter');
		await page.waitForFunction(() => window.__decode);
		const other = choiceOf(page).filter({ hasText: 'b.png' });
		await other.locator('[data-terminay-bot-image-original]').focus();
		await page.evaluate(() => window.__decode());
		await page.waitForFunction(
			() =>
				document.querySelectorAll('[data-terminay-bot-pending-asks]').length ===
				3,
		);
		const focusedCard = () =>
			page.evaluate(
				() =>
					document.activeElement
						?.closest('[data-terminay-bot-pending-asks]')
						?.querySelector('.bots-composer__file-name')?.textContent,
			);
		assert.equal(await focusedCard(), 'b.png');
		// Answering it moves on to the next unanswered image.
		await page.keyboard.press('Enter');
		assert.equal(await focusedCard(), 'c.png');
	} finally {
		await page.close();
	}
});

test('a turned photo is resized the way it is shown', async () => {
	const page = await open(TAB());
	try {
		await addImages(page, [
			{
				name: 'turned.jpg',
				type: 'image/jpeg',
				width: 2400,
				height: 1600,
				turned: true,
			},
		]);
		await page.locator('[data-terminay-bot-image-resize]').click();
		await choiceOf(page).waitFor({ state: 'detached' });
		await page.locator('[data-terminay-bot-send]').click();
		await page.waitForFunction(() => window.__uploads.length === 1);
		const [photo] = await uploads(page);
		assert.ok(Math.abs(photo.width / photo.height - 1600 / 2400) < 0.01);
	} finally {
		await page.close();
	}
});

test('a large image added during a send stays unanswered', async () => {
	const page = await open(TAB({ postDelayMs: 1500 }));
	try {
		const composer = page.locator('[data-terminay-bot-composer]');
		await composer.fill('first');
		await composer.press('Enter');
		await addImages(page, [{ name: 'later.png' }]);
		await choiceOf(page).waitFor();
		await page.waitForFunction(
			() => document.querySelector('[data-terminay-bot-composer]').value === '',
		);
		assert.equal(await choiceOf(page).count(), 1);
		assert.equal((await uploads(page)).length, 0);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Attachments are read one at a time
test('the images of a message are read one at a time', async () => {
	const page = await open(
		TAB({
			imageDelayMs: 60,
			messages: {
				[BIRD]: [
					{
						id: 'images',
						author: 'user',
						text: '',
						attachments: ['a', 'b', 'c', 'd'].map((n) => ({
							id: n.repeat(24),
							name: `${n}.png`,
							mime: 'image/png',
							size: 7 * MIB,
						})),
					},
				],
			},
		}),
	);
	try {
		await page.locator('img[alt="d.png"]').waitFor();
		const reads = await page.evaluate(() => window.__reads);
		assert.ok(reads.total >= 4);
		assert.equal(reads.most, 1);
	} finally {
		await page.close();
	}
});

/** Two threads with new replies, under m37 and m39, with filler after them. */
function pinnedThreads() {
	const thread = (sequence) => ({
		replyCount: 1,
		lastReplyAt: 0,
		lastReplySequence: sequence,
		lastBotReplySequence: sequence,
		authors: ['bot'],
	});
	// m1–m38, then the roots m39 and m41, then m43–m54; the first page (the
	// last 25) holds the tall messages before the roots too.
	const rows = [];
	for (let index = 0; index < 30; index += 1)
		rows.push({ author: index % 2 ? 'bot' : 'user', text: `Earlier ${index}` });
	for (let index = 0; index < 8; index += 1)
		rows.push({ author: 'bot', text: `Before message ${index}. `.repeat(40) });
	rows.push(
		{
			author: 'user',
			text: 'First **question** about `docs`',
			thread: thread(55),
		},
		{ author: 'bot', text: 'First answer' },
		{ author: 'user', text: 'Second question', thread: thread(56) },
		{ author: 'bot', text: 'Second answer' },
	);
	for (let index = 0; index < 12; index += 1)
		rows.push({ author: 'bot', text: `Later message ${index}. `.repeat(10) });
	rows.push(
		{ author: 'bot', threadId: 'm39', text: 'A reply in the first thread' },
		{ author: 'bot', threadId: 'm41', text: 'A reply in the second thread' },
	);
	// This device last left Chat after the top-level messages.
	return TAB({ messages: { [BIRD]: rows }, botReads: { [BIRD]: 54 } });
}

/** A scroll position with the row `key` just below the view. */
const below = (page, key) =>
	page.evaluate((key) => {
		const scroller = document.querySelector('.bots-msgs');
		const row = scroller.querySelector(`[data-terminay-bot-row="${key}"]`);
		return (
			scroller.scrollTop +
			row.getBoundingClientRect().top -
			scroller.getBoundingClientRect().top -
			scroller.clientHeight +
			-40
		);
	}, key);

/** Every message in view has its avatar centred on its name's line. */
async function assertMarksCentred(page) {
	const offsets = await page.evaluate(() => {
		const centre = (el) => {
			const box = el.getBoundingClientRect();
			return box.top + box.height / 2;
		};
		return [...document.querySelectorAll('.bots-msgs [data-terminay-bot-row]')]
			.filter((row) => {
				const box = row.getBoundingClientRect();
				return box.top > 60 && box.bottom < innerHeight - 80;
			})
			.map((row) => ({
				key: row.dataset.terminayBotRow,
				off:
					centre(
						row.querySelector(':scope > .bots-avatar, :scope > .bots-msg__you'),
					) - centre(row.querySelector('.bots-msg__head .bots-msg__who')),
			}));
	});
	assert.ok(offsets.length > 0, 'messages are in view');
	for (const { key, off } of offsets)
		assert.ok(Math.abs(off) <= 1, `${key}'s avatar is ${off}px off its name`);
}

/** Each pin's root, stuck state and box against the scroller's edges. */
const pinBoxes = (page, to) =>
	page.evaluate((to) => {
		const scroller = document.querySelector('.bots-msgs');
		if (to !== undefined) scroller.scrollTop = to;
		scroller.dispatchEvent(new Event('scroll'));
		return new Promise((resolve) =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() => {
					const box = scroller.getBoundingClientRect();
					resolve(
						[...document.querySelectorAll('.bots-pin')].map((pin) => {
							const at = pin.getBoundingClientRect();
							const row = pin.previousElementSibling.getBoundingClientRect();
							return {
								root: pin.getAttribute('data-terminay-bot-thread-root'),
								stuck: pin.getAttribute('data-stuck'),
								top: Math.round(at.top - box.top),
								bottom: Math.round(box.bottom - at.bottom),
								left: Math.round(at.left - box.left),
								right: Math.round(box.left + scroller.clientWidth - at.right),
								underRow: Math.round(at.top - row.bottom),
								height: Math.round(at.height),
							};
						}),
					);
				}),
			),
		);
	}, to);

// @covers terminay-bots: Unread thread pins
// @covers terminay-bots: A stuck pin says which message
// @covers terminay-bots: Unread thread count is announced
// @covers design-system: A pinned notice is flush and its words lead
test('each thread with new replies pins its reply bar to the edge its root is past, and settles under the root in view', async () => {
	const page = await open(pinnedThreads());
	try {
		// The count is said, not drawn: there is no band.
		const status = page.locator('[data-terminay-bot-unread-threads]');
		await status.waitFor({ state: 'attached' });
		assert.equal(await status.getAttribute('role'), 'status');
		assert.equal(await status.textContent(), '2 threads with new replies');
		assert.equal(await page.locator('.bots-unread-threads').count(), 0);
		await page.locator('.bots-pin').nth(1).waitFor();

		// Scrolled past both roots: stacked at the top in root order, flush.
		const atEnd = await pinBoxes(page, 1e6);
		assert.deepEqual(
			atEnd.map(({ root, stuck }) => [root, stuck]),
			[
				['m39', 'top'],
				['m41', 'top'],
			],
		);
		const h = atEnd[0].height;
		assert.ok(h >= 32, `a pin is at least a hit target tall: ${h}`);
		assert.deepEqual(
			atEnd.map(({ top, left, right }) => ({ top, left, right })),
			[
				{ top: 0, left: 0, right: 0 },
				{ top: h, left: 0, right: 0 },
			],
		);
		// Stuck, it says which message: author, its first line, the count, an up arrow.
		const first = page.locator(
			'.bots-pin[data-terminay-bot-thread-root="m39"]',
		);
		assert.equal(await first.locator('.bots-pin__who').textContent(), 'You');
		assert.equal(
			await first.locator('.bots-pin__text').textContent(),
			'First question about docs',
		);
		assert.equal(
			await first.locator('.bots-replies__count').textContent(),
			'1 reply · new',
		);
		assert.ok(await first.locator('.bots-pin__up').isVisible());
		assert.ok(!(await first.locator('.bots-pin__down').isVisible()));
		await shot(page, 'unread-thread-pins-top');

		// Scrolled above both roots: stacked at the bottom, later root lowest.
		const atTop = await pinBoxes(page, await below(page, 'm39'));
		assert.deepEqual(
			atTop.map(({ root, stuck, bottom }) => [root, stuck, bottom]),
			[
				['m39', 'bottom', h],
				['m41', 'bottom', 0],
			],
		);
		assert.ok(await first.locator('.bots-pin__down').isVisible());
		await shot(page, 'unread-thread-pins-bottom');

		// With the roots in view, each pin is its root's reply bar, under it.
		await page.evaluate(() =>
			document
				.querySelector('.bots-msgs [data-terminay-bot-row="m39"]')
				.scrollIntoView({ block: 'center' }),
		);
		const settled = await pinBoxes(page);
		for (const pin of settled) {
			assert.equal(pin.stuck, null, `${pin.root} is settled`);
			assert.equal(pin.underRow, 0, `${pin.root} sits under its row`);
		}
		assert.ok(!(await first.locator('.bots-pin__who').isVisible()));
		await shot(page, 'unread-thread-pins-settled');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Pressing an unread thread pin
// @covers terminay-bots: Unread thread count is announced
// @covers design-system: A pinned notice is flush and its words lead
test('pressing a stuck pin opens its thread and brings its root clear of the pins still stuck', async () => {
	const page = await open(pinnedThreads());
	try {
		await page.locator('.bots-pin').nth(1).waitFor();
		const atEnd = await pinBoxes(page, 1e6);
		const h = atEnd[0].height;
		// The later root's pin, under the earlier one at the top.
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m41"] button')
			.click();
		await page
			.locator('[data-terminay-bot-thread]')
			.getByText('A reply in the second thread', { exact: true })
			.waitFor();
		await page
			.locator('[data-terminay-bot-unread-threads]')
			.filter({ hasText: '1 thread with new replies' })
			.waitFor({ state: 'attached' });
		// Its pin went back into the row as a plain reply bar.
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m41"]')
			.waitFor({ state: 'detached' });
		const row = page.locator('.bots-msgs [data-terminay-bot-row="m41"]');
		assert.equal(await row.getAttribute('data-thread-open'), 'true');
		const bar = row.locator('[data-terminay-bot-thread-replies]');
		assert.equal(await bar.getAttribute('data-terminay-bot-thread-new'), null);
		assert.equal(await bar.textContent().then((t) => t.includes('new')), false);
		const clear = await page.evaluate(() => {
			const scroller = document.querySelector('.bots-msgs');
			return (
				document
					.querySelector('.bots-msgs [data-terminay-bot-row="m41"]')
					.getBoundingClientRect().top - scroller.getBoundingClientRect().top
			);
		});
		assert.ok(clear >= h - 1, `m41 is below m39's stuck pin: ${clear}`);
		const [rest] = await pinBoxes(page);
		assert.deepEqual([rest.root, rest.stuck], ['m39', 'top']);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Pressing an unread thread pin
test('pressing a bottom pin brings its root and reply bar above the pin still stuck below', async () => {
	const page = await open(pinnedThreads());
	try {
		await page.locator('.bots-pin').nth(1).waitFor();
		const atTop = await pinBoxes(page, await below(page, 'm39'));
		const h = atTop[0].height;
		assert.deepEqual(
			atTop.map(({ root, stuck }) => [root, stuck]),
			[
				['m39', 'bottom'],
				['m41', 'bottom'],
			],
		);
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m39"] button')
			.click();
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m39"]')
			.waitFor({ state: 'detached' });
		await page.locator('[data-terminay-bot-thread]').waitFor();
		const [rest] = await pinBoxes(page);
		assert.deepEqual([rest.root, rest.stuck], ['m41', 'bottom']);
		const gap = await page.evaluate(() => {
			const scroller = document.querySelector('.bots-msgs');
			const bar = document.querySelector(
				'.bots-msgs [data-terminay-bot-row="m39"] [data-terminay-bot-thread-replies]',
			);
			return (
				scroller.getBoundingClientRect().top +
				scroller.clientHeight -
				bar.getBoundingClientRect().bottom
			);
		});
		assert.ok(gap >= h - 1, `m39's reply bar is above m41's pin: ${gap}`);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Pressing an unread thread pin
// @covers terminay-bots: Message fill, selection and focus ring
test('opening a thread from the message menu, or clearing unreads, takes its pin away', async () => {
	const page = await open(pinnedThreads());
	try {
		await page.locator('.bots-pin').nth(1).waitFor();
		await pinBoxes(page, 1e6);
		// m41 is above the view; open its thread from its menu.
		const row = page.locator('.bots-msgs [data-terminay-bot-row="m41"]');
		await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await row.locator('.bots-msg__body--plain').click({ button: 'right' });
		await page.getByRole('menuitem', { name: 'Reply in thread' }).click();
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m41"]')
			.waitFor({ state: 'detached' });
		// The open thread's row keeps its fill with the pointer elsewhere.
		await page.mouse.move(1, 1);
		assert.equal(await row.getAttribute('data-thread-open'), 'true');
		await page.waitForTimeout(150);
		assert.ok(!(await row.locator('[data-terminay-bot-toolbar]').isVisible()));
		const fill = await row.evaluate(
			(el) => getComputedStyle(el).backgroundColor,
		);
		assert.notEqual(fill, 'rgba(0, 0, 0, 0)');
		// Clear all unreads takes the last pin.
		await botMenu(page, 'unreads');
		await page.locator('.bots-pin').waitFor({ state: 'detached' });
		assert.equal(
			await page.locator('[data-terminay-bot-unread-threads]').textContent(),
			'',
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: A stuck pin says which message
// @covers terminay-bots: The toolbar's actions
test('a stuck pin for a bot root that is only an image names the bot and reads Image', async () => {
	const rows = [
		{
			author: 'bot',
			text: '',
			attachments: [
				{ id: 'a1', name: 'chart.png', mime: 'image/png', size: 10 },
			],
			thread: {
				replyCount: 1,
				lastReplyAt: 0,
				lastReplySequence: 22,
				lastBotReplySequence: 22,
				authors: ['bot'],
			},
		},
	];
	for (let index = 0; index < 20; index += 1)
		rows.push({ author: 'bot', text: `Later message ${index}. `.repeat(10) });
	rows.push({ author: 'bot', threadId: 'm1', text: 'About the chart' });
	const page = await open(
		TAB({ messages: { [BIRD]: rows }, botReads: { [BIRD]: 21 } }),
	);
	try {
		const pin = page.locator('.bots-pin[data-terminay-bot-thread-root="m1"]');
		await pin.waitFor();
		const [box] = await pinBoxes(page, 1e6);
		assert.equal(box.stuck, 'top');
		assert.equal(await pin.locator('.bots-pin__text').textContent(), 'Image');
		assert.notEqual(await pin.locator('.bots-pin__who').textContent(), 'You');
		// The root has no text, so its toolbar offers no Quote.
		assert.equal(
			await page.locator('[data-terminay-bot-quote="m1"]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: A reply bar says whether it is new
test('a read reply bar is quiet and a new one is accent, bold and says new', async () => {
	const page = await open(pinnedThreads());
	try {
		const pin = page.locator(
			'.bots-pin[data-terminay-bot-thread-root="m39"] .bots-replies__count',
		);
		await pin.waitFor();
		const style = (locator) =>
			locator.evaluate((el) => {
				const s = getComputedStyle(el);
				return { color: s.color, weight: s.fontWeight };
			});
		const fresh = await style(pin);
		assert.equal(fresh.weight, '600');
		await page
			.locator('.bots-pin[data-terminay-bot-thread-root="m39"] button')
			.click();
		const read = page.locator(
			'.bots-msgs [data-terminay-bot-row="m39"] .bots-replies__count',
		);
		await read.waitFor();
		assert.equal(await read.textContent(), '1 reply');
		const quiet = await style(read);
		assert.equal(quiet.weight, '400');
		assert.notEqual(quiet.color, fresh.color);
		const time = await page
			.locator('.bots-msgs [data-terminay-bot-row="m39"] .bots-replies__time')
			.evaluate((el) => getComputedStyle(el).color);
		assert.equal(quiet.color, time);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Message hover toolbar
// @covers terminay-bots: The toolbar's actions
// @covers terminay-bots: A message's avatar sits on its header line
test('a message shows its toolbar as a tab on its top edge on hover, and More opens its menu joined to it', async () => {
	const page = await open(pinnedThreads());
	try {
		const row = page.locator('.bots-msgs [data-terminay-bot-row="m42"]');
		await row.waitFor();
		await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const toolbar = row.locator('[data-terminay-bot-toolbar]');
		assert.ok(!(await toolbar.isVisible()));
		await row.hover();
		await toolbar.waitFor();
		const [bar, box, body] = await Promise.all([
			toolbar.boundingBox(),
			row.boundingBox(),
			row.locator('.bots-msg__body').boundingBox(),
		]);
		assert.ok(
			Math.abs(bar.y + bar.height - box.y) < 1,
			'the tab ends on the row top',
		);
		assert.ok(bar.y + bar.height <= body.y, 'the tab covers none of the text');
		assert.equal(
			await toolbar.getByRole('button', { name: 'Reply in thread' }).count(),
			1,
		);
		// Its fill is the row's, opaque (once the row's fade has finished).
		await page.waitForTimeout(250);
		const fills = await row.evaluate((el) => [
			getComputedStyle(el).backgroundColor,
			getComputedStyle(el.querySelector('.bots-msg__toolbar')).backgroundColor,
		]);
		assert.equal(fills[0], fills[1]);
		assert.doesNotMatch(fills[0], /rgba\(.*, 0(\.\d+)?\)$/);
		await assertMarksCentred(page);
		await shot(page, 'message-toolbar');

		await toolbar.getByRole('button', { name: 'More actions' }).click();
		const menu = page.locator('.context-menu--joined');
		await menu.waitFor();
		assert.deepEqual(
			await menu.locator('.context-menu__item').allTextContents(),
			['Quote', 'Reply in thread', 'Edit message', 'Delete message'],
		);
		assert.equal(await row.getAttribute('data-menu-open'), 'true');
		// Joined as one shape: flush under More, its end on More's end (rule 27).
		const join = await page.evaluate(() => {
			const more = document.querySelector('[data-terminay-bot-more="m42"]');
			const box = more.getBoundingClientRect();
			const at = document
				.querySelector('.context-menu--joined')
				.closest('.tds-menu')
				.getBoundingClientRect();
			return {
				joined: more.getAttribute('data-joined'),
				gap: Math.round(at.top - box.bottom),
				end: Math.round(at.right - box.right),
				radius: getComputedStyle(more).borderBottomLeftRadius,
			};
		});
		assert.deepEqual(join, {
			joined: 'bottom',
			gap: -1,
			end: 0,
			radius: '0px',
		});
		await page.mouse.move(0, 0);
		assert.ok(
			await toolbar.isVisible(),
			'the toolbar stays while its menu is open',
		);
		await shot(page, 'message-more-menu');
		await page.keyboard.press('Escape');
		await menu.waitFor({ state: 'detached' });
		assert.equal(await row.getAttribute('data-menu-open'), null);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Message hover toolbar
// @covers terminay-bots: Message fill, selection and focus ring
test('the toolbar sits inside a message with no room above it, and hides while text is dragged', async () => {
	const page = await open(pinnedThreads());
	try {
		await page.locator('.bots-pin').nth(1).waitFor();
		// Scrolled near the end, m48 starts just under the two stuck pins.
		const [{ height }] = await pinBoxes(page, 1e6);
		const row = page.locator('.bots-msgs [data-terminay-bot-row="m48"]');
		await row.evaluate(
			(el, below) => {
				const scroller = document.querySelector('.bots-msgs');
				scroller.scrollTop +=
					el.getBoundingClientRect().top -
					scroller.getBoundingClientRect().top -
					below;
			},
			2 * height + 6,
		);
		await pinBoxes(page);
		await row.hover();
		const toolbar = row.locator('[data-terminay-bot-toolbar]');
		await toolbar.waitFor();
		assert.equal(await row.getAttribute('data-toolbar'), 'inside');
		const [bar, box] = await Promise.all([
			toolbar.boundingBox(),
			row.boundingBox(),
		]);
		assert.ok(bar.y >= box.y, 'inside the row');

		// Pressing in the text and dragging hides every toolbar until release.
		const text = await row.locator('.bots-msg__body').boundingBox();
		await page.mouse.move(text.x + 4, text.y + 4);
		await page.mouse.down();
		await page.mouse.move(text.x + 80, text.y + 10);
		assert.ok(!(await toolbar.isVisible()), 'hidden while selecting');
		await page.mouse.up();
		assert.ok(await toolbar.isVisible(), 'back once released');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Message hover toolbar
test('keyboard focus on a message shows its toolbar, which Tab reaches next', async () => {
	const page = await open(pinnedThreads());
	try {
		const bot = page.locator('.bots-msgs [data-terminay-bot-row="m40"]');
		const user = page.locator('.bots-msgs [data-terminay-bot-row="m41"]');
		await bot.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await bot.locator('.bots-md').focus();
		// Tab on, through the bot message's tools, to your message.
		let reached = false;
		for (let step = 0; step < 6 && !reached; step += 1) {
			await page.keyboard.press('Tab');
			reached = await user.evaluate((el) => el === document.activeElement);
		}
		assert.ok(reached, 'Tab reaches your message');
		const toolbar = user.locator('[data-terminay-bot-toolbar]');
		assert.ok(
			await toolbar.isVisible(),
			'your focused message shows its toolbar',
		);
		assert.equal(
			await user.evaluate((el) => getComputedStyle(el).outlineStyle),
			'solid',
		);
		await page.keyboard.press('Tab');
		assert.equal(
			await page.evaluate(() =>
				document.activeElement?.getAttribute(
					'data-terminay-bot-reply-in-thread',
				),
			),
			'm41',
		);
	} finally {
		await page.close();
	}
});

// @covers bot-message-log: Quote in the message menu
// @covers terminay-bots: The toolbar's actions
test('a thread reply offers Quote and More, Quote takes the selection, and a reply with no text offers no Quote', async () => {
	const page = await open(
		TAB({
			messages: {
				[BIRD]: [
					{
						author: 'user',
						text: 'Where are the logs?',
						thread: {
							replyCount: 2,
							lastReplyAt: 0,
							lastReplySequence: 3,
							lastBotReplySequence: 3,
							authors: ['bot'],
						},
					},
					{
						author: 'bot',
						threadId: 'm1',
						text: 'They are in the build folder',
					},
					{
						author: 'bot',
						threadId: 'm1',
						text: '',
						attachments: [
							{ id: 'a1', name: 'shot.png', mime: 'image/png', size: 10 },
						],
					},
				],
			},
		}),
	);
	try {
		await page.locator('[data-terminay-bot-thread-replies]').first().click();
		const panel = page.locator('[data-terminay-bot-thread]');
		const reply = panel.locator('[data-terminay-bot-row="m2"]');
		await reply.waitFor();
		await reply.hover();
		const toolbar = reply.locator('[data-terminay-bot-toolbar]');
		await toolbar.waitFor();
		assert.deepEqual(
			await toolbar
				.getByRole('button')
				.evaluateAll((buttons) =>
					buttons.map((b) => b.textContent || b.getAttribute('aria-label')),
				),
			['Quote', 'More actions'],
		);
		// Select "build folder" inside the reply, then press Quote.
		await reply.locator('.bots-md').evaluate((body) => {
			const text = body.querySelector('p')?.firstChild ?? body.firstChild;
			const at = text.textContent.indexOf('build folder');
			const range = document.createRange();
			range.setStart(text, at);
			range.setEnd(text, at + 'build folder'.length);
			getSelection().removeAllRanges();
			getSelection().addRange(range);
		});
		await toolbar.getByRole('button', { name: 'Quote' }).click();
		await page.waitForFunction(() =>
			document
				.querySelector('[data-terminay-bot-thread] textarea')
				?.value.startsWith('> build folder'),
		);
		// The reply that is only an image has no Quote.
		const image = panel.locator('[data-terminay-bot-row="m3"]');
		await image.hover();
		const imageTools = image.locator('[data-terminay-bot-toolbar]');
		await imageTools.waitFor();
		assert.equal(
			await imageTools.getByRole('button', { name: 'Quote' }).count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: The toolbar on touch
// @covers terminay-bots: A message's avatar sits on its header line
test('on a touch screen every message shows More at the end of its header line, and pins are a touch target tall', async () => {
	const page = await open(
		pinnedThreads(),
		{ width: 390, height: 760 },
		{ hasTouch: true },
	);
	try {
		await page.locator('.bots-pin').nth(1).waitFor();
		const rows = page.locator('.bots-msgs [data-terminay-bot-row]');
		const count = await rows.count();
		assert.ok(count > 5);
		for (let index = 0; index < count; index += 1) {
			const more = rows
				.nth(index)
				.getByRole('button', { name: 'More actions' });
			await more.scrollIntoViewIfNeeded();
			assert.ok(await more.isVisible(), `row ${index} shows More`);
		}
		// Only More: Reply in thread and Quote are in its menu.
		assert.equal(
			await rows
				.first()
				.getByRole('button', { name: 'Reply in thread' })
				.isVisible(),
			false,
		);
		const [pin] = await pinBoxes(page, 1e6);
		assert.ok(pin.height >= 44, `a pin is a touch target tall: ${pin.height}`);
		await shot(page, 'touch-390-pins');
		const row = page.locator('.bots-msgs [data-terminay-bot-row="m42"]');
		await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		await assertMarksCentred(page);
		await shot(page, 'touch-390-rows');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Message fill, selection and focus ring
// @covers terminay-bots: Your messages hang as a tinted row
test('a message shows the ring only for keyboard focus, and the user row is tinted with a person avatar', async () => {
	const page = await open(pinnedThreads());
	try {
		const user = page.locator('.bots-msgs [data-terminay-bot-row="m41"]');
		const bot = page.locator('.bots-msgs [data-terminay-bot-row="m42"]');
		await user.scrollIntoViewIfNeeded();
		const look = (locator) =>
			locator.evaluate((el) => ({
				background: getComputedStyle(el).backgroundColor,
				outline: getComputedStyle(el).outlineStyle,
				text: el.querySelector('.bots-msg__main').getBoundingClientRect().left,
			}));
		const [theirs, mine] = await Promise.all([look(bot), look(user)]);
		assert.notEqual(mine.background, theirs.background, 'your row is tinted');
		assert.equal(mine.text, theirs.text, 'both on one ruler');
		assert.equal(await user.locator('.bots-msg__you svg').count(), 1);

		const body = bot.locator('.bots-msg__body');
		await body.click();
		assert.equal((await look(bot)).outline, 'none', 'a click draws no ring');
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		assert.equal((await look(bot)).outline, 'solid', 'the keyboard does');
	} finally {
		await page.close();
	}
});

// @covers terminay-bots: Bot menu
// @covers terminay-bots: Clearing all unreads
test('the bot menu clears every unread, stops every session, and offers Clear chat and tool calls only in Chat', async () => {
	// This device left Chat after the first message; three have come since.
	const page = await open(
		TAB({ messages: { [BIRD]: HISTORY(4) }, botReads: { [BIRD]: 1 } }),
	);
	try {
		await page.locator('[data-terminay-bot-unread]').waitFor();
		await page.locator('[data-terminay-bot-menu]').click();
		const labels = await page
			.locator('[data-terminay-bot-menu-item]')
			.evaluateAll((items) =>
				items.map((el) => el.dataset.terminayBotMenuItem),
			);
		assert.deepEqual(labels, [
			'settings',
			'unreads',
			'tool-calls',
			'stop',
			'availability',
			'clear',
		]);
		await page.keyboard.press('Escape');

		// Clear all unreads takes the divider away and acknowledges every post.
		await botMenu(page, 'unreads');
		await page
			.locator('[data-terminay-bot-unread]')
			.waitFor({ state: 'detached' });
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.command' &&
					c.args[0] === 'bots.messages.acknowledge' &&
					c.args[1].throughSequence >= 4,
			),
		);

		// Stop all sessions stops each active session.
		await botMenu(page, 'stop');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'control'),
		);
		assert.deepEqual(
			(await calls(page, 'control')).map((c) => c.args),
			[[BIRD, 's1', 'stop']],
		);
		await botMenu(page, 'settings');
		await page.locator('[data-terminay-bot-menu]').click();
		assert.deepEqual(
			await page
				.locator('[data-terminay-bot-menu-item]')
				.evaluateAll((items) =>
					items.map((el) => el.dataset.terminayBotMenuItem),
				),
			['chat', 'stop', 'availability'],
		);
		await page.keyboard.press('Escape');
	} finally {
		await page.close();
	}
});

// bot-bookmarks: the message menu bookmarks, renames and removes, the mark
// shows it, and the Bookmarks place lists it.
function bookmarkChat() {
	return TAB({
		messages: {
			[BIRD]: [
				{ author: 'user', text: 'When do we ship?' },
				{
					author: 'bot',
					text: 'Deploy notes for Friday: tag, build, announce.',
				},
			],
		},
		bookmarks: [],
	});
}

async function messageMenu(page, id) {
	const row = page.locator(`.bots-msgs [data-terminay-bot-row="${id}"]`);
	await row.waitFor();
	await row.hover();
	await row
		.locator('[data-terminay-bot-toolbar]')
		.getByRole('button', { name: 'More actions' })
		.click();
	const menu = page.locator('.context-menu--joined');
	await menu.waitFor();
	return menu;
}

// @covers bot-bookmarks: Bookmarking from the message menu
test('a message is bookmarked, renamed and removed from its menu, and marked while bookmarked', async () => {
	const page = await open(bookmarkChat());
	try {
		let menu = await messageMenu(page, 'm2');
		assert.deepEqual(
			await menu.locator('.context-menu__item').allTextContents(),
			[
				'Quote',
				'Reply in thread',
				'Bookmark…',
				'Edit message',
				'Delete message',
			],
		);
		await menu.getByText('Bookmark…').click();
		const dialog = page.locator('[data-terminay-bot-bookmark-dialog="create"]');
		await dialog.waitFor();
		assert.equal(
			await dialog.getByRole('heading').textContent(),
			'Bookmark message',
		);
		const name = dialog.locator('[data-terminay-bot-bookmark-name]');
		assert.equal(
			await name.getAttribute('placeholder'),
			'Deploy notes for Friday: tag, build, announce.',
		);
		assert.deepEqual(
			await dialog.locator('.tds-dialog-actions button').allTextContents(),
			['Cancel', 'Bookmark'],
		);
		await shot(page, 'bookmark-dialog');
		// Too long a name is refused in the dialog, which stays open.
		await name.fill('x'.repeat(81));
		await name.press('Enter');
		await dialog
			.getByText('Bookmark name is too long; use at most 80 characters')
			.waitFor();
		await name.fill('  Friday   deploy ');
		await name.press('Enter');
		await dialog.waitFor({ state: 'detached' });
		const mark = page.locator(
			'.bots-msgs [data-terminay-bot-row="m2"] [data-terminay-bot-bookmark]',
		);
		await mark.waitFor();
		assert.equal(
			await mark.getAttribute('aria-label'),
			'Bookmarked: Friday deploy',
		);
		const saved = await page.evaluate(() => window.__bookmarks());
		assert.equal(saved.length, 1);
		assert.equal(saved[0].name, 'Friday deploy');
		await shot(page, 'bookmark-mark');

		// Bookmarked: Rename and Remove take Bookmark's place.
		menu = await messageMenu(page, 'm2');
		assert.deepEqual(
			await menu.locator('.context-menu__item').allTextContents(),
			[
				'Quote',
				'Reply in thread',
				'Rename bookmark…',
				'Remove bookmark',
				'Edit message',
				'Delete message',
			],
		);
		await menu.getByText('Rename bookmark…').click();
		const rename = page.locator('[data-terminay-bot-bookmark-dialog="rename"]');
		await rename.waitFor();
		assert.equal(
			await rename.locator('[data-terminay-bot-bookmark-name]').inputValue(),
			'Friday deploy',
		);
		// Escape closes only the dialog.
		await page.keyboard.press('Escape');
		await rename.waitFor({ state: 'detached' });
		menu = await messageMenu(page, 'm2');
		await menu.getByText('Rename bookmark…').click();
		await rename.locator('[data-terminay-bot-bookmark-name]').fill('');
		await rename.getByRole('button', { name: 'Save' }).click();
		await rename.waitFor({ state: 'detached' });
		await page.waitForFunction(
			() =>
				document
					.querySelector(
						'.bots-msgs [data-terminay-bot-row="m2"] [data-terminay-bot-bookmark]',
					)
					?.getAttribute('aria-label') === 'Bookmarked',
		);

		// Remove leaves at once and offers Undo; Undo brings it back untold.
		menu = await messageMenu(page, 'm2');
		await menu.getByText('Remove bookmark').click();
		await mark.waitFor({ state: 'detached' });
		await page.getByRole('button', { name: 'Undo' }).click();
		await mark.waitFor();
		assert.equal((await page.evaluate(() => window.__bookmarks())).length, 1);
		// The other message offers Bookmark…, and a user's post can be bookmarked too.
		menu = await messageMenu(page, 'm1');
		assert.ok(
			(await menu.locator('.context-menu__item').allTextContents()).includes(
				'Bookmark…',
			),
		);
		await page.keyboard.press('Escape');
	} finally {
		await page.close();
	}
});

// @covers bot-bookmarks: A bot's Bookmarks list
test("the Bookmarks place lists a bot's bookmarks, opens one in Chat and renames from its More menu", async () => {
	const scenario = bookmarkChat();
	scenario.bookmarks = [
		{
			botId: BIRD,
			messageId: 'm2',
			name: 'Friday deploy',
			excerpt: 'Deploy notes for Friday: tag, build, announce.',
			author: 'bot',
			thread: false,
			postedAt: 0,
			createdAt: 1,
			updatedAt: 1,
		},
	];
	const page = await open(scenario);
	try {
		// The rail's Shortcuts carry Bookmarks with its count.
		const rail = page.locator('[data-terminay-bot-rail-bookmarks]');
		await rail.waitFor();
		assert.equal(
			await rail.getAttribute('data-terminay-bot-rail-bookmarks'),
			'1',
		);
		await rail.locator('.tds-row-press').click();
		const panel = page.locator('[data-terminay-bot-panel="bookmarks"]');
		await panel.waitFor();
		const row = panel.locator('[data-terminay-bot-bookmark-row="m2"]');
		await row.waitFor();
		assert.match(await row.textContent(), /Friday deploy/);
		assert.match(await row.textContent(), /Deploy notes for Friday/);
		await shot(page, 'bookmarks-place');
		await panel.locator('[data-terminay-bot-bookmark-more="m2"]').click();
		await page.getByRole('menuitem', { name: 'Rename bookmark…' }).click();
		const rename = page.locator('[data-terminay-bot-bookmark-dialog="rename"]');
		await rename.locator('[data-terminay-bot-bookmark-name]').fill('Ship day');
		await rename.getByRole('button', { name: 'Save' }).click();
		await row.getByText('Ship day').waitFor();
		// A row opens its message in Chat, highlighted.
		await row.locator('.tds-row-press').click();
		await page
			.locator('.bots-msgs [data-terminay-message-key="m2"].bots-msg--focus')
			.waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-bookmarks: Clients offer bookmarks only where the server keeps them
test('a server that does not keep bookmarks offers no bookmark controls', async () => {
	const scenario = bookmarkChat();
	delete scenario.bookmarks;
	const page = await open(scenario);
	try {
		const menu = await messageMenu(page, 'm2');
		const items = await menu.locator('.context-menu__item').allTextContents();
		assert.ok(!items.some((item) => /bookmark/i.test(item)));
		await page.keyboard.press('Escape');
		assert.equal(
			await page.locator('[data-terminay-bot-rail-bookmarks]').count(),
			0,
		);
	} finally {
		await page.close();
	}
});

// @covers bot-bookmarks: Opening a bookmark
test('opening a reply bookmark opens its thread, loads older replies and highlights it; a thread bookmark opens its thread; a gone message says so', async () => {
	// m1 is a root with 40 replies (m2–m41): the panel's first page holds the
	// last 25, so m2 needs older pages.
	const rows = [
		{
			author: 'user',
			text: 'Release plan',
			thread: {
				replyCount: 40,
				lastReplyAt: 0,
				lastReplySequence: 41,
				lastBotReplySequence: 41,
				authors: ['bot'],
			},
		},
	];
	for (let index = 0; index < 40; index += 1)
		rows.push({ author: 'bot', threadId: 'm1', text: `Step ${index + 1}` });
	const at = (messageId, extra = {}) => ({
		botId: BIRD,
		messageId,
		name: '',
		excerpt: messageId === 'm1' ? 'Release plan' : 'Step 1',
		author: messageId === 'm1' ? 'user' : 'bot',
		thread: false,
		postedAt: 0,
		createdAt: 1,
		updatedAt: 1,
		...extra,
	});
	const page = await open(
		TAB({
			messages: { [BIRD]: rows },
			bookmarks: [
				at('m2', { threadId: 'm1', name: 'First step', createdAt: 3 }),
				at('m1', { thread: true, createdAt: 2 }),
				at('m99', { excerpt: 'Gone', createdAt: 1 }),
			],
		}),
	);
	try {
		const place = async () => {
			await page
				.locator('[data-terminay-bot-rail-bookmarks] .tds-row-press')
				.click();
			await page.locator('[data-terminay-bot-panel="bookmarks"]').waitFor();
		};
		await place();
		await page
			.locator('[data-terminay-bot-bookmark-row="m2"] .tds-row-press')
			.click();
		const panel = page.locator('[data-terminay-bot-thread="m1"]');
		await panel.waitFor();
		await panel
			.locator('[data-terminay-message-key="m2"].bots-msg--focus')
			.waitFor();
		// The reply's mark shows in the panel too.
		assert.equal(
			await panel
				.locator(
					'[data-terminay-bot-bookmark][aria-label="Bookmarked: First step"]',
				)
				.count(),
			1,
		);
		await shot(page, 'bookmark-open-reply');
		await page.keyboard.press('Escape');
		await panel.waitFor({ state: 'detached' });

		await place();
		await page
			.locator('[data-terminay-bot-bookmark-row="m1"] .tds-row-press')
			.click();
		await panel.waitFor();
		await page
			.locator('.bots-msgs [data-terminay-message-key="m1"].bots-msg--focus')
			.waitFor();
		await page.keyboard.press('Escape');
		await panel.waitFor({ state: 'detached' });

		// A bookmark whose message has gone brings Chat forward and says so.
		await place();
		await page
			.locator('[data-terminay-bot-bookmark-row="m99"] .tds-row-press')
			.click();
		await page.getByText('That message no longer exists.').waitFor();
	} finally {
		await page.close();
	}
});

const IME_KEY_CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 };

/**
 * Sends one keydown to whatever has focus (focusing `field` first while it is
 * there, unless `refocus` is false), and says whether a handler prevented its default action.
 * `keyCode` is read-only on a constructed event, so it is defined on the
 * instance.
 */
async function imeKey(field, name, { isComposing = false, keyCode, refocus = true } = {}) {
	if (refocus && (await field.count()) > 0) await field.focus();
	return field.page().evaluate(
		({ name, isComposing, keyCode }) => {
			const event = new KeyboardEvent('keydown', {
				key: name,
				code: name,
				isComposing,
				bubbles: true,
				cancelable: true,
			});
			Object.defineProperty(event, 'keyCode', { value: keyCode });
			(document.activeElement ?? document.body).dispatchEvent(event);
			return event.defaultPrevented;
		},
		{ name, isComposing, keyCode: keyCode ?? IME_KEY_CODES[name] ?? 0 },
	);
}

/**
 * The key as an IME composing text sends it: once with only the standard
 * flag and the key's own code, once with only the legacy 229 code. Says
 * whether each had its default action prevented: neither may be.
 */
async function composing(field, name) {
	const prevented = [];
	// Sent to whatever has focus without moving it back, so a key that took
	// focus away shows in the test's own focus check.
	for (const signal of [{ isComposing: true }, { keyCode: 229 }])
		prevented.push(await imeKey(field, name, { ...signal, refocus: false }));
	// Long enough for a save or close that was going to happen to have done so.
	await field.page().waitForTimeout(200);
	return prevented;
}

const UNTOUCHED = [false, false];

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('the trigger editor neither saves nor hides on keys that end a composition', async () => {
	const page = await configure('triggers');
	try {
		await page.locator('[data-terminay-bot-trigger-new]').click();
		const editor = page.locator('[data-terminay-bot-trigger-editor]');
		const name = editor.locator('[data-terminay-bot-trigger-field="name"]');
		await name.fill('チケット');
		await editor
			.locator('[data-terminay-bot-trigger-field="prompt"]')
			.fill('Check tickets');
		await pick(editor, 'Source', 'every');
		await editor.locator('[data-terminay-bot-trigger-field="every"]').fill('5');
		await name.focus();
		const prevented = [
			...(await composing(name, 'Enter')),
			...(await composing(name, 'Escape')),
		];
		assert.deepEqual(
			{
				saves: (await calls(page, 'createTrigger')).length,
				shown: await editor.isVisible(),
				prevented,
			},
			{ saves: 0, shown: true, prevented: [...UNTOUCHED, ...UNTOUCHED] },
		);
		await imeKey(name, 'Enter');
		await page.waitForFunction(() =>
			window.__calls.some((c) => c.op === 'createTrigger'),
		);
		// Outside composition, Escape hides the editor.
		await page.locator('[data-terminay-bot-trigger-new]').click();
		await imeKey(
			page.locator('[data-terminay-bot-trigger-field="name"]'),
			'Escape',
		);
		await editor.waitFor({ state: 'hidden' });
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a composing Escape keeps the message being edited', async () => {
	const page = await open(bookmarkChat());
	try {
		const menu = await messageMenu(page, 'm1');
		await menu.getByText('Edit message').click();
		const editor = page.getByRole('dialog', { name: 'Edit message' });
		const text = editor.getByRole('textbox', { name: 'Message text' });
		await text.fill('いつ出荷しますか');
		const prevented = await composing(text, 'Escape');
		assert.deepEqual(
			{ open: await editor.count(), prevented },
			{ open: 1, prevented: UNTOUCHED },
		);
		assert.equal(await text.inputValue(), 'いつ出荷しますか');
		await imeKey(text, 'Escape');
		await editor.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a composing Escape keeps the bookmark dialog open', async () => {
	const page = await open(bookmarkChat());
	try {
		const menu = await messageMenu(page, 'm2');
		await menu.getByText('Bookmark…').click();
		const dialog = page.locator('[data-terminay-bot-bookmark-dialog="create"]');
		const name = dialog.locator('[data-terminay-bot-bookmark-name]');
		await name.fill('金曜日');
		const prevented = await composing(name, 'Escape');
		assert.deepEqual(
			{ open: await dialog.count(), prevented },
			{ open: 1, prevented: UNTOUCHED },
		);
		assert.equal(await name.inputValue(), '金曜日');
		await imeKey(name, 'Escape');
		await dialog.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a composing Escape keeps the New bot dialog open', async () => {
	const page = await open(FLEET);
	try {
		await page.locator('[data-terminay-bots-new]').click();
		const dialog = page.locator('[data-terminay-bots-new-dialog]');
		const name = page.locator('[data-terminay-bots-new-name]');
		await name.fill('ミソサザイ');
		const prevented = await composing(name, 'Escape');
		assert.deepEqual(
			{ open: await dialog.count(), prevented },
			{ open: 1, prevented: UNTOUCHED },
		);
		assert.equal(await name.inputValue(), 'ミソサザイ');
		await imeKey(name, 'Escape');
		await dialog.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

const THREADED = () =>
	TAB({
		messages: {
			[BIRD]: [
				{
					author: 'user',
					text: 'Where are the logs?',
					thread: {
						replyCount: 1,
						lastReplyAt: 0,
						lastReplySequence: 2,
						lastBotReplySequence: 2,
						authors: ['bot'],
					},
				},
				{ author: 'bot', threadId: 'm1', text: 'In the build folder' },
			],
		},
		bookmarks: [],
	});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a composing Escape in a thread reply keeps the thread open', async () => {
	const page = await open(THREADED());
	try {
		await page.locator('[data-terminay-bot-thread-replies]').first().click();
		const panel = page.locator('[data-terminay-bot-thread]');
		const reply = panel.locator('textarea');
		await reply.fill('ありがとう');
		const prevented = await composing(reply, 'Escape');
		assert.deepEqual(
			{ open: await panel.count(), prevented },
			{ open: 1, prevented: UNTOUCHED },
		);
		assert.equal(await reply.inputValue(), 'ありがとう');
		await imeKey(reply, 'Escape');
		await panel.waitFor({ state: 'detached' });
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a composing Escape in a bookmark dialog over a thread closes neither', async () => {
	const page = await open(THREADED());
	try {
		await page.locator('[data-terminay-bot-thread-replies]').first().click();
		const panel = page.locator('[data-terminay-bot-thread]');
		const row = panel.locator('[data-terminay-bot-row="m2"]');
		await row.waitFor();
		await row.hover();
		await row
			.locator('[data-terminay-bot-toolbar]')
			.getByRole('button', { name: 'More actions' })
			.click();
		await page.locator('.context-menu--joined').getByText('Bookmark…').click();
		const dialog = page.locator('[data-terminay-bot-bookmark-dialog="create"]');
		const name = dialog.locator('[data-terminay-bot-bookmark-name]');
		await name.fill('ログ');
		const prevented = await composing(name, 'Escape');
		assert.deepEqual(
			{ dialog: await dialog.count(), thread: await panel.count(), prevented },
			{ dialog: 1, thread: 1, prevented: UNTOUCHED },
		);
		// Outside composition, Escape closes only the dialog.
		await imeKey(name, 'Escape');
		await dialog.waitFor({ state: 'detached' });
		assert.equal(await panel.count(), 1);
	} finally {
		await page.close();
	}
});

// bot-live-messages: a message's MDX, in the real sandbox proxy (ADR-0229). The
// page needs an address, so that it can frame the proxy and leave can be seen.
/** Chat with one bot post per entry, each with its MDX. Every request made is kept. */
async function openMdx(sources, { viewport, colorScheme = 'dark', proxy = true, posts, touch = false, mdxFailures } = {}) {
	const mdx = Object.fromEntries(
		await Promise.all(
			sources.map(async (source, index) => [`m${index + 1}`, await compileMessageMdx(source)]),
		),
	);
	const scenario = TAB({
		mdx,
		...(mdxFailures ? { mdxFailures } : {}),
		messages: {
			[BIRD]: sources.map((_, index) => ({
				text: `Post ${index + 1}`,
				mdxRevision: 1,
				createdAt: NOW - 60_000 * (sources.length - index),
				...posts?.[index],
			})),
		},
	});
	const page = await browser.newPage({ viewport: viewport ?? { width: 1280, height: 820 }, colorScheme, hasTouch: touch });
	page.setDefaultTimeout(10_000);
	const requests = [];
	await page.route('**/*', (route) => {
		const url = route.request().url();
		if (/^(data|blob):/.test(url)) return route.continue();
		if (url === 'http://terminay.test/') {
			const [page_, text] =
				colorScheme === 'light' ? ['#ffffff', '#1a1c20'] : ['#1a1c20', '#e8eaed'];
			return route.fulfill({
				contentType: 'text/html',
				body: `<!doctype html><style>html, body, #root { width: 100%; height: 100%; margin: 0; background: ${page_}; color: ${text}; font-family: sans-serif; }${css}</style><div id="root"></div>`,
			});
		}
		if (url === 'http://terminay.test/app-view.html' && proxy)
			return route.fulfill({ contentType: 'text/html', body: PROXY_PAGE });
		requests.push(url);
		return route.abort();
	});
	await page.goto('http://terminay.test/');
	await page.evaluate((s) => {
		window.__scenario = s;
		window.__openedLinks = [];
		window.open = (url) => {
			window.__openedLinks.push(url);
			return null;
		};
	}, scenario);
	await page.addScriptTag({ path: bundle, type: 'module' });
	const view = (id, scope = page) => {
		const holder = scope.locator(`[data-terminay-bot-row="${id}"] [data-terminay-message-mdx]`).first();
		return {
			holder,
			frame: holder.locator('iframe'),
			content: holder.locator('iframe').contentFrame().locator('iframe').contentFrame(),
		};
	};
	return { page, requests, view };
}
const edit = async (page, id, source) =>
	page.evaluate(([bird, message, change]) => window.__botEdits(bird, message, change), [
		BIRD,
		id,
		{ mdx: await compileMessageMdx(source) },
	]);
const heightOf = async (locator) => (await locator.boundingBox())?.height ?? 0;
async function until(check, what) {
	const end = Date.now() + 10_000;
	for (;;) {
		if (await check()) return;
		assert.ok(Date.now() < end, what);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}
const atEnd = (scroller) =>
	scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight <= 1);

const HELLO = `import { useState } from 'react'

export const Counter = () => {
  const [n, setN] = useState(0)
  return <button id="count" onClick={() => setN(n + 1)}>Pressed {n}</button>
}

<style>
  @keyframes drift { to { background-position: 200% 0 } }
  h1 { font-size: 40px; background: linear-gradient(90deg, #ff4d8d, #7c5cff, #21c7ff, #ff4d8d) 0 0 / 200%; background-clip: text; color: transparent; animation: drift 6s linear infinite }
  .card { border-radius: 16px; padding: 16px; background: linear-gradient(135deg, #2b1055, #7597de); color: white }
</style>

# Hello, world

<div className="card">

A card with **my own** CSS, and <a href="https://git.test/pulls/1353">PR #1353</a>.

</div>

<p id="string" style="color: rgb(1, 2, 3)">A string style</p>

<Counter />`;

// @covers bot-live-messages: A message renders its MDX as the bot wrote it
// @covers bot-live-messages: Message MDX has no network
// @covers bot-live-messages: Message MDX fits its message
// @covers bot-live-messages: A bot's edit is quiet
// @covers design-system: Content fills its pane
test('a message draws its MDX: styles, state, a link, and an edit in place, wide and on a phone', async () => {
	for (const [name, viewport] of [
		['wide', { width: 1280, height: 820 }],
		['phone', { width: 390, height: 844 }],
	]) {
		const { page, view } = await openMdx([HELLO], { viewport });
		try {
			const { holder, frame, content } = view('m1');
			const heading = content.locator('h1');
			await heading.waitFor();
			const drawn = await heading.evaluate((el) => {
				const style = getComputedStyle(el);
				return [style.backgroundImage.startsWith('linear-gradient'), style.animationName, style.fontSize];
			});
			assert.deepEqual(drawn, [true, 'drift', '40px']);
			assert.equal(await content.locator('.card strong').innerText(), 'my own');
			assert.equal(
				await content.locator('.card strong').evaluate((el) => getComputedStyle(el).color),
				'rgb(255, 255, 255)',
			);
			assert.equal(
				await content.locator('#string').evaluate((el) => getComputedStyle(el).color),
				'rgb(1, 2, 3)',
			);
			// The whole width of the message, and as tall as the content.
			await until(async () => (await frame.getAttribute('data-sized')) === 'true', 'sized');
			assert.equal(
				await content.locator('html').evaluate((el) => getComputedStyle(el).backgroundColor),
				'rgba(0, 0, 0, 0)',
			);
			const [outer, inner] = [await holder.boundingBox(), await frame.boundingBox()];
			assert.ok(Math.abs(outer.width - inner.width) <= 1, `${name}: ${outer.width} ${inner.width}`);
			assert.ok(outer.width > viewport.width * (name === 'phone' ? 0.6 : 0.4), `${name}: ${outer.width}`);
			const count = content.locator('#count');
			await count.click();
			await count.click();
			assert.equal(await count.innerText(), 'Pressed 2');
			await shot(page, `message-mdx-${name}`);

			await content.getByRole('link', { name: 'PR #1353' }).click();
			await page.waitForFunction(() => window.__openedLinks.length === 1);
			assert.deepEqual(await page.evaluate(() => window.__openedLinks), ['https://git.test/pulls/1353']);
			assert.equal(page.url(), 'http://terminay.test/');

			// New words leave the running content alone; new MDX replaces it.
			await page.evaluate((id) => window.__botEdits(id, 'm1', { text: 'New words' }), BIRD);
			await page.getByText('New words').waitFor();
			assert.equal(await count.innerText(), 'Pressed 2');
			await edit(page, 'm1', '# Second');
			await content.getByRole('heading', { name: 'Second' }).waitFor();
			assert.equal(await count.count(), 0);
			await page.evaluate((id) => window.__botEdits(id, 'm1', { mdx: null }), BIRD);
			await holder.waitFor({ state: 'detached' });
		} finally {
			await page.close();
		}
	}
});

// @covers bot-live-messages: A message renders its MDX as the bot wrote it
test('plain Markdown takes Terminay’s font and the colours of the appearance', async () => {
	for (const colorScheme of ['dark', 'light']) {
		const { page, view } = await openMdx(['# Title\n\n- one\n- two\n\nSome words.'], { colorScheme });
		try {
			const { content } = view('m1');
			await content.locator('li').first().waitFor();
			const style = await content.locator('h1').evaluate((el) => {
				const { color, fontFamily } = getComputedStyle(el);
				return { color, fontFamily, scheme: getComputedStyle(document.body).colorScheme };
			});
			assert.equal(style.scheme, colorScheme);
			style.back = colorScheme === 'dark' ? 'rgb(26, 28, 32)' : 'rgb(255, 255, 255)';
			assert.match(style.fontFamily, /Open Sans/);
			const light = (value) =>
				value.match(/[\d.]+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0);
			assert.ok(
				colorScheme === 'dark' ? light(style.color) > light(style.back) : light(style.color) < light(style.back),
				JSON.stringify({ colorScheme, ...style }),
			);
			await shot(page, `message-mdx-plain-${colorScheme}`);
		} finally {
			await page.close();
		}
	}
});

// @covers bot-live-messages: A message renders its MDX as the bot wrote it
test('content that throws says so in its own place', async () => {
	const { page, view } = await openMdx([
		"export const Bad = () => { throw new Error('no data') }\n\n<Bad />",
		"export const x = (() => { throw new Error('at load') })()\n\nhi",
		'# Fine',
	]);
	try {
		await view('m1').content.getByText('This content could not be shown: no data').waitFor();
		await view('m2').content.getByText('This content could not be shown: at load').waitFor();
		await view('m3').content.getByRole('heading', { name: 'Fine' }).waitFor();
		await page.getByText('Post 1').waitFor();
	} finally {
		await page.close();
	}
});

const inEffect = (body) =>
	`import { useEffect, useState } from 'react'\n\nexport const Run = () => {\n  const [said, say] = useState('running')\n  useEffect(() => { ${body} }, [])\n  return <p id="said">{said}</p>\n}\n\n<Run />`;

// @covers bot-live-messages: Message MDX runs in the app-view sandbox
// @covers bot-live-messages: Message MDX has no network
test('content cannot reach the app, the network, or act for the user', async () => {
	const { page, requests, view } = await openMdx([
		inEffect(`(async () => {
			const tried = []
			const attempt = async (name, work) => { try { await work(); tried.push(name + ' worked') } catch { tried.push(name + ' refused') } }
			await attempt('parent', () => parent.parent.document.title)
			await attempt('storage', () => localStorage.length)
			await attempt('fetch', () => fetch('https://outside.test/a'))
			await attempt('eval', () => (0, eval)('1'))
			const ask = (method, params) => new Promise((done) => {
				const id = method + Math.random()
				addEventListener('message', (event) => { if (event.data?.id === id) done(event.data.error ? 'refused' : 'worked') })
				parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*')
				setTimeout(() => done('ignored'), 1500)
			})
			tried.push('message ' + await ask('ui/message', { role: 'user', content: { type: 'text', text: 'hi' } }))
			tried.push('action ' + await ask('ui/message', { terminayBannerAction: { id: 'solve', values: {} } }))
			tried.push('link ' + await ask('ui/open-link', { url: 'https://outside.test/link' }))
			document.body.style.minHeight = '500px'
			say(tried.join(', ') + ', act ' + typeof terminay.act + ', done')
		})()`) + '\n\n<img src="https://outside.test/b.png" alt="" />\n\n<a id="js" href="javascript:void(window.ran = true)">js</a>',
	]);
	try {
		const { content, frame } = view('m1');
		const said = content.locator('#said');
		// Watched from outside: a test's look inside the frame counts there as the
		// user's gesture, and would open the link that nobody pressed.
		await until(async () => (await heightOf(frame)) >= 500, 'finished');
		assert.deepEqual(await page.evaluate(() => window.__openedLinks), []);
		assert.match(
			await said.innerText(),
			/^parent refused, storage refused, fetch refused, eval refused, message (refused|ignored), action (refused|ignored), link (refused|ignored), act undefined, done$/,
		);
		await content.locator('#js').click();
		assert.deepEqual(requests, []);
		assert.deepEqual(await page.evaluate(() => window.__openedLinks), []);
		assert.equal((await calls(page, 'transport.command')).filter((c) => /messages\.(post|send)|banner/.test(c.args[0])).length, 0);
		// Nothing of it is in the workspace page, and a message from elsewhere is ignored.
		const before = await heightOf(view('m1').frame);
		await page.evaluate(() => {
			const other = document.createElement('iframe');
			other.srcdoc = `<script>parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 900 } }, '*');parent.postMessage({ terminayProxy: { type: 'view-gone' } }, '*')</script>`;
			document.body.append(other);
			return new Promise((resolve) => other.addEventListener('load', () => setTimeout(resolve, 200)));
		});
		assert.equal(await heightOf(view('m1').frame), before);
		assert.equal(await page.evaluate(() => document.body.innerHTML.includes('outside.test')), false);
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Message MDX has no network
// @covers bot-live-messages: Only messages near the view run
test('content that leaves is removed until the bot changes it', async () => {
	const { page, view } = await openMdx([
		...Array.from({ length: 12 }, () => '<div style={{ height: 700 }}>tall</div>'),
		inEffect("setTimeout(() => { location.href = 'https://outside.test/away' }, 300)"),
	]);
	try {
		const last = view('m13');
		const note = last.holder.getByText('This content closed itself because it tried to leave.');
		await note.waitFor();
		assert.equal(await last.frame.count(), 0);
		await page.locator('.bots-msgs').hover();
		await page.locator('.bots-msgs').evaluate((el) => el.scrollTo(0, 0));
		await view('m1').content.getByText('tall').waitFor();
		await last.holder.scrollIntoViewIfNeeded();
		await note.waitFor();
		assert.equal(await last.frame.count(), 0);
		await edit(page, 'm13', '# Back');
		await last.content.getByRole('heading', { name: 'Back' }).waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Message MDX runs in the app-view sandbox
test('content that reaches for the keyboard leaves typing in the composer', async () => {
	const { page, view } = await openMdx([
		"import { useEffect } from 'react'\n\nexport const Grab = () => {\n  useEffect(() => { setTimeout(() => document.getElementById('field').focus(), 1500) }, [])\n  return <input id=\"field\" />\n}\n\n<Grab />",
	]);
	try {
		// Only this page is asked anything: a test's look inside the frame would
		// count there as the user's gesture.
		await view('m1').frame.waitFor({ state: 'attached' });
		const composer = page.locator('textarea[data-terminay-bot-composer]');
		await composer.focus();
		await page.waitForTimeout(2000);
		assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
		await page.keyboard.type('for the bot');
		assert.equal(await composer.inputValue(), 'for the bot');
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Message MDX fits its message
test('dragging up on a message’s MDX on a phone leaves the latest message', async () => {
	const { page, view } = await openMdx(
		Array.from({ length: 12 }, (_, index) => `<div style={{ height: 1000 }}>Block ${index + 1}</div>`),
		{ viewport: { width: 390, height: 844 }, touch: true },
	);
	try {
		const scroller = page.locator('.bots-msgs');
		await until(async () => (await heightOf(view('m12').frame)) >= 1000, 'drawn');
		await until(() => atEnd(scroller), 'at the end');
		const box = await scroller.boundingBox();
		const cdp = await page.context().newCDPSession(page);
		const touch = (type, y) =>
			cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
		const top = box.y + 80;
		await touch('touchStart', top);
		for (let y = 0; y <= 500; y += 20) await touch('touchMove', top + y);
		await touch('touchEnd');
		// The new content takes the old one's place without the message closing up.
		await scroller.evaluate((el) => {
			const frames = [...el.querySelectorAll('.bots-mdx')];
			window.shortest = Number.POSITIVE_INFINITY;
			new ResizeObserver(() => {
				window.shortest = Math.min(window.shortest, frames.at(-1).getBoundingClientRect().height);
			}).observe(frames.at(-1));
		});
		// Content that grows now would be followed, had Chat not seen the reader leave.
		await edit(page, 'm12', '<div style={{ height: 1150 }}>Longer</div>');
		await until(async () => (await heightOf(view('m12').frame)) >= 1150, 'grown');
		await page.waitForTimeout(300);
		assert.ok((await page.evaluate(() => window.shortest)) >= 1000, 'an edit does not close the message up');
		assert.ok(
			(await scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)) > 300,
			'Chat stays where the reader went',
		);
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: A message renders its MDX as the bot wrote it
test('a string style goes when its component takes it away, and a failed read is tried again', async () => {
	const { page, view } = await openMdx(
		[
			`import { useState } from 'react'\n\nexport const Panel = () => {\n  const [open, setOpen] = useState(false)\n  return <div><button id="open" onClick={() => setOpen(true)}>Open</button><p id="panel" style={open ? undefined : "display:none"}>Inside</p></div>\n}\n\n<Panel />`,
		],
		{ mdxFailures: 1 },
	);
	try {
		const { content } = view('m1');
		await content.locator('#open').click();
		await content.getByText('Inside').waitFor();
		assert.ok((await calls(page, 'transport.query')).filter((c) => c.args[0] === 'bots.messages.mdx').length >= 2);
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Message MDX runs in the app-view sandbox
test('a host without the sandbox shows the text and a note', async () => {
	const { page, view } = await openMdx(['# Hidden'], { proxy: false });
	try {
		await view('m1').holder.getByText('This content needs a sandboxed frame, which this host cannot run.').waitFor({ timeout: 20_000 });
		assert.equal(await view('m1').frame.count(), 0);
		await page.getByText('Post 1').waitFor();
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Message MDX fits its message
test('content is as tall as it is, to 1200 pixels, and never scrolls Chat sideways', async () => {
	const wide = `<table><tbody><tr>${'<td style={{ minWidth: 200 }}>cell</td>'.repeat(12)}</tr></tbody></table>`;
	const { page, view } = await openMdx(
		[
			'One line',
			wide,
			'<div id="tall" style={{ height: 3000 }}>top</div>\n\n<p id="end">The end</p>',
			'<style>\n#grow { height: calc(100vh + 50px) }\n</style>\n\n<div id="grow">growing</div>',
		],
		{ viewport: { width: 390, height: 844 } },
	);
	try {
		const scroller = page.locator('.bots-msgs');
		const grow = view('m4');
		await until(async () => (await heightOf(grow.frame)) === 1200, 'stops at 1200');
		// The end stays in view as the last message takes its height.
		await until(() => atEnd(scroller), 'at the end');

		const tall = view('m3');
		await tall.holder.scrollIntoViewIfNeeded();
		await until(async () => (await heightOf(tall.frame)) === 1200, 'capped');
		await tall.content.locator('#end').scrollIntoViewIfNeeded();
		assert.ok((await tall.content.locator('html').evaluate((el) => el.scrollTop)) > 1700);
		assert.equal(await heightOf(tall.frame), 1200);

		const table = view('m2');
		await table.holder.scrollIntoViewIfNeeded();
		await table.content.locator('table').waitFor();
		await until(async () => (await table.frame.getAttribute('data-sized')) === 'true', 'sized');
		const inside = await table.content.locator('html').evaluate((el) => {
			el.scrollLeft = 400;
			return { left: el.scrollLeft, over: el.scrollWidth > el.clientWidth };
		});
		assert.deepEqual(inside, { left: 400, over: true });
		assert.equal(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth), 0);

		const line = view('m1');
		await line.holder.scrollIntoViewIfNeeded();
		await line.content.getByText('One line').waitFor();
		await until(async () => {
			const height = await heightOf(line.frame);
			return height >= 16 && height <= 28;
		}, 'one line');
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: Only messages near the view run
test('only content near the view runs, it keeps its place, and a hidden tab keeps its state', async () => {
	const { page, view } = await openMdx(
		Array.from({ length: 30 }, (_, index) =>
			index === 29 ? HELLO : `<div style={{ height: 300 }}>Block ${index + 1}</div>`,
		),
	);
	try {
		const scroller = page.locator('.bots-msgs');
		const count = view('m30').content.locator('#count');
		await count.click();
		assert.equal(await view('m1').frame.count(), 0);
		const running = await page.locator('.bots-mdx__frame').count();
		assert.ok(running < 20, `${running} run`);

		await page.evaluate(() => window.__harness.setVisible(false));
		await page.waitForTimeout(300);
		await page.evaluate(() => window.__harness.setVisible(true));
		await until(async () => (await count.innerText()) === 'Pressed 1', 'the counter keeps its value');

		// Far away it stops and holds its height; back again it runs, in the same place.
		const total = () => scroller.evaluate((el) => el.scrollHeight);
		await scroller.hover();
		await page.mouse.wheel(0, -200);
		await scroller.evaluate((el) => el.scrollTo(0, 0));
		await view('m1').content.getByText('Block 1').waitFor();
		await until(async () => (await view('m30').frame.count()) === 0, 'the last stops');
		const held = await heightOf(view('m30').holder);
		assert.ok(held > 100, String(held));
		const before = await total();
		await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
		await count.waitFor();
		assert.equal(await count.innerText(), 'Pressed 0');
		await until(async () => Math.abs((await heightOf(view('m30').holder)) - held) <= 1, 'the same height');
		assert.ok(before >= (await total()) - 300 * 30);
	} finally {
		await page.close();
	}
});

// @covers bot-live-messages: A message renders its MDX as the bot wrote it
// @covers bot-live-messages: Message MDX fits its message
test('a thread draws the MDX of its root and replies, and stays at the latest reply', async () => {
	const { page, view } = await openMdx([HELLO, '<div style={{ height: 900 }}>Reply content</div>'], {
		posts: [{ thread: { replyCount: 1, lastReplyAt: NOW, lastReplySequence: 2, lastBotReplySequence: 2, authors: ['bot'] } }, { threadId: 'm1' }],
	});
	try {
		const row = page.locator('[data-terminay-bot-row="m1"]').first();
		await row.hover();
		await row.locator('[data-terminay-bot-reply-in-thread]').first().click();
		const panel = page.locator('[data-terminay-bot-thread]');
		await view('m2', panel).content.getByText('Reply content').waitFor();
		await until(async () => (await heightOf(view('m2', panel).frame)) >= 900, 'the reply takes its height');
		await until(() => atEnd(panel.locator('.bots-thread__body')), 'at the latest reply');
		await panel.locator('.bots-thread__body').evaluate((el) => el.scrollTo(0, 0));
		await view('m1', panel).content.locator('h1').waitFor();
		await shot(page, 'message-mdx-thread');
	} finally {
		await page.close();
	}
});

// workflow-owners and bot-workflows: a bot's workflows, and any workflow in a message.

const workflowView = (id, title, statuses, extra = {}) => {
	const steps = statuses.map((status, index) => ({
		id: `${id}-${index}`,
		title: `${title} step ${index + 1}`,
		prompt: '',
		icon: '',
		status,
		note: index === 0 ? 'seen twice' : '',
		after: index === 0 ? [] : [`${id}-${index - 1}`],
		startedAt: status === 'not_started' ? null : NOW - 60_000,
		endedAt: status === 'done' ? NOW - 30_000 : null,
	}));
	return {
		id,
		sessionId: '',
		owner: { kind: 'bot', botId: BIRD },
		projectId: '',
		endedAt: null,
		state: 'attached',
		resumeStepId: null,
		readyStepIds: [],
		unfinished: statuses.some((status) => status !== 'done'),
		workflow: {
			id,
			name: 'Issue',
			title,
			pullRequestUrl: extra.pullRequestUrl ?? '',
			openingPrompt: '',
			templateId: null,
			createdAt: NOW,
			steps,
		},
		...extra.view,
	};
};
const many = (done, total) =>
	Array.from({ length: total }, (_, index) =>
		index < done ? 'done' : index === done ? 'running' : 'not_started',
	);
const WORKING = [
	workflowView('wf-done', 'Old tidy', ['done', 'done']),
	workflowView('wf-1', '#1329 Connection status wording', many(11, 13), {
		pullRequestUrl: 'https://git.test/team/app/pulls/1377',
	}),
	workflowView('wf-2', '#1331 Login lockout', many(1, 4)),
];
const viewports = [
	['wide', { width: 1280, height: 820 }, {}],
	['phone', { width: 390, height: 844 }, { hasTouch: true }],
];

// @covers bot-workflows: A message shows a workflow
// @covers bot-workflows: A shown workflow opens to its steps
// @covers bot-workflows: A workflow that cannot be shown says so
// @covers workflow-owners: A workflow can name its pull request
test('a message shows workflows in place, follows them, opens their steps, and says when one is gone', async () => {
	const closed = workflowView('wf-terminal', 'From a terminal', ['done', 'running'], {
		view: { owner: { kind: 'terminal', sessionId: 'gone' }, sessionId: 'gone', endedAt: NOW - 1000 },
	});
	for (const [name, viewport, device] of viewports) {
		const page = await open(
			TAB({
				workflows: WORKING,
				unlistedWorkflows: [closed],
				messages: {
					[BIRD]: [
						{ text: 'Working on two.\n\nIssue 1:\n<workflow id="wf-1">\nIssue 2:\n<workflow id="wf-2">\nAfter both.', createdAt: NOW - 60_000 },
						{ text: 'Others: <workflow id="wf-terminal"/>\n<workflow id="wf-gone"></workflow>\n\n`<workflow id="wf-1">`', createdAt: NOW - 50_000 },
					],
				},
			}),
			viewport,
			device,
		);
		try {
			const one = page.locator('[data-workflow-embed="wf-1"]');
			await one.waitFor();
			const first = page.locator('[data-terminay-message-key="m1"]');
			assert.match(
				(await first.innerText()).replace(/\s+/g, ' '),
				/Working on two\. Issue 1: #1329 .* 11\/13 .*Issue 2: #1331 .* 1\/4 .*After both\./,
			);
			assert.match(await one.innerText(), /PR #1377/);
			assert.match(await one.innerText(), /#1329 Connection status wording step 12/);
			const second = page.locator('[data-terminay-message-key="m2"]');
			await second.locator('[data-workflow-embed="wf-terminal"]').waitFor();
			assert.match(await second.innerText(), /Ended/);
			assert.match(await second.innerText(), /This workflow is not available\./);
			assert.match(await second.innerText(), /<workflow id="wf-1">/);
			assert.equal(await second.locator('[data-workflow-embed]').count(), 2);
			await shot(page, `message-workflow-${name}`);

			// The steps open and close by keyboard, and the message is no wider.
			const toggle = one.getByRole('button', { name: /#1329/ });
			await toggle.focus();
			await page.keyboard.press('Enter');
			assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
			assert.equal(await one.locator('ol.workflow-embed__steps > li').count(), 13);
			assert.match(await one.innerText(), /seen twice/);
			const spill = await one.evaluate((node) => {
				let wide = 0;
				for (let at = node; at; at = at.parentElement)
					if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY))
						wide = Math.max(wide, at.scrollWidth - at.clientWidth);
				return wide;
			});
			assert.equal(spill, 0, name);
			await shot(page, `message-workflow-open-${name}`);
			await page.keyboard.press('Enter');
			assert.equal(await one.locator('ol.workflow-embed__steps').count(), 0);

			// A step done shows at once, with nothing said about the message.
			const before = await calls(page, 'server.command');
			await page.evaluate(
				(next) => window.__harness.setWorkflows(next),
				WORKING.map((view) => (view.id === 'wf-1' ? workflowView('wf-1', '#1329 Connection status wording', many(12, 13)) : view)),
			);
			await one.getByText('12/13').waitFor();
			assert.doesNotMatch(await first.innerText(), /edited/i);
			assert.deepEqual(await calls(page, 'server.command'), before);
			await page.evaluate(
				(next) => window.__harness.setWorkflows(next),
				WORKING.filter((view) => view.id !== 'wf-1'),
			);
			await first.getByText('This workflow is not available.').waitFor();
			assert.match(await first.innerText(), /Issue 2:[\s\S]*1\/4[\s\S]*After both\./);
		} finally {
			await page.close();
		}
	}
});

/** How many pixels of `locator` are not its top left one: 0 when nothing is drawn in it. */
async function ink(page, locator) {
	const png = (await locator.screenshot({ animations: 'disabled' })).toString('base64');
	return page.evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext('2d');
		context.drawImage(image, 0, 0);
		const { data: all } = context.getImageData(0, 0, image.width, image.height);
		let drawn = 0;
		for (let at = 0; at < all.length; at += 4)
			if ([0, 1, 2].some((part) => Math.abs(all[at + part] - all[part]) > 24)) drawn += 1;
		return drawn;
	}, png);
}

/** Points at each part of `card`: it all stays drawn, unmoved, under one steady tint,
 * which is off over its `others`. Answers the tint. */
async function pointAt(page, card, parts, others, name) {
	const face = card.locator('.workflow-embed__face');
	const fill = () => face.evaluate((node) => getComputedStyle(node).backgroundColor);
	await page.mouse.move(2, 2);
	await page.waitForTimeout(200);
	const rest = { ink: [], box: await card.boundingBox(), fill: await fill() };
	for (const part of parts) rest.ink.push(await ink(page, card.locator(part).first()));
	assert.ok(rest.ink.every((count) => count > 0), `${name}: ${rest.ink}`);
	await shot(page, `workflow-rest-${name}`);
	let tint;
	// Over the title, then over the dots, where the pointer is not on the button's own box.
	for (const part of ['.workflow-embed__title', '.workflow-embed__map']) {
		const box = await card.locator(part).boundingBox();
		const at = [box.x + box.width / 2, box.y + box.height / 2];
		await page.mouse.move(...at);
		await page.waitForTimeout(200);
		if (part === '.workflow-embed__title') await shot(page, `workflow-hover-${name}`);
		for (const [index, each] of parts.entries()) {
			const count = await ink(page, card.locator(each).first());
			assert.ok(count >= rest.ink[index] * 0.7, `${name}: ${each} is still drawn with the pointer over ${part}: ${count} of ${rest.ink[index]} pixels`);
		}
		for (const step of [1, 2, 3]) {
			await page.mouse.move(at[0] + step, at[1]);
			await page.waitForTimeout(50);
			tint = await fill();
			assert.notEqual(tint, rest.fill, `${name}: the tint stays on over ${part}, move ${step}`);
		}
		assert.deepEqual(await card.boundingBox(), rest.box, `${name}: it does not move`);
	}
	assert.equal(
		await card.locator('.workflow-embed__toggle').evaluate((node) => getComputedStyle(node).backgroundColor),
		'rgba(0, 0, 0, 0)',
		`${name}: the title has no fill of its own over the tint`,
	);
	const hollow = card.locator('.workflow-strip-dot').last();
	assert.equal(await hollow.evaluate((node) => getComputedStyle(node).fill), tint, `${name}: a step not started stays hollow`);
	for (const other of others) {
		const box = await card.locator(other).boundingBox();
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.waitForTimeout(50);
		assert.equal(await fill(), rest.fill, `${name}: no tint over ${other}, where a press does something else`);
	}
	return tint;
}

// @covers bot-workflows: Pointing at a shown workflow keeps it readable
test('pointing at a shown workflow keeps everything it shows, and it can be pressed anywhere', async () => {
	const pullRequest = 'https://git.test/team/app/pulls/1377';
	for (const theme of ['dark', 'light']) {
		const page = await open(
			TAB({
				workflows: WORKING,
				pullRequests: {
					[pullRequest]: {
						pullRequest: { number: 1377, title: 'Status wording', url: pullRequest, state: 'open' },
						checks: { failed: 2, passed: 1, pending: 0, skipped: 0, total: 3 },
					},
				},
				messages: { [BIRD]: [{ text: 'Working on two.\n<workflow id="wf-1">\n<workflow id="wf-2">', createdAt: NOW - 60_000 }] },
			}),
		);
		try {
			// The app's own rules for every button, which this one must not take a fill from.
			const app = await readFile('src/index.css', 'utf8');
			const rules = app.match(/^button:where\(:not\(\[class\*="tds-"\]\)\)[^{]*\{[^}]*\}/gm);
			assert.ok(rules?.some((rule) => rule.includes(':hover')));
			await page.addStyleTag({ content: rules.join('\n') });
			await page.evaluate((name) => {
				window.__pressed = [];
				window.open = (url) => void window.__pressed.push(url);
				for (const node of [document.documentElement, ...document.querySelectorAll('.tds-dark, [data-tds-theme]')]) {
					node.classList.remove('tds-dark');
					node.dataset.tdsTheme = name;
				}
			}, theme);
			const parts = ['.workflow-embed__title', '.workflow-embed__toggle > svg', '.workflow-embed__map', '.workflow-strip-now'];
			const card = page.locator('[data-workflow-embed="wf-1"]');
			await card.waitFor();
			const tint = await pointAt(page, card, [...parts, '.workflow-pr__link', '.workflow-pr__checks'], ['.workflow-pr__link', '.workflow-pr__checks'], `message-${theme}`);
			const message = await page.locator('.bots-msg', { has: card }).evaluate((node) => getComputedStyle(node).backgroundColor);
			const colour = (token) => page.evaluate((value) => {
				const probe = document.querySelector('.bots-ui').appendChild(document.createElement('i'));
				probe.style.background = `var(${value})`;
				const { backgroundColor } = getComputedStyle(probe);
				probe.remove();
				return backgroundColor;
			}, token);
			assert.equal(tint, await colour('--tds-selected'), theme);
			assert.notEqual(tint, message, `${theme}: the card stands out from the message pointed at`);

			// A press anywhere on it opens the steps, and another hides them.
			const expanded = () => card.locator('.workflow-embed__toggle').getAttribute('aria-expanded');
			const map = card.locator('.workflow-embed__map');
			for (const now of ['true', 'false']) {
				// The chat scrolls to keep its end in view as the steps open.
				await page.waitForTimeout(200);
				await map.evaluate((node) => node.scrollIntoView({ block: 'center' }));
				const box = await map.boundingBox();
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
				assert.equal(await expanded(), now, theme);
			}
			// Nothing covers the checks, whose tooltip gives every count.
			const checks = await card.locator('.workflow-pr__checks').boundingBox();
			const tip = await page.evaluate(
				([x, y]) => document.elementFromPoint(x, y)?.closest('[title]')?.getAttribute('title'),
				[checks.x + checks.width / 2, checks.y + checks.height / 2],
			);
			assert.match(tip ?? '', /2 failed.*1 passed/, theme);
			// The pull request is its own control.
			await card.locator('.workflow-pr__link').click();
			assert.deepEqual(await page.evaluate(() => window.__pressed), [pullRequest]);
			assert.equal(await expanded(), 'false');

			await botMenu(page, 'settings');
			await page.locator('[data-terminay-bot-config-tab="workflows"]').click();
			const row = page.locator('[data-terminay-bot-workflow="wf-2"]');
			await row.waitFor();
			const more = '.workflow-embed__head > :last-child';
			const pageTint = await pointAt(page, row.locator('[data-workflow-embed]'), [...parts, '.tds-status', more], [more], `page-${theme}`);
			assert.equal(pageTint, await colour('--tds-hover'), theme);
			await page.getByRole('button', { name: 'More for #1331 Login lockout' }).click();
			await page.locator('[data-terminay-bot-workflow-delete="wf-2"]').waitFor();
			assert.equal(await row.locator('.workflow-embed__toggle').getAttribute('aria-expanded'), 'false');
		} finally {
			await page.close();
		}
	}
});

// @covers bot-workflows: A bot's Workflows page
test('the Workflows page lists a bot’s own workflows, unfinished first, and deletes one after asking', async () => {
	for (const [name, viewport, device] of viewports) {
		const theirs = workflowView('wf-owl', 'Not mine', ['running'], { view: { owner: { kind: 'bot', botId: OWL } } });
		const page = await open(TAB({ workflows: [...WORKING, theirs] }), viewport, device);
		try {
			await botMenu(page, 'settings');
			const entry = page.locator('[data-terminay-bot-config-tab="workflows"]');
			await entry.waitFor();
			// A phone lists the places as rows, with the count beside the button.
			assert.match(await entry.evaluate((node) => (node.closest('.tds-row') ?? node).innerText), /Workflows\s*2/);
			await entry.click();
			const rows = page.locator('[data-terminay-bot-workflow]');
			await rows.first().waitFor();
			const ids = () => rows.evaluateAll((items) => items.map((item) => item.dataset.terminayBotWorkflow));
			assert.deepEqual(await ids(), ['wf-2', 'wf-1', 'wf-done']);
			assert.match(await rows.first().innerText(), /Working/);
			assert.match(await rows.last().innerText(), /Done/);
			await shot(page, `bot-workflows-${name}`);
			const remove = async (answer) => {
				await page.getByRole('button', { name: 'More for #1331 Login lockout' }).click();
				await page.locator('[data-terminay-bot-workflow-delete="wf-2"]').click();
				const dialog = page.getByRole('alertdialog');
				await dialog.waitFor();
				await dialog.getByRole('button', { name: answer, exact: true }).click();
			};
			await remove('Cancel');
			assert.equal((await calls(page, 'workflows.remove')).length, 0);
			await remove('Delete');
			await page.locator('[data-terminay-bot-workflow="wf-2"]').waitFor({ state: 'detached' });
			assert.deepEqual(await ids(), ['wf-1', 'wf-done']);
			await page.evaluate(() => window.__harness.setWorkflows([]));
			await page.getByText(/No workflows yet\./).waitFor();
			await shot(page, `bot-workflows-empty-${name}`);
		} finally {
			await page.close();
		}
	}
});

// @covers bot-workflows: A bot's Workflows page
test('the context rail lists unfinished workflows, and a server without workflows shows none', async () => {
	const page = await open(TAB({ workflows: WORKING }), { width: 1600, height: 900 });
	try {
		const rail = page.locator('[data-terminay-bot-rail-workflows]');
		await rail.waitFor();
		assert.equal(await rail.locator('li').count(), 2);
		assert.match(await rail.innerText(), /#1331 Login lockout[\s\S]*#1329/);
		await shot(page, 'bot-rail-workflows');
		await rail.locator('[data-terminay-bot-rail-workflow="wf-2"]').click();
		await page.locator('[data-terminay-bot-panel="workflows"]').waitFor();
	} finally {
		await page.close();
	}
	const without = await open(TAB(), { width: 1600, height: 900 });
	try {
		await botMenu(without, 'settings');
		await without.locator('[data-terminay-bot-config-tab="profile"]').waitFor();
		assert.equal(await without.locator('[data-terminay-bot-config-tab="workflows"]').count(), 0);
	} finally {
		await without.close();
	}
});

// @covers bot-triggers: Triggers are listed by name
test('the Triggers tab lists triggers by name whatever order the server sends', async () => {
	const trigger = (id, name) => ({
		id,
		botId: BIRD,
		name,
		enabled: true,
		prompt: 'Check in',
		condition: { kind: 'every', intervalMs: 3_600_000, anchor: 0 },
		evaluatedThrough: 0,
		missedCount: 0,
	});
	// The fake server sends `Nightly build` (tr1) first, then these as given.
	const page = await configure('triggers', {
		extraTriggers: [
			trigger('tr9', 'zeta check'),
			trigger('tr8', 'alpha check'),
			trigger('tr7', 'Mid check'),
		],
	});
	try {
		const rows = page.locator('[data-terminay-bot-trigger]');
		await rows.first().waitFor();
		assert.deepEqual(
			await rows.evaluateAll((all) =>
				all.map((row) => row.getAttribute('data-terminay-bot-trigger')),
			),
			['tr8', 'tr7', 'tr1', 'tr9'],
		);
	} finally {
		await page.close();
	}
});

// @covers bot-workflows: A bot's Workflows page
// @covers terminay-bots: Bot settings tab
test('Workflows is last in Shortcuts, counts unfinished ones live, and opens the bot’s Workflows page', async () => {
	const theirs = workflowView('wf-owl', 'Not mine', ['running'], { view: { owner: { kind: 'bot', botId: OWL } } });
	const page = await open(TAB({ workflows: [...WORKING, theirs] }), { width: 1600, height: 900 });
	try {
		const row = page.locator('[data-terminay-bot-rail-shortcut="workflows"]');
		const text = async () => (await row.innerText()).trim();
		const shows = (pattern) => row.filter({ hasText: pattern }).waitFor();
		const ids = () =>
			page
				.locator('[data-terminay-bot-workflow]')
				.evaluateAll((items) => items.map((item) => item.dataset.terminayBotWorkflow));
		await row.waitFor();
		assert.match(await text(), /^Workflows\s*2$/);
		const order = await page
			.locator('.bots-rail--context .tds-row', { has: page.locator('.tds-row-press') })
			.evaluateAll((rows) => rows.map((each) => each.innerText.split('\n')[0].trim()));
		assert.deepEqual(order.slice(-3), ['Memories', 'Triggers', 'Workflows']);
		await row.scrollIntoViewIfNeeded();
		await shot(page, 'bot-rail-shortcuts-workflows');

		// Settings left on another place comes back on Workflows.
		await botMenu(page, 'settings');
		await page.locator('[data-terminay-bot-config-tab="triggers"]').click();
		await botMenu(page, 'chat');
		await row.locator('.tds-row-press').click();
		await page.locator('[data-terminay-bot-workflow="wf-done"]').waitFor();
		assert.deepEqual(await ids(), ['wf-2', 'wf-1', 'wf-done']);
		assert.equal(
			await page.locator('[data-terminay-bot-config-tab="workflows"]').getAttribute('aria-selected'),
			'true',
		);

		// One finishes, then the other, and the count follows.
		await botMenu(page, 'chat');
		await shows(/2/);
		const finished = workflowView('wf-2', '#1331 Login lockout', ['done']);
		const change = (next) => page.evaluate((views) => window.__harness.setWorkflows(views), next);
		await change([WORKING[0], WORKING[1], finished, theirs]);
		await shows(/1/);
		await change([
			WORKING[0],
			workflowView('wf-1', '#1329 Connection status wording', ['done']),
			finished,
			theirs,
		]);
		await page.locator('[data-terminay-bot-rail-workflows]').waitFor({ state: 'detached' });
		assert.equal(await text(), 'Workflows');
		await row.locator('.tds-row-press').click();
		await page.locator('[data-terminay-bot-workflow="wf-done"]').waitFor();
		assert.deepEqual(await ids(), ['wf-2', 'wf-1', 'wf-done']);
	} finally {
		await page.close();
	}
});

// @covers bot-workflows: A bot's Workflows page
test('Shortcuts offers Workflows to a bot with none, and not where the server keeps none', async () => {
	const none = await open(TAB({ workflows: [] }), { width: 1600, height: 900 });
	try {
		const row = none.locator('[data-terminay-bot-rail-shortcut="workflows"]');
		await row.waitFor();
		assert.equal((await row.innerText()).trim(), 'Workflows');
		await row.locator('.tds-row-press').click();
		await none.getByText(/No workflows yet\./).waitFor();
	} finally {
		await none.close();
	}
	const without = await open(TAB(), { width: 1600, height: 900 });
	try {
		await without.locator('.bots-rail--context').getByText('Triggers', { exact: true }).waitFor();
		assert.equal(await without.locator('[data-terminay-bot-rail-shortcut="workflows"]').count(), 0);
	} finally {
		await without.close();
	}
});

const CUSTOM_SIGN_IN = (baseUrl) => ({
	device: null,
	tokens: [
		{
			variable: 'CODEX_API_KEY',
			kind: 'api-key',
			label: 'API key',
			help: '',
			configured: false,
		},
	],
	custom: {
		baseUrl,
		example: 'https://openrouter.ai/api/v1',
		api: 'OpenAI Responses API',
		copySources: [],
	},
});
const PROVIDER_MODELS = [
	{ id: 'qwen/qwen3-coder', displayName: 'Qwen: Qwen3 Coder' },
	{ id: 'deepseek/deepseek-v3.2', displayName: 'DeepSeek: V3.2' },
	{ id: 'mistralai/devstral-medium', displayName: 'Mistral: Devstral Medium' },
];
const customBot = (patch = {}) => ({
	bots: [
		bot(BIRD, 'Bird', {
			signIn: { kind: 'custom', baseUrl: 'https://openrouter.ai/api/v1' },
			customProviderUrl: 'https://openrouter.ai/api/v1',
			modelId: null,
			...patch,
		}),
	],
	signIn: CUSTOM_SIGN_IN('https://openrouter.ai/api/v1'),
	providerModels: PROVIDER_MODELS,
});

test('a Custom Provider asks for a Base URL and API key, and Save says what is missing', async () => {
	const page = await agentTab({
		bots: [bot(BIRD, 'Bird', { signIn: { kind: 'none' } })],
		signIn: CUSTOM_SIGN_IN(null),
	});
	try {
		await pick(page, 'Signs in with', 'custom');
		const card = page.locator('[data-terminay-bot-custom="not-set"]');
		const url = card.locator('[data-terminay-bot-custom-url]');
		assert.equal(
			await url.getAttribute('placeholder'),
			'https://openrouter.ai/api/v1',
		);
		await card.locator('button[type="submit"]').click();
		await card.getByText('Enter an http or https address').waitFor();
		await card.getByText('Paste the API key first.').waitFor();
		const secret = 'sk-or-secret-value-123';
		await url.fill('https://openrouter.ai/api/v1/');
		await card.locator('[data-terminay-bot-custom-key]').fill(secret);
		await card.locator('button[type="submit"]').click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'transport.commandWithBody' &&
					c.args[0] === 'bots.credentials.custom.save' &&
					c.args[1].baseUrl === 'https://openrouter.ai/api/v1',
			),
		);
		assert.equal((await page.content()).includes(secret), false);
	} finally {
		await page.close();
	}
});

test('a Custom Provider bot searches the provider’s models in Sign-in, and the Agent card has no Model', async () => {
	const page = await agentTab(customBot());
	try {
		await page.locator('[data-terminay-bot-custom-models="listed"]').waitFor();
		const model = page.getByRole('combobox', { name: 'Model', exact: true });
		assert.equal(await model.count(), 1);
		assert.equal(
			await page
				.locator('[data-terminay-bot-signin]')
				.getByRole('combobox', { name: 'Model', exact: true })
				.count(),
			1,
		);
		await model.click();
		// A short list searches too.
		await page.getByRole('searchbox', { name: 'Search model' }).fill('Mistral: Devstral');
		const options = page
			.getByRole('listbox', { name: 'Model', exact: true })
			.getByRole('option');
		assert.equal(await options.count(), 1);
		await options.click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) =>
					c.op === 'save' &&
					c.args[0].modelId === 'mistralai/devstral-medium',
			),
		);
	} finally {
		await page.close();
	}
});

test('another sign-in way hides the Custom Provider’s model, and a saved provider is replaced or deleted', async () => {
	const page = await agentTab(customBot({ modelId: 'qwen/qwen3-coder' }));
	try {
		const models = page.locator('[data-terminay-bot-custom-models]');
		await models.waitFor();
		await pick(page, 'Signs in with', 'CODEX_API_KEY');
		await models.waitFor({ state: 'detached' });
		await pick(page, 'Signs in with', 'custom');
		await models.waitFor();
		await page.getByRole('button', { name: 'Replace', exact: true }).click();
		await page.getByText('The address must be reachable').waitFor();
		await page.getByRole('button', { name: 'Cancel', exact: true }).click();
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await page
			.getByRole('alertdialog')
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		await page.waitForFunction(() =>
			window.__calls.some((c) =>
				JSON.stringify(c).includes('bots.credentials.custom.remove'),
			),
		);
	} finally {
		await page.close();
	}
});

test('a Custom Provider whose models cannot be read offers Try again and a typed model ID', async () => {
	const page = await agentTab({
		...customBot(),
		providerRefusal: 'The provider refused the key (HTTP 401).',
	});
	try {
		await page.getByText('The provider refused the key (HTTP 401).').waitFor();
		await page.getByRole('button', { name: 'Try again' }).waitFor();
		await page
			.locator('[data-terminay-bot-custom-model-id]')
			.fill('qwen/qwen3-coder');
		await page.getByRole('button', { name: 'Use model' }).click();
		await page.waitForFunction(() =>
			window.__calls.some(
				(c) => c.op === 'save' && c.args[0].modelId === 'qwen/qwen3-coder',
			),
		);
		await shot(page, 'custom-provider-models-refused');
	} finally {
		await page.close();
	}
});

test('Custom Provider settings and model lookup render in both themes, desktop and phone', async () => {
	for (const colorScheme of ['dark', 'light'])
		for (const [size, viewport, device] of [
			['desktop', { width: 1280, height: 900 }, {}],
			['phone', { width: 390, height: 844 }, { hasTouch: true }],
		])
			for (const state of ['not-set', 'saved', 'lookup']) {
				const page = await open(
					TAB(
						state === 'not-set'
							? {
									bots: [bot(BIRD, 'Bird', { signIn: { kind: 'none' } })],
									signIn: CUSTOM_SIGN_IN(null),
								}
							: customBot({ modelId: 'qwen/qwen3-coder' }),
					),
					viewport,
					{ colorScheme, ...device },
				);
				try {
					await page.addStyleTag({
						content: 'html, body, #root { background: var(--tds-bg); }',
					});
					await botMenu(page, 'settings');
					await page.locator('[data-terminay-bot-config-tab="agent"]').click();
					if (state === 'not-set') {
						await pick(page, 'Signs in with', 'custom');
						await page.locator('[data-terminay-bot-custom-url]').waitFor();
					} else
						await page
							.locator('[data-terminay-bot-custom-models="listed"]')
							.waitFor();
					await page
						.locator('[data-terminay-bot-signin]')
						.scrollIntoViewIfNeeded();
					if (state === 'lookup') {
						await page
							.getByRole('combobox', { name: 'Model', exact: true })
							.click();
						await page
							.getByRole('listbox', { name: 'Model', exact: true })
							.waitFor();
					}
					const wider = await page.evaluate(
						() => document.documentElement.scrollWidth > window.innerWidth,
					);
					assert.equal(wider, false, `${size} scrolls sideways`);
					// The phone's sheet slides in; the picture is of it at rest.
					if (SHOTS) await page.waitForTimeout(600);
					await shot(page, `custom-provider-${state}-${size}-${colorScheme}`);
				} finally {
					await page.close();
				}
			}
});

// @covers bot-environment: Copy a ChatGPT sign-in between Codex bots
test('ChatGPT copy names both bots, cancels cleanly and sends only their IDs after confirmation', async () => {
	for (const width of [390, 960]) {
		const signIn = CODEX_SIGN_IN(false);
		signIn.device.copySources = [OWL];
		const page = await open(
			TAB({
				bots: [
					bot(BIRD, 'Bird'),
					bot(OWL, 'Owl', { signIn: { kind: 'device' } }),
					bot(FINCH, 'Finch'),
				],
				signIn,
			}),
			{ width, height: 844 },
			{ hasTouch: width === 390 },
		);
		try {
			await botMenu(page, 'settings');
			await page.locator('[data-terminay-bot-config-tab="agent"]').click();
			await pick(page, 'Signs in with', 'device');
			const copy = page.getByRole('button', { name: 'Copy from another bot' });
			await copy.scrollIntoViewIfNeeded();
			await shot(page, 'codex-copy-' + width);
			const ask = async () => {
				await copy.click();
				const menu = page.getByRole('menu', { name: 'Copy from another bot' });
				assert.deepEqual(await menu.getByRole('menuitem').allInnerTexts(), [
					'Owl',
				]);
				await menu.getByRole('menuitem').click();
				await page
					.getByText('Copy the ChatGPT login from Owl to Bird?')
					.waitFor();
			};
			await ask();
			await shot(page, 'codex-confirm-' + width);
			await page.getByRole('button', { name: 'Cancel', exact: true }).click();
			const copies = async () =>
				(await calls(page, 'transport.command')).filter(
					(c) => c.args[0] === 'bots.credentials.device-copy',
				);
			assert.deepEqual(await copies(), []);
			await ask();
			await page
				.getByRole('button', { name: 'Copy login', exact: true })
				.click();
			assert.deepEqual(
				(await copies()).map((c) => c.args[1]),
				[{ sourceBotId: OWL, botId: BIRD, confirmed: true }],
			);
		} finally {
			await page.close();
		}
	}
});
