# ADR-0163: A chat session that ends without posting is asked once

Status: accepted
Date: 2026-12-03

## Context

A bot's agent reaches the user only through an explicit chat post; its output
stays in execution diagnostics. Agents sometimes answer a user in their final
output and end, so the user who wrote gets no reply (#800). Forcing a post
would make bots chatter when silence is right, for example when the task is
done and already visible elsewhere. Claude Code executions keep the agent's
input open between turns, which ADR-0149's done check already uses.

## Decision

1. The briefing tells every execution plainly that the user only sees chat, not
   its session history or output, and to post with `chat_post` if the user seems
   to expect a reply.
2. When a chat-triggered execution with an open agent input finishes a
   successful turn with nothing pending and has posted nothing (an outcome
   report that posts for it counts), Terminay writes one follow-up turn on that
   input. It states what was noticed and leaves the decision to the agent,
   saying no reply is fine when none is needed.
3. At most one follow-up per execution. After it, the execution ends as it
   otherwise would, whatever the agent does; an error in the follow-up turn
   itself does not fail the finished task.
4. No follow-up for non-chat origins, for an execution ended by an accepted
   done answer (whose check already covers posting), or for a failed turn.
5. The follow-up uses no timer and no new authority: it is driven by the turn
   end, written on the execution's own input, and checks only that execution's
   posts in its bot's log.

## Consequences

- A silent chat session costs one more short turn.
- Codex executions, which take one input and exit, get the briefing only.
- Any runtime added later that keeps its input open should support the
  follow-up; one that does not gets the briefing only.
