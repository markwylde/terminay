# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude (agent)
- Change: server-keeps-its-memory-under-load

## In-Force ADR Context Reviewed

- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - decides the layout, the weights and that the server writes only in its own subtree. This change keeps all of it and adds memory and disk priority, and a group for strays.
- openspec/adr/0120-bot-containers-run-under-a-terminay-apparmor-profile-that-allows-user-namespaces.md - root writes host policy only at system scope, at install, upgrade and per-release host setup, and a failure is a warning. A new release's host setup runs before it first starts, whichever CLI performs the upgrade. The drop-ins follow the same path.
- openspec/adr/0116-a-session-holder-takes-new-sessions-only-while-its-environment-is-healthy.md - a server asks the upgrade helper to repair its unit, at the cost of a restart. Not used here: host setup arrives earlier.
- openspec/adr/0184-the-cli-reads-a-system-install-under-a-relocatable-root.md - the drop-in paths come from the install layout, so a relocated root moves them too.
- openspec/adr/0189-a-damaged-holder-runtime-in-use-is-replaced-beside-it.md - a holder runs `sessionHolderEntry.js` from its own release for as long as it lives, so the entry's name identifies it.

## Repository-Level ADRs Created

- openspec/adr/0218-the-servers-memory-is-protected-by-a-grant-at-every-level-above-it.md - the installer grants `memory.low` on the service and on `system.slice`, and the server divides it.

## Notes

The measurement behind the decision is in openspec/adr/evidence/server-memory-protection/.
