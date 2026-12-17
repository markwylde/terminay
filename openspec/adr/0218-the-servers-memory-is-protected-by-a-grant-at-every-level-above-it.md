# ADR-0218: The server's memory is protected by a grant at every level above it

Status: accepted
Date: 2026-12-17
Supersedes: none

## Context

ADR-0194 puts the server and its session holders ahead of the workload for CPU and throttles the workload's memory. It protects none of the core's own memory. Under pressure the kernel evicts the server's code and file pages like any others, and a server waiting for its own pages from disk does not respond, whatever its CPU weight (#1224).

cgroup v2 offers `memory.low`, but a group's effective protection is limited to its share of its parent's, from the root's direct children down. The server's subtree sits at `system.slice/terminay-server.service/server`. Measured, `memory.low` on `server/`, or on `server/` and the service, protects nothing; with `system.slice` as well it protects all of it. See [the measurement](./evidence/server-memory-protection/README.md).

The server runs unprivileged and writes only inside its delegated subtree (ADR-0194 §9), so it cannot make that grant itself.

## Decision

1. A system-scope install grants memory protection with two root-owned drop-ins, one for the service and one for `system.slice`, both with the same `MemoryLow=`: 15% of memory, at most 1.5 GiB.
2. The server divides the grant: `memory.low` on `server/` (10%, at most 1 GiB) and `holders/` (5%, at most 512 MiB), none on `workload/`.
3. Protection is `memory.low`, never `memory.min`.
4. The drop-ins are written wherever root applies Terminay's other host policy: install, upgrade, and the host setup a new release runs before it starts (ADR-0120). They sort first, so an operator's own drop-in wins, and uninstall removes them.
5. The service drop-in also delegates `io`, and the core outweighs the workload for disk time where the kernel honours IO weights.
6. The server reports at startup whether every level grants the protection, since a missing grant is otherwise invisible.
7. Only session holders belong in `holders/`. At startup the server moves anything else found there to `workload/strays/`.

### Alternatives rejected

- **`memory.low` in the server's subtree alone.** It reads back correctly and does nothing.
- **A dedicated top-level slice for the service.** It needs one grant fewer, but moves the service to another group while its holders live on in the old one.
- **`memory.min`.** It turns pressure the kernel could have relieved into out-of-memory kills.
- **Locking the server's pages in memory.** Node.js offers no way to do it, and it has the faults of `memory.min`.

## Consequences

- Installing Terminay at system scope changes one host-wide setting. `system.slice` as a whole is preferred over other top-level slices for up to 1.5 GiB, best-effort.
- User-scope installs, containers and the desktop app get no host-wide protection. The server's own values still count against a `MemoryMax=` on the service.
- IO weights have no effect under the `none` and `mq-deadline` schedulers without `blk-iocost`, which is common on virtual machines.
