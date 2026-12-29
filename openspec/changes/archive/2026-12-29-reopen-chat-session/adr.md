# ADR Review Manifest

## ADR Review Completed

- Date 2026-12-29
- Change `reopen-chat-session`

## In-Force ADR Context Reviewed

- `openspec/adr/0040-home-tabs-are-device-local-presentation-in-their-own-dockview.md` keeps tab navigation in the renderer.
- `openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md` keeps view changes tied to explicit requests. The navigation in this change starts with the user's action.
- `openspec/adr/0200-bot-sessions-are-listed-through-a-derived-sqlite-index.md` defines the paged session index. Session lookup continues to use the existing read path.
- `openspec/adr/0209-a-bot-panel-re-reads-for-server-changes-through-one-live-read-controller.md` distinguishes immediate user-requested reads from rate-limited live updates.

## Repository-Level ADRs Created

None. The request object is local renderer state and introduces no durable architectural decision.
