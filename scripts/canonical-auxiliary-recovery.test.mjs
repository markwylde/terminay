import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Desktop presents canonical auxiliary routes through verified native windows', async () => {
	const [main, workspace, allowList] = await Promise.all([
		read('electron/main.ts'),
		read('src/web/ConnectedWebRendererWorkspace.tsx'),
		read('electron/auxiliaryRouteAllowList.ts'),
	]);
	for (const route of [
		'settings',
		'macros',
		'recordings',
		'performance-log',
	]) {
		assert.match(workspace, new RegExp(`['"]${route}['"]`));
	}
	assert.match(allowList, /export const AUXILIARY_TITLES/u);
	assert.match(main, /import \{ canonicalAuxiliaryRequest \} from '\.\/auxiliaryRouteAllowList'/u);
	assert.match(workspace, /disposition:\s*'native-window'/u);
	assert.match(workspace, /window\.terminayHost\.requestAction/u);
	assert.match(main, /presentCanonicalAuxiliaryRoute/u);
	assert.match(main, /auxiliaryWindowsByPresentation/u);
	assert.match(main, /prepareCanonicalRemoteLaunch/u);
	assert.match(main, /createDesktopReconnectTransport/u);
	assert.match(main, /serverUiPreload\.cjs/u);
	assert.doesNotMatch(
		main,
		/Route presentation is unavailable during Desktop bootstrap/u,
	);
});

test('canonical launch failures retain a bounded retry surface', async () => {
	const [main, diagnostics, recovery] = await Promise.all([
		read('electron/main.ts'),
		read('electron/diagnostics/core.ts'),
		read('electron/canonicalLaunchRecovery.ts'),
	]);
	assert.match(recovery, /Terminay could not open this workspace/u);
	assert.match(main, /showCanonicalLaunchRecovery/u);
	assert.match(main, /canonical-launch-recovery/u);
	assert.match(main, /launchWithRecovery/u);
	assert.match(recovery, /DEFAULT_MESSAGE_LIMIT = 320/u);
	assert.match(recovery, /\.slice\(0, limit\)/u);
	assert.match(diagnostics, /renderer\.bootstrap\.failed/u);
	assert.doesNotMatch(
		main,
		/embedded server UI verification failed[\s\S]{0,300}window\.close/u,
	);
});

test('bootstrap and recovery-document races stay contained in the main process', async () => {
	const [main, recovery] = await Promise.all([
		read('electron/main.ts'),
		read('electron/canonicalLaunchRecovery.ts'),
	]);
	assert.match(main, /releaseLocalServerUiSessionSafely/u);
	assert.match(main, /localServerUiSession\?\.release/u);
	assert.match(main, /embeddedStartupWindowForRecovery/u);
	assert.match(main, /recoverFailedDesktopBootstrap/u);
	assert.match(
		main,
		/void app\s*\.whenReady\(\)\s*\.then\(completeDesktopStartup\)\s*\.catch\(\(error\) => \{[\s\S]*?return recoverFailedDesktopBootstrap\(error\);/u,
	);
	assert.match(main, /app\.relaunch\(\{[\s\S]*?\}\);\s*app\.exit\(0\)/u);
	assert.match(recovery, /await options\.onDiagnostic\(message\)/u);
	assert.match(recovery, /full or unavailable diagnostics volume/u);
	assert.match(
		recovery,
		/const targetWebContents = options\.window\.webContents/u,
	);
	assert.match(
		recovery,
		/targetWebContents\.off\('will-navigate', retryNavigation\)/u,
	);
	assert.match(
		recovery,
		/Promise\.resolve\(\)[\s\S]*?showCanonicalLaunchRecovery/u,
	);
	assert.match(recovery, /settleInFlightNavigation/u);
	assert.match(recovery, /webContents\.isLoading\(\)/u);
	assert.match(recovery, /webContents\.stop\(\)/u);
});
