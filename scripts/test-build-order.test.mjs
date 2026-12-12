import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverWorkspacePackages,
  findTestBuildOrderViolations,
  formatViolation,
  moduleSpecifiers,
  parseTurboDryRun,
  taskOutputsFromTurboConfig,
  turboDryRunEnvironment,
} from './check-test-build-order.mjs';

const repositoryRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));

const TURBO = {
  tasks: {
    build: { outputs: ['dist/**', '*.tsbuildinfo'] },
    compile: { outputs: ['./dist/**'] },
    'test:ci': { outputs: [] },
  },
};

// Packages live in packages/<directory>. Each has a test:ci script unless
// `test: false`; `scripts` overrides the build/compile scripts.
async function fixture(packages) {
  const root = await mkdtemp(join(tmpdir(), 'terminay-test-build-order-'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ private: true, workspaces: ['packages/*'] }));
  for (const entry of packages) {
    const directory = join(root, 'packages', entry.directory);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'package.json'), JSON.stringify({
      name: entry.name,
      private: true,
      type: 'module',
      ...(entry.main ? { main: entry.main } : {}),
      ...(entry.exports === undefined ? { exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } } } : entry.exports === null ? {} : { exports: entry.exports }),
      scripts: {
        ...(entry.scripts ?? { build: 'tsc' }),
        ...(entry.test === false ? {} : { 'test:ci': 'node --test test/*.test.mjs' }),
      },
    }));
    for (const [path, contents] of Object.entries(entry.files ?? {})) {
      const target = join(directory, path);
      await mkdir(join(target, '..'), { recursive: true });
      await writeFile(target, contents);
    }
  }
  return root;
}

async function check(packages, edges) {
  const root = await fixture(packages);
  try {
    const records = discoverWorkspacePackages(root);
    // Every package with a test:ci script has a node, as in turbo's dry run.
    const graph = new Map(records.filter((record) => record.manifest.scripts?.['test:ci']).map((record) => [`${record.name}#test:ci`, []]));
    for (const [task, dependencies] of Object.entries(edges)) graph.set(task, dependencies);
    return findTestBuildOrderViolations({ root, records, graph, taskOutputs: taskOutputsFromTurboConfig(TURBO) });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const a = (files, extra = {}) => ({ directory: 'a', name: '@fixture/a', files, ...extra });
const b = (extra = {}) => ({ directory: 'b', name: '@fixture/b', ...extra });
const c = (extra = {}) => ({ directory: 'c', name: '@fixture/c', ...extra });

// @covers pull-request-ci: Workspace tests wait for the builds they import
test('a test importing a package its task does not wait for fails and names everything', async () => {
  const violations = await check(
    [a({ 'test/recordings.test.mjs': "import assert from 'node:assert';\nimport { x } from '@fixture/b';\n" }), b()],
    { '@fixture/a#test:ci': ['@fixture/a#build'], '@fixture/a#build': [] },
  );
  assert.deepEqual(violations, [{
    file: 'packages/a/test/recordings.test.mjs',
    line: 2,
    specifier: '@fixture/b',
    testTask: '@fixture/a#test:ci',
    missingTask: '@fixture/b#build',
  }]);
  assert.equal(
    formatViolation(violations[0]),
    'packages/a/test/recordings.test.mjs:2 imports @fixture/b, but @fixture/a#test:ci does not wait for @fixture/b#build. Add "@fixture/b#build" to its dependsOn in turbo.json.',
  );
});

test('a direct wait satisfies the import', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import '@fixture/b';" }), b()],
    { '@fixture/a#test:ci': ['@fixture/b#build'], '@fixture/b#build': [] },
  );
  assert.deepEqual(violations, []);
});

test('a wait reached through another task satisfies the import', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import '@fixture/c';" }), b(), c()],
    {
      '@fixture/a#test:ci': ['@fixture/a#build'],
      '@fixture/a#build': ['@fixture/b#build'],
      '@fixture/b#build': ['@fixture/c#build'],
      '@fixture/c#build': [],
    },
  );
  assert.deepEqual(violations, []);
});

test('a relative import into another package output fails', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import { x } from '../../b/dist/index.js';" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => [item.specifier, item.missingTask]), [['../../b/dist/index.js', '@fixture/b#build']]);
});

test('a package built by compile needs its compile task', async () => {
  const packages = [a({ 'test/a.test.mjs': "import '@fixture/b';" }), b({ scripts: { compile: 'tsc' } })];
  const missing = await check(packages, { '@fixture/a#test:ci': [] });
  assert.deepEqual(missing.map((item) => item.missingTask), ['@fixture/b#compile']);
  assert.deepEqual(await check(packages, { '@fixture/a#test:ci': ['@fixture/b#compile'] }), []);
});

test('a test importing its own output needs its own producing task', async () => {
  const packages = [a({ 'test/a.test.mjs': "import '../dist/index.js';" }, { scripts: { compile: 'tsc' } })];
  const missing = await check(packages, { '@fixture/a#test:ci': ['@fixture/a#build'] });
  assert.deepEqual(missing.map((item) => [item.testTask, item.missingTask]), [['@fixture/a#test:ci', '@fixture/a#compile']]);
  assert.deepEqual(await check(packages, { '@fixture/a#test:ci': ['@fixture/a#compile'] }), []);
});

test('source files of another package need no wait', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import pkg from '../../b/package.json' with { type: 'json' };\nimport '@fixture/b/styles.css';\n" }),
      b({ exports: { '.': './dist/index.js', './styles.css': './src/styles.css' } }),
    ],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('a package with nothing to build needs no wait', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import '@fixture/b';" }), b({ scripts: {} })],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('a subpath the exports map does not resolve counts as needing the build', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import '@fixture/b/internal';" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.missingTask), ['@fixture/b#build']);
});

test('export patterns, string exports and no exports resolve into outputs', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import '@fixture/b/feature/x';\nimport '@fixture/c';\nimport '@fixture/d';\n" }),
      b({ exports: { '.': './dist/index.js', './feature/*': { import: './dist/feature/*.js' } } }),
      c({ exports: './dist/index.js' }),
      { directory: 'd', name: '@fixture/d', exports: null, files: {} },
    ],
    { '@fixture/a#test:ci': [] },
  );
  // @fixture/d has no exports map: main defaults to index.js, a source file.
  assert.deepEqual(violations.map((item) => item.missingTask), ['@fixture/b#build', '@fixture/c#build']);
});

test('a helper in the same package that imports a package is charged to the test task', async () => {
  const violations = await check(
    [a({
      'test/a.test.ts': "import { helper } from './support/helper.js';",
      'test/support/helper.ts': "export { x as helper } from '@fixture/b';",
    }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => [item.file, item.missingTask]), [['packages/a/test/support/helper.ts', '@fixture/b#build']]);
});

test('a helper in another package is followed too', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import '../../b/test/support/display.mjs';" }),
      b({ files: { 'test/support/display.mjs': "import '@fixture/c';" } }),
      c(),
    ],
    { '@fixture/a#test:ci': ['@fixture/b#build'], '@fixture/b#test:ci': ['@fixture/c#build'] },
  );
  assert.deepEqual(violations.map((item) => [item.file, item.testTask, item.missingTask]), [['packages/b/test/support/display.mjs', '@fixture/a#test:ci', '@fixture/c#build']]);
});

test('import type and export type need no wait', async () => {
  const violations = await check(
    [a({
      'src/ui/view.test.ts': "import type { X } from '@fixture/b';\nexport type { Z } from '@fixture/b';\n",
    }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('inline type specifiers still load the module', async () => {
  // Under verbatimModuleSyntax, strip-types keeps `import {} from '@fixture/b'`.
  const violations = await check(
    [a({ 'src/ui/view.test.ts': "import { type Y } from '@fixture/b';\n" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.missingTask), ['@fixture/b#build']);
});

test('a helper at the repository root is followed', async () => {
  const root = await fixture([a({ 'test/a.test.mjs': "import '../../../scripts/manifest.mjs';" }), b()]);
  try {
    await mkdir(join(root, 'scripts'), { recursive: true });
    await writeFile(join(root, 'scripts', 'manifest.mjs'), "import '@fixture/b';\n");
    const violations = findTestBuildOrderViolations({
      root,
      records: discoverWorkspacePackages(root),
      graph: new Map([['@fixture/a#test:ci', []], ['@fixture/b#test:ci', []]]),
      taskOutputs: taskOutputsFromTurboConfig(TURBO),
    });
    assert.deepEqual(violations.map((item) => [item.file, item.missingTask]), [['scripts/manifest.mjs', '@fixture/b#build']]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a package-name import that resolves to a source helper is followed', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import '@fixture/b/testing';" }),
      b({ exports: { '.': './dist/index.js', './testing': './test/support.mjs' }, files: { 'test/support.mjs': "import '@fixture/c';" } }),
      c(),
    ],
    { '@fixture/a#test:ci': [], '@fixture/b#test:ci': ['@fixture/c#build'] },
  );
  assert.deepEqual(violations.map((item) => [item.testTask, item.missingTask]), [['@fixture/a#test:ci', '@fixture/c#build']]);
});

test('a test under a nested build directory is still scanned', async () => {
  const violations = await check(
    [a({ 'test/build/bundle.test.mjs': "import '@fixture/b';", 'build/generated.test.mjs': "import '@fixture/b';" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.file), ['packages/a/test/build/bundle.test.mjs']);
});

test('export conditions follow the map order and patterns follow specificity', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import '@fixture/b/src/x.js';\nimport '@fixture/c';\n" }),
      b({ exports: { '.': './dist/index.js', './*': './dist/*', './src/*': './src/*' } }),
      c({ exports: { '.': { node: './src/index.js', import: './dist/index.js' } } }),
    ],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('a package with test:ci missing from turbo graph fails closed', async () => {
  const root = await fixture([a({ 'test/a.test.mjs': '' })]);
  try {
    assert.throws(() => findTestBuildOrderViolations({
      root,
      records: discoverWorkspacePackages(root),
      graph: new Map([['@fixture/other#test:ci', []]]),
      taskOutputs: taskOutputsFromTurboConfig(TURBO),
    }), /graph has no @fixture\/a#test:ci/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('literal workspace paths are discovered and glob patterns are refused', async () => {
  const root = await fixture([a({})]);
  try {
    await writeFile(join(root, 'package.json'), JSON.stringify({ private: true, workspaces: ['packages/a'] }));
    assert.deepEqual(discoverWorkspacePackages(root).map((record) => record.name), ['@fixture/a']);
    await writeFile(join(root, 'package.json'), JSON.stringify({ private: true, workspaces: ['packages/**'] }));
    assert.throws(() => discoverWorkspacePackages(root), /unsupported workspace pattern/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a package without a test:ci script is not checked', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "import '@fixture/b';" }, { test: false }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('non-test files are not entry points', async () => {
  const violations = await check(
    [a({ 'src/index.ts': "import '@fixture/b';", 'test/fixtures/data.json': '{}', 'test/run.sh': "import '@fixture/b'" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations, []);
});

test('counts the run-time import forms and ignores other resolve calls', () => {
  const text = [
    "import { createRequire } from 'node:module';",
    "import path from 'node:path';",
    "const req = createRequire(import.meta.url);",
    "await import('dyn');",
    "require('req');",
    "require.resolve('req-resolve');",
    "import.meta.resolve('meta-resolve');",
    "req.resolve('created-resolve');",
    "createRequire(import.meta.url).resolve('inline-resolve');",
    "export * from 'reexport';",
    "path.resolve('not-a-module');",
    "Promise.resolve('not-a-module-either');",
  ].join('\n');
  assert.deepEqual(
    moduleSpecifiers('/fixture/test/a.test.mjs', text).map((item) => item.specifier),
    ['node:module', 'node:path', 'dyn', 'req', 'req-resolve', 'meta-resolve', 'created-resolve', 'inline-resolve', 'reexport'],
  );
});

test('ESM and CommonJS imports resolve with their own export conditions', async () => {
  const packages = [
    a({ 'test/esm.test.mjs': "import '@fixture/b';", 'test/cjs.test.cjs': "const b = require('@fixture/c');" }),
    b({ exports: { '.': { require: './src/index.cjs', import: './dist/index.js' } } }),
    c({ exports: { '.': { import: './src/index.js', require: './dist/index.cjs' } } }),
  ];
  const violations = await check(packages, { '@fixture/a#test:ci': [] });
  assert.deepEqual(violations.map((item) => [item.specifier, item.missingTask]), [['@fixture/c', '@fixture/c#build'], ['@fixture/b', '@fixture/b#build']]);
});

test('a test directory with its own package.json is still scanned', async () => {
  const violations = await check(
    [a({ 'test/package.json': '{"type":"commonjs"}', 'test/a.test.cjs': "require('@fixture/b');" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.missingTask), ['@fixture/b#build']);
});

test('a directory import of an output counts on a clean checkout', async () => {
  const violations = await check(
    [a({ 'test/a.test.cjs': "require('../../b/dist');\nrequire('@fixture/c');\n" }), b(), c({ exports: null, main: undefined })],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.missingTask), ['@fixture/b#build']);
});

test('a file: URL Node cannot load is skipped, not fatal', async () => {
  const violations = await check(
    [a({ 'test/a.test.mjs': "await import('file://example.com/x.js').catch(() => {});\nimport '@fixture/b';\n" }), b()],
    { '@fixture/a#test:ci': [] },
  );
  assert.deepEqual(violations.map((item) => item.specifier), ['@fixture/b']);
});

test('negated workspace patterns are refused', async () => {
  const root = await fixture([a({})]);
  try {
    await writeFile(join(root, 'package.json'), JSON.stringify({ private: true, workspaces: ['packages/*', '!packages/a'] }));
    assert.throws(() => discoverWorkspacePackages(root), /unsupported workspace pattern: !packages\/a/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a package export to an extensionless or .js-named source helper is followed', async () => {
  const violations = await check(
    [
      a({ 'test/a.test.mjs': "import '@fixture/b/testing';\nimport '@fixture/b/more';\n" }),
      b({
        exports: { '.': './dist/index.js', './testing': './test/support', './more': './test/more.js' },
        files: { 'test/support.mjs': "import '@fixture/c';", 'test/more.ts': "import '@fixture/c';" },
      }),
      c(),
    ],
    { '@fixture/a#test:ci': [], '@fixture/b#test:ci': ['@fixture/c#build'] },
  );
  assert.deepEqual(violations.map((item) => [item.file, item.testTask]), [
    ['packages/b/test/more.ts', '@fixture/a#test:ci'],
    ['packages/b/test/support.mjs', '@fixture/a#test:ci'],
  ]);
});

test('CommonJS forms are counted, type-only import-equals is not', () => {
  const text = [
    "import module from 'node:module';",
    "const req = module.createRequire(import.meta.url);",
    "req('called-require');",
    "createRequire(import.meta.url)('inline-require');",
    "import fs = require('equals-require');",
    "import type T = require('type-equals');",
  ].join('\n');
  assert.deepEqual(
    moduleSpecifiers('/fixture/test/a.test.ts', text).map((item) => [item.specifier, item.kind]),
    [['node:module', 'import'], ['called-require', 'require'], ['inline-require', 'require'], ['equals-require', 'require']],
  );
});

test('the dry run never gets remote-cache settings', () => {
  const env = turboDryRunEnvironment({
    PATH: '/bin', TURBO_TOKEN: 't', TURBO_TEAM: 'wylde', TURBO_API: 'https://x', TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'k', TURBO_REMOTE_ONLY: '1', TURBO_CACHE: 'remote:rw',
  });
  assert.deepEqual(env, { PATH: '/bin', TURBO_TELEMETRY_DISABLED: '1', TURBO_CACHE: 'local:rw' });
});

// @covers pull-request-ci: Workspace tests check their build order first
test('an unreadable turbo dry run fails instead of passing', () => {
  assert.throws(() => parseTurboDryRun('turbo: something went wrong'), /no JSON/);
  assert.throws(() => parseTurboDryRun('{"tasks": []}'), /no tasks/);
  assert.throws(() => parseTurboDryRun('{"tasks": [{"taskId": "a#test:ci"}]}'), /without taskId and dependencies/);
  assert.deepEqual(
    parseTurboDryRun('npm notice\n{"tasks": [{"taskId": "a#test:ci", "dependencies": ["a#build"]}]}'),
    new Map([['a#test:ci', ['a#build']]]),
  );
});

// @covers pull-request-ci: Workspace tests wait for the builds they import
test('every workspace test task in this repository waits for the builds its tests import', () => {
  const output = execFileSync(process.execPath, [join(repositoryRoot, 'scripts', 'check-test-build-order.mjs')], {
    cwd: repositoryRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 90_000,
  });
  assert.match(output, /Test build order OK/);
});
