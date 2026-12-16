# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (agent)
- Change: show-window-discoverability

## In-Force ADR Context Reviewed

- openspec/adr/0037-mcp-apps-reach-terminals-through-a-terminay-gateway.md - MCP App windows share the app window surface with `show_window`; `close_window` and `list_windows` keep covering both.
- openspec/adr/0045-the-mcp-adapter-may-read-a-document-the-agent-names.md - `html_file` reading stays as it is; only the description changes.
- openspec/adr/0070-an-agents-view-operations-are-applied-by-the-client-it-is-talking-from.md - the view tools keep acting on the client the agent talks from; their note now calls it the Terminay view.
- openspec/adr/0072-mcp-reach-is-the-authority-line-and-workspace-reach-controls-the-app.md - workspace window tools keep their reach; their descriptions only say what a workspace window is.
- openspec/adr/0076-app-window-records-are-server-data-that-last-as-long-as-their-session.md - app windows are unchanged.
- openspec/adr/0103-mcp-never-moves-the-users-view-implicitly.md - no view behaviour changes.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change rewords MCP tool descriptions and one sentence of the bot MCP note. It changes no schema, authority, approval or limit.
