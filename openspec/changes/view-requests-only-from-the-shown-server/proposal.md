## Why

An agent on one server can see and change another server's workspace. When a Terminay window shows server A and also holds a connection to server B, an agent on B can call `get_layout` and receive A's pane tree, then `close_tab` or `arrange_tabs` A's project (#1014). This happens because the window answers view requests on every server connection it holds, and only opening a server desktop checks which server a request came from. The window's projects and panes all belong to the server it shows (ADR-0047). A request from another server must never reach them (ADR-0070).

## What Changes

- A window refuses a view request from any server other than the one it shows, before it reads, waits for or changes anything. The agent's tool fails with `renderer_unavailable`, and `open_workspace_window` creates its window but reports `presented: false` with the reason.
- `focus_home` stays served from any server: it names nothing in the shown server's workspace and returns nothing from it.
- A window that shows no server refuses every view request but `focus_home`.
- The per-tool server check for opening a server desktop becomes part of this single rule.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-workspace-view`: adds a requirement that a window applies view requests only from the server it shows.

## Impact

- `src/workspace/useWorkspaceViewController.ts` (`applyViewRequest` now requires the request's source) and its tests.
- No protocol, server or MCP tool surface changes.
