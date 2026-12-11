# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (Opus 5.5)
- Change: desktop-observation-stays-in-root

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - server filesystem → project root boundary; symlink escape fails closed.
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - embedded and standalone hosts honour one server contract.
- openspec/adr/0020-per-operation-canonical-roots.md - each observation start canonicalizes the root once; no redundant link probes.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - linked-folder observation is contained in the folder's server-resolved root.
- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - folder-size logic moves into server-core and both hosts call it.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix applies existing decisions (ADR-0011, ADR-0020, ADR-0050, ADR-0192) to a
host that did not follow them.
