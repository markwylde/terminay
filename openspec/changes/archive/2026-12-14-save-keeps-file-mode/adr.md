# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-13
- Reviewer: Claude (Opus 5.5)
- Change: save-keeps-file-mode

## In-Force ADR Context Reviewed

- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - sparse save and Git file operations live in server-core; the shared write helper sits beside them.
- openspec/adr/0195-a-server-file-save-checks-the-disk-it-replaces.md - the pre-save disk check bounds the stat-to-rename window.
- openspec/adr/0130-desktop-saves-renderer-bytes-through-a-streamed-host-save.md - the streamed host save already uses a fixed temporary name; ADR-0204 places it outside the decision and it is not changed.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - durable replace is for Terminay state files; user documents are outside it, so the helper fsyncs the file but does not flush the directory.
- openspec/adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md - storage errors from the helper propagate unchanged so they stay classified; only an `fchmod` refusal on its own just-created temporary file (EPERM, ENOTSUP, EOPNOTSUPP, ENOSYS) is absorbed, because it means the filesystem cannot hold the mode.
- openspec/adr/0083-windows-x64-desktop-joins-the-matrix-and-holders-prove-themselves-both-ways.md - Windows Desktop runs the embedded server; fchmod there maps to the read-only attribute.
- openspec/adr/0011-security-trust-boundary-model.md - all writes stay in privileged server/main code; the renderer never names a temporary path.

## Repository-Level ADRs Created

- openspec/adr/0204-replacing-a-user-file-keeps-its-mode-and-uses-a-fixed-temporary-name.md - every host write that replaces or creates a user's file goes through one server-core helper with a fixed-length temporary name and the target's permission bits.

## Notes

None.
