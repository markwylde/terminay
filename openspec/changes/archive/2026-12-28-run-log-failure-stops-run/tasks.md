## 1. Tests

- [x] 1.1 Regression tests tagged `@covers automations: Run command action`: the run log write fails after spawn (keep terminal off and on), and the write is still pending when the limit elapses; also a disk that stays full and a failed panel creation. Verify: all fail on unchanged code.

## 2. Executor

- [x] 2.1 Arm the maximum-duration timer before the run log write (right after the spawn) and report `timedOut`/`stopped` from the catch. Verify: the pending-write test passes.
- [x] 2.2 Kill a created session in the catch (dropping the panel branch's own kill); on exit unmark it and close its panel unless kept; link a kept panel. Verify: the failed-write tests pass.

- [x] 2.3 Review fixes: the exit ends a failed run, and the limit is cleared when the command exits. Verify: the ignored-close, fast-exit and no-panel tests pass.

## 3. Checks

- [x] 3.1 build server-core's dependencies, server-core tests and typecheck, lint, `openspec validate --all`, `node scripts/spec-coverage.mjs`, `node --test --test-force-exit --test-timeout=120000 scripts/spec-task-links.test.mjs`. Verify: all exit 0.
