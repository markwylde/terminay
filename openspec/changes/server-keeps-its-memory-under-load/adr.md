# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-17
- Reviewer: Claude (agent)
- Change: server-keeps-its-memory-under-load

## In-Force ADR Context Reviewed

- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - decides the layout, the weights and that the server writes only in its own subtree. This change keeps all of it and adds memory and disk priority, and a group for strays.
- openspec/adr/0120 (bot AppArmor profile) - root writes host policy only at system scope, at install, upgrade and per-release host setup, and a failure is a warning. The drop-ins follow the same path.
- openspec/adr/0116 (shared `/tmp` and unit repair) - an upgrade is run by the older CLI. Host setup from the new release is what makes the drop-ins arrive on that upgrade.
- openspec/adr/0035 and its refinements through ADR-0189 - holders outlive the server, so strays in `holders/` outlive restarts too.

## Repository-Level ADRs Created

- openspec/adr/0218-the-servers-memory-is-protected-by-a-grant-at-every-level-above-it.md - the installer grants `memory.low` on the service and on `system.slice`, and the server divides it.

## Notes

The measurement behind the decision is in openspec/adr/evidence/server-memory-protection/.
