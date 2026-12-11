import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const main = await readFile(
	new URL('../electron/main.ts', import.meta.url),
	'utf8',
);
const presentation = main.slice(
	main.indexOf('async function presentCanonicalAuxiliaryRoute('),
	main.indexOf('\nasync function openEmbeddedWorkspaceWithRecovery'),
);

test('Electron retains the selected remote profile independently of its document transport', () => {
	assert.match(
		main,
		/const remoteProfileBindingsByWebContents = new Map<number, string>\(\)/u,
	);
	assert.match(
		presentation,
		/remoteProfileBindingsByWebContents\.set\([\s\S]*?(?:workspaceWindow|auxiliaryWindow)\.webContents\.id,[\s\S]*?profile\.id,[\s\S]*?\)/u,
	);
	assert.match(
		main,
		/remoteProfileBindingsByWebContents\.delete\(windowWebContentsId\)/u,
	);
});

test('normal workspace windows always load the canonical selected-server bundle', () => {
	const createWindow = main.slice(
		main.indexOf('function createWindow('),
		main.indexOf('function selectedProfileIdForRequester'),
	);
	assert.match(createWindow, /serverUiPreload\.cjs/u);
	assert.match(
		createWindow,
		/localServerUiSession\.prepare\(windowWebContentsId\)/u,
	);
	assert.doesNotMatch(
		createWindow,
		/VITE_DEV_SERVER_URL|ensureLocalWorkspaceSeed|sendServerConnection/u,
	);
});

test('reload reconnect uses the remembered OS-protected credential path', () => {
	// The presentation opens its lane through the shared remote-lane opener,
	// which reconnects with the remembered device credential.
	const lanes = main.slice(
		main.indexOf('async function openDesktopRemoteLanesNow('),
		main.indexOf('\nfunction desktopWebRtcReconnectAuth('),
	);
	assert.match(presentation, /openDesktopRemoteLanes\(profile, windowId\)/u);
	assert.match(presentation, /prepareCanonicalRemoteLaunch/u);
	assert.match(presentation, /serverUiLaunch:\s*await prepareCanonicalRemoteLaunch\(profile, lanes\)/u);
	assert.match(presentation, /serverUiTransport:\s*lanes\.transport/u);
	assert.match(lanes, /createDesktopReconnectTransport\(\{[\s\S]*?store: createDesktopDeviceCredentialStore\(\)/u);
	assert.match(lanes, /createDesktopBootstrappedWebRtcConnection/u);
	for (const source of [presentation, lanes]) {
		assert.doesNotMatch(source, /connectRemoteByteTransport/u);
		assert.doesNotMatch(
			source,
			/postLocalServerConnection|ensureLocalWorkspaceSeed/u,
		);
	}
});
