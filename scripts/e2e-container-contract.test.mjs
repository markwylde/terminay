import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);
const text = (path) => readFile(new URL(path, root), "utf8");

function job(workflow, name) {
  const header = `  ${name}:\n`;
  const start = workflow.indexOf(header);
  assert.notEqual(start, -1, `CI must declare ${name}`);
  const remainder = workflow.slice(start + header.length);
  const next = remainder.search(/^ {2}[a-z][a-z0-9-]+:\n/mu);
  return next === -1 ? workflow.slice(start) : workflow.slice(start, start + header.length + next);
}

test("local Electron E2E defaults to an isolated Linux container", async () => {
  const [agents, dockerfile, e2eDockerfile, dockerignore, packageJson, runner] = await Promise.all([
    text("AGENTS.md"),
    text("Dockerfile.e2e-base"),
    text("Dockerfile.e2e"),
    text(".dockerignore"),
    text("package.json"),
    text("scripts/run-e2e-container.sh"),
  ]);
  const scripts = JSON.parse(packageJson).scripts;

  assert.equal(scripts["test:e2e"], "sh scripts/run-e2e-container.sh");
  assert.equal(scripts["test:e2e:host"], "npm run build:app && playwright test");
  assert.match(agents, /must run Electron end-to-end tests through `npm run test:e2e`/u);
  assert.match(dockerfile, /^ARG DOCKER_HUB=docker\.io\/library\nFROM \$\{DOCKER_HUB\}\/node:24\.15\.0-bookworm-slim$/mu);
  assert.match(dockerfile, /npm install --global npm@12\.2\.1/u);
  assert.match(dockerfile, /COPY --chown=node:node scripts\/ensure-node-pty-helper-mode\.mjs scripts\/ensure-node-pty-helper-mode\.mjs/u);
  assert.match(dockerfile, /USER node\n(?:#[^\n]*\n)*RUN --mount=type=cache,id=terminay-e2e-npm,target=\/home\/node\/\.npm,uid=1000,gid=1000 \\\n\s+header_prefix="\$\(node scripts\/node-build-header-prefix\.mjs\)" \\\n\s+&& test -n "\$header_prefix" \\\n\s+&& npm_config_nodedir="\$header_prefix" npm ci --prefer-offline --no-audit/u);
  assert.match(dockerfile, /^RUN node node_modules\/electron\/install\.js$/mu);
  assert.match(dockerfile, /^RUN npx playwright install --only-shell chromium$/mu);
  assert.match(await text("scripts/support/e2e-container-entrypoint.sh"), /--headed\|--debug\)[\s\S]*npx playwright install --no-shell chromium/u);
  assert.match(dockerfile, /USER root\nRUN npx playwright install-deps chromium/u);
  assert.match(dockerfile, /apt-get install --yes --no-install-recommends libgtk-3-0 libxss1 xauth/u);
  assert.doesNotMatch(dockerignore, /^\.github$/mu, "the script tests read the release workflows");
  const imageKey = await text("scripts/e2e-image-cache-key.mjs");
  assert.doesNotMatch(imageKey, /\(exclude\)\.github|\(exclude\)Dockerfile/u);
  assert.match(dockerignore, /^\*\.tsbuildinfo$/mu);
  assert.match(dockerignore, /^\*\*\/\*\.tsbuildinfo$/mu);
  assert.doesNotMatch(dockerfile, /chown -R node:node \/workspace/u);
  assert.match(dockerfile, /USER node/u);
  // The per-commit image adds only source and build output to the base.
  assert.match(e2eDockerfile, /^ARG E2E_BASE_IMAGE\nFROM \$\{E2E_BASE_IMAGE\}$/mu);
  assert.doesNotMatch(e2eDockerfile, /npm ci|apt-get|playwright install/u);
  assert.doesNotMatch(e2eDockerfile, /chown -R node:node \/workspace/u);
  assert.match(runner, /base_key=\$\(cd "\$repo_dir" && node scripts\/e2e-base-image-key\.mjs\)/u);
  assert.match(runner, /--file "\$repo_dir\/Dockerfile\.e2e-base"/u);
  assert.match(runner, /--build-arg "E2E_BASE_IMAGE=\$base_image"/u);
  assert.match(runner, /TERMINAY_E2E_PLATFORM:-\}/u);
  assert.match(runner, /arm64\|aarch64\) platform=linux\/arm64/u);
  assert.match(runner, /x86_64\|amd64\) platform=linux\/amd64/u);
  assert.match(runner, /--pull/u);
  assert.match(runner, /DOCKER_BUILDKIT=1 build_image/u);
  assert.match(runner, /--secret id=turbo_token,env=TURBO_TOKEN/u);
  assert.match(runner, /--secret id=turbo_signature_key,env=TURBO_REMOTE_CACHE_SIGNATURE_KEY/u);
  assert.match(runner, /preloaded_image=\$\{TERMINAY_E2E_IMAGE_IS_PRELOADED:-\}/u);
  assert.match(runner, /if \[ "\$preloaded_image" = 1 \]; then\n\s+if ! docker image inspect "\$image"/u);
  assert.match(runner, /--shm-size "\$\{TERMINAY_E2E_SHM_SIZE:-2g\}"/u);
  assert.doesNotMatch(runner, /--volume[^\n]*repo_dir/u);
});

test("the E2E image key covers a repository whose file listing is over 1 MiB", async (t) => {
  const { createHash } = await import("node:crypto");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const dir = await mkdtemp(join(tmpdir(), "terminay-e2e-key-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Index entries alone make the listing; the files need not exist.
  const entry = (index) => `100644 ${"a".repeat(40)} 0\t${String(index).padStart(6, "0")}-${"n".repeat(150)}\n`;
  const listing = Array.from({ length: 8_000 }, (_, index) => entry(index)).join("");
  assert.ok(listing.length > 1024 * 1024);
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: dir }).status, 0);
  assert.equal(spawnSync("git", ["update-index", "--index-info"], { cwd: dir, input: listing }).status, 0);

  const script = fileURLToPath(new URL("./e2e-image-cache-key.mjs", import.meta.url));
  const key = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  assert.equal(key.status, 0, key.stderr);
  assert.equal(key.stdout, createHash("sha256").update(listing).digest("hex"));
});

test("a local E2E container is bounded in memory and CPU and is the first out-of-memory choice", async (t) => {
  const { mkdtemp, rm, writeFile, chmod } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "terminay-e2e-limits-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const log = join(dir, "docker.log");
  // Records every docker call and succeeds; nproc reports twelve CPUs.
  await writeFile(join(dir, "docker"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 0\n`);
  await chmod(join(dir, "docker"), 0o755);
  await writeFile(join(dir, "nproc"), "#!/bin/sh\necho 12\n");
  await chmod(join(dir, "nproc"), 0o755);
  const run = async (env, ...args) => {
    const result = spawnSync("sh", [new URL("run-e2e-container.sh", import.meta.url).pathname, ...args], {
      encoding: "utf8",
      timeout: 30_000,
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        TERMINAY_E2E_PLATFORM: "linux/amd64",
        TERMINAY_E2E_IMAGE_IS_PRELOADED: "1",
        TERMINAY_E2E_ARTIFACT_DIR: join(dir, "artifacts"),
        ...env,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    const calls = (await readFile(log, "utf8")).split("\n");
    return calls.filter((line) => line.startsWith("create ")).at(-1);
  };
  const defaults = await run({});
  assert.match(defaults, /--memory 8g --memory-swap 8g --cpus 6 /u);
  assert.match(defaults, /--oom-score-adj 500 /u);
  assert.doesNotMatch(defaults, /--cpu-shares/u);
  const suiteOwner = { CI: "true", TERMINAY_E2E_CI_PARENT_PID: String(process.pid) };
  assert.match(await run(suiteOwner, "--part=suite"), /--cpu-shares 8192 /u);
  assert.doesNotMatch(await run(suiteOwner, "--part=exclusive"), /--cpu-shares/u);
  const chosen = await run({ TERMINAY_E2E_MEMORY: "12g", TERMINAY_E2E_CPUS: "3" });
  assert.match(chosen, /--memory 12g --memory-swap 12g --cpus 3 /u);
  const lifted = await run({ TERMINAY_E2E_MEMORY: "0", TERMINAY_E2E_CPUS: "0" });
  assert.doesNotMatch(lifted, /--memory|--cpus/u);
  const ci = await run({ CI: "true" });
  assert.doesNotMatch(ci, /--memory|--cpus/u);
  assert.match(ci, /--oom-score-adj 500 /u);
  const ciChosen = await run({ CI: "true", TERMINAY_E2E_MEMORY: "12g" });
  assert.match(ciChosen, /--memory 12g --memory-swap 12g /u);
  assert.doesNotMatch(ciChosen, /--cpus/u);
});

test("the CI entrypoint stops when its job heartbeat goes stale", async (t) => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "terminay-e2e-heartbeat-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  await writeFile(join(dir, "sleep"), "#!/bin/sh\nexec /bin/sleep 0.01\n", { mode: 0o755 });
  await writeFile(join(dir, "node"), `#!/bin/sh
if [ -n "$TERMINAY_E2E_CI_HEARTBEAT" ] && [ "$LIVE_HEARTBEAT" != 1 ]; then
  exec /bin/sleep 2 >/dev/null 2>&1
fi
/bin/sleep 0.15
exit 17
`, { mode: 0o755 });
  await writeFile(join(dir, "stat"), `#!/bin/sh
if [ "$LIVE_HEARTBEAT" = 1 ]; then
  echo "$$"
else
  echo last-heartbeat
fi
`, { mode: 0o755 });

  const entrypoint = new URL("support/e2e-container-entrypoint.sh", import.meta.url).pathname;
  const run = (heartbeat, alive = "") => spawnSync("sh", [entrypoint], {
    cwd: dir,
    encoding: "utf8",
    timeout: 4000,
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, TERMINAY_E2E_CI_HEARTBEAT: heartbeat, LIVE_HEARTBEAT: alive },
  });

  const stale = run(join(dir, "heartbeat"));
  assert.equal(stale.signal, "SIGKILL", stale.stderr);
  assert.match(stale.stderr, /without a job heartbeat/u);

  for (const healthy of [run(join(dir, "heartbeat"), "1"), run("")]) {
    assert.equal(healthy.status, 17, healthy.stderr);
    assert.doesNotMatch(healthy.stderr, /heartbeat/u);
  }
});

test("busy torn-off window E2E waits for a non-shell process the container can run", async () => {
  const [dockerfile, spec, main] = await Promise.all([
    text("Dockerfile.e2e-base"),
    text("e2e/project-tabs.spec.ts"),
    text("electron/main.ts"),
  ]);
  assert.match(dockerfile, /apt-get install --yes --no-install-recommends .*python3/u);
  assert.match(
    spec,
    /python3 -c "import time; print\('\$\{foregroundStarted\}', flush=True\); time\.sleep\(30\)"/u,
  );
  assert.doesNotMatch(spec, /sh -c "sleep 2\.1/u);
  assert.match(spec, /waitUntilNativeWindowHasBusyTerminal/u);
  assert.match(
    main,
    /process\.env\.TERMINAY_TEST === '1'[\s\S]{0,280}__terminayTestRunningTerminalCountForWindow/u,
  );
});

// @covers pull-request-ci: One E2E job runs the whole suite
test("Gitea CI runs Electron E2E in one job through the same isolated Docker entrypoint", async () => {
  const workflow = await text(".gitea/workflows/ci.yml");
  assert.match(await text("scripts/install-ci-dependencies.sh"), /npm install --global npm@12\.2\.1/u);

  const e2eJob = job(workflow, "e2e-test");
  assert.doesNotMatch(e2eJob, /matrix/u, "the suite runs in one job");
  assert.match(e2eJob, /TERMINAY_E2E_WORKERS: "8"/u);
  const suite = await text("scripts/run-e2e-suite.sh");
  assert.match(suite, /if \[ -n "\$\{CI:-\}" \]; then\n  export TERMINAY_E2E_CI_PARENT_PID=\$\$/u);
  const runner = await text("scripts/run-e2e-container.sh");
  assert.match(runner, /while kill -0 "\$\$" 2>\/dev\/null && kill -0 "\$ci_parent" 2>\/dev\/null/u);
  assert.match(runner, /timeout 5 docker exec "\$container" touch "\$heartbeat_file"/u);
  for (const part of ["suite", "exclusive"])
    assert.match(suite, new RegExp(`sh scripts/run-e2e-container\\.sh --part=${part}`, "u"));
  assert.match(e2eJob, /^ {4}needs: \[changes, e2e-image\]$/mu);
  assert.match(e2eJob, new RegExp([
    "TERMINAY_E2E_IMAGE: \\$\\{\\{ needs\\.e2e-image\\.outputs\\.image \\}\\}",
  ].join(""), "u"));
  assert.match(e2eJob, /TERMINAY_E2E_IMAGE_IS_PRELOADED: "1"/u);
  assert.match(e2eJob, /TERMINAY_E2E_PLATFORM: linux\/amd64/u);
  assert.match(e2eJob, /Require amd64 Docker host/u);
  assert.match(e2eJob, /x86_64\|amd64/u);
  assert.match(e2eJob, /TERMINAY_E2E_ARTIFACT_DIR: \$\{\{ github\.workspace \}\}\/.docker-cache\/e2e\/run/u);
  assert.match(e2eJob, /run: sh scripts\/run-e2e-suite\.sh/u);
  assert.doesNotMatch(e2eJob, /run: xvfb-run -a npm run test:e2e:host/u);
  assert.match(e2eJob, /if: \$\{\{ always\(\) \}\}/u);
  assert.match(e2eJob, /name: playwright-report$/mu);
  assert.match(e2eJob, /retention-days: 7/u);

  const giteaImage = job(workflow, "e2e-image");
  assert.match(giteaImage, /node scripts\/e2e-image-cache-key\.mjs/u);
  assert.match(giteaImage, /git\.i\.wylde\.net\/markwylde\/terminay-e2e:\$IMAGE_KEY/u);
  assert.match(giteaImage, /docker manifest inspect "\$IMAGE_TAG"/u);
  assert.match(giteaImage, /docker push "\$IMAGE_TAG"/u);
  assert.equal((giteaImage.match(/docker manifest inspect "\$IMAGE_TAG"/gu) ?? []).length, 1);
  assert.equal((giteaImage.match(/if: steps\.published\.outputs\.exists != 'true'/gu) ?? []).length, 2);
  // The dependency base is keyed by its inputs, restored when published, and
  // otherwise built and pushed before the per-commit image is built on it.
  assert.match(giteaImage, /node scripts\/e2e-base-image-key\.mjs/u);
  assert.match(giteaImage, /\/markwylde\/terminay-e2e-base:\$BASE_KEY/u);
  assert.match(giteaImage, /docker manifest inspect "\$BASE_TAG"/u);
  assert.match(giteaImage, /--file Dockerfile\.e2e-base/u);
  assert.match(giteaImage, /docker push "\$BASE_TAG"/u);
  assert.match(giteaImage, /--build-arg E2E_BASE_IMAGE="\$BASE_TAG"/u);
  assert.ok(
    giteaImage.indexOf("Build or restore the dependency base image") <
      giteaImage.indexOf("Build and publish the content-addressed E2E image"),
    "the base must be ready before the per-commit image is built",
  );
  assert.doesNotMatch(giteaImage, /docker save|Upload shared E2E image|upload-artifact/u);
  assert.match(e2eJob, /docker login git\.i\.wylde\.net/u);
  assert.match(e2eJob, /sh scripts\/ensure-ci-e2e-image\.sh "\$IMAGE_TAG" "\$IMAGE_KEY"/u);
  assert.match(e2eJob, /needs\.e2e-image\.outputs\.image-key/u);
  assert.doesNotMatch(e2eJob, /download-artifact|docker load|image-id/u);
});

test("CI reuses a verified local E2E image and validates any pull before starting tests", async (t) => {
  const { mkdtemp, rm, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const dir = await mkdtemp(join(tmpdir(), "terminay-ci-e2e-image-"));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const docker = join(dir, "docker");
  const log = join(dir, "docker.log");
  const image = join(dir, "image");
  await writeFile(docker, `#!/bin/sh
printf '%s\n' "$1" >> "$DOCKER_LOG"
case "$1" in
  image) cat "$LOCAL_IMAGE" ;;
  pull) printf '%s\n' "$PULLED_KEY" > "$LOCAL_IMAGE" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });

  const workflow = await text(".gitea/workflows/ci.yml");
  for (const name of ["e2e-test", "script-tests", "script-tests-built", "script-tests-browser", "script-tests-bots-1", "script-tests-bots-2", "real-webrtc", "ui-review"]) {
    assert.match(job(workflow, name), /sh scripts\/ensure-ci-e2e-image\.sh "\$IMAGE_TAG" "\$IMAGE_KEY"/u, name);
  }

  const run = async (localKey, pulledKey) => {
    await writeFile(image, `${localKey}\n`);
    await writeFile(log, "");
    const result = spawnSync("sh", [new URL("ensure-ci-e2e-image.sh", import.meta.url).pathname, "test:content", "key"], {
      encoding: "utf8",
      timeout: 2000,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, DOCKER_LOG: log, LOCAL_IMAGE: image, PULLED_KEY: pulledKey },
    });
    return [result.status, (await readFile(log, "utf8")).trim().split("\n")];
  };

  assert.deepEqual(await run("key", "other"), [0, ["image"]]);
  assert.deepEqual(await run("other", "key"), [0, ["image", "pull", "image"]]);
  assert.deepEqual(await run("other", "other"), [1, ["image", "pull", "image"]]);
});

test("trusted Gitea builds use the signed internal Turborepo cache without baking credentials into the E2E image", async () => {
  const [dockerfile, packageJson, turboJson, workflow] = await Promise.all([
    text("Dockerfile.e2e"),
    text("package.json"),
    text("turbo.json"),
    text(".gitea/workflows/ci.yml"),
  ]);
  const packageData = JSON.parse(packageJson);
  const turbo = JSON.parse(turboJson);
  const cacheEnvironment = /TURBO_TEAM: wylde\n\s+TURBO_TOKEN: \$\{\{ secrets\.TURBO_TOKEN \}\}\n\s+TURBO_REMOTE_CACHE_SIGNATURE_KEY: \$\{\{ secrets\.TURBO_REMOTE_CACHE_SIGNATURE_KEY \}\}/u;

  assert.equal(packageData.devDependencies.turbo, "2.11.10");
  assert.match(packageData.scripts["build:workspaces"], /^turbo run build --filter=!terminay-\* && turbo run compile --filter=terminay-\*$/u);
  assert.match(packageData.scripts["test:workspaces"], /^node scripts\/check-test-build-order\.mjs && turbo run test:ci --concurrency=2$/u);
  assert.deepEqual(turbo.remoteCache, {
    apiUrl: "https://turborepo.i.wylde.net",
    teamSlug: "wylde",
    signature: true,
  });
  assert.equal(turbo.tasks.build.outputs.includes("dist/**"), true);
  assert.equal(turbo.tasks["test:ci"].cache, false);
  assert.ok(turbo.globalPassThroughEnv.includes("TMPDIR"), "workspace test processes receive the isolated temporary filesystem");
  assert.ok(turbo.globalPassThroughEnv.includes("PYTHONDONTWRITEBYTECODE"));
  assert.ok(turbo.tasks["@terminay/desktop#test:ci"].dependsOn.includes("@terminay/server#test:ci"), "Desktop packs only after standalone staging completes");
  for (const extension of ["terminay-builtin-agents", "terminay-language-typescript", "terminay-gitea", "terminay-github"]) {
    assert.ok(turbo.tasks["@terminay/server#test:ci"].dependsOn.includes(`${extension}#compile`), "staging reuses completed extension compilation");
    assert.ok(turbo.tasks["@terminay/server#test:ci"].dependsOn.includes(`${extension}#test:ci`), "staging cache restores cannot overlap packed extension tests");
  }

  assert.match(job(workflow, "packaged-macos-smoke"), cacheEnvironment);
  assert.match(job(workflow, "build-and-test"), cacheEnvironment);
  assert.match(job(workflow, "application-build"), cacheEnvironment);
  assert.match(job(workflow, "workspace-tests"), cacheEnvironment);
  assert.ok(turbo.globalPassThroughEnv.includes("NODE_COMPILE_CACHE"));
  assert.match(job(workflow, "workspace-tests"), /NODE_COMPILE_CACHE: \/test-tmp\/node-compile-cache$/mu);
  const e2eImage = job(workflow, "e2e-image");
  assert.match(e2eImage, cacheEnvironment);
  assert.match(e2eImage, /DOCKER_BUILDKIT=1 docker build/u);
  assert.match(e2eImage, /--secret id=turbo_token,env=TURBO_TOKEN/u);
  assert.match(e2eImage, /--secret id=turbo_signature_key,env=TURBO_REMOTE_CACHE_SIGNATURE_KEY/u);
  assert.match(dockerfile, /^# syntax=docker\/dockerfile:1\.7$/mu);
  assert.match(dockerfile, /--mount=type=secret,id=turbo_token,required=false/u);
  assert.match(dockerfile, /--mount=type=secret,id=turbo_signature_key,required=false/u);
  assert.doesNotMatch(dockerfile, /npm run build:application-graph/u);
  assert.match(dockerfile, /--alongside=build:production-bundles/u);
  assert.match(dockerfile, /npm run build:server-postcompile/u);
});

/**
 * The image installs dependencies from a hand-written list of workspace
 * manifests. A workspace missing from that list is not installed, so its
 * extension is absent from every containerised end-to-end run while the suite
 * still reports green.
 */
test("the E2E image copies a manifest for every workspace", async () => {
  const { readdir } = await import("node:fs/promises");
  const dockerfile = await text("Dockerfile.e2e-base");
  const packageJson = JSON.parse(await text("package.json"));
  const directories = [];
  for (const pattern of packageJson.workspaces) {
    assert.ok(pattern.endsWith("/*"), `unsupported workspace pattern ${pattern}`);
    const parent = pattern.slice(0, -2);
    for (const entry of await readdir(new URL(`${parent}/`, root), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      // A directory under a workspace glob is only a workspace if it has a
      // manifest. `packages/shared-ui` is sources compiled by its consumers and
      // has none, so npm never installs it and the image must not copy one.
      const directory = `${parent}/${entry.name}`;
      const manifest = await readFile(new URL(`${directory}/package.json`, root), "utf8").catch(() => undefined);
      if (manifest !== undefined) directories.push(directory);
    }
  }
  assert.ok(directories.length > 0, "no workspaces were discovered");
  const missing = directories.filter(
    (directory) => !dockerfile.includes(`COPY --chown=node:node ${directory}/package.json ${directory}/package.json`),
  );
  assert.deepEqual(missing, [], `Dockerfile.e2e-base must copy each workspace manifest; missing: ${missing.join(", ")}`);
});

/**
 * A runner's Docker store outlives its jobs. Without cleanup, the rebuilt
 * ":local" images and one E2E image per commit filled a runner host's disk
 * within days and the node evicted everything on it.
 */
test("every CI job that builds or pulls images frees them when it ends", async () => {
  const ci = await text(".gitea/workflows/ci.yml");
  const cleanup = (keep) => new RegExp(
    `- name: Free this job's Docker images\\n\\s+if: \\$\\{\\{ always\\(\\)[^\\n]*\\}\\}\\n[\\s\\S]*?run: sh scripts/prune-ci-docker-images\\.sh${keep}\\n`,
    "u",
  );
  const lastStep = (block) => block.slice(block.lastIndexOf("\n      - name: "));

  assert.match(lastStep(job(ci, "mcp-cli-compatibility")), cleanup(""));
  assert.match(lastStep(job(ci, "e2e-image")), cleanup(' "\\$IMAGE_TAG" "\\$BASE_TAG"'));
  assert.match(lastStep(job(ci, "e2e-image")), /BASE_TAG: \$\{\{ steps\.image\.outputs\.base-tag \}\}/u);
  assert.match(lastStep(job(ci, "e2e-image")), /IMAGE_TAG: \$\{\{ steps\.image\.outputs\.tag \}\}/u);
  assert.match(lastStep(job(ci, "e2e-test")), cleanup(' "\\$IMAGE_TAG" "\\$BASE_TAG"'));
  assert.match(lastStep(job(ci, "e2e-test")), /BASE_TAG: \$\{\{ needs\.e2e-image\.outputs\.base-image \}\}/u);
  assert.match(lastStep(job(ci, "e2e-test")), /IMAGE_TAG: \$\{\{ needs\.e2e-image\.outputs\.image \}\}/u);
});

// @covers pull-request-ci: Runner image cleanup keeps the current base
test("CI image cleanup keeps the newest and the named E2E image and base, and never fails the job", async () => {
  const { mkdtemp, writeFile, chmod, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");

  const bin = await mkdtemp(join(tmpdir(), "prune-ci-docker-"));
  const log = join(bin, "calls");
  const repository = "git.i.wylde.net/markwylde/terminay-e2e";
  const baseRepository = `${repository}-base`;
  await writeFile(join(bin, "docker"), [
    "#!/bin/sh",
    `echo "$*" >> "${log}"`,
    // The last argument names the repository being listed.
    `if [ "$1 $2" = "image ls" ]; then for last; do :; done; printf '%s\\n' "$last:newest" "$last:current" "$last:old1" "$last:old2"; fi`,
    // Every mutating call fails, so the script must shrug off daemon errors.
    `case "$1 $2" in "image ls") ;; *) exit 1 ;; esac`,
  ].join("\n"));
  await chmod(join(bin, "docker"), 0o755);

  try {
    const script = fileURLToPath(new URL("scripts/prune-ci-docker-images.sh", root));
    const result = spawnSync("sh", [script, `${repository}:current`, `${baseRepository}:current`], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);

    const calls = (await readFile(log, "utf8")).trim().split("\n");
    assert.equal(calls[0], "container prune --force", "stopped containers must go first; they pin images");
    assert.deepEqual(
      calls.filter((call) => call.startsWith("image rm")),
      [
        `image rm ${repository}:old1`,
        `image rm ${repository}:old2`,
        `image rm ${baseRepository}:old1`,
        `image rm ${baseRepository}:old2`,
      ],
    );
      assert.deepEqual(calls.filter((call) => call !== "system df").slice(-4), [
      "image prune --force",
      "builder prune --force --keep-storage 10GB",
      "volume prune --force",
      "network prune --force --filter until=1h",
    ], "build cache is capped, not wiped, and anonymous volumes and stale networks must not outlive the job");
    assert.ok(calls.indexOf("system df") < calls.indexOf("builder prune --force --keep-storage 10GB"), "usage is read before the cache is trimmed");
  } finally {
    await rm(bin, { recursive: true, force: true });
  }
});

async function filesUnder(directory) {
  const { readdir } = await import("node:fs/promises");
  const { join, relative, sep } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const entries = await readdir(new URL(`${directory}/`, root), { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(fileURLToPath(root), join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

// @covers pull-request-ci: Layered E2E test environment
test("the base image key covers every file the base Dockerfile copies", async () => {
  const { e2eBaseImageInputs } = await import("./e2e-base-image-key.mjs");
  const dockerfile = await text("Dockerfile.e2e-base");
  const inputs = await e2eBaseImageInputs(new URL("Dockerfile.e2e-base", root).pathname);
  const copied = [...dockerfile.matchAll(/^COPY\s+(?:--\S+\s+)*(.+)$/gmu)]
    .flatMap((match) => match[1].trim().split(/\s+/u).slice(0, -1))
    .map((source) => source.replace(/^\.\//u, ""));
  assert.ok(copied.includes("package-lock.json"));
  assert.ok(copied.includes("patches"));
  const { stat } = await import("node:fs/promises");
  for (const source of copied) {
    if ((await stat(new URL(source, root))).isDirectory()) {
      // A directory counts as every file under it.
      const files = await filesUnder(source);
      assert.ok(files.length > 0, `${source} is empty`);
      for (const file of files) assert.ok(inputs.includes(file), `${file} (under ${source}) is not in the base image key`);
    } else assert.ok(inputs.includes(source), `${source} is not in the base image key`);
  }
  assert.ok(inputs.some((input) => input.endsWith("Dockerfile.e2e-base")));
  assert.match(dockerfile, /^LABEL net\.wylde\.ci\.retain=true$/mu);
});

// @covers pull-request-ci: Layered E2E test environment
test("the base image key ignores npm scripts an install never runs", async () => {
  const { e2eBaseImageInputContent } = await import("./e2e-base-image-key.mjs");
  const manifest = (fields) => Buffer.from(JSON.stringify({ name: "x", dependencies: { a: "1.0.0" }, ...fields }));
  const content = (fields) => e2eBaseImageInputContent("apps/x/package.json", manifest(fields)).toString("utf8");
  const base = content({ scripts: { postinstall: "node a.mjs", smoke: "node --test one.mjs" } });

  // A longer test list is the commonest manifest edit; it must not move the key.
  assert.equal(content({ scripts: { postinstall: "node a.mjs", smoke: "node --test one.mjs two.mjs" } }), base);
  assert.equal(content({ scripts: { postinstall: "node a.mjs" } }), base);
  // Whatever npm runs or resolves during an install does move it.
  assert.notEqual(content({ scripts: { postinstall: "node b.mjs", smoke: "node --test one.mjs" } }), base);
  assert.notEqual(content({ dependencies: { a: "1.0.1" }, scripts: { postinstall: "node a.mjs" } }), base);
  assert.notEqual(content({ overrides: { b: "2.0.0" }, scripts: { postinstall: "node a.mjs" } }), base);
  // Only manifests are read this way; every other input counts byte for byte.
  const lockfile = Buffer.from('{"scripts":{"smoke":"x"}}');
  assert.equal(e2eBaseImageInputContent("package-lock.json", lockfile), lockfile);
});

// @covers pull-request-ci: Warm browser-fixture dependency cache
test("the per-commit image ships a committed browser-fixture dependency cache", async () => {
  const dockerfile = await text("Dockerfile.e2e");
  // Both Turbo tasks have workspace prerequisites and share one traversal.
  const prebundleAt = dockerfile.indexOf("node --experimental-strip-types scripts/prebundle-e2e-vite-deps.mjs --cached --alongside=build:production-bundles");
  const postcompileAt = dockerfile.indexOf("npm run build:server-postcompile");
  assert.ok(prebundleAt !== -1 && postcompileAt > prebundleAt, "Turbo builds the optimizer beside the bundles before post-compile");
  const { tasks } = JSON.parse(await text("turbo.json"));
  const optimizerDependencies = tasks["//#prebundle:e2e-vite"].dependsOn;
  assert.deepEqual(optimizerDependencies, tasks["//#build:production-bundles"].dependsOn);
  const manifest = JSON.parse(await text("package.json"));
  assert.equal(manifest.scripts["build:app"], "npm run build:application-graph && turbo run build:production-bundles && npm run build:server-postcompile");
  const script = await text("scripts/prebundle-e2e-vite-deps.mjs");
  assert.match(script, /prebundleSharedWebShellDependencies/u);
});

// @covers pull-request-ci: Per-test timing in CI logs
test("E2E shards split by test and report per-test timings without changing the result", async () => {
  const [config, entrypoint, sandbox] = await Promise.all([
    text("playwright.config.ts"),
    text("scripts/support/e2e-container-entrypoint.sh"),
    text("e2e/server-ui-sandbox.spec.ts"),
  ]);
  assert.match(config, /fullyParallel: true/u);
  assert.match(config, /\['json', \{ outputFile: 'test-results\/e2e-timings\.json' \}\]/u);
  assert.match(sandbox, /test\.describe\.configure\(\{ mode: 'default' \}\)/u);
  // The entrypoint's runner deals a shard its tests, then runs them under Xvfb.
  const runner = await text("scripts/support/run-e2e-playwright.mjs");
  assert.match(entrypoint, /node scripts\/support\/run-e2e-playwright\.mjs "\$@"\nstatus=\$\?/u);
  assert.match(runner, /spawn\('xvfb-run', \['--auto-servernum', 'npx', 'playwright', 'test', \.\.\.args\]/u);
  assert.match(runner, /--test-list=/u);
  assert.match(runner, /e2e-duration-snapshot\.json/u);
  // Actual shard selection is checked in the E2E image, whose workspace
  // imports are built, by the browser script-test job.
  const scripts = JSON.parse(await text("package.json")).scripts;
  assert.match(scripts["test:scripts:browser"], /scripts\/e2e-real-shard-list\.test\.mjs/u);
  // A deal that cannot be computed falls back to Playwright's own sharding.
  assert.match(runner, /Playwright will shard it instead/u);
  assert.match(entrypoint, /node scripts\/summarize-e2e-timings\.mjs test-results\/e2e-timings\.json \|\| true/u);
  assert.match(entrypoint, /exit "\$status"$/mu);
});


// @covers pull-request-ci: E2E tests pass on the first attempt
test("E2E runs once with no retries and keeps the failure's trace, screenshot and log", async () => {
  const config = await text("playwright.config.ts");
  assert.match(config, /^\s*retries: 0,$/mu);
  assert.doesNotMatch(config, /on-first-retry/u);
  assert.match(config, /trace: \{ mode: 'retain-on-failure'/u);
  assert.match(config, /screenshot: 'only-on-failure'/u);
  assert.match(config, /\['list'\]/u);
});

// @covers pull-request-ci: Layered E2E test environment
test("adding, changing or removing a dependency patch moves the base image key", async (t) => {
  const { mkdtemp, mkdir, writeFile, rm, copyFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { e2eBaseImageInputs } = await import("./e2e-base-image-key.mjs");
  const context = await mkdtemp(join(tmpdir(), "e2e-key-"));
  t.after(() => rm(context, { recursive: true, force: true }));
  await writeFile(join(context, "Dockerfile.e2e-base"), "FROM x\nCOPY --chown=node:node package-lock.json ./\nCOPY --chown=node:node patches patches\n");
  await writeFile(join(context, "package-lock.json"), "{}");
  await mkdir(join(context, "patches/@electron"), { recursive: true });
  await writeFile(join(context, "patches/@electron/asar@3.4.1.patch"), "a");
  await writeFile(join(context, "patches/pacote@22.0.1.patch"), "b");
  const dockerfile = join(context, "Dockerfile.e2e-base");
  const inputs = await e2eBaseImageInputs(dockerfile);
  assert.deepEqual(inputs.filter((input) => input.startsWith("patches/")), [
    "patches/@electron/asar@3.4.1.patch",
    "patches/pacote@22.0.1.patch",
  ]);

  const key = async () => {
    const { createHash } = await import("node:crypto");
    const { readFile } = await import("node:fs/promises");
    const { e2eBaseImageInputContent } = await import("./e2e-base-image-key.mjs");
    const hash = createHash("sha256");
    for (const input of await e2eBaseImageInputs(dockerfile)) {
      const path = input === dockerfile ? input : join(context, input);
      hash.update(`${input}\0`);
      hash.update(e2eBaseImageInputContent(input, await readFile(path)));
    }
    return hash.digest("hex");
  };
  const before = await key();
  await writeFile(join(context, "patches/pacote@22.0.1.patch"), "c");
  const changed = await key();
  assert.notEqual(changed, before);
  await writeFile(join(context, "patches/node-gyp@13.1.0.patch"), "d");
  const added = await key();
  assert.notEqual(added, changed);
  await rm(join(context, "patches/node-gyp@13.1.0.patch"));
  assert.equal(await key(), changed);
  await copyFile(join(context, "patches/pacote@22.0.1.patch"), join(context, "patches/@electron/extra@1.0.0.patch"));
  assert.notEqual(await key(), changed);
});

/**
 * Dependency patches are applied by the root postinstall (ADR-0185). A
 * Dockerfile that installs from the lockfile without them installs the
 * vulnerable code path, or fails, without saying why.
 */
test("every Dockerfile that installs from the lockfile copies the dependency patches", async () => {
  const { execFileSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const tracked = execFileSync("git", ["ls-files"], { cwd: fileURLToPath(root), encoding: "utf8" }).split("\n");
  const dockerfiles = [];
  const install = /\bnpm ci\b|\bsh scripts\/install-ci-dependencies\.sh/u;
  for (const path of tracked.filter((file) => /(?:^|\/)Dockerfile[^/]*$/u.test(file))) {
    const dockerfile = await text(path);
    if (/package-lock\.json/u.test(dockerfile) && install.test(dockerfile)) dockerfiles.push([path, dockerfile]);
  }
  assert.ok(dockerfiles.length >= 4, `found only ${dockerfiles.map(([path]) => path).join(", ")}`);
  for (const [path, dockerfile] of dockerfiles) {
    const instructions = dockerfile.replace(/^#.*$/gmu, "");
    const beforeInstall = instructions.slice(0, instructions.search(install));
    assert.match(beforeInstall, /^COPY\s+(?:--\S+\s+)*patches \S*patches$/mu, `${path} must copy patches before npm ci`);
    assert.match(
      beforeInstall,
      /^COPY\s+(?:--\S+\s+)*scripts\/apply-dependency-patches\.mjs \S*scripts\/apply-dependency-patches\.mjs$/mu,
      `${path} must copy scripts/apply-dependency-patches.mjs before npm ci`,
    );
    // node-pty builds from source before the postinstall patches node-gyp, so
    // the install must not need node-gyp to download headers.
    assert.match(beforeInstall, /^COPY\s+(?:--\S+\s+)*scripts\/node-build-header-prefix\.mjs /mu, `${path} must copy the header prefix script`);
    if (instructions.includes("sh scripts/install-ci-dependencies.sh")) {
      assert.match(await text("scripts/install-ci-dependencies.sh"), /install env npm_config_nodedir="\$header_prefix"/u);
    } else {
      assert.match(dockerfile, /npm_config_nodedir="\$header_prefix"[^\n]*\bnpm ci\b/u, `${path} must install with the image's own Node headers`);
    }
  }
});
