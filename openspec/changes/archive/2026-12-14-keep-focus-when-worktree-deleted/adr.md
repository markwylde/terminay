# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude
- Change: keep-focus-when-worktree-deleted

## In-Force ADR Context Reviewed

- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md - folders carry no authority and the selected folder and tab in front are device-local (decision 5); moving a terminal between folders keeps its identity
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md - the server removes a gone worktree's folder; unchanged
- openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md - another device's view never moves; only the device that was showing the folder follows its own terminal

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix is a renderer presentation rule within the existing device-local view model.
