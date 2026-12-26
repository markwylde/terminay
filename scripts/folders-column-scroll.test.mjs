import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// A project's left column is drawn anew for each folder. Drawn again, the real
// column takes up where the last one stood: scroll positions, open checks
// lists, and a Git pane whose items arrive late.

const HARNESS = `
	import React from 'react';
	import { flushSync } from 'react-dom';
	import { createRoot } from 'react-dom/client';
	import { FoldersColumn } from './src/components/folders/FoldersColumn.tsx';
	import { createFoldersColumnMemory } from './src/components/folders/foldersColumnMemory.ts';

	const terminals = Array.from({ length: 30 }, (_, index) => ({
		kind: 'terminal', panelId: 'p' + index, sessionId: 's' + index,
		title: 'Terminal ' + index, status: 'idle', isActive: false,
	}));
	const folders = [{
		id: 'linked', name: 'linked', kind: 'linked', isSelected: true, isDirty: false,
		isDeleting: false, isPulling: false, isEmpty: false, panels: terminals,
		worktreePath: '/w', checks: { failed: 0, pending: 0, passed: 1, skipped: 0 },
	}];
	const memory = createFoldersColumnMemory();
	const noop = () => {};

	function Git({ count }) {
		const [items, setItems] = React.useState(count);
		const [view, setView] = React.useState('list');
		window.load = (next) => flushSync(() => setItems(next));
		window.view = (next) => flushSync(() => setView(next));
		const rows = Array.from({ length: items }, (_, index) => <div className="item" key={index}>{index}</div>);
		return (
			<div data-sidebar-pane-id="issues">
				{view === 'collapsed' ? null : (
					<div className="sidebar-pane__body">
						{view === 'list' ? rows : <div data-scroll-content={view}>{rows}</div>}
					</div>
				)}
			</div>
		);
	}

	let root;
	window.hide = () => { flushSync(() => root?.unmount()); root = undefined; };
	window.draw = (gitItems) => {
		window.hide();
		root = createRoot(document.getElementById('root'));
		flushSync(() => root.render(
			<FoldersColumn
				folders={folders} memory={memory} idPrefix="column" selectedTab="git"
				onSelectTab={noop} onSelectFolder={noop} onSelectPanel={noop} onOpenLink={noop}
				onLoadChecks={() => new Promise((resolve) => setTimeout(() => resolve({
					passed: 3, failed: 0, pending: 0, skipped: 0, total: 3,
					items: [1, 2, 3].map((n) => ({ name: 'check ' + n, state: 'passed' })),
				}), 500))}
				git={<Git count={gitItems} />}
			/>,
		));
	};
`;

const STYLE = `
	.folders-tree, .sidebar-pane__body { height: 100px; overflow: auto; }
	.item { height: 20px; }
`;

async function harness(run) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-column-scroll-'));
	const bundle = join(directory, 'harness.js');
	await build({
		stdin: { contents: HARNESS, loader: 'tsx', resolveDir: process.cwd() },
		bundle: true,
		format: 'iife',
		jsx: 'automatic',
		loader: { '.css': 'empty' },
		define: { 'process.env.NODE_ENV': '"production"' },
		outfile: bundle,
	});
	const browser = await chromium.launch({ headless: true });
	try {
		const page = await browser.newPage();
		const pageErrors = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await page.setContent('<div id="root"></div>');
		await page.addStyleTag({ content: STYLE });
		await page.clock.install();
		await page.addScriptTag({ path: bundle });
		const tree = page.locator('.folders-tree');
		const pane = page.locator('.sidebar-pane__body');
		const top = (list) => list.evaluate((element) => element.scrollTop);
		/** Scroll a list and wait for the column to have heard of it. */
		const scroll = (list, position) =>
			list.evaluate(
				(element, value) =>
					new Promise((resolve) => {
						element.addEventListener('scroll', () => resolve(), { once: true });
						element.scrollTop = value;
					}),
				position,
			);
		const draw = (items) => page.evaluate((count) => window.draw(count), items);
		const load = (items) => page.evaluate((count) => window.load(count), items);
		const view = (name) => page.evaluate((next) => window.view(next), name);
		await run({ draw, load, page, pane, scroll, top, tree, view });
		assert.deepEqual(pageErrors, []);
	} finally {
		await browser.close();
		await rm(directory, { recursive: true, force: true });
	}
}

// @covers project-sidebar-layout: Left column scroll position
test('a column drawn again has its lists and checks where they were', async () => {
	await harness(async ({ draw, page, pane, scroll, top, tree }) => {
		await draw(40);
		const checks = page.locator('.folders-tree__checks--link');
		await checks.click();
		await page.clock.runFor(600);
		const listed = page.getByText('check 3');
		await listed.waitFor();
		await scroll(tree, 120);
		await scroll(pane, 200);

		await page.evaluate(() => window.hide());
		await draw(40);

		assert.equal(await top(tree), 120);
		assert.equal(await top(pane), 200);
		assert.equal(await checks.getAttribute('aria-expanded'), 'true');
		assert.equal(await listed.count(), 1, 'the list is drawn at its full height');

		await checks.click();
		await draw(40);
		assert.equal(await checks.getAttribute('aria-expanded'), 'false');
	});
});

// @covers project-sidebar-layout: Left column scroll position
test('a list that loads late returns to its position, unless the user acted on it', async () => {
	await harness(async ({ draw, load, page, pane, scroll, top }) => {
		await draw(40);
		await scroll(pane, 200);

		await draw(0);
		await load(40);
		await page.waitForFunction(
			() => document.querySelector('.sidebar-pane__body').scrollTop === 200,
		);

		await draw(8);
		await pane.dispatchEvent('wheel');
		await load(40);
		await page.clock.runFor(100);
		assert.equal(await top(pane), 60, 'left where the short list put it');
		await draw(40);
		assert.equal(await top(pane), 60, 'and that is where it is drawn next');
	});
});

// @covers project-sidebar-layout: Left column scroll position
test('a list that stays short is given up on', async () => {
	await harness(async ({ draw, load, page, pane, scroll, top }) => {
		await draw(40);
		await scroll(pane, 200);

		await draw(8);
		await page.clock.runFor(11_000);
		await load(40);
		await page.clock.runFor(100);
		assert.equal(await top(pane), 60);
		await draw(40);
		assert.equal(await top(pane), 60);
	});
});

// @covers project-sidebar-layout: Left column scroll position
test('a list drawn again in the same column returns, and an item view has its own place', async () => {
	await harness(async ({ draw, page, pane, scroll, top, view }) => {
		await draw(40);
		await scroll(pane, 200);

		await view('collapsed');
		await view('list');
		await page.clock.runFor(100);
		assert.equal(await top(pane), 200);

		await view('item-1');
		await scroll(pane, 50);
		await view('list');
		await page.clock.runFor(100);
		assert.equal(await top(pane), 200);
		await view('item-1');
		await page.clock.runFor(100);
		assert.equal(await top(pane), 50);
	});
});

// @covers project-sidebar-layout: Left column scroll position
test('typing in a panel ends its wait, so a search is not scrolled', async () => {
	await harness(async ({ draw, load, page, pane, scroll, top }) => {
		await draw(40);
		await scroll(pane, 200);
		await draw(8);
		await page
			.locator('[data-folders-column-panel="git"]')
			.dispatchEvent('input');
		await load(40);
		await page.clock.runFor(100);
		assert.equal(await top(pane), 60);
	});
});
