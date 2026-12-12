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
	try {
		const outfile = path.join(outdir, 'host.mjs');
		await build({
			stdin: {
				contents: [
					"export { bindServerUiWindow } from './electron/serverUiHost.ts';",
					"export { secureSession, trustedAudioCapturePolicy } from './electron/sessionSecurity.ts';",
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
		return { ...host, electron };
	} finally {
		await rm(outdir, { recursive: true, force: true });
	}
}

const {
	bindServerUiWindow,
	secureSession,
	trustedAudioCapturePolicy,
	electron,
} = await loadHost();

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

/** The main window's policy, as Desktop installs it: only its own main
 * frame's audio-only capture (dictation). */
function primaryWindowSession(electron) {
	const session = new electron.FakeSession();
	const main = new electron.BrowserWindow({ session });
	secureSession(
		session,
		trustedAudioCapturePolicy(
			(webContents) => webContents === main.webContents,
			(webContents) => webContents.getURL(),
		),
	);
	return { session, main };
}

// Electron's shapes: a check carries `mediaType`, a request `mediaTypes`.
const origin = 'http://127.0.0.1:4100';
const audioCheck = {
	isMainFrame: true,
	securityOrigin: origin,
	mediaType: 'audio',
};
const audioRequest = {
	isMainFrame: true,
	securityOrigin: origin,
	mediaTypes: ['audio'],
};

function denied(session, webContents, permission, check, request) {
	return (
		session.checkPermission(webContents, permission, check) === false &&
		session.requestPermission(webContents, permission, request) === false
	);
}

const DENIED = [
	'geolocation',
	'clipboard-read',
	'notifications',
	'openExternal',
];

function assertOnlyMainFrameAudio(session, webContents) {
	assert.equal(session.checkPermission(webContents, 'media', audioCheck), true);
	assert.equal(
		session.requestPermission(webContents, 'media', audioRequest),
		true,
	);
	for (const permission of DENIED)
		assert.ok(
			denied(
				session,
				webContents,
				permission,
				{ isMainFrame: true },
				{
					isMainFrame: true,
				},
			),
			`${permission} is denied`,
		);
	assert.ok(
		denied(
			session,
			webContents,
			'media',
			{ ...audioCheck, mediaType: 'video' },
			{ ...audioRequest, mediaTypes: ['video'] },
		),
		'video is denied',
	);
	assert.equal(
		session.requestPermission(webContents, 'media', {
			...audioRequest,
			mediaTypes: ['audio', 'video'],
		}),
		false,
		'audio and video together is denied',
	);
	assert.ok(
		denied(
			session,
			webContents,
			'media',
			{ ...audioCheck, isMainFrame: false },
			{ ...audioRequest, isMainFrame: false },
		),
		'a subframe cannot use the window audio allowance',
	);
	// Electron answers a subframe's media check as the main frame's.
	assert.equal(
		session.checkPermission(webContents, 'media', {
			...audioCheck,
			securityOrigin: 'null',
		}),
		false,
		'an opaque app-view iframe check is denied',
	);
}

// @covers connections-and-client-hosts: A session's permission policy outlives its windows
test('closing a window on a shared session leaves every permission denied', () => {
	const { session, main } = primaryWindowSession(electron);
	bind(main);
	const settings = new electron.BrowserWindow({ session });
	bind(settings);
	settings.close();

	assertOnlyMainFrameAudio(session, main.webContents);
});

// @covers connections-and-client-hosts: A session's permission policy outlives its windows
test('a bound window keeps the dictation audio allowance its session owns', () => {
	const { session, main } = primaryWindowSession(electron);
	bind(main);
	assertOnlyMainFrameAudio(session, main.webContents);

	const settings = new electron.BrowserWindow({ session });
	bind(settings);
	assertOnlyMainFrameAudio(session, main.webContents);
	assert.ok(
		denied(session, settings.webContents, 'media', audioCheck, audioRequest),
		'the policy decides per requesting window',
	);
	settings.close();
	assertOnlyMainFrameAudio(session, main.webContents);
});

test('switching a window to another server keeps its session policy', () => {
	const { session, main } = primaryWindowSession(electron);
	bind(main);
	bind(main);
	assertOnlyMainFrameAudio(session, main.webContents);
	main.close();
	assert.ok(
		denied(session, main.webContents, 'clipboard-read', {}, {}),
		'closing the last window still denies',
	);
});

test('a server UI window on a session nobody secured is denied everything', () => {
	const window = new electron.BrowserWindow();
	const session = window.webContents.session;
	const all = [...DENIED, 'media'];
	bind(window);
	for (const permission of all)
		assert.ok(
			denied(session, window.webContents, permission, audioCheck, audioRequest),
			`${permission} is denied while bound`,
		);
	window.close();
	for (const permission of all)
		assert.ok(
			denied(session, window.webContents, permission, audioCheck, audioRequest),
			`${permission} is denied after close`,
		);
});
