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
- A thread for failures that never started a run (a refused start or a failing condition). When the investigation blames the trigger, the blocker's message is in the trigger's thread anyway.
- Thread excerpts in a trigger run's briefing. It names the thread and how to read it, and the trigger's prompt carries the task.

## Decisions

- **`replyThreadId` is the one resolver.** It returns the trigger message's thread, else the origin's `threadId` while its root is still a live top-level message, else null. `recordAction` and the guest-post entry call it synchronously just before recording, after redaction's awaits, so a root deleted meanwhile falls back to top-level rather than losing the entry.
- **The thread is copied into the firing, then the session origin.** A firing already uses the prompt and gate its trigger had when it occurred; the thread follows the same rule, through `PendingSourceEvent.threadId` and `origin.threadId`. Alternative rejected: reading the live trigger, because a run that deletes its own trigger when its issue closes would then record that very action top-level.
- **A blocker's message uses the live trigger's thread.** The blocker belongs to the trigger, not to a run, and a pending notice is posted again after a restart from the trigger alone. A `not_found` falls back to a top-level post with the same key. The one key matters: if the first post succeeded and its thread was then deleted, the fallback conflicts with it, which counts as posted, rather than telling the user twice.
- **Validation happens on save, in `BotTriggers.save`, and first in `prepare`**, before a source's headers are written to the vault, so a refused thread leaves no orphaned secret. A bot without a message log is not given one by the check. `save` the runtime tools and the UI protocol share, resolving through the bot's own message store. The boundary is the bot: an ID from another bot's log is simply not found. An unchanged `threadId` is not checked again, or deleting a message would make every trigger that names it impossible to edit.
- **Actions sit beside replies in the summary, not among them.** `BotThreadSummary.actions?: { count, lastAt, lastSequence }`. Reply counts, faces, notifications and pins keep their meaning. `count` sums folded repeats. With no replies, `replyCount` is 0 and the last-reply fields are null.
- **A fold leaves the row's place alone but moves the thread's latest action.** Folding rewrites a row without touching `sequence` or `change`, on which page snapshots depend. The row keeps a separate server-only `folded` sequence, the fold's own event, and the summary uses it with `updatedAt`, so a repeat after the read position counts as new.
- **New actions have their own mark and are not "marked new".** `terminay-bots` ties pins, the announced count and Clear all unreads to threads marked new, and those keep meaning replies. A pin and the "threads with new replies" control ask the user to read something. A trigger that types every five minutes would hold a permanent pin, which is the noise this change removes.
- **The device's read position covers a thread's actions; server acknowledgement does not.** A thread action's sequence can pass a bot reply in a thread this client never loaded, and acknowledging that would clear its notification. So actions advance only the per-device read position.
- **Dropping the oldest actions past the 2,000 cap announces `message.thread` for the roots they leave**, so no bar shows actions that are gone.
- **Folding compares with the newest entry of the same place.** Threads interleave in one log, so comparing with the log's newest row would stop folding whenever two executions run at once.
- **A list can leave actions out** (`actions: false` on `chat_list` and the client's list). A trigger's briefing asks for it when it says to read its thread, so what the user said there is not buried under rows, and the panel uses it while tool calls are hidden rather than paging through rows it will not draw.
- **The panel reports the actions it showed apart from the posts it showed**, so a thread reached by scrolling back stays read. Only the read position uses them. Hidden actions are not reported, and another bot's are dropped when Chat changes bot.
- **Deleting a root removes its action rows outright**, as the cap does. A deleted post leaves a marker, but the cap counts live actions only, so markers for thousands of actions would fill the log for good.
- **The trigger editor sends back the thread of the trigger as last listed**, not as the form opened, so saving a prompt does not undo a thread the bot changed meanwhile.
- **Briefing thread excerpts ask for posts only** (`actions: false`), for replies and for mentions, whose reply count comes from the same page, or a thread's latest four entries would soon all be actions.

Another bot's inspection sees neither a trigger's `threadId` nor a summary for a thread with only actions, so its answers keep their shape.

Authority is unchanged: the server chooses the thread from its own records, never from the acting call's arguments. No renderer capability is added.

## Risks / Trade-offs

- [Actions are less visible than before] → The reply bar appears for action-only threads, counts actions and marks new ones.
- [Two events per recorded action, so the 2,000-event window is shorter] → Clients already recover from a gap by reading the newest page.
- [An older client shows no bar for a thread with only actions] → It misses them until the thread is opened, where it says "No replies yet" above the rows. The UI ships with the server.
