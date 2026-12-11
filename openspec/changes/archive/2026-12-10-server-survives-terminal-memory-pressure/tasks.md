## 1. Unit directives and repair (daemon-cli)

- [x] 1.1 `renderUnit` emits `OOMPolicy=continue`, `OOMScoreAdjust=-500` (system scope only), `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000` after `KillMode=process`. Verified by `apps/terminay-cli/test/unit.test.mjs` asserting both scopes.
- [x] 1.2 `withServerIsolation(unit, scope)` inserts each missing directive after `KillMode=`, keeps any already named, and is idempotent. Verified by unit tests for:
  - an older unit
  - `OOMPolicy=stop` kept
  - repairing twice
  - user scope never gaining `OOMScoreAdjust`
  - a unit without `KillMode` gaining it first via `withUnitKillMode`
- [x] 1.3 `upgrade.ts`:
  - Apply `withUnitKillMode` and `withServerIsolation` before the pre-stop `daemon-reload`.
  - Widen the in-place repair gate to "`/tmp` mismatch or either repair would change the unit".
  - `repairUnitInPlace` applies both repairs, with a message naming what changed.
  - Rollback keeps the repaired unit.

  Verified by `apps/terminay-cli/test/commands.test.mjs`: the upgrade path, the already-current path (repair, reload and restart), and the rollback path.
- [x] 1.4 Add the directives to the reference unit in `docs/operations/standalone-server.md`, and extend the runbook-matches-generator test to them.

## 2. serviceCgroup module (server-core)

- [x] 2.1 `detectServiceCgroup`: Linux, cgroup2, own leaf named `server` (or `holders` for a holder), a writable parent `cgroup.procs` and `cgroup.subtree_control`, and an executable `/bin/sh`. Verified by fake-cgroupfs tests, one per reason.
- [x] 2.2 `parseSessionsMemoryHigh`:
  - `N%` with 0 < N ≤ 100
  - whole bytes with a case-insensitive K/M/G/T suffix (powers of 1024)
  - `max`
  - unset defaults to 80% of the available memory
  - no page arithmetic

  The available memory is `min(MemTotal, the tightest numeric memory.max from the group up)`. Verified by table tests, including invalid values and an ancestor limit.
- [x] 2.3 `prepareServiceCgroups`:
  - Adopt strays into `adopted/` in up to 5 passes, logging any that will not move.
  - Enable controllers one at a time, intersected with `cgroup.controllers`, in the parent, `workload/` and `workload/sessions/`.
  - Create `holders/`, `workload/`, `workload/sessions/`, `workload/extensions` and `workload/desktop`.
  - Set weights to 1000/1000/100 and `workload/memory.high`.
  - Remove `adopted/` if it is empty, and sweep stale session groups.

  Each write is best-effort and collected as a failure. Verified by fake-cgroupfs tests for:
  - the exact writes in order
  - a missing `cpu` controller
  - a process that will not move, leaving the subtree write failing
  - idempotence on a second run
  - an invalid throttle failing before any write
  - never writing an attribute of the service group
- [x] 2.4 `sessionPlacement({ sessionsGroup?, resetScore })`:
  - `spawnCommand` wraps only when there is something to do and the shell path is absolute and executable.
  - Ids are validated.
  - `release` removes a group only when it is unpopulated.
  - `sweep` skips groups younger than a minute.

  Verified by tests for: argv quoting, pass-through cases, an empty group argument when only resetting, release, and sweep age.
- [x] 2.5 `ownOomScore`, `resetOomScore(pid)` and `resetOwnOomScore()`; `joinWorkloadGroup(name)` for the extension and desktop processes; `placeHolder()` returning the holder's placement; and `reportShellAsForeground(child, spawnedFile, shellPath)`. Verified by unit tests, and by real-process tests that raise the runner's score and read back `0`.

## 3. Wiring

- [x] 3.1 In `apps/terminay-server/src/cli.ts`, `server start`:
  - Validates `TERMINAY_SESSIONS_MEMORY_HIGH` on every platform.
  - Prepares the layout and logs one `[terminay-server] resource isolation {…}` line.
  - Passes the placement to the in-process PTY path.

  `cliOptions.ts` lists the variable in `--help`. Verified by a server test that an invalid value fails `start`, and by a help-text test.
- [x] 3.2 Session holder:
  - `process.ts` calls `placeHolder()` before start.
  - `holder.ts` spawns through the placement, reports the configured shell as foreground, and releases the group on exit, terminate and close.
  - It sweeps at start.

  Verified by holder tests with a fake PTY: wrapper argv, foreground mapping, release on each end path, and the sweep.
- [x] 3.3 Holder health gains a placement fact: when the server's own group is a delegated `server` leaf, a holder whose group is not the sibling `holders` is unhealthy and drained. Verified by tests on `checkHolderHealth` and `holderIsHealthy` with fake `/proc` reads.
- [x] 3.4 `terminalService/nodePty.ts` uses the placement, foreground mapping and release. Verified by a unit test with an injected node-pty.
- [x] 3.5 Score resets:
  - The extension child and the server-desktop holder reset their own score and join `workload/extensions` or `workload/desktop`.
  - The AI CLI provider resets right after spawn.

  Verified by real-process tests under a raised runner score.
- [x] 3.6 `unitRepair.ts`: in system scope, when `systemctl show <own unit> -p OOMPolicy -p Delegate` reports that the policy or delegation is missing, request the helper repair once per boot. The existing `/tmp` reason stays. Verified by unit tests with injected `systemctl` output: requested, already set, not system scope, and once per boot.

## 4. Docs and development hygiene

- [x] 4.1 `scripts/run-e2e-container.sh` adds `--memory` and `--memory-swap` (`TERMINAY_E2E_MEMORY`, default `8g`), `--cpus` (`TERMINAY_E2E_CPUS`, default half the CPUs counted by `nproc` or `sysctl -n hw.ncpu`, at least 1) and `--oom-score-adj 500`. A value of `0` drops a limit. Verified by `sh -n` and a dry-run test of the composed flags.
- [x] 4.2 The non-fixture server tests spawn detached and kill the process group, plus the holder through the data root, on `t.after` and on runner exit or signal: `scripts/standalone-session-holder.test.mjs`, `scripts/standalone-server-cli.test.mjs`, `scripts/task20-crash-restart.test.mjs`, `scripts/desktop-loopback-standalone-pairing.test.mjs` and `apps/terminay-server/test/bootstrap.test.mjs`. Verified by running each under `timeout`, then `pgrep` showing no `cli.js start` and no holder left.
- [x] 4.3 `docs/operations/standalone-server.md`:
  - The configuration table row for `TERMINAY_SESSIONS_MEMORY_HIGH`.
  - A memory-pressure section covering swap or zram, systemd-oomd, and checking the layout with `systemd-cgls`, `oom_score_adj`, `cpu.weight` and `memory.high`.

  Verified by review against design Decisions 6–8.
- [x] 4.4 Add ADR-0194 to the `openspec/adr/README.md` index.

## 5. Verification

- [x] 5.1 Build the touched packages and run their tests bounded (`timeout`, `node --test --test-force-exit --test-timeout=120000`), plus typecheck and lint. Verified by all of them passing.
- [x] 5.2 Host proof with throwaway transient units running the built server, never `terminay-server.service`. Record in the evidence file. Use the exact directives (`Delegate=cpu memory pids`, `DelegateSubgroup=server`, `OOMScoreAdjust=-500`, `OOMPolicy=continue`, `CPUWeight=1000`, `KillMode=process`):
  - the layout, weights and `memory.high`
  - holder and shell placement and scores
  - a memory hog in a terminal under a small `TERMINAY_SESSIONS_MEMORY_HIGH`/limit, while the server PID and other terminals survive
  - a non-delegated unit with a live holder and shell, restarted with delegation: adoption, the holder drained but attachable, and the new terminal isolated
  - a user-scope-like unit without `OOMScoreAdjust`
- [x] 5.3 `openspec validate server-survives-terminal-memory-pressure --strict` passes, and `openspec validate --all` shows no new failures.
