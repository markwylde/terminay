# ADR-0194: The server owns a delegated control group and its workload runs below it

Status: accepted
Date: 2026-12-10
Supersedes: none

## Context

The standalone server runs as a systemd service with `KillMode=process`, so its session holders survive restarts (ADR-0035, refined through ADR-0189). That kill mode leaves the server, its holders, every terminal's processes, the extension host and the server desktop (ADR-0145) in one control group, sharing one fate.

When the kernel OOM-killed one small test browser started from a terminal, systemd's default `OOMPolicy=stop` stopped the whole service. Every client disconnected, and some agents were unrecoverable. Nothing gave the server priority over the work it hosts: no OOM score, no CPU weight, no memory boundary.

Evidence: [server-resource-isolation spikes](./evidence/server-resource-isolation-spikes.md).

## Decision

1. The service keeps running when any of its processes is OOM-killed (`OOMPolicy=continue`).
2. The server and its session holders are the protected core. In system scope they run with an OOM score adjustment of -500. Every other process runs at 0, whether or not the group is delegated:
   - terminal shells, from before they execute
   - the extension host and the server-desktop holder, from their own startup
   - the server's short-lived command-line helpers, right after spawn

   Protection never reaches workload by inheritance.
3. The service's control group is delegated to the server (`Delegate=cpu memory pids`, `DelegateSubgroup=server`). The server owns the layout below it:
   - `server/` and `holders/` for the core
   - `workload/` for everything else: `sessions/<id>`, `extensions`, `desktop`
   - `adopted/` for processes found in the top-level group at startup
4. A terminal's process tree is born inside its session's group. The shell joins the group and drops its protection before it executes.
5. The core outweighs the workload for CPU (1000 against 100). The workload is throttled as a whole with `memory.high`, never hard-limited with `memory.max`, and no per-terminal `memory.oom.group` is set. A slowed command is preferred to a killed agent, and a killed process to a killed terminal.
6. Isolation is detected, not assumed. Where the group is not delegated (systemd before 254, containers, the desktop app, other platforms), the server runs as before, apart from the score resets in 2, and says so once.
7. When delegated, a holder outside `holders/` takes no new terminals and is drained.
8. A server whose own unit lacks the policy or delegation asks the upgrade helper to repair it, once per boot. This is the same path ADR-0116 uses for a private `/tmp`, needed because an upgrade is run by the older CLI.
9. The server writes only inside its delegated subtree, never the attribute files of the group systemd owns.

### Alternatives rejected

- **A separate systemd unit or scope for terminals, through `systemd-run`.** It needs D-Bus rights on the system manager, and holders would have to leave the unit, which breaks the restart model.
- **`memory.max` on the workload, or `memory.oom.group` per terminal.** Both turn pressure into kills of whole terminals or agents, where a throttle or the kernel's choice of the largest process loses less.
- **`Nice=` for the server.** Nice orders tasks only inside one group; `cpu.weight` works between groups, and a negative nice would be inherited by everything.
- **`OOMScoreAdjust=-1000`.** It makes the server unkillable even when it is the one leaking.
- **`CLONE_INTO_CGROUP` or a native `pre_exec` hook.** Neither node-pty nor Node exposes them. A fixed `sh` wrapper achieves the same order of operations.

## Consequences

- One terminal's runaway process can no longer take down the server or other terminals, and global memory pressure picks workload before the core.
- The restart semantics of the holder ADRs are unchanged: holders keep living in the unit across restarts, now in `holders/`.
- Per-terminal resource features now have a natural place: accounting, OOM notifications, limits, kill-on-close.
- On Linux, terminal shells start through a fixed `sh` wrapper whenever there is a group to join or a score to reset. Foreground readers map the wrapper's path back to the configured shell.
- A terminal process can deliberately lower its own score back to the inherited floor of -500. This is the same user and is not a boundary.
