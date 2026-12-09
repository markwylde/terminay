## Context

Standalone-server tests in `apps/terminay-server/test/` each spawn `node dist/cli.js start …` themselves and stop it in a `finally` block or an after-hook, then remove their `mkdtemp` root. They run under `node --test --test-force-exit --test-timeout=120000` (AGENTS.md).

Three facts combine into the leak in issue #786, each confirmed on this host:

1. When a test exceeds its timeout, the runner abandons the test's pending `await`. A `finally` after that `await` never runs. `--test-force-exit` then calls `process.exit()`. Hooks registered with `t.after` do run on timeout. A `finally` does not.
2. The server is a plain child. Ending the test process does not end it, so it is reparented to init and keeps running.
3. The server desktop's holder is spawned `detached` and outlives its server (ADR-0145 §8). It ends its desktop only when its directory disappears (a 5 s orphan check in `holder.ts`). The cleanup that removes the root is exactly the cleanup that did not run. So the display server and the XFCE session also stay alive indefinitely.

The terminal session holder (ADR-0035) also outlives the server. It is bounded by its unattached limit (5 minutes by default). It is not the leak that broke later runs, but a test's terminals still outlive the test.

## Goals / Non-Goals

**Goals:**
- A standalone-server test leaves no server, desktop or terminal process behind, whether it passes, fails, times out under `--test-force-exit`, or has its process signalled.
- A regression test that fails on the old pattern and passes on the new one.
- Test servers are isolated from a Terminay Server the tests run under. Agents run the suite inside Terminay terminals, which carry `TERMINAY_HEALTH_PORT` and similar variables.

**Non-Goals:**
- Changing the server, the desktop holder or the session holder. Both holders outlive their server on purpose (ADR-0035, ADR-0145).
- Tests outside `apps/terminay-server/test/` (`scripts/`, `e2e/`) and short-lived CLI invocations (`spawnSync`, `--version`, `execFile` of a command that exits).

## Decisions

1. **One shared helper owns the lifecycle.** `test/fixtures/standalone-server.mjs` exports:
   - `spawnStandaloneServer(t, { root, args, env, passphrase })`;
   - `readiness(server)`;
   - `startStandaloneServer(t, options)`, which spawns and then waits for readiness;
   - `standaloneStartArgs({ serverId, root, dataRoot, projectRoot })`, which builds the common `start` arguments.

   The test passes the full argument list. The CLI's option parser takes the first occurrence of a flag, so the helper adds no flags of its own that a test could not override. `passphrase: null` starts a server without descriptor 3. `t` is optional: tests whose own helpers start servers outside a test context still get the process-end hook, and they stop servers themselves. Cleanup is registered before readiness is awaited, so a server that never becomes ready is still stopped. *Alternative:* fix each test's `finally` in place. Rejected: the bug is the pattern itself, and eight copies of it would drift again.

2. **The server leads its own process group** (`detached: true`). `stop()` sends SIGTERM, waits up to a grace period (10 s, `stopGraceMs` to override), then SIGKILLs the whole group. It also SIGKILLs the group after the server exits, to catch extension hosts or anything else it left in the group. `stop()` keeps the root, so a test can restart on the same data. The root is removed after the test. On Windows there are no process groups, so the helper signals the server process itself. *Alternative:* kill only the server PID. Rejected: its children would be orphaned the same way.

3. **A process-end hook covers what `t.after` cannot.** On `exit` the helper synchronously SIGKILLs every running group and removes every root it holds. `--test-force-exit` triggers `exit` through `process.exit()`, and so does any code that calls it before the test's cleanup. On `SIGINT`/`SIGTERM`/`SIGHUP` the helper does the same, then re-raises the signal so the process ends as it would have. A signalled process skips other after-hooks either way, so the helper's hook only adds cleanup. Nothing in the test process runs when it, or its whole process group, is killed outright (`timeout -k`, a cancelled CI job). Because each server leads its own group, a group-wide kill no longer reaches it either. So on POSIX the helper also starts a small reaper, `fixtures/reaper.mjs`, detached in a group of its own. The helper tells it over a pipe which server groups and roots are live. When the pipe ends, which happens however the test process ended, the reaper kills those groups and removes those roots. Once a server has exited and its group has been killed, the helper never signals that group id again, because it may have been reused. Removing the root is what ends the detached desktop holder: it notices its directory is gone and ends its display and session. Removal first makes every directory under the root writable, so a directory a test made read-only does not stop it, and it retries briefly. *Alternative:* find and kill the desktop holder by PID. Rejected: the holder's own orphan check is the product's supported way to end it, and the helper has no record of its PID.

4. **Inherited `TERMINAY_*` variables are dropped** from the server's environment. Then `HOME=root`, `TERMINAY_SERVER_VERSION=test` and `TERMINAY_SESSION_HOLDER=0` are set, and the test's own `env` is applied last. `standalone-storage-failure` already did this by hand. *Alternative:* list the variables to drop. Rejected: new server settings would leak in again.

5. **Session holder off by default.** `TERMINAY_SESSION_HOLDER=0` is the server's existing switch (`sessionHolderEnabled`). A test that opts back in with `TERMINAY_SESSION_HOLDER: '1'` accepts that its terminals outlive the server for the holder's unattached limit. No migrated test opts in.

6. **The desktop stays the test's choice.** Tests that turned the desktop off keep calling `withoutServerDesktop(dataRoot)`. `standalone-server-desktop` still disables its desktop explicitly before stopping. The helper's root removal is the backstop for when that never runs.

7. **The regression test drives a real runner.** `standalone-force-exit-cleanup.test.mjs` spawns `node --test --test-force-exit --test-timeout=40000` on `fixtures/force-exited-standalone.mjs`, with `NODE_TEST_CONTEXT` removed so the inner run is a runner of its own. The fixture starts a server through the helper. If the host has a display server program, it waits for the display server, then records its root and hangs. The outer test ends the fixture six ways: by timeout; by the fixture calling `process.exit()` before any after-hook (which exercises the `exit` hook alone); by SIGTERM to the runner; by SIGINT and SIGHUP to the test process; and by SIGKILL to the runner's whole process group (which leaves only the reaper). The fixture writes its state file atomically. The outer test's own after-hook kills the runner's group and finds the root from that file even if the runner never ended. It then polls `/proc` for any process whose command line, working directory or environment names the root. Its own `t.after` kills anything it finds, so a failing run leaves nothing behind either. The test is Linux-only because it reads `/proc`.

8. **The helper's own contract is tested with a stand-in server.** `standalone-server-helper.test.mjs` runs the helper against a tiny script in place of `dist/cli.js` (an `entry` option). That covers fast and deterministic checks the real server cannot give:
   - SIGTERM-ignoring escalation and group cleanup;
   - failure before readiness, and a server that never prints readiness (a readiness limit, 60 s by default);
   - a server started without a test context;
   - a restart keeping the root;
   - removal of a read-only directory;
   - `TERMINAY_*` stripping and the session-holder default.

Boundary crossed: none in the product. The test code only spawns and signals processes it started, and removes directories it created.

## Risks / Trade-offs

- [A future test spawns a server without the helper] → The `pull-request-ci` requirement states the contract, and the helper's doc comment states why it exists. A mechanical guard is not added: CLI invocations that exit by themselves legitimately spawn `dist/cli.js` directly.
- [The desktop's control socket falls back outside the root when its path would exceed 103 bytes] → Test roots are short `mkdtemp` paths under the system temporary directory, well under the limit. A host with a very long `TMPDIR` could still leak a desktop on the force-exit path.
- [`rmSync` in an `exit` hook slows process exit] → Roots are small temporary directories. This only runs when the test's own cleanup did not.
- [SIGKILL of the group skips the server's graceful shutdown on the force-exit path] → That path previously left the server running forever. A hard kill is strictly better. The normal path still sends SIGTERM first.
- [CI hosts have no desktop programs, so CI never exercises desktop cleanup] → The fixture waits for a display server only when one is installed, so CI pays no 20 s wait. The desktop case is exercised on developer hosts, where the leak happened.
- [The regression test adds time] → Four fixture runs: about 60 s on a host with desktop programs, mostly the 40 s timeout case, in one file of the parallel server test job.
- [Zombies in CI containers] → A container whose init does not reap orphans keeps ended processes listed as zombies. The leftover scan and the helper test treat a zombie as ended.

## Migration Plan

Test-only. There is no rollout. Reverting the change restores the old pattern.

## Open Questions

None.
