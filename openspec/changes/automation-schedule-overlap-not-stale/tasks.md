## 1. Reproduce

- [x] 1.1 Add a regression test to `packages/server-core/test/automation-scheduler.test.mjs` that runs an hourly automation, lets its first run finish while the run-log write of that finish fails once (simulating a full disk), then asserts the next occurrence starts rather than being logged as skipped, tagged `// @covers automations: Schedule trigger`. Verify: after `cd packages/server-core && npm run build`, `node --test --test-force-exit --test-timeout=120000 test/automation-scheduler.test.mjs` fails on unchanged code with `the next occurrence ran after the previous run finished` (1 !== 2); the command and failing output are kept for the pull request.

## 2. Implementation

- [x] 2.1 In `packages/server-core/src/automationService/scheduler.ts`, delete the `inFlight` map, `observeRun`, the `unsubscribeRunLog` field and the run-log subscription in `start()`/`stop()`, and have `runOccurrence` resolve the controller and call `start` without its own overlap check. Verify: `cd packages/server-core && npm run build && node --test --test-force-exit --test-timeout=120000 test/automation-scheduler.test.mjs` reports `2` for `requests.length`, with no `previousRunStillRunning` skip at 11:00.
- [x] 2.2 Remove the obsolete scheduler overlap test ("a schedule never overlaps its previous run: the occurrence is logged as skipped") from `packages/server-core/test/automation-scheduler.test.mjs`, because the rule no longer lives in the scheduler. Verify: the file's remaining tests pass after 2.1.
- [x] 2.3 Add a dedicated scheduled-overlap test to `packages/server-core/test/automation-executor.test.mjs`: start a scheduled run of one automation, start the same automation's schedule again, and assert the second is skipped `previousRunStillRunning`. Tag `// @covers automations: Schedule trigger`. Verify: `node --test test/automation-executor.test.mjs` passes.
- [x] 2.4 Add an executor test that a scheduled run's failing finishing write does not leave it counted in progress, so the next scheduled `start` is admitted, using a run log whose commit fails once. This guards the executor clearing its live run state before the write, on which the fix relies. Verify: with the executor's `running.delete` moved after the write the test fails; as written it passes.
- [x] 2.5 Document the contract on `AutomationRunController` in `packages/server-core/src/automationService/types.ts`, and adjust the `isRunning` comment in `executor.ts` to say the controller, not the scheduler, owns the rule. Verify: `npx tsc --noEmit` for `packages/server-core` is clean.
- [x] 2.6 Sync the delta into the main spec: replace the `Schedule trigger` requirement block in `openspec/specs/automations/spec.md` with the change's MODIFIED version. Verify: `git diff openspec/specs/automations/spec.md` shows only that requirement, and `openspec validate --all` has no error for `automations`.

## 3. Verification

- [x] 3.1 Run `cd packages/server-core && npm run build && node --test --test-force-exit --test-timeout=120000 test/automation-scheduler.test.mjs test/automation-executor.test.mjs test/automation-triggers.test.mjs test/schedule-engine.test.mjs`. Verify: every test passes, including the new ones.
- [x] 3.2 Run `npx turbo run build --filter=@terminay/server-core... && node scripts/spec-coverage.mjs`. Verify: build is clean and spec coverage reports no new gap for `automations`.
- [x] 3.3 Run `openspec validate automation-schedule-overlap-not-stale`. Verify: no error for this change (the unrelated open changes that fail `--all` are untouched).
- [x] 3.4 Run `npx biome lint packages/server-core/src/automationService/scheduler.ts packages/server-core/src/automationService/types.ts packages/server-core/src/automationService/executor.ts packages/server-core/test/automation-scheduler.test.mjs packages/server-core/test/automation-executor.test.mjs`. Verify: clean.

## 4. Pull request

- [ ] 4.1 Commit, push the branch to `origin` (Gitea) and open the pull request with `tea`, body containing `Closes #1061`, the OpenSpec change name, and a Reproduction section with the before (failing) and after (passing) test output. Do not merge. Verify: `tea pr list --repo markwylde/terminay` shows the pull request.
- [ ] 4.2 Wait for CI with `~/work/terminay-bin/pr-wait-ci.sh` and fix failures until every status is `success` or `skipped`. Verify: the final non-empty status list, read back from Gitea, is green.
- [ ] 4.3 After the maintainer merges, archive the change in its own pull request on `issue-1061-archive-automation-schedule-overlap-not-stale` with `openspec archive automation-schedule-overlap-not-stale --skip-specs` (task 2.6 already synced the spec into `main`), left for the maintainer to merge. Verify: `openspec validate --all --archived` passes.
