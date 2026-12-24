import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [giteaCi, serverImage, triggerRelease, decision, packageJson, packagedBuiltIns] = await Promise.all([
  read(".gitea/workflows/ci.yml"),
  read(".github/workflows/server-image.yml"),
  read(".github/workflows/trigger-release.yml"),
  read("openspec/adr/0010-provider-portable-parallel-pull-request-ci.md"),
  read("package.json"),
  read("scripts/run-packaged-built-in-extension-runtime-linux.sh"),
]);

function job(workflow, name) {
  const header = `  ${name}:\n`;
  const start = workflow.indexOf(header);
  assert.notEqual(start, -1, `CI must declare ${name}`);
  const remainder = workflow.slice(start + header.length);
  const next = remainder.search(/^ {2}[a-z][a-z0-9-]+:\n/mu);
  return next === -1 ? workflow.slice(start) : workflow.slice(start, start + header.length + next);
}

test("Gitea is the only provider that runs verification CI", async () => {
  const { readdir } = await import("node:fs/promises");
  const githubWorkflows = (await readdir(new URL("../.github/workflows/", import.meta.url))).sort();
  assert.deepEqual(githubWorkflows, ["canary.yml", "main-prerelease.yml", "nightly.yml", "server-image.yml", "trigger-release.yml", "verify-hosted-app.yml"],
    "GitHub mirrors the repository and runs only release workflows and the live site check; verification runs on Gitea");
  // It watches app.terminay.com from outside our own hosting. It says nothing
  // about a change to this repository, so it only runs on a schedule.
  const hostedApp = await read(".github/workflows/verify-hosted-app.yml");
  assert.doesNotMatch(hostedApp, /npm |node --test|^ {2}(?:push|pull_request):/mu);
  assert.match(hostedApp, /^permissions:\n {2}contents: read$/mu);
  // The rolling prerelease publishes the same signed archives a tag does. It
  // must stay a publication path: nothing here may become a second, weaker
  // verification lane beside Gitea's.
  const mainPrerelease = await read(".github/workflows/main-prerelease.yml");
  assert.doesNotMatch(mainPrerelease, /npm run test:ci|npm run test:workspaces|npm run smoke\b/u);
  assert.match(mainPrerelease, /release-signature\.mjs sign/u);
  // Its callers only schedule it: neither runs a check of its own.
  for (const caller of [".github/workflows/canary.yml", ".github/workflows/nightly.yml"]) {
    const text = await read(caller);
    assert.doesNotMatch(text, /npm run test|npm run smoke\b|node --test/u, caller);
    assert.match(text, /uses: \.\/\.github\/workflows\/main-prerelease\.yml/u, caller);
  }
  assert.deepEqual(
    [...giteaCi.slice(giteaCi.indexOf("jobs:\n")).matchAll(/^ {2}([a-z][a-z0-9-]+):$/gmu)].map((match) => match[1]),
    ["changes", "spec-checks", "openspec-all", "width-caps", "e2e-image", "e2e-test", "bot-mcp-runtime", "mcp-cli-compatibility", "linux-artifacts", "linux-appimage", "container-image-smoke", "packaged-macos-smoke", "build-and-test", "application-build", "workspace-tests", "packaged-linux-built-in-lifecycle", "linux-glibc-floor", "standalone-systemd-restart", "desktop-setup-systemd", "script-tests", "script-tests-built", "script-tests-browser", "script-tests-bots-1", "script-tests-bots-2", "real-webrtc", "ui-review", "critical-path"],
  );
  // The official image is built and paired with on every pull request, by the
  // same client code Desktop ships, before a release can publish it.
  const smoke = job(giteaCi, "container-image-smoke");
  assert.match(smoke, /^ {4}needs: changes$/mu);
  assert.match(smoke, /docker build[\s\S]*--file \.\/Dockerfile/u);
  assert.match(smoke, /build --target smoke-client --output "type=local,dest=\$RUNNER_TEMP\/terminay-image-smoke-client"/u);
  assert.match(smoke, /node scripts\/container-image-smoke\.mjs[\s\S]*--client "\$RUNNER_TEMP\/terminay-image-smoke-client\/client\.mjs"/u);
  assert.doesNotMatch(smoke, /npm ci|install-ci-dependencies|npx turbo|terminay-ci-npm-cache/u);
  const botMcp = job(giteaCi, "bot-mcp-runtime");
  assert.match(botMcp, /run: npm run test:bots:mcp-real/u);
  // Its only condition is the docs-only gate (ADR-0171): it runs on every
  // change that touches code, and is never allowed to fail.
  assert.deepEqual([...botMcp.matchAll(/^ {4}if: .*$/gmu)].map((match) => match[0].trim()),
    ["if: needs.changes.outputs.code == 'true'"],
    "bot ownership coverage is conditional only on the change touching code");
  assert.doesNotMatch(botMcp, /continue-on-error/u, "bot ownership coverage must not be allowed to fail");
  // Every case runs: a job that named cases with --only could drop the control.
  assert.doesNotMatch(job(giteaCi, "container-image-smoke"), /--only/u);
  assert.match(job(giteaCi, "container-image-smoke"), /prune-ci-docker-images\.sh/u);
  assert.doesNotMatch(job(giteaCi, "container-image-smoke"), /docker push/u);
  // Docker Hub rate-limits the Gitea runners: every job that builds an image
  // logs in to the internal registry and takes Docker Hub images from its mirror.
  assert.match(giteaCi, /^env:\n {2}TERMINAY_DOCKER_HUB_MIRROR: git\.i\.wylde\.net\/docker$/mu);
  for (const name of ["linux-glibc-floor", "container-image-smoke", "bot-mcp-runtime", "mcp-cli-compatibility", "e2e-image"]) {
    assert.match(job(giteaCi, name), /docker login git\.i\.wylde\.net --username "\$GITHUB_ACTOR" --password-stdin/u, name);
    assert.doesNotMatch(job(giteaCi, name), /docker login (?!git\.i\.wylde\.net)/u, name);
  }
  for (const name of ["container-image-smoke", "e2e-image"])
    assert.match(job(giteaCi, name), /docker build \\\n(?:[ \t]+--[a-z]+(?: \S+)? \\\n)*?[ \t]+\$\(sh scripts\/docker-hub-build-args\.sh\) \\/u, name);
  // Real-peer tests skip wherever the selected runtime is not staged, which is
  // everywhere but this job; it must keep staging it and running them.
  assert.match(job(giteaCi, "real-webrtc"), /npm run test:real-webrtc:prebuilt/u);
  assert.match(JSON.parse(packageJson).scripts["test:real-webrtc:prebuilt"], /^node scripts\/stage-selected-secure-werift-runtime\.mjs --reuse-validated && node --test --test-force-exit --test-timeout=120000 /u);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /^ {4}runs-on: macos$/mu);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /packaged-macos-pr-smoke\.sh/u);
  assert.doesNotMatch(job(giteaCi, "packaged-macos-smoke"), /codesign --verify/u);
  assert.doesNotMatch(job(giteaCi, "packaged-macos-smoke"), /setup-node/u);
  assert.doesNotMatch(job(giteaCi, "packaged-macos-smoke"), /unavailable macOS runner|Gitea has no macOS runners/u);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /Require the native supported macOS arm64 architecture/u);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /test "\$\(node -p 'process\.arch'\)" = arm64/u);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /test "\$\(uname -m\)" = arm64/u);
  assert.match(job(giteaCi, "packaged-macos-smoke"), /test:packaged-built-in-extension-runtime/u);
  const giteaPackagedLinux = job(giteaCi, "packaged-linux-built-in-lifecycle");
  assert.match(giteaPackagedLinux, /^ {4}runs-on: ubuntu-latest$/mu);
  assert.match(giteaPackagedLinux, /Require the native supported Linux x64 architecture/u);
  assert.match(giteaPackagedLinux, /test "\$\(node -p 'process\.arch'\)" = x64/u);
  assert.match(giteaPackagedLinux, /test "\$\(uname -m\)" = x86_64/u);
  assert.match(giteaPackagedLinux, /sh scripts\/install-ci-dependencies\.sh/u);
  assert.match(giteaPackagedLinux, /test:packaged-built-in-extension-runtime:linux -- linux-x64/u);
  // Both x64 Linux artifacts are built in the floor image the release lanes
  // use, checked against the glibc floor, and run on a clean floor host
  // before a change can merge (ADR-0077).
  const giteaGlibcFloor = job(giteaCi, "linux-glibc-floor");
  assert.match(giteaGlibcFloor, /^ {4}runs-on: ubuntu-latest$/mu);
  assert.match(giteaGlibcFloor, /test "\$\(docker info --format '\{\{\.Architecture\}\}'\)" = x86_64/u);
  const producer = job(giteaCi, "linux-artifacts");
  assert.match(producer, /standalone-prebuilt-application\.mjs build linux-x64[^\n]*\n\s+sh scripts\/build-linux-standalone-archive\.sh --prebuilt/u);
  assert.match(job(giteaCi, "linux-appimage"), /standalone-prebuilt-application\.mjs build linux-x64.*&& npx electron-builder --linux AppImage --x64 --publish never/u);
  assert.match(producer, /build-linux-standalone-archive\.sh --prebuilt --compression-level 1 linux-x64 main/u);
  assert.match(giteaGlibcFloor, /node scripts\/linux-glibc-floor\.mjs check --target linux-x64 \\\n\s+release\/0\.0\.0\/Terminay-Linux-0\.0\.0\.AppImage \\\n\s+release\/standalone\/terminay-server-main-linux-x64\.tar\.gz/u);
  assert.match(giteaGlibcFloor, /sh scripts\/probe-linux-glibc-floor\.sh appimage release\/0\.0\.0\/Terminay-Linux-0\.0\.0\.AppImage/u);
  assert.match(giteaGlibcFloor, /sh scripts\/probe-linux-glibc-floor\.sh server-archive release\/standalone\/terminay-server-main-linux-x64\.tar\.gz/u);
  assert.match(giteaGlibcFloor, /prune-ci-docker-images\.sh/u);
  assert.doesNotMatch(giteaGlibcFloor, /npm ci/u, "the floor job installs nothing on the host it does not ship");
  const applicationGraphBuild = packagedBuiltIns.indexOf('npm run build:application-graph')
  const postcompile = packagedBuiltIns.indexOf('npm run build:server-postcompile')
  assert.ok(applicationGraphBuild >= 0 && postcompile > applicationGraphBuild,
    'the standalone arm64 lifecycle must compile workspace dependencies before packing the server')
  assert.match(triggerRelease, /stage-macos-app-from-dmg\.sh/u);
  assert.doesNotMatch(triggerRelease, /TERMINAY_PACKAGED_APP="\$APP_BUNDLE"/u);
  assert.doesNotMatch(giteaCi, /github\.server_url|github-e2e|ea165f8d65b6e75b540449e92b4886f43607fa02|d3f86a106a0bac45b974a628896c90dbdf5c8093/u);
  assert.match(decision, /launchctl managername/u);
  assert.match(decision, /use-mock-keychain/u);
});

// @covers pull-request-ci: Independent verification runs in separate jobs
// @covers pull-request-ci: Script-test jobs are bounded and fail on any failure
// @covers pull-request-ci: npm download cache stays on the runner
test("Gitea CI retains its shared-image fan-out and declared runner bounds", () => {
  assert.match(JSON.parse(packageJson).scripts["test:ci"], /test:release-evidence/u);
  assert.match(triggerRelease, /npm run test:release-evidence/u);
  assert.match(decision, /test:release-evidence/u);
  assert.match(giteaCi, /name: Build, lint, and unit tests/u);
  // The gate's two halves and the workspace suites run beside each other.
  // Between them they run exactly what `npm run test:ci` runs, each part once.
  // `npm run smoke` is its two halves, so CI runs those in separate jobs.
  const { scripts } = JSON.parse(packageJson);
  assert.equal(scripts.smoke, "npm run smoke:units && npm run smoke:build");
  const parts = (command) => command.split(" && ")
    .flatMap((part) => (part === "npm run smoke" ? scripts.smoke.split(" && ") : part)).sort();
  const gate = /^ {8}run: (npm run smoke:units)$/mu.exec(job(giteaCi, "build-and-test"))?.[1] ?? "";
  const build = /^ {8}run: (npm run smoke:build && .*)$/mu.exec(job(giteaCi, "application-build"))?.[1] ?? "";
  const workspaces = /^ {8}run: (npm run test:workspaces)$/mu.exec(job(giteaCi, "workspace-tests"))?.[1] ?? "";
  // Browser script tests run in the E2E image, which already holds Chromium
  // and the built application.
  // Electron tests need a display; xvfb-run supplies one and adds no command.
  const inImage = (name) => /^ {8}run: docker run --rm [^\n]*"\$IMAGE_TAG" -c '(?:xvfb-run --auto-servernum )?(npm run [a-z0-9:-]+)'$/mu.exec(job(giteaCi, name))?.[1] ?? "";
  assert.match(scripts["test:scripts:built"], /^npm run build:workspaces && npm run build:server-postcompile && npm run test:scripts:prebuilt$/u);
  assert.equal(inImage("script-tests-built"), "npm run test:scripts:prebuilt");
  assert.deepEqual(
    parts(`${gate} && ${build} && ${workspaces} && ${inImage("script-tests")} && npm run test:scripts:built && ${inImage("script-tests-browser")} && ${inImage("script-tests-bots-1")} && ${inImage("script-tests-bots-2")}`),
    parts(scripts["test:ci"]),
    "the unit jobs must cover npm run test:ci between them",
  );
  // Each half of the fast gate has a hard limit of its own.
  for (const [name, minutes] of [["build-and-test", 5], ["application-build", 10]]) {
    assert.match(job(giteaCi, name), new RegExp(`^ {4}timeout-minutes: ${minutes}$`, "mu"));
    assert.match(job(giteaCi, name), new RegExp(`TERMINAY_CI_JOB_TIMEOUT_MINUTES: ${minutes}\\b`, "u"));
    assert.doesNotMatch(job(giteaCi, name), /continue-on-error/u);
  }
  // The script-test jobs have a hard limit: five minutes, or ten for those
  // that first pull the E2E image, which alone has taken three minutes on a
  // runner without it.
  for (const [name, minutes] of [["script-tests", 5], ["script-tests-built", 5], ["script-tests-browser", 10], ["script-tests-bots-1", 10], ["script-tests-bots-2", 10]]) {
    assert.match(job(giteaCi, name), new RegExp(`^ {4}timeout-minutes: ${minutes}$`, "mu"));
    assert.match(job(giteaCi, name), new RegExp(`TERMINAY_CI_JOB_TIMEOUT_MINUTES: ${minutes}\\b`, "u"));
    assert.doesNotMatch(job(giteaCi, name), /continue-on-error/u);
  }
  // Each Linux install uses the runner's persistent tool cache. Archiving
  // that cache through setup-node uploaded it again at the end of every job.
  assert.doesNotMatch(giteaCi, /^ {10}cache: npm$/mu);
  // setup-node caches on its own when package.json names a package manager.
  assert.equal(
    (giteaCi.match(/uses: actions\/setup-node@/gu) ?? []).length,
    (giteaCi.match(/^ {10}package-manager-cache: false$/gmu) ?? []).length,
  );
  assert.doesNotMatch(giteaCi, /terminay-ci-npm-cache|npm_config_cache: \/var\/cache\/terminay-npm/u);
  assert.match(job(giteaCi, "e2e-test"), /^ {4}needs: \[changes, e2e-image\]$/mu);
  assert.equal((giteaCi.match(/name: Require amd64 Docker host/g) ?? []).length, 8);
  assert.equal((giteaCi.match(/x86_64\|amd64/g) ?? []).length, 8);
  assert.match(job(giteaCi, "e2e-test"), /^ {4}name: E2E$/mu);
  // A free runner takes the job that has waited longest, then file order: no
  // more jobs may start with the image than there are runners, and the suite
  // comes first of those that wait for it.
  const linuxJobs = jobNames(giteaCi).filter((name) => /runs-on: ubuntu-latest/u.test(job(giteaCi, name)));
  const besideImage = linuxJobs.filter((name) => /^ {4}needs: changes$/mu.test(job(giteaCi, name)) && name !== "spec-checks");
  assert.ok(besideImage.length <= 8, `${besideImage.length} jobs start with the image: ${besideImage.join(", ")}`);
  assert.equal(linuxJobs.find((name) => /^ {4}needs: \[changes, e2e-image\]$/mu.test(job(giteaCi, name))), "e2e-test");
  assert.match(giteaCi, /group: terminay-ci-\$\{\{ github\.ref \}\}/u);
  assert.match(giteaCi, /cancel-in-progress: true/u);

  assert.match(giteaCi, /git\.i\.wylde\.net\/markwylde\/terminay-e2e:\$IMAGE_KEY/u);
  assert.match(giteaCi, /docker manifest inspect "\$IMAGE_TAG"/u);
  assert.match(giteaCi, /docker push "\$IMAGE_TAG"/u);
  assert.match(job(giteaCi, "e2e-test"), /sh scripts\/ensure-ci-e2e-image\.sh "\$IMAGE_TAG" "\$IMAGE_KEY"/u);
  assert.doesNotMatch(giteaCi, /docker save|docker load|terminay-e2e-image-\$\{\{ github\.sha \}\}/u);
});

test("Gitea CI uses its compatible shared-image transport", () => {
  const giteaE2e = job(giteaCi, "e2e-test");
  assert.match(giteaE2e, /uses: actions\/upload-artifact@ff15f0306b3f739f7b6fd43fb5d26cd321bd4de5/u);
  assert.doesNotMatch(giteaCi, /d3f86a106a0bac45b974a628896c90dbdf5c8093|ea165f8d65b6e75b540449e92b4886f43607fa02/u);
  assert.doesNotMatch(giteaE2e, /actions\/download-artifact/u);
  assert.match(giteaE2e, /docker login git\.i\.wylde\.net/u);
  assert.match(giteaE2e, /sh scripts\/ensure-ci-e2e-image\.sh "\$IMAGE_TAG" "\$IMAGE_KEY"/u);
  assert.match(giteaE2e, /TERMINAY_E2E_IMAGE_IS_PRELOADED: "1"/u);
  assert.match(giteaE2e, /TERMINAY_E2E_PLATFORM: linux\/amd64/u);
  assert.match(giteaE2e, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(giteaE2e, /name: playwright-report$/mu);
  assert.match(giteaE2e, /retention-days: 7/u);
});

const WATCHDOG_SHELL = "shell: node scripts/ci-watchdog.mjs bash --noprofile --norc -eo pipefail {0}";

function jobNames(workflow) {
  return [...workflow.slice(workflow.indexOf("jobs:\n")).matchAll(/^ {2}([a-z][a-z0-9-]+):$/gmu)].map((match) => match[1]);
}

function steps(block) {
  return block.split(/\n(?= {6}- name: )/u).slice(1);
}

test("every CI test job explains itself before its timeout", async () => {
  const { leadMs } = await import("./ci-watchdog.mjs");
  const benchmarks = await read(".gitea/workflows/benchmarks.yml");
  const playwrightConfig = await read("playwright.config.ts");
  const watched = [
    ...jobNames(giteaCi).filter((name) => name !== "e2e-image").map((name) => [giteaCi, name]),
    ...jobNames(benchmarks).map((name) => [benchmarks, name]),
  ];
  for (const [workflow, name] of watched) {
    const block = job(workflow, name);
    const timeout = /^ {4}timeout-minutes: (\d+)$/mu.exec(block)?.[1];
    assert.ok(timeout, `${name} declares a timeout`);
    // The watchdog reads the job's budget; it must be the job's own.
    assert.match(block, new RegExp(`^ {6}TERMINAY_CI_JOB_TIMEOUT_MINUTES: ${timeout}$`, "mu"), `${name} tells the watchdog its timeout`);
    const [first, ...rest] = steps(block);
    assert.match(first, /- name: Arm the timeout watchdog\n {8}run: echo "TERMINAY_CI_JOB_STARTED_AT=\$\(date \+%s\)" >> "\$GITHUB_ENV"/u,
      `${name} records when it started before anything else`);
    // Every step that installs, builds, or tests runs under the watchdog.
    for (const step of rest) {
      if (!/npm ci|npm run|node --test|node scripts\/|docker (?:build|pull)|run-e2e-suite/u.test(step)) continue;
      if (/node scripts\/e2e-(?:base-)?image(?:-cache)?-key\.mjs|prune-ci-docker-images/u.test(step)) continue;
      assert.ok(step.includes(`\n        ${WATCHDOG_SHELL}\n`), `${name}: "${step.split("\n")[0].trim()}" runs under the watchdog`);
    }
  }
  assert.ok((giteaCi.match(new RegExp(WATCHDOG_SHELL.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"), "gu")) ?? []).length >= 15);

  // Playwright stops a CI shard itself, reports the tests it interrupted,
  // and writes its artifacts well before the watchdog and the job timeout.
  // A repeated run (the flake hunt) multiplies it; a pull request runs once.
  assert.match(playwrightConfig, /globalTimeout: process\.env\.CI \? suiteMinutes \* 60_000 : 0/u);
  const globalTimeout = /const suiteMinutes = repeatEach > 1 \? 15 \* repeatEach : (\d+)/u.exec(playwrightConfig)?.[1];
  assert.ok(globalTimeout, "CI shards carry a Playwright global timeout");
  const e2eTimeoutMinutes = Number(/^ {4}timeout-minutes: (\d+)$/mu.exec(job(giteaCi, "e2e-test"))[1]);
  const setupAndSalvageMinutes = 2;
  assert.ok(
    Number(globalTimeout) * 60_000 + setupAndSalvageMinutes * 60_000 <= e2eTimeoutMinutes * 60_000 - leadMs(e2eTimeoutMinutes * 60_000),
    "the shard's own budget, its setup, and its artifact copy fit before the watchdog fires",
  );
  const e2eSteps = steps(job(giteaCi, "e2e-test"));
  const upload = e2eSteps.findIndex((step) => step.includes("name: Upload Playwright artifacts"));
  assert.match(e2eSteps[upload], /if: \$\{\{ always\(\) \}\}/u);
  assert.ok(upload > e2eSteps.findIndex((step) => step.includes("name: Run the end-to-end suite")));
  const runner = await read("scripts/run-e2e-container.sh");
  assert.match(runner, /cleanup\(\) \{[\s\S]*?if docker container inspect "\$container" >\/dev\/null 2>&1; then\n {4}copy_artifacts\n {2}fi\n {2}docker rm --force "\$container"/u,
    "a cancelled container run copies its artifacts out before the container is removed");
  assert.match(job(giteaCi, "packaged-macos-smoke"), /- name: Upload packaged smoke diagnostics\n {8}if: \$\{\{ always\(\) \}\}/u);
});

test("benchmarks that measure the machine run apart from every gate", async () => {
  const { readdir } = await import("node:fs/promises");
  const benchmarks = await read(".gitea/workflows/benchmarks.yml");
  const scripts = JSON.parse(packageJson).scripts;
  // Weekly and on demand only: never a pull request or a push.
  const triggers = benchmarks.slice(benchmarks.indexOf("\non:\n") + 5, benchmarks.indexOf("\npermissions:"));
  assert.deepEqual([...triggers.matchAll(/^ {2}([a-z_]+):/gmu)].map((match) => match[1]), ["workflow_dispatch", "schedule"]);
  assert.match(triggers, /- cron: "[^"]+"/u);
  for (const name of jobNames(benchmarks)) {
    assert.match(job(benchmarks, name), /^ {4}continue-on-error: true$/mu, `${name} never fails the workflow`);
  }
  const loadTest = "scripts/task20-secure-werift-multi-peer-load.test.mjs";
  assert.match(scripts["benchmark:webrtc-multi-peer-load"], new RegExp(`TERMINAY_SELECTED_WEBRTC_RUNTIME_ROOT=[^ ]+ node --test(?: --[^ ]+)* ${loadTest.replaceAll(".", "\\.")}$`, "u"));
  assert.match(job(benchmarks, "webrtc-multi-peer-load"), /run: npm run benchmark:webrtc-multi-peer-load/u);
  assert.match(job(benchmarks, "webrtc-multi-peer-load"), /TERMINAY_SELECTED_WEBRTC_RUNTIME_ROOT: \$\{\{ github\.workspace \}\}\/build\/webrtc-runtime/u);

  // No gating path reaches a benchmark: not a gating workflow, and not any
  // npm script those workflows run, followed through every npm run.
  const gating = (await readdir(new URL("../.gitea/workflows/", import.meta.url)))
    .filter((name) => name !== "benchmarks.yml" && /\.ya?ml$/u.test(name));
  const reached = new Set();
  const visit = (text) => {
    for (const [, name] of text.matchAll(/npm run ([\w:.-]+)/gu)) {
      if (reached.has(name) || !scripts[name]) continue;
      reached.add(name);
      visit(scripts[name]);
    }
  };
  const gatingText = [];
  for (const name of gating) {
    const workflow = await read(`.gitea/workflows/${name}`);
    gatingText.push(workflow);
    visit(workflow);
  }
  for (const name of reached) gatingText.push(scripts[name]);
  assert.ok(reached.has("smoke:units") && reached.has("smoke:build") && reached.has("test:real-webrtc:prebuilt"), "the gating scripts are followed");
  for (const text of gatingText) {
    assert.doesNotMatch(text, /task20-secure-werift-multi-peer-load|TERMINAY_SELECTED_WEBRTC_RUNTIME_ROOT|benchmark:/u);
  }
  // Nor does a gating test run pick the file up by a glob.
  for (const text of gatingText) assert.doesNotMatch(text, /node --test[^&\n]*scripts\/\*/u);
});

test("the server image is published only for a release tag or a dispatched nightly or canary, never from a pull request", async () => {
  assert.doesNotMatch(serverImage, /^ {2}pull_request/mu);
  assert.doesNotMatch(serverImage, /^ {4}branches:/mu);
  assert.match(serverImage, /^ {4}tags:/mu);
  // A Nightly or Canary image exists only for a default-branch commit whose prerelease
  // assets published: the prerelease dispatches it last, and the image
  // workflow refuses any other branch, version shape, or foreign commit.
  const mainPrerelease = await read(".github/workflows/main-prerelease.yml");
  assert.match(job(mainPrerelease, "publish-image"), /needs: \[plan, build-desktop, publish\]/u);
  assert.match(job(serverImage, "plan"), /"\$GITHUB_REF" != refs\/heads\/main/u);
  assert.match(job(serverImage, "plan"), /git merge-base --is-ancestor "\$REVISION" "\$GITHUB_SHA"/u);
  assert.match(job(serverImage, "build"), /^ {4}if: \$\{\{ needs\.plan\.outputs\.mode != 'none' \}\}$/mu);
  assert.match(job(serverImage, "publish"), /^ {4}needs: \[plan, build\]$/mu);
  assert.doesNotMatch(triggerRelease, /build-web-image|terminay-web|Dockerfile\.web|web-image-integration/u);
  assert.match(decision, /Native arm64 qualification belongs to the manually triggered release/u);
});

// @covers pull-request-ci: npm download cache stays on the runner
test('Linux dependency installs retain scripts and share only verified tarballs', async () => {
  const names = ['packaged-linux-built-in-lifecycle', 'desktop-setup-systemd', 'build-and-test', 'application-build', 'workspace-tests', 'bot-mcp-runtime'];
  for (const name of names) {
    const body = job(giteaCi, name);
    assert.match(body, /container:\n {6}image: git\.i\.wylde\.net\/docker\/dind:latest/u);
    assert.doesNotMatch(body, /npm_config_cache:|RUNNER_TOOL_CACHE:/u);
    if (name === 'desktop-setup-systemd') {
      assert.match(body, /node scripts\/prepare-systemd-ci\.mjs/u);
      assert.match(await read('scripts/prepare-systemd-ci.mjs'), /\['sh', \['scripts\/install-ci-dependencies\.sh'\]/u);
    } else assert.match(body, /sh scripts\/install-ci-dependencies\.sh/u);
    assert.doesNotMatch(body, /--ignore-scripts|node_modules:/u);
  }
  for (const name of ['build-and-test', 'application-build', 'workspace-tests']) assert.match(job(giteaCi, name), /--tmpfs \/test-tmp:rw,exec,size=2g,mode=1777/u);
});

// @covers pull-request-ci: npm download cache stays on the runner
// @covers pull-request-ci: Transient registry failures do not fail dependency installation
test('Linux installer preserves bounds and lifecycle and verifies each completed install', async (t) => {
  const { copyFile, mkdtemp, mkdir, writeFile, readFile: readText, readdir, rm } = await import('node:fs/promises');
  const { isAbsolute, join, relative, sep } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const { verifiedNodeHeaderPrefix } = await import('./node-build-header-prefix.mjs');
  const expectedHeaders = verifiedNodeHeaderPrefix();
  const root = await mkdtemp(join(tmpdir(), 'terminay-ci-installer-'));
  t.after(() => rm(root, { recursive: true, force: true }));

  const installer = join(root, 'install-ci-dependencies.sh');
  await copyFile(new URL('./install-ci-dependencies.sh', import.meta.url), installer);
  await copyFile(new URL('./node-build-header-prefix.mjs', import.meta.url), join(root, 'node-build-header-prefix.mjs'));

  const mockNpm = String.raw`#!${process.execPath}
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const state = process.env.INSTALLER_TEST_STATE;
if (args[0] === '--version') {
  console.log(existsSync(state) ? readFileSync(state, 'utf8') : process.env.INSTALLER_TEST_VERSION);
  process.exit(0);
}
const log = process.env.INSTALLER_TEST_LOG;
const previous = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
const cache = process.env.npm_config_cache;
appendFileSync(log, JSON.stringify({
  operation: args[0], args, cache, headers: process.env.npm_config_nodedir,
  usedRunnerCache: existsSync(join(cache, 'runner-cache-marker')),
}) + '\n');
if (args[0] === 'install') {
  writeFileSync(state, '12.2.1');
} else if (args[0] === 'ci') {
  const attempt = previous.filter(entry => entry.operation === 'ci').length;
  console.error('npm http cache pkg@https://example.test/pkg.tgz 0ms (cache hit)');
  if (!attempt) console.error('npm http fetch GET 200 https://example.test/pkg.tgz 50ms (cache miss)');
  const result = JSON.parse(process.env.INSTALLER_TEST_NPM_RESULTS)[attempt] ?? 0;
  if (result === 'reset') {
    console.error('npm error code ECONNRESET\nnpm error network aborted');
    process.exit(1);
  }
  process.exit(result);
}
`;

  const mockTimeout = String.raw`#!${process.execPath}
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const [signal, killAfter, limit, command, ...args] = process.argv.slice(2);
appendFileSync(process.env.INSTALLER_TEST_BOUNDS, JSON.stringify({ signal, killAfter, limit, command, args }) + '\n');
const result = spawnSync(command, args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
`;

  const mockVerifier = String.raw`
import { appendFileSync, readFileSync } from 'node:fs';

const log = process.env.INSTALLER_TEST_LOG;
const previous = readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
appendFileSync(log, JSON.stringify({ operation: 'verify', args: process.argv.slice(2) }) + '\n');
const attempt = previous.filter(entry => entry.operation === 'verify').length;
process.exit(JSON.parse(process.env.INSTALLER_TEST_VERIFIER_RESULTS)[attempt] ?? 0);
`;

  await writeFile(join(root, 'npm'), mockNpm, { mode: 0o755 });
  await writeFile(join(root, 'timeout'), mockTimeout, { mode: 0o755 });
  await writeFile(join(root, 'verify-ci-native-dependencies.mjs'), mockVerifier);

  const cases = [
    { name: 'explicit cache overrides the runner default', override: true, operations: ['ci', 'verify'] },
    { name: 'pinned npm and healthy dependencies', operations: ['ci', 'verify'] },
    { name: 'older npm is upgraded', version: '11.0.0', operations: ['install', 'ci', 'verify'] },
    { name: 'npm exit 42 fails without verification or retry', npm: [42], operations: ['ci'], status: 42 },
    { name: 'a network reset retries with the runner cache', npm: ['reset', 0], operations: ['ci', 'ci', 'verify'] },
    { name: 'persistent network failures stop after three attempts', npm: ['reset', 'reset', 'reset'], operations: ['ci', 'ci', 'ci'], status: 1 },
    { name: 'missing native dependencies recover with a disposable cache', verifier: [42, 0], operations: ['ci', 'verify', 'ci', 'verify'], freshCache: true },
    { name: 'persistent missing native dependencies fail', verifier: [42, 42], operations: ['ci', 'verify', 'ci', 'verify'], freshCache: true, status: 42 },
    { name: 'a network reset during repair keeps its private cache', npm: [0, 'reset', 0], verifier: [42, 0], operations: ['ci', 'verify', 'ci', 'ci', 'verify'], freshCache: true },
    { name: 'native repair never starts a fourth npm attempt', npm: ['reset', 'reset', 0], verifier: [42], operations: ['ci', 'ci', 'ci', 'verify'], status: 42 },
    { name: 'an unexpected verifier failure stops immediately', verifier: [1], operations: ['ci', 'verify'], status: 1 },
  ];

  for (const { name, override, version = '12.2.1', npm = [], verifier = [], operations, freshCache, status = 0 } of cases) {
    await t.test(name, async () => {
      const directory = await mkdtemp(join(root, 'attempt-'));
      const log = join(directory, 'commands.log');
      const bounds = join(directory, 'bounds.log');
      const tools = join(directory, 'runner tools');
      const cache = override ? join(directory, 'explicit cache') : join(tools, 'terminay-npm');
      const temporary = join(directory, 'temporary with spaces');
      const marker = join(cache, 'runner-cache-marker');
      await mkdir(cache, { recursive: true });
      await mkdir(temporary);
      await writeFile(marker, 'original runner cache');

      const result = spawnSync('sh', [installer], {
        cwd: directory,
        encoding: 'utf8',
        timeout: 10000,
        env: {
          ...process.env,
          PATH: `${root}:${process.env.PATH}`,
          TMPDIR: temporary,
          RUNNER_TOOL_CACHE: tools,
          npm_config_cache: override ? cache : undefined,
          INSTALLER_TEST_LOG: log,
          INSTALLER_TEST_BOUNDS: bounds,
          INSTALLER_TEST_STATE: join(directory, 'npm-version'),
          INSTALLER_TEST_VERSION: version,
          INSTALLER_TEST_NPM_RESULTS: JSON.stringify(npm),
          INSTALLER_TEST_VERIFIER_RESULTS: JSON.stringify(verifier),
          TERMINAY_INSTALL_RETRY_DELAY: '0',
        },
      });
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      const commands = (await readText(log, 'utf8')).trim().split('\n').map(JSON.parse);
      assert.deepEqual(commands.map(command => command.operation), operations);

      const installs = commands.filter(command => command.operation === 'ci');
      const downloads = [...result.stdout.matchAll(/^npm ci tarball GETs: (\d+)$/gmu)].map(match => Number(match[1]));
      assert.deepEqual(downloads, installs.map((_, index) => index === 0 ? 1 : 0));
      for (const [index, install] of installs.entries()) {
        if (expectedHeaders) assert.equal(install.headers, expectedHeaders);
        for (const flag of ['--include=optional', '--prefer-offline', '--foreground-scripts', '--timing', '--fetch-timeout=30000', '--fetch-retries=3', '--fetch-retry-mintimeout=2000', '--fetch-retry-maxtimeout=10000', '--no-audit']) assert.ok(install.args.includes(flag), flag);
        assert.ok(!install.args.includes('--ignore-scripts'));
        if (freshCache && index > 0) {
          const location = relative(temporary, install.cache);
          assert.ok(location.split(sep).length > 1 && !location.startsWith(`..${sep}`) && !isAbsolute(location));
          assert.equal(install.cache, installs[1].cache);
          assert.equal(install.usedRunnerCache, false);
        } else {
          assert.equal(install.cache, cache);
          assert.equal(install.usedRunnerCache, true);
        }
      }
      assert.equal(await readText(marker, 'utf8'), 'original runner cache');
      assert.deepEqual(await readdir(temporary), [], 'attempt files and the private cache are removed');
      for (const invocation of commands.filter(command => command.operation === 'verify')) assert.deepEqual(invocation.args, []);

      const limits = (await readText(bounds, 'utf8')).trim().split('\n').map(JSON.parse);
      const npmLimits = limits.filter(command => command.command === 'npm');
      assert.deepEqual(npmLimits.map(({ args, limit, signal, killAfter }) => [args[0], limit, signal, killAfter]),
        operations.filter(operation => operation !== 'verify').map(operation => [operation, operation === 'ci' ? '300s' : '120s', '--signal=TERM', '--kill-after=10s']));
    });
  }
});

test('the Linux native tool check reports both missing bundlers before a build starts', async (t) => {
  const { copyFile, mkdtemp, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const root = await mkdtemp(join(tmpdir(), 'terminay-empty-install-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const verifier = join(root, 'verify-ci-native-dependencies.mjs');
  await copyFile(new URL('./verify-ci-native-dependencies.mjs', import.meta.url), verifier);
  const result = spawnSync(process.execPath, ['--no-global-search-paths', verifier], {
    cwd: root, encoding: 'utf8', timeout: 10_000,
  });
  assert.equal(result.status, 42, result.stderr);
  assert.match(result.stderr, /Missing or unusable native dependency @rolldown\/binding-linux-/u);
  assert.match(result.stderr, /Missing or unusable native dependency @esbuild\/linux-/u);
});

test('node-gyp header reuse requires exact runtime major, minor and patch versions', async () => {
  const { verifiedNodeHeaderPrefix } = await import('./node-build-header-prefix.mjs');
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const root = await mkdtemp(join(tmpdir(), 'terminay-local-node-headers-'));
  try {
    await mkdir(join(root, 'bin')); await mkdir(join(root, 'include/node'), { recursive: true });
    const executable = join(root, 'bin/node'); await writeFile(executable, 'runtime');
    assert.equal(verifiedNodeHeaderPrefix({ executable, version: '24.15.0' }), null);
    await writeFile(join(root, 'include/node/node_version.h'), '#define NODE_MAJOR_VERSION 24\n#define NODE_MINOR_VERSION 15\n#define NODE_PATCH_VERSION 0\n');
    assert.equal(verifiedNodeHeaderPrefix({ executable, version: '24.15.0' }), root);
    for (const version of ['22.15.0', '24.14.0', '24.15.1', '24.15.0-custom']) assert.equal(verifiedNodeHeaderPrefix({ executable, version }), null);
    await writeFile(join(root, 'include/node/node_version.h'), '#define NODE_MAJOR_VERSION 24\n#define NODE_MINOR_VERSION 15\n');
    assert.equal(verifiedNodeHeaderPrefix({ executable, version: '24.15.0' }), null);
    const floor = await read('Dockerfile.linux-floor');
    assert.match(floor, /npm_config_nodedir="\$header_prefix" timeout/u);
    assert.doesNotMatch(floor, /^ENV .*npm_config_nodedir/gmu, 'Electron packaging must choose its own headers');
  } finally { await rm(root, { recursive: true, force: true }); }
});

// @covers pull-request-ci: A cold bot image build fits its limits
test('macOS installs have bounded commands and the same registry retry policy', async () => {
  const body = job(giteaCi, 'packaged-macos-smoke');
  assert.match(body, /node scripts\/run-ci-command\.mjs 120000 npm install/u);
  assert.match(body, /node scripts\/run-ci-command\.mjs 300000 npm ci/u);
  for (const flag of ['--fetch-timeout=30000', '--fetch-retries=3', '--fetch-retry-mintimeout=2000', '--fetch-retry-maxtimeout=10000']) {
    assert.equal(body.split(flag).length - 1, 2, flag);
  }
  const bot = job(giteaCi, 'bot-mcp-runtime');
  assert.match(bot, /^ {4}timeout-minutes: 30$/mu);
  assert.match(bot, /TERMINAY_CI_JOB_TIMEOUT_MINUTES: 30/u);
  assert.match(await read('scripts/run-bot-mcp-real-tests.mjs'), /\? 1200000 :/u);
});

test('portable CI deadline propagates failure and terminates a stalled command', async () => {
  const { spawnSync } = await import('node:child_process');
  const runner = new URL('./run-ci-command.mjs', import.meta.url).pathname;
  for (const [limit, script, expected] of [
    ['5000', 'process.exit(42)', 42],
    ['100', 'setInterval(() => {}, 1000)', 124],
  ]) {
    const result = spawnSync(process.execPath, [runner, limit, process.execPath, '-e', script], { encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, expected, result.stderr);
  }
});

// @covers pull-request-ci: Reusable revision-matched verification artifacts
test('Linux floor and systemd gates consume parallel producers directly and verify revision-matched transfers', () => {
  const archive = job(giteaCi, 'linux-artifacts');
  const appimage = job(giteaCi, 'linux-appimage');
  const floor = job(giteaCi, 'linux-glibc-floor');
  const restart = job(giteaCi, 'standalone-systemd-restart');
  const desktop = job(giteaCi, 'desktop-setup-systemd');
  assert.ok(giteaCi.indexOf('\n  linux-artifacts:') < giteaCi.indexOf('\n  packaged-macos-smoke:'), 'the producers are admitted before unrelated consumers');
  assert.ok(giteaCi.indexOf('\n  linux-appimage:') < giteaCi.indexOf('\n  packaged-macos-smoke:'), 'the producers are admitted before unrelated consumers');
  for (const producer of [archive, appimage]) {
    assert.match(producer, /^ {4}needs: changes$/mu, 'a producer waits only for the docs-only decision');
    assert.doesNotMatch(producer, /--output release(?:\s|$)/mu, 'the unpacked Electron staging tree is not transferred');
    assert.match(producer, /scripts\/run-in-linux-floor\.sh/u, 'each artifact is built inside the supported floor');
  }
  // The archive's consumers never wait for electron-builder.
  assert.match(archive, /--output release\/standalone /u);
  assert.doesNotMatch(archive, /npx electron-builder|node scripts\/stage-selected-secure-werift-runtime\.mjs/u);
  assert.match(archive, /npm run build --workspace terminay[\s\S]*standalone-systemd-restart\.mjs --stage-cli build\/systemd-cli/u);
  assert.match(archive, /sha256sum terminay-server-main-linux-x64\.tar\.gz systemd-cli\.tar\.gz > SHA256SUMS/u);
  assert.match(appimage, /--output release\/0\.0\.0\/Terminay-Linux-0\.0\.0\.AppImage /u);
  assert.match(appimage, /sha256sum Terminay-Linux-0\.0\.0\.AppImage > SHA256SUMS/u);
  assert.match(appimage, /appimage-floor-\$\{\{ github.sha \}\}/u);
  assert.match(floor, /^ {4}needs: \[changes, linux-artifacts, linux-appimage\]$/mu);
  assert.match(restart, /^ {4}needs: \[changes, linux-artifacts\]$/mu);
  for (const consumer of [floor, restart]) {
    assert.match(consumer, /standalone-floor-\$\{\{ github.sha \}\}/u);
    assert.match(consumer, /sha256sum --check SHA256SUMS/u);
    assert.doesNotMatch(consumer, /build-linux-standalone-archive\.sh/u, 'a consumer does not rebuild the transferred archive');
  }
  assert.match(floor, /appimage-floor-\$\{\{ github.sha \}\}/u);
  assert.ok(floor.indexOf('Verify both transferred artifacts') < floor.indexOf('Check every ELF file'));
  assert.ok(restart.indexOf('Verify the transferred archive') < restart.indexOf('Restart under systemd'));
  // Desktop setup drives the CLI, not the archive, so it waits for no producer.
  assert.match(desktop, /^ {4}needs: changes$/mu);
  assert.match(desktop, /node scripts\/desktop-setup-systemd\.mjs/u);
  assert.doesNotMatch(restart, /desktop-setup-systemd/u);
});


test('Linux verification uses the shared runner pool', () => {
  for (const name of ['e2e-image', 'linux-artifacts', 'linux-appimage', 'linux-glibc-floor', 'standalone-systemd-restart', 'desktop-setup-systemd', 'e2e-test']) {
    assert.match(job(giteaCi, name), /^ {4}runs-on: ubuntu-latest$/mu);
  }
  assert.doesNotMatch(giteaCi, /TERMINAY_CI_BUILD_RUNNER|terminay-ci-build/);
});
