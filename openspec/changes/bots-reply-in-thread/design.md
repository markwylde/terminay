## Context

Bot executions are fresh agent sessions. Their only view of chat placement is
the briefing (`runtime.ts`), the tool descriptions and the fixed prompts that
start check-in and failure runs or follow up a silent chat. Threads are one
level deep and live in the message log (ADR-0135); `chat_post` already accepts
`threadId`, and a post naming a reply lands in that reply's root thread.

## Goals / Non-Goals

**Goals:** one consistent rule, stated where the bot reads it, with the exact
ID to use, so an answer to a user message lands in that message's thread.

**Non-Goals:** enforcing placement on `chat_post` (a bot may still post
top-level when the user asks for it); moving a trigger blocker's needs-human
post, which belongs to the trigger, not a message; adding `replyThreadId` to
inspection summaries of another bot's executions, since posting into another
bot's thread is refused anyway; any UI change.

## Decisions

1. **The briefing computes the reply line.** Instead of one fixed sentence,
   the briefing picks one of three lines from the trigger message:
   - top-level user message M: "reply in M's thread: pass threadId M to
     chat_post, for progress and the final result too";
   - reply in thread T: "answer in thread T: pass threadId T";
   - check-in on execution W whose `replyThreadId` is X: "post about W in
     thread X";
   - no trigger message otherwise: top-level for unprompted news not tied to
     a message; a report on work a user message started goes in that
     message's thread (its `replyThreadId`).
   Each ends with "if unsure, prefer the thread of the message that caused the
   work". The IDs are message IDs the briefing already carries in its context,
   so no new data crosses the execution boundary.
2. **`replyThreadId` on execution summaries.** A summary already names the
   triggering message's text as `task`. It now also carries the thread that
   request is answered in: the message's `threadId` when it is a reply, its
   own ID when top-level, null without a trigger message or if the message is
   gone. It is scoped like `task`: only the calling bot's own executions, so
   the bot-scoped authority boundary is unchanged.
3. **Prompts point at `replyThreadId`.** Check-in and failure prompts tell the
   bot to post about a request's work in that execution's `replyThreadId`
   (from `sessions_get`, and for failures also `recentFailures`, which the
   briefing builds separately and so gains the field explicitly) and
   top-level otherwise. Stored failure refs and the fixed prompts do not
   change shape. The silent-chat follow-up (chat origins only) says to post
   in the thread of the message being answered.
4. **Trigger runs.** A trigger has no trigger message, so the server cannot
   know which request it follows up. The briefing's trigger paragraph tells
   the bot to name the request's thread ID in the prompt of a trigger it
   creates for that purpose.
5. **Trigger-less needs-human.** It posts once per execution on the bot's
   behalf and the briefing forbids a second post, so the server posts it in
   the thread of the request it concerns: the execution's own
   `replyThreadId`, or for a check-in or failure run the one request thread
   of the work it looks into. If that thread is deleted between lookup and
   post, the post falls back to top-level so the user still hears. A trigger
   blocker's post is unchanged.

## Risks / Trade-offs

- A bot can still ignore guidance; this is a prompt change, not enforcement.
  Accepted: the issue asks for prompt behaviour, and a user may want a
  top-level answer.
- The briefing grows by one sentence; it sits outside the budgeted JSON line.
