## Why

A user answering an MCP approval prompt cannot see much of what they are
allowing. Saving a shell profile lists environment variable names without their
values, so `BASH_ENV=/tmp/evil.sh` looks like any other `BASH_ENV`. Workflow
prompts show step titles but not the prompts an agent will follow. Closing a
tab, deleting or reordering folders and closing a workspace window do not say which one.
The prompt builder in `apps/terminay-server/src/mcp/host.ts` leaves these out
(issue #1514).

## What Changes

- The shell profile prompt shows each variable as `NAME=value` (or that it is
  unset), the startup mode, and any icon and color.
- Workflow and workflow template prompts show the opening prompt and each
  step's prompt. Attaching a template shows the prompts it copies; a workflow
  being replaced is named by id, and a pull request address is shown.
- Closing a tab, deleting a folder, reordering folders and closing a workspace
  window name what they affect. A folder, tab or window the caller cannot reach is
  refused before anyone is asked.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-permissions`: prompts state shell profile values, workflow prompts and
  the names of affected workspace items.

## Impact

`apps/terminay-server/src/mcp/host.ts` and its approval tests. No protocol,
client or storage change.
