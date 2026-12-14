## Context

`sessionPlacement().spawnCommand()` names a terminal's group after its session id. It wraps the shell in a fixed `sh` script that joins the group and resets the out-of-memory score, then `exec`s the shell (ADR-0194 §4). `groupOf()` checked ids against `SESSION_CGROUP_NAME`, a copy of the holder's id grammar that leaves out `:`. Real ids, `${serverId}:session:${counter}`, always failed it. The script ran with an empty group, so it reset the score but never moved the shell.

## Goals / Non-Goals

**Goals:** every terminal the server opens joins `workload/sessions/<session id>`, and one definition of a valid session id serves both the holder and the group name.

**Non-Goals:** moving shells that are already running, which a reopen does, or changing weights, throttles or the layout.

## Decisions

- **Use `isHolderSessionId` as the group-name check.** It is the grammar every session id already passes to reach a holder: it starts with an alphanumeric character, then takes `[A-Za-z0-9._:-]`, up to 128 characters. It cannot contain `/`, cannot start with a dot, and cannot be empty, so a group stays a direct child of `workload/sessions/`. The kernel accepts `:` in a cgroup v2 name. This was verified by creating `workload/sessions/zz:probe:1` on a live server and moving a process into it. The control-file check stays, because `cpu.x` passes the grammar. Rejected: widening the regex copy, because two copies drifting apart is what caused the bug.
- **Keep the id as the group name, with no escaping.** The spec and operators read `workload/sessions/<session id>` from `/proc/<pid>/cgroup`, and `ownCgroupPath` reads the path after the `0::` prefix without splitting on `:`, so the name round-trips.

## Boundaries

This affects the terminal-session boundary only as resource placement. The group path is derived from an id the holder has already validated, and it still resolves to a direct child of `workload/sessions/`, so no write can leave the delegated subtree (ADR-0194 §9).

## Risks / Trade-offs

- `serviceCgroup` now imports `sessionHolder/paths`. That module has no imports from `serviceCgroup`, so there is no cycle, and the holder's narrow entry already loads it.
