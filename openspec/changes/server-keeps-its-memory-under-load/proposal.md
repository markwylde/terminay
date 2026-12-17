## Why

Terminay stops responding when its host is overloaded (#1224), although ADR-0194 runs the server ahead of the work its terminals do. The main cause was #1225: no real terminal ever joined the low-priority `workload/` group, so a test suite competed with the server at the server's own CPU weight. That is fixed for terminals opened since.

Three gaps remain on a live server:

- **Strays keep the server's priority.** Processes started before that fix are still in `holders/`. On the reporter's host that group held one session holder and 58 other processes (agents, MCP servers, X servers) at CPU weight 1000 and outside the workload's memory throttle. They stay for as long as they run, across server restarts.
- **The server's memory is not protected.** Every `memory.low` is 0, so under pressure the kernel evicts the server's code and data as readily as a build's. The server on that host had re-read evicted pages about 90 million times. CPU weight does not help a process that is waiting for its own code to come back from disk.
- **Disk time is not prioritised.** The `io` controller is not delegated, so the server's reads queue behind the workload's.

## What Changes

- At startup the server moves every process in `holders/` that is not a session holder into `workload/strays/`, without signalling it, and takes back the out-of-memory protection it may have inherited.
- The server sets `memory.low` on `server/` and `holders/`.
- A system-scope install grants that protection from above, with one drop-in for the service and one for `system.slice`. Without both, the kernel scales the server's own `memory.low` to nothing. `daemon install`, `daemon upgrade` and the per-release host setup write the drop-ins, and `daemon uninstall` removes them.
- The service drop-in also delegates `io`, and the server weights `server/` and `holders/` ahead of the workload for disk time.
- The server's startup log counts the strays it moved and says whether its memory protection is granted.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-resource-isolation`: what stays in `holders/`, memory protection, disk weight.
- `daemon-cli`: the drop-ins a system-scope install writes and removes.

## Impact

- `packages/server-core/src/serviceCgroup/index.ts`, `apps/terminay-server/src/cli.ts`.
- `apps/terminay-cli/src/`: a new `resourceGrants.ts`, called from install, upgrade, host setup and uninstall.
- `docs/operations/standalone-server.md`.
- The host gains two root-owned files under `/etc/systemd/system`. The `system.slice` one reserves at most 1.5 GiB, and at most 15% of memory, for system services as a best-effort protection.
- An existing system-scope server gets all of this on its next upgrade, with no extra restart, when its CLI already runs host setup (ADR-0120); an older one gets it on the upgrade after.
