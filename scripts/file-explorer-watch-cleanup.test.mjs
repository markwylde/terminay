import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// A folder's watch is started when the folder becomes expanded and stopped when
// the effect run that wanted it is superseded or the folder stops being
// expanded. When the set of expanded folders changes while a folder's watch is
// still being subscribed, the watch that the superseded run started must be
// torn down, or expanding one folder and then another before the first folder's
// subscription returns leaves the first folder with two watches, one of which
// stays alive until the client disconnects (issue #1067). A subscription that
// fails must stop the watch it was made for.

const HARNESS = `
	import React from 'react';
	import { createRoot } from 'react-dom/client';
	import { useFileExplorerController } from './src/workspace/useFileExplorerController.ts';

	const calls = { startWatch: 0, stopWatch: 0, subscribeWatch: 0, unsubscribe: 0, gitList: 0, listFolder: [] };
	// Every watch and subscription the server would still be running, keyed by
	// its subscription id, holding the project-relative resource it is for.
	const liveWatches = new Map();
	const liveSubscriptions = new Map();
	window.calls = calls;
	window.liveWatches = () => [...liveWatches.entries()];
	window.liveSubscriptions = () => [...liveSubscriptions.entries()];
	window.failSubscribeFor = null;
	window.holdSubscribeFor = null;
	window.holdStartFor = null;

	// A start or subscribe the test holds open, so the expanded set can change
	// while the folder's watch is still starting or being subscribed.
	const held = new Map();
	const holdFor = (resource) => {
		let entry = held.get(resource);
		if (entry === undefined) {
			let release;
			entry = { promise: new Promise((resolve) => { release = resolve; }), release };
			held.set(resource, entry);
		}
		return entry.promise;
	};
	window.releaseSubscribe = (resource) => { const entry = held.get(resource); if (entry) entry.release(); };
	window.releaseStart = (resource) => { const entry = held.get(resource); if (entry) entry.release(); };

	const clients = {
		fileViewerClient: {
			async listFolder(path) { calls.listFolder.push(path); return { entries: [] }; },
		},
		fileObservationClient: {
			async startWatch(projectId, resource) {
				calls.startWatch += 1;
				const subscriptionId = 'watch-' + calls.startWatch;
				if (resource === window.holdStartFor) await holdFor(resource);
				liveWatches.set(subscriptionId, resource);
				return { subscriptionId, projectId, resource, cursor: 0 };
			},
			async stopWatch(subscriptionId) {
				calls.stopWatch += 1;
				liveWatches.delete(subscriptionId);
			},
			async subscribeWatch(handle) {
				calls.subscribeWatch += 1;
				if (handle.resource === window.failSubscribeFor)
					throw new Error('the watch subscription was refused');
				if (handle.resource === window.holdSubscribeFor) await holdFor(handle.resource);
				liveSubscriptions.set(handle.subscriptionId, handle.resource);
				return () => {
					calls.unsubscribe += 1;
					liveSubscriptions.delete(handle.subscriptionId);
				};
			},
		},
		gitClient: {
			async list() { calls.gitList += 1; return { repositoryRoot: null, state: 'not-a-repository', worktrees: [] }; },
			async subscribeStatusChanges() { return () => {}; },
		},
	};

	function Explorer() {
		const api = useFileExplorerController({
			...clients,
			isServerFileViewer: true,
			onOpenFile: () => {},
			onOperationError: () => '',
			onOperationSucceeded: () => {},
			onSetError: () => {},
			project: {
				id: 'project-a',
				serverId: 'server-a',
				rootFolder: '/workspace/a',
				title: 'A',
				panelIds: [],
				isFileExplorerOpen: true,
				creationStatus: 'ready',
			},
		});
		window.api = api;
		window.renderCount = (window.renderCount || 0) + 1;
		return null;
	}

	const root = createRoot(document.getElementById('root'));
	root.render(<Explorer />);
	window.unmount = () => root.unmount();
`;

async function harness(run) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-explorer-watch-'));
	const bundle = join(directory, 'harness.js');
	await build({
		stdin: { contents: HARNESS, loader: 'tsx', resolveDir: process.cwd() },
		bundle: true,
		format: 'iife',
		jsx: 'automatic',
		loader: { '.css': 'text' },
		define: { 'process.env.NODE_ENV': '"production"' },
		outfile: bundle,
	});
	const browser = await chromium.launch({ headless: true });
	try {
		const page = await browser.newPage();
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.setContent('<div id="root"></div>');
		await page.addScriptTag({ path: bundle });
		const calls = () => page.evaluate(() => ({ ...window.calls }));
		/** The resources the server still has a live watch (or subscription) for. */
		const liveResources = async (which) =>
			(await page.evaluate((key) => window[key](), which))
				.map(([, resource]) => resource)
				.sort();
		/** Wait until the counters have stopped moving. */
		const settled = async () => {
			let previous = '';
			for (let attempt = 0; attempt < 40; attempt += 1) {
				await page.waitForTimeout(50);
				const current = JSON.stringify(await calls());
				if (current === previous) return JSON.parse(current);
				previous = current;
			}
			throw new Error(`the explorer never settled: ${previous}`);
		};
		const toggle = async (path) => {
			const before = await page.evaluate(() => window.renderCount);
			await page.evaluate((value) => window.api.toggleDirectory(value), path);
			await page.waitForFunction((value) => window.renderCount > value, before);
		};
		await run({ calls, liveResources, page, settled, toggle });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await rm(directory, { recursive: true, force: true });
	}
}

// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running
test('expanding a second folder while the first is still subscribing leaves one watch each', async () => {
	await harness(async ({ liveResources, page, settled, toggle }) => {
		await settled();
		await page.evaluate(() => { window.holdSubscribeFor = 'one'; });
		await toggle('/workspace/a/one');
		await page.waitForFunction(
			() => window.calls.startWatch >= 3 && window.calls.subscribeWatch >= 3,
		);
		// The first folder is still expanded; only the effect run that started
		// its watch is superseded.
		await toggle('/workspace/a/two');
		await page.waitForFunction(
			() => window.calls.startWatch >= 6 && window.calls.subscribeWatch >= 6,
		);
		await page.evaluate(() => window.releaseSubscribe('one'));
		await settled();
		// The root, `one`, and `two` are expanded: one watch and one subscription
		// each, not a second leaked watch for `one`.
		assert.deepEqual(await liveResources('liveWatches'), ['', 'one', 'two']);
		assert.deepEqual(await liveResources('liveSubscriptions'), ['', 'one', 'two']);
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running
test('a folder collapsed while its watch is starting leaves no watch behind', async () => {
	await harness(async ({ liveResources, page, settled, toggle }) => {
		await settled();
		await page.evaluate(() => { window.holdSubscribeFor = 'one'; });
		await toggle('/workspace/a/one');
		await page.waitForFunction(
			() => window.calls.startWatch >= 3 && window.calls.subscribeWatch >= 3,
		);
		await toggle('/workspace/a/one');
		await page.waitForFunction(
			() => window.calls.stopWatch >= 2 && window.calls.subscribeWatch >= 4,
		);
		await page.evaluate(() => window.releaseSubscribe('one'));
		await settled();
		// Only the root folder is expanded now, so only its watch may be alive.
		assert.deepEqual(await liveResources('liveWatches'), ['']);
		assert.deepEqual(await liveResources('liveSubscriptions'), ['']);
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running
test('a folder collapsed while its watch is still starting leaves no watch behind', async () => {
	await harness(async ({ liveResources, page, settled, toggle }) => {
		await settled();
		await page.evaluate(() => { window.holdStartFor = 'one'; });
		await toggle('/workspace/a/one');
		await page.waitForFunction(() => window.calls.startWatch >= 3);
		await toggle('/workspace/a/one');
		await page.waitForFunction(
			() => window.calls.startWatch >= 4 && window.calls.stopWatch >= 1,
		);
		await page.evaluate(() => window.releaseStart('one'));
		await settled();
		assert.deepEqual(await liveResources('liveWatches'), ['']);
		assert.deepEqual(await liveResources('liveSubscriptions'), ['']);
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running
test('a watch whose subscription fails is stopped, and the fallback refresh still runs', async () => {
	await harness(async ({ liveResources, page, settled, toggle }) => {
		const loaded = await settled();
		await page.evaluate(() => { window.failSubscribeFor = 'two'; });
		await toggle('/workspace/a/two');
		// The refused watch falls back to a scheduled refresh: the Git status for
		// the root is measured again, which only the fallback does here.
		await page.waitForFunction((before) => window.calls.gitList > before, loaded.gitList);
		await settled();
		// The failed folder's watch is gone; the root's watch is all that remains.
		assert.deepEqual(await liveResources('liveWatches'), ['']);
		assert.deepEqual(await liveResources('liveSubscriptions'), ['']);
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running
test('unmounting the explorer while a watch is starting leaves no watch behind', async () => {
	await harness(async ({ liveResources, page, settled, toggle }) => {
		await settled();
		await page.evaluate(() => { window.holdSubscribeFor = 'one'; });
		await toggle('/workspace/a/one');
		await page.waitForFunction(
			() => window.calls.startWatch >= 3 && window.calls.subscribeWatch >= 3,
		);
		await page.evaluate(() => window.unmount());
		await page.evaluate(() => window.releaseSubscribe('one'));
		await settled();
		assert.deepEqual(await liveResources('liveWatches'), []);
		assert.deepEqual(await liveResources('liveSubscriptions'), []);
	});
});
