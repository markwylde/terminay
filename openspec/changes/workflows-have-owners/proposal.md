## Why

A terminal can hold only one workflow, and a bot can hold none. A terminal working through ten issues cannot track ten workflows: its second `create_workflow` is refused while the first is unfinished. A bot that wants a workflow has to open a terminal for it. And a workflow vanishes with its terminal, so nothing can point back at it.

Workflows already show multi-step progress well. They should be usable wherever that work happens.

## What Changes

- Workflows become one server-wide list that can be created, read, updated and deleted. Each has its own id and one **owner**: a terminal or a bot. An owner can have several.
- **BREAKING (behaviour)**: creating or launching a workflow on a terminal adds one. It no longer asks to replace an unfinished one, and `workflow_exists` is no longer returned. A caller can still name one to replace.
- Agents can list and delete workflows, change a workflow's steps, and address any of them by id. With one workflow, the id stays optional.
- A terminal with several shows them as a short list in its panel and opens one below. With one, nothing looks different.
- Bots get workflow tools of their own, with no terminal, and a **Workflows** page listing what they own.
- A bot can show any workflow inside a message with `<workflow id="…">`. It draws the live progress strip and opens to the steps.
- Home lists bot workflows beside terminal ones.
- A workflow can name a pull request, shown as its chip.
- Closing a terminal keeps its workflows as ended, so messages that show them still work.
- Briefings tell bots to use a workflow for work with several steps.

## Capabilities

### New Capabilities
- `workflow-owners`: the server-wide list, owners, several workflows in a terminal, limits and retention, and pull request links.
- `bot-workflows`: a bot's own workflow tools, its Workflows page, and workflows shown in messages.

### Modified Capabilities
- `terminal-workflows`: ownership, lifetime, storage, launching, resuming, launch text and MCP tools no longer assume one workflow per terminal.
- `workspace-dashboard`: Home lists workflows of every owner.
- `mcp-permissions`: the new tools' permission groups.
- `bot-message-log`: the runtime tools include the bot's own workflows.

## Impact

- `packages/server-core`: workflow store, operations and records; bot runtime tools and briefing.
- `apps/terminay-server`: MCP tools, permissions and approval wording.
- `packages/client-core`, `src/workspace`: workflow client, terminal panel, Command Bar, Home, bot tab and Chat.
- Stored workflows move to a new directory on first start.
- Builds on the change `bot-live-status-messages`.
