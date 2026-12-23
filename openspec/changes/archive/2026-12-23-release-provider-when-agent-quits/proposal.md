## Why

After an agent quits, its terminal never shows working, finished or attention again, and raises no notification, for any ordinary command (issue #1448). The activity reducer keeps treating the terminal as owned by the departed agent and ignores every progress, command, bell, notification and raw-output signal.

## What Changes

- When the last agent root bound to a terminal is removed or unbound, the terminal goes back to its own evidence, not only when observation was lost.
- A finished agent result the user has not seen stays unread.
- Switching agent integration off returns agent terminals to their own evidence the same way.

## Capabilities

### New Capabilities

### Modified Capabilities

- `terminal-activity-signals`: states that fallback signals apply again once no agent entry is bound to the terminal.

## Impact

`packages/server-core/src/activity/` (`agentService.ts`, `service.ts`, `reducer.ts`). No wire or screen change. `releaseProvider` gains an `agentGone` option. An unseen agent result is listed as a finished command once its agent is gone.
