# Tasks

## 1. Reproduce

- [x] 1.1 Add a test to `packages/server-core/test/automation-executor.test.mjs` that fires a run-command automation twice for one subject terminal inside its cooldown and asserts the second event starts no run, plus a prompt-agent case. Verify it FAILS on the unchanged code: build with `npx turbo run build --filter=@terminay/server-core...`, then from `packages/server-core` run `node --test --test-force-exit --test-timeout=120000 --test-name-pattern="loop guard applies to run-terminal" test/automation-executor.test.mjs` and see the second event return a `running` entry instead of being suppressed.

## 2. Implement

- [x] 2.1 In `packages/server-core/src/automationService/executor.ts`, move `begin()` above the home-folder resolution in `startCommand` and arm `guard()` for a terminal subject immediately before it, so the run is recorded and its cooldown set before the first `await`; the home, space-unavailable, and space-full exits then complete the already-recorded run instead of logging a fresh finished entry. In `packages/server-core/src/automationService/runLog.ts`, make `record()` keep the higher `suppressedEvents` when it replaces an existing run, as it already merges `openedSessions`, so a stale entry cannot drop a count. Verify by building (`npx turbo run build --filter=@terminay/server-core...`) and running `node --test --test-force-exit --test-timeout=120000 --test-name-pattern="loop guard applies to run-terminal" test/automation-executor.test.mjs` from `packages/server-core`; the test from 1.1 passes.
- [x] 2.2 Add a test that two events for one terminal that arrive together start exactly one run and count the other as suppressed, and one that a manual run arms the cooldown for a trigger that follows. Verify with `node --test --test-force-exit --test-timeout=120000 --test-name-pattern="loop guard" test/automation-executor.test.mjs` after rebuilding.
- [x] 2.3 Confirm the action-kind semantics in `guard()` are untouched: a subject-terminal action keeps its five-second minimum, a run-terminal action uses the configured cooldown, and `0` still disables the guard. Verify by extending the test from 1.1 with a zero-cooldown run-terminal case and the existing loop-guard tests in the same file.
- [x] 2.4 Confirm a start already known not to run (concurrency, schedule overlap, disposed, or full space) arms nothing, so it cannot throttle later events. Verify with a test asserting a suppressed-then-allowed sequence across such a skip.

## 3. Verify

- [x] 3.1 Build first, then run the package suite bounded: `npx turbo run build --filter=@terminay/server-core...` and `node --test --test-force-exit --test-timeout=120000 test/automation-executor.test.mjs` from `packages/server-core`; all tests pass.
- [x] 3.2 Run `node scripts/spec-coverage.mjs` and confirm the Loop guard requirement is covered and nothing regressed.
- [x] 3.3 Run `openspec validate --all` (and `--archived`) with no new errors.
