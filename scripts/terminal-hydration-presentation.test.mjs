// Renders the terminal tab and panel bundled from source, so it needs the
// workspace packages built: it runs in test:scripts:built.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// @covers terminal-workspace: Hydration presentation for an inactive tab
test('a hydrating terminal shows a tab loader and an undecorated empty body', async (t) => {
	const directory = await mkdtemp(join(process.cwd(), '.terminal-hydration-presentation-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const output = join(directory, 'terminal.cjs');
	await build({
		stdin: {
			contents: [
				"export { TerminalPanel, TerminalPanelClientContext } from './src/components/TerminalPanel.tsx';",
				"export { TerminalTab } from './src/components/TerminalTab.tsx';",
				"export { TerminalSettingsClientProvider } from './src/hooks/useTerminalSettings.ts';",
				"export { defaultTerminalSettings } from './src/terminalSettings.ts';",
			].join('\n'),
			loader: 'ts',
			resolveDir: process.cwd(),
		},
		outfile: output,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		jsx: 'automatic',
		loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.wasm': 'empty' },
		external: ['react', 'react-dom'],
		logLevel: 'silent',
	});
	for (const [key, value] of [
		['document', { body: {} }],
		['window', globalThis],
	]) {
		const had = Object.hasOwn(globalThis, key);
		const previous = globalThis[key];
		globalThis[key] = value;
		t.after(() => {
			if (had) globalThis[key] = previous;
			else delete globalThis[key];
		});
	}
	const m = createRequire(import.meta.url)(output);
	const api = {
		id: 'panel-a',
		title: 'Terminal 2',
		isActive: false,
		isVisible: false,
		group: {},
		onDidTitleChange: () => ({ dispose() {} }),
		onDidActiveChange: () => ({ dispose() {} }),
		onDidVisibilityChange: () => ({ dispose() {} }),
		setTitle() {},
		updateParameters() {},
	};
	const tab = (terminalHydrationStatus) =>
		renderToStaticMarkup(
			React.createElement(m.TerminalTab, {
				api,
				containerApi: {},
				params: { sessionId: 'session-a', emoji: '🚀', terminalHydrationStatus },
			}),
		);

	const hydratingTab = tab('loading');
	assert.match(hydratingTab, /class="[^"]*terminal-tab-loading-icon[^"]*" aria-label="Loading terminal"/u);
	assert.doesNotMatch(hydratingTab, /terminal-tab-emoji/u, 'the loader takes the icon position');
	const readyTab = tab('ready');
	assert.doesNotMatch(readyTab, /terminal-tab-loading-icon/u, 'the loader goes once hydrated');
	assert.match(readyTab, /terminal-tab-emoji/u);

	const settingsClient = {
		get: async () => m.defaultTerminalSettings,
		update: async (settings) => settings,
		reset: async () => m.defaultTerminalSettings,
		onChanged: () => () => {},
	};
	const body = renderToStaticMarkup(
		React.createElement(
			m.TerminalSettingsClientProvider,
			{ client: settingsClient },
			React.createElement(
				m.TerminalPanelClientContext.Provider,
				{
					value: {
						client: {},
						serverId: 'server-a',
						projectId: 'project-a',
						clientId: 'client-a',
						projectRoot: '/root',
					},
				},
				React.createElement(m.TerminalPanel, {
					api,
					containerApi: {},
					params: { sessionId: 'session-a', terminalHydrationStatus: 'loading' },
				}),
			),
		),
	);
	const loading = body.match(/<div class="terminal-panel-loading"[^>]*>(.*?)<\/div>/u);
	assert.ok(loading, 'the body marks itself busy while hydrating');
	assert.equal(loading[1], '', 'the hydrating surface is empty: no mark and no copy');
	assert.doesNotMatch(body, /Loading terminal…|<img|<svg/u);
});
