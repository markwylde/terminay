// Fails when a workspace package's tests import a build output that the
// package's turbo `test:ci` task does not wait for. Without that wait, whether
// the import finds `dist/` depends on how turbo schedules the run.
// Contract: openspec/specs/pull-request-ci/spec.md, "Workspace tests wait for
// the builds they import".
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript-api';

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'];
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const TYPESCRIPT_FOR_JAVASCRIPT = new Map([
  ['.js', ['.ts', '.tsx']],
  ['.jsx', ['.tsx']],
  ['.mjs', ['.mts']],
  ['.cjs', ['.cts']],
]);
const GENERATED_ROOT_DIRECTORIES = new Set(['dist', 'dist-electron', 'dist-web', 'build', 'release', 'coverage', '.turbo']);
const TEST_DIRECTORIES = new Set(['test', 'tests', '__tests__']);
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
// Conditions Node accepts when loading a package: ESM (`import`,
// `import()`, `import.meta.resolve()`) or CommonJS (`require` and friends).
const EXPORT_CONDITIONS = {
  import: new Set(['import', 'module-sync', 'node', 'default']),
  require: new Set(['require', 'module-sync', 'node', 'default']),
};
const TEST_TASK = 'test:ci';
const TURBO_TIMEOUT_MS = 60_000;
const REMOTE_CACHE_ENV = ['TURBO_TOKEN', 'TURBO_TEAM', 'TURBO_TEAMID', 'TURBO_API', 'TURBO_REMOTE_CACHE_SIGNATURE_KEY', 'TURBO_REMOTE_ONLY'];

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isInside(path, parent) {
  return path === parent || path.startsWith(`${parent}${sep}`);
}

function toPosix(path) {
  return path.split(sep).join('/');
}

export function discoverWorkspacePackages(rootDirectory) {
  const root = resolve(rootDirectory);
  const manifest = readJson(join(root, 'package.json'));
  const patterns = Array.isArray(manifest.workspaces) ? manifest.workspaces : manifest.workspaces?.packages ?? [];
  const records = [];
  const add = (directory) => {
    const manifestPath = join(directory, 'package.json');
    if (!existsSync(manifestPath)) return;
    const packageManifest = readJson(manifestPath);
    if (typeof packageManifest.name === 'string') records.push({ name: packageManifest.name, directory, manifest: packageManifest });
  };
  for (const pattern of patterns) {
    if (typeof pattern !== 'string') continue;
    if (pattern.startsWith('!')) throw new Error(`unsupported workspace pattern: ${pattern}`);
    const stem = pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
    if (/[*?[\]{}]/.test(stem)) throw new Error(`unsupported workspace pattern: ${pattern}`);
    const base = join(root, stem);
    if (!isDirectory(base)) continue;
    if (!pattern.endsWith('/*')) {
      add(base);
      continue;
    }
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory()) add(join(base, entry.name));
    }
  }
  return records;
}

// The task whose outputs other files import: `build`, else `compile`, else none.
export function producerTask(record) {
  const scripts = record.manifest.scripts ?? {};
  if (typeof scripts.build === 'string') return `${record.name}#build`;
  if (typeof scripts.compile === 'string') return `${record.name}#compile`;
  return null;
}

// Output globs of a task from turbo.json: the package-specific definition wins.
export function taskOutputsFromTurboConfig(turboConfig) {
  const tasks = turboConfig.tasks ?? {};
  return (taskId) => {
    const taskName = taskId.slice(taskId.lastIndexOf('#') + 1);
    const definition = tasks[taskId] ?? tasks[taskName];
    return Array.isArray(definition?.outputs) ? definition.outputs : [];
  };
}

function globToRegExp(glob) {
  let pattern = '';
  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index];
    if (character === '*' && glob[index + 1] === '*') {
      index += 1;
      if (glob[index + 1] === '/') {
        index += 1;
        pattern += '(?:.*/)?';
      } else {
        pattern += '.*';
      }
    } else if (character === '*') {
      pattern += '[^/]*';
    } else if (character === '?') {
      pattern += '[^/]';
    } else {
      pattern += character.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${pattern}$`);
}

export function isTaskOutput(path, record, outputs) {
  const fromPackage = relative(record.directory, path);
  if (fromPackage === '' || fromPackage === '..' || fromPackage.startsWith(`..${sep}`) || isAbsolute(fromPackage)) return false;
  const relativePath = toPosix(fromPackage);
  return outputs.some((glob) => {
    if (glob.startsWith('!')) return false;
    const pattern = globToRegExp(glob.replace(/^\.\//, ''));
    // A directory import (`dist`, `./dist`) loads a file inside the directory,
    // which may not exist yet on a clean checkout.
    return pattern.test(relativePath) || pattern.test(`${relativePath}/index.js`);
  });
}

function exportTarget(value, conditions) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const target = exportTarget(item, conditions);
      if (target) return target;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    // Node takes the first key, in the map's own order, that it accepts.
    for (const [condition, nested] of Object.entries(value)) {
      if (!conditions.has(condition)) continue;
      const target = exportTarget(nested, conditions);
      if (target) return target;
    }
  }
  return null;
}

// Resolves `name` or `name/sub` through the package's exports map. Returns null
// when the map does not resolve it; callers treat that as needing the build.
export function resolvePackageSpecifier(specifier, record, kind = 'import') {
  const conditions = EXPORT_CONDITIONS[kind];
  const subpath = specifier === record.name ? '.' : `./${specifier.slice(record.name.length + 1)}`;
  const exportsMap = record.manifest.exports;
  let target = null;
  if (exportsMap === undefined || exportsMap === null) {
    if (subpath !== '.') return resolveFile(join(record.directory, subpath));
    target = (kind === 'import' ? record.manifest.module : undefined) ?? record.manifest.main ?? 'index.js';
  } else if (typeof exportsMap === 'string' || Array.isArray(exportsMap) || !Object.keys(exportsMap).some((key) => key.startsWith('.'))) {
    if (subpath === '.') target = exportTarget(exportsMap, conditions);
  } else if (Object.hasOwn(exportsMap, subpath)) {
    target = exportTarget(exportsMap[subpath], conditions);
  } else {
    // The most specific pattern wins, as in Node's PATTERN_KEY_COMPARE.
    const patterns = Object.keys(exportsMap).filter((key) => key.includes('*')).sort((left, right) => {
      const leftBase = left.indexOf('*');
      const rightBase = right.indexOf('*');
      if (leftBase !== rightBase) return rightBase - leftBase;
      return right.length - left.length;
    });
    for (const key of patterns) {
      const star = key.indexOf('*');
      const prefix = key.slice(0, star);
      const suffix = key.slice(star + 1);
      if (subpath.length >= prefix.length + suffix.length && subpath.startsWith(prefix) && subpath.endsWith(suffix)) {
        const match = subpath.slice(prefix.length, subpath.length - suffix.length);
        const pattern = exportTarget(exportsMap[key], conditions);
        if (pattern) target = pattern.replaceAll('*', match);
        break;
      }
    }
  }
  return typeof target === 'string' ? resolveFile(resolve(record.directory, target)) : null;
}

// Returns null for a `file:` URL Node could not load either.
export function resolveRelative(importer, specifier) {
  let base;
  try {
    base = specifier.startsWith('file:') ? fileURLToPath(specifier) : resolve(dirname(importer), specifier);
  } catch {
    return null;
  }
  return resolveFile(base);
}

// The file a path names: itself, its `.ts` twin for a `.js` name, or the path
// with a source extension or `/index` added. Unchanged when none exists.
function resolveFile(base) {
  if (isFile(base)) return base;
  const extension = extname(base);
  const stem = base.slice(0, base.length - extension.length);
  const candidates = [
    ...(TYPESCRIPT_FOR_JAVASCRIPT.get(extension) ?? []).map((replacement) => `${stem}${replacement}`),
    ...SOURCE_EXTENSIONS.map((candidate) => `${base}${candidate}`),
    ...SOURCE_EXTENSIONS.map((candidate) => join(base, `index${candidate}`)),
  ];
  return candidates.find(isFile) ?? base;
}

// Generated directories are skipped only at the package root, so a test under
// `test/build/` is still scanned. Nested workspace packages are left to their
// own record.
function walkSourceFiles(directory, workspaceDirectories, files = [], packageRoot = directory) {
  if (!isDirectory(directory)) return files;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    if (directory === packageRoot && GENERATED_ROOT_DIRECTORIES.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (workspaceDirectories.has(path)) continue;
      walkSourceFiles(path, workspaceDirectories, files, packageRoot);
    } else if (SOURCE_EXTENSION_SET.has(extname(entry.name))) {
      files.push(path);
    }
  }
  return files;
}

export function testEntryFiles(record, records = [record]) {
  const workspaceDirectories = new Set(records.map((candidate) => candidate.directory));
  workspaceDirectories.delete(record.directory);
  return walkSourceFiles(record.directory, workspaceDirectories).filter((file) => {
    if (TEST_FILE.test(file)) return true;
    const parts = relative(record.directory, file).split(sep).slice(0, -1);
    return parts.some((part) => TEST_DIRECTORIES.has(part));
  });
}

function scriptKind(file) {
  const extension = extname(file);
  if (extension === '.tsx' || extension === '.jsx') return ts.ScriptKind.TSX;
  if (extension === '.ts' || extension === '.mts' || extension === '.cts') return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

// Only `import type` is erased. Under `verbatimModuleSyntax`, which strip-types
// follows, `import { type X } from 'pkg'` still loads 'pkg'.
function isTypeOnlyImport(node) {
  return node.importClause?.isTypeOnly === true;
}

function isCreateRequireCall(node) {
  if (node === undefined || !ts.isCallExpression(node)) return false;
  const callee = node.expression;
  return (ts.isIdentifier(callee) && callee.text === 'createRequire')
    || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createRequire');
}

// Every string-literal module reference that loads or resolves a module at
// run time, with the condition set Node uses for it: static imports and
// re-exports (not `import type`/`export type`), `import()` and
// `import.meta.resolve()` load as ESM; `import x = require()`, `require()`,
// `require.resolve()` and calls on a `createRequire(...)` result as CommonJS.
export function moduleSpecifiers(file, text = readFileSync(file, 'utf8')) {
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const requireNames = new Set(['require']);
  const collectRequireNames = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isCreateRequireCall(node.initializer)) requireNames.add(node.name.text);
    ts.forEachChild(node, collectRequireNames);
  };
  collectRequireNames(sourceFile);

  const isRequire = (expression) => (ts.isIdentifier(expression) && requireNames.has(expression.text)) || isCreateRequireCall(expression);
  const result = [];
  const add = (node, value, kind) => {
    const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    result.push({ specifier: value, line: position.line + 1, kind });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!isTypeOnlyImport(node)) add(node, node.moduleSpecifier.text, 'import');
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (!node.isTypeOnly) add(node, node.moduleSpecifier.text, 'import');
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      if (!node.isTypeOnly) add(node, node.moduleReference.expression.text, 'require');
    } else if (ts.isCallExpression(node) && node.arguments.length > 0 && ts.isStringLiteralLike(node.arguments[0])) {
      const callee = node.expression;
      const resolveOn = ts.isPropertyAccessExpression(callee) && callee.name.text === 'resolve' ? callee.expression : null;
      if (callee.kind === ts.SyntaxKind.ImportKeyword
        || (resolveOn && ts.isMetaProperty(resolveOn) && resolveOn.keywordToken === ts.SyntaxKind.ImportKeyword)) {
        add(node, node.arguments[0].text, 'import');
      } else if (isRequire(callee) || (resolveOn && isRequire(resolveOn))) {
        add(node, node.arguments[0].text, 'require');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return result;
}

export function taskClosure(graph, taskId) {
  const reached = new Set();
  const pending = [...(graph.get(taskId) ?? [])];
  while (pending.length > 0) {
    const next = pending.pop();
    if (reached.has(next)) continue;
    reached.add(next);
    pending.push(...(graph.get(next) ?? []));
  }
  return reached;
}

function packageForSpecifier(specifier, records) {
  return records.find((record) => specifier === record.name || specifier.startsWith(`${record.name}/`)) ?? null;
}

function packageForPath(path, records) {
  let owner = null;
  for (const record of records) {
    if (isInside(path, record.directory) && (!owner || record.directory.length > owner.directory.length)) owner = record;
  }
  return owner;
}

// graph: Map<taskId, taskId[]> of direct dependencies, as turbo resolves them.
// taskOutputs: (taskId) => output globs of that task.
export function findTestBuildOrderViolations({ root, records, graph, taskOutputs }) {
  const violations = [];
  const inBuildOutput = (path, owner) => {
    const producer = owner && producerTask(owner);
    return producer !== null && producer !== undefined && isTaskOutput(path, owner, taskOutputs(producer));
  };
  const followable = (path) => SOURCE_EXTENSION_SET.has(extname(path))
    && isInside(path, root) && !path.split(sep).includes('node_modules') && isFile(path);
  for (const record of records) {
    if (typeof record.manifest.scripts?.[TEST_TASK] !== 'string') continue;
    const testTask = `${record.name}#${TEST_TASK}`;
    if (!graph.has(testTask)) throw new Error(`turbo's ${TEST_TASK} graph has no ${testTask}`);
    const waits = taskClosure(graph, testTask);
    const visited = new Set();
    const pending = testEntryFiles(record, records);
    while (pending.length > 0) {
      const file = pending.pop();
      if (visited.has(file)) continue;
      visited.add(file);
      for (const { specifier, line, kind } of moduleSpecifiers(file)) {
        let target;
        let resolved;
        if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('file:')) {
          resolved = resolveRelative(file, specifier);
          if (resolved === null) continue;
          target = packageForPath(resolved, records);
          if (!target || !inBuildOutput(resolved, target)) {
            // A source file (a helper in this package, another package or the
            // repository root): follow it, charging its imports to this task.
            if (followable(resolved)) pending.push(resolved);
            continue;
          }
        } else {
          target = packageForSpecifier(specifier, records);
          if (!target) continue;
          resolved = resolvePackageSpecifier(specifier, target, kind);
          if (resolved && !inBuildOutput(resolved, target)) {
            if (followable(resolved)) pending.push(resolved);
            continue;
          }
        }
        const producer = producerTask(target);
        if (!producer || waits.has(producer)) continue;
        violations.push({ file: toPosix(relative(root, file)), line, specifier, testTask, missingTask: producer });
      }
    }
  }
  return violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line
    || a.testTask.localeCompare(b.testTask) || a.specifier.localeCompare(b.specifier));
}

export function formatViolation({ file, line, specifier, testTask, missingTask }) {
  return `${file}:${line} imports ${specifier}, but ${testTask} does not wait for ${missingTask}. Add "${missingTask}" to its dependsOn in turbo.json.`;
}

export function parseTurboDryRun(output) {
  const start = output.indexOf('{');
  if (start === -1) throw new Error('turbo run --dry=json printed no JSON');
  const dryRun = JSON.parse(output.slice(start));
  if (!Array.isArray(dryRun.tasks) || dryRun.tasks.length === 0) {
    throw new Error('turbo run --dry=json reported no tasks');
  }
  for (const task of dryRun.tasks) {
    if (typeof task?.taskId !== 'string' || !Array.isArray(task.dependencies)) {
      throw new Error('turbo run --dry=json reported a task without taskId and dependencies');
    }
  }
  return new Map(dryRun.tasks.map((task) => [task.taskId, task.dependencies]));
}

// The dry run's environment: no remote cache, whatever the caller has set.
export function turboDryRunEnvironment(environment = process.env) {
  const env = { ...environment, TURBO_TELEMETRY_DISABLED: '1', TURBO_CACHE: 'local:rw' };
  for (const name of REMOTE_CACHE_ENV) delete env[name];
  return env;
}

export function turboTaskGraph(root) {
  // turbo's own Node entry point, so no shell or .cmd shim is needed on Windows.
  const turbo = join(root, 'node_modules', 'turbo', 'bin', 'turbo');
  const output = execFileSync(process.execPath, [turbo, 'run', TEST_TASK, '--dry=json', '--cache=local:rw'], {
    cwd: root,
    env: turboDryRunEnvironment(),
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: TURBO_TIMEOUT_MS,
  });
  return parseTurboDryRun(output);
}

export function checkTestBuildOrder(rootDirectory) {
  const root = resolve(rootDirectory);
  const records = discoverWorkspacePackages(root);
  const graph = turboTaskGraph(root);
  const taskOutputs = taskOutputsFromTurboConfig(readJson(join(root, 'turbo.json')));
  return { records, violations: findTestBuildOrderViolations({ root, records, graph, taskOutputs }) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { records, violations } = checkTestBuildOrder(process.cwd());
    if (violations.length > 0) {
      console.error(violations.map(formatViolation).join('\n'));
      process.exitCode = 1;
    } else {
      console.log(`Test build order OK (${records.length} workspace packages)`);
    }
  } catch (error) {
    console.error(`Test build order check could not run: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
