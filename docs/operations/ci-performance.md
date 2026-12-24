# CI readiness and performance

The target is an execution critical path below 300 seconds, excluding runner
queueing. Count job setup, cold downloads/cache work, tests, artifact transfers,
reporting and teardown within each job's start-to-completion duration. Sum those
durations along dependency chains and take the longest path; do not sum parallel
jobs or subtract overlapping queue waits from one wall-clock total. Report the
original creation-to-green elapsed time and queue waits alongside that metric.
Every required check must still succeed or be legitimately skipped.

Every green pull-request run measures this itself. The `Critical path` job
(`scripts/ci-critical-path.mjs`) prints the chain and its seconds. It adds a
warning annotation when the chain reaches 300 seconds, and never fails the run.

The owner accepted the observed improvement and disclosed variation: run 25369
has a qualifying 288-second execution path, while latest run 25375 has a
391-second execution path and misses the target. This is not a guarantee that
every run completes execution or end-to-end feedback within five minutes.
Dedicated runners were rejected; infrastructure PR 49 was closed without
deployment. Canonical status evidence comes from Gitea, not the GitHub mirror.

| Run | Actual creation to green | Execution critical path | 300s execution target |
| --- | ---: | ---: | --- |
| 25305 baseline | 1,169s | 513s (8m33s), image → E2E 3/18 | miss |
| 25369 | 1,084s | 288s (4m48s), producer 191s + systemd 97s | pass |
| 25375 latest | 412s | 391s (6m31s), producer 284s + systemd 107s | miss; variation accepted |

All three reports retain their original elapsed times. The owner accepted the
result after the latest miss was disclosed and requested wrap-up, not further
performance work. Final head checks, verification and archive are separate steps.

## Capture and report

Use the read-only `scripts/ci-run-timing.mjs` CLI with Node 24.15.0. It prints
JSON to stdout, so the caller chooses whether and where to save evidence:

```sh
timeout 60 node scripts/ci-run-timing.mjs capture.json > report.json
timeout 180 node scripts/ci-run-timing.mjs --fetch markwylde/terminay 25305 requirements.json > report.json
```

The fetch mode uses authenticated `tea api` GET requests, bounded to 20 seconds
per request. It reads every page until an empty page, allowing for server page
size caps, and rejects evidence exceeding its twenty-page safety limit.
It does not mutate runs, statuses or runners. The output is the report; preserve
raw API captures separately when reproducibility is required.

A captured envelope has this shape (the names here are illustrative):

```json
{
  "run": {
    "id": 123,
    "head_sha": "abc",
    "run_attempt": 1,
    "created_at": "2026-11-14T14:00:00Z",
    "completed_at": "2026-11-14T14:04:00Z",
    "status": "completed",
    "conclusion": "success"
  },
  "originalCreatedAt": "2026-11-14T14:00:00Z",
  "requiredStatuses": ["CI / Build E2E image (pull_request)"],
  "dependencies": {"Build E2E image": []},
  "jobs": [{
    "name": "Build E2E image",
    "status": "completed",
    "conclusion": "success",
    "run_attempt": 1,
    "started_at": "2026-11-14T14:00:10Z",
    "completed_at": "2026-11-14T14:03:50Z"
  }],
  "statuses": [{
    "context": "CI / Build E2E image (pull_request)",
    "status": "success",
    "updated_at": "2026-11-14T14:03:50Z"
  }],
  "attempts": [{"attempt": 1, "conclusion": "success"}],
  "fleet": null,
  "cacheConditions": null
}
```

`jobs` may also be the API's `{ "jobs": [...] }` wrapper. Status records accept
Gitea's `status` field or `state`. The requirements file for fetch mode contains
`requiredStatuses`, `dependencies` and any preserved `originalCreatedAt`,
`attempts`, `fleet` or `cacheConditions` metadata. List every required context
from the workflow and repository policy; deriving requirements only from
statuses already present would hide a missing check. Context strings include
the event suffix, and matrix shards each have their own context.

Readiness needs a completed successful/skipped run, every captured job
completed successfully/skipped, and every explicitly required status
successful/skipped. The most recent status for each context wins. The report
uses the last completion among jobs, required statuses and the run itself.
An absent requirement set cannot prove readiness. Do not supply a partial job
capture as evidence of the complete run.

Dependency mappings use job display names and list direct prerequisite display
names, expanding matrix jobs individually. An empty list explicitly marks a
root job. Only a complete successful prerequisite set on a first attempt lets
the tool calculate dependency wait and subsequent runner admission wait.
Unspecified or unresolved dependencies produce `null`, not a guessed queue.
Execution includes the whole job from its start through its completion. The schema-2 report
uses `budgetMetric: execution-critical-path`, `executionCriticalPathSeconds`
and `executionCriticalPathJobs`; `meetsBudget` compares that complete path with
300 seconds. `creationToGreenSeconds` and `creationMeetsBudget` retain the
separate actual-elapsed result. `executionCriticalPathValid` is false when the
required dependency/timestamp evidence cannot establish the path; incomplete
readiness or ambiguous evidence cannot prove an execution-budget pass.

## Retries and comparisons

Save original creation time and each attempt's raw evidence before requesting
a retry. Gitea can rewrite job `created_at` and `run_attempt` while preserving
successful jobs' earlier start/completion timestamps. A later shard start may
be a retry, rather than an original scheduling delay. For retry snapshots the
CLI requires independently preserved `originalCreatedAt` to calculate elapsed
time and leaves inferred queue waits unknown. Supply `attempts` to retain
previous failures; otherwise the report warns that history is incomplete.

Run 25305 provides a first-attempt baseline: creation at 14:09:45 UTC and final
completion at 14:29:14 UTC on 2026-11-14, or 1,169 seconds. The image producer
waited 484 seconds and executed for 48 seconds. The image completed at 14:18:37;
the last shard started at 14:22:31, another 234 seconds later. Run 25316's shard
3 start at 14:57:19 belongs to attempt 2 and must not be presented as a queue
from the image's earlier completion.

## Runner capacity and isolation

The intended fleet has thirteen Linux workers (eight on `pop-os`, five on
`home3`), one macOS worker and one separately labelled GPU worker. The owner
confirmed the Linux fleet was deliberately reduced on 2026-10-18 (commit
`7d62b81`); the seven old registrations were stale and have been removed.
They were not lost capacity and restoring them is not part of this plan.
A fresh `/admin/actions/runners` observation on 2026-11-14 lists all thirteen
Linux workers online, plus online macOS and GPU workers. Twelve Linux workers
were busy and one idle at that instant; availability changes with live work.
The GPU label does not provide `ubuntu-latest` capacity. Query instance-level
fleet state with `tea api` when authorized; repository-local runners may be empty.

Optimize scheduling and total work for these thirteen Linux slots. Fifteen
shards can still need more than one scheduling wave when other jobs occupy
slots. Start shared-image producers early, shorten long jobs and balance actual
shard durations; measure execution paths, queues and actual full readiness time.

Keep one job per isolated Docker store. The cleanup script prunes stopped
containers and images globally inside that store; raising concurrency against
a shared store can destroy another job's resources. Do not treat stale
registrations as a reason to expand the fleet or require host access.

Compare fresh runs with all required statuses read back on the exact head SHA.
Record worker availability, overlap with other runs and cache conditions.
Keep misses in the evidence instead of selecting only warm, uncontended runs.

## Standalone systemd restart fixture

`node scripts/standalone-systemd-restart.mjs --archive ARCHIVE` builds the
`Dockerfile.systemd-test` runtime image once, then runs A, B and C concurrently
in separate privileged systemd containers. Each gets its own copied archive,
CLI and driver. No scenario shares a service unit, data root or mount namespace
with another. Failure stops sibling processes and removes their containers;
`TERMINAY_SYSTEMD_KEEP=1` deliberately retains containers for diagnosis.
The exported `runSystemdRestart` function still supports serial scenarios in
one container for callers that need that form.

The small image build context contains only the Dockerfile. Its dependency
layer and tag depend on the Dockerfile and Debian base reference, including
the internal mirror when configured. Package installation runs during image
build rather than at every container boot. A new worker or a pruned layer pays
that cold build cost and it remains part of readiness. Do not report the cache
optimization as a proven five-minute run without fresh Gitea evidence.

## Workspace execution evidence

The full 31-task workspace gate passed locally in 357.842 seconds on overlay
storage and 185.967 seconds with an executable 2 GiB tmpfs for disposable test
roots. Peak observed use was 358 MiB. Gitea run 25343 completed the workspace
job in 172 seconds, including job setup and teardown. These are individual gate
measurements, not evidence that the complete run meets the readiness target.

Production UI bundles use explicit Turbo inputs and workspace dependencies.
Release staging runs after restoration; native outputs retain their platform
provenance checks. Browser optimizer reuse additionally keys the absolute
checkout root and runtime, and validates metadata and referenced chunks.
Pinned Electron packaging downloads persist in a platform-specific Docker
volume; cold downloads still count toward the budget.

## Official container smoke

The local four-case image smoke proves pairing, approval, reconnect,
advertised/derived routing, a negative network control and sustained
connections. Its bare case also describes the installed upgrade mechanism
with the release service deliberately unreachable, asserting that lookup
failure is reported without hiding the available local upgrade capability.
Both GitHub's API and its HTML fallback are refused by that case's container
host mapping. The optional `--only upgrade` case retains real published-release
discovery and installation; it is explicitly network-dependent.

Image assembly consumes the standalone builder's fully validated and normalized
`--output-tree` result directly. Release archive callers keep deterministic
compression and archive digests. The direct image path avoids compressing a
temporary archive only to extract it into the same build stage. Image builds
may use the signed internal Turbo cache through ephemeral BuildKit secrets;
the credentials are not copied into the image.

## Linux pull-request dependency installs

Six Linux jobs use `$RUNNER_TOOL_CACHE/terminay-npm` for npm downloads.
Gitea mounts the tool cache at `/opt/hostedtoolcache` on each runner. It
rejected the custom volume in run 35806, so all six jobs fetched the same
869 tarballs each. The first install on each runner populates its own cache.
Later jobs verify tarballs against the lockfile and install fresh
`node_modules`. No cache archive or upload is involved.

The installer logs the cache directory and the number of tarball GETs per
`npm ci` attempt. Expect zero GETs on a fully warm install. A log line
saying `cache hit` alone is inconclusive because npm can still fetch that
tarball later in the same install.

`sh scripts/install-ci-dependencies.sh` pins npm only when its version differs
from 12.2.1, then performs a real `npm ci` with lifecycle scripts enabled.
It prefers cached downloads, reports fetch and lifecycle timings, limits fetch
retries and bounds npm installation to 120 seconds and each dependency install
attempt to 300 seconds, with a further ten-second termination grace. Install-time
advisory and funding requests are disabled. Required security and boundary tests
are unchanged.
macOS, weekly benchmarks and release workflows retain their existing installers.

## Parallel E2E and archive measurements

Ordinary shards use two workers with separate Xvfb displays, profiles, ports and
renderer copies. Shared-setup files run in declaration order. The native-module
packaging shard uses one worker and is scheduled first by predicted wall time.
A seven-scenario Docker trial passed on first attempts in 78 seconds versus
121.8 seconds of summed test durations. Full-run verification remains required.

A representative 196 MB standalone payload compressed in 2.680 seconds at gzip
level 1 versus 21.937 seconds at level 9, producing 68.48 MB versus 60.19 MB.
CI requests level 1 explicitly; release defaults remain level 9. Tests verify
identical decompressed tar bytes, payload hashes and modes, deterministic gzip
metadata, and reproducibility at both levels.

During dependency installation, node-gyp reuses headers from the actual Node
executable's installation prefix only when `node_version.h` declares exactly
the running major, minor and patch version. Missing or mismatched headers keep
the normal pinned-download path. `npm_config_nodedir` is scoped to the install
child; it is not exported to later Electron rebuilds, which select Electron's
own headers. The floor image applies the same exact-version check.

Run 25350 (head `6932bf63`) finished all eighteen E2E shards, workspace tests,
packaged platform checks, floor/systemd checks and container scenarios
successfully. The run failed its fast gate on a stale assertion that rejected
the new daemon-owned tool-cache volume; the assertion is corrected to retain
the prohibition on repository bind mounts. This run took 819 seconds from
creation to completion and is an elapsed-time miss under the former queue-inclusive rule. Its E2E image took 377 seconds
and several Linux dependency installs took about four minutes. It must not be
used as evidence of a five-minute green run.

## Linux artifact producer and independent consumers

Two producers build the Linux distributables in the floor environment, in
parallel. `Build Linux standalone archive (linux-x64)` builds the standalone
archive; `Build Linux AppImage (linux-x64)` builds the AppImage. Each records
its SHA-256 digest and uploads one revision-named artifact, copying only the
distributable bytes out of Docker. `Standalone systemd restart (linux-x64)`
needs only the archive, so it starts as soon as the archive is uploaded.
`Linux glibc floor (linux-x64)` needs both. `Desktop setup under systemd` runs
as its own job, with no producer. Each consumer checks the digests it was handed
before use. Readiness requires every producer and consumer to succeed.

The final local workspace concurrency comparison capped server-core at six test
files: all 31 tasks passed in 168.502 seconds, with core tests in 70.812 seconds.
Both watcher responsiveness assertions retain their 250 ms limit and the wide
directory fixture retains all 30,000 files. A four-file trial slowed core tests
to 138.84 seconds and is not the selected configuration.

## Bot production-image build cache

The bot MCP CI driver may use `TERMINAY_BOT_MCP_IMAGE_CACHE` as an internal
registry repository for disposable build cache. Its key binds the complete
production context fingerprint, generated Dockerfile (including the CI mirror)
and actual Docker daemon architecture. A pulled cache must report the expected
platform and production fingerprint. The driver still builds the original
production Dockerfile with that image as BuildKit `--cache-from` and runs every
agent, desktop, source and MCP ownership suite. It never caches test success.
Only after all suites pass does it publish the resulting image with inline
build-cache metadata. Production bots keep their local-only image build path.

A cache miss still pays for the full production desktop image and counts toward
the run budget. Run 25353 spent 96.3 seconds installing system packages and
176.3 seconds installing pinned creative applications and browser tooling;
downloading the creative packages itself took only 16 seconds. The bottleneck
was installation, so parallel downloads would not remove most of that cost.
Actual registry transfer/cache-hit performance requires a subsequent CI run.

Run 25353 (head `93c066f7`) verified the cache and isolation rollout: Linux
installs took 19–24 seconds, the E2E image took 58 seconds, and official-image
smoke took 173 seconds. Every E2E shard passed, finishing 412 seconds after
creation. The workspace gate failed its unchanged responsiveness assertion;
the six-file concurrency fix was then verified locally. Systemd ran for
129 seconds after waiting 495 seconds beyond its floor dependency. Another
main run began at 16:05:22 UTC, two minutes into this run, followed by another
PR; shared-fleet contention remains visible in original elapsed evidence. Final completion was 16:17:49
UTC, 867 seconds after creation, so this remains a failed run and an elapsed-time miss under the former budget rule.

The parallel systemd driver prepares its source-channel test archive once in
the parent using gzip level 1. Before host extraction it rejects unsafe tar
paths, duplicates, links, special files and special permissions, then validates
the original complete payload, modes and native architecture. Preparation
changes only the manifest's channel to `source`; private provenance binds both
archive digests and both manifests. Each child checks those digests and the
permitted metadata edit before copying the same prepared bytes into its own
container; the in-container driver checks the transferred digest and source
identity again. The parent removes the shared temporary archive after all
children finish or are stopped. Serial API callers retain their existing path.

The allocator now reserves the native-packaging bin at capacity one and assigns
remaining units by predicted completion time at each bin’s worker capacity.
On run 25350 evidence this reduces the native bin from about 165 to 85 seconds
and keeps ordinary bins near 85 seconds, with exactly-once native selection
validated for all 718 identities. A pull request runs the suite in one job of eight workers (ADR-0234); the flake hunt keeps fifteen shards of two.

Most of a light desktop test used to be Terminay starting: about 2.3 seconds of
hooks and 2.9 CPU-seconds each. The specs in `e2e/support/shared-app-specs.ts`
take a running app from an earlier test instead, which costs about 0.45 seconds.
Add a spec there when its tests need nothing from the app's launch; tag a single
exception `OWN_APP`. A shard log's `[shared app] closed: ...` lines say when an
app could not be reused and why. Each shard also logs the host's load. What a
host carries is its busy runners times the workers of a shard: in run 35613 twelve
shards of three took 24 CPUs to a load of 100 and 3.6 GiB of free memory, and
tests timed out. The image also holds the suite's listing, so a
shard does not load every spec to deal its share.

For workspace tests that do not depend on Electron, import the fixture
from `e2e/support/browser-workspace.ts` and include the spec in
`browserOnlySpecs` in `playwright.config.ts`. For a file that also checks
native behaviour, use `mixedWorkspaceSpecs` and mark the browser cases
with `browserTest` and the `BROWSER_WORKSPACE` tag. The listing verifier
checks those declarations against Playwright discovery. Up to four workers
each run a standalone server. Each test uses a fresh browser context and real project
operations restore the initial workspace. Keep native launch, settings and
restart coverage in desktop specs. Shared Electron tests start through
`e2e/support/shared-app-main.mjs`, which imports the compiled application
and owns the reset operation (ADR-0235).

Run `TERMINAY_E2E_REVIEW_IMAGES=1 npm run test:e2e -- settings-visual.spec`
to capture a review gallery and retain passing test output. Set
`BOTS_UI_SCREENSHOTS=1` to include optional bot captures. The runner
prints the artifact directory after copying it out of Docker. CI records actions without
a screencast or per-action DOM snapshots and retains failed test output.
Pixel assertions always take their own images.

The built script tests and real WebRTC checks use the same verified Linux
image as E2E. Their local npm commands still build their prerequisites.
`scripts/ensure-ci-e2e-image.sh` checks the content label before reuse and
after a pull. The official server image smoke builds its own Dockerfile.

E2E runs each test once, with no retries: a pass on a second attempt hides an
intermittent failure. CI keeps the failing attempt's trace, screenshot and error
context. The shard log prints each failure's error context and a "Failed tests"
summary. The nightly flake hunt (`.gitea/workflows/flake-hunt.yml`) runs the
suite with `--repeat-each` and finds tests that fail only sometimes. Dispatch it
with `grep` to soak a single test.


Run 25369 (head `550f714f`) is fully green: all 30 required commit statuses
and jobs succeeded, including all 718 E2E cases. Original creation was
2026-11-14 16:41:58 UTC and readiness was 17:00:02 UTC: **1,084 seconds**. Under the former queue-inclusive
rule this was a miss; under the current execution metric its 191 + 97-second
producer/systemd chain is **288 seconds**, a qualifying observation. A main run started six seconds earlier on the shared fleet.
The image waited 153 seconds and then executed in 33 seconds. The producer
executed in 191 seconds; floor and systemd then waited 585 and 587 seconds,
respectively, before executing in 46 and 97 seconds. Both artifact handoff
fixes passed their real runtime probes. Warm bot smoke took 184 seconds
(previous cold run: 521), and official-image smoke took 212 seconds.
Four E2E first attempts recovered on retry; these remain included in timing.

Read-only cluster inspection found 32 CPUs/30 GiB on pop-os and 16 CPUs/28 GiB
on home3. Crucially, nested Docker test containers are not constrained by the
DinD pod's two-CPU limit: their CPU quota is unset and observed throttling is
zero. Increasing that daemon limit would not increase test CPU allocation.
Kubernetes pod metrics also omit these nested containers, so fleet sizing
must consider node and Docker-container measurements. Public Forgejo twins
are separate pools and retain their credential isolation. This inspection led
to infrastructure PR 49, but the owner rejected dedicated runners and that PR
was closed without deployment. The existing shared fleet and ordinary runner
labels remain in use; no dedicated label or repository-variable activation is
part of delivery.

Run 25375 is fully green with all 30 checks successful. Its original elapsed
time is **412 seconds**, and its execution critical path is **391 seconds**
(producer 284 + systemd 107). The producer's increase from 191 to 284 seconds
shows that execution also varies after admission waits are excluded. The owner
accepted this latest miss alongside the earlier 288-second qualifying result.
Retain both observations; do not claim consistent sub-300-second execution or
rewrite run 25369's 1,084-second actual elapsed time.
