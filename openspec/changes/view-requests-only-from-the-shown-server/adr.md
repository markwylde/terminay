# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude
- Change: view-requests-only-from-the-shown-server

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - a window shows one server; this change enforces that for incoming view requests on attached connections
- openspec/adr/0070-an-agents-view-operations-are-applied-by-the-client-it-is-talking-from.md - client is a target, never an authority; unchanged
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - introduced `showHome` and `presentView`; `open_workspace_window` still reports `presented: false` with a reason
- openspec/adr/0102-an-opted-in-bot-has-pixels-full-terminay-control.md - trigger-run bots use the latest attached connection; routing unchanged
- openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md - unchanged
- openspec/adr/0161-an-agent-opens-a-server-desktop-tab-through-its-client-and-learns-only-its-state.md - `openDesktop`'s source check becomes part of the general gate

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix enforces existing decisions (ADR-0047, ADR-0070) in the renderer; it adds no new commitment.
