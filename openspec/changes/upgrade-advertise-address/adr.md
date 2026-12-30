# ADR Review Manifest

## ADR Review Completed

- Date 2026-12-30
- Change `upgrade-advertise-address`

## In-Force ADR Context Reviewed

- ADR-0062 keeps operator flags at the CLI boundary.
- ADR-0116 and ADR-0194 govern service unit isolation and terminal continuity across restarts.
- ADR-0125 governs the install lock and release outcome.

## Repository-Level ADRs Created

The existing CLI, systemd, upgrade lock, and rollback contracts cover the change.
