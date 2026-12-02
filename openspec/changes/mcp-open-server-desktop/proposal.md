## Why

An agent asked to "put the VM in the bottom-right pane" of a project's grid cannot do it: the Terminay MCP tools have no way to open a server desktop tab, so the agent opened a terminal named "VM" instead (issue #718). When the desktop was off, the agent had no way to know, so it could not tell the user why nothing appeared.

Desktop tabs are device-local presentation: the server does not know they exist, and only the window's own Show Desktop control can add one. No workspace view operation opens one, and `get_layout` reports a desktop tab as `other`, so an agent cannot tell it from any other tab.

## What Changes

- New MCP tool `open_desktop`, applied by the agent's client as a new `openDesktop` workspace view operation.
  - It opens a server desktop tab in a project the caller reaches, optionally beside a tab (`beside`, `position`). It comes to the front unless `focus: false`.
  - It returns the new tab's id and the layout, so `move_tab`, `arrange_tabs`, `resize_pane` and `close_tab` can use it.
- `open_desktop` reports the desktop's state as the server's desktop service last examined it: `ready`, `off`, `needs-setup`, `setting-up`, `failed`, `unsupported`, or `unknown`.
  - When the state is not `ready`, it also returns a server-written sentence telling the user to turn the desktop on or set it up from the tab.
  - The tab opens in every state and shows the user that state and its actions.
- `open_desktop` never turns the desktop on, sets it up, re-examines the host, or gives the agent any desktop picture, input, or stream. Those stay desktop operations that MCP principals are refused.
- On a server without the server desktop (Terminay Desktop's embedded server), `open_desktop` is reported unavailable and fails with `unsupported_op` before any permission prompt.
- `get_layout`, and every layout a view tool returns, reports a server desktop tab with kind `desktop`.
- `open_desktop` joins the Full Terminal Management permission group and the bot message log's recorded tab actions.
- New ADR-0161 supersedes ADR-0146 decision 2 in part. The agent may learn the desktop's coarse state, and only that.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-workspace-view`: `open_desktop`, covering where its tab goes, the state it reports, and where it is offered. Adds it to the View tools list and the `desktop` tab kind to the layout description.
- `mcp-server`: the security boundary names the desktop's state as the one desktop fact an agent receives.
- `mcp-permissions`: `open_desktop` belongs to Full Terminal Management.
- `bot-message-log`: `open_desktop` is a recorded Terminay action.
- `server-desktop` (introduced by the unarchived `add-server-desktop`): an agent can put the desktop in front of the user, and still gets no desktop operation. This change archives after `add-server-desktop`.

## Impact

- `packages/server-core/src/workspaceView/index.ts`: the `openDesktop` op.
- `apps/terminay-server/src/mcp/`:
  - tool parsing and the view adapter (scope, reply sanitising, the state and note, the tab kind);
  - the MCP host, which hands the adapter the composition's desktop status;
  - dispatcher tables and availability, the control endpoint, stdio tool registration, the terminal adapter, and the bot action list.
- `packages/server-core/src/botService/actionWording.ts`, `packages/server-core/src/agentChat/activity.ts`: wording for the new action.
- `src/workspace/useWorkspaceViewController.ts`, `src/workspace/workspaceView.ts`, `src/App.tsx`: the client applies `openDesktop` through the existing desktop tab store, and reports desktop tabs as `desktop`.
- Tests: view adapter, tool parsing, dispatcher availability and permission tables, stdio tool list, client controller, and the MCP workspace-view E2E.
- No protocol operation, server desktop authority check, or stored state changes.
