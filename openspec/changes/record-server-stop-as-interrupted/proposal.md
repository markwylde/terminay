## Why

When the server stopped in the middle of a bot's task, the bot went quiet and its session looked as though the user had pressed Stop. Nothing said the server had stopped, so neither the user nor the bot could tell why the work ended. On 2026-11-29 a low-memory host restarted Terminay during a long task. The session was saved as *stopped* with no reason, and the bot sat idle until the user asked why.

An orderly server shutdown ends running executions through the same path as the user's Stop. A server that is killed leaves them to the next start, which records *interrupted*, but also without a reason or any word to the user.

## What Changes

- An execution running when the server stops is recorded as *interrupted*, with the reason that the server stopped during it, whether the server shut down in an orderly way or was killed.
- Work still waiting in a bot's queue at an orderly shutdown is recorded with the reason that the server restarted, not that the bot was stopped.
- After the server starts again, the bot's chat gets one fixed notice for each interrupted execution that had been handed its task or was started by a chat message, saying its task may be unfinished and that a message starts a new execution to carry on. Remember executions, check-ins and other executions cut off before hand-over get none.
- Interrupted executions are still never resumed automatically, and an interruption is not a failure: it starts no failure execution.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: *Sessions survive a server restart as records* covers orderly shutdown and the recorded reason.
- `bot-failure-follow-up`: adds that the user is told once when the server stopped during an execution, and that no failure execution starts for it.

## Impact

- `packages/server-core/src/botService/service.ts`: shutdown, `closeLive`, queue cancellation and reconciliation.
- Bot server tests in `packages/server-core/test`.
- No protocol, storage format or UI change: *interrupted* and session reasons already exist and are already shown.
