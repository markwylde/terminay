import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const directory = await mkdtemp(join(process.cwd(), '.connection-milestones-test-'));
test.after(() => rm(directory, { force: true, recursive: true }));
const electronStub = join(directory, 'electron-stub.mjs');
await writeFile(
	electronStub,
	`import { EventEmitter } from 'node:events';
export const ipcMain = new EventEmitter();
ipcMain.handle = () => undefined;
export const app = { getPath: () => '/tmp' };
export class BrowserWindow {}
export const dialog = {};
export const shell = {};
export const session = {};
`,
);
const entry = join(directory, 'entry.ts');
await writeFile(
	entry,
	`export { bindServerUiWindow } from ${JSON.stringify(resolve('electron/serverUiHost.ts'))};
export * from ${JSON.stringify(resolve('electron/diagnostics/connectionMilestones.ts'))};
export { DIAGNOSTIC_EVENT_NAMES, DiagnosticSourceRateLimiter } from ${JSON.stringify(resolve('electron/diagnostics/core.ts'))};
`,
);
const outfile = join(directory, 'milestones.mjs');
await build({
	entryPoints: [entry],
	outfile,
	bundle: true,
	format: 'esm',
	platform: 'node',
	alias: { '@terminay/protocol': resolve('packages/protocol/src/index.ts') },
	plugins: [
		{
			name: 'electron-stub',
			setup(bundler) {
				bundler.onResolve({ filter: /^electron$/ }, () => ({
					path: pathToFileURL(electronStub).href,
					external: true,
				}));
			},
		},
	],
	logLevel: 'silent',
});
const {
	bindServerUiWindow,
	DIAGNOSTIC_EVENT_NAMES,
	DiagnosticSourceRateLimiter,
	localConnectionEvent,
	observeLocalConnection,
	windowConnectionEvent,
} = await import(pathToFileURL(outfile).href);
const { ipcMain } = await import(pathToFileURL(electronStub).href);

const REPORT = 'server-ui-host:report-connection-milestone';
const URL_BOUND = 'file:///app/index.html';

function boundWindow(t) {
	const reported = [];
	const mainFrame = { url: URL_BOUND };
	const session = Object.assign(new EventEmitter(), {
		setPermissionCheckHandler: () => undefined,
		setPermissionRequestHandler: () => undefined,
		setDevicePermissionHandler: () => undefined,
	});
	const webContents = Object.assign(new EventEmitter(), {
		id: 41,
		mainFrame,
		session,
		setWindowOpenHandler: () => undefined,
	});
	const window = Object.assign(new EventEmitter(), {
		webContents,
		isDestroyed: () => false,
	});
	bindServerUiWindow({
		window,
		context: {
			applicationProtocolVersion: '1',
			bootstrapVersion: 1,
			bundleId: 'bundle_local_1234',
			byteEndpointVersion: 1,
			capabilities: {},
			hostBridgeVersion: 1,
			hostKind: 'desktop',
			profileId: 'local',
			schemaVersion: 1,
			serverId: 'server-a',
			sourceId: 'source-a',
			windowId: 'window-a',
		},
		expectedOrigin: URL_BOUND,
		hostPartitionKey: 'k'.repeat(32),
		initialUrl: URL_BOUND,
		preloadPath: '/app/preload.cjs',
		onConnectionMilestone: (...values) => reported.push(values),
	});
	t.after(() => window.emit('closed'));
	return { mainFrame, reported, webContents };
}

// @covers local-desktop-diagnostics: Diagnostic ownership stays in Desktop main
test('main takes a milestone only from the closed set and the bound document', (t) => {
	const { mainFrame, reported, webContents } = boundWindow(t);
	const report = (event, ...values) =>
		assert.doesNotThrow(() => ipcMain.emit(REPORT, event, ...values));
	const bound = { sender: webContents, senderFrame: mainFrame };
	report(bound, 'transport-opened', { secret: 'extra' });
	report(bound, 'free text');
	report(bound, { toString: () => 'handshake-done' });
	report(bound);
	report({ sender: webContents, senderFrame: { url: URL_BOUND } }, 'handshake-done');
	report({ sender: { id: 99, mainFrame }, senderFrame: mainFrame }, 'handshake-done');
	report({ sender: webContents, senderFrame: null }, 'handshake-done');
	assert.deepEqual(reported, [['transport-opened']]);
});

// @covers local-desktop-diagnostics: Local server connection milestones are recorded
test('a connection is recorded with its window, lane and number, and nothing else', () => {
	const events = [];
	const report = (observation) => events.push(localConnectionEvent(observation));
	const first = observeLocalConnection({ connection: 1, lane: 'primary', webContentsId: 41 }, report);
	first('accepted', false);
	first('hello-received');
	first('opened');
	const second = observeLocalConnection({ connection: 2, lane: 'primary', webContentsId: 41 }, report);
	second('accepted', true);
	first('closed');
	first('opened');
	const attached = observeLocalConnection({ connection: 3, lane: 'attached', webContentsId: 41 }, report);
	attached('accepted', false);
	const base = { lane: 'primary', webContentsId: 41 };
	assert.deepEqual(
		events.map(({ event, fields }) => [event, fields]),
		[
			['local-server.connection.accepted', { ...base, connection: 1, replaced: false }],
			['local-server.connection.hello-received', { ...base, connection: 1 }],
			['local-server.connection.opened', { ...base, connection: 1 }],
			['local-server.connection.accepted', { ...base, connection: 2, replaced: true }],
			['local-server.connection.closed', { ...base, connection: 1 }],
			['local-server.connection.accepted', { lane: 'attached', webContentsId: 41, connection: 3, replaced: false }],
		],
	);
	for (const { event } of events) assert.ok(DIAGNOSTIC_EVENT_NAMES.includes(event));
	const failing = observeLocalConnection({ connection: 4, lane: 'primary' }, () => {
		throw new Error('an observer that fails');
	});
	assert.doesNotThrow(() => failing('accepted', false));
});

// @covers local-desktop-diagnostics: Window connection milestones are recorded
test('a flood of window milestones is suppressed and lifecycle events still pass', () => {
	const event = windowConnectionEvent('attempt-failed', 41);
	assert.deepEqual(event, {
		component: 'renderer',
		event: 'renderer.connection.attempt-failed',
		fields: { webContentsId: 41 },
		severity: 'warning',
		source: 'window-connection',
	});
	const limiter = new DiagnosticSourceRateLimiter({ now: () => 0 });
	const admitted = Array.from({ length: 500 }, () => limiter.admit(event.source, 200).allowed);
	assert.equal(admitted.filter(Boolean).length, 100);
	assert.equal(limiter.admit('local-server-connection', 200, 'lifecycle').allowed, true);
	assert.equal(limiter.admit(event.source, 200, 'lifecycle').allowed, true);
});
