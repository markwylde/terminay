// Finds every `scripts/**/*.test.mjs` file and works out which of them a
// pull-request workflow runs. It starts from the `run:` commands of every
// workflow in .gitea/workflows/ that triggers on `pull_request`, then follows
// `npm run <script>` (root or `--workspace`), `turbo run <task>` (every
// workspace's script of that name), and the shell and Node runner files those
// commands name. A test file is reached when one of those commands, or a runner
// file they reach, names it or a glob that matches it.
//
// A file no pull-request workflow reaches must be listed, with a reason, in
// scripts/script-test-quarantine.json.
// Contract: openspec/specs/pull-request-ci/spec.md, "Every script test runs in
// pull-request CI or is quarantined" and "Each quarantined script test has a reason".
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const QUARANTINE_FILE = 'scripts/script-test-quarantine.json';
const WORKFLOW_DIRECTORY = '.gitea/workflows';
const TEST_SUFFIX = '.test.mjs';
const RUNNER_FILE = /(?:\.(?:sh|mjs|cjs|js)|(?:^|\/)Dockerfile(?:\.[A-Za-z0-9_-]+)?)$/;
const PATH_TOKEN = /[A-Za-z0-9_@.$/{}*-]*(?:[A-Za-z0-9_*-]\.(?:test\.mjs|sh|mjs|cjs|js)|Dockerfile(?:\.[A-Za-z0-9_-]+)?)(?![A-Za-z0-9_.])/g;

function toPosix(path) {
  return path.split(sep).join('/');
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function walk(directory, onFile) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path, onFile);
    else if (entry.isFile()) onFile(path);
  }
}

export function listScriptTests(root) {
  const files = [];
  walk(join(root, 'scripts'), (path) => {
    if (path.endsWith(TEST_SUFFIX)) files.push(toPosix(relative(root, path)));
  });
  return files.sort();
}

// The `on:` block of a workflow names pull_request either as a key or in a list.
export function workflowRunsOnPullRequest(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^on:/.test(line) || /^"on":/.test(line));
  if (start === -1) return false;
  const code = (line) => line.replace(/\s+#.*$/, '');
  if (/\bpull_request\b(?!_)/.test(code(lines[start]))) return true;
  for (const line of lines.slice(start + 1)) {
    if (/^\s*#/.test(line)) continue;
    if (/^\S/.test(line)) break;
    if (/^\s+(?:-\s*)?pull_request(?:\s*:|\s*$)/.test(code(line))) return true;
  }
  return false;
}

// Every `run:` value in a workflow, block scalars included.
export function extractRunCommands(text) {
  const commands = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(\s*(?:-\s+)?)run:\s*(.*)$/.exec(lines[index]);
    if (!match) continue;
    const value = match[2].trim();
    if (!/^[|>][-+]?$/.test(value)) {
      commands.push(value);
      continue;
    }
    // Block lines sit deeper than the `run:` key itself, which for `- run:`
    // is the column after the dash.
    const keyIndent = match[1].length;
    const body = [];
    for (index += 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.trim() !== '' && line.length - line.trimStart().length < keyIndent + 1) break;
      body.push(line);
    }
    index -= 1;
    commands.push(body.join('\n'));
  }
  return commands;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function discoverWorkspaces(root) {
  const manifest = readJson(join(root, 'package.json'));
  const workspaces = [];
  for (const pattern of manifest.workspaces ?? []) {
    const base = join(root, pattern.replace(/\/\*$/, ''));
    if (!existsSync(base)) continue;
    const directories = pattern.endsWith('/*')
      ? readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(base, entry.name))
      : [base];
    for (const directory of directories) {
      const path = join(directory, 'package.json');
      if (!isFile(path)) continue;
      const packageManifest = readJson(path);
      workspaces.push({ name: packageManifest.name, directory, scripts: packageManifest.scripts ?? {} });
    }
  }
  return workspaces;
}

// Drops `/* … */` blocks and whole-line `#` and `//` comments, so a test
// named only in a comment of a workflow step or runner is not counted as run.
export function stripComments(text, { javascript = false } = {}) {
  // `/* … */` is a comment only in JavaScript; in a shell command it is a glob.
  return (javascript ? text.replace(/\/\*[\s\S]*?\*\//g, '') : text)
    .split('\n')
    .filter((line) => !/^\s*(?:#|\/\/)/.test(line))
    .join('\n');
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
  return new RegExp(`^${escaped}$`);
}

// Walks from the pull-request workflows and returns the set of every script
// test file reached, as repository-relative paths.
export function findReachedScriptTests(root) {
  const tests = listScriptTests(root);
  const testSet = new Set(tests);
  const rootManifest = readJson(join(root, 'package.json'));
  const workspaces = discoverWorkspaces(root);
  const rootPackage = { name: '<root>', directory: root, scripts: rootManifest.scripts ?? {} };
  const reached = new Set();
  const visitedScripts = new Set();
  const visitedFiles = new Set();

  const markPath = (candidate) => {
    const path = toPosix(relative(root, candidate));
    if (path.startsWith('..')) return;
    if (path.includes('*')) {
      const pattern = globToRegExp(path);
      for (const test of tests) if (pattern.test(test)) reached.add(test);
      return;
    }
    if (testSet.has(path)) {
      reached.add(path);
      return;
    }
    if (RUNNER_FILE.test(path) && !path.endsWith(TEST_SUFFIX) && isFile(candidate) && !visitedFiles.has(path)) {
      visitedFiles.add(path);
      scan(readFileSync(candidate, 'utf8'), rootPackage, dirname(candidate), /\.[cm]?js$/.test(path));
    }
  };

  const runScript = (pkg, name) => {
    const key = `${pkg.directory}\0${name}`;
    if (visitedScripts.has(key)) return;
    visitedScripts.add(key);
    const command = pkg.scripts[name];
    if (typeof command === 'string') scan(command, pkg, pkg.directory);
  };

  function scan(source, pkg, fileDirectory, javascript = false) {
    // A test named only in a comment is not run.
    const text = stripComments(source, { javascript });
    for (const match of text.matchAll(/\bnpm[ \t]+(?:run(?:-script)?|test)\b((?:[ \t]+[^\s&|;'"`)]+)*)/g)) {
      const words = match[0].trim().split(/[ \t]+/).slice(1);
      const args = words[0] === 'test' ? ['test', ...words.slice(1)] : words.slice(1);
      let name;
      let workspace;
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === '--') break;
        if (arg === '--workspace' || arg === '-w') workspace = args[++i];
        else if (arg.startsWith('--workspace=')) workspace = arg.slice('--workspace='.length);
        else if (!arg.startsWith('-') && name === undefined) name = arg;
      }
      if (!name) continue;
      if (workspace) {
        for (const candidate of workspaces) if (candidate.name === workspace) runScript(candidate, name);
      } else {
        runScript(pkg, name);
      }
    }
    for (const match of text.matchAll(/\bturbo[ \t]+run\b((?:[ \t]+[^\s&|;'"`)]+)*)/g)) {
      for (const task of match[1].trim().split(/\s+/)) {
        if (!task || task.startsWith('-')) continue;
        for (const candidate of workspaces) runScript(candidate, task);
      }
    }
    for (const match of text.matchAll(PATH_TOKEN)) {
      // `$repo_dir/scripts/x.sh`, `${dir}/x.sh` and `"$(dirname "$0")/x.sh"`
      // (seen here as `/x.sh`) name a file relative to some directory: try the
      // part after the variable against the runner's, the package's and the
      // repository's directory. Only files that exist are counted.
      const token = match[0];
      const remainders = new Set();
      if (/[$]/.test(token)) remainders.add(token.replace(/^.*[$][A-Za-z0-9_{}]*\/?/, ''));
      else if (token.startsWith('/')) remainders.add(token.slice(1));
      else remainders.add(token);
      for (const remainder of remainders) {
        if (!remainder || remainder.includes('$') || remainder.includes('{')) continue;
        for (const directory of new Set([fileDirectory, pkg.directory, root])) markPath(resolve(directory, remainder));
      }
    }
  }

  const workflowDirectory = join(root, WORKFLOW_DIRECTORY);
  for (const name of readdirSync(workflowDirectory).sort()) {
    if (!/\.ya?ml$/.test(name)) continue;
    const text = readFileSync(join(workflowDirectory, name), 'utf8');
    if (!workflowRunsOnPullRequest(text)) continue;
    for (const command of extractRunCommands(text)) scan(command, rootPackage, root);
  }
  return reached;
}

export function readQuarantine(root) {
  const path = join(root, QUARANTINE_FILE);
  if (!existsSync(path)) return {};
  return readJson(path);
}

// Returns the problems the contract test reports: unreached files that are not
// quarantined, quarantine entries without a reason, entries naming files that
// do not exist, and entries for files CI already runs.
export function checkScriptTestReachability(root) {
  const tests = listScriptTests(root);
  const reached = findReachedScriptTests(root);
  const quarantine = readQuarantine(root);
  const unreached = tests.filter((test) => !reached.has(test) && !Object.hasOwn(quarantine, test));
  const missingReason = [];
  const stale = [];
  const alreadyRun = [];
  for (const [file, reason] of Object.entries(quarantine)) {
    if (typeof reason !== 'string' || reason.trim() === '') missingReason.push(file);
    if (!tests.includes(file)) stale.push(file);
    else if (reached.has(file)) alreadyRun.push(file);
  }
  return { tests, reached, quarantine, unreached, missingReason, stale, alreadyRun };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const result = checkScriptTestReachability(root);
  if (process.argv.includes('--unreached')) {
    for (const file of result.unreached) console.log(file);
  } else {
    console.log(`${result.tests.length} script tests; ${result.reached.size} run by a pull-request workflow; ${Object.keys(result.quarantine).length} quarantined; ${result.unreached.length} unaccounted for`);
  }
}
