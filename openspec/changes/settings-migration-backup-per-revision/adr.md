# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (agent), for issue #1044
- Change: settings-migration-backup-per-revision

## In-Force ADR Context Reviewed

- openspec/adr/0002-sqlite-state-repository.md - canonical state is recoverable through repository backups; settings backups are a file-level instance of that commitment and this change keeps it.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - backups are flushed and published atomically like other state writes; write-once backups stay outside the state-file registry.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - a backup that cannot be read is an error that stops the migration, never treated as absent or different.
- openspec/adr/0011-security-trust-boundary-model.md - backups are written only by the server process and the privileged Electron main process, mode 0600. Its "backups contain redacted metadata" line is not met by the exact-source settings backup; that is pre-existing, required for rollback, and noted in design.md rather than changed here.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

Backup naming and the content-check on collision are a tactical fix to the
existing backup contract, recorded in design.md and the spec delta.
