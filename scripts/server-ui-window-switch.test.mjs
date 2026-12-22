import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

/*
 * A window that changes server is bound to the incoming server before the
 * outgoing document has gone, and every bundle on disk has the same opaque
 * origin. The real host module runs here over a stand-in for Electron.
 */

const directory = await mkdtemp(join(tmpdir(), 'terminay-window-switch-'));
test.after(() => rm(directory, { recursive: true, force: true }));
const outfile = join(directory, 'serverUiHost.mjs');
const handlers = new Map();
globalThis.__windowSwitchIpc = {
	handle: (channel, handler) => handlers.set(channel, handler),
	on: () => undefined,
};
await build({
	bundle: true,
	entryPoints: ['electron/serverUiHost.ts'],
	format: 'esm',
	logLevel: 'silent',
	outfile,
	platform: 'node',
	plugins: [
		{
			name: 'electron-stand-in',
			setup(api) {
				api.onResolve({ filter: /^electron$/ }, () => ({
					path: 'electron',
					namespace: 'stand-in',
				}));
				api.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({
					contents: `
						export const ipcMain = globalThis.__windowSwitchIpc;
						export const app = {}, dialog = {}, shell = {};
						export class BrowserWindow {}`,
				}));
			},
		},
	],
});
const { bindServerUiWindow, showsBoundServerUi } = await import(
	pathToFileURL(outfile).href
);

const bundle = (name) =>
	pathToFileURL(join(directory, name, 'index.html')).href;

function context(profileId) {
	return {
		schemaVersion: 1,
		bootstrapVersion: 1,
		sourceId: 'source-1',
		windowId: 'window-1',
		serverId: `server-${profileId}`,
		profileId,
		bundleId: 'bundle_12345678',
		applicationProtocolVersion: '1',
		hostKind: 'desktop',
		hostBridgeVersion: 1,
		byteEndpointVersion: 1,
		capabilities: { account: 1 },
	};
}

function fakeWindow(url) {
	const webContents = Object.assign(new EventEmitter(), {
		id: 7,
		mainFrame: { url },
		session: Object.assign(new EventEmitter(), {
			setPermissionCheckHandler: () => undefined,
			setPermissionRequestHandler: () => undefined,
		}),
		setWindowOpenHandler: () => undefined,
	});
	return Object.assign(new EventEmitter(), {
		webContents,
		isDestroyed: () => false,
	});
}

// @covers account-sync: Only the Local bundle may use the account
for (const [from, to] of [
	['remote', 'local'],
	['local', 'remote'],
])
	test(`while a window changes from ${from} to ${to}, the outgoing document is told and granted nothing`, async () => {
		const window = fakeWindow(bundle(from));
		const { webContents } = window;
		const asked = [];
		const bind = (name) =>
			bindServerUiWindow({
				window,
				expectedOrigin: bundle(name),
				initialUrl: bundle(name),
				context: context(name),
				preloadPath: '',
				onHostAction: (request) => {
					asked.push([name, request.action.type]);
					return 'answered';
				},
			});
		const event = () => ({
			sender: webContents,
			senderFrame: webContents.mainFrame,
		});
		const request = async (name) =>
			handlers.get('server-ui-host:request-action')(event(), {
				schemaVersion: 1,
				bridgeVersion: 1,
				sourceId: 'source-1',
				windowId: 'window-1',
				profileId: name,
				serverId: `server-${name}`,
				userGesture: true,
				action: { type: 'account.read' },
			});
		const readContext = async () =>
			handlers.get('server-ui-host:get-context')(event());

		bind(from);
		assert.equal(showsBoundServerUi(webContents), true);
		assert.equal(await request(from), 'answered');

		bind(to);
		assert.equal(showsBoundServerUi(webContents), false);
		await assert.rejects(readContext(), /changing to another server/u);
		await assert.rejects(request(to), /changing to another server/u);
		assert.deepEqual(asked, [[from, 'account.read']]);

		webContents.mainFrame.url = bundle(to);
		assert.equal(showsBoundServerUi(webContents), true);
		assert.equal((await readContext()).profileId, to);
		assert.equal(await request(to), 'answered');
	});
