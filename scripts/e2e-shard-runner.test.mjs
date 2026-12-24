import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { SHARD_WORKERS } from './support/e2e-worker-policy.mjs';

const runner = fileURLToPath(new URL('./support/run-e2e-playwright.mjs', import.meta.url));

// @covers pull-request-ci: Balanced E2E shards
for (const { args, workers, says } of [
	{ args: ['--shard=1/1'], workers: SHARD_WORKERS, says: /Shard 1 of 1: 1 entries dealt/u },
	{ args: ['--part=suite'], workers: 7, says: /Part suite: 1 entries, 7 workers/u },
])
test(`the runner takes ${args[0]} from the image listing and starts Playwright`, () => {
	const directory = mkdtempSync(join(tmpdir(), 'terminay-shard-runner-'));
	try {
		writeFileSync(join(directory, 'one.spec.ts'), "test('first', () => {});\n");
		writeFileSync(
			join(directory, '.e2e-listing.json'),
			JSON.stringify({
				config: { rootDir: directory },
				suites: [{
					title: 'one.spec.ts',
					file: 'one.spec.ts',
					specs: [{ title: 'first', file: 'one.spec.ts', line: 1, tags: [], tests: [{ projectName: 'own-app' }] }],
				}],
			}),
		);
		// Listing again would run npx; only the image's listing may be used.
		for (const [name, body] of [['xvfb-run', 'echo "started $*"'], ['npx', 'exit 9']]) {
			writeFileSync(join(directory, name), `#!/bin/sh\n${body}\n`);
			chmodSync(join(directory, name), 0o755);
		}
		const result = spawnSync(process.execPath, [runner, ...args], {
			cwd: directory,
			encoding: 'utf8',
			env: { ...process.env, TERMINAY_E2E_WORKERS: '7', PATH: `${directory}${delimiter}${process.env.PATH}` },
			timeout: 30_000,
		});
		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stderr, '');
		assert.match(result.stdout, /started .*playwright test .*--test-list=\S+ --workers=\d/u);
		assert.ok(result.stdout.includes(`--workers=${workers}`));
		assert.match(result.stdout, says);
		assert.match(result.stdout, /E2E host before: \d+ CPUs[\s\S]*E2E host after: \d+ CPUs/u);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});
