# Server resource isolation: systemd and cgroup v2 spikes

Recorded 2026-12-10 on fierce-maple: Debian 13, kernel 6.12, systemd 257.13, cgroup2 mounted with `memory_recursiveprot`. Both spikes ran as throwaway transient units (`sudo systemd-run --unit=… -p User=terminay …`); the live `terminay-server.service` was not touched. The scripts and raw logs are in `server-resource-isolation-spikes/`.

## Spike 1: delegation, OOM score inheritance, group OOM

Unit properties: `User=terminay Delegate=yes DelegateSubgroup=server OOMPolicy=continue OOMScoreAdjust=-500 Nice=-5 KillMode=process`.

| Check | Result |
|---|---|
| Main process placement | `0::/system.slice/terminay-oom-spike.service/server` |
| Files chowned to the service user in the delegated root | `cgroup.procs`, `cgroup.subtree_control`, `cgroup.threads`, `memory.oom.group` |
| Files in the delegated root left to root | `memory.max` (attributes stay with systemd) |
| Main process `oom_score_adj` / nice | `-500` / `-5` |
| Enable `+cpu +memory +pids` in the root, then in `sessions/` | ok |
| Write `cpu.weight` on `sessions/` and on `server/` | ok |
| Child moves itself into `sessions/s1` via `cgroup.procs` | ok, `/proc/self/cgroup` names `sessions/s1` |
| Child raises `oom_score_adj` to `0` | ok |
| Child raises nice from `-5` to `0` | ok |
| Child lowers `oom_score_adj` to `-600` (below the inherited floor) | `Permission denied` |
| Allocate 512 MiB with `memory.max=64M` and `memory.oom.group=1` | killed (exit 137); `memory.events`: `oom 1`, `oom_kill 2`, `oom_group_kill 1` |
| Main process after the OOM | still running; unit finished `success` |

## Spike 2: restart with processes left in delegated subgroups

Unit properties: `User=terminay Delegate=yes DelegateSubgroup=server OOMPolicy=continue KillMode=process Restart=on-failure RestartSec=1`.

1. The first run enables controllers, creates `sessions/s2`, starts a detached `sleep` that moves itself there, and exits 3.
2. systemd restarts the unit. In the second run:

| Check | Result |
|---|---|
| New main process placement | `server/` |
| Root `cgroup.subtree_control` | still `cpu memory pids` |
| Leftover `sleep` | still in `sessions/s2` |
| `cgroup.kill` on `sessions/s2` by the service user | ok |

## Conclusions

- `DelegateSubgroup=server` places the main process in a leaf on the first start and on every restart, so the no-internal-processes rule never blocks enabling controllers.
- With `User=`, the service user can create groups, enable controllers, set `cpu.weight`, `memory.high` and `memory.oom.group` in them, and move its own processes between them.
- `oom_score_adj` and its floor are inherited, so terminals must reset theirs to `0` explicitly, and that reset needs no privilege.
- An OOM confined to a session group leaves the main process and the unit running.

## Host proof: the built server under the shipped directives (2026-12-10)

Run on fierce-maple, systemd 257.13, kernel 6.12, under a throwaway runtime unit
`/run/systemd/system/terminay-oom-proof.service` running this branch's
`apps/terminay-server/dist/cli.js` as the service account, with
`TERMINAY_SESSION_HOLDER=1`. The live `terminay-server.service` was never
touched. Scripts: [`host-proof.sh`](./server-resource-isolation-spikes/host-proof.sh),
[`proof-spawn.mjs`](./server-resource-isolation-spikes/proof-spawn.mjs),
[`proof-holders.mjs`](./server-resource-isolation-spikes/proof-holders.mjs),
[`host-proof-cleanup.sh`](./server-resource-isolation-spikes/host-proof-cleanup.sh);
output of phases 1–3 in
[`host-proof-phases-1-3.log`](./server-resource-isolation-spikes/host-proof-phases-1-3.log).

**Phase 1, a unit as an older release wrote it** (`KillMode=process` only):
`OOMPolicy=stop`, `Delegate=no`; the holder ran in the service group at score 0.

**Phase 2, the unit repaired and restarted** with `OOMPolicy=continue`,
`OOMScoreAdjust=-500`, `Delegate=cpu memory pids`, `DelegateSubgroup=server`,
`CPUWeight=1000` (and `MemoryMax=2G` for the test):

- the server started in `…/server` at score -500 and logged
  `resource isolation {"active":true,…,"controllers":["cpu","memory","pids"],"adopted":17,"workloadMemoryHigh":1717986918,"resetScore":true}`
- the 17 adopted processes were the old holder and its shell, and the old
  server desktop (Xtigervnc, xfce, dbus), all still running in `adopted/`
- `cgroup.subtree_control` = `cpu memory pids`; `server/` and `holders/`
  `cpu.weight` 1000, `workload/` 100; `workload/memory.high` 1717985280
  (80% of 2 GiB, page-rounded by the kernel)

**Phase 3, a fresh data root under the isolated unit** (`systemd-cgls`):
holder in `holders/` at -500; the seeded shell (`/usr/bin/bash`, score 0) in
`workload/sessions/default`; the server desktop and its applications in
`workload/desktop` at 0; four extension-host processes in `workload/extensions`
at 0.

**Phase 4, a terminal runs out of memory while the server runs.** A terminal
`sleep 15; exec tail /dev/zero` was opened in the holder (with the server
stopped, since a holder serves one server at a time), then the server started
again (PID 1816165). The tail grew until the unit reached `MemoryMax`:

```
22:34:26.502 kernel: oom-kill:constraint=CONSTRAINT_MEMCG,…,oom_memcg=/system.slice/terminay-oom-proof.service,task_memcg=/system.slice/terminay-oom-proof.service/workload/sessions/hog2,task=tail,pid=1816159,uid=999
22:34:26.508 kernel: Memory cgroup out of memory: Killed process 1816159 (tail) … oom_score_adj:0
22:34:26.508 systemd[1]: terminay-oom-proof.service: A process of this unit has been killed by the OOM killer.
```

Afterwards: unit `active`, `MainPID` still 1816165, `NRestarts=0`; the holder
and the other terminal's shell alive; `workload/memory.events` `oom_kill 2`
(an earlier run of the same hog was killed the same way). Under
`OOMPolicy=stop` this is the event that stopped the whole service in the
incident.

The default throttle did not engage first here (`high 0`): the unit's
`MemoryMax=2G` also held the server, the holder and the adopted desktop, so the
unit limit was reached before `workload/` reached 80% of it. Without a
`MemoryMax=`, the throttle is 80% of host memory, and a global OOM chooses by
score, where workload is at 0 and the core at -500.
