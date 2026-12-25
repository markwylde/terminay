import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * A change that touches only specifications or documentation must not wait on,
 * or fail on, the build, packaging, image and E2E jobs. Every such job is
 * gated on the `changes` job, so on a docs-only change it reports skipped
 * rather than missing; only the specification checks and the every-change
 * OpenSpec validation always run.
 */

const ci = await readFile(new URL("../.gitea/workflows/ci.yml", import.meta.url), "utf8");
const DOCS_ONLY_IF = "if: needs.changes.outputs.code == 'true'";
const ALWAYS_RUN = new Set(["changes", "spec-checks", "openspec-all", "width-caps"]);

function jobs(workflow) {
  const section = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:\n".length);
  return new Map(
    [...section.matchAll(/^ {2}([A-Za-z_][\w-]*):\n([\s\S]*?)(?=^ {2}[A-Za-z_][\w-]*:\n|(?![\s\S]))/gmu)]
      .map(([, name, body]) => [name, body]),
  );
}

function needsOf(body) {
  const flow = body.match(/^ {4}needs: \[([^\]]*)\]$/mu);
  if (flow) return flow[1].split(",").map((name) => name.trim()).filter(Boolean);
  const single = body.match(/^ {4}needs: ([a-z][a-z0-9-]*)$/mu);
  if (single) return [single[1]];
  const block = body.match(/^ {4}needs:\n((?: {6}- [a-z][a-z0-9-]*\n)+)/mu);
  if (block) return [...block[1].matchAll(/- ([a-z][a-z0-9-]*)/gu)].map((match) => match[1]);
  return [];
}

const jobIfs = (body) => [...body.matchAll(/^ {4}if: .*$/gmu)].map((match) => match[0].trim());

test("a first changes job decides whether the change touches code", () => {
  const changes = jobs(ci).get("changes");
  assert.ok(changes, "CI must declare a changes job that classifies the change");
  assert.deepEqual(needsOf(changes), [], "the changes job runs first");
  assert.deepEqual(jobIfs(changes), [], "the changes job always runs");
  assert.match(changes, /^ {6}code: \$\{\{ steps\.[a-z-]+\.outputs\.code \}\}$/mu);
  assert.match(changes, /^ {6}openspec-changes: \$\{\{ steps\.[a-z-]+\.outputs\.openspec-changes \}\}$/mu);
  assert.match(changes, /fetch-depth: 0/u, "the merge base must be present to diff against");
  assert.match(changes, /node scripts\/ci-change-scope\.mjs/u);
  assert.match(changes, /github\.event\.pull_request\.base\.sha/u);
  assert.match(changes, /github\.event\.pull_request\.head\.sha/u);
  assert.match(changes, /github\.event\.before/u);
});

// @covers pull-request-ci: Specification checks run on every change
test("the specification checks run on every change", () => {
  const specChecks = jobs(ci).get("spec-checks");
  assert.ok(specChecks, "CI must declare a spec-checks job");
  assert.deepEqual(needsOf(specChecks), ["changes"]);
  assert.deepEqual(jobIfs(specChecks), [], "the specification checks are never skipped");
  assert.match(specChecks, /@fission-ai\/openspec@\d+\.\d+\.\d+ validate --specs/u);
  assert.match(specChecks, /--fetch-retries=3/u);
  // A docs-only PR that adds a change with broken deltas must fail here.
  assert.match(specChecks, /OPENSPEC_CHANGES: \$\{\{ needs\.changes\.outputs\.openspec-changes \}\}/u);
  assert.match(specChecks, /for change in \$OPENSPEC_CHANGES; do\n[^\n]*@fission-ai\/openspec@\d+\.\d+\.\d+ validate "\$change" --type change/u);
  assert.match(specChecks, /node --test --test-force-exit --test-timeout=120000/u);
  assert.doesNotMatch(specChecks, /npm ci|install-ci-dependencies|docker /u,
    "the specification checks need no install, build or Docker");
});

// @covers pull-request-ci: Every active change validates on every change
test("every active OpenSpec change is validated on every change, within five minutes", () => {
  const all = jobs(ci).get("openspec-all");
  assert.ok(all, "CI must declare an openspec-all job");
  assert.deepEqual(needsOf(all), [], "it waits on no other job");
  assert.deepEqual(jobIfs(all), [], "it is never skipped, docs-only changes included");
  assert.match(all, /^ {4}timeout-minutes: 5$/mu);
  assert.match(all, /^ {6}TERMINAY_CI_JOB_TIMEOUT_MINUTES: 5$/mu);
  assert.doesNotMatch(all, /continue-on-error/u, "a failed validation fails the job");
  const pinned = (body) => body.match(/@fission-ai\/openspec@(\d+\.\d+\.\d+)/u)?.[1];
  assert.ok(pinned(all), "the OpenSpec CLI version is pinned");
  assert.equal(pinned(all), pinned(jobs(ci).get("spec-checks")), "both jobs run the same OpenSpec CLI");
  assert.match(all,
    /node scripts\/run-ci-command\.mjs \d+ npx --yes --fetch-retries=3 [^\n]*@fission-ai\/openspec@\d+\.\d+\.\d+ validate --all --no-interactive$/mu);
  const bound = Number(all.match(/run-ci-command\.mjs (\d+) /u)[1]);
  assert.ok(bound > 0 && bound < 5 * 60_000, "the command's own bound ends it before the job's limit");
  assert.doesNotMatch(all, /npm ci|install-ci-dependencies|docker |fetch-depth: 0/u,
    "the validation needs no install, build, Docker or history");
});

test("every job id is seen, whatever its spelling", () => {
  const declared = [...ci.slice(ci.indexOf("\njobs:\n")).matchAll(/^ {2}(\S[^:\n]*):\s*$/gmu)].map((match) => match[1]);
  assert.deepEqual([...jobs(ci).keys()], declared);
});

// @covers pull-request-ci: Docs-only changes skip the heavy jobs
// @covers pull-request-ci: The docs-only gate is guarded by a contract test
test("every other job is skipped on a docs-only change, not missing", () => {
  const ungated = [];
  for (const [name, body] of jobs(ci)) {
    if (ALWAYS_RUN.has(name)) continue;
    if (!needsOf(body).includes("changes") || jobIfs(body).join("\n") !== DOCS_ONLY_IF) ungated.push(name);
  }
  assert.deepEqual(ungated, [], `these jobs would run on a docs-only change: ${ungated.join(", ")}`);
});

// @covers pull-request-ci: A width cap fails CI
test("a width cap fails every change, in a job of its own, within five minutes", () => {
  const caps = jobs(ci).get("width-caps");
  assert.ok(caps, "CI must declare a width-caps job");
  assert.deepEqual(needsOf(caps), [], "it waits on no other job");
  assert.deepEqual(jobIfs(caps), [], "it is never skipped, docs-only changes included");
  assert.match(caps, /^ {4}timeout-minutes: 5$/mu);
  assert.match(caps, /^ {6}TERMINAY_CI_JOB_TIMEOUT_MINUTES: 5$/mu);
  assert.doesNotMatch(caps, /continue-on-error/u, "a cap fails the job");
  assert.match(caps, /^ {10}node scripts\/width-caps\/width-caps\.mjs$/mu);
  assert.match(caps, /node --test --test-force-exit --test-timeout=120000 scripts\/width-caps\/width-caps\.test\.mjs$/mu);
  assert.doesNotMatch(caps, /npm |npx |install-ci-dependencies|docker /u, "it needs no install, build or Docker");
});

// @covers pull-request-ci: Docs-only changes skip the heavy jobs
test("the pull-request trigger never filters by path", () => {
  const triggers = ci.slice(0, ci.indexOf("\npermissions:"));
  const pullRequest = triggers.match(/^ {2}pull_request:\n((?: {4}.*\n)*)/mu);
  assert.ok(pullRequest, "CI runs on pull requests");
  assert.doesNotMatch(pullRequest[1], /paths/u,
    "a path-filtered pull request posts no statuses and can never be ready");
});

// @covers pull-request-ci: The docs-only gate is guarded by a contract test
test("the docs-only allow-list covers only prose, YAML and images", async () => {
  const { isDocsOnlyPath } = await import("./ci-change-scope.mjs");
  for (const path of [
    "README.md",
    "AGENTS.md",
    "CONTRIBUTING.md",
    "openspec/specs/pull-request-ci/spec.md",
    "openspec/changes/archive/2026-01-01-x/tasks.md",
    "openspec/config.yaml",
    "openspec/adr/0170-x.md",
    "openspec/adr/evidence/chart.png",
    "docs/product-overview.md",
    "docs/guides/getting-started.md",
    "docs/spec-progress.svg",
  ]) assert.equal(isDocsOnlyPath(path), true, path);
  for (const path of [
    "src/App.tsx",
    "scripts/ci-change-scope.mjs",
    ".gitea/workflows/ci.yml",
    ".github/workflows/canary.yml",
    "package.json",
    "package-lock.json",
    "Dockerfile",
    "biome.json",
    "extensions/github/README.md",
    "packages/design-system/rules/01-layout.md",
    "tests/fixtures/documentation-project/README.md",
    "e2e/README.md",
    ".claude/skills/x/SKILL.md",
    "openspec/adr/evidence/probe.mjs",
    "openspec/adr/evidence/probe.sh",
    "openspec/adr/evidence/report.html",
    "openspec/adr/evidence/data.json",
    "openspec/schemas/x/template.txt",
    "docs/script.js",
    "docs/operations/standalone-server.md",
    "docs/security/release-integrity.md",
    "docs",
    "openspec",
    "README.md.ts",
    "/README.md",
    "../docs/x.md",
    "docs/../src/x.md",
    "docs\\x.md",
    "",
  ]) assert.equal(isDocsOnlyPath(path), false, path);
});
