import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// A Folder tab loads its root, and each directory is listed when it is
// expanded. Two rules keep a tree honest while those listings overlap:
//
//   * a directory listing belongs to the tree load that asked for it, so a
//     listing that resolves or fails after the tree was replaced never reaches
//     the newer tree;
//   * re-expanding a folder that already has children keeps them, rather than
//     resetting them to whatever a fresh listing happens to say.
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

	// Listings are deferred per relative path, in call order, so the test
	// decides when, and in which order, each directory read resolves. Two reads
	// of the same path (an expansion, then the tree's own load of that folder)
	// are kept apart by their occurrence.
	const pending = new Map();
	const calls = { listFolder: [] };
	window.calls = calls;

	const fileViewerClient = {
		listFolder(relativePath) {
			calls.listFolder.push(relativePath);
			return new Promise((resolve, reject) => {
				const list = pending.get(relativePath) ?? [];
				list.push({ resolve, reject });
				pending.set(relativePath, list);
			});
		},
	};

	const takePending = (relativePath, occurrence) => {
		const list = pending.get(relativePath);
		if (list === undefined || list.length <= occurrence) {
			throw new Error('no listing is pending for ' + relativePath + ' at ' + occurrence);
		}
		const [taken] = list.splice(occurrence, 1);
		return taken;
	};

	window.resolveList = (relativePath, entries, occurrence = 0) => {
		takePending(relativePath, occurrence).resolve({ entries });
	};
	window.resolveListIfPending = (relativePath, entries) => {
		const list = pending.get(relativePath);
		if (list === undefined || list.length === 0) return false;
		window.resolveList(relativePath, entries);
		return true;
	};
	window.rejectList = (relativePath, message, occurrence = 0) => {
		takePending(relativePath, occurrence).reject(new Error(message));
	};

	const settingsClient = {
		get: async () => defaultTerminalSettings,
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
		fileObservationClient: {
			startWatch: async () => ({ subscriptionId: 'watch' }),
			stopWatch: async () => {},
			subscribeWatch: async () => () => {},
		},
	};

	const api = { id: 'panel-1', setTitle() {}, updateParameters() {} };
	const containerApi = { activePanel: { id: 'panel-1' } };

	function Harness() {
		const [folderPath, setFolderPath] = React.useState('/root');
		window.setFolderPath = setFolderPath;
		return (
			<DesignRoot>
				<TerminalSettingsClientProvider client={settingsClient}>
					<TerminalPanelClientContext.Provider value={clientContext}>
						<Page>
							<FolderPanel api={api} containerApi={containerApi} params={{ folderPath }} />
						</Page>
					</TerminalPanelClientContext.Provider>
				</TerminalSettingsClientProvider>
			</DesignRoot>
		);
	}

	createRoot(document.getElementById('root')).render(<Harness />);
`;

const entry = (kind, name, relativePath) => ({
	kind,
	name,
	relativePath,
	size: 0,
	mtimeMs: 0,
});

async function harness(run) {
	const directory = await mkdtemp(join(tmpdir(), 'terminay-folder-tab-expand-'));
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

		const listCalls = () => page.evaluate(() => window.calls.listFolder.slice());
		const bodyText = () => page.evaluate(() => document.body.textContent ?? '');
		const resolveList = (relativePath, entries, occurrence = 0) =>
			page.evaluate(
				([path, value, index]) => window.resolveList(path, value, index),
				[relativePath, entries, occurrence],
			);
		const resolveListIfPending = (relativePath, entries) =>
			page.evaluate(
				([path, value]) => window.resolveListIfPending(path, value),
				[relativePath, entries],
			);
		const rejectList = (relativePath, message, occurrence = 0) =>
			page.evaluate(
				([path, value, index]) => window.rejectList(path, value, index),
				[relativePath, message, occurrence],
			);
		const navigateTo = (folderPath) =>
			page.evaluate((value) => window.setFolderPath(value), folderPath);
		const waitFor = async (description, predicate, attempts = 60) => {
			for (let attempt = 0; attempt < attempts; attempt += 1) {
				if (await predicate()) return;
				await page.waitForTimeout(50);
			}
			throw new Error(`timed out waiting for ${description}`);
		};
		const waitForListing = (relativePath, count) =>
			waitFor(
				`listing ${relativePath} (${count})`,
				async () => (await listCalls()).filter((path) => path === relativePath).length >= count,
			);
		const waitForText = (text) =>
			waitFor(`text ${JSON.stringify(text)}`, async () => (await bodyText()).includes(text));
		const clickSummary = () =>
			page.locator('details.folder-viewer__tree-directory > summary').first().click();
		const clickRefresh = () => page.getByRole('button', { name: 'Refresh' }).click();
		/** Lets React settle so a late result, if it were going to land, has landed. */
		const settle = () => page.waitForTimeout(250);

		await run({
			page,
			errors,
			listCalls,
			bodyText,
			resolveList,
			resolveListIfPending,
			rejectList,
			navigateTo,
			waitFor,
			waitForListing,
			waitForText,
			clickSummary,
			clickRefresh,
			settle,
		});
		assert.deepEqual(errors, []);
	} finally {
		await browser.close();
		await rm(directory, { recursive: true, force: true });
	}
}

// @covers file-explorer-and-folder-tabs: Directory listings belong to the tree load that requested them
test('a directory listing that resolves after a refresh is not grafted into the new tree', async () => {
	await harness(async ({ bodyText, resolveList, waitForListing, waitForText, clickSummary, clickRefresh, settle }) => {
		await waitForListing('.', 1);
		await resolveList('.', [entry('directory', 'sub', 'sub')]);
		await waitForText('sub');

		// Expand sub; its listing stays in flight while the person refreshes.
		await clickSummary();
		await waitForListing('sub', 1);
		await clickRefresh();
		await waitForListing('.', 2);
		await resolveList('.', [entry('directory', 'sub', 'sub')]);
		await waitForText('sub');

		// The stale expand result arrives after the refresh and must be dropped.
		await resolveList('sub', [entry('file', 'stale.txt', 'sub/stale.txt')]);
		await settle();
		assert.equal(
			(await bodyText()).includes('stale.txt'),
			false,
			'a listing from the replaced tree load must not appear under the refreshed tree',
		);
	});
});

test('a directory listing that fails after a refresh surfaces no stale error', async () => {
	await harness(async ({ bodyText, resolveList, rejectList, waitForListing, waitForText, clickSummary, clickRefresh, settle }) => {
		await waitForListing('.', 1);
		await resolveList('.', [entry('directory', 'sub', 'sub')]);
		await waitForText('sub');

		await clickSummary();
		await waitForListing('sub', 1);
		await clickRefresh();
		await waitForListing('.', 2);
		await resolveList('.', [entry('directory', 'sub', 'sub')]);
		await waitForText('sub');

		await rejectList('sub', 'superseded-read-failed');
		await settle();
		assert.equal(
			(await bodyText()).includes('superseded-read-failed'),
			false,
			'a superseded expansion must not surface a load error in the refreshed tree',
		);
	});
});

// @covers file-explorer-and-folder-tabs: Directory listings belong to the tree load that requested them
test('a directory listing that resolves after navigating into another folder is not grafted', async () => {
	await harness(async ({ bodyText, resolveList, navigateTo, waitForListing, waitForText, clickSummary, settle }) => {
		await waitForListing('.', 1);
		await resolveList('.', [entry('directory', 'a', 'a')]);
		await waitForText('a');

		// Expand a, then open it as the tree's root before its listing arrives.
		// Both reads name "a"; the expansion is the first, the new root the
		// second.
		await clickSummary();
		await waitForListing('a', 1);
		await navigateTo('/root/a');
		await waitForListing('a', 2);
		await resolveList('a', [entry('file', 'inside.txt', 'a/inside.txt')], 1);
		await waitForText('inside.txt');

		// The superseded expansion targets the new root's own path and must be
		// dropped rather than replacing its children.
		await resolveList('a', [entry('file', 'stale.txt', 'a/stale.txt')], 0);
		await settle();
		const text = await bodyText();
		assert.equal(text.includes('inside.txt'), true, 'the new root is shown');
		assert.equal(
			text.includes('stale.txt'),
			false,
			'a listing from the replaced tree load must not appear under the new root',
		);
	});
});

// @covers file-explorer-and-folder-tabs: Directory listings belong to the tree load that requested them
test('re-expanding a folder keeps the children it already loaded', async () => {
	await harness(async ({ bodyText, listCalls, resolveList, resolveListIfPending, waitFor, waitForListing, waitForText, clickSummary, settle }) => {
		await waitForListing('.', 1);
		await resolveList('.', [entry('directory', 'sub', 'sub')]);
		await waitForText('sub');

		await clickSummary();
		await waitForListing('sub', 1);
		await resolveList('sub', [entry('file', 'kept.txt', 'sub/kept.txt')]);
		await waitForText('kept.txt');

		// Collapse and expand again: the folder already has children. A fresh
		// listing may or may not be issued; if it is, resolve it with a
		// replacement the test expects to be ignored.
		await clickSummary();
		await clickSummary();
		await waitFor(
			'a second listing decision',
			async () => (await listCalls()).filter((path) => path === 'sub').length >= 2,
			20,
		).catch(() => {});
		await resolveListIfPending('sub', [entry('file', 'replacement.txt', 'sub/replacement.txt')]);
		await settle();

		const text = await bodyText();
		assert.equal(text.includes('kept.txt'), true, 're-expanding must not reset already-loaded children');
		assert.equal(text.includes('replacement.txt'), false, 'a re-expand listing must not replace loaded children');
	});
});
