## Why

A Claude Code bot asked to "wait 10 seconds then reply" posts its reply, then stays
**Working** for about five minutes, until the done check asks whether it is finished.
Sessions shows "Held open by background work… Waiting for a follow-up turn for a finished
background task", but no work is left and no further turn ever comes.

The cause is how Terminay counts follow-up turns. It adds one for every completed or
failed `task_notification` and expects a new `system init` for each. But Claude Code also
sends a `task_notification` for foreground Bash calls and for subagents. And it folds a
background notification into the running turn whenever the main agent's tool result and
next model call follow it. None of these starts a new turn, so the count never returns to
zero and the finished session waits for the five-minute check. See
`openspec/adr/evidence/claude-code-absorbed-task-notifications.md`, measured on the 2.1.312
bot pin.

## What Changes

- A Claude task notification no longer expects a follow-up turn once a main-agent tool
  result and then a main-agent model response follow it in the same turn. Every other
  notification still expects one, as before: one after the turn's last tool result, one
  after its result, and one in a turn that ends straight after a tool result.
- A Claude session whose background work has ended, and whose notifications were all
  absorbed in-turn, closes the agent's input after its final result instead of waiting for
  the done check.
- The expected follow-up count in Sessions' "Background work" panel drops when a
  notification is absorbed, so the panel stops promising a turn that will never come.
- Unchanged: the done check and its interval, Codex, and how listed background tasks hold a
  session open.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: a new requirement says only a task notification that starts a turn holds
  a Claude bot open. It is separate from "Claude bot approvals survive background work",
  which the unarchived `bot-asks-before-ending-background-wait` change also modifies. Archive
  that change first.

## Impact

- `packages/server-core/src/botService/native.ts`: `BotNativeClient`'s count of expected
  follow-up turns.
- `packages/server-core/test/bot-native.test.mjs`: new cases for absorbed notifications.
- New evidence file `openspec/adr/evidence/claude-code-absorbed-task-notifications.md`.
- No protocol or persistence change and no UI code change. Sessions' existing "Background
  work" panel shows the corrected count.
