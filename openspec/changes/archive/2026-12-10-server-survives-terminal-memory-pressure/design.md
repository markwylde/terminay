## Context

A standalone server on Linux runs as `terminay-server.service` with `KillMode=process`. ADR-0035 and its successors (through ADR-0189) set this up so that session holders and their shells outlive server restarts. The kill mode leaves everything in one control group:
- the server and its session holders
- every shell, and everything an agent starts from a shell: test runners, headless Chrome, Docker clients
- the extension host, with its language servers and agent command-line programs
- the server-desktop holder and its desktop (ADR-0145)

Nothing in the unit or the server sets OOM policy, OOM scores, CPU weights or memory limits. A code audit found no `OOMPolicy`, `OOMScoreAdjust`, `Delegate`, `oom_score_adj` or `setPriority`.

### The incident, 2026-12-10, host fierce-maple

The host has 12 vCPUs, 23 GiB RAM, no swap, Debian 13, systemd 257 and cgroup v2. From `journalctl`:

```
20:50:42 systemd[1]: terminay-server.service: A process of this unit has been killed by the OOM killer.
20:50:57 systemd[1]: terminay-server.service: State 'stop-sigterm' timed out. Killing.
20:50:58 systemd[1]: terminay-server.service: Failed with result 'oom-kill'.
20:50:58 systemd[1]: terminay-server.service: Consumed 1h 58min CPU time, 19.2G memory peak.
kernel: Out of memory: Killed process 2257088 (chrome) anon-rss:39940kB … task_memcg=/system.slice/terminay-server.service
```

The same happened at 21:21, 21:24 and 21:37. Each time:
- The victim was a 15–40 MB Chrome that a terminal had started.
- systemd stopped the unit, because `OOMPolicy` defaults to `stop`.

Most of the pressure came from Docker e2e containers with no memory limit and from parallel `node --test` runs. The record-server-stop-as-interrupted change saw the same cause on 2026-11-29 and left it out of scope.

### Constraints

- This work must not restart the live server.
- Holders must keep surviving restarts and upgrades (ADR-0035 line, ADR-0116).
- Electron local mode, macOS, Windows and containers must not change.
- `server-runtime-and-protocol` supports Debian 11+ and Ubuntu 20.04+, whose systemd versions run from 245 to 252. None of them has `DelegateSubgroup=`, which arrived in 254.
- An upgrade is run by the CLI that is already installed, which is the older one.

## Goals / Non-Goals

**Goals:**
- One terminal's process being OOM-killed never stops the server or another terminal.
- Under global memory pressure, the kernel picks workload before the server or a holder, on every supported systemd.
- Under CPU contention, the server and holders stay responsive.
- Workload is throttled as a group before the host runs out of memory.
- Existing installs pick all of this up through their next upgrade, even one driven by an older CLI, without losing open terminals.

**Non-Goals:**
- Limits per terminal.
- Containing Docker or Podman containers a terminal starts. They live under `dockerd`; the runbook covers them, and the repo's own e2e runner caps itself.
- OOM notifications in the UI.
- Changing `KillMode=process` or the holder lifecycle.
- Installing swap or zram.
- Resetting the score of short `git`/`execFile` probes or of `docker`/`podman` client processes (`botService/process.ts`). They are small, the containers they drive are not in this unit, and a race-free reset would mean wrapping every call.

## Decisions

### 1. `OOMPolicy=continue`

`OOMPolicy=` was added in systemd 243. Its values:
- `stop` (the `DefaultOOMPolicy=` default for undelegated units) stops the unit after any of its processes is OOM-killed.
- `continue` logs the kill and keeps running.
- `kill` kills the rest of the unit too.

The unit carries `continue` explicitly, so it never depends on a default, and stays safe if an operator removes delegation.

**Rejected alternative:** a separate unit or scope for terminals through `systemd-run`. It needs D-Bus rights on the system manager or a polkit rule, and holders would have to leave the unit, which goes against the restart model.

### 2. Protect the server and holders with `OOMScoreAdjust=-500`; reset everything else to 0, independent of delegation

systemd applies `OOMScoreAdjust` as root. `oom_score_adj` and its floor `oom_score_adj_min` are copied on fork. An unprivileged process may raise its own value, and may lower it only as far as its floor. Holders inherit -500, which is intended: a holder's death ends all its terminals.

Everything else resets to 0, without any race against its own children:

- **Terminal shells.** The holder, or the server when holders are disabled, spawns the shell through a wrapper that writes `0` to `/proc/self/oom_score_adj` before `exec` (Decision 4). The wrapper is used whenever the spawner's own score is negative, delegated or not. So a system unit on systemd 245–252, which honors `OOMScoreAdjust=-500` but ignores `DelegateSubgroup=`, still has unprotected terminals.
- **The extension host** (`extensions/child.ts`) resets itself at startup, before it loads an extension. Language servers and agent command-line programs run inside it, so they inherit 0.
- **The server-desktop holder** (`serverDesktop/holderEntry.ts`) resets itself at startup, so Xtigervnc, the session script and every desktop application inherit 0.
- **The AI command-line provider** is spawned by the server for one short task. The server resets it right after spawn by writing `/proc/<pid>/oom_score_adj`, which is allowed because the value is going up.

Choices:
- **-500, not -1000.** -1000 makes a process unkillable. A leaking server must still be killable; `Restart=on-failure` and the surviving holders recover from that.
- **No `Nice=`.** Under CFS group scheduling, nice only orders tasks inside one group. `cpu.weight` (Decision 6) is the control that works between groups. A negative nice would also have to be reset in every child.
- **User scope.** A user's manager cannot lower the score, so user units omit it. The wrapper is then not needed for the score.
- **Containers.** systemd 257 logs "Failed to adjust OOM setting, assuming containerized execution, ignoring" on `EPERM`/`EACCES` (verified in `/usr/lib/systemd/systemd-executor`). The directive therefore cannot stop the unit from starting in an unprivileged container.

**Accepted trade-off:** a terminal process keeps the floor of -500, so it can deliberately lower its own score back to -500. That needs a deliberate write by the same user and protects nothing that user could not already protect. It is not a boundary.

**Rejected alternative:** the server lowering its own score at startup. That needs `CAP_SYS_RESOURCE`.

### 3. Delegate the control group, and let the server build the layout

The unit gets `Delegate=cpu memory pids` and `DelegateSubgroup=server`. Per systemd's CGROUP_DELEGATION document, with `User=` the subtree is chowned to that user. The service may create child groups and owns their attributes, but must not write the attributes of the group systemd created. Spike 1 showed which files the service user gets in that group: `cgroup.procs`, `cgroup.subtree_control`, `cgroup.threads` and `memory.oom.group`; `memory.max` stays root's. `DelegateSubgroup=` (254+) starts the main process in `server/`. That satisfies cgroup v2's no-internal-processes rule, which forbids a group that hands controllers to children from holding processes of its own.

Layout:

```
<service>/server                      the server                cpu.weight 1000
<service>/holders                     session holders           cpu.weight 1000
<service>/adopted                     strays found at startup   (removed once empty)
<service>/workload                    all other work            cpu.weight 100, memory.high
<service>/workload/sessions/<id>      one terminal each
<service>/workload/extensions         extension hosts
<service>/workload/desktop            server-desktop holder
```

`workload/` exists so that a single `memory.high` and a single weight cover everything that is not the core. That includes the extension host and the desktop, which the first draft had left in `server/`.

`prepareServiceCgroups` at server startup:

1. **Detect.** Requires Linux, cgroup2, own group a leaf named `server`, a writable parent `cgroup.procs` and `cgroup.subtree_control`, and an executable `/bin/sh`. If any is missing, log once on Linux and stop here (Decision 8).
2. **Adopt.** Move every PID in the parent's `cgroup.procs` into `adopted/`. Repeat up to 5 passes, because a process may fork while it is being moved. Moving does not signal. The kernel allows it because the service user owns the common ancestor's `cgroup.procs`. A PID that cannot move, such as a root `sudo` started in a terminal, is logged.
3. **Enable controllers** in the parent, then in `workload/` and `workload/sessions/`. Only controllers listed in that group's `cgroup.controllers` are enabled, each with its own write, because one write naming an unavailable controller fails as a whole. If the parent still holds a process, the write fails with `EBUSY`. That is logged and the layout carries on without controllers: placement and score resets still apply.
4. **Set** the weights and `workload/memory.high`.
5. **Clean up.** Remove `adopted/` if it is empty. Sweep empty `workload/sessions/*` groups older than a minute; this sweep also covers the in-process PTY path, which has no holder.

The layout is idempotent. Spike 2 showed that a restart finds the groups in place: the new main process is back in `server/` and leftover processes keep running.

**Rejected alternative: per-session `memory.oom.group=1`.** It would make an OOM in one terminal kill that terminal's whole tree, agent included. Without it, the kernel kills the largest process, usually the runaway browser or test runner, and the agent survives to see its command fail. The spike confirmed it works if a later change wants it.

**Boundary crossed:** the server writes kernel control files, but only inside the subtree systemd delegated to its user, and never the attributes of the group systemd owns. The terminal-session boundary gains a matching kernel-side boundary, one group per session.

### 4. The wrapper a terminal's shell is started through

```
/bin/sh -c '{ [ -z "$1" ] || echo $$ > "$1/cgroup.procs"; echo 0 > /proc/self/oom_score_adj; } 2>/dev/null || :; shift; exec "$@"' terminay-session <group or ""> <shell> <args…>
```

- **The PID is kept.** `exec` replaces the wrapper with the shell, so the PID node-pty returns is the shell's.
- **No descendant escapes.** The shell joins the group before it executes, so nothing it starts is born outside. Moving it afterwards would not move children it had already forked.
- **Paths are not interpolated.** The shell path and its arguments are positional parameters, so spaces and quotes are safe.
- **Failures are silent.** If either write fails, the shell starts as it would have. Both writes sit in one group redirected to `/dev/null`, because a redirection's own error is written before `2>/dev/null` on the same command applies, and would otherwise reach the terminal. `|| :` keeps an inherited `errexit` (bash reads `SHELLOPTS`) from ending the wrapper.
- **When the wrapper is used.** Only when there is something to do (a group, or a negative own score), `/bin/sh` is there, and `exec` will find the shell: an absolute path to an executable regular file, or a bare name (such as `fish`) found on the PATH the shell is spawned with, which `exec` searches as node-pty's `execvp` would. Anything else is spawned directly, so a missing shell still fails with the same `spawn_error`. A name starting with `-` is never wrapped, because dash's `exec` does not accept `--` (tested). Session ids that name a kernel control file (`cgroup.procs`, `memory.high`, …) get no group.
- **Foreground name.** node-pty reports a terminal's foreground name from the TTY's foreground process. On Linux it falls back to the file it spawned, which is now `/bin/sh`. Both readers (the holder's `foreground`, and the server's foreground observer) map that value back to the configured shell while the TTY's foreground process group (`tpgid` in the shell's `/proc/<pid>/stat`) is the shell's own, so an idle shell is never mistaken for a busy one, and a `#!/bin/sh` script really in the foreground still reads as busy.
- **Group lifetime.** A session's group is created right before spawn. It is released, by `rmdir` once `cgroup.events` says `populated 0`, wherever the holder ends a session: on exit, on terminate, and on close, and right away when the spawn itself fails. A holder that exits before its last shell does leaves an empty group for the next start's sweep.

**Rejected alternative:** `CLONE_INTO_CGROUP` or a `pre_exec` hook. Neither node-pty nor Node exposes them, and a native addon is not worth it for two writes.

**Known difference:** where `/bin/sh` is bash (Fedora, Arch), `SHLVL` starts one higher in the shell. Debian and Ubuntu use dash, which leaves it alone.

### 5. Holders place themselves; misplaced holders are drained

A holder started by this release moves itself into `holders/` before it accepts a spawn. It does this only when the layout exists (`holders/cgroup.procs` and `workload/sessions/` are writable). Otherwise it keeps no group but still resets shell scores when its own is negative.

A holder from before delegation can share the new server's build, for example after an in-place unit repair. The server would otherwise reuse it, and new terminals would start in it without groups. Holder health therefore gains a placement fact: when the server's own group is a delegated `server` leaf and the holder's group is anything but the sibling `holders`, the holder is unhealthy. It is drained like a holder with a broken `/tmp`: its terminals stay attachable, and new ones go to a new holder.

### 6. CPU weights: unit 1000, core 1000, workload 100

`cpu.weight` is a relative share among siblings, from 1 to 10000 with a default of 100. It applies only under contention, and unused share passes on to others. At `system.slice` level, `CPUWeight=1000` keeps twenty test containers at weight 100 from squeezing the server down to a twentieth of a CPU. Inside the unit, the core outweighs the workload ten to one, and the workload still gets every CPU the core leaves idle. An operator can override this with a drop-in.

### 7. `memory.high` on `workload/`, default 80%

`memory.high` throttles and reclaims hard, but never OOM-kills. `memory.max` would OOM-kill inside the group. A slowed command is preferred to a killed agent. If a global OOM still happens, Decision 2 points it at workload.

The default is 80% of `min(MemTotal, the tightest numeric memory.max from the service up)`. The kernel rounds the written value to a page, so the server does no page arithmetic, which would differ between arm64 and x86.

`TERMINAY_SESSIONS_MEMORY_HIGH` accepts:
- `N%`, for 0 < N ≤ 100
- whole bytes with an optional, case-insensitive `K`, `M`, `G` or `T` suffix, in powers of 1024
- `max`

It is parsed when `server start` begins, on every platform. An invalid value fails startup, as other `TERMINAY_*` settings do; other commands ignore it. It is documented in the runbook's configuration table and in `--help`.

**Rejected alternative:** `memory.low` on `server/`. It also needs an allocation on every ancestor (`MemoryLow=` on the unit), and the kill risk is already handled by Decisions 1 and 2.

### 8. Detection rather than version checks

The unit always carries the directives:
- On systemd 245–253, `DelegateSubgroup=` is ignored with a warning. The main process starts in the service group, detection fails, and the server runs as before. `OOMPolicy=continue` and the score resets still apply.
- In a container (`0::/`), under Electron, and on macOS and Windows, nothing changes.

Under systemd (`INVOCATION_ID` set), or whenever the layout is active, the server logs one line, `[terminay-server] resource isolation {json}`, with `active`, a reason or the group, the number of processes adopted, the throttle, and any failures. It uses the same style as the session holder's observation lines.

### 9. The unit repair: on upgrade, in place, and requested by the server

`withServerIsolation(unit, scope)` inserts each missing directive after `KillMode=`, keeping any directive the unit already names.

`upgrade.ts`:
- applies `withUnitKillMode` and then `withServerIsolation` before its pre-stop `daemon-reload`
- keeps the repaired unit on rollback; an older release runs unchanged under it
- `repairUnitInPlace` does the same when nothing is upgraded, with a message that names what it changed

The in-place repair gate becomes: the `/tmp` setting is wrong, or `withUnitKillMode`/`withServerIsolation` would change the unit.

`install.ts` always writes the full rendered unit, as it does today.

**First upgrade after this change.** That upgrade is run by the older CLI, which knows nothing of these directives. The new server closes the gap the way ADR-0116 does for `PrivateTmp`, in `unitRepair.ts`:
1. At startup in system scope, it reads its own unit name from `/proc/self/cgroup`.
2. It asks `systemctl show <unit> -p OOMPolicy -p Delegate`.
3. If the policy is not `continue` or delegation is off, and the unit file and its drop-ins do not name that setting themselves (an operator's choice is never asked about), it writes the upgrade helper's request file, at most once per boot.
4. The helper runs the CLI now installed, which is the new one; its in-place repair adds the directives and restarts.

On systemd 245–253, `Delegate=yes` and `OOMPolicy=continue` both read as set after the repair, so the server does not ask again. Reusing the helper adds no privileged surface: the helper reads nothing from the request and runs one fixed command.

### 10. Development hygiene in this repository

The incident's pressure came from local e2e runs and from test servers, so the repo's tooling changes too:
- **`scripts/run-e2e-container.sh`.** The container is created with:
  - `--memory` and `--memory-swap` set to `${TERMINAY_E2E_MEMORY:-8g}`
  - `--cpus` set to `${TERMINAY_E2E_CPUS:-half the CPUs, at least 1}`, counting CPUs with `nproc`, or `sysctl -n hw.ncpu` on macOS
  - `--oom-score-adj 500`

  A runaway e2e run then hits its own limit, and is the first victim of a global OOM. A value of `0` drops either limit. Under CI (`CI` set) both limits default to off: a runner is dedicated to the run, and halving the CPUs of shards that share a runner made 5-second page loads time out.
- **Test servers outside the fixture.** These start `cli.js` directly: `scripts/standalone-session-holder.test.mjs`, `scripts/standalone-server-cli.test.mjs`, `scripts/task20-crash-restart.test.mjs`, `scripts/desktop-loopback-standalone-pairing.test.mjs` and `apps/terminay-server/test/bootstrap.test.mjs`. They now:
  - spawn the server detached
  - kill its process group on `t.after` and when the runner exits or receives a signal
  - when holders are enabled, also end the holder through the data root

## Risks / Trade-offs

- **The `sh` exec window.** For a fraction of a millisecond, `/proc/<pid>/exe` is `/bin/sh`. Probes run later than that; inside the window they would see `sh`, just as during a login shell's own startup.
- **A wrapper write fails silently**, for example because the group was swept. The shell then runs in the holder's group at score 0: no throttle, but still unprotected. The minimum-age sweep makes this rare.
- **Unmovable strays block controllers** until they exit. The log names them, and placement and score resets still work.
- **An operator's `MemoryMax=`** lowers the default throttle, as intended.
- **Processes in `adopted/`** keep the score they had until they exit.
- **The 80% throttle** can slow a heavy build under pressure instead of letting it take the host down. `TERMINAY_SESSIONS_MEMORY_HIGH=max` turns it off.
- **The server still dies** (a bug, a leak, extreme pressure). `Restart=on-failure` brings it back, holders keep the terminals, and interrupted bot sessions are recorded.
- **systemd-oomd with `ManagedOOMMemoryPressure=kill`** on the unit or its slice could kill session groups. The runbook says not to enable it for this unit.

## Migration Plan

1. Ship the server code and the CLI repair in one release. The server code does nothing until the unit delegates, except reset scores where its own score is negative.
2. Upgrading an existing system install:
   - The older CLI upgrades and starts the new server under the old unit.
   - The new server asks the helper for a repair.
   - The new CLI adds the directives and restarts.
   - On that start, the server adopts the old holders into `adopted/`, drains them, and builds the layout. Open terminals stay attachable, and new terminals land in `workload/sessions/<id>`.
3. A user-scope install gains the directives on its next upgrade with a new CLI. There is no helper to ask.
4. **Rollback:** the upgrade keeps the repaired unit, and the older release ignores delegation. A full revert means removing the directives and restarting.

## Open Questions

- None blocking. OOM notifications per terminal from `memory.events` are left for a later change.

## Evidence

[`openspec/adr/evidence/server-resource-isolation-spikes.md`](../../../adr/evidence/server-resource-isolation-spikes.md) records:
- **Spike 1:** delegation, the files chowned to the service user, `DelegateSubgroup` placement, score inheritance with raising allowed and lowering below the floor denied, and a group OOM with the main process surviving.
- **Spike 2:** a restart with leftover processes.
- **Host proof (task 5.2):** the built server under the exact unit directives, an upgrade of a non-delegated unit with live holders, a memory hog in a terminal, and a user-scope unit.

Sources:
- [systemd CGROUP_DELEGATION](https://systemd.io/CGROUP_DELEGATION/)
- [systemd.resource-control(5) v257](https://www.freedesktop.org/software/systemd/man/257/systemd.resource-control.html)
- [systemd.service(5) v257](https://www.freedesktop.org/software/systemd/man/257/systemd.service.html)
- [kernel cgroup-v2 admin guide](https://docs.kernel.org/admin-guide/cgroup-v2.html)
- [proc_pid_oom_score_adj(5)](https://man7.org/linux/man-pages/man5/proc_pid_oom_score_adj.5.html)
- [the oom_score_adj_min commit](https://github.molgen.mpg.de/mariux64/linux/commit/dabb16f639820267b3850d804571c70bd93d4e07)
- [systemd-oomd(8)](https://manpages.debian.org/trixie/systemd-oomd/systemd-oomd.8.en.html)
- [Red Hat bug 1209972 (OOMScoreAdjust in containers)](https://bugzilla.redhat.com/show_bug.cgi?id=1209972)
