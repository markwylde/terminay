## Context

ADR-0218 set `memory.low` on `system.slice`, the service, `server/` and `holders/`, and proved it with a sibling that read files. File pages can always be evicted, so the proof never reached the point where the kernel gives up on `memory.low`. Both live outages did ([evidence](../../adr/evidence/server-memory-reservation/README.md)).

## Goals / Non-Goals

**Goals:** pages the server and holders use stay in memory however full the host is; existing installs get this on upgrade without an operator's action.

**Non-Goals:** making the host itself less overloaded; the workload's `memory.high`, which counts only the workload and so does not see containers or `tmpfs` charged elsewhere; user-scope installs, which have no grant from root.

## Decisions

1. **`memory.min` replaces `memory.low`** in the same three places. Setting both would add nothing at equal values.
2. **The server's cap is 2 GiB.** It had peaked at 1.3 GiB. Above its reservation a group's excess is reclaimed, and without swap that can only be its code and files.
3. **Only `memory.min` counts as granted.** The log said `granted` throughout both outages.
4. **An operator's `MemoryMin=` in the unit or slice file is left alone**, as `MemoryLow=` was. An operator's `MemoryLow=` no longer affects our drop-ins, since it is a separate setting.
5. **A leftover `memory.low`** that an earlier release wrote to `server/` or `holders/` is not cleared. It is no greater than the new reservation, so it has no effect.

## Risks / Trade-offs

- More out-of-memory kills on a full host. They fall on the workload: the server and holders run at -500.
- Up to 2.5 GiB is unavailable to other work, and only while the server and holders use it.
- New allocations by the server can still wait on a host with no free memory.
- `holders/` can carry charges left by strays moved out of it, which dilute the holders' reservation until that memory is freed.
