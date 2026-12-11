## Why

When a bot or agent closes a terminal with the MCP `close_terminal` tool, the tab stays open with "This session has ended and can't be resumed." The user has to close every one by hand. Sometimes an agent wants that: it is done with the terminal but wants the output left for audit. Usually it is a throwaway check and the tab is clutter. Only the agent knows which, so it should say.

Today `close_terminal` only kills the session (`apps/terminay-server/src/mcp/terminalAdapter.ts`), so the tab is always left behind.

## What Changes

- `close_terminal` removes the terminal's tab after ending its session, by default. No confirmation prompt is shown, and no client needs to be reachable.
- `close_terminal` takes an optional `keep_tab` boolean. With `keep_tab: true` it ends the session and leaves the tab showing its last output, marked as ended. This is how it behaves for every call today.
- The result says whether the tab was kept.
- **BREAKING** (agent-visible): a call without `keep_tab` now removes the tab. An agent that relied on the tab staying must pass `keep_tab: true`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: `close_terminal` removes the tab unless `keep_tab` is true. The project-implicit tool list changes, and a new requirement covers closing.

## Impact

- `apps/terminay-server/src/mcp/stdio.ts`: tool schema and description.
- `apps/terminay-server/src/mcp/dispatcher.ts`: parse `keep_tab`.
- `apps/terminay-server/src/mcp/terminalAdapter.ts` and `host.ts`: end the session, then close the panel as a server host command.
- Tests: `apps/terminay-server/test/terminal-adapter.test.mjs`, `stdio.test.mjs`, the bot MCP action tests, and an E2E check in `e2e/bots.spec.ts` or `e2e/home-workflows.spec.ts`.
- No protocol, persisted-state or renderer change. `close_tab` is unchanged.
