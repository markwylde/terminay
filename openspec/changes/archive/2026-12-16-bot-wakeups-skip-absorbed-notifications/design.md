## Context

`BotNativeClient` (`packages/server-core/src/botService/native.ts`) keeps a Claude
execution's standard input open after a `result` while `background_tasks_changed` lists
work or `claudePendingWakeups` is above zero. Every `task_notification` with status
`completed` or `failed` adds one to the count. A `system init` that is neither a done
check's turn nor the chat follow-up's turn subtracts one. When the count stays above zero
with nothing listed, the session waits, and only the five-minute done check lets it end.
That check is specified by the implemented, not yet archived change
`bot-asks-before-ending-background-wait` and recorded in ADR-0149.

The evidence in `openspec/adr/evidence/claude-code-absorbed-task-notifications.md`
(measured on the 2.1.312 pin) shows notifications that never start a turn:

- A foreground Bash call's, which arrives just before its own tool result.
- A subagent's, and those of the commands it ran, which arrive before the main agent's
  tool result for that subagent.
- A background task's, when a main-agent tool result and the next main-agent model call
  follow it in the same turn.

Each leaves the count stuck above zero. The 2026-12-07 "wait 10 seconds then reply" chat
session that stayed Working after its reply is this case.

## Goals / Non-Goals

**Goals:** count only notifications that start a turn of their own, so a finished session
ends at its final result. Keep every notification that does start a turn counted. When in
doubt, keep counting: a wrong count costs at most a five-minute hold, but a dropped
turn loses the agent's reaction to its own work.

**Non-Goals:** changing the done check, its interval or its wording. Codex. Any timer or
grace period. Reading notification text out of the model transcript.

## Decisions

1. **A notification is absorbed once a main-agent tool result and then a main-agent model
   response follow it in the same turn.** The client tracks two counts of completed or
   failed notifications, both already in `claudePendingWakeups`:
   - `uncarried`: received in the running turn since its last main-agent tool result.
   - `carried`: those a main-agent tool result has since followed.

   A main-agent `user` event with a `tool_result` part moves `uncarried` into `carried`.
   The next main-agent `assistant` event without an `error` subtracts `carried` from
   `claudePendingWakeups` (never below zero). An errored response carried nothing. No wait
   is open mid-turn, so the next result's wait state shows the updated count. A `result` or `system init` zeroes
   both without subtracting, so a notification after the last tool result, during the final
   model call, after the result, or in a turn that ends straight after a tool result stays
   counted.
   *Alternatives:*
   - Count only notifications received while no turn runs. This drops the final-model-call
     case (probe 3), which does queue a turn that Claude would lose when input closes.
   - Count only tasks listed in `background_tasks_changed`. This fixes foreground commands
     but not the absorbed background case reported here.
   - Subtract on the tool result alone. This loses a turn if the turn ends without another
     model call.
   - A grace delay after the result. This conflicts with ADR-0149 and ADR-0178, which allow
     no deadlines.
2. **Only main-agent events count.** A subagent's tool results and model responses
   (non-null `parent_tool_use_id`) feed the subagent's own loop. Probe 5 shows the main
   agent's tool result for the subagent carrying a background notification that arrived
   mid-subagent, and nothing earlier is relied on.
3. **Nothing else moves.** The done check, the chat follow-up, `stop_task`, `stopped`
   notifications, and approval handling are unchanged. The chat follow-up may now be sent
   at the first result rather than after a done check, which is the turn it was designed
   for (ADR-0163). The `followUps` figure in the server's background-wait state comes from
   the same counter, so it drops when a notification is absorbed.
4. **A separate ADDED requirement, not a MODIFIED one.** The unarchived change
   `bot-asks-before-ending-background-wait` modifies "Claude bot approvals survive
   background work". Adding a separate requirement avoids two deltas rewriting the same
   block. Archive that change before this one.

Boundary: this stays inside the execution's server-side adapter. It parses the agent's own
stdout stream and grants nothing. Agent output can only make the server close the agent's
input sooner. The approval channel and runtime authority are unaffected.

## Risks / Trade-offs

- [A notification lands after a tool result is emitted but before the next model request is
  built, so it is absorbed yet still counted] → As before: the done check ends the
  session after five minutes. The window is milliseconds.
- [A turn ends after a tool result with no further model call] → The notification stays
  counted and the input stays open for its turn, so no turn is lost.
- [A future Claude Code changes how it delivers notifications] → The evidence file records
  the measured versions and tests pin the observed order. Re-measure when the pin moves.

## Migration Plan

None. The change is in-process state only and applies to executions started after deploy.
