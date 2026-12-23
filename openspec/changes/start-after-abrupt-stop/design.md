## Context

`/tmp` in a bot container is part of the container's writable layer, so it survives a stop and start. A service removes its socket only on a clean exit. `terminay-init` (PID 1, root) clears its own stale files in `prepare_dirs` before starting anything.

## Goals / Non-Goals

**Goals:** a stopped container starts again however it was stopped.

**Non-Goals:** restarting a desktop service inside a running container; changing what init does when a required service ends.

## Decisions

`prepare_dirs` unlinks `/tmp/terminay-browser.sock`, `/tmp/.X11-unix/X1`, `/tmp/.X1-lock` and `/run/terminay/desktop/bus`, next to `/tmp/terminay-app.sock`.

- Init is the one place that runs before every service of a fresh start, so nothing live can own these paths.
- It also matters for readiness: init waits for the X and browser sockets to exist, and a stale file would satisfy the wait before the service listens.
- A stale X lock names a process ID, which a restarted container reuses, so the display server can take it for a running server.
- The bus address file would otherwise hand the browser a dead session bus: its socket file also survives, and only its existence is checked.
- Rejected: unlinking before bind in `terminay-browser` alone. It leaves the early readiness and the display files.

No security boundary is crossed: the `bot` account is root in its own container (ADR-0170), and these are fixed names that `unlink` removes without following a link.

## Risks / Trade-offs

- [A directory sits at one of these names] → unlink fails and the container does not start; Recreate restores it. The same holds for `terminay-app.sock`.
