import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('canonical server UI host binds validated context and sender provenance', async () => {
	const host = await read('electron/serverUiHost.ts');
	const main = await read('electron/main.ts');
	assert.match(host, /parseTerminayHostContext\(options\.context\)/u);
	assert.match(host, /bindingForDocument\(event\)\.context/u);
	assert.match(host, /senderFrame !== event\.sender\.mainFrame/u);
	assert.match(host, /senderOrigin !== binding\.expectedOrigin/u);
	assert.match(host, /parseTerminayHostActionRequest\(value, binding\.context\)/u);
	assert.match(host, /requiredTerminayHostCapability\(action\.action\)/u);
	assert.match(host, /Host capability is unavailable/u);
	assert.match(host, /export function assertBoundServerUiEvent/u);
	assert.match(
		main,
		/server-ui-host:subscribe-events[\s\S]{0,160}assertBoundServerUiEvent\(event\)/u,
	);
	assert.doesNotMatch(
		main,
		/server-ui-host:subscribe-events[\s\S]{0,160}assertTrustedAppSender\(event\)/u,
	);
	assert.doesNotMatch(host, /DesktopHostBridgeRouter|validateDesktopHostAction/u);
});

// @covers connections-and-client-hosts: Remote code containment in Electron
test('canonical server UI windows are isolated and deny ambient browser authority', async () => {
	const host = await read('electron/serverUiHost.ts');
	for (const policy of [
		/allowRunningInsecureContent:\s*false/u,
		/contextIsolation:\s*true/u,
		/nodeIntegration:\s*false/u,
		/sandbox:\s*true/u,
		/webSecurity:\s*true/u,
		/webviewTag:\s*false/u,
		/setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/u,
		/will-attach-webview/u,
		/secureSessionPermissions\(targetSession\)/u,
	]) assert.match(host, policy);
	assert.doesNotMatch(host, /setPermission(Check|Request)Handler/u);
	assert.match(host, /denyDownloadForWindow/u);
	assert.match(host, /item\.cancel\(\)/u);
	assert.match(host, /targetSession\.off\('will-download', denyDownload\)/u);
});

test('navigation is confined to the verified origin or extracted bundle root', async () => {
	const host = await read('electron/serverUiHost.ts');
	assert.match(host, /url\.origin === expectedOrigin/u);
	assert.match(host, /path\.relative\(allowedFileRoot, candidate\)/u);
	assert.match(host, /!path\.isAbsolute\(relative\)/u);
	// Each navigation event is bound to a named handler, and that handler must
	// cancel any target isAllowedNavigation refuses.
	const handlerBody = (name) => {
		const start = host.indexOf(`const ${name} = (`);
		assert.notEqual(start, -1, `${name} must be declared`);
		const end = host.indexOf('\n\t};\n', start);
		assert.notEqual(end, -1, `${name} must have a body`);
		return host.slice(start, end);
	};
	for (const event of ['will-frame-navigate', 'will-navigate', 'will-redirect']) {
		const binding = host.match(new RegExp(`targetWebContents\\.on\\('${event}', (\\w+)\\)`, 'u'));
		assert.ok(binding, `${event} must be handled`);
		assert.match(host, new RegExp(`targetWebContents\\.off\\('${event}', ${binding[1]}\\)`, 'u'),
			`${event} handler must be released with its binding`);
		const body = handlerBody(binding[1]);
		assert.match(body,
			/if \(!isAllowedNavigation\([^)]*, expectedOrigin, allowedFileRoot\)\) \{\s*event\.preventDefault\(\);/u,
			`${event} must cancel navigation outside the verified origin or bundle root`);
		// The only other exit is the What's New subframe, which is never a main frame.
		const exits = [...body.matchAll(/^\s*if \(([^\n]*)\) return;/gmu)].map((match) => match[1]);
		for (const exit of exits) {
			assert.match(exit, /^isAllowedWhatsNewSubframe\([^,]+, event\.isMainFrame\)$/u,
				`${event} may skip the origin check only for the What's New subframe`);
		}
	}
	const whatsNew = await read('electron/whatsNewFrame.ts');
	assert.match(whatsNew, /if \(isMainFrame\) return false;/u);
	assert.match(whatsNew, /const WHATS_NEW_EMBED_ORIGIN = 'https:\/\/terminay\.com';/u);
	assert.match(whatsNew, /parsed\.origin === WHATS_NEW_EMBED_ORIGIN/u);
});

test('selected server sessions use opaque host-generated partitions', async () => {
	const host = await read('electron/serverUiHost.ts');
	assert.match(host, /randomBytes\(24\)\.toString\('base64url'\)/u);
	assert.match(host, /OPAQUE_PARTITION_KEY_PATTERN/u);
	assert.match(host, /createHash\('sha256'\)/u);
	assert.match(host, /persist:terminay-server-/u);
	assert.doesNotMatch(host, /profileId.*partition|serverId.*partition/u);
});

test('host protocol is exact, versioned, bounded, and rejects unknown fields', async () => {
	const protocol = await read('packages/protocol/src/host.ts');
	assert.match(protocol, /export interface TerminayHostContext/u);
	assert.match(protocol, /schemaVersion/u);
	assert.match(protocol, /bootstrapVersion/u);
	assert.match(protocol, /bundleId/u);
	assert.match(protocol, /hostBridgeVersion/u);
	assert.match(protocol, /byteEndpointVersion/u);
	assert.match(protocol, /function exactKeys\(/u);
	assert.match(protocol, /function exactOptionalKeys\(/u);
	assert.match(protocol, /parseTerminayHostActionRequest/u);
	assert.match(protocol, /requiredTerminayHostCapability/u);
});

// @covers connections-and-client-hosts: Bounded host bridge surface
test('narrow preload exposes only context, semantic actions, events, and bytes', async () => {
	const preload = await read('electron/serverUiPreload.ts');
	assert.match(preload, /contextBridge\.exposeInMainWorld\('terminayHost'/u);
	assert.match(preload, /getContext:/u);
	assert.match(preload, /requestAction:/u);
	assert.match(preload, /subscribeEvent:/u);
	assert.match(preload, /contextBridge\.exposeInMainWorld\('terminayBytes'/u);
	assert.doesNotMatch(preload, /ipcRenderer:\s*ipcRenderer|send:\s*ipcRenderer\.send/u);
	assert.doesNotMatch(preload, /dialog|shell\.openExternal|readFile|writeFile/u);
});

test('native dialogs remain limited to reviewed close, picker, and diagnostics surfaces', async () => {
	const [main, diagnostics] = await Promise.all([
		read('electron/main.ts'),
		read('electron/diagnostics/menu.ts'),
	]);
	const calls = [...main.matchAll(/dialog\.(show[A-Za-z]+)\(/gu)].map((match) => match[1]);
	assert.ok(calls.length > 0);
	const reviewed = new Set(['showMessageBox', 'showMessageBoxSync', 'showOpenDialog', 'showSaveDialog']);
	assert.deepEqual(calls.filter((name) => !reviewed.has(name)), [], 'every native dialog kind must be reviewed');
	assert.match(main, /showOpenDialog\(window, \{\s*properties: action\.multiple/u);
	// Save dialogs are limited to the reviewed host save actions. The renderer
	// suggests a file name, never a folder; the user picks the destination.
	const saves = [...main.matchAll(/dialog\.showSaveDialog\(window, \{([\s\S]*?)\n\t\}\);/gu)].map((match) => match[1]);
	assert.equal(saves.length, calls.filter((name) => name === 'showSaveDialog').length,
		'every save dialog must be attached to its window and scanned');
	assert.equal(saves.length, 2, 'only preview download and bundle export open a save dialog from main');
	for (const options of saves) {
		assert.match(options, /defaultPath: path\.basename\(action\.filename\),/u);
	}
	// Server UI windows save downloads through serverUiHost.ts; the renderer
	// names the file there too, never the folder.
	const host = await read('electron/serverUiHost.ts');
	const hostSaves = [...host.matchAll(/dialog\.showSaveDialog\([\s\S]*?defaultPath: ([\s\S]*?),\n\t*properties:/gu)].map((match) => match[1]);
	assert.ok(hostSaves.length > 0, 'the server UI host save dialog is scanned');
	for (const defaultPath of hostSaves) assert.match(defaultPath, /path\.basename\(suggestedName\)/u);
	// The one synchronous message box keeps Settings' unsaved-edit confirmation.
	assert.equal(calls.filter((name) => name === 'showMessageBoxSync').length, 1);
	assert.match(main, /will-prevent-unload[\s\S]{0,300}dialog\.showMessageBoxSync\(window,/u);
	assert.match(main, /showMessageBox/u);
	assert.match(diagnostics, /dialog\.showMessageBox\(/u);
	assert.doesNotMatch(main, /desktop:project-edit-host:open/u);
});

test('reviewed native host actions are semantic and capability-gated', async () => {
	const main = await read('electron/main.ts');
	for (const action of [
		'clipboard.write',
		'file.choose',
		'notification.show',
		'updater.check',
		'updater.install',
		'updater.install-latest',
		'os.open-external',
		'route.close',
		'route.focus',
		'menu.invoke',
	]) assert.match(main, new RegExp(`case '${action.replace('.', '\\.')}':`, 'u'));
	assert.match(main, /openInBrowser\(action\.url\)/u);
	assert.match(main, /normalizeExternalUrl/u);
	assert.doesNotMatch(main, /external\.open|DesktopHostBridgeRouter/u);
});

test('binding lifecycle enumerates failures and releases active authority', async () => {
	const [host, lifecycle] = await Promise.all([
		read('electron/serverUiHost.ts'),
		read('apps/terminay-desktop/src/main/documentLifecycle.ts'),
	]);
	for (const reason of [
		'failed-launch',
		'reload',
		'server-switch',
		'superseded',
		'window-close',
		'application-quit',
	]) assert.match(lifecycle, new RegExp(`'${reason}'`, 'u'));
	assert.match(host, /releaseServerUiWindowBinding\(webContentsId, 'server-switch'\)/u);
	assert.match(host, /lifecycle\.release\('window-close'\)/u);
	assert.match(host, /DesktopDocumentLifecycle/u);
	assert.match(host, /bindings\.delete\(webContentsId\)/u);
	assert.match(host, /targetSession\.off/u);
});

