## Context

A chat execution's agent communicates only through `chat_post`; its own output
stays in execution diagnostics. The briefing line describing this reads as
jargon ("diagnostic"), and agents sometimes answer in their final output and
end. The user then sees nothing.

Claude Code executions keep the agent's input open between turns
(`native.ts`), which ADR-0149's background-wait done check already uses to put
a message to the agent. Codex executions take their task as one input and exit.

## Goals / Non-Goals

**Goals:** one calm, non-pressuring double-check for a chat session that ended
silently; a plainer briefing line; no interference with the done check.

**Non-Goals:** forcing a post; following up non-chat origins (`trigger`,
`run-now`, `failure`, `check-in`, `remember`), where silence is normal;
starting a new process to follow up a Codex execution.

## Decisions

1. **Where the follow-up fires.** In `BotNativeClient` (Claude Code driver
   only), at a `result` that would otherwise end the execution: no background
   tasks, no pending wake-ups, no unstarted done check or follow-up. It is sent
   only when nothing has gone wrong (`!failed`, no earlier recorded error, no
   lost approval stream, no background-ceiling report), the execution is still
   active and not cancelled, closed or done, and the owner has offered a
   follow-up whose check says one is wanted. The client writes one user turn
   on the open input instead of closing it, and treats the next result like any
   other turn end. Background work started in that turn still gets the usual
   done check; a second follow-up is never sent.
2. **Turn accounting.** The follow-up's own `init` is charged to an unstarted
   follow-up counter first, exactly like an unstarted done check, so a
   background notification that arrives before it starts keeps its own turn.
   The counter is part of the "nothing pending" test.
3. **A failed follow-up turn does not fail finished work.** The task already
   ended successfully before the follow-up, so an error result or assistant
   error in the follow-up turn itself, a crash, a broken pipe or a non-zero
   exit while only that turn is outstanding is written to the runner output
   and the execution still completes. Errors in later turns (background work the agent
   started in the follow-up turn) count as usual. A user stop during the
   follow-up turn ends the execution as stopped.
4. **Who decides it is wanted.** `BotService` offers it when binding the client
   of an execution whose origin is `chat`. The client calls the check at the
   turn end, so posts made during the turn count. It is true when the message
   log holds no bot message (not an action entry) whose `executionId` is this
   execution, including posts since deleted (`rows`, not the visible list).
   Every post path records that id: `chat_post` and a needs-human
   `outcome_report` through `postBotMessage`, and a needs-human report on a
   trigger through the trigger blocker's post.
5. **No double prompting with the done check.** A turn that ends because the
   agent's done answer was accepted never gets the follow-up: the done check
   already asks it to finish "anything you meant to post". The follow-up is
   only ever sent at a natural end, and only once. A session that answered a
   done check "still waiting" and later ends naturally still gets it, since it
   never confirmed it had posted what it meant to. The background-wait spec's
   "completes the execution in the usual way" includes this follow-up.
6. **Wording.** The follow-up says what was noticed and leaves the decision to
   the agent: "Just checking: you didn't post anything to chat this session.
   The user only sees chat, not your session output. If they're expecting a
   reply, post it with chat_post now. If no reply is needed, that's fine, you
   don't need to do anything." No "must", "failure" or "warning".
7. **Transcript.** The client emits the text; the service appends it as a user
   entry, like the done check, so session details show why there was a second
   turn.
8. **Codex.** Not followed up: it has no open input, and a resumed process is a
   larger change than this issue warrants. Codex sessions get the clearer
   briefing only.

## Boundaries

The follow-up stays inside the execution's own process and its own credential
lease: it is written on that execution's input, and the post check reads only
that bot's log for that execution id. No new authority, no new runtime tool,
and no cross-execution reads. The session-to-chat boundary is unchanged: only
an explicit `chat_post` reaches the user.

## Risks / Trade-offs

- One extra short turn per silent chat session. Bounded at one.
- An agent may post something unneeded after the nudge; the calm wording and
  explicit "that's fine" limit this.
- A failed turn (error result) is not followed up; it is a failure and the
  existing failure paths report it.
- In approval mode, a `chat_post` in the follow-up turn may need the user's
  approval and put the session into needs-you, as any post does.
- If a background notification lands after the turn end but Claude starts its
  turn before the follow-up's, that turn is taken for the follow-up's: its
  errors are ignored and the follow-up turn's count. The window is a few
  milliseconds and needs a task that ended without its list being updated.
