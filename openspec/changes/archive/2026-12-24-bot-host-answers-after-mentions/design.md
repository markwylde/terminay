## Context

`BotMentionHandOvers` (`botService/mentions.ts`) stores one durable record per user message with mentions: the ordered bots, the next index, what it waits on, and the execution ID reserved for each bot. `advance()` starts each bot when the execution before it ends, and drops the record after the last one. It is driven by session `state` events, message changes and `mention_hand_over`, and reconciled after a restart.

ADR-0177 decision 4 says posts never start executions, and rejects letting a post in another channel wake its bot, because that creates loops. This was observed on a real server: the host's execution ended at 20:01:17, the mentioned bot replied at 20:01:38, and no host execution followed.

Boundary crossed: the bot-to-bot boundary (ADR-0093 scoping, ADR-0138, ADR-0177). Text written by a mentioned bot now reaches a host execution that the server starts, where before it reached only later executions the user or a trigger started.

## Goals / Non-Goals

**Goals:**

- The host reads the mentioned bots' replies without the user posting again.
- At most one closing turn per user message, across restarts.
- Bots still cannot start, steer or loop each other.

**Non-Goals:**

- Waking a bot for posts made in its channel outside a hand-over (the Can read them and post level). Those still start nothing.
- A turn for the host after each mentioned bot.
- Showing the closing turn as waiting in the message. "Waiting to answer" keeps naming mentioned bots only.
- Resolving @mentions in the closing turn's posts.

## Decisions

### 1. The closing turn is a step of the hand-over, not a reaction to a post

When every bot in the order has been dispatched or passed over, `advance()` settles the hand-over instead of dropping it. The server schedules the turn because the user's message asked for a hand-over. A post only decides whether the already scheduled turn is worth running.

*Alternative:* wake the host whenever a guest posts in its channel. Rejected for ADR-0177's reasons: it loops, and gives any bot with the post level a way to drive another.

*Alternative:* deliver the reply to the host's ended execution. Rejected: executions are immutable once ended.

### 2. It waits for every execution of the hand-over

`mention_hand_over` lets an execution be released while it runs, so the last bot's end does not mean everyone is done. Settling looks at the host's opening execution and every reserved execution. While one is active, `waitingOn` is set to it, and its end pokes the record as today. `waiting()` is then empty, so `holding()` reports nothing and check-ins do not offer a release. The closing reservation is looked at before this wait and is never one of the executions waited for or read for replies.

*Alternative:* wake the host on the last bot's end alone. Rejected: a released bot could reply after the closing turn, which is the bug again.

### 3. It runs only when there is a reply to read

A new host hook, `replied(hostId, threadId, executionIds)`, is answered by `BotMessageStore.hasGuestReply`: a live, non-action row in that thread, with an `authorBotId`, whose `executionId` is one of the hand-over's reserved executions. A deleted reply does not count. When no bot replied, the record is dropped as today.

### 4. The reservation reuses `reserved`, keyed by the host's own ID

The host can never be in `order`, because a mention of the channel's own bot is plain text. So `reserved[hostId]` is free to hold the closing execution's ID, and the stored format does not change. It is written before dispatch, and `dispatchExecution` is idempotent under a reserved ID. After a restart, a reserved ID with a session ends the record, and one without a session is dispatched again under the same ID. A closing turn that was reserved is dispatched even if the reply was deleted while the server was down. The record is dropped as soon as the closing turn is dispatched: nothing waits on it. The overflow notice is recorded after the record is dropped, as today, so a restart cannot repeat it.

### 5. A new session origin, `mention-replies`

`{ kind: 'mention-replies', messageId, threadId }`, on the host's own channel. It is not `chat`: a chat origin is tied to the message's one dispatch, resends its attachments to the agent, and is nudged when it posts nothing (ADR-0163), whereas a closing turn may rightly post nothing. It is not `mention`: that origin carries a grant on another bot's channel.

The runtime treats it as work in the hand-over's thread: `replyThreadId` returns that thread, so its Terminay actions are filed there. `triggerMessageId` stays null, so no attachment is copied and no chat behaviour applies. The briefing reads the origin's message as `triggerMessage`, and the origin's thread (the message itself may be the root, so `message.threadId` is not enough) with its latest replies at up to 1024 bytes each, trimmed in the existing order. Guest replies in `thread` carry `authorBot`, and count for the untrusted-data sentence, for every execution briefed with a thread. It is an ordinary execution of the host otherwise: its own slots, queue limit, sign-in, approval mode, check-ins and failure follow-up.

### 6. What it is told

Fixed text: the mentioned bots have finished and replied in the thread; read the thread; carry on with what the user asked for, using the replies as information; post there only if there is something to say; end without posting otherwise; no further turn follows. The replies stay marked as untrusted data, not instructions.

### 7. Cancelling

`userStopped()` today acts only when bots are still waiting. Once no bot is left to dispatch, the hand-over waits for all its running executions, so a user stop of any of them, a released one included, drops the record and the closing turn never runs. Checking only `waitingOn` would make the outcome depend on which one was looked at first. No "not asked" notice is recorded, since no bot was left unasked. The overflow notice is still recorded, because the hand-over has ended. Other cancellations already drop the whole record.

`BotService.stop` is shared by the user's Stop and by `sessions_stop` / `sessions_replace`, and today calls `userStopped()` for both, against the contract. It takes who is stopping, and only a user's stop cancels.

### 8. When it cannot start

A disabled host, or a refused start, records an action entry in the thread saying that the replies were not handed back and why. The record is then dropped. A host being deleted has already lost its hand-overs, and a message deleted while the turn starts ends the hand-over silently. A refused start closes any session record it left queued. A stop of the server mid-start keeps the reservation, as for a mentioned bot.

### 9. Editing while settling

The record now outlives the last mentioned bot's turn when a released execution is still running. `edited()` changes nothing once that turn has ended, so an edit then can neither add a bot nor cancel the closing turn.

## Risks / Trade-offs

- [One more agent run for each answered hand-over] → It runs once at the end, only when there is a reply, and is told to end quickly when nothing is left to do.
- [Prompt injection: guest text reaches a host execution with the host's authority] → The same text already reaches the host's later executions. It is marked untrusted, the user's message is named as the task, and the thread is one the user opened by mentioning.
- [A host that replies "thanks" every time adds noise] → The prompt says to post only when there is something to say.
- [A released host that already read the reply is still woken] → Accepted: the server cannot tell what an execution understood, and the closing turn can end at once.

## Migration Plan

Hand-overs already stored gain a closing turn when they settle; their format is unchanged. An older server refuses a stored session with the new origin, as it does for every origin added before.

## Open Questions

- None left. ADR-0177 decision 4 was revisited in part: a mentioned bot's post now decides whether a turn the user's message scheduled is run. ADR-0232 records it.
