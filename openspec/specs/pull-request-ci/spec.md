# pull-request-ci Specification

## Purpose
How pull-request CI builds and distributes the Electron E2E test environment, shards the suite across runners, and reports where test time goes.

## Requirements

### Requirement: Layered E2E test environment

Pull-request CI SHALL build the Electron E2E test environment as two images. A dependency base image SHALL contain the operating-system packages, the installed npm dependencies, Electron, and Playwright's Chromium. It SHALL be tagged by a content hash of exactly the inputs that affect it: its Dockerfile, the lockfile, every workspace manifest it copies, every dependency patch applied during the install, and the scripts it runs. Of a manifest, only what an install reads SHALL count towards the hash: an npm script that npm does not run while installing SHALL NOT change it. A per-commit E2E image SHALL be built from that base and add only the repository source and its build outputs. CI SHALL build and publish a base image only when no image with its tag exists in the internal registry, and otherwise SHALL reuse the published one. Local E2E runs SHALL build both images with the same Dockerfiles.

#### Scenario: Source-only change reuses the base

- **WHEN** a commit changes application source but not the lockfile, workspace manifests, dependency patches, or base Dockerfile
- **THEN** CI reuses the existing base image, and the new E2E image shares all of the base's layers

#### Scenario: A test added to an npm script reuses the base

- **WHEN** a commit changes only a manifest's test or build scripts
- **THEN** the base image key is unchanged and CI reuses the existing base image

#### Scenario: Dependency change rebuilds the base

- **WHEN** a commit changes `package-lock.json`, a manifest's dependencies, or a script npm runs while installing, or adds, removes or changes a dependency patch, including one in a scoped-package subdirectory
- **THEN** the base image key changes and CI builds and publishes a new base before building the E2E image

#### Scenario: Shards reuse base layers

- **WHEN** a runner that has already pulled an E2E image built on the current base pulls the next commit's E2E image
- **THEN** only the per-commit layers are downloaded

### Requirement: Runner image cleanup keeps the current base

The CI Docker cleanup step SHALL keep the newest dependency base image and the base named by the running job, and SHALL remove superseded base images, so that runners keep reusable base layers without growing without bound.

#### Scenario: Superseded base is removed

- **WHEN** a runner holds two base images and a job built on the newer one finishes
- **THEN** the cleanup step removes the older base and keeps the newer one

### Requirement: Warm browser-fixture dependency cache

The E2E image SHALL include the browser-shell fixture's committed Vite dependency cache, produced during the image build with the same configuration the fixture uses. Before any test runs, Playwright's global setup SHALL confirm that the cache is committed, building it only if it is missing. No browser-shell test SHALL start a fixture server against a cold dependency cache.

#### Scenario: Shard starts warm

- **WHEN** an E2E shard starts from the CI image
- **THEN** the global setup finds the committed dependency cache and completes without bundling dependencies

#### Scenario: Missing cache is built once

- **WHEN** the dependency cache is absent, for example in a local image built before this requirement
- **THEN** the global setup builds and commits it once before the first test

### Requirement: Balanced E2E shards

The E2E suite SHALL distribute tests across the shard count its workflow configures, using recorded durations where available and deterministic fallback estimates for new tests. Tests sharing setup SHALL remain together. Every selected test SHALL run in exactly one shard. The plan SHALL validate real test identities against the runner's selection semantics. Unrepresentable titles SHALL be diagnosed explicitly rather than silently omitting coverage.

#### Scenario: Duration-balanced assignment

- **WHEN** a shard plan is generated with timing evidence
- **THEN** each independent unit is assigned deterministically to minimize estimated shard duration and every test is covered once

#### Scenario: Shared-instance spec stays together

- **WHEN** a spec shares setup or declares serial execution
- **THEN** its tests stay together in declaration order

#### Scenario: No empty shard

- **WHEN** the suite is planned for the configured shard count
- **THEN** every shard has work and every selected test belongs to exactly one shard

#### Scenario: A heavy test's shard is dealt fewer tests

- **WHEN** a test has no recorded duration and is tagged heavy
- **THEN** its conservative fallback cost exceeds an ordinary unknown test so its shard receives proportionally less other work

#### Scenario: A file of slow tests is spread

- **WHEN** independent slow tests belong to one file
- **THEN** they are distributed by estimated load across shards instead of assigned as a contiguous slice

#### Scenario: A title the list cannot express

- **WHEN** the planner cannot express a test identity
- **THEN** CI reports the invalid identity explicitly and does not report a partial suite as successful

#### Scenario: Isolated parallel workers

- **WHEN** a shard uses multiple workers
- **THEN** each owns its virtual display, test profiles and mutable fixture state, while tests sharing setup stay ordered within one worker

#### Scenario: Native packaging requires exclusive execution

- **WHEN** a shard contains a test that rebuilds shared native modules
- **THEN** it uses one worker and its assigned load accounts for that reduced capacity

### Requirement: One E2E job runs the whole suite

A pull request or main run SHALL run the complete E2E suite in one job that a free runner takes as soon as the E2E image is ready. The job SHALL run tests in parallel workers, each with its own display, profiles and mutable fixture state. Tests that rebuild shared native modules SHALL run in a container of their own beside the others. Together the containers SHALL run every test exactly once, and the job SHALL fail when either fails.

#### Scenario: A pull request runs the suite

- **WHEN** the E2E image is ready
- **THEN** one job runs every test once, across its workers and the container for native packaging

#### Scenario: Only the packaging test fails

- **WHEN** every other test passes and a test in the native packaging container fails
- **THEN** the job fails and its log holds both containers' output

### Requirement: End-to-end tests share a running app

Desktop end-to-end tests that need nothing from the app's launch SHALL take a running app from an earlier test in the same worker instead of starting one. Between two tests the app SHALL be put back to what a first launch shows: its projects closed through the command a window sends, one project with one terminal, first-launch settings, empty browser storage and clipboard, the real native dialogs, and one window with a new document. An app that cannot be shown to be back in that state SHALL be closed and the next test SHALL start another. Only the E2E harness SHALL install the reset operation. The production entry point SHALL expose no reset operation, including when launched with test environment variables.

#### Scenario: A test follows one that passed

- **WHEN** a sharing test starts after another has passed in its worker
- **THEN** it runs in the same app process and finds none of the earlier test's projects, terminals, storage, dialogs or windows

#### Scenario: A test follows one that failed

- **WHEN** a sharing test fails
- **THEN** its diagnostics are kept, its app is closed and the next test starts another

#### Scenario: A test leaves saved state that is not put back

- **WHEN** the app's data directory holds saved state that differs from the state it started with
- **THEN** the app is closed, and the log says what had changed

#### Scenario: A test needs its own app

- **WHEN** a desktop test is tagged as needing its own app, or its spec is not listed as sharing
- **THEN** it starts an app that no other test uses, and no shared app runs beside it in that worker

### Requirement: Per-test timing in CI logs

Each CI E2E run SHALL record every test's duration in a machine-readable report that it keeps with its artifacts, and SHALL print the slowest tests with their durations in the job log whether the tests pass or fail. Printing the summary SHALL NOT change the run's exit status.

#### Scenario: Slowest tests appear in the log

- **WHEN** an E2E run finishes
- **THEN** its job log lists the slowest tests in that run with their durations, followed by the run's original pass or fail result

### Requirement: Five-minute run budget

CI SHALL measure and report each full pull-request or main run against an execution-critical-path target below 300 seconds after excluding runner queueing. The execution critical path SHALL be the longest sum of job execution durations along required dependency chains. Each duration SHALL include job setup, downloads, cache misses, tests, artifact transfers, reporting and teardown from job start to completion. CI SHALL separately retain original creation-to-green elapsed time and runner-wait evidence. Retries SHALL NOT reset the original creation time, conceal failed attempts or supply ambiguous evidence as proof of meeting the target. Readiness SHALL require every required check successful or legitimately skipped.

#### Scenario: Source-only change

- **WHEN** a source-only change triggers CI
- **THEN** its complete execution critical path is compared with 300 seconds and original creation-to-green elapsed time remains visible

#### Scenario: Dependency change

- **WHEN** a dependency change requires new images or downloads
- **THEN** that job execution time remains included in the execution budget and any path of 300 seconds or more is reported as a miss

#### Scenario: Runner queueing

- **WHEN** a required job waits for a runner after its dependencies are ready
- **THEN** that admission wait is excluded from the execution critical path and retained in the queue and end-to-end timing evidence

#### Scenario: Complete green run

- **WHEN** every required check completes successfully or is legitimately skipped
- **THEN** the report gives both the execution-critical-path budget result and original creation-to-green elapsed time

#### Scenario: Retry or incomplete run

- **WHEN** attempt history, dependency evidence or a required check is incomplete or ambiguous
- **THEN** the report preserves that uncertainty and does not claim the run proves the execution target

### Requirement: Independent verification runs in separate jobs

CI SHALL run work that shares no state in separate jobs or processes rather than in sequence. The unit gate, the script-test jobs and the workspace suites SHALL be separate jobs that between them run exactly the commands of `npm run test:ci`, each once. The container image smoke SHALL run all of its cases, each in its own process and on host ports no other case publishes.

#### Scenario: The unit jobs cover the local command

- **WHEN** the commands run by the unit gate job, the script-test jobs and the workspace suites job are combined
- **THEN** they are the commands of `npm run test:ci`, with none missing and none repeated

#### Scenario: Smoke cases do not collide

- **WHEN** the container image smoke runs
- **THEN** every case, including the control, runs to its own result, and no two cases publish the same host port

### Requirement: npm download cache stays on the runner

CI jobs that install npm dependencies SHALL retain npm's integrity-verified download cache in persistent storage owned by the runner or its execution daemon, such as a tool-cache directory or named cache volume. Jobs SHALL NOT archive, upload or download that cache as a job step, and SHALL NOT share installed node_modules trees through it.

#### Scenario: A job ends without uploading the cache

- **WHEN** a job that ran npm ci finishes
- **THEN** no step archives or uploads the npm cache

#### Scenario: A later job reuses the cache

- **WHEN** a job runs npm ci on a runner whose persistent cache contains packages from the same lockfile
- **THEN** npm verifies and reads those cached packages instead of fetching their tarballs again

### Requirement: Reusable revision-matched verification artifacts

CI SHALL reuse build outputs within a run where consumers require identical inputs and platform boundaries. Reuse SHALL preserve revision, architecture and glibc floor checks and all required test scenarios.

#### Scenario: Linux archive consumers

- **WHEN** multiple jobs exercise the same standalone archive
- **THEN** each receives verified bytes produced for that run's revision and supported Linux floor

#### Scenario: Independent Linux verification consumers

- **WHEN** the standalone archive and the AppImage are each built for the run's revision inside the supported floor environment, by separate producer jobs that run in parallel
- **THEN** the systemd restart and Desktop setup checks depend only on the archive producer, the floor verification depends on both producers, and each consumer verifies transferred digests before execution
- **AND** final readiness still requires every one of those checks

### Requirement: Critical-path timing evidence

CI timing evidence SHALL report queue-excluded execution critical paths and original creation-to-green elapsed time, separate dependency and runner waits where determinable, and identify cache conditions and ambiguous retry timestamps.

#### Scenario: Slow run diagnosis

- **WHEN** a completed run exceeds the budget
- **THEN** its report names the execution-critical dependency path, slow jobs and available scheduling evidence without misclassifying retry starts as initial queue delay

### Requirement: A cold bot image build fits its limits

The real-container bot job SHALL allow a production bot image build with no reusable cache 20 minutes, and the job timeout and its watchdog SHALL both be 30 minutes so dependency installation, that build, and the real-container suites fit. A build that exceeds its limit SHALL still fail the job. Cold-build time SHALL remain in the run's execution-budget report.

#### Scenario: Bot image cache miss

- **WHEN** the bot image inputs change and no cached image exists
- **THEN** the full production image is built within the job's limits and the real-container suites run against it

#### Scenario: A hung bot image build

- **WHEN** a bot image build makes no progress
- **THEN** its 20-minute limit fails the job before the job timeout

### Requirement: Transient registry failures do not fail dependency installation

CI dependency installation SHALL retry transient npm registry failures three times with backoff between 2 and 10 seconds. The bound on `npm ci` SHALL be 300 seconds and the bound on the npm bootstrap SHALL be 120 seconds, so those retries can complete. A failure that persists through the retries, or an install that exceeds its bound, SHALL fail the job.

#### Scenario: Connection reset during install

- **WHEN** the registry resets a connection while CI installs dependencies
- **THEN** npm retries the download and the install continues

#### Scenario: The registry stays unavailable

- **WHEN** every retry of a download fails
- **THEN** the install exits non-zero and the job fails

### Requirement: CI decides whether a change touches code

CI SHALL first decide whether a change touches code, comparing a pull request's head with its merge base and a push with the commit before it. A change SHALL be docs-only when every changed path is a root Markdown file, or a `.md`, `.yaml`, `.png` or `.svg` file under `openspec/` or `docs/` outside `docs/operations/` and `docs/security/`. Any other path SHALL count as code. A change whose paths cannot be computed, or that has none, SHALL count as code.

#### Scenario: Specification files only

- **WHEN** a pull request changes only `.md` files under `openspec/`
- **THEN** the change is docs-only

#### Scenario: Docs and code together

- **WHEN** a pull request changes a file under `docs/` and a file under `src/`
- **THEN** the change counts as code

#### Scenario: Markdown inside a package

- **WHEN** a pull request changes only a `README.md` inside an extension or package
- **THEN** the change counts as code

#### Scenario: A runbook that tests read

- **WHEN** a pull request changes only a file under `docs/operations/`
- **THEN** the change counts as code

#### Scenario: A security document that tests read

- **WHEN** a pull request changes only a file under `docs/security/`
- **THEN** the change counts as code

#### Scenario: Code kept as evidence under openspec

- **WHEN** a pull request changes only a script under `openspec/adr/evidence/`
- **THEN** the change counts as code

#### Scenario: The base cannot be compared

- **WHEN** the base commit is missing, unreachable, all zeros, or not an ancestor of a pushed head
- **THEN** CI treats the change as code

### Requirement: A docs-only push to main follows a verified commit

A push to `main` SHALL count as docs-only only when the newest earlier commit that carries CI statuses has a successful combined status, and every change since that commit is docs-only. A docs-only push therefore never leaves an earlier code push unverified, even when it cancels that push's run. Otherwise CI SHALL treat the push as code.

#### Scenario: A docs-only push follows a code push that was not verified

- **WHEN** a docs-only push to `main` arrives while the previous commit's run is pending, cancelled or failed
- **THEN** CI treats the push as code and runs every job

#### Scenario: A docs-only push after a green commit

- **WHEN** a push to `main` changes only docs-only paths and the commit before it is green
- **THEN** the push is docs-only

#### Scenario: Commits that CI never ran for

- **WHEN** the commits between a docs-only push and the last green commit carry no statuses and are docs-only, such as the spec-progress widget commit
- **THEN** the push is docs-only

### Requirement: Docs-only changes skip the heavy jobs

On a docs-only change every build, packaging, image, end-to-end and test job other than the specification checks, the every-change validation and the width-cap check SHALL be skipped by a job condition, so that its commit status reports skipped rather than missing. The pull-request trigger SHALL NOT filter by path. On a change that touches code, every job SHALL run.

#### Scenario: A docs-only pull request

- **WHEN** a pull request is docs-only
- **THEN** the change detector, the specification checks, the every-change validation and the width-cap check report success, and every other check, including E2E and the macOS smoke, reports skipped

#### Scenario: A code pull request

- **WHEN** a pull request changes code
- **THEN** every job runs as for any code change

#### Scenario: The change detector fails

- **WHEN** the change-detection job itself fails
- **THEN** the run fails and no heavy job reports success

### Requirement: Specification checks run on every change

CI SHALL run one specification-checks job on every pull request and push, whatever the change touched. It SHALL validate the main specifications and every active change that the change adds, and run the repository tests that read `openspec/`, `docs/` or root Markdown without a build. It SHALL need no dependency install, build or Docker, so that a docs-only change finishes in a few minutes. Its one download, the OpenSpec CLI, SHALL retry transient registry failures.

#### Scenario: A docs-only change breaks a main spec

- **WHEN** a docs-only pull request leaves a main specification invalid
- **THEN** the specification-checks job fails

#### Scenario: A docs-only change adds an invalid change

- **WHEN** a docs-only pull request adds an active change whose deltas do not validate
- **THEN** the specification-checks job fails

#### Scenario: A code change

- **WHEN** a pull request changes code
- **THEN** the specification-checks job runs beside the heavy jobs

### Requirement: Every active change validates on every change

CI SHALL run an every-change validation job on every run of the CI workflow, whatever the change touched, that validates the main specifications and every active change together (`openspec validate --all`). The job SHALL wait on no other job and SHALL fail when any main specification or any active change fails validation, including a change the pull request does not touch. It SHALL need no dependency install, build or Docker, SHALL have a hard five-minute limit, and its one download, the OpenSpec CLI, SHALL retry transient registry failures.

#### Scenario: A change leaves another change's delta stale

- **WHEN** a pull request gives a main requirement a scenario that an untouched active change's MODIFIED block of that requirement omits
- **THEN** the every-change validation job fails and names that change

#### Scenario: A main specification is invalid

- **WHEN** a pull request leaves a main specification with a requirement that has no scenario
- **THEN** the every-change validation job fails

#### Scenario: A docs-only change

- **WHEN** a pull request changes only `.md` files under `openspec/`
- **THEN** the every-change validation job runs and is not skipped

#### Scenario: Every change is valid

- **WHEN** every main specification and every active change validates
- **THEN** the every-change validation job succeeds

#### Scenario: Validation stalls

- **WHEN** the OpenSpec CLI download or validation stops making progress
- **THEN** the job fails within five minutes rather than waiting on

### Requirement: The docs-only gate is guarded by a contract test

A contract test SHALL fail when any job other than the change detector, the specification checks, the every-change validation and the width-cap check lacks the dependency on the change detector or the docs-only job condition, when one of those always-run jobs is conditional, when the pull-request trigger filters by path, or when the docs-only rules accept any path outside the allowed Markdown, YAML and image files.

#### Scenario: A new job without the gate

- **WHEN** a job is added to the CI workflow without `needs: changes` and the docs-only condition
- **THEN** the contract test fails and names the job

#### Scenario: An always-run job made conditional

- **WHEN** the specification checks, the every-change validation or the width-cap job gains a job condition
- **THEN** the contract test fails

#### Scenario: The allow-list grows

- **WHEN** the docs-only rules are changed to accept a source, script, workflow, evidence script or nested Markdown path
- **THEN** the contract test fails

### Requirement: Workspace tests wait for the builds they import

A workspace package's `test:ci` task SHALL wait, directly or through other tasks, for the task that produces every build output its tests import: the target's `build` task, or `compile` when it has no `build` script. An import counts when a test file, or a source file a test reaches through its imports, resolves into an output of that task. Imports that resolve to source files, imports of packages with nothing to build, and type-only imports need no wait.

#### Scenario: A test imports a package its task does not wait for

- **WHEN** a test in package A imports package B by name, B's exports resolve into B's `build` outputs, and `A#test:ci` neither depends on `B#build` nor reaches it through another task
- **THEN** the check fails and names the test file, the import, `A#test:ci` and `B#build`

#### Scenario: The wait is declared directly

- **WHEN** a test in package A imports package B's build output and `turbo.json` makes `A#test:ci` depend on `B#build`
- **THEN** the check passes for that import

#### Scenario: The wait is reached through another task

- **WHEN** a test in package A imports package C's build output, `A#test:ci` does not name `C#build`, but a task it waits for depends on `C#build`
- **THEN** the check passes for that import

#### Scenario: A relative import into another package's output

- **WHEN** a test in package A imports `../../b/dist/index.js` and `A#test:ci` does not wait for `B#build`
- **THEN** the check fails for that import

#### Scenario: A package built by compile

- **WHEN** a test imports the build output of a package that has a `compile` script and no `build` script, and the test task does not wait for its `compile` task
- **THEN** the check fails and names that `compile` task

#### Scenario: A test imports its own package's output

- **WHEN** a test in package A imports `../dist/index.js` and `A#test:ci` does not wait for A's producing task
- **THEN** the check fails for that import

#### Scenario: A source file of another package

- **WHEN** a test imports another workspace package's `package.json`, or a package-name subpath whose export resolves to a source file
- **THEN** the check does not require a wait for that package

#### Scenario: A package with nothing to build

- **WHEN** a test imports a workspace package that has neither a `build` nor a `compile` script
- **THEN** the check does not require a wait for that package

#### Scenario: An import the check cannot resolve

- **WHEN** a test imports a subpath of a workspace package that its exports map does not resolve
- **THEN** the check treats the import as needing the package's producing task

#### Scenario: A helper imports the package

- **WHEN** a test imports a helper source file, in its own package, another package or the repository root, and the helper imports a build output the test task does not wait for
- **THEN** the check fails and names the helper file and its import

#### Scenario: A type-only import

- **WHEN** a TypeScript test has `import type` from a package whose build its task does not wait for
- **THEN** the check does not require a wait for that import

#### Scenario: Inline type specifiers

- **WHEN** a TypeScript test has `import { type X } from` a package whose build its task does not wait for
- **THEN** the check fails, because the module is still loaded

### Requirement: Workspace tests check their build order first

`npm run test:workspaces` SHALL run the build-order check before any workspace test task starts, so the "Workspace tests" pull-request job and `npm run test:ci` fail on a missing wait without running tests. The check SHALL need no build output and no remote cache, SHALL be bounded in time, and SHALL fail when it cannot read turbo's task graph. Each failure SHALL name the file that contains the import, the import, the test task and the missing task.

#### Scenario: A missing wait fails the job before tests run

- **WHEN** a pull request adds a test import its test task does not wait for
- **THEN** "Workspace tests" fails before any `test:ci` task runs, with a line naming the file, the import, the test task and the missing task

#### Scenario: A clean checkout

- **WHEN** the check runs on a checkout where no workspace package has been built
- **THEN** it reports the same result as on a built checkout

#### Scenario: Turbo's graph cannot be read

- **WHEN** turbo's dry run fails, reports tasks without ids or dependencies, or has no `test:ci` task for a package with a `test:ci` script
- **THEN** the check fails instead of passing

### Requirement: Standalone-server tests leave nothing running

A test in `apps/terminay-server/test/` that starts a long-running standalone server SHALL end, however the test ends, that server, every process the server started, and the server desktop it started. It SHALL also remove the test's temporary root, so that nothing the test started outlives it. A test's server SHALL inherit no `TERMINAY_*` setting from a Terminay Server the tests run under. Its terminals SHALL NOT outlive it unless the test asks for that.

#### Scenario: A test times out and is force-exited

- **WHEN** a standalone-server test hangs past `--test-timeout` after its server and server desktop have started, and `--test-force-exit` ends its process
- **THEN** within 20 seconds no process started under that test's temporary root is still running, including the server, the desktop holder, the display server and the desktop session

#### Scenario: The test process exits without running its cleanup

- **WHEN** the process running a standalone-server test calls `process.exit()` while the test's server is running and before the test's own cleanup has run
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: The test runner is interrupted

- **WHEN** the test process running a standalone-server test receives `SIGINT`, `SIGTERM` or `SIGHUP` while the test's server and server desktop are running
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: The test process is killed outright

- **WHEN** the test process running a standalone-server test, or its whole process group, is sent `SIGKILL` while the test's server and server desktop are running
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: A test ends normally

- **WHEN** a standalone-server test passes or fails
- **THEN** its server has exited and its temporary root has been removed before the test's after-hooks finish

#### Scenario: A server fails before readiness

- **WHEN** a test's server exits before printing readiness, or prints nothing within the readiness limit
- **THEN** the test fails naming the server's stderr, and the server and its root are still cleaned up after the test

#### Scenario: A server ignores SIGTERM

- **WHEN** a test's server, or a process in its process group, does not exit after SIGTERM within the stop grace period
- **THEN** its whole process group is killed

#### Scenario: A test restarts its server on the same root

- **WHEN** a test stops its server and starts another one on the same temporary root
- **THEN** the root and its data survive the stop, and the root is removed only after the test

#### Scenario: The root holds a directory without write permission

- **WHEN** a test made a directory under its root read-only and did not restore it before it ended
- **THEN** the root is still removed

#### Scenario: Tests run under a Terminay Server

- **WHEN** the server tests run in a terminal of a Terminay Server whose `TERMINAY_*` settings are in the environment
- **THEN** each test server starts with none of those settings, except any the test sets itself

#### Scenario: A test's terminals

- **WHEN** a standalone-server test that does not ask for its terminals to outlive the server ends
- **THEN** no shell it started is still running

### Requirement: Browser-shell fixture pages are ready before the first navigation

A browser-shell fixture server SHALL compile every module that each page named by its caller loads, including dynamic imports, before it is handed to the caller, so that a first navigation to such a page compiles nothing. The compile SHALL be bounded at 120 seconds, SHALL NOT consume the starting hook's own budget, and SHALL fail the start on any page or module the server cannot serve. Readiness SHALL NOT rely on raising navigation or action timeouts, or on retries.

#### Scenario: First navigation compiles nothing

- **WHEN** a fresh fixture is started for a page and a test navigates to that page for the first time
- **THEN** the fixture server compiles no module during that navigation

#### Scenario: First navigation under load fits the navigation budget

- **WHEN** a fresh fixture is started for a page and a CPU-throttled browser navigates to it for the first time
- **THEN** the navigation completes within the project's configured navigation timeout

#### Scenario: Dynamic imports are ready too

- **WHEN** a named page's modules import another module dynamically
- **THEN** that module is compiled before the fixture is handed to the caller

#### Scenario: A slow compile does not fail the starting hook

- **WHEN** compiling the named pages takes longer than the starting hook's own timeout, but less than the compile bound
- **THEN** the hook's timeout is extended by the bound before the compile and set to its original value plus the compile's duration afterwards, so the hook completes and its remaining steps keep the time they had

#### Scenario: A compile that exceeds its bound fails fast

- **WHEN** compiling the named pages takes longer than 120 seconds
- **THEN** the compile is aborted, the fixture server is closed and starting the fixture fails

#### Scenario: A compile error fails fast

- **WHEN** the fixture server answers a module of a named page with a server error
- **THEN** the fixture server is closed and starting the fixture fails with an error naming that module

#### Scenario: An outdated optimized dependency is walked again

- **WHEN** the fixture server answers a module with an outdated-dependency error while it finishes optimizing a dependency
- **THEN** the compile walks the named pages again and the fixture starts once every module is served

#### Scenario: A misnamed page fails fast

- **WHEN** a caller names a page, or a page names an entry script, that the fixture server does not serve
- **THEN** the fixture server is closed and starting the fixture fails with an error naming that page or script

#### Scenario: Global setup starts a fixture without pages

- **WHEN** global setup starts a fixture to build the dependency cache, naming no pages and outside any test
- **THEN** the fixture compiles nothing ahead and no timeout is changed

### Requirement: Every script test runs in pull-request CI or is quarantined

Every `scripts/**/*.test.mjs` file SHALL be run by a pull-request workflow or listed in `scripts/script-test-quarantine.json`. A file is run when a `run:` command of such a workflow names it or a matching glob, directly or through the npm scripts, Turbo tasks, runner files and Dockerfiles it reaches. A contract test run in pull-request CI SHALL fail and name every script test that is neither.

#### Scenario: A new script test is not wired in

- **WHEN** a pull request adds `scripts/new-guard.test.mjs` and no pull-request workflow command reaches it
- **THEN** the contract test fails and names `scripts/new-guard.test.mjs`

#### Scenario: A test reached through npm scripts

- **WHEN** a workflow runs `npm run smoke`, and `smoke` runs `npm run test:x`, which names `scripts/x.test.mjs`
- **THEN** the contract test counts `scripts/x.test.mjs` as run

#### Scenario: A test reached through a runner file or Dockerfile

- **WHEN** a workflow runs `sh scripts/run-x.sh`, which runs `"$(dirname "$0")/x.mjs"`, which names `scripts/sub/x.test.mjs`; or builds a Dockerfile whose steps name a test
- **THEN** the contract test counts that test as run

#### Scenario: A test reached through a glob

- **WHEN** a script runs `node --test scripts/area-*.test.mjs`
- **THEN** every existing `scripts/area-*.test.mjs` counts as run

#### Scenario: A test only a non-pull-request workflow runs

- **WHEN** a script test is named only by a workflow that triggers on push, tags, a schedule or dispatch
- **THEN** the contract test fails for it unless it is quarantined

### Requirement: Each quarantined script test has a reason

Each entry of `scripts/script-test-quarantine.json` SHALL map an existing script test that no pull-request workflow runs to a non-empty reason. The contract test SHALL fail and name the entry when its reason is empty, when its file does not exist, and when a pull-request workflow runs its file.

#### Scenario: A quarantined test with a reason

- **WHEN** an unreached script test is listed with the reason that it needs a packaged macOS application
- **THEN** the contract test passes for it

#### Scenario: A quarantine entry without a reason

- **WHEN** an entry maps a file to an empty or blank reason
- **THEN** the contract test fails and names that entry

#### Scenario: A quarantine entry for a missing file

- **WHEN** an entry names a file that does not exist
- **THEN** the contract test fails and names that entry

#### Scenario: A quarantined test that a pull-request workflow runs

- **WHEN** a pull-request workflow reaches a quarantined file
- **THEN** the contract test fails and names that entry

### Requirement: Script-test jobs are bounded and fail on any failure

Each CI job that runs script tests SHALL have a time limit of five minutes, SHALL run every test file with a per-test timeout and forced exit, and SHALL fail when any test file fails or stalls.

#### Scenario: A failing script test fails its job

- **WHEN** one file run by a script-test job fails
- **THEN** that job fails

#### Scenario: A stalled script test

- **WHEN** a test in a script-test job never finishes
- **THEN** its per-test timeout fails it, and the job fails within its five-minute limit

### Requirement: A server-core test file that hangs while exiting fails fast

On Linux, `@terminay/server-core`'s `test` and `test:ci` scripts SHALL watch each test-file process from outside once it begins to exit, learning of its end from the process itself and using a one-shot 30-second deadline, never a periodic check. A process still running at the deadline SHALL be killed so its file fails, after the log names it and lists each thread's state and wait channel, with a native stack when a debugger can attach in bounded time.

#### Scenario: A file deadlocks in process exit

- **WHEN** a server-core test file's tests all pass and its process then never finishes exiting
- **THEN** about 30 seconds later the log lists that process's threads with their states and wait channels, the process is killed, and the test run fails naming that file, well before the job timeout

#### Scenario: No debugger can attach

- **WHEN** a test-file process hangs while exiting on a runner without `gdb`, or where tracing is refused
- **THEN** the thread states are still logged and the process is still killed at the deadline

#### Scenario: A file exits normally

- **WHEN** a server-core test file's process exits promptly, whether its tests passed or failed
- **THEN** the watchdog prints nothing and the file's result is unchanged

#### Scenario: A test forks a Node child

- **WHEN** a server-core test forks a Node child process, from any working directory
- **THEN** the child starts without loading the watchdog

### Requirement: E2E tests pass on the first attempt

The E2E suite SHALL run with no test retries, in CI and locally. A test that fails on its only attempt SHALL fail its shard. A test SHALL NOT retry its own assertions or actions in a loop to absorb a race. It MAY wait for the state its next step requires.

#### Scenario: A test fails once

- **WHEN** an E2E test fails on its first attempt in CI
- **THEN** its shard fails, and no retry runs

#### Scenario: The configuration allows no retries

- **WHEN** the Playwright configuration is loaded with or without `CI` set
- **THEN** its retry count is zero

### Requirement: A scheduled flake hunt finds intermittent failures

A scheduled workflow SHALL run the complete E2E suite on `main` at least once a day, repeating every test three times with no retries, divided into balanced shards. It SHALL fail when any repetition of any test fails, and SHALL list each such test with the number of repetitions it failed.

#### Scenario: A rare flake

- **WHEN** one of three repetitions of a test fails in the scheduled run
- **THEN** the run fails and lists that test with one failed repetition

#### Scenario: A stable suite

- **WHEN** every repetition of every test passes
- **THEN** the scheduled run succeeds

### Requirement: Every requirement names its tests or is a listed gap

A test file SHALL declare each main-specification requirement it verifies with a comment of the form `@covers <capability>: <Requirement title>`, naming the requirement as its `### Requirement:` heading reads. A requirement is covered when at least one test file under `e2e/`, `scripts/`, `src/`, `electron/`, `packages/`, `apps/` or `extensions/` declares it. Every requirement that is not covered SHALL be listed under its capability in `openspec/coverage-gaps.json`. A checker run by the specification-checks job SHALL fail, naming each offender, when a declaration names a capability or requirement that does not exist, and when a requirement is neither covered nor listed. The checker SHALL need no dependency install or build.

#### Scenario: A covered requirement

- **WHEN** `e2e/bots.spec.ts` contains `@covers terminay-bots: Bot creation` and `terminay-bots` has that requirement
- **THEN** the checker counts the requirement as covered

#### Scenario: A stale declaration

- **WHEN** a requirement is renamed and a test still declares its old title
- **THEN** the checker fails and names the file and the unknown title

#### Scenario: A new requirement without a test

- **WHEN** a change adds a requirement to a main specification, no test declares it, and the gap list does not list it
- **THEN** the checker fails and names the requirement

### Requirement: The coverage gap list only shrinks

The checker SHALL fail, naming the entry, when `openspec/coverage-gaps.json` lists a requirement that a test declares, or a requirement or capability that does not exist. On a pull request it SHALL also fail when a capability lists more gaps than the base branch's list does. It SHALL print the number of covered and uncovered requirements per capability.

#### Scenario: A gap gets a test

- **WHEN** a test is added that declares a requirement the gap list still lists
- **THEN** the checker fails until the entry is removed

#### Scenario: A new requirement is listed instead of tested

- **WHEN** a pull request adds a requirement and lists it in the gap list rather than adding a test
- **THEN** the checker fails, naming the capability and the requirement

#### Scenario: A removed requirement stays listed

- **WHEN** the gap list names a requirement that no specification has
- **THEN** the checker fails and names the entry

### Requirement: CI reports its critical path

Every pull-request and `main` CI run SHALL end with a report job that runs after every other job, whatever their results. It SHALL compute the run's queue-excluded execution critical path from the jobs' start and completion times and the workflow's job dependencies, print that path, its jobs and their durations, and compare it with 300 seconds. A path of 300 seconds or more SHALL produce a warning, not a failure.

#### Scenario: A run within budget

- **WHEN** every job has finished and the longest dependency chain's summed execution time is 260 seconds
- **THEN** the report prints that chain and says it is within the 300-second budget

#### Scenario: A run over budget

- **WHEN** the longest chain's summed execution time is 340 seconds
- **THEN** the report warns, names the chain and its slowest job, and the run's result is unchanged

### Requirement: A width cap fails CI
CI SHALL run a width-cap job on every run of the CI workflow, whatever the change touched. It SHALL fail when any source or test of the app, the design system, the kitchen sink or the hosts' pages caps a width, naming each file, line and cap, with no list of allowed files or counts. The job SHALL wait on no other job, SHALL need no dependency install, build or Docker, and SHALL have a hard five-minute limit.

#### Scenario: A change adds a cap
- **WHEN** a pull request adds `max-width: 640px` to a stylesheet
- **THEN** the width-cap job fails and names the stylesheet and the line

#### Scenario: A clean change
- **WHEN** no source caps a width
- **THEN** the width-cap job passes

#### Scenario: A docs-only change
- **WHEN** a pull request touches only documentation
- **THEN** the width-cap job still runs

### Requirement: Optional E2E review images

E2E helpers for review galleries SHALL omit optional captures when the runner discards passing output. An explicit review run SHALL keep the images. Checks that consume pixels, layout assertions and failure screenshots SHALL run regardless of gallery settings.

#### Scenario: Routine verification

- **WHEN** a test that offers a review gallery runs with failures-only retention
- **THEN** it exercises the same UI and checks its assertions without writing the optional gallery

#### Scenario: Capturing a gallery

- **WHEN** the operator requests review images
- **THEN** the runner retains the gallery from a passing test
