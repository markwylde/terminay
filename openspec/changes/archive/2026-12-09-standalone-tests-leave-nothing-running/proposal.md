## Why

Running the server test suite on a developer machine or CI host slowly breaks that machine for every later run. When a standalone-server test times out and `--test-force-exit` ends its process, or its runner is stopped, the server it started keeps running for good, reparented to init. So does the server desktop that server started: its holder, the display server and a whole XFCE session. One host had 21 such servers 14–15 hours later. Together they held all 128 of the account's inotify instances, which caused about 100 `EMFILE` failures and 120 s timeouts in unrelated watcher tests (issue #786).

The cause is how the tests clean up. Each standalone test spawns `dist/cli.js start` itself and stops it in a `finally` block or after-hook. A `finally` that follows an `await` the test runner abandoned at its timeout never runs. No cleanup at all runs when the runner process is signalled. The desktop holder is detached by design, so it outlives the server that started it. It ends only when its directory is removed, and that removal was part of the cleanup that never ran.

## What Changes

- A shared test helper, `apps/terminay-server/test/fixtures/standalone-server.mjs`, starts every long-running standalone server the server tests need. The test passes it the CLI arguments, and `standaloneStartArgs()` builds the common ones. It:
  - starts the server as the leader of its own process group;
  - stops it on request (SIGTERM, then SIGKILL to the group after a grace period) while keeping the root, so a test can restart on the same data. After the test it stops the server and removes the test's temporary root, including directories the test made read-only;
  - on the process's `exit`, and on `SIGINT`, `SIGTERM` and `SIGHUP`, synchronously SIGKILLs every server group still running and removes every root it still holds. Removing the root makes the detached desktop holder end its desktop within seconds;
  - keeps a small reaper process in a group of its own. It does the same once the test process is gone, even after `SIGKILL` of that process or its whole group;
  - starts the server without the inherited `TERMINAY_*` settings of any Terminay Server the tests themselves run under. Otherwise a test server would bind that server's health port or use its sockets;
  - turns the terminal session holder off (`TERMINAY_SESSION_HOLDER=0`) unless a test asks for it. Otherwise a test's terminals would outlive it for the holder's unattached limit.
- Every test in `apps/terminay-server/test/` that starts a long-running server uses the helper instead of its own `spawn`/`finally`. Tests that turn the server desktop off keep calling `withoutServerDesktop`. The helper does not change whether the desktop runs.
- A regression test, `apps/terminay-server/test/standalone-force-exit-cleanup.test.mjs`, runs a standalone test that hangs under its own `node --test --test-force-exit` runner. It ends that test by timeout, by `process.exit()` before the test's cleanup, by SIGTERM to the runner, by SIGINT and SIGHUP to the test process, and by SIGKILL to the runner's whole group, then asserts that no process started under the test's root is still running.
- No product behaviour changes. The server, its desktop holder and its session holder are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds a requirement that standalone-server tests in `apps/terminay-server/test/` leave no server, desktop or terminal process running once they end, however they end.

## Impact

- `apps/terminay-server/test/fixtures/standalone-server.mjs` (new), `fixtures/leftover-processes.mjs` (new), `fixtures/force-exited-standalone.mjs`, `fixtures/reaper.mjs`, `fixtures/stand-in-server.mjs` and `standalone-server-helper.test.mjs` (new), `standalone-force-exit-cleanup.test.mjs` (new).
- Eight test files move to the helper: `standalone-server-desktop`, `standalone-pixel`, `standalone-settings-migration`, `standalone-storage-failure`, `standalone-restored-project-files`, `standalone-mcp`, `standalone-pairing-handoff` and `hosted-pairing-approval-flow`. The `--pairing` lookups and the start that must fail also go through the helper, in case a regression keeps them running. `spawnSync` and `--version` invocations are unchanged.
- Out of scope, and to be filed separately: standalone servers started by tests in `scripts/` and `e2e/`.
- No change to `electron/`, `src/`, the server, the protocol, or CI workflow files. The new test runs in the existing server test job and adds about 60 s. It is skipped on other platforms because it reads `/proc`.
