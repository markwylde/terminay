import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// A Folder tab's Tasks view watches every directory its task scan found
// Markdown in. Each watch belongs to the effect run that started it: when the
// watched directories change, the view leaves Tasks, or the tab unmounts while a
// watch is still being subscribed, that watch must be torn down, or it stays
// alive on the server until the client disconnects (issue #1245). A
// subscription that fails must stop the watch it was made for, and a watch that
// cannot be established gets one catch-up rescan, never a rescan loop
// (ADR-0028). The tab's folder here is the project root, which the
// file-observation contract names as the empty resource.
//
// This is a browser-harness test, run locally like the other browser-harness
// scripts: the CI fast gate has no browser.

const HARNESS = `
	import React from 'react';
	import { createRoot } from 'react-dom/client';
	import { DesignRoot, Page } from '@terminay/design-system';
	import { FolderPanel } from './src/components/folder-viewer/FolderPanel.tsx';
	import { TerminalPanelClientContext } from './src/components/TerminalPanel.tsx';
	import { TerminalSettingsClientProvider } from './src/hooks/useTerminalSettings.ts';
	import { defaultTerminalSettings } from './src/terminalSettings.ts';

	const calls = { startWatch: 0, stopWatch: 0, subscribeWatch: 0, unsubscribe: 0, taskScans: 0 };
	// Every watch and subscription the server would still be running, keyed by
	// subscription id, holding the project-relative resource it is for.
	const liveWatches = new Map();
	const liveSubscriptions = new Map();
	const listeners = new Map();
	// Deliver a watch event to every live subscription for a resource.
	window.emitWatchEvent = (resource, kind) => {
		for (const entry of [...listeners.values()])
			if (entry.resource === resource) entry.listener({ resource, kind });
	};
	window.calls = calls;
	window.liveWatches = () => [...liveWatches.values()].sort();
	window.liveSubscriptions = () => [...liveSubscriptions.values()].sort();
	window.failSubscribeFor = null;
	window.holdSubscribeFor = null;
	window.holdStartFor = null;
	window.failStartFor = null;
	// When set, a held subscription for this resource fails once released.
	window.failHeldSubscribeFor = null;
	// The directories (relative to the tab's folder) the next task scans report
	// Markdown files in.
	window.taskDirectories = ['a'];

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
	window.release = (resource) => { const entry = held.get(resource); if (entry) entry.release(); };

	// The real client and server reject any resource with an empty, '.', or
	// '..' segment; the project root is ''.
	const validResource = (resource) =>
		resource === '' ||
		(typeof resource === 'string' &&
			!resource.startsWith('/') &&
			!resource.split('/').some((part) => part === '' || part === '.' || part === '..'));

	const taskFile = (directory) => ({
		relativePath: directory + '/todo.md',
		size: 0,
		sections: [],
		tasks: [],
		stats: { total: 0, completed: 0, remaining: 0 },
		truncated: false,
		invalidEncoding: false,
	});

	const fileViewerClient = {
		async listFolder() { return { entries: [] }; },
		async getFolderMarkdownTasks() {
			calls.taskScans += 1;
			return {
				root: '.',
				files: window.taskDirectories.map(taskFile),
				tasks: [],
				stats: { total: 0, completed: 0, remaining: 0 },
				scannedEntries: 0,
				scannedFiles: window.taskDirectories.length,
				readBytes: 0,
				truncated: false,
			};
		},
	};

	const fileObservationClient = {
		async startWatch(projectId, resource) {
			calls.startWatch += 1;
			if (!validResource(resource)) throw new TypeError('resource is invalid');
			if (resource === window.failStartFor) throw new Error('the watch could not start');
			const subscriptionId = 'watch-' + calls.startWatch;
			if (resource === window.holdStartFor) await holdFor('start:' + resource);
			liveWatches.set(subscriptionId, resource);
			return { subscriptionId, projectId, resource, cursor: 0 };
		},
		async stopWatch(subscriptionId) {
			calls.stopWatch += 1;
			liveWatches.delete(subscriptionId);
			// The reply is lost after the server stopped the watch: the tab must
			// not surface that as an unhandled rejection.
			throw new Error('the stop reply was lost');
		},
		async subscribeWatch(handle, listener) {
			calls.subscribeWatch += 1;
			if (handle.resource === window.failSubscribeFor)
				throw new Error('the watch subscription was refused');
			if (handle.resource === window.holdSubscribeFor) {
				const failAfterHold = handle.resource === window.failHeldSubscribeFor;
				await holdFor(handle.resource);
				if (failAfterHold) throw new Error('the watch subscription was refused');
			}
			liveSubscriptions.set(handle.subscriptionId, handle.resource);
			listeners.set(handle.subscriptionId, { resource: handle.resource, listener });
			return () => {
				listeners.delete(handle.subscriptionId);
				calls.unsubscribe += 1;
				liveSubscriptions.delete(handle.subscriptionId);
			};
		},
	};

	// The shortest refresh interval, so a rescan loop paced by it would show
	// within the tests' waits.
	const settings = {
		...defaultTerminalSettings,
		fileViewer: { ...defaultTerminalSettings.fileViewer, refreshIntervalSeconds: 1 },
	};
	const settingsClient = {
		get: async () => settings,
		update: async (settings) => settings,
		reset: async () => defaultTerminalSettings,
		onChanged: () => () => {},
	};

	const clientContext = {
		client: {},
		serverId: 'server-a',
		projectId: 'project-a',
		clientId: 'client-a',
		projectRoot: '/root',
		fileViewerClient,
		fileObservationClient,
	};

	const api = { id: 'panel-1', setTitle() {}, updateParameters() {} };
	const containerApi = { activePanel: { id: 'panel-1' } };

	function Harness() {
		const [mounted, setMounted] = React.useState(true);
		window.unmountPanel = () => setMounted(false);
		return (
			<DesignRoot>
				<TerminalSettingsClientProvider client={settingsClient}>
					<TerminalPanelClientContext.Provider value={clientContext}>
						<Page>
							{mounted ? (
								<FolderPanel api={api} containerApi={containerApi} params={{ folderPath: '/root' }} />
							) : null}
						</Page>
					</TerminalPanelClientContext.Provider>
				</TerminalSettingsClientProvider>
			</DesignRoot>
		);
	}

	createRoot(document.getElementById('root')).render(<Harness />);
`;

async function harness(run) {
	const directory = await mkdtemp(
		join(tmpdir(), 'terminay-folder-task-watch-'),
	);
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
		const page = await browser.newPage({
			viewport: { width: 1400, height: 900 },
		});
		const errors = [];
		page.on('pageerror', (error) => errors.push(error.message));
		await page.setContent('<div id="root"></div>');
		await page.addScriptTag({ path: bundle });

		const calls = () => page.evaluate(() => ({ ...window.calls }));
		const live = async () => ({
			watches: await page.evaluate(() => window.liveWatches()),
			subscriptions: await page.evaluate(() => window.liveSubscriptions()),
		});
		const until = (predicate, arg) =>
			page.waitForFunction(predicate, arg, { timeout: 10_000 });
		/** Wait until the counters have stopped moving. */
		const settled = async () => {
			let previous = '';
			for (let attempt = 0; attempt < 60; attempt += 1) {
				await page.waitForTimeout(100);
				const current = JSON.stringify(await calls());
				if (current === previous) return JSON.parse(current);
				previous = current;
			}
			throw new Error(`the folder tab never settled: ${previous}`);
		};
		const showView = (mode) =>
			page.locator(`[data-folder-view="${mode}"]`).first().click();
		const refresh = () => page.getByRole('button', { name: 'Refresh' }).click();
		const set = (key, value) =>
			page.evaluate(
				([name, next]) => {
					window[name] = next;
				},
				[key, value],
			);

		await run({ calls, live, page, refresh, set, settled, showView, until });
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await rm(directory, { recursive: true, force: true });
	}
}

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('task directories that drop a directory while its watch is subscribing leave one watch each', async () => {
	await harness(
		async ({ live, page, refresh, set, settled, showView, until }) => {
			await set('holdSubscribeFor', 'a');
			await showView('tasks');
			await until(() => window.calls.subscribeWatch >= 2);
			// The next scan finds tasks in `b` instead of `a`, superseding the
			// attempt whose `a` watch is still being subscribed.
			await set('taskDirectories', ['b']);
			await refresh();
			await until(
				() => window.calls.taskScans >= 2 && window.calls.subscribeWatch >= 4,
			);
			await page.evaluate(() => window.release('a'));
			await settled();
			assert.deepEqual(await live(), {
				watches: ['', 'b'],
				subscriptions: ['', 'b'],
			});
		},
	);
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('a rescan that keeps a directory whose watch is subscribing leaves it one watch', async () => {
	await harness(
		async ({ live, page, refresh, set, settled, showView, until }) => {
			await set('holdSubscribeFor', 'a');
			await showView('tasks');
			await until(() => window.calls.subscribeWatch >= 2);
			await set('taskDirectories', ['a', 'b']);
			await refresh();
			await until(
				() => window.calls.taskScans >= 2 && window.calls.subscribeWatch >= 5,
			);
			await page.evaluate(() => window.release('a'));
			await settled();
			assert.deepEqual(await live(), {
				watches: ['', 'a', 'b'],
				subscriptions: ['', 'a', 'b'],
			});
		},
	);
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('leaving the Tasks view while a watch is subscribing leaves no watch behind', async () => {
	await harness(async ({ live, page, set, settled, showView, until }) => {
		await set('holdSubscribeFor', 'a');
		await showView('tasks');
		await until(() => window.calls.subscribeWatch >= 2);
		await showView('tree');
		await until(() => window.calls.stopWatch >= 1);
		await page.evaluate(() => window.release('a'));
		await settled();
		assert.deepEqual(await live(), { watches: [], subscriptions: [] });
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('leaving the Tasks view while a watch is still starting leaves no watch behind', async () => {
	await harness(async ({ live, page, set, settled, showView, until }) => {
		await set('holdStartFor', 'a');
		await showView('tasks');
		await until(
			() => window.calls.startWatch >= 2 && window.calls.subscribeWatch >= 1,
		);
		await showView('tree');
		await until(() => window.calls.stopWatch >= 1);
		await page.evaluate(() => window.release('start:a'));
		await settled();
		assert.deepEqual(await live(), { watches: [], subscriptions: [] });
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('closing the folder tab while a task-view watch is subscribing leaves no watch behind', async () => {
	await harness(async ({ live, page, set, settled, showView, until }) => {
		await set('holdSubscribeFor', 'a');
		await showView('tasks');
		await until(() => window.calls.subscribeWatch >= 2);
		await page.evaluate(() => window.unmountPanel());
		// The unmount has committed once the root's subscribed watch is stopped.
		await until(() => window.calls.stopWatch >= 1);
		await page.evaluate(() => window.release('a'));
		await settled();
		assert.deepEqual(await live(), { watches: [], subscriptions: [] });
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('a task-view watch whose subscription keeps failing is stopped and rescanned once, not polled', async () => {
	await harness(async ({ calls, live, page, set, showView, until }) => {
		await set('failSubscribeFor', 'a');
		await showView('tasks');
		// The refused watch earns one catch-up rescan.
		await until(() => window.calls.taskScans >= 2);
		// Give a loop, if there were one, time to show itself: more than two
		// refresh intervals.
		await page.waitForTimeout(2500);
		assert.equal(
			(await calls()).taskScans,
			2,
			'a failing watch must not rescan on every round',
		);
		assert.deepEqual(await live(), { watches: [''], subscriptions: [''] });
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('a subscription that fails after a rescan superseded it is stopped and schedules nothing', async () => {
	await harness(
		async ({ calls, live, page, refresh, set, settled, showView, until }) => {
			await set('holdSubscribeFor', 'a');
			await set('failHeldSubscribeFor', 'a');
			await showView('tasks');
			await until(() => window.calls.subscribeWatch >= 2);
			await set('taskDirectories', ['b']);
			await refresh();
			await until(
				() => window.calls.taskScans >= 2 && window.calls.subscribeWatch >= 4,
			);
			await page.evaluate(() => window.release('a'));
			await settled();
			assert.equal(
				(await calls()).taskScans,
				2,
				'a superseded failure must not rescan',
			);
			assert.deepEqual(await live(), {
				watches: ['', 'b'],
				subscriptions: ['', 'b'],
			});
		},
	);
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('a watch the server reports unavailable is rescanned once, not polled', async () => {
	await harness(async ({ calls, live, page, settled, showView, until }) => {
		await showView('tasks');
		await until(() => window.calls.subscribeWatch >= 2);
		const loaded = await settled();
		await page.evaluate(() => window.emitWatchEvent('a', 'unavailable'));
		// The catch-up rescan restarts both watches.
		await until(
			(before) =>
				window.calls.taskScans >= before.taskScans + 1 &&
				window.calls.subscribeWatch >= before.subscribeWatch + 2,
			loaded,
		);
		// The server reports `a` unavailable again on its new watch.
		await page.evaluate(() => window.emitWatchEvent('a', 'unavailable'));
		await page.waitForTimeout(2500);
		assert.equal(
			(await calls()).taskScans,
			loaded.taskScans + 1,
			'an unavailable watch earns one catch-up rescan',
		);
		assert.deepEqual(await live(), {
			watches: ['', 'a'],
			subscriptions: ['', 'a'],
		});
	});
});

// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running
test('a task-view watch that cannot start is rescanned once and leaves nothing to stop', async () => {
	await harness(async ({ calls, live, page, set, showView, until }) => {
		await set('failStartFor', 'a');
		await showView('tasks');
		await until(() => window.calls.taskScans >= 2);
		await page.waitForTimeout(2500);
		assert.equal(
			(await calls()).taskScans,
			2,
			'a watch that cannot start must not rescan on every round',
		);
		assert.deepEqual(await live(), { watches: [''], subscriptions: [''] });
	});
});
