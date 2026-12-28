## Reproduction

Baseline: current `origin/main` at `8c92b5102`, Node v24.15.0 on Linux. Only the new regression test was changed before this run; executor source was unchanged.

Setup (both successful):

```sh
export PATH="$HOME/.nvm/versions/node/v24.15.0/bin:$PATH"
timeout 600 env npm_config_nodedir="$(node scripts/node-build-header-prefix.mjs)" npm ci
timeout 600 ~/work/terminay-bin/heavy.sh npx turbo run build --filter=@terminay/server-core...
```

Regression command (exit 1 before the fix):

```sh
timeout 45 node --test --test-force-exit --test-timeout=120000 --test-name-pattern='a scheduled occurrence skips while Run now is committing its first history entry' packages/server-core/test/automation-executor.test.mjs
```

Failing output:

```text
✖ a scheduled occurrence skips while Run now is committing its first history entry (65.343629ms)
ℹ {"runningDuringCommit":false,"first":{"status":"running","sessionId":"exec-server:session:1"},"overlap":{"status":"running","sessionId":"exec-server:session:2"},"liveRuns":2}
ℹ tests 1
ℹ suites 0
ℹ pass 0
ℹ fail 1
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 369.081686

✖ failing tests:

test at packages/server-core/test/automation-executor.test.mjs:692:1
✖ a scheduled occurrence skips while Run now is committing its first history entry (65.343629ms)
  AssertionError [ERR_ASSERTION]: the scheduled occurrence must not start a second live session
  + actual - expected
  
  + undefined
  - 'skipped'
  
      at TestContext.<anonymous> (file:///var/lib/terminay/Documents/Projects/terminay-wt/1717-duplicate-scheduled-run/packages/server-core/test/automation-executor.test.mjs:741:10)
      at async Test.run (node:internal/test_runner/test:1208:7)
      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:385:3) {
    generatedMessage: false,
    code: 'ERR_ASSERTION',
    actual: undefined,
    expected: 'skipped',
    operator: 'strictEqual',
    diff: 'simple'
  }
```

The real first backend commit is held. The test observes the scheduled decision before releasing it. Both real process-backed sessions remain alive when the assertions run.

## After the fix

After rebuilding server-core, the exact same regression command exited 0:

```text
✔ a scheduled occurrence skips while Run now is committing its first history entry (35.566359ms)
ℹ {"runningDuringCommit":true,"first":{"status":"running","sessionId":"exec-server:session:1"},"overlap":{"status":"finished","skipReason":"previousRunStillRunning"},"liveRuns":1}
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 540.185127
```

## Additional validation

All commands exited 0 after rebuilding. The host-wide heavy.sh lock serialized builds and the broader test run.

```sh
timeout 90 node --import ./scripts/test-exit-watchdog.mjs --test --test-force-exit --test-timeout=120000 --test-name-pattern='committing its first history entry|failed initial history commit|failed manual start|pending start does not block|server stops during their log write' packages/server-core/test/automation-executor.test.mjs
# 6 tests passed (the full run below includes shutdown).
timeout 240 ~/work/terminay-bin/heavy.sh node --import ./scripts/test-exit-watchdog.mjs --test --test-force-exit --test-timeout=120000 packages/server-core/test/automation*.test.mjs scripts/automations-model.test.mjs scripts/spec-task-links.test.mjs scripts/spec-coverage.test.mjs
# 131 tests passed, 0 failed, 0 skipped.
timeout 180 ~/work/terminay-bin/heavy.sh npm run typecheck --workspace @terminay/server-core
timeout 90 npm run lint
# Exit 0; repository-wide 220 warnings and 45 informational diagnostics.
timeout 30 node scripts/spec-coverage.mjs
# 2408 of 2684 requirements name a test; coverage gap accounting passes.
```

The unchanged reproduction command above is retained verbatim. Subsequent automation suite runs use the repository exit watchdog as well as both Node test bounds and an outer timeout.

## Final validation on current main

Merged `origin/main` at `60a0e2662` without conflicts and rebuilt the server-core dependency graph (10 successful builds). The incoming automation preset requirement is separate from Schedule trigger; its scenarios and implementation are preserved.

Corrected the targeted filter to explicitly include shutdown, then reran it:

```sh
timeout 90 node --import ./scripts/test-exit-watchdog.mjs --test --test-force-exit --test-timeout=120000 --test-name-pattern='committing its first history entry|failed initial history commit|failed manual start|pending start does not block|a start admitted before the executor is disposed' packages/server-core/test/automation-executor.test.mjs
```

Result: 7 passed, 0 failed. The earlier six-test invocation is kept above as the historical command actually executed; it did not match shutdown.

Reran the broader 240-second test command above after the merge: 132 passed, 0 failed, 0 skipped (including the new model test from main). Requirement coverage passes at 2409/2685. `timeout 60 openspec validate --all` exits 0: 157 passed, 0 failed. Both agy reviews completed successfully.
