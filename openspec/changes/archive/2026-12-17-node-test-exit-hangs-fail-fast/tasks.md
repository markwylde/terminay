## 1. Remove the trigger in bot-sources.test.mjs

- [x] 1.1 Rewrite the input of "stderr is bounded while read and a partial first line is dropped". Write 48 filler blocks of about 68 KiB (`String.prototype.repeat`), then 200 distinct numbered lines in five chunks, each smaller than the 4 KiB tail, ending `línea 119999 — ünïcödé\n`. Keep the existing assertions. Add an exact expected-tail assertion, and assert that the 4 KiB cut falls mid-line. Verify: `npx turbo run build --filter=@terminay/server-core...`, then `timeout 120 node --test --test-force-exit --test-timeout=120000 packages/server-core/test/bot-sources.test.mjs` passes.

## 2. Exit watchdog

- [x] 2.1 Add `scripts/test-exit-watchdog.mjs` as described in design.md. It removes its own `--import` from `process.execArgv`, arms only on Linux when `NODE_TEST_CONTEXT` is set, and on `exit` spawns a detached `/bin/sh` that reads a stdin pipe through `timeout "$grace" cat`. When the deadline fires (any `timeout` status but 0, 126 or 127, so GNU's 124 and BusyBox's 143 both count) it prints the pid, each thread's comm, state and wchan, and a stack from `timeout -k 5 20 gdb`, then sends `SIGKILL`. It runs under `set +e` with a minimal environment fixed at load. It never polls (ADR-0028). Verify: task 2.2.
- [x] 2.2 Add `scripts/test-exit-watchdog.test.mjs` with `// @covers pull-request-ci: A server-core test file that hangs while exiting fails fast`. Each run is a bounded nested `node --test --test-force-exit --test-timeout=60000` with the watchdog imported by absolute path, `TERMINAY_TEST_EXIT_GRACE_SECONDS=2`, and a 30 s `timeout` on the spawn. The test asserts that a fixture whose `exit` listener blocks in `Atomics.wait` fails the run within 20 s, names the fixture, and prints `MainThread` with its wait channel. It asserts that a clean fixture and a failing fixture keep their results with no watchdog output. It asserts that a forked child, started from `/`, sees no watchdog in its `execArgv`. It asserts that with no `gdb` on `PATH` the threads are still listed and the file is still killed. Unit tests cover flag removal, grace validation and the shell environment. The nested runner runs in its own process group, killed on failure. Verify: the file passes.
- [x] 2.3 In the same test file, assert that `packages/server-core/package.json` `test` and `test:ci` import `../../scripts/test-exit-watchdog.mjs`. That path needs no shell expansion, so it also works on Windows. Verify: that assertion fails when the flag is removed.
- [x] 2.4 Add the test to `test:scripts` in the root `package.json`. Verify: `timeout 300 node --test --test-force-exit --test-timeout=120000 scripts/script-test-reachability.test.mjs scripts/test-exit-watchdog.test.mjs` passes.
- [x] 2.5 Add the `--import` to server-core's `test` and `test:ci`. Verify: after the build, `timeout 600 npm run test:ci -w @terminay/server-core` passes.

## 3. Specs, ADR and checks

- [x] 3.1 Sync the delta into `openspec/specs/pull-request-ci/spec.md`, as the same PR must. Verify: `node scripts/spec-coverage.mjs` passes, and `openspec validate --all` passes.
- [x] 3.2 Add ADR-0215 to the index in `openspec/adr/README.md`. Verify: the row links to the file.
- [x] 3.3 Run Biome on the changed files (`npx biome check scripts/test-exit-watchdog.mjs scripts/test-exit-watchdog.test.mjs packages/server-core/test/bot-sources.test.mjs`). Verify: it reports no errors.

## 4. Evidence

- [x] 4.1 Re-run the reproduction loop from design.md (10 iterations × 3 parallel full server-core suites, each under `timeout 240`) on the changed code. Compare it with the unchanged-code run. Verify: no run exits 124, and no `bot-sources.test.mjs` process outlives 90 s. Record before and after under "Reproduction" in the PR description.
