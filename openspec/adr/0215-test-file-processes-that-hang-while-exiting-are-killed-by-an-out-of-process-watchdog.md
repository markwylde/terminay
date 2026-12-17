# ADR-0215: Test-file processes that hang while exiting are killed by an out-of-process watchdog

Status: accepted
Date: 2026-12-17

## Context

Every `node --test` run uses `--test-force-exit`, so each test file's process ends with `process.exit()`. On Node 24.15.0, `process.exit()` shuts down the V8 platform and joins its worker threads before it tears down the isolate. A worker in the middle of a concurrent Maglev compile can run out of heap at that moment and wait for a main-thread GC that never runs. The process then deadlocks with all its threads in futex waits ([evidence](./evidence/node-exit-maglev-deadlock.md)). The test runner waits on that process indefinitely. Its JavaScript thread cannot write a diagnostic report, and CI only notices at the job timeout (#1297).

## Decision

Server-core's `test` and `test:ci` scripts preload `scripts/test-exit-watchdog.mjs` with `--import` and an absolute path. The test runner passes it on to every test-file process. The module removes itself from `process.execArgv`, so processes that tests fork never load it. It arms only on Linux, and only in test-file processes. When such a process begins to exit, the module starts a detached `/bin/sh` that holds a pipe from it. The pipe's EOF tells the shell the process is gone. The only timer is a one-shot 30-second deadline, consistent with ADR-0028. If the deadline passes with the pipe still open, the shell prints the process's threads with their states and wait channels, plus a `gdb` stack bounded at 20 seconds when a debugger can attach. It then kills the process, and the runner fails that file. The watchdog is test tooling and signals only the process whose pipe it holds.

## Consequences

- An exit deadlock fails one named test file within about 30 seconds and prints thread evidence. It no longer costs a 10-minute job timeout with no stack.
- The watchdog cannot prevent the deadlock. A test that triggers it still fails, so the trigger has to be fixed in the test, as `bot-sources.test.mjs` was for #1297.
- Each test-file process exit starts one short-lived shell.
- Other packages that run `node --test` adopt the watchdog by adding the same `--import`. Until they do, an exit hang there still waits out the job timeout.
