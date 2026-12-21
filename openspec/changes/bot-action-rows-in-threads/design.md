## Context

`BotService.recordAction` calls `BotMessageStore.recordActivity` without a thread, although `recordActivity` already accepts one (used for hand-over notices). `BotExecutionRuntime.replyThreadId` already resolves the thread of a chat execution's request. A trigger's origin holds only its ID, name and fire time. A thread's summary is derived from replies alone, so a thread holding only actions has no summary and no reply bar, and nothing would lead to it.

## Goals / Non-Goals

**Goals:**
- One rule for where an execution's activity goes, used by its actions, briefing and needs-human posts.
- The main stream still shows that a thread is active.

**Non-Goals:**
- Moving action rows already recorded.
- A default thread for `chat_post`: ADR-0135 keeps bot posts explicit.
- Showing or choosing a trigger's thread in the trigger editor. The editor only keeps it.
- Moving Remembered entries, or a check-in's or failure investigation's own actions, into the thread of the work they look into. Those have no thread of their own.

## Decisions

- **`replyThreadId` is the one resolver.** It returns the trigger message's thread, else the origin's `threadId` while its root is still a live top-level message, else null. `recordAction` and the guest-post entry call it synchronously just before recording, after redaction's awaits, so a root deleted meanwhile falls back to top-level rather than losing the entry.
- **The thread is copied into the firing, then the session origin.** A firing already uses the prompt and gate its trigger had when it occurred; the thread follows the same rule, through `PendingSourceEvent.threadId` and `origin.threadId`. Alternative rejected: reading the live trigger, because a run that deletes its own trigger when its issue closes would then record that very action top-level.
- **A blocker's message uses the live trigger's thread.** The blocker belongs to the trigger, not to a run, and a pending notice is posted again after a restart from the trigger alone. A `not_found` falls back to a top-level post with the same key.
- **Validation happens on save, in `BotTriggers.save`**, which the runtime tools and the UI protocol share, resolving through the bot's own message store. The boundary is the bot: an ID from another bot's log is simply not found. An unchanged `threadId` is not checked again, or deleting a message would make every trigger that names it impossible to edit.
- **Actions sit beside replies in the summary, not among them.** `BotThreadSummary.actions?: { count, lastAt, lastSequence }`. Reply counts, faces, notifications and pins keep their meaning. `count` sums folded repeats. With no replies, `replyCount` is 0 and the last-reply fields are null.
- **New actions mark the bar but never pin it.** A pin and the "threads with new replies" control ask the user to read something. A trigger that types every five minutes would hold a permanent pin, which is the noise this change removes.
- **Folding compares with the newest entry of the same place.** Threads interleave in one log, so comparing with the log's newest row would stop folding whenever two executions run at once.
- **Briefing thread excerpts ask for posts only** (`actions: false`), for replies and for mentions, or a thread's latest four entries would soon all be actions.

Authority is unchanged: the server chooses the thread from its own records, never from the acting call's arguments. No renderer capability is added.

## Risks / Trade-offs

- [Actions are less visible than before] → The reply bar appears for action-only threads, counts actions and marks new ones.
- [Two events per recorded action, so the 2,000-event window is shorter] → Clients already recover from a gap by reading the newest page.
- [An older client shows no bar for a thread with only actions] → It hides them, but shows nothing wrong; the UI ships with the server.
