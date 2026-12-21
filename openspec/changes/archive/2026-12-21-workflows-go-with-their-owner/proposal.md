## Why

Finished workflows pile up on the Workflows page and nobody can clear them (#1428). Closing a terminal keeps its workflows, the page offers no way to delete one, and a bot asked to clean them up cannot reach a workflow whose terminal is gone.

## What Changes

- **BREAKING (behaviour)**: closing a terminal deletes its workflows. A terminal whose shell has ended while its tab is still open keeps them, marked ended, until the tab closes.
- Deleting a bot deletes its workflows, as it does now, and this is stated in one rule with terminals: a workflow goes with its owner.
- When the server starts it deletes workflows whose terminal or bot no longer exists. This clears the ones already left behind.
- Through Terminay MCP, a caller can list, read, change and delete any workflow within its reach by the workflow's id alone, whoever owns it and whether or not its terminal still runs. For a bot with Terminay MCP access that is every workflow on the server. A caller with project reach stays inside its project.
- Every workflow on Home's Workflows page can be deleted, whatever its state, after a confirmation.
- A message that shows a workflow says it is not available once the workflow's terminal is closed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workflow-owners`: a workflow is deleted with its owner, and an ended one can be changed.
- `terminal-workflows`: a terminal's workflows end with its session and go with the terminal; the MCP tools reach a workflow by its id.
- `bot-workflows`: what a message shows after a terminal closes.
- `bot-message-log`: how a workflow action without a terminal is recorded.
- `workspace-dashboard`: deleting a workflow from the Workflows section, and what it says of an ended one.

## Impact

- `packages/server-core`: workflow store, operations, and the composition that binds terminals and bots to them.
- `apps/terminay-server`: the workflow MCP tools, their descriptions, approval wording and recorded actions.
- `src/App.tsx`, `src/workspace`: the Workflows page, wide and narrow, and what Home, its widgets and messages say of an ended workflow.
- Stored workflows with no owner are deleted at the first start. This cannot be undone.
- `openspec/changes/workflows-have-owners` and `mcp-open-server-desktop`, which await their archive: their copies of the requirements changed here follow, so archiving them does not bring the old text back.
