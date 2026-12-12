// Contract: openspec/specs/pull-request-ci/spec.md, "Every script test runs in
// pull-request CI or is quarantined" and "Each quarantined script test has a reason".
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkScriptTestReachability,
  extractRunCommands,
  findReachedScriptTests,
  workflowRunsOnPullRequest,
} from './script-test-reachability.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// @covers pull-request-ci: Every script test runs in pull-request CI or is quarantined
test('every scripts/**/*.test.mjs is run by a pull-request workflow or quarantined with a reason', () => {
  const result = checkScriptTestReachability(root);
  assert.deepEqual(
    result.unreached,
    [],
    `${result.unreached.length} script tests are run by no pull-request workflow and are not in scripts/script-test-quarantine.json:\n${result.unreached.join('\n')}`,
  );
  assert.deepEqual(result.missingReason, [], 'every quarantine entry needs a reason');
  assert.deepEqual(result.stale, [], 'quarantine entries must name script tests that exist');
  assert.deepEqual(result.alreadyRun, [], 'a script test CI already runs must leave the quarantine');
});

function fixture(files) {
  const directory = mkdtempSync(join(tmpdir(), 'script-test-reachability-'));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  return directory;
}

test('the walk follows npm scripts, workspaces, turbo tasks, globs and runner files', (t) => {
  const directory = fixture({
    'package.json': JSON.stringify({
      workspaces: ['packages/*'],
      scripts: {
        'test:ci': 'npm run test:a && turbo run test:ci --filter=x',
        'test:a': 'node --test scripts/a.test.mjs scripts/glob-*.test.mjs',
        'test:second': 'node --test scripts/sub/second.test.mjs',
        'test:unused': 'node --test scripts/unused.test.mjs',
        'test:commented': 'echo # scripts/comment-only.test.mjs',
      },
    }),
    'packages/x/package.json': JSON.stringify({ name: 'x', scripts: { 'test:ci': 'node --test ../../scripts/from-workspace.test.mjs' } }),
    '.gitea/workflows/ci.yml': 'on:\n  pull_request:\njobs:\n  a:\n    steps:\n      - run: |\n          npm run test:ci\n          npm run test:second\n          # node --test scripts/comment-only.test.mjs\n          sh scripts/runner.sh\n          docker build --file Dockerfile.check .\n',
    '.gitea/workflows/release.yml': 'on:\n  push:\njobs:\n  a:\n    steps:\n      - run: node --test scripts/release-only.test.mjs\n',
    'scripts/runner.sh': 'node --test "$(dirname "$0")/nested.mjs"\nsh "$repo_dir/scripts/deeper.sh"\n',
    'scripts/deeper.sh': 'node --test scripts/from-deeper.test.mjs\n',
    'Dockerfile.check': 'RUN node --test scripts/from-dockerfile.test.mjs\n',
    'scripts/sub/second.test.mjs': '',
    'scripts/from-deeper.test.mjs': '',
    'scripts/from-dockerfile.test.mjs': '',
    'scripts/nested.mjs': "// scripts/comment-only.test.mjs fails when...\n/* scripts/comment-only.test.mjs */\nspawn('node', ['--test', 'scripts/from-runner.test.mjs']);\n",
    'scripts/a.test.mjs': '',
    'scripts/glob-1.test.mjs': '',
    'scripts/from-workspace.test.mjs': '',
    'scripts/from-runner.test.mjs': '',
    'scripts/unused.test.mjs': '',
    'scripts/comment-only.test.mjs': '',
    'scripts/release-only.test.mjs': '',
  });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.deepEqual([...findReachedScriptTests(directory)].sort(), [
    'scripts/a.test.mjs',
    'scripts/from-deeper.test.mjs',
    'scripts/from-dockerfile.test.mjs',
    'scripts/from-runner.test.mjs',
    'scripts/from-workspace.test.mjs',
    'scripts/glob-1.test.mjs',
    'scripts/sub/second.test.mjs',
  ]);
  const result = checkScriptTestReachability(directory);
  assert.deepEqual(result.unreached, ['scripts/comment-only.test.mjs', 'scripts/release-only.test.mjs', 'scripts/unused.test.mjs']);
});

// @covers pull-request-ci: Each quarantined script test has a reason
test('quarantine entries need a reason, an existing file, and a file CI does not already run', (t) => {
  const directory = fixture({
    'package.json': JSON.stringify({ scripts: {} }),
    '.gitea/workflows/ci.yml': 'on: [pull_request]\njobs:\n  a:\n    steps:\n      - run: node --test scripts/run.test.mjs\n',
    'scripts/run.test.mjs': '',
    'scripts/held.test.mjs': '',
    'scripts/script-test-quarantine.json': JSON.stringify({
      'scripts/held.test.mjs': '',
      'scripts/gone.test.mjs': 'needs a macOS runner with a signed build',
      'scripts/run.test.mjs': 'needs a macOS runner with a signed build',
    }),
  });
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const result = checkScriptTestReachability(directory);
  assert.deepEqual(result.unreached, []);
  assert.deepEqual(result.missingReason, ['scripts/held.test.mjs']);
  assert.deepEqual(result.stale, ['scripts/gone.test.mjs']);
  assert.deepEqual(result.alreadyRun, ['scripts/run.test.mjs']);
});

test('workflow parsing reads pull_request triggers and block run commands', () => {
  assert.equal(workflowRunsOnPullRequest('on:\n  pull_request:\n  push:\n'), true);
  assert.equal(workflowRunsOnPullRequest('on: [push, pull_request]\n'), true);
  assert.equal(workflowRunsOnPullRequest('on:\n  push:\n  pull_request_target:\n'), false);
  assert.equal(workflowRunsOnPullRequest('on:\n  workflow_dispatch:\n'), false);
  assert.equal(workflowRunsOnPullRequest('on: [push] # not pull_request\n'), false);
  assert.equal(workflowRunsOnPullRequest('on:\n# triggers\n  push:\n  - pull_request # gated\n'), true);
  assert.deepEqual(extractRunCommands('    steps:\n      - name: x\n        run: |\n          a\n          b\n      - run: c\n'), [
    '          a\n          b',
    'c',
  ]);
  // A sibling key after `- run: |` is not part of the command.
  assert.deepEqual(extractRunCommands('      - run: |\n          a\n        env:\n          X: scripts/not-run.test.mjs\n'), ['          a']);
});
