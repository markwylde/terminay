import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('normal Desktop windows always launch the canonical server workspace', async () => {
	const main = await read('electron/main.ts');
	const createWindow = main.slice(
		main.indexOf('function createWindow('),
		main.indexOf('\nfunction selectedProfileIdForRequester'),
	);

	assert.match(createWindow, /serverUiPreload\.cjs/u);
	assert.match(createWindow, /localServerUiSession\.prepare/u);
	assert.match(createWindow, /bindServerUiWindow/u);
	assert.match(createWindow, /bindLocalServerUiDocumentEndpoint/u);
	const documentEndpoint = await readFile(
		new URL('../electron/serverUiDocumentEndpoint.ts', import.meta.url),
		'utf8',
	);
	assert.match(documentEndpoint, /server-ui-host:byte-endpoint/u);
	assert.doesNotMatch(createWindow, /VITE_DEV_SERVER_URL/u);
	assert.doesNotMatch(createWindow, /preload\.mjs/u);
	assert.doesNotMatch(createWindow, /server:connection/u);
	assert.doesNotMatch(createWindow, /ensureLocalWorkspaceSeed/u);
});

test('the Desktop renderer build contains no second full-workspace entry', async () => {
	const vite = await read('vite.config.ts');
	assert.doesNotMatch(
		vite,
		/main:\s*path\.join\(__dirname,\s*'index\.html'\)/u,
	);
	assert.match(vite, /remote:\s*path\.join\(__dirname,\s*'remote\.html'\)/u);
});

test('development builds the same generated server workspace used by releases', async () => {
	const packageJson = JSON.parse(await read('package.json'));
	const turbo = JSON.parse(await read('turbo.json'));
	const runner = await read('scripts/run-canonical-development.mjs');
	const serverUiConfig = await read('vite.server-ui.config.ts');
	const preloadConfig = await read('vite.server-preload.config.ts');
	const developmentAliases = await read(
		'scripts/development-workspace-aliases.mjs',
	);
	const manifestBuilder = await read('scripts/build-ui-bundle-manifest.mjs');
	const desktopViteTask = turbo.tasks['//#build:dev-desktop'];

	assert.equal(
		packageJson.scripts.dev,
		'node scripts/run-canonical-development.mjs',
	);
	assert.match(
		packageJson.scripts['build:dev-desktop'],
		/TERMINAY_DEVELOPMENT_SOURCE_WORKSPACES=1/u,
		'development must have Vite transform workspace source directly',
	);
	assert.match(
		packageJson.scripts['build:dev-desktop'],
		/vite build --config vite\.server-ui\.config\.ts/u,
	);
	assert.match(
		packageJson.scripts['build:dev-desktop'],
		/vite build --config vite\.server-preload\.config\.ts/u,
	);
	assert.match(
		runner,
		/\['run', 'build:dev-desktop'\]/u,
		'development must compile workspaces and Desktop Vite artifacts through one Turbo graph before Electron starts',
	);
	assert.equal(typeof desktopViteTask, 'object');
	assert.equal(desktopViteTask.outputs.includes('dist-web/**'), true);
	assert.equal(desktopViteTask.outputs.includes('dist-electron/**'), true);
	assert.equal(desktopViteTask.outputs.includes('dist/**'), true);
	assert.equal(
		desktopViteTask.dependsOn.includes('@terminay/server-core#build'),
		true,
	);
	assert.equal(
		desktopViteTask.dependsOn.includes('terminay-builtin-agents#compile'),
		true,
	);
	assert.doesNotMatch(
		runner,
		/build:\s*\{\s*watch:\s*\{\}\s*\}/u,
		'development must not start a Vite watcher or HMR server',
	);
	assert.doesNotMatch(runner, /vite\.js/u);
	assert.doesNotMatch(runner, /5173/u);
	assert.match(runner, /spawn\(electronBinary, \['\.', '--no-sandbox'\]/u);
	assert.match(
		runner,
		/stageSelectedSecureWeriftRuntime\(undefined, \{ reuseValidated: true \}\)/u,
	);
	assert.doesNotMatch(
		packageJson.scripts.dev,
		/build:application-graph|build:server-postcompile/u,
		'development must not wait for release-only declarations or evidence before launching',
	);
	assert.match(packageJson.scripts['build:app'], /build:production-bundles/u);
	assert.match(
		packageJson.scripts['build:production-bundles'],
		/build-ui-bundle-manifest\.mjs dist \S+ 1 remote\.html/u,
	);
	assert.match(serverUiConfig, /writeBundle\(/u);
	assert.match(serverUiConfig, /buildUiBundleManifest/u);
	assert.match(serverUiConfig, /manifestPublication\.then/u);
	assert.match(
		serverUiConfig,
		/emptyOutDir:\s*!watching/u,
		'production server UI builds must empty dist-web; optional watch rebuilds must not wipe a bundle Electron is verifying',
	);
	assert.match(serverUiConfig, /includeRelativePaths/u);
	assert.match(serverUiConfig, /reportCompressedSize:\s*false/u);
	assert.match(serverUiConfig, /logLevel:\s*watching \? 'warn' : 'info'/u);
	assert.match(serverUiConfig, /developmentWorkspaceAliases/u);
	assert.match(preloadConfig, /developmentWorkspaceAliases/u);
	assert.match(developmentAliases, /@terminay\/server-core\/ui-bundle/u);
	assert.match(developmentAliases, /@terminay\/ui-bundle\/archive/u);
	assert.match(manifestBuilder, /UI_BUNDLE_MAX_TOTAL_BYTES/u);
	assert.match(
		manifestBuilder,
		/rename\(temporaryManifestPath, manifestPath\)/u,
	);
	assert.doesNotMatch(
		packageJson.scripts['build:server-ui'],
		/build-ui-bundle-manifest/u,
	);
	assert.doesNotMatch(
		packageJson.scripts.dev,
		/VITE_DEV_SERVER_URL=.*index\.html/u,
	);
});

test('the packaged graph excludes superseded preload and MCP adapters', async () => {
	const vite = await read('vite.config.ts');
	assert.doesNotMatch(vite, /electron\/preload\.ts/u);
	assert.doesNotMatch(vite, /electron\/mcpEntry\.ts/u);
	// The MCP control adapter is a renderer-free server entry (0624b8bb3),
	// never an Electron-side adapter.
	assert.doesNotMatch(vite, /electron\/[^'"]*[mM]cp[^'"]*Entry/u);
	assert.match(
		vite,
		/serverMcpEntry:\s*path\.join\(__dirname,\s*'apps\/terminay-server\/src\/desktopMcpEntry\.ts'\)/u,
	);
	for (const path of [
		'index.html',
		'src/main.tsx',
		'src/rendererApp.tsx',
		'src/rendererRuntime.tsx',
		'electron/preload.ts',
		'electron/mcpEntry.ts',
	]) {
		await assert.rejects(access(new URL(`../${path}`, import.meta.url)));
	}
});

test('direct and WebRTC remote connections both launch the canonical server bundle', async () => {
	const main = await read('electron/main.ts');
	const server = await read('apps/terminay-server/src/localUiServer.ts');
	const cli = await read('apps/terminay-server/src/cli.ts');
	const hostedArchive = await read('apps/terminay-server/src/remote/hostedUiArchive.ts');
	const presentation = main.slice(
		main.indexOf('async function presentCanonicalAuxiliaryRoute('),
		main.indexOf('\nasync function openEmbeddedWorkspaceWithRecovery'),
	);
	const lanes = main.slice(
		main.indexOf('async function openDesktopRemoteLanesNow('),
		main.indexOf('\nfunction desktopWebRtcReconnectAuth('),
	);
	const remoteLaunch = main.slice(
		main.indexOf('async function readRemoteServerIdentity('),
		main.indexOf('\n/** Consume a one-time pairing URL only in Electron.'),
	);
	assert.doesNotMatch(main, /function connectRemoteByteTransport/u);
	assert.doesNotMatch(main, /postMessage\(\s*'server:connection'/u);
	assert.match(presentation, /openDesktopRemoteLanes\(profile, windowId\)/u);
	assert.match(presentation, /prepareCanonicalRemoteLaunch/u);
	assert.match(lanes, /createDesktopReconnectTransport/u);
	assert.match(lanes, /createDesktopBootstrappedWebRtcConnection/u);
	assert.match(lanes, /connectDesktopHostedRemote/u);
	assert.match(presentation, /serverUiLaunch:\s*await prepareCanonicalRemoteLaunch\(profile, lanes\)/u);
	assert.match(presentation, /serverUiTransport:\s*lanes\.transport/u);
	assert.match(remoteLaunch, /new URL\('\/host-bootstrap\.json', origin\)/u);
	assert.match(remoteLaunch, /bootstrap\.streamPath !== '\/protocol\/stream'/u);
	// Desktop runs the bundle packaged with it for every connection: a remote
	// profile supplies a transport, never bundle bytes.
	assert.match(
		remoteLaunch,
		/artifact: \{ rootDirectory: SERVER_UI_DIST \}/u,
	);
	assert.doesNotMatch(main, /prepareRemote|bundleCache|remoteBundle/u);
	assert.match(server, /\/host-bootstrap\.json/u);
	// Desktop exposure and the standalone CLI both hand the hosted pairing host
	// the same generated server.html bundle that Local Desktop runs.
	assert.match(
		main,
		/getUiArchive:[\s\S]{0,200}entryPath: 'server\.html',[\s\S]{0,80}publicDirectory: SERVER_UI_DIST,\s*rendererDirectory: SERVER_UI_DIST,/u,
		'direct-browser and WebRTC exposure must serve the same generated UI root as Local Desktop',
	);
	assert.doesNotMatch(main, /from '\.\/remote\/service'/u);
	assert.doesNotMatch(main, /entryPath: 'remote\.html'/u);
	assert.match(cli, /getUiArchive: \(\) => loadHostedUiArchive\(rendererDirectory\)/u);
	assert.match(hostedArchive, /entryPath = 'server\.html'/u);
	const serverHtml = await read('server.html');
	assert.match(serverHtml, /src="\/src\/web\/serverEntry\.ts"/u);
	const webEntry = await read('src/web/serverEntry.ts');
	const browserBootstrap = await read('src/remote/main.tsx');
	assert.match(webEntry, /__TERMINAY_HOSTED_SESSION_AUTHORITY__/u);
	assert.match(webEntry, /import\('\.\.\/remote\/main'\)/u);
	assert.match(browserBootstrap, /export async function launchDirectBrowserWorkspace/u);
	assert.match(browserBootstrap, /mountRoot \?\? document\.getElementById\('remote-root'\)/u);
});

test('renderer-owned workspace seeding is absent from Desktop production code', async () => {
	const main = await read('electron/main.ts');
	assert.match(
		main,
		/let serverTerminalAuthority: ServerTerminalAuthority \| null = null;/u,
		'pre-authority shell discovery must observe an explicit unpublished state',
	);
	assert.doesNotMatch(main, /ensureLocalWorkspaceSeed/u);
	assert.doesNotMatch(main, /localWorkspaceSeedPromise/u);
	assert.match(
		await read('electron/desktopInstanceIdentity.ts'),
		/workspace\.v\d+\.json/u,
		'the Desktop store paths must name the canonical persisted workspace file',
	);
	assert.match(main, /openCanonicalWorkspace/u);
	assert.match(main, /workspaceRepository:\s*embeddedWorkspace/u);
	const runtime = main.slice(
		main.indexOf('async function prepareEmbeddedRuntime()'),
		main.indexOf('\nasync function presentCanonicalAuxiliaryRoute('),
	);
	assert.match(runtime, /createWindow\(\{ deferCanonicalLaunch: true \}\)/u);
	assert.match(
		runtime,
		/openEmbeddedWorkspaceWithRecovery\(\s*embeddedStartupWindow\b/u,
	);
	const initialize = runtime.search(/\(\)\s*=>\s*authority\.initializeWorkspace\(\)/u);
	const publish = runtime.indexOf('serverTerminalAuthority = authority');
	assert.ok(initialize >= 0 && initialize < publish);
	const readiness = main.slice(
		main.indexOf('async function completeDesktopStartup'),
	);
	const awaitRuntime = readiness.indexOf('await embeddedRuntimeReady');
	const ready = readiness.indexOf("event: 'local-server.ready'");
	const launch = readiness.indexOf(
		'await openStartupWindow(embeddedStartupWindow)',
	);
	assert.ok(awaitRuntime >= 0 && awaitRuntime < ready && ready < launch);
});
