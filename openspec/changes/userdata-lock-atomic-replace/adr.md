# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude (agent), for issue #774
- Change: userdata-lock-atomic-replace

## In-Force ADR Context Reviewed

- openspec/adr/0055-exclusive-ownership-by-a-process-is-a-lock-the-kernel-holds.md - governs this change: the user-data lock adopts the kernel-held SQLite lock and a decide-nothing owner record. Its open item on the embedded server's lease stays open, since the lock is not wired in.
- openspec/adr/0002-sqlite-state-repository.md - `node:sqlite` from the pinned runtime is the SQLite engine; no native module is added.
- openspec/adr/0011-security-trust-boundary-model.md - its Desktop bootstrap → embedded server data-root lease boundary is not changed here; the lock stays in Electron main with no renderer or preload surface.
- openspec/adr/0083-windows-x64-desktop-joins-the-matrix-and-holders-prove-themselves-both-ways.md - Windows x64 Desktop is supported, so the lock avoids POSIX-only tricks (no in-place truncation) and reuses the mechanism the server already ships.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the owner record decides nothing and is not a durable state file; `electron/stateFileRegistry.ts` already excludes the process lock.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It applies ADR-0055 to the Desktop user-data lock.

## Notes

The issue's suggested fix (rename plus recorded process start time) was not taken because ADR-0055 decision 2 forbids deciding ownership from a file or a recorded process id.
