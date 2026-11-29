## Why

A bot that manages its own triggers shows red "Couldn't create the trigger" errors in chat, and many more of its tool calls fail out of sight. Over two days Quackie had 5 trigger conflicts, 66 bot tool calls refused for wrong arguments (25 of 93 `chat_post` calls), and 8 `open_terminal` calls refused for an old project handle. The conflicts and refusals cost time and tokens even when a retry succeeds.

Three causes:

- Trigger tools check one server-wide revision. Scheduler bookkeeping, run status and other bots' changes all advance it, so a bot's own periodic triggers make its writes stale.
- The model calls bot runtime tools before loading their deferred schemas and guesses the argument names. The refusal (`Unknown tool argument`) names neither the argument nor the accepted ones.
- Project handles last for one server run, but nothing tells the agent, so bots save them in memory.

## What Changes

- Each trigger carries its own revision, which advances only when its definition or blocker changes, or a trigger tool's write to it is accepted. `triggers_update`, `triggers_delete`, `triggers_enable`, `triggers_run`, `triggers_reset`, `triggers_retry` and `outcome_report` check that revision.
- **BREAKING** (bot runtime tools): `triggers_create` takes no revision, and list and get return a revision per trigger instead of one for the server. Runtime tools are listed afresh to every execution.
- `triggers_create` refuses a name another of the bot's triggers already has, and gives that trigger's ID, so a repeated create cannot make a duplicate.
- `triggers_test`, `triggers_memory`, `triggers_reset` and `triggers_retry`, which are listed to bots but do nothing when called, run.
- A refused runtime tool call names every unexpected and missing argument and lists the accepted and required ones.
- The runtime tools an ordinary execution uses are marked to be loaded up front rather than deferred.
- A refused project handle says handles last only until the server restarts and to call `list_projects`. The tool descriptions say the same.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: trigger tools check the trigger's own revision; create is guarded by name; refusals explain themselves; everyday runtime tools are loaded up front.
- `mcp-app-control`: an unresolved project handle tells the caller how to get a current one.

## Impact

- `packages/server-core/src/botService/`: `store.ts`, `triggers.ts`, `triggerState.ts`, `runtimeTriggers.ts`, `runtime.ts`, `runtimeBridge.ts`.
- `packages/protocol/src/bots.ts`: `revision` on `BotTrigger`.
- `apps/terminay-server/src/mcp/`: the project refusal and tool descriptions.
- Stored triggers without a revision read as 0. The Configure panel and its commands are unchanged.
