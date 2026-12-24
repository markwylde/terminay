import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { SHARED_APP_SPECS } from '../e2e/support/shared-app-specs.ts';
import { finishDesktopTest } from '../e2e/support/test-teardown.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// @covers pull-request-ci: End-to-end tests share a running app
test('a spec that shares an app needs nothing from its launch', () => {
	assert.deepEqual([...SHARED_APP_SPECS], [...new Set(SHARED_APP_SPECS)].sort());
	for (const spec of SHARED_APP_SPECS) {
		assert.ok(existsSync(new URL(`../e2e/${spec}`, import.meta.url)), `${spec} is missing`);
		// Each of these prepares the app before it starts, or stays on its page.
		// A test tagged for its own app may do any of them.
		const shared = source(`e2e/${spec}`)
			.split(/^(?=\t?(?:test|browserTest|scheduled)\()/mu)
			.filter((part) => !/^\t?test\([\s\S]{0,400}?\{ tag: OWN_APP \}/u.test(part))
			.filter((part) => !/^\t?browserTest\([\s\S]{0,400}?\{ tag: BROWSER_WORKSPACE \}/u.test(part))
			.join('');
		assert.doesNotMatch(
			shared,
			/\blaunchDesktopApp\(|\.addInitScript\(|\.route\(|\.exposeFunction\(|\.exposeBinding\(|\.clock\./u,
			`${spec} cannot share an app`,
		);
		// Files put in the data directory by a fixture are for an app that has
		// not started yet.
		for (const [, name] of source(`e2e/${spec}`).matchAll(
			/^const (\w+) = test\.extend\(\{\n\s+userDataDir:/gmu,
		))
			assert.doesNotMatch(
				source(`e2e/${spec}`),
				new RegExp(`^\\s*${name}\\((?!.*\\{ tag: OWN_APP \\})`, 'mu'),
				`${spec}: a ${name} test prepares its app's data directory`,
			);
	}
});

// @covers pull-request-ci: End-to-end tests share a running app
test('sharing specs run as their own project, and the fixture owns the workspace reset', () => {
	const config = source('playwright.config.ts');
	assert.match(config, /name: 'shared-app', testMatch: specFileNames\(sharedWorkspaceSpecs\)/u);
	assert.match(config, /name: 'shared-bots'.*testMatch: specFileNames\(\['bots\.spec\.ts'\]\).*grepInvert: NEEDS_OWN_APP/u);
	assert.match(config, /name: 'browser-workspace'.*testMatch: specFileNames\(browserWorkspaces\).*grep: browserWorkspaceSelection/u);
	assert.match(config, /name: 'shared-app'.*grepInvert: SHARED_DESKTOP_EXCLUSIONS/u);
	assert.match(config, /name: 'desktop-servers', workers: 2, testMatch: specFileNames\(desktopServers\)/u);
	assert.match(config, /name: 'own-app-tagged', testMatch: specFileNames\(SHARED_APP_SPECS\).*grep: NEEDS_OWN_APP/u);
	assert.match(config, /name: 'own-app', testIgnore: specFileNames\(\[\.\.\.SHARED_APP_SPECS, \.\.\.browserOnlySpecs, \.\.\.desktopServers\]\)/u);
	const fixtures = source('e2e/fixtures.ts');
	assert.match(fixtures, /options\.shared \? path\.resolve\('e2e\/support\/shared-app-main\.mjs'\) : '\.'/u);
	const shared = source('e2e/support/shared-app-main.mjs');
	assert.match(shared, /import\('\.\.\/\.\.\/dist-electron\/main\.js'\)/u);
	assert.match(shared, /Object\.defineProperty\(globalThis, '__terminayE2ESharedApp'/u);
	for (const path of ['electron/main.ts', 'electron/serverTerminalAuthority.ts', 'packages/server-core/src/workspace.ts'])
		assert.doesNotMatch(source(path), /__terminayE2ESharedApp|TERMINAY_TEST_BOT_SOURCE_WINDOW_MS|clearRecentProjectFoldersForTest/u);
});

// @covers pull-request-ci: End-to-end tests share a running app
test('a runtime skip releases the app without probing its windows', async () => {
	const calls = [];
	await finishDesktopTest({
		status: 'skipped',
		expectedStatus: 'passed',
		diagnostics: async () => { calls.push('diagnostics'); },
		dispose: async () => { calls.push('dispose'); },
	});
	assert.deepEqual(calls, ['dispose']);
});

// @covers pull-request-ci: End-to-end tests share a running app
test('a blocked diagnostic preserves available output and releases the app', async () => {
	const calls = [];
	await finishDesktopTest({
		status: 'timedOut',
		expectedStatus: 'passed',
		diagnosticTimeoutMs: 10,
		diagnostics: async (lines, signal) => {
			lines.push('the settings window is open');
			signal.addEventListener('abort', () => calls.push('abort'));
			await new Promise(() => {});
		},
		report: (message) => calls.push(message),
		dispose: async () => { calls.push('dispose'); },
	});
	assert.deepEqual(calls, [
		'abort',
		'\n[failure diagnostics]\nthe settings window is open\nCollecting failure diagnostics took over 10ms\n[end failure diagnostics]',
		'dispose',
	]);
});

// @covers pull-request-ci: End-to-end tests share a running app
test('a diagnostic error leaves the app release and the original result intact', async () => {
	const calls = [];
	await finishDesktopTest({
		status: 'failed',
		expectedStatus: 'passed',
		diagnostics: async () => {
			throw new Error('the application has exited');
		},
		report: (message) => calls.push(message),
		dispose: async () => { calls.push('dispose'); },
	});
	assert.deepEqual(calls, [
		'\n[failure diagnostics]\nthe application has exited\n[end failure diagnostics]',
		'dispose',
	]);
});

// @covers pull-request-ci: Optional E2E review images
test('review galleries capture and attach images only when passing output is retained', async () => {
	const { reviewImage } = await import('../e2e/support/review-images.ts');
	const events = [];
	const target = { screenshot: async ({ path }) => events.push(['capture', path]) };
	const info = {
		config: { preserveOutput: 'failures-only' },
		outputPath: (...parts) => parts.join('/'),
		attach: async (name, options) => events.push(['attach', name, options]),
	};
	await reviewImage(target, info, 'menu');
	assert.deepEqual(events, []);
	info.config.preserveOutput = 'always';
	await reviewImage(target, info, 'menu');
	assert.deepEqual(events, [
		['capture', 'screenshots/menu.png'],
		['attach', 'menu', { path: 'screenshots/menu.png', contentType: 'image/png' }],
	]);
});
