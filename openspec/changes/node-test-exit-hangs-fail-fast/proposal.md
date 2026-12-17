## Why

A pull request's Workspace tests job sometimes sits idle until its 10-minute timeout and fails without naming a failing test (#1297). The cause is `packages/server-core/test/bot-sources.test.mjs`. After all its tests pass, the file's process deadlocks inside `process.exit()`. The cause is a Node/V8 shutdown bug that this file's stderr-bounding test triggers often. Locally it hung in 1 of 30 full server-core runs (3 suites at a time) under load. Nothing in CI notices a process stuck while exiting, so the job waits out its whole timeout and the log carries no stack.

## What Changes

- The stderr-bounding test in `bot-sources.test.mjs` writes its ~3 MiB of multibyte stderr in a few large chunks instead of 120,000 small writes. It checks the same bound, the same partial-first-line drop and the same last line, and now also the exact tail. The file no longer ends on a hot, allocation-heavy loop that leaves a concurrent Maglev compile running when it exits.
- A new exit watchdog, `scripts/test-exit-watchdog.mjs`, is preloaded with `--import` by server-core's `test` and `test:ci` scripts, and so loads in each test-file process. On Linux, when a test-file process begins to exit, the watchdog starts a small detached shell that holds a pipe from that process. The pipe closes when the process dies. If it is still open after a one-shot 30-second deadline, the shell prints the process's thread states, plus a native stack when `gdb` can attach. It then kills the process, so the runner fails that file in about 30 seconds instead of at the job timeout. Processes that tests fork never load it.
- A script test drives the watchdog against a simulated exit hang, clean and failing exits, and a forked child, and checks that server-core's scripts load it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds a requirement that a server-core test file that hangs while exiting fails fast with thread diagnostics, rather than holding the Workspace tests job until its timeout.

## Impact

- `packages/server-core/test/bot-sources.test.mjs`: one test writes its input in large chunks; it keeps its assertions and adds an exact-tail check.
- `packages/server-core/package.json`: `test` and `test:ci` add `--import "$PWD/../../scripts/test-exit-watchdog.mjs"`.
- `scripts/test-exit-watchdog.mjs` (new) and `scripts/test-exit-watchdog.test.mjs` (new; listed in `test:scripts`).
- `openspec/specs/pull-request-ci/spec.md` gains the new requirement, synced in the same PR; ADR-0215 and its evidence are added.
- No product code, protocol or Electron boundary changes. CI workflow files are unchanged.
