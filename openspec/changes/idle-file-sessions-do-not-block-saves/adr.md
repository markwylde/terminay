# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-13
- Reviewer: Claude (agent)
- Change: idle-file-sessions-do-not-block-saves

## In-Force ADR Context Reviewed

- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - both hosts compose `ServerFileAdapter` from server-core. The fix is in that adapter, and each host only adds the release call.
- openspec/adr/0195-a-server-file-save-checks-the-disk-it-replaces.md - recorded disk state is unchanged. A save still restats after writing, and only the retained bytes are dropped.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - the Documentation view still uses its own session. It reopens that session when the server has ended it.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - folder-scoped sessions belong to their project and are disposed with it.

## Repository-Level ADRs Created

- openspec/adr/0205-the-server-evicts-idle-file-sessions-and-ends-them-with-their-project.md - server-side LRU eviction of clean sessions, no retained bytes after a save, and project release disposes its sessions

## Notes

None.
