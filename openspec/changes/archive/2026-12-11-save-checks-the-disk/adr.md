# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (issue #1028)
- Change: save-checks-the-disk

## In-Force ADR Context Reviewed

- openspec/adr/0192-every-server-host-composes-the-file-surface-from-server-core.md - the check lives in server-core; hosts only compose the watch link and stat identity; a standalone test covers the changed save
- openspec/adr/0028-no-polling-without-owner-approval.md - changes come from watch events and a stat at save time, never a poll
- openspec/adr/0020-per-operation-canonical-roots.md - assertCanonical still runs before every save and refuses a missing file
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - watch events reach sessions only of the folder the server resolved
- openspec/adr/0150-storage-failures-are-classified-at-the-dispatcher-from-the-error-cause-chain.md - a failed pre-save stat keeps its cause so permission failures stay named
- openspec/adr/0193-document-text-in-a-command-travels-in-the-body.md - files.edit body transport unchanged
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - Document view saves through the same session and declares its base too

## Repository-Level ADRs Created

- openspec/adr/0195-a-server-file-save-checks-the-disk-it-replaces.md - full saves check the declared or recorded disk state and refuse on a difference; server watches drive open sessions

## Notes

None.
