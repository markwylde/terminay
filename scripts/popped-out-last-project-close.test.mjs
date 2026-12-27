import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Closing a popped-out window changes nothing on the server, so closing its
// only project has to close that project on the server before the window goes.
// Otherwise the project and its terminals keep running (#1467).

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(
	join(process.cwd(), '.popped-out-close-test-'),
);

async function bundle(entryPoint, outputName) {
	const outputPath = join(testDirectory, outputName);
	await build({
		entryPoints: [entryPoint],
		outfile: outputPath,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react'],
		loader: { '.css': 'empty' },
		logLevel: 'silent',
	});
	return require(outputPath);
}

const { useProjectCollection } = await bundle(
	'src/workspace/useProjectCollection.ts',
	'use-project-collection.cjs',
);
const { defaultTerminalSettings } = await bundle(
	'src/terminalSettings.ts',
	'terminal-settings.cjs',
);

test.after(() => rm(testDirectory, { force: true, recursive: true }));

const snapshot = {
	viewOrder: ['view-default', 'view-popout'],
	views: {
		'view-default': { id: 'view-default', projectIds: [] },
		'view-popout': { id: 'view-popout', projectIds: ['project-1'] },
	},
	projects: {
		'project-1': {
			id: 'project-1',
			name: 'Project 1',
			root: '/home/terminay',
			viewId: 'view-popout',
			folderIds: [],
			panelIds: [],
			sidebar: {
				expandedAgentEntryIds: [],
				expandedDocumentationFolderIds: [],
				sidebarPanelOrder: ['explorer', 'agents', 'documentation'],
			},
		},
	},
};

const settled = () => new Promise((resolve) => setImmediate(resolve));

/** Close the only project of a popped-out window; report what it asked for. */
async function closeOnlyProject({
	confirm,
	closeProject,
	closeView,
	options,
	presses = 1,
	presentsEveryView,
} = {}) {
	const calls = [];
	globalThis.window = { close: () => calls.push('window.close') };
	const workspaceSnapshotStore = {
		snapshot,
		subscribe: () => () => {},
		closeProject: async (projectId) => {
			await settled();
			calls.push(`project.close ${projectId}`);
			await closeProject?.();
		},
		closeView: async (viewId) => {
			await closeView?.();
			calls.push(`view.close ${viewId}`);
		},
	};
	let collection;
	function Probe() {
		collection = useProjectCollection({
			isAdoptWindow: false,
			projectColorScope: 'desktop-local',
			sidebarVisibilityScope: 'desktop-local',
			sidebarSettings: defaultTerminalSettings.sidebar,
			stayOpenWhenEmpty: false,
			workspaceSnapshotStore,
			workspaceViewId: 'view-popout',
			confirmProjectClose: confirm,
			presentsEveryView,
		});
		return null;
	}
	renderToStaticMarkup(React.createElement(Probe));
	for (let press = 0; press < presses; press += 1)
		collection.closeProject('project-1', options);
	for (let turn = 0; turn < 10; turn += 1) await settled();
	delete globalThis.window;
	return calls;
}

// @covers workspace-dashboard: The main window outlives its last project
test('the only project is closed on the server before its popped-out window closes', async () => {
	assert.deepEqual(await closeOnlyProject({ confirm: async () => true }), [
		'project.close project-1',
		'view.close view-popout',
		'window.close',
	]);
});

test('cancelling Close project leaves the project and the window', async () => {
	assert.deepEqual(await closeOnlyProject({ confirm: async () => false }), []);
});

test('a project the server did not close keeps its window', async () => {
	const calls = await closeOnlyProject({
		closeProject: async () => {
			throw new Error('offline');
		},
	});
	assert.deepEqual(calls, ['project.close project-1']);
});

test('the window stays when its emptied view cannot be removed', async () => {
	const calls = await closeOnlyProject({
		closeView: async () => {
			throw new Error('view must be empty before close');
		},
	});
	assert.deepEqual(calls, ['project.close project-1']);
});

test('closing again before the server answers sends one close', async () => {
	assert.deepEqual(await closeOnlyProject({ presses: 2 }), [
		'project.close project-1',
		'view.close view-popout',
		'window.close',
	]);
});

test('discarding a project that is being replaced keeps the window', async () => {
	const calls = await closeOnlyProject({
		options: { skipConfirmation: true, keepWindow: true },
	});
	assert.deepEqual(calls, ['project.close project-1']);
});

test('a browser closes the project and removes no view', async () => {
	assert.deepEqual(await closeOnlyProject({ presentsEveryView: true }), [
		'project.close project-1',
		'window.close',
	]);
});
