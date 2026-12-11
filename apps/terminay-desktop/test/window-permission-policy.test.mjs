// Issue #1012: binding and releasing one server UI window must never change
// the permission policy of the session it shares with other windows.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const fakeElectron = path.join(here, 'fixtures/fake-electron/index.mjs');

async function loadHost() {
	const outdir = await mkdtemp(path.join(tmpdir(), 'terminay-permission-'));
	const outfile = path.join(outdir, 'host.mjs');
	await build({
		stdin: {
			contents: [
				"export { bindServerUiWindow } from './electron/serverUiHost.ts';",
				"export { secureSession } from './electron/sessionSecurity.ts';",
			].join('\n'),
			resolveDir: repoRoot,
			loader: 'ts',
		},
		bundle: true,
		format: 'esm',
		platform: 'node',
		outfile,
		alias: { electron: fakeElectron },
		logLevel: 'silent',
	});
	const host = await import(pathToFileURL(outfile).href);
	const electron = await import(pathToFileURL(fakeElectron).href);
	await rm(outdir, { recursive: true, force: true });
	return { ...host, electron };
}

const { bindServerUiWindow, secureSession, electron } = await loadHost();

const context = {
	schemaVersion: 1,
	bootstrapVersion: 1,
	sourceId: 'local',
	windowId: 'window-1',
	serverId: 'server-1',
	profileId: 'profile-1',
	bundleId: 'bundle-0001',
	applicationProtocolVersion: '1',
	hostKind: 'desktop',
	hostBridgeVersion: 1,
	byteEndpointVersion: 1,
	capabilities: {},
};

function bind(window) {
	return bindServerUiWindow({
		window,
		context,
		expectedOrigin: 'http://127.0.0.1:4100',
		initialUrl: 'http://127.0.0.1:4100/',
		hostPartitionKey: 'test-partition-key-000000000000',
		preloadPath: '/dev/null',
	});
}

/** The main window's policy: only its own audio capture (dictation). */
function primaryWindowSession(electron) {
	const session = new electron.FakeSession();
	const main = new electron.BrowserWindow({ session });
	const policy = (webContents, permission, details) =>
		webContents === main.webContents &&
		permission === 'media' &&
		details?.mediaType === 'audio';
	secureSession(session, policy);
	return { session, main };
}

const DENIED = ['media', 'geolocation', 'clipboard-read', 'notifications'];

test('closing a window on a shared session leaves every permission denied', () => {
	const { session, main } = primaryWindowSession(electron);
	bind(main);
	const settings = new electron.BrowserWindow({ session });
	bind(settings);
	settings.close();

	for (const permission of DENIED) {
		assert.equal(
			session.requestPermission(main.webContents, permission, {
				mediaType: 'video',
			}),
			false,
			`request for ${permission} is denied after Settings closes`,
		);
		assert.equal(
			session.checkPermission(main.webContents, permission, {
				mediaType: 'video',
			}),
			false,
			`check for ${permission} is denied after Settings closes`,
		);
	}
});

test('a bound window keeps the dictation audio allowance its session owns', () => {
	const { session, main } = primaryWindowSession(electron);
	bind(main);
	const audio = { mediaType: 'audio' };

	assert.equal(session.requestPermission(main.webContents, 'media', audio), true);
	assert.equal(session.checkPermission(main.webContents, 'media', audio), true);

	const settings = new electron.BrowserWindow({ session });
	bind(settings);
	assert.equal(session.requestPermission(main.webContents, 'media', audio), true);
	assert.equal(
		session.requestPermission(settings.webContents, 'media', audio),
		false,
		'the policy decides per requesting window',
	);
	settings.close();
	assert.equal(session.requestPermission(main.webContents, 'media', audio), true);
});

test('a server UI window on a session nobody secured is denied everything', () => {
	const window = new electron.BrowserWindow();
	const session = window.webContents.session;
	bind(window);
	for (const permission of DENIED) {
		assert.equal(session.requestPermission(window.webContents, permission), false);
		assert.equal(session.checkPermission(window.webContents, permission), false);
	}
	window.close();
	for (const permission of DENIED) {
		assert.equal(session.requestPermission(window.webContents, permission), false);
	}
});
