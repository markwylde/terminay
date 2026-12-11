## Why

A workflow usually drives one branch in one worktree towards a pull request, but Home's workflow views say nothing about that pull request. To see whether a workflow's pull request is open, merged, or failing CI, a user has to leave Home, find the folder in the sidebar, and read its row (issue #1093).

## What Changes

- The Workflows widget, the Workflows section's columns, Stack cards and List rows, and the phone's Workflows list and workflow page also show the pull request of the folder its terminal stands in: its number, its state (open, draft, merged, or closed), and its checks (failed, running, or passed, with counts).
- In a column, a Stack card, and the phone's workflow page the pull request is a link that opens it in the browser through the guarded external-link path; a column's heading stays the only control that opens the terminal. In the widget, a List row's line, and a phone list row, each one control already, it is shown as text.
- Checks are shown only beside a pull request, never as a control on Home; a branch build without a pull request shows nothing.
- The facts come from the worktree properties the GitHub and Gitea extensions already publish for the folder, exactly as its Folders row shows them. A folder with no remote, no pull request, no sign-in, or an unreachable forge has no properties, and its workflows show no pull request, with no error. No new request, poll, or credential path is added; forge tokens stay in the server vault.
- The window's workspace inventory carries the pull request's URL alongside its number, title, state, and mergeability, so Home can link to it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-dashboard`: a workflow's pull request and checks on Home's workflow views; a column's heading remains the only control that opens its terminal when a pull request link sits below it.

## Impact

- `src/workspace/workspaceInventory.ts` (URL in worktree facts), `src/workspace/homeOverviewItems.ts`, `src/workspace/homeOverviewWidgets.tsx`, `src/workspace/workflows/` (`WorkflowsHome.tsx`, `WorkflowsCompactPage.tsx`, `WorkflowsHome.css`, and the new `workflowPullRequestModel.ts`, `WorkflowPullRequest.tsx`, `WorkflowPullRequest.css`), `src/App.tsx` (open-link wiring), unit tests, and a new end-to-end test that installs a fake worktree-insight extension.
- No server, protocol, extension API, or MCP change.
