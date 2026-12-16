## Why

On the Workflows page every row started from the same template reads the same: two issues being worked show as two rows titled "Bot Triggered OpenSpec Workflow". The one thing that tells them apart, the task, is in small grey text, and only when someone thought to rename the terminal.

A workflow has no title of its own. An agent that starts one from a template can give only the template's id, so there is nowhere to say what the workflow is for. A bot also writes its own prompt, so text Terminay types on launch never reaches the agent it starts.

## What Changes

- Each workflow holds an optional, one-line **title** naming its task. Templates and the workflow's name are unchanged.
- `create_workflow` takes an optional `title`, with a template too, and a new `set_workflow_title` tool sets, changes, or clears it later.
- Agents are asked for a title where they cannot miss it: in the tool descriptions, in the launch and resume text, and as a `title_hint` in workflow tool results while an unfinished workflow has none. The hint also reaches workflows already running.
- On Home, a workflow's main label is its title, or its terminal's title when it has none. The workflow's name moves to the small line. Filtering, sorting by Name, and the Workflows widget use the label; grouping by Workflow still uses the name.
- In a terminal's own panel, rail, drawer, and menus, and in the Command Bar, the title leads and the name is secondary. With no title the name leads, as the terminal is already named by its tab.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workflows`: a workflow's title, the tool that sets it, the hint, the launch and resume text, and what the panel, rail, drawer, and Command Bar call a workflow.
- `workspace-dashboard`: the label of a workflow on Home, and the filter, sort, and widget that use it.
- `mcp-permissions`: `set_workflow_title` belongs to Full Terminal Management.
- `bot-message-log`: `set_workflow_title` is a recorded action.

## Impact

- `packages/server-core` workflow service: types, normalisation, store, protocol operation `workflow.set-title`; bot action and chat activity wording.
- `packages/protocol` launch and resume text; `packages/client-core` workflow validation.
- `apps/terminay-server` MCP: tool parsing, adapter, dispatcher, host approval text, stdio registration, bot actions.
- `src/workspace`: Workflows section (wide and compact), Home widget, panel, rail, drawer, menu, Command Bar.
- The session record gains one optional field. Nothing breaks for existing callers or stored workflows.
