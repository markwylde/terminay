## Context

`.gitea/workflows/ci.yml` is the merge gate (ADR-0010, ADR-0036). It has thirteen jobs, thirty checks once the eighteen E2E shards expand, and no notion of what a change touched. The `pull_request` trigger has no path filter. The `main` push trigger ignores only the spec-progress widget and `README.md`, so that bot's commit does not start a run. The workflow cancels an in-progress run for the same ref, `main` included.

No branch protection on `main` requires named status checks, so Gitea calls a pull request "mergeable" whatever its statuses say. Readiness is read from the commit statuses (AGENTS.md, ADR-0121/0123): every one must be `success` or `skipped`. A check that never reports leaves a pull request pending, which is why the issue rules out `paths-ignore`. Gitea already posts a job skipped by its `if` as a `skipped` commit status. `server-image.yml`'s publish job on PR #1 shows that.

`scripts/*.test.mjs` files that read real repository docs, measured on `main`:

- Build-free and passing: `generate-spec-progress`, `task16-feature-parity-matrix`, `task19-compatibility-matrix`, `task20-matrix-load`, `task39-browser-manager-evidence`, `repository-ownership-release`, `provider-portable-ci`, `advertised-address-documentation`, `hosted-deployment-order`, `e2e-container-contract`, `ghcr-image`. Some already run in `build-and-test`, through `smoke` or `test:release-evidence`. The task-matrix, `task39` and `advertised-address-documentation` tests run in no CI job.
- `release-readiness` reads `docs/operations/` but imports a workspace dependency, so it stays in the fast gate only. That is why `docs/operations/` counts as code (decision 3).
- `active-task-classification` fails on `main` for two reasons: it crashes on an active change that has no `tasks.md` yet (`restart-terminal-in-place`), and it flags `-c.mac.notarize=false` in `three-release-tracks` as an operational gate. Its result depends on the content of other in-flight changes.
- These already fail on `main` and run in no CI job: `spec-task-links` (dead links in archived changes), and `canonical-settings-frame-absence` and `task14-settings-client-path` (stale source assertions). `authenticated-webrtc-release-evidence` needs built packages.
- `openspec validate --specs` passes. `openspec validate --all` fails on fourteen active changes whose MODIFIED deltas no longer match the synced main specs.

`openspec/` is not all prose. `openspec/adr/evidence/` holds `.mjs`, `.cjs`, `.sh`, `.py`, `.json` and `.html` files, and Biome lints the scripts. Across `openspec/` and `docs/` the tracked files are `.md`, `.yaml`, `.png` and one `.svg`, plus those evidence files.

Boundary: this changes only the CI workflow and repository scripts. No product, protocol, Electron-privilege or project/terminal boundary is crossed. The classifier runs on pull-request content but reads only `git diff --name-only` output and a commit status. It executes nothing from the change. The workflow token stays read-only.

## Goals / Non-Goals

**Goals:**
- A docs-only pull request or `main` push finishes in a couple of minutes, with the heavy jobs reported as skipped.
- A change that touches anything else runs the full pipeline as before.
- The specification checks run on every change.
- A contract test keeps the gate on every heavy job and keeps the allow-list narrow.

**Non-Goals:**
- Fixing checks that already fail on `main`: `spec-task-links`, `active-task-classification`, the two stale source assertions, `task20-ci-security` (its three failures predate this change and it runs in no CI job), and `openspec validate --all` on stale active changes. They are recorded in the PR as a follow-up. Gating on them here would turn every PR red.
- Finer-grained selection, such as running only the E2E shards a change affects.
- The other Gitea workflows (`spec-progress`, `ui-adherence`, `benchmarks`, `trigger-release`) and the GitHub mirror's release workflows.

## Decisions

**1. Job-level `if` gated on a `changes` job, not `paths-ignore`.** Each heavy job gets `needs` including `changes` and exactly `if: needs.changes.outputs.code == 'true'`. A job with an existing dependency writes it in flow form beside `changes`: `needs: [changes, linux-artifacts]` and `needs: [changes, e2e-image]`. Those jobs keep the same `if`, so the contract test checks one uniform rule. Rejected alternatives:
- Workflow-level `paths-ignore`: statuses go missing, as the issue warns.
- A separate docs workflow: two workflows would race to post statuses.

**2. A dependency-free Node classifier, `scripts/ci-change-scope.mjs`.** It exports `isDocsOnlyPath(path)`, `classifyChangedPaths(paths)` (returns `{ code, reason }`), `addedActiveChanges(entries)`, and a `decideChangeScope({ event, git, fetchStatus })` core with injected git and HTTP, so tests can drive every branch. The CLI reads `CI_EVENT_NAME`, `CI_BASE_SHA`, `CI_HEAD_SHA`, `CI_BEFORE_SHA`, the server URL, repository and token from the environment. It prints its reason and appends `code=…` and `openspec-changes=…` to `$GITHUB_OUTPUT`. `openspec-changes` lists the active change directories the diff adds: every changed file in them is new. The logic:
- `pull_request`: diff `git diff --name-only BASE...HEAD`. HEAD is `github.event.pull_request.head.sha` and BASE is `github.event.pull_request.base.sha`. The three-dot form diffs from the merge base, so the comparison is right whether Gitea's `base.sha` is the branch tip or the merge base.
- `push`: `before` must be non-zero, present, and an ancestor of HEAD (`git merge-base --is-ancestor`), which rules out a force push or a new branch. The push diffs `before..HEAD`. If that range is docs-only, the classifier walks `before`'s first-parent history, up to 20 commits, and reads each commit's combined status through the Gitea API with the job's read-only token. It skips commits with no statuses, which CI never ran for, such as the spec-progress widget. Gitea computes a combined `state` from one page of statuses (30 by default), and a code commit has more contexts than that, so the classifier reads every page and combines the per-context statuses itself: success only when each one is `success` or `skipped`. It keeps `code=false` only when the first commit with statuses is `success` and the whole diff from that commit to HEAD is docs-only. That closes the hole where `cancel-in-progress` lets docs-only push B cancel code push A's run, which would leave A never verified on `main`. A pending, failed or cancelled predecessor, or an API error, gives `code=true`.
- Any git failure, an unknown event, missing SHAs or an empty path list gives `code=true`.

**3. The allow-list is narrow.** A path is docs-only if it has no `/` and ends in `.md`, or if it starts with `openspec/` or `docs/` (but not `docs/operations/`) and ends in `.md`, `.yaml`, `.png` or `.svg`. Paths containing `..`, a backslash or a leading `/` are code. Everything else counts as code:
- nested Markdown: extension and package READMEs ship in npm `files`, `packages/design-system/rules/*.md` feeds the UI checks, and `tests/fixtures/**.md` are test inputs;
- evidence scripts under `openspec/adr/evidence/`, which Biome lints;
- `docs/operations/` runbooks, whose contents `apps/terminay-cli`'s unit tests and `release-readiness` assert on in the skipped jobs;
- `.txt`, `.html` and `.json`.

`openspec/**.yaml` is safe because only the OpenSpec CLI reads it, and that runs in the always-run job.

**4. An always-run `spec-checks` job with no `npm ci`.** It has `needs: changes` to read `openspec-changes`, and no `if`. Its steps:
- arm the watchdog, check out, and set up Node 24.15.0 (pinned `setup-node`, `package-manager-cache: false`);
- run `npx --yes` with npm's three-retry fetch flags for `@fission-ai/openspec@2.2.0`, bounded by `scripts/run-ci-command.mjs`. It runs `validate --specs`, then `validate <name>` for each active change the PR adds;
- run one bounded `node --test --test-force-exit --test-timeout=120000` through the watchdog shell over the passing build-free tests in Context and the two new tests.

The job sets `timeout-minutes` and `TERMINAY_CI_JOB_TIMEOUT_MINUTES`, like every other job. Validating only the changes a PR adds catches a broken new delta. A code PR that ticks tasks in one of the fourteen stale changes is not failed for that change's deltas. The new tests also join `smoke`, so `npm run test:ci` covers them and the coverage contract in `pull-request-ci` still holds.

**5. Only checks that pass today join the always-run job.** A check that fails on `main`, or whose result depends on other in-flight changes, would turn every docs PR red. Those checks wait for their own fixes and are listed in the PR.

**6. Contract test `scripts/ci-docs-only-gate.test.mjs`.** It slices `ci.yml` by job with the indentation-based helper the other CI contract tests use (no YAML dependency) and asserts:
- `changes` exists with outputs `code` and `openspec-changes` and has no `needs` or `if`;
- `spec-checks` has `needs: changes` and no `if`;
- every other job lists `changes` in `needs` and has exactly the docs-only `if`;
- the `pull_request` trigger has no `paths`/`paths-ignore`;
- `isDocsOnlyPath` accepts fixed docs samples and rejects fixed code samples (source, scripts, workflows, `package.json`, nested READMEs, design-system rules, evidence scripts, traversal, the bare word `docs`).

This test is also the reproduction. On unchanged `main` it fails because no `changes` job exists and every heavy job runs unconditionally.

**7. Existing contract tests follow the new shape, and none is loosened beyond it.**
- `provider-portable-ci.test.mjs`: the job list gains `changes` and `spec-checks` at the top. The "producer is independent" assertion becomes "the producer needs only `changes`". The `needs: linux-artifacts` and `needs: e2e-image` assertions accept the flow form with `changes`. The bot-ownership assertion allows exactly the docs-only `if` and still rejects any other `if` or `continue-on-error`.
- `e2e-container-contract.test.mjs` and `standalone-systemd-restart.test.mjs` get the same `needs` adjustment.
- The new jobs satisfy `task20-ci-security`/`ghcr-image` (reviewed action SHAs, `persist-credentials: false`) and the read-only permissions test unchanged.

**8. ADR-0169 supersedes ADR-0010 and ADR-0036 in part.** Both define the gate as the full job set for every change. Only that scope changes.

## Risks / Trade-offs

- [A docs-only change breaks something only a heavy job catches] → Only prose, YAML and images under three roots are skipped. Tests that read `docs/operations/` run in skipped jobs, so that directory counts as code. Every other test that reads repository docs runs in `spec-checks`, and the next code change runs everything.
- [Gitea evaluates a job's `if` on the runner rather than the server, so a skipped `runs-on: macos` job waits for a Mac runner] → To verify on the demo PR: the macOS smoke and all eighteen shards must reach `skipped` quickly. If they do not, revisit before merge.
- [The `changes` job adds a serial hop before `e2e-image` and `e2e-test`] → It is a plain checkout plus a Node script, with no `setup-node` (the runner image already has Node for JavaScript actions) and no install. It adds a few seconds of execution to the ADR-0123 critical path, and its runner admission wait is excluded from the budget. The full fetch of the ~45 MiB pack takes seconds on the internal Gitea and guarantees the merge base is present.
- [The commit-status API read fails or the token lacks access] → `code=true`: the push runs everything, so the result is still correct and only the optimisation is lost on `main`.
- [`npx` registry download fails] → Three retries with backoff and a bound. A persistent failure fails the job loudly.
- [The `changes` job fails] → Its dependants are skipped and the run is red, because `changes` itself reports failure.

## Migration Plan

Merging the workflow change is the rollout, and reverting the commit is the rollback. Nothing persists outside the workflow and scripts. The first docs-only push to `main` after merge is checked by hand: heavy jobs skipped only if the previous commit was green.

## Open Questions

None remaining. The ADR-0010/0036 scope change is recorded as ADR-0169.
