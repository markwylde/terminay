# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Mark Wylde
- Change: expand-tree-load

## In-Force ADR Context Reviewed

- `openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md` - the tree loads only when its own inputs change; this change keeps a directory listing inside the load that asked for it rather than letting a superseded load's work land.
- `openspec/adr/0022-watch-do-not-poll.md` - refreshing is explicit and watch-driven; this change does not add polling and leaves Refresh as the reload path.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The tree-load request id and the merge guards are tactical implementation details local to `FolderPanel`.

## Notes

- No security, protocol, persistence, or cross-layer boundary is touched.
