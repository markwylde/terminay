# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-19
- Reviewer: Claude (agent)
- Change: server-memory-is-reserved

## In-Force ADR Context Reviewed

- openspec/adr/0218-the-servers-memory-is-protected-by-a-grant-at-every-level-above-it.md - chose `memory.low` and rejected `memory.min`. Superseded in part: the grant at every level stays, the setting and the server's cap change.
- openspec/adr/0194-the-server-owns-a-delegated-cgroup-and-terminals-run-below-it.md - the layout, weights and out-of-memory scores. Unchanged, and what makes a kill fall on the workload.
- openspec/adr/0120-bot-containers-run-under-a-terminay-apparmor-profile-that-allows-user-namespaces.md - root writes host policy at install, upgrade and per-release host setup. The drop-ins keep that path.

## Repository-Level ADRs Created

- openspec/adr/0223-the-servers-memory-is-reserved-not-preferred.md - protection is `memory.min`, and the server's cap is 2 GiB.

## Notes

0220 to 0222 are taken by branches in progress. The measurements are in openspec/adr/evidence/server-memory-reservation/.
