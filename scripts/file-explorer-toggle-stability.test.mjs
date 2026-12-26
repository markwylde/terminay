import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Expanding or collapsing one folder is that folder's change alone: the other
// expanded folders keep their watch and their rows, and a folder that has been
// deleted from disk leaves the tree without raising a workspace failure. The
// real hook and the real tree run here against a file system the test edits.

const HARNESS = `
	import React from 'react';
	import { createRoot } from 'react-dom/client';
	import { ClientError } from '@terminay/client-core';
	import { FileExplorerTree } from './src/workspace/FileExplorerTree.tsx';
	import { useFileExplorerController } from './src/workspace/useFileExplorerController.ts';

	const ROOT = '/workspace/a';
	// Every directory on the fake server, with the entries it holds. A name
	// ending in a slash is a directory.
	const disk = window.disk = {
		'': ['one/', 'two/', 'three/', 'notes.txt'],
		one: ['inner/', 'one.txt'],
		'one/inner': ['deep.txt'],
		two: ['two.txt'],
		three: [],
	};
	const calls = window.calls = { listFolder: [], startWatch: [], stopWatch: [], errors: [] };
	const watches = new Map();
	const listeners = new Map();
	window.liveWatches = () => [...watches.values()].sort();
	/** What a file system watch on \`resource\` reports when \`leaf\` changes. */
	window.changed = (resource, leaf) => {
		for (const [id, watched] of watches)
			if (watched === resource)
				listeners.get(id)?.({ resource: resource === '' ? leaf : resource + '/' + leaf, kind: 'changed' });
	};
	window.slow = false;
	// A directory the server cannot read though its parent still lists it.
	window.unreadable = null;

	const clients = {
		fileViewerClient: {
			async listFolder(path) {
				const resource = path === '.' ? '' : path;
				calls.listFolder.push(resource);
				await new Promise((resolve) => setTimeout(resolve, window.slow ? 700 : 5));
				const names = resource === window.unreadable ? undefined : disk[resource];
				if (names === undefined) throw new ClientError('not_found', 'requested file resource is unavailable', { retryable: true });
				return {
					entries: names.map((entry) => {
						const name = entry.replace('/', '');
						return {
							kind: entry.endsWith('/') ? 'directory' : 'file',
							isSymbolicLink: false,
							name,
							relativePath: resource === '' ? name : resource + '/' + name,
							size: 0,
						};
					}),
				};
			},
		},
		fileObservationClient: {
			async startWatch(projectId, resource) {
				calls.startWatch.push(resource);
				const subscriptionId = 'watch-' + calls.startWatch.length;
				watches.set(subscriptionId, resource);
				return { subscriptionId, projectId, resource, cursor: 0 };
			},
			async stopWatch(id) { calls.stopWatch.push(watches.get(id)); watches.delete(id); },
			async subscribeWatch(handle, listener) {
				listeners.set(handle.subscriptionId, listener);
				return () => { listeners.delete(handle.subscriptionId); };
			},
		},
		gitClient: {
			async list() { return { defaultBranch: null, repositoryRoot: null, state: 'not-a-repository', worktrees: [] }; },
			async subscribeStatusChanges() { return () => {}; },
		},
	};
	const project = { id: 'project-a', serverId: 'server-a', rootFolder: ROOT, title: 'A', panelIds: [], isFileExplorerOpen: true, creationStatus: 'ready' };
	const noop = () => {};

	function Explorer() {
		const api = useFileExplorerController({
			...clients,
			isServerFileViewer: true,
			onOpenFile: noop,
			onOperationError: (feature, error) => { calls.errors.push(feature + ': ' + error.message); return error.message; },
			onOperationSucceeded: noop,
			onSetError: noop,
			project,
		});
		window.reload = api.refreshFileExplorerTree;
		return (
			<FileExplorerTree
				directoryChildren={api.directoryChildren}
				directoryCuts={api.directoryCuts}
				directoryErrors={api.directoryErrors}
				expandedPaths={api.expandedPaths}
				gitStatuses={api.gitStatuses}
				loadingPaths={api.loadingPaths}
				onOpenFile={noop} onOpenFolder={noop} onToggleDirectory={api.toggleDirectory}
				onRename={noop} onDelete={noop} onNewFile={noop} onNewFolder={noop}
				onOpenTerminal={noop} onCopyPath={noop} onCopyRelativePath={noop}
				rootPath={ROOT}
			/>
		);
	}
	createRoot(document.getElementById('root')).render(<Explorer />);
`;

async function harness(run) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-explorer-toggle-'));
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
		const pageErrors = [];
		page.on('pageerror', (error) => pageErrors.push(error.message));
		await page.setContent('<div id="root"></div>');
		await page.addScriptTag({ path: bundle });
		const calls = () => page.evaluate(() => structuredClone(window.calls));
		/** Wait past the watch debounce and its settling read. */
		const settled = async () => {
			let previous = '';
			let quiet = 0;
			for (let attempt = 0; attempt < 100; attempt += 1) {
				await page.waitForTimeout(50);
				const current = JSON.stringify(await calls());
				quiet = current === previous ? quiet + 1 : 0;
				if (quiet === 6) return JSON.parse(current);
				previous = current;
			}
			throw new Error(`the explorer never settled: ${previous}`);
		};
		const row = (name) =>
			page.locator('.file-explorer-tree-item', {
				has: page.getByText(name, { exact: true }),
			});
		const rows = () => page.locator('.file-explorer-tree-name').allTextContents();
		const liveWatches = () => page.evaluate(() => window.liveWatches());
		/** Every feedback line drawn from now on, however briefly. */
		const recordFeedback = () =>
			page.evaluate(() => {
				window.feedback = [];
				new MutationObserver((records) => {
					for (const { addedNodes } of records)
						for (const node of addedNodes)
							if (node instanceof Element)
								for (const line of [node, ...node.querySelectorAll('*')])
									if (line.classList.contains('file-explorer-tree-feedback'))
										window.feedback.push(line.textContent);
				}).observe(document.body, { childList: true, subtree: true });
			});
		const feedback = () => page.evaluate(() => window.feedback);
		await settled();
		await run({ calls, feedback, liveWatches, page, recordFeedback, row, rows, settled });
		assert.deepEqual(pageErrors, []);
	} finally {
		await browser.close();
		await rm(directory, { recursive: true, force: true });
	}
}

// @covers file-explorer-and-folder-tabs: Expanding or collapsing a folder disturbs no other folder
test('expanding and collapsing a folder leaves the other folders alone', async () => {
	await harness(async ({ feedback, liveWatches, recordFeedback, row, rows, settled }) => {
		await row('one').click();
		await row('three').click();
		const before = await settled();
		await recordFeedback();

		await row('two').click();
		const expanded = await settled();
		assert.deepEqual(expanded.startWatch.slice(before.startWatch.length), ['two']);
		assert.deepEqual(expanded.stopWatch, before.stopWatch);
		assert.deepEqual(
			[...new Set(expanded.listFolder.slice(before.listFolder.length))],
			['two'],
			'only the expanded folder is listed',
		);

		await row('two').click();
		const collapsed = await settled();
		assert.deepEqual(collapsed.startWatch, expanded.startWatch);
		assert.deepEqual(collapsed.stopWatch.slice(expanded.stopWatch.length), ['two']);
		assert.deepEqual(collapsed.listFolder, expanded.listFolder);

		assert.deepEqual(await liveWatches(), ['', 'one', 'three']);
		assert.deepEqual(await feedback(), ['Loading…'], 'only the folder with no rows yet says it is loading');
		assert.deepEqual(await rows(), ['one', 'inner', 'one.txt', 'two', 'three', 'notes.txt']);
	});
});

// @covers file-explorer-and-folder-tabs: Expanding or collapsing a folder disturbs no other folder
test('a folder inside a collapsed folder is not watched, and is read again when it is shown', async () => {
	await harness(async ({ liveWatches, page, row, rows, settled }) => {
		await row('one').click();
		await row('inner').click();
		await settled();
		await row('one').click();
		await settled();
		assert.deepEqual(await liveWatches(), ['']);

		await page.evaluate(() => { window.disk['one/inner'] = ['later.txt']; });
		await row('one').click();
		await settled();
		assert.deepEqual(await liveWatches(), ['', 'one', 'one/inner']);
		assert.ok((await rows()).includes('later.txt'));
	});
});

// @covers file-explorer-and-folder-tabs: Expanding or collapsing a folder disturbs no other folder
test('refreshing a listed folder keeps its rows and adds no loading line', async () => {
	await harness(async ({ feedback, page, recordFeedback, row, rows, settled }) => {
		await row('one').click();
		await row('three').click();
		await settled();
		await recordFeedback();
		const shown = await rows();
		await page.evaluate(() => { window.slow = true; window.reload(); });
		await page.waitForTimeout(400);
		assert.deepEqual(await rows(), shown);
		await page.waitForTimeout(600);
		assert.deepEqual(await feedback(), []);
	});
});

// @covers file-explorer-and-folder-tabs: A folder that has gone leaves the tree quietly
test('an expanded folder deleted from disk leaves the tree with no failure', async () => {
	await harness(async ({ feedback, liveWatches, page, recordFeedback, row, rows, settled }) => {
		await row('one').click();
		await row('inner').click();
		await row('two').click();
		await settled();
		await recordFeedback();
		await page.evaluate(() => {
			delete window.disk.one;
			delete window.disk['one/inner'];
			window.disk[''] = ['two/', 'three/', 'notes.txt'];
			window.changed('one/inner', 'deep.txt');
			window.changed('one', 'inner');
			window.changed('', 'one');
		});
		await settled();
		assert.deepEqual(await rows(), ['two', 'two.txt', 'three', 'notes.txt']);
		assert.deepEqual(await liveWatches(), ['', 'two']);

		// The folder that is gone is not asked for again, whatever is toggled.
		const gone = await settled();
		await row('two').click();
		await row('two').click();
		await row('three').click();
		await page.evaluate(() => window.reload());
		const later = await settled();
		assert.deepEqual(
			later.listFolder.slice(gone.listFolder.length).filter((path) => path.startsWith('one')),
			[],
		);
		assert.deepEqual(later.errors, []);
		assert.ok(!(await feedback()).some((line) => /find/.test(line)));
	});
});

// @covers file-explorer-and-folder-tabs: A folder that has gone leaves the tree quietly
test('expanding a folder deleted a moment ago removes its row', async () => {
	await harness(async ({ page, row, rows, settled }) => {
		await page.evaluate(() => {
			delete window.disk.two;
			window.disk[''] = ['one/', 'three/', 'notes.txt'];
		});
		await row('two').click();
		const after = await settled();
		assert.deepEqual(await rows(), ['one', 'three', 'notes.txt']);
		assert.deepEqual(after.errors, []);
	});
});

// @covers file-explorer-and-folder-tabs: A folder that has gone leaves the tree quietly
test('a folder its parent still lists says so in its own place', async () => {
	await harness(async ({ page, row, settled }) => {
		await page.evaluate(() => { window.unreadable = 'two'; });
		await row('two').click();
		const after = await settled();
		assert.deepEqual(after.errors, []);
		assert.equal(
			await page.locator('.file-explorer-tree-feedback--error').textContent(),
			'Can’t find this folder. Reload to look again.',
		);
	});
});

// @covers file-explorer-and-folder-tabs: A folder that has gone leaves the tree quietly
test('a missing project root is still reported as a failure', async () => {
	await harness(async ({ page, settled }) => {
		await page.evaluate(() => { delete window.disk['']; window.reload(); });
		const after = await settled();
		assert.deepEqual([...new Set(after.errors)], ['Explorer: requested file resource is unavailable']);
	});
});

// @covers file-explorer-and-folder-tabs: A folder that has gone leaves the tree quietly
test('a folder replaced on disk is watched afresh', async () => {
	await harness(async ({ liveWatches, page, row, rows, settled }) => {
		await row('one').click();
		const before = await settled();
		// Deleted and made again between two listings: the old watch is on a
		// directory that no longer exists, and only the parent can say so.
		await page.evaluate(() => {
			window.disk.one = ['fresh.txt'];
			window.changed('', 'one');
		});
		const after = await settled();
		assert.deepEqual(after.startWatch.slice(before.startWatch.length), ['one']);
		assert.deepEqual(await liveWatches(), ['', 'one']);
		assert.ok((await rows()).includes('fresh.txt'));
	});
});
