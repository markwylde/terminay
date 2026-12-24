import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { SHARED_APP_SPECS } from '../e2e/support/shared-app-specs.ts';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// @covers pull-request-ci: End-to-end tests share a running app
test('a spec that shares an app needs nothing from its launch', () => {
	assert.deepEqual([...SHARED_APP_SPECS], [...new Set(SHARED_APP_SPECS)].sort());
	for (const spec of SHARED_APP_SPECS) {
		assert.ok(existsSync(new URL(`../e2e/${spec}`, import.meta.url)), `${spec} is missing`);
		// Each of these prepares the app before it starts, or stays on its page.
		// A test tagged for its own app may do any of them.
		const shared = source(`e2e/${spec}`)
			.split(/^(?=\t?(?:test|scheduled)\()/mu)
			.filter((part) => !/^\t?test\([\s\S]{0,400}?\{ tag: OWN_APP \}/u.test(part))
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
	assert.match(config, /name: 'shared-app', testMatch: SHARED_APP_SPECS/u);
	assert.match(config, /name: 'shared-bots'.*testMatch: '\*\*\/bots\.spec\.ts'.*grepInvert: NEEDS_OWN_APP/u);
	assert.match(config, /name: 'browser-workspace'.*testMatch: browserWorkspaces/u);
	assert.match(config, /name: 'own-app'.*concat\(browserWorkspaces\)/u);
	assert.match(config, /name: 'own-app-tagged', testMatch: SHARED_APP_SPECS.*grep: NEEDS_OWN_APP/u);
	assert.match(config, /name: 'own-app', testIgnore: SHARED_APP_SPECS/u);
	const fixtures = source('e2e/fixtures.ts');
	assert.match(fixtures, /options\.shared \? path\.resolve\('e2e\/support\/shared-app-main\.mjs'\) : '\.'/u);
	const shared = source('e2e/support/shared-app-main.mjs');
	assert.match(shared, /import\('\.\.\/\.\.\/dist-electron\/main\.js'\)/u);
	assert.match(shared, /Object\.defineProperty\(globalThis, '__terminayE2ESharedApp'/u);
	for (const path of ['electron/main.ts', 'electron/serverTerminalAuthority.ts', 'packages/server-core/src/workspace.ts'])
		assert.doesNotMatch(source(path), /__terminayE2ESharedApp|TERMINAY_TEST_BOT_SOURCE_WINDOW_MS|clearRecentProjectFoldersForTest/u);
});
