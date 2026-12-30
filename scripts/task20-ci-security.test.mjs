import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const workflowDirectory = new URL("../.github/workflows/", import.meta.url);
const workflowNames = (await readdir(workflowDirectory))
  .filter((name) => /\.ya?ml$/u.test(name))
  .sort();
const workflows = new Map(await Promise.all(workflowNames.map(async (name) => [
  name,
  await readFile(new URL(name, workflowDirectory), "utf8"),
])));
const giteaWorkflowDirectory = new URL("../.gitea/workflows/", import.meta.url);
const linuxArchiveBuild = await readFile(new URL("./build-linux-standalone-archive.sh", import.meta.url), "utf8");
const giteaWorkflowNames = (await readdir(giteaWorkflowDirectory))
  .filter((name) => /\.ya?ml$/u.test(name))
  .sort();
const giteaWorkflows = new Map(await Promise.all(giteaWorkflowNames.map(async (name) => [
  name,
  await readFile(new URL(name, giteaWorkflowDirectory), "utf8"),
])));
const providerWorkflows = new Map([
  ...[...workflows].map(([name, contents]) => [`.github/workflows/${name}`, contents]),
  ...[...giteaWorkflows].map(([name, contents]) => [`.gitea/workflows/${name}`, contents]),
]);

const reviewedPins = new Map([
  ["actions/checkout", "fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09"],
  ["actions/setup-node", "a0853c24544627f65ddf259abe73b1d18a591444"],
  ["actions/upload-artifact", "ea165f8d65b6e75b540449e92b4886f43607fa02"],
  ["actions/download-artifact", "d3f86a106a0bac45b974a628896c90dbdf5c8093"],
  ["apple-actions/import-codesign-certs", "2dbeb2d7c37642111f938c56ef0feb5d51dad55d"],
  ["docker/setup-buildx-action", "bb05f3f5519dd87d3ba754cc423b652a5edd6d2c"],
  ["docker/setup-qemu-action", "96fe6ef7f33517b61c61be40b68a1882f3264fb8"],
  ["docker/metadata-action", "dc802804100637a589fabce1cb79ff13a1411302"],
  ["docker/login-action", "dbcb813823bdd20940b903addbd779551569679f"],
  ["docker/build-push-action", "53b7df96c91f9c12dcc8a07bcb9ccacbed38856a"],
]);

const additionalReviewedPins = new Map([
  ["actions/upload-artifact", new Set(["ff15f0306b3f739f7b6fd43fb5d26cd321bd4de5"])],
  ["actions/download-artifact", new Set(["9bc31d5ccc31df68ecc42ccf4149144866c47d8a"])],
]);

function usesLines(contents) {
  return [...contents.matchAll(/^\s*(?:-\s*)?uses:\s+(\S+)(?:\s+#.*)?$/gmu)].map((match) => match[1]);
}

// A job-level `uses: ./.github/workflows/x.yml` calls a reusable workflow
// from this same commit: it runs no third-party code, and the workflow it calls
// is itself scanned below.
function isLocalReusableWorkflow(reference) {
  return /^\.\/\.(?:github|gitea)\/workflows\/[\w.-]+\.ya?ml$/u.test(reference);
}

function actionReferences(contents) {
  return usesLines(contents)
    .filter((reference) => !isLocalReusableWorkflow(reference))
    .map((reference) => {
      const at = reference.lastIndexOf("@");
      return at < 0 ? [reference, reference, ""] : [reference, reference.slice(0, at), reference.slice(at + 1)];
    });
}

// A workflow with no step of its own must consist only of calls to local
// reusable workflows; any other shape has to be scanned for steps.
function onlyCallsLocalReusableWorkflows(contents) {
  const references = usesLines(contents);
  return references.length > 0
    && references.every(isLocalReusableWorkflow)
    && !/^\s+steps:\s*$/mu.test(contents);
}

test("all workflow actions use reviewed immutable commit pins", () => {
  for (const [name, contents] of providerWorkflows) {
    const references = actionReferences(contents);
    assert.ok(references.length > 0 || onlyCallsLocalReusableWorkflows(contents),
      `${name} must be scanned for action pins`);
    for (const [, action, revision] of references) {
      assert.match(revision, /^[0-9a-f]{40}$/u, `${name}: ${action} must use a full commit SHA`);
      assert.ok(
        revision === reviewedPins.get(action) || additionalReviewedPins.get(action)?.has(revision),
        `${name}: ${action} pin must be explicitly reviewed`,
      );
    }
  }
});

test("checkouts never persist GitHub credentials into a runner worktree", () => {
  for (const [name, contents] of providerWorkflows) {
    const lines = contents.split("\n");
    const checkoutLines = lines
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /uses:\s+actions\/checkout@/u.test(line));

    assert.ok(checkoutLines.length > 0 || onlyCallsLocalReusableWorkflows(contents),
      `${name} must be scanned for checkout steps`);

    for (const { index } of checkoutLines) {
      const stepLines = [];
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        if (/^\s*-\s+(?:name:|uses:)/u.test(lines[cursor])) break;
        stepLines.push(lines[cursor]);
      }
      assert.match(
        stepLines.join("\n"),
        /^\s+persist-credentials:\s*false\s*$/mu,
        `${name}: checkout must remove its token from the runner Git configuration`,
      );
    }
  }
});

test("every workflow declares a token policy instead of inheriting repository defaults", () => {
  for (const [name, contents] of providerWorkflows) {
    assert.match(contents, /^\s{0,4}permissions:\s*$/mu, `${name} must declare GitHub token permissions`);
  }
});

test("release shell steps use a workflow-wide fail-closed bash contract", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const permissions = release.indexOf("\npermissions:\n");
  const defaults = release.indexOf("\ndefaults:\n");
  const concurrency = release.indexOf("\nconcurrency:\n");
  assert.ok(permissions >= 0 && defaults > permissions && concurrency > defaults,
    "release shell defaults must be a workflow-level policy before jobs run");

  const defaultShell = release.slice(defaults, concurrency);
  assert.match(defaultShell, /^defaults:\n {2}run:\n {4}shell: bash -euo pipefail \{0\}$/mu,
    "every release shell step must fail on command, unset-variable, and pipeline errors");
});

test("release execution is serialized and an in-flight write-capable release is never cancelled", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const defaults = release.indexOf("\ndefaults:\n");
  const concurrency = release.indexOf("\nconcurrency:\n");
  const jobs = release.indexOf("\njobs:\n");
  assert.ok(defaults >= 0 && concurrency > defaults && jobs > concurrency,
    "release concurrency policy must be declared before any jobs");

  const policy = release.slice(concurrency, jobs);
  assert.match(policy, /^concurrency:\n {2}group: trigger-release\n {2}cancel-in-progress: false$/mu,
    "release publication must use one stable queue and never cancel a running write-capable release");
});

test("every release job has an explicit bounded runtime", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const jobsStart = release.indexOf("\njobs:\n");
  assert.notEqual(jobsStart, -1, "release workflow must declare jobs");
  const jobsSection = release.slice(jobsStart + "\njobs:\n".length);
  const jobs = new Map([...jobsSection.matchAll(/^ {2}([a-z][\w-]*):\n([\s\S]*?)(?=^ {2}[a-z][\w-]*:\n|(?![\s\S]))/gmu)]
    .map(([, name, body]) => [name, body]));

  assert.deepEqual([...jobs.keys()], ["smoke-test", "release", "build-binaries", "build-standalone-server", "publish-cli", "publish-release-notes", "publish-server-image"]);
  for (const [name, body] of jobs) {
    const timeout = body.match(/^ {4}timeout-minutes:\s*(\d+)\s*$/mu);
    assert.ok(timeout, `${name} must define an explicit job timeout`);
    assert.ok(Number(timeout[1]) > 0 && Number(timeout[1]) <= 60,
      `${name} timeout must be a finite release-safety bound of no more than 60 minutes`);
  }
});

test("spec-progress push uses a step-scoped token instead of checkout credentials", () => {
  const workflow = giteaWorkflows.get("spec-progress.yml");
  assert.ok(workflow, ".gitea/workflows/spec-progress.yml must exist");
  assert.match(workflow, /persist-credentials:\s*false/u);
  assert.match(workflow, /GITHUB_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/u);
  assert.doesNotMatch(workflow, /persist-credentials:\s*true/u);

  // Every git call that talks to the remote goes through authed_git, which
  // carries the step-scoped header; none falls back to checkout credentials.
  assert.match(workflow,
    /^\s+authed_git\(\) \{\n\s+GIT_TERMINAL_PROMPT=0 git -c "http\.extraHeader=AUTHORIZATION: basic \$\{AUTH\}" "\$@"\n\s+\}$/mu);
  const scriptLines = workflow.split("\n").map((line) => line.trim()).filter((line) => !line.startsWith("#"));
  const remoteCalls = scriptLines.filter((line) => /git\b.*\b(?:push|fetch|pull|ls-remote|clone)\b/u.test(line));
  assert.deepEqual(remoteCalls, [
    "if authed_git push origin HEAD:main; then",
    "authed_git fetch origin main",
  ], "every push and fetch must use authed_git and nothing else may reach the remote");

  // A rejected push refetches main, rebuilds the widget on it, and retries a bounded number of times.
  assert.match(workflow,
    /for attempt in 1 2 3 4 5; do\n[\s\S]*?if authed_git push origin HEAD:main; then\n\s+exit 0\n\s+fi\n[\s\S]*?authed_git fetch origin main\n\s+git reset --hard FETCH_HEAD\n\s+node scripts\/generate-spec-progress\.mjs --update-readme\n\s+done\n[\s\S]*?exit 1/u);
});

// Every write scope a pull-request CI job may hold, by job. Anything else
// stays on the workflow's read-only token.
const reviewedGiteaCiWrites = new Map([
  // Pushes the content-addressed E2E image the shards pull.
  ["e2e-image", ["packages"]],
  // Pushes the bot image build cache (1dafe8920, docs/operations/ci-performance.md).
  ["bot-mcp-runtime", ["packages"]],
  // Posts the UI review as one pull-request comment (ADR-0157, ADR-0174).
  ["ui-review", ["pull-requests", "issues"]],
]);

test("ordinary Gitea CI retains a read-only token except for reviewed per-job escalations", () => {
  const giteaCi = giteaWorkflows.get("ci.yml");
  assert.ok(giteaCi, ".gitea/workflows/ci.yml must exist");
  assert.match(giteaCi, /^permissions:\n {2}contents: read$/mu);
  const jobsStart = giteaCi.indexOf("\njobs:\n");
  assert.notEqual(jobsStart, -1, "Gitea CI must declare jobs");
  assert.doesNotMatch(giteaCi.slice(0, jobsStart), /: write\s*$/mu, "the workflow-level token must stay read-only");
  const jobsSection = giteaCi.slice(jobsStart + "\njobs:\n".length);
  const jobs = new Map([...jobsSection.matchAll(/^ {2}([a-z][\w-]*):\n([\s\S]*?)(?=^ {2}[a-z][\w-]*:\n|(?![\s\S]))/gmu)]
    .map(([, name, body]) => [name, body]));
  assert.ok(jobs.size > 0, "Gitea CI jobs must be scanned");
  for (const job of reviewedGiteaCiWrites.keys()) {
    assert.ok(jobs.has(job), `reviewed escalation names a job that no longer exists: ${job}`);
  }
  for (const [name, body] of jobs) {
    const permissions = body.match(/^ {4}permissions:\n((?: {6}.*\n?)*)/mu);
    const writes = permissions
      ? [...permissions[1].matchAll(/^ {6}([a-z-]+):\s*write\s*$/gmu)].map((match) => match[1])
      : [];
    assert.deepEqual(writes, reviewedGiteaCiWrites.get(name) ?? [],
      `${name} may hold only its reviewed write scopes`);
    if (permissions) {
      assert.match(permissions[1], /^ {6}contents: read\s*$/mu, `${name} must keep a read-only contents token`);
    }
    // No write scope may appear anywhere else in the job, such as a step.
    const outside = permissions ? body.replace(permissions[0], "") : body;
    assert.doesNotMatch(outside, /^\s+[a-z-]+:\s*write\s*$/mu, `${name} must not grant write elsewhere`);
    assert.doesNotMatch(body, /permissions:\s*write-all/u, `${name} must not grant write-all`);
  }
});

test("release write permission is isolated to jobs that mutate release state", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  assert.match(release, /^permissions:\n(?: {2}#.*\n)* {2}contents: read$/mu,
    "release workflow must default to a read-only token");

  const jobsStart = release.indexOf("\njobs:\n");
  assert.notEqual(jobsStart, -1, "release workflow must declare jobs");
  const jobsSection = release.slice(jobsStart + "\njobs:\n".length);
  const jobs = new Map([...jobsSection.matchAll(/^ {2}([a-z][\w-]*):\n([\s\S]*?)(?=^ {2}[a-z][\w-]*:\n|(?![\s\S]))/gmu)]
    .map(([, name, body]) => [name, body]));
  assert.deepEqual([...jobs.keys()], ["smoke-test", "release", "build-binaries", "build-standalone-server", "publish-cli", "publish-release-notes", "publish-server-image"]);

  assert.doesNotMatch(jobs.get("smoke-test"), /^ {4}permissions:/mu,
    "smoke-test must inherit the read-only workflow token");
  // npm trusted publishing needs an OIDC token, never release write access.
  assert.match(jobs.get("publish-cli"), /^ {4}permissions:\n {6}contents: read\n(?: {6}#.*\n)* {6}id-token: write$/mu,
    "publish-cli must hold a read-only contents token beside its OIDC token");
  // Dispatching the image workflow needs to raise a workflow event and nothing
  // else: it must not be able to touch the release it follows.
  assert.match(jobs.get("publish-server-image"), /^ {4}permissions:\n {6}contents: read\n(?: {6}#.*\n)* {6}actions: write$/mu,
    "publish-server-image must hold a read-only contents token beside its dispatch permission");
  for (const name of ["release", "build-binaries", "build-standalone-server", "publish-release-notes"]) {
    assert.match(jobs.get(name), /^ {4}permissions:\n {6}contents: write$/mu,
      `${name} must explicitly declare the narrowly scoped release-write token`);
  }
});

test("standalone server release artifact is built from the immutable tag and verified before publication", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const jobStart = release.indexOf("  build-standalone-server:\n");
  const notesStart = release.indexOf("  publish-release-notes:\n");
  assert.ok(jobStart >= 0 && notesStart > jobStart,
    "release workflow must contain a standalone server build job before release notes");
  const job = release.slice(jobStart, notesStart);
  assert.match(job, /ref: \$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "standalone package must be built from the release tag rather than an advancing branch");
  assert.match(job, /test "\$\(git rev-parse HEAD\)" = "\$EXPECTED_COMMIT"/u,
    "standalone package job must verify the checked-out immutable source commit");
  assert.match(job, /sh scripts\/run-in-linux-floor\.sh --output "\$OUTPUT" -- sh scripts\/build-linux-standalone-archive\.sh "\$TARGET" tag "\$EXPECTED_COMMIT" /u,
    "standalone job must assemble the self-contained release archive in the GNU/Linux floor image");
  assert.match(linuxArchiveBuild, /node scripts\/build-standalone-server-artifact\.mjs/u,
    "the shared archive script must assemble the self-contained release archive");
  assert.match(job, /node scripts\/sync-package-version\.mjs "\$VERSION"/u,
    "standalone package manifest version must use the tested release-tag synchronizer");
  assert.match(job, /node scripts\/probe-standalone-server-archive\.mjs/u,
    "the extracted archive must pass manifest, architecture, and entrypoint inspection");
  assert.match(linuxArchiveBuild, /--revision "\$revision"/u,
    "the archive manifest must record the immutable release commit");
  assert.match(job, /\.version\)' "\$RUNNER_TEMP\/standalone-probe\.json"\)" = "\$VERSION"/u,
    "the probed archive version must match the release tag before publication");
  assert.match(job, /release-checksum\.mjs write "\$ARCHIVE" "\$ARCHIVE\.sha256"/u,
    "standalone package checksum must be written by the regular-file verifier");
  assert.match(job, /release-checksum\.mjs verify "\$ARCHIVE" "\$ARCHIVE\.sha256"/u,
    "standalone package checksum must be verified before upload");
  assert.match(job, /release\/\*\/terminay-server-\*-\$\{\{ matrix\.target \}\}\.tar\.gz/u,
    "workflow-artifact upload must include only this architecture's version-derived archive");
  assert.match(job, /stable-release-draft\.sh upload "\$ARCHIVE" "\$ARCHIVE\.sha256" "\$ARCHIVE\.sig"/u,
    "standalone package, checksum, and detached signature must be uploaded together through the draft guard");

  const notesJob = release.slice(notesStart);
  assert.match(notesJob, /needs: \[release, build-binaries, build-standalone-server\]/u,
    "release notes must wait for the standalone artifact publication");
  for (const architecture of ["x64", "arm64"]) {
    assert.ok(notesJob.includes(`terminay-server-\${VERSION}-linux-${architecture}.tar.gz`),
      `release-note verification must include the exact linux-${architecture} archive`);
    assert.ok(notesJob.includes(`terminay-server-\${VERSION}-linux-${architecture}.tar.gz.sha256`),
      `release-note verification must include the linux-${architecture} checksum sidecar`);
  }
});

test("standalone server archive is signed and re-verified at every release handoff", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const jobStart = release.indexOf("  build-standalone-server:\n");
  const notesStart = release.indexOf("  publish-release-notes:\n");
  const job = release.slice(jobStart, notesStart);
  const checksum = job.indexOf("- name: Write and verify standalone server checksum");
  const signing = job.indexOf("- name: Sign and verify exact standalone server archive");
  const workflowUpload = job.indexOf("- name: Upload standalone server workflow artifact");
  const releaseUpload = job.indexOf("- name: Attach checksummed standalone server to GitHub release");
  assert.ok(checksum >= 0 && signing > checksum && workflowUpload > signing && releaseUpload > workflowUpload,
    "standalone archive must be signed after checksumming and before either upload handoff");

  const signingStep = job.slice(signing, workflowUpload);
  assert.match(signingStep, /TERMINAY_RELEASE_SIGNING_PRIVATE_KEY_B64: \$\{\{ secrets\.TERMINAY_RELEASE_SIGNING_PRIVATE_KEY_B64 \}\}/u,
    "the private signing key must be scoped to the signing step only");
  assert.match(signingStep, /TERMINAY_RELEASE_SIGNING_PUBLIC_KEY_B64: \$\{\{ vars\.TERMINAY_RELEASE_SIGNING_PUBLIC_KEY_B64 \}\}/u,
    "the paired public key must be configured explicitly");
  assert.match(signingStep, /release-signature\.mjs sign "\$ARCHIVE" "\$ARCHIVE\.sig"/u,
    "the exact archive must receive a detached signature");
  assert.match(signingStep, /release-signature\.mjs verify "\$ARCHIVE" "\$ARCHIVE\.sig"/u,
    "the signature must self-verify before upload");
  assert.match(job.slice(workflowUpload, releaseUpload), /terminay-server-\*-\$\{\{ matrix\.target \}\}\.tar\.gz\.sig/u,
    "the workflow artifact handoff must retain the detached signature");
  const uploadStep = job.slice(releaseUpload);
  assert.match(uploadStep, /test ! -L "\$ARCHIVE"/u,
    "the final standalone upload must reject a symlinked archive");
  assert.match(uploadStep, /test ! -L "\$ARCHIVE\.sha256"/u,
    "the final standalone upload must reject a symlinked checksum sidecar");
  assert.match(uploadStep, /test ! -L "\$ARCHIVE\.sig"/u,
    "the final standalone upload must reject a symlinked detached signature");
  assert.match(uploadStep, /release-signature\.mjs verify "\$ARCHIVE" "\$ARCHIVE\.sig"/u,
    "the release upload must re-verify the detached signature");
  assert.match(uploadStep, /stable-release-draft\.sh upload "\$ARCHIVE" "\$ARCHIVE\.sha256" "\$ARCHIVE\.sig"/u,
    "the immutable GitHub Release handoff must include the signature");

  const notes = release.slice(notesStart);
  const notesCheckout = notes.indexOf("- name: Check out release verification code");
  const notesSource = notes.indexOf("- name: Verify immutable release source before publication");
  const notesDownload = notes.indexOf("- name: Download release notes artifact");
  assert.ok(notesCheckout >= 0 && notesSource > notesCheckout && notesDownload > notesSource,
    "final publication must check out and verify immutable source before downloading release evidence");
  const notesCheckoutStep = notes.slice(notesCheckout, notesSource);
  assert.match(notesCheckoutStep, /ref: \$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "signature verification code must come from the exact release tag");
  assert.match(notesCheckoutStep, /persist-credentials: false/u,
    "verification checkout must not persist a write-capable token");
  const notesSourceStep = notes.slice(notesSource, notesDownload);
  assert.match(notesSourceStep, /EXPECTED_COMMIT: \$\{\{ needs\.release\.outputs\.source_commit \}\}/u,
    "final publication must bind verification code to the captured release source");
  assert.match(notesSourceStep, /git rev-parse "\$TAG\^\{commit\}"/u,
    "final publication must resolve the immutable tag target");
  assert.match(notesSourceStep, /git rev-parse HEAD/u,
    "final publication must verify its checked-out source");
  for (const architecture of ["x64", "arm64"]) {
    assert.ok(notes.includes(`terminay-server-\${VERSION}-linux-${architecture}.tar.gz.sig`),
      `release-note publication must require the published linux-${architecture} signature`);
    assert.match(notes, new RegExp(`release-signature\\.mjs verify[\\s\\\\]+"\\$ASSET_DIR/terminay-server-\\$\\{VERSION\\}-linux-${architecture}\\.tar\\.gz"[\\s\\\\]+"\\$ASSET_DIR/terminay-server-\\$\\{VERSION\\}-linux-${architecture}\\.tar\\.gz\\.sig"`, "u"),
      `release-note publication must verify the downloaded linux-${architecture} signature`);
  }
});

test("release notes accept exactly the verified release asset set", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const verification = release.indexOf("- name: Verify immutable Desktop release assets before notes");
  const checksums = release.indexOf("- name: Verify attached Desktop asset checksums before notes");
  assert.ok(verification >= 0 && checksums > verification,
    "release notes must verify the immutable asset set before downloading checksums");

  const step = release.slice(verification, checksums);
  assert.match(step, /ASSET_NAMES="\$\(gh release view "\$TAG" --repo "\$GH_REPO" --json assets --jq '\s+\.assets\[\]\.[^']+' \| LC_ALL=C sort\)"/u,
    "the release asset list must be read from the selected immutable release and sorted bytewise");
  assert.ok(step.includes('.assets[].name | select(. != "latest-mac.yml" and . != "latest-linux.yml" and . != "latest.yml")'),
    "only the three stable metadata names can be present from a previous attempt");
  assert.match(step, /EXPECTED_ASSET_NAMES="\$\(cat <<EOF[\s\S]*Terminay-Linux-\$\{VERSION\}\.AppImage[\s\S]*terminay-server-\$\{VERSION\}-linux-x64\.tar\.gz\.sig[\s\S]*EOF\n\s*\)"/u,
    "the expected Desktop, checksum, standalone archive, and signature names must be explicit");
  const expected = step.slice(step.indexOf("<<EOF\n"), step.indexOf("\n          EOF\n")).split("\n").slice(1).map((line) => line.trim().replace(/\$\{VERSION\}/u, "X"));
  assert.deepEqual(expected, [
    "Terminay-Linux-X.AppImage",
    "Terminay-Linux-X.AppImage.sha256",
    "Terminay-Mac-X-Installer.dmg",
    "Terminay-Mac-X-Installer.dmg.sha256",
    "Terminay-Mac-X.zip",
    "Terminay-Mac-X.zip.blockmap",
    "Terminay-Mac-X.zip.blockmap.sha256",
    "Terminay-Mac-X.zip.sha256",
    "Terminay-Windows-X-Setup.exe",
    "Terminay-Windows-X-Setup.exe.blockmap",
    "Terminay-Windows-X-Setup.exe.blockmap.sha256",
    "Terminay-Windows-X-Setup.exe.sha256",
    "terminay-server-X-linux-arm64.tar.gz",
    "terminay-server-X-linux-arm64.tar.gz.sha256",
    "terminay-server-X-linux-arm64.tar.gz.sig",
    "terminay-server-X-linux-x64.tar.gz",
    "terminay-server-X-linux-x64.tar.gz.sha256",
    "terminay-server-X-linux-x64.tar.gz.sig",
  ], "the pre-notes asset set is exactly the payloads and sidecars, in bytewise order, and no update metadata");
  assert.match(step, /test "\$ASSET_NAMES" = "\$EXPECTED_ASSET_NAMES"/u,
    "release notes must reject stale or substituted extra attachments rather than checking only for required names");
  assert.doesNotMatch(step, /grep -Fx -- "\$expected"/u,
    "membership-only asset checks leave unexpected release attachments trusted");
});

test("AI release-notes credentials are scoped only to the steps that require them", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const releaseJob = release.slice(release.indexOf("  release:\n"), release.indexOf("  build-binaries:\n"));
  assert.doesNotMatch(releaseJob, /^ {4}env:\n {6}OPENROUTER_API_KEY:/mu,
    "the whole release job must not inherit the AI provider credential");

  const credentialProbe = release.indexOf("- name: Detect AI release-notes credential");
  const generator = release.indexOf("- name: Generate AI release notes");
  const fallback = release.indexOf("- name: Use fallback release notes");
  assert.ok(credentialProbe >= 0, "release must probe AI credential availability in a dedicated step");
  assert.ok(generator > credentialProbe, "AI note generation must run after its credential probe");
  assert.ok(fallback > generator, "the credential-free fallback must remain after generation");

  const probeStep = release.slice(credentialProbe, generator);
  const generatorStep = release.slice(generator, fallback);
  const fallbackStep = release.slice(fallback, release.indexOf("- name: Upload release notes artifact"));
  assert.match(probeStep, /id: release_notes_credential/u,
    "the credential probe must expose only an availability output");
  assert.match(probeStep, /OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}/u,
    "the credential probe needs the key only to determine availability");
  assert.match(generatorStep, /OPENROUTER_API_KEY: \$\{\{ secrets\.OPENROUTER_API_KEY \}\}/u,
    "the generator step must receive the key explicitly");
  assert.match(generatorStep, /steps\.release_notes_credential\.outputs\.available == 'true'/u,
    "generation must depend on the non-secret availability output");
  assert.doesNotMatch(fallbackStep, /OPENROUTER_API_KEY/u,
    "the fallback must not receive an unused AI provider credential");
  assert.match(generatorStep, /continue-on-error: true/u,
    "optional AI notes must not block verified release artifacts");
  assert.match(fallbackStep, /steps\.generate_release_notes\.outcome != 'success'/u,
    "failed AI notes must select the credential-free fallback");
});

test("release workflow verifies every checksum sidecar before either upload path", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const writeChecksums = release.indexOf("- name: Write release asset checksums");
  const verifyChecksums = release.indexOf("- name: Verify release asset checksums before upload");
  const uploadArtifact = release.indexOf("- name: Upload workflow artifact");
  const uploadRelease = release.indexOf("- name: Attach checksummed binaries to GitHub release");

  assert.ok(writeChecksums >= 0, "release workflow must write SHA-256 sidecars");
  assert.ok(verifyChecksums > writeChecksums,
    "checksum verification must happen after sidecar generation");
  assert.ok(uploadArtifact > verifyChecksums,
    "workflow artifact upload must happen after checksum verification");
  assert.ok(uploadRelease > verifyChecksums,
    "GitHub Release upload must happen after checksum verification");

  const verificationStep = release.slice(verifyChecksums, uploadArtifact);
  assert.match(verificationStep, /test -f "\$file\.sha256"/u,
    "checksum verification must require every sidecar");
  assert.match(verificationStep, /test ! -L "\$file"/u,
    "checksum verification must reject a symlinked Desktop payload");
  assert.match(verificationStep, /test ! -L "\$file\.sha256"/u,
    "checksum verification must reject a symlinked checksum sidecar");
  assert.match(verificationStep, /release-checksum\.mjs verify "\$file" "\$file\.sha256"/u,
    "checksum verification must validate each release asset against its sidecar");
});

test("Desktop release upload rejects symlinked payloads or sidecars and re-verifies bytes", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const writeChecksums = release.indexOf("- name: Write release asset checksums");
  const verifyChecksums = release.indexOf("- name: Verify release asset checksums before upload");
  const upload = release.indexOf("- name: Attach checksummed binaries to GitHub release");
  assert.ok(writeChecksums >= 0 && verifyChecksums > writeChecksums && upload > verifyChecksums,
    "Desktop checksum creation, verification, and upload must remain ordered");

  const writeStep = release.slice(writeChecksums, verifyChecksums);
  assert.match(writeStep, /test ! -e "\$file\.sha256"/u,
    "sidecar creation must refuse a pre-existing path rather than overwrite it");
  assert.match(writeStep, /test ! -L "\$file\.sha256"/u,
    "sidecar creation must explicitly reject a dangling symlink");

  const uploadStep = release.slice(upload, release.indexOf("  build-standalone-server:\n"));
  assert.match(uploadStep, /test ! -L "\$file"/u,
    "Desktop publication must reject a symlinked payload at the final handoff");
  assert.match(uploadStep, /test ! -L "\$file\.sha256"/u,
    "Desktop publication must reject a symlinked sidecar at the final handoff");
  assert.match(uploadStep, /release-checksum\.mjs verify "\$file" "\$file\.sha256"/u,
    "Desktop publication must re-verify bytes after the workflow-artifact handoff");
});

test("published release checksum sidecars are portable and are verified from their payload directory", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const desktopWrite = release.indexOf("- name: Write release asset checksums");
  const desktopVerify = release.indexOf("- name: Verify release asset checksums before upload");
  const standaloneWrite = release.indexOf("- name: Write and verify standalone server checksum");
  const standaloneUpload = release.indexOf("- name: Upload standalone server workflow artifact");
  assert.ok(desktopWrite >= 0 && desktopVerify > desktopWrite,
    "Desktop checksum creation and verification steps must exist in order");
  assert.ok(standaloneWrite >= 0 && standaloneUpload > standaloneWrite,
    "standalone checksum creation must precede artifact upload");

  const desktopWriteStep = release.slice(desktopWrite, desktopVerify);
  const desktopVerifyStep = release.slice(desktopVerify, release.indexOf("- name: Upload workflow artifact", desktopVerify));
  const standaloneStep = release.slice(standaloneWrite, standaloneUpload);
  assert.match(desktopWriteStep, /release-checksum\.mjs write "\$file" "\$file\.sha256"/u,
    "Desktop checksum sidecars must be written by the basename-bound writer");
  assert.doesNotMatch(desktopWriteStep, /shasum -a 256 "\$[A-Za-z_]+" > "\$[A-Za-z_]+\.sha256"/u,
    "Desktop sidecars must not retain a runner-local release path");
  assert.match(standaloneStep, /release-checksum\.mjs write "\$ARCHIVE" "\$ARCHIVE\.sha256"/u,
    "standalone checksum sidecars must be written by the basename-bound verifier");
  assert.match(standaloneStep, /release-checksum\.mjs verify "\$ARCHIVE" "\$ARCHIVE\.sha256"/u,
    "standalone checksum sidecars must be verified by the regular-file verifier");
  assert.match(desktopVerifyStep, /release-checksum\.mjs verify "\$file" "\$file\.sha256"/u,
    "Desktop checksum verification must check the sidecar against the payload's basename");
});

test("release workflow artifacts explicitly exclude hidden files", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const uploadSteps = [...release.matchAll(
    /^ {6}- name: (?:Upload release notes artifact|Upload workflow artifact|Upload update metadata workflow artifact|Upload standalone server workflow artifact)\n([\s\S]*?)(?=^ {6}- name:|^ {6}#|^ {2}[a-z][\w-]*:|$(?![\s\S]))/gmu,
  )];
  assert.equal(uploadSteps.length, 4,
    "release workflow must retain exactly the reviewed workflow-artifact uploads");

  for (const [, step] of uploadSteps) {
    assert.match(step, /^ {10}include-hidden-files:\s*false\s*$/mu,
      "release workflow artifacts must explicitly exclude hidden files");
  }
});

test("macOS release DMGs are verified for signing, team identity, Gatekeeper, and notarization before checksums", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const build = release.indexOf("- name: Build packaged app");
  const selection = release.indexOf("- name: Verify exact release asset selection");
  const verification = release.indexOf("- name: Verify macOS signed and notarized release DMG");
  const writeChecksums = release.indexOf("- name: Write release asset checksums");

  assert.ok(build >= 0, "release workflow must build the packaged app");
  assert.ok(selection > build,
    "the deterministic release candidate must be selected before macOS verification");
  assert.ok(verification > build,
    "macOS release verification must happen after packaging");
  assert.ok(writeChecksums > verification,
    "macOS release verification must finish before the artifact is checksummed");

  const verificationStep = release.slice(verification, writeChecksums);
  assert.match(verificationStep, /if: matrix\.os == 'macos-latest'/u,
    "the verification must be scoped to the macOS release lane");
  assert.match(verificationStep, /TAG: \$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "macOS verification must derive its candidate from the release-created tag");
  assert.match(verificationStep, /DMG="release\/\$VERSION\/Terminay-Mac-\$VERSION-Installer\.dmg"/u,
    "macOS verification must inspect the deterministic selected DMG path");
  assert.match(verificationStep, /APPLE_ID: \$\{\{ vars\.APPLE_ID \}\}/u,
    "final-DMG notarization must receive the configured Apple account only in its verification step");
  assert.match(verificationStep, /APPLE_APP_SPECIFIC_PASSWORD: \$\{\{ secrets\.APPLE_APP_SPECIFIC_PASSWORD \}\}/u,
    "final-DMG notarization must receive its app-specific password only in its verification step");
  assert.match(verificationStep, /xcrun notarytool submit "\$DMG"[\s\S]*--wait/u,
    "the exact final DMG must be submitted to Apple and awaited before publication");
  assert.match(verificationStep, /xcrun stapler staple "\$DMG"/u,
    "the accepted final DMG must receive its notarization ticket");
  assert.doesNotMatch(verificationStep, /find release -type f -name '\*\.dmg'/u,
    "macOS verification must not inspect whichever DMG happens to be discovered first");
  assert.match(verificationStep, /hdiutil attach "\$DMG" -nobrowse -readonly/u,
    "the uploaded DMG itself must be mounted read-only for inspection");
  assert.match(verificationStep, /APP_BUNDLE_COUNT="\$\(find "\$MOUNT_POINT" -type d -name 'Terminay\.app' -print \| wc -l/u,
    "the mounted candidate must contain exactly one Terminay app bundle");
  assert.match(verificationStep, /test "\$APP_BUNDLE_COUNT" = 1/u,
    "an ambiguous or missing mounted app bundle must fail before signing checks");
  assert.match(verificationStep, /test ! -L "\$APP_BUNDLE"/u,
    "the signed application must not be a mounted-DMG symlink");
  assert.match(verificationStep, /APP_EXECUTABLE="\$APP_BUNDLE\/Contents\/MacOS\/Terminay"/u,
    "the expected executable must be selected from the mounted app bundle");
  assert.match(verificationStep, /test -f "\$APP_EXECUTABLE"/u,
    "the mounted app must contain the expected executable");
  assert.match(verificationStep, /test ! -L "\$APP_EXECUTABLE"/u,
    "the executable checked by signing tools must not be a symlink");
  assert.match(verificationStep, /codesign --verify --deep --strict --verbose=2 "\$APP_BUNDLE"/u,
    "the embedded app signature must be verified strictly");
  assert.match(verificationStep, /grep -F "TeamIdentifier=\$APPLE_TEAM_ID"/u,
    "the embedded app must match the configured Apple signing team");
  assert.match(verificationStep, /spctl --assess --type execute --verbose=4 "\$APP_BUNDLE"/u,
    "Gatekeeper must assess the embedded app");
  assert.match(verificationStep, /xcrun stapler validate "\$DMG"/u,
    "the upload candidate DMG must carry a valid notarization staple");
  assert.match(verificationStep, /stage-macos-app-from-dmg\.sh "\$DMG"/u,
    "the signed app must be copied off the read-only DMG before it is booted");
  assert.match(verificationStep, /TERMINAY_PACKAGED_APP="\$STAGED_APP"/u,
    "startup smoke must boot the writable staged copy, not the mounted installer");
  assert.doesNotMatch(verificationStep, /TERMINAY_PACKAGED_APP="\$APP_BUNDLE"/u,
    "startup smoke must not launch Chromium from the read-only DMG");
});

test("macOS packaging proves microphone capability and a non-empty user disclosure before release verification", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const build = release.indexOf("- name: Build packaged app");
  const entitlement = release.indexOf("- name: Verify macOS microphone entitlement");
  const dmgVerification = release.indexOf("- name: Verify macOS signed and notarized release DMG");
  const writeChecksums = release.indexOf("- name: Write release asset checksums");
  assert.ok(build >= 0 && entitlement > build,
    "microphone capability verification must inspect the packaged app after it is built");
  assert.ok(dmgVerification > entitlement,
    "the app capability must be verified before the DMG release candidate is accepted");
  assert.ok(writeChecksums > dmgVerification,
    "capability and DMG verification must finish before the artifact is checksummed");

  const entitlementStep = release.slice(entitlement, dmgVerification);
  assert.match(entitlementStep, /if: matrix\.os == 'macos-latest'/u,
    "microphone verification must run only for the macOS package lane");
  assert.match(entitlementStep, /codesign -d --entitlements :- "\$APP_BUNDLE"/u,
    "the entitlement must be read from the packaged application, not source metadata");
  assert.match(entitlementStep, /Print :com\.apple\.security\.device\.audio-input/u,
    "the packaged app must explicitly carry the microphone entitlement");
  assert.match(entitlementStep, /grep -q true/u,
    "the microphone entitlement must be enabled");
  assert.match(entitlementStep, /Print :NSMicrophoneUsageDescription/u,
    "the packaged app must provide a platform microphone usage disclosure");
  assert.match(entitlementStep, /test -n "\$\(printf '%s' "\$MICROPHONE_USAGE_DESCRIPTION" \| tr -d '\[:space:\]'\)"/u,
    "the microphone usage disclosure must not be empty or whitespace");
});

test("binary packaging selects exactly the release-tagged Desktop assets before checksumming", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const matrixStart = release.indexOf("      matrix:\n");
  const matrix = release.slice(matrixStart, release.indexOf("\n    steps:\n", matrixStart));
  assert.match(matrix, /asset_templates: Terminay-Mac-%VERSION%-Installer\.dmg Terminay-Mac-%VERSION%\.zip Terminay-Mac-%VERSION%\.zip\.blockmap\n/u,
    "the macOS lane must declare its installer, update zip, and zip blockmap names");
  assert.match(matrix, /asset_templates: Terminay-Linux-%VERSION%\.AppImage\n/u,
    "the Linux lane must declare its deterministic release asset name; the AppImage carries its blockmap inside");
  assert.match(matrix, /update_metadata: latest-mac\.yml\n/u);
  assert.match(matrix, /update_metadata: latest-linux\.yml\n/u);

  const verification = release.indexOf("- name: Verify exact release asset selection");
  const nextStep = release.indexOf("- name: Verify macOS microphone entitlement");
  const checksums = release.indexOf("- name: Write release asset checksums");
  assert.ok(verification >= 0, "binary packaging must verify its exact release asset selection");
  assert.ok(nextStep > verification && checksums > nextStep,
    "exact asset selection must finish before checksumming makes bytes publishable");

  const selectionStep = release.slice(verification, nextStep);
  assert.match(selectionStep, /TAG: \$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "asset selection must derive the expected artifact from the release-created tag");
  assert.match(selectionStep, /\[\[ "\$TAG" =~ \^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$/u,
    "asset selection must reject a malformed release tag before using it in a path");
  assert.match(selectionStep, /for ASSET_TEMPLATE in \$ASSET_TEMPLATES; do/u);
  assert.match(selectionStep, /EXPECTED_FILE="release\/\$VERSION\/\$EXPECTED_ASSET"/u,
    "asset selection must require the deterministic release output path");
  assert.match(selectionStep, /test -f "\$EXPECTED_FILE"/u,
    "the expected release artifact must exist");
  assert.match(selectionStep, /test ! -L "\$EXPECTED_FILE"/u,
    "the deterministic desktop artifact must not be a symlink");
  assert.match(selectionStep, /find release \\\( -type d \\\( -name '\*\.app' -o -name '\*-unpacked' \\\) -prune \\\) -o -type f/u,
    "asset selection must enumerate publishable desktop artifacts rather than trusting an upload glob");
  for (const extension of ["dmg", "zip", "blockmap", "AppImage"]) {
    assert.match(selectionStep, new RegExp(`-name '\\*\\.${extension}'`, "u"),
      `asset selection must include every ${extension} candidate`);
  }
  assert.match(selectionStep, /test "\$CANDIDATE_COUNT" = "\$EXPECTED_COUNT"/u,
    "a stale extra desktop artifact must fail packaging");
  assert.match(selectionStep, /test "\$ACTUAL_FILES" = "\$EXPECTED_FILES"/u,
    "the selected artifacts must be exactly the tag-derived candidates");
  assert.match(selectionStep, /test "\$ACTUAL_METADATA" = "\$METADATA_FILE"/u,
    "exactly one update-metadata file, for the stable channel, must be produced");
  assert.match(selectionStep, /test ! -L "\$METADATA_FILE"/u);
});

test("update metadata is verified after the DMG is stapled and never attached by the build job", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");
  const job = release.slice(release.indexOf("  build-binaries:\n"), release.indexOf("  build-standalone-server:\n"));

  const staple = job.indexOf("- name: Verify macOS signed and notarized release DMG");
  const zip = job.indexOf("- name: Verify macOS signed and notarized update zip");
  const metadata = job.indexOf("- name: Verify generated update metadata");
  const checksums = job.indexOf("- name: Write release asset checksums");
  const metadataArtifact = job.indexOf("- name: Upload update metadata workflow artifact");
  const attach = job.indexOf("- name: Attach checksummed binaries to GitHub release");
  assert.ok(staple >= 0 && zip > staple && metadata > zip && checksums > metadata,
    "the zip and the metadata must be verified after the DMG is rewritten by stapling and before checksums");
  assert.ok(metadataArtifact > checksums && attach > metadataArtifact);

  const metadataStep = job.slice(metadata, checksums);
  assert.match(metadataStep, /node scripts\/verify-update-metadata\.mjs/u);
  assert.match(metadataStep, /--version "\$VERSION"/u);
  assert.match(metadataStep, /--expect-file "\$\{UPDATE_PAYLOAD\/\/%VERSION%\/\$VERSION\}"/u,
    "the metadata must reference exactly the lane's update payload");

  const artifactStep = job.slice(metadataArtifact, attach);
  assert.match(artifactStep, /name: update-metadata-\$\{\{ matrix\.label \}\}/u);
  assert.match(artifactStep, /path: \$\{\{ steps\.asset_selection\.outputs\.metadata \}\}/u);

  // The metadata leaves this job only as a workflow artifact.
  const attachStep = job.slice(attach);
  assert.match(attachStep, /for file in \$ASSET_FILES; do/u);
  assert.match(attachStep, /stable-release-draft\.sh upload "\$file" "\$file\.sha256"/u);
  assert.doesNotMatch(attachStep, /\.yml|metadata/u,
    "the build job must never attach update metadata to the release");
  assert.equal((job.match(/stable-release-draft\.sh upload/gu) ?? []).length, 1,
    "the payload attach step is the build job's only release upload");
});

test("the macOS update zip carries the same signed, notarized, stapled app as the DMG", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");
  const start = release.indexOf("- name: Verify macOS signed and notarized update zip");
  const step = release.slice(start, release.indexOf("- name:", start + 1));
  assert.match(step, /if: matrix\.os == 'macos-latest'/u);
  assert.match(step, /ZIP="release\/\$VERSION\/Terminay-Mac-\$VERSION\.zip"/u);
  assert.match(step, /test ! -L "\$ZIP"/u);
  assert.match(step, /test ! -e "\$EXTRACTED"/u, "the zip must be extracted into a fresh directory");
  assert.match(step, /ditto -x -k "\$ZIP" "\$EXTRACTED"/u);
  assert.match(step, /test "\$APP_BUNDLE_COUNT" = 1/u);
  assert.match(step, /test ! -L "\$APP_BUNDLE"/u);
  assert.match(step, /test ! -L "\$APP_EXECUTABLE"/u);
  assert.match(step, /codesign --verify --deep --strict --verbose=2 "\$APP_BUNDLE"/u);
  assert.match(step, /grep -F "TeamIdentifier=\$APPLE_TEAM_ID"/u);
  assert.match(step, /spctl --assess --type execute --verbose=4 "\$APP_BUNDLE"/u);
  assert.match(step, /xcrun stapler validate "\$APP_BUNDLE"/u);
});

test("stable update metadata is verified against published bytes and attached only after the release notes", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");
  const job = release.slice(release.indexOf("  publish-release-notes:\n"));

  const download = job.indexOf("- name: Download update metadata artifacts");
  const checksums = job.indexOf("- name: Verify attached Desktop asset checksums before notes");
  const verify = job.indexOf("- name: Verify update metadata against attached assets before notes");
  const edit = job.indexOf("- name: Update GitHub release notes");
  const attach = job.indexOf("- name: Attach update metadata after the release notes");
  const published = job.indexOf("- name: Verify the attached update metadata");
  assert.ok(download >= 0 && checksums > download && verify > checksums && edit > verify,
    "the metadata must be checked against the downloaded release bytes before the notes");
  assert.ok(attach > edit, "update metadata must be attached only after the notes edit succeeds");
  const promote = job.indexOf("- name: Publish verified stable release as latest");
  assert.ok(published > attach && promote > published);
  assert.match(job, /needs: \[release, build-binaries, build-standalone-server\]/u);
  assert.match(job.slice(checksums, verify), /node scripts\/check-embedded-release-key\.mjs/u);
  assert.match(job.slice(edit, attach), /stable-release-draft\.sh notes RELEASE\.md/u);
  assert.match(job.slice(promote), /stable-release-draft\.sh publish/u);
  assert.match(job.slice(job.indexOf("  publish-server-image:\n")), /needs: \[release, publish-release-notes\]/u);

  assert.match(job.slice(download, checksums), /pattern: update-metadata-\*/u);
  assert.match(job.slice(checksums, verify), /"Terminay-Mac-\$\{VERSION\}\.zip" \\/u);
  assert.match(job.slice(checksums, verify), /"\$ASSET_DIR\/Terminay-Mac-\$\{VERSION\}\.zip\.blockmap"; do|"\$ASSET_DIR\/Terminay-Mac-\$\{VERSION\}\.zip\.blockmap" \\/u);

  const verifyStep = job.slice(verify, edit);
  assert.match(verifyStep, /\$METADATA_DIR\/latest-linux\.yml \$METADATA_DIR\/latest-mac\.yml \$METADATA_DIR\/latest\.yml /u,
    "exactly the three stable metadata files may arrive from the build jobs");
  assert.match(verifyStep, /--metadata "\$METADATA_DIR\/latest-mac\.yml"[\s\S]*--expect-file "Terminay-Mac-\$\{VERSION\}\.zip"[\s\S]*--release-assets "\$RUNNER_TEMP\/release-asset-names"/u);
  assert.match(verifyStep, /--metadata "\$METADATA_DIR\/latest-linux\.yml"[\s\S]*--expect-file "Terminay-Linux-\$\{VERSION\}\.AppImage"[\s\S]*--release-assets "\$RUNNER_TEMP\/release-asset-names"/u);
  assert.match(verifyStep, /--metadata "\$METADATA_DIR\/latest\.yml"[\s\S]*--expect-file "Terminay-Windows-\$\{VERSION\}-Setup\.exe"[\s\S]*--release-assets "\$RUNNER_TEMP\/release-asset-names"/u);
  assert.equal((verifyStep.match(/--version "\$VERSION"/gu) ?? []).length, 3);

  // Nothing but the metadata is uploaded here, and nothing before the edit.
  assert.equal((job.match(/stable-release-draft\.sh upload/gu) ?? []).length, 1);
  const attachStep = job.slice(attach, published);
  assert.match(attachStep, /stable-release-draft\.sh upload "\$METADATA_DIR\/latest-mac\.yml" "\$METADATA_DIR\/latest-linux\.yml" "\$METADATA_DIR\/latest\.yml"/u);
  assert.match(attachStep, /test ! -L "\$METADATA_DIR\/\$metadata"/u);
  const readback = job.slice(published, promote);
  assert.match(readback, /--json assets --jq '\.assets\[\]\.name' \| LC_ALL=C sort/u);
  assert.match(readback, /test "\$ATTACHED" = "\$EXPECTED"/u);
  assert.match(readback, /cmp "\$ATTACHED_METADATA\/\$metadata" "\$METADATA_DIR\/\$metadata"/u);
});

test("stable release reruns use guarded mutations and replace same-run workflow artifacts", () => {
  const release = workflows.get("trigger-release.yml");
  const steps = release.split(/\n {6}- name: /u);
  assert.doesNotMatch(release, /gh release (upload|edit)/u,
    "public releases must never be mutated by a command that bypasses the draft guard");
  const mutations = steps.filter((step) => /stable-release-draft\.sh (upload|notes|publish)/u.test(step));
  assert.equal(mutations.length, 5);
  for (const step of mutations) {
    assert.match(step, /EXPECTED_COMMIT: \$\{\{ needs\.release\.outputs\.source_commit \}\}/u);
  }
  const artifactSteps = steps.filter((step) => step.includes("uses: actions/upload-artifact@"));
  assert.ok(artifactSteps.length > 0);
  for (const step of artifactSteps) {
    assert.match(step, /overwrite: true/u, step.split("\n")[0]);
  }
});

test("binary packaging checks out the immutable release tag before syncing or building", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const buildStart = release.indexOf("  build-binaries:\n");
  const publishStart = release.indexOf("  publish-release-notes:\n");
  assert.ok(buildStart >= 0, "release workflow must declare its binary build job");
  assert.ok(publishStart > buildStart, "release-note publication must follow binary packaging");

  const buildJob = release.slice(buildStart, publishStart);
  const checkout = buildJob.indexOf("- name: Check out code");
  const syncVersion = buildJob.indexOf("- name: Sync package version to release tag");
  const packageBuild = buildJob.indexOf("- name: Build packaged app");
  assert.ok(checkout >= 0, "binary job must check out a source revision");
  assert.ok(syncVersion > checkout, "package metadata must be synced after the immutable checkout");
  assert.ok(packageBuild > syncVersion, "packaging must run after version metadata is synced");

  const checkoutStep = buildJob.slice(checkout, syncVersion);
  assert.match(checkoutStep, /ref:\s*\$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "binary packaging must use the exact tag created by the release job, not a mutable branch ref");
  assert.match(checkoutStep, /persist-credentials:\s*false/u,
    "tag checkout must remain credential-free");
});

test("binary packaging fails closed if the checked-out tag no longer resolves to the release source commit", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const releaseStart = release.indexOf("  release:\n");
  const binariesStart = release.indexOf("  build-binaries:\n");
  const publishStart = release.indexOf("  publish-release-notes:\n");
  assert.ok(releaseStart >= 0 && binariesStart > releaseStart,
    "release and binary packaging jobs must exist in order");
  assert.ok(publishStart > binariesStart,
    "binary packaging job must precede release-note publication");

  const releaseJob = release.slice(releaseStart, binariesStart);
  assert.match(releaseJob, /source_commit:\s*\$\{\{ steps\.release_source\.outputs\.commit \}\}/u,
    "release must expose its exact source commit to downstream packaging jobs");
  const sourceStart = releaseJob.indexOf("- name: Record immutable release source");
  const prepareStart = releaseJob.indexOf("- name: Prepare stable release draft");
  assert.ok(sourceStart >= 0 && prepareStart > sourceStart);
  const sourceStep = releaseJob.slice(sourceStart, prepareStart);
  assert.match(sourceStep, /id:\s*release_source/u,
    "release source recording must have a stable output id");
  assert.match(sourceStep, /git rev-parse HEAD/u,
    "release source recording must resolve the actual tagged commit");

  const buildJob = release.slice(binariesStart, publishStart);
  const verification = buildJob.indexOf("- name: Verify immutable release tag source");
  const install = buildJob.indexOf("- name: Install dependencies");
  const sync = buildJob.indexOf("- name: Sync package version to release tag");
  assert.ok(verification >= 0 && install > verification && sync > verification,
    "tag/source verification must finish before dependencies or version/build mutation");

  const verificationStep = buildJob.slice(verification, install);
  assert.match(verificationStep, /TAG: \$\{\{ needs\.release\.outputs\.tag \}\}/u,
    "verification must use the release-created tag");
  assert.match(verificationStep, /EXPECTED_COMMIT: \$\{\{ needs\.release\.outputs\.source_commit \}\}/u,
    "verification must use the release job's captured source commit");
  assert.match(verificationStep, /git rev-parse "\$TAG\^\{commit\}"/u,
    "verification must resolve the tag target commit");
  assert.match(verificationStep, /git rev-parse HEAD/u,
    "verification must resolve the checked-out commit");
  assert.match(verificationStep, /test "\$TAG_COMMIT" = "\$EXPECTED_COMMIT"/u,
    "a moved tag must fail before packaging");
  assert.match(verificationStep, /test "\$CHECKED_OUT_COMMIT" = "\$EXPECTED_COMMIT"/u,
    "an incorrect checkout must fail before packaging");
});

test("release creation passes through only a canonical tag verified against the captured source", () => {
  const release = workflows.get("trigger-release.yml");
  const job = release.slice(release.indexOf("  release:\n"), release.indexOf("  build-binaries:\n"));
  const source = job.indexOf("- name: Record immutable release source");
  const prepare = job.indexOf("- name: Prepare stable release draft");
  const verify = job.indexOf("- name: Verify selected stable release tag");
  assert.ok(source >= 0 && prepare > source && verify > prepare);
  const step = job.slice(verify, job.indexOf("- name: Detect AI release-notes credential"));
  const prepareStep = job.slice(prepare, verify);
  assert.match(prepareStep, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/u);
  assert.match(prepareStep, /run: node scripts\/create-release\.mjs/u);
  assert.match(step, /EXPECTED_COMMIT: \$\{\{ steps\.release_source\.outputs\.commit \}\}/u);
  assert.match(step, /TAG: \$\{\{ steps\.prepare_release\.outputs\.tag \}\}/u);
  assert.match(step, /NO_RELEASE: \$\{\{ steps\.prepare_release\.outputs\.no_release \}\}/u);
  assert.match(step, /if \[ "\$NO_RELEASE" = true \]; then\s+test -z "\$TAG"\s+echo "no_release=true"/u);
  assert.match(step, /test "\$NO_RELEASE" = false/u);
  assert.ok(step.includes(String.raw`[[ "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]`));
  assert.match(step, /test "\$\(git rev-parse "\$TAG\^\{commit\}"\)" = "\$EXPECTED_COMMIT"/u);
  assert.match(step, /bash scripts\/stable-release-draft\.sh check/u);
});

test("release notes are not published until every immutable Desktop asset and checksum is attached", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const publishStart = release.indexOf("  publish-release-notes:\n");
  assert.ok(publishStart >= 0, "release workflow must publish release notes in a dedicated job");
  const publishJob = release.slice(publishStart);
  const download = publishJob.indexOf("- name: Download release notes artifact");
  const verify = publishJob.indexOf("- name: Verify immutable Desktop release assets before notes");
  const append = publishJob.indexOf("- name: Append release asset summary");
  const edit = publishJob.indexOf("- name: Update GitHub release notes");

  assert.ok(download >= 0 && verify > download,
    "release assets must be checked after notes are downloaded");
  assert.ok(append > verify && edit > append,
    "asset verification must complete before release notes are assembled or published");

  const verificationStep = publishJob.slice(verify, append);
  assert.match(verificationStep, /gh release view "\$TAG" --repo "\$GH_REPO" --json assets --jq '\s+\.assets\[\]\.name/u,
    "verification must inspect the actual GitHub Release asset list");
  assert.match(verificationStep, /Terminay-Mac-\$\{VERSION\}-Installer\.dmg/u,
    "verification must require the deterministic macOS artifact");
  assert.match(verificationStep, /Terminay-Mac-\$\{VERSION\}-Installer\.dmg\.sha256/u,
    "verification must require the macOS checksum sidecar");
  assert.match(verificationStep, /Terminay-Linux-\$\{VERSION\}\.AppImage/u,
    "verification must require the deterministic Linux artifact");
  assert.match(verificationStep, /Terminay-Linux-\$\{VERSION\}\.AppImage\.sha256/u,
    "verification must require the Linux checksum sidecar");
  assert.match(verificationStep, /test "\$ASSET_NAMES" = "\$EXPECTED_ASSET_NAMES"/u,
    "the release attachment list must exactly equal the reviewed set, rather than allowing extra assets beside required names");
});

test("standalone archive is probed against its own manifest before checksumming", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const verifyStart = release.indexOf("- name: Probe the extracted standalone server archive");
  const checksumStart = release.indexOf("- name: Write and verify standalone server checksum");
  assert.ok(verifyStart >= 0 && checksumStart > verifyStart,
    "standalone payload verification must precede checksumming");
  const verification = release.slice(verifyStart, checksumStart);
  // The archive carries its own Node runtime, native addon, and dependency
  // closure, so the probe executes the launcher it ships rather than a
  // workspace entrypoint whose dependencies are still unresolved.
  assert.match(verification, /node scripts\/probe-standalone-server-archive\.mjs/u,
    "the extracted archive must be verified by the archive probe");
  assert.match(verification, /--target "\$TARGET"/u,
    "the probe must be bound to this leg's declared target");
  assert.match(verification, /--revision "\$EXPECTED_COMMIT"/u,
    "the probed manifest must name the immutable release commit");
  assert.match(verification, /= "\$VERSION"/u,
    "the probed archive version must equal the release tag version");
  assert.doesNotMatch(verification, /apps\/terminay-server\/dist\/cli\.js/u,
    "the release must not execute an unpackaged workspace entrypoint");
});

test("release notes verify downloaded GitHub Release bytes against their published checksum sidecars", () => {
  const release = workflows.get("trigger-release.yml");
  assert.ok(release, "trigger-release.yml must exist");

  const assetNameVerification = release.indexOf("- name: Verify immutable Desktop release assets before notes");
  const checksumVerification = release.indexOf("- name: Verify attached Desktop asset checksums before notes");
  const summary = release.indexOf("- name: Append release asset summary");
  const notes = release.indexOf("- name: Update GitHub release notes");
  assert.ok(assetNameVerification >= 0, "release notes must first verify expected asset names");
  assert.ok(checksumVerification > assetNameVerification,
    "published-byte verification must follow the release asset-name verification");
  assert.ok(summary > checksumVerification,
    "download links must not be appended before published bytes verify");
  assert.ok(notes > checksumVerification,
    "GitHub Release notes must not publish before published bytes verify");

  const verification = release.slice(checksumVerification, summary);
  assert.match(verification, /gh release download "\$TAG" --repo "\$GH_REPO" --dir "\$ASSET_DIR" --pattern "\$expected"/u,
    "the exact published assets and sidecars must be downloaded from GitHub Release");
  assert.match(verification, /test -f "\$ASSET_DIR\/\$expected"/u,
    "every expected downloaded asset must exist before checksumming");
  assert.match(verification, /Terminay-Mac-\$\{VERSION\}-Installer\.dmg\.sha256/u,
    "the macOS checksum sidecar must be downloaded");
  assert.match(verification, /Terminay-Linux-\$\{VERSION\}\.AppImage\.sha256/u,
    "the Linux checksum sidecar must be downloaded");
  assert.match(verification, /cd "\$ASSET_DIR"[\s\S]*shasum -a 256 -c "\$\(basename "\$asset"\)\.sha256"/u,
    "downloaded assets must verify beside their portable published sidecars");
});
