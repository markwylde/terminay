## Context

Each bot owns a durable message log (`BotMessageStore`, one `messages.json` per bot), its own container, and runtime tools bound to the calling execution (`BotRuntime` in `runtime.ts`). Every accepted user post starts a fresh execution (`postUserMessage` → `startUserMessage` → `dispatchExecution`). Bot posts never start one. Rows record `author: 'user' | 'bot'`, and `'bot'` always means the log's own bot.

Cross-bot reach today is ADR-0138: with `inspectOtherBots` on, the `bots_*` tools in `runtimeInspect.ts` read another bot through field allowlists. They never write.

Long-running executions are watched, never timed out (ADR-0149). `BotCheckIns` starts a check-in execution at every 15-minute mark of a running execution, from the session `state` listener in `service.ts`. `BotFailureFollowUps` is a durable per-bot state module driven by the same listener. Its pattern (a `loadRebuildableStateSync` file per bot, reconciled after restart) fits the hand-over state.

Boundaries crossed: the bot-to-bot boundary (ADR-0093 scoping, ADR-0138). Nothing here touches project, window, terminal-session or Electron privilege boundaries. All of it is server-side bot work, and the renderer only displays.

## Goals / Non-Goals

**Goals:**

- A user can @mention bots in a host's channel. The host runs first, then each mentioned bot in the order written, all answering in one thread of the host's channel.
- A mentioned bot gets a one-thread, one-execution grant to read and reply, whatever its settings.
- One **Other bots** choice (Can't see them / Can read them / Can read them and post) replaces Inspect other bots, and the post level allows posting anywhere in another bot's channel.
- Waiting on a host has no deadline. Check-ins steer it, and `mention_hand_over` releases early.

**Non-Goals:**

- A composer autocomplete for @names. The name is typed in full, and a picker can follow later.
- Follow-up replies re-running every bot that joined a thread. A plain reply runs only the host, and the user @mentions again to bring a bot back.
- Bots @mentioning bots. Mentions in bot posts are text, by design.
- Running mentioned bots in parallel.

## Decisions

### 1. Mentions are resolved once on the server and stored as IDs

`postUserMessage` resolves mentions under the bot's `serialize` section, against `this.bots.list()`. It matches `@` plus a full name, case-insensitively, longest name first, at a word boundary. The resulting bot IDs are stored on the row as `mentions: string[]`, with `mentionsOverflow` for names beyond five. Names are unique per server and at most 40 characters, so the match is a bounded scan.

*Alternative:* the client sends the IDs. Rejected because the client is untrusted, and a picker would then be required.

*Alternative:* re-resolve by name at hand-over time. Rejected because a rename between post and turn would change who answers.

### 2. One durable hand-over record per message, owned by the host

New module `botService/mentions.ts` (`BotMentionHandOvers`), modelled on `failureFollowUps.ts`. Each host bot has a state file holding pending hand-overs:

```
{ messageId, threadId, order: [botId...], next: index,
  waitingOn: executionId | null,      // the execution it waits to end
  dispatched: { [botId]: executionId } }
```

It is driven by the existing session `state` listener. When the `waitingOn` execution leaves `queued/running/needs-you`, the record advances and dispatches the next bot. On `reconcile()` after restart, the records are walked and any whose `waitingOn` has ended advance. `dispatched` is written before the dispatch call returns, using a reserved session ID as `dispatchExecution` already supports through `reservedId`. A crash then leaves at most a reserved ID that reconciliation recognises, never a second dispatch.

The host's own execution is found through the message's `dispatch.executionId`. A `dispatch.state === 'failed'` counts as ended.

*Alternative:* store the hand-over on the message row. Rejected because rows are communication records with revisions, and the hand-over is server scheduling state that clear and delete must cancel without rewriting history.

### 3. Mention executions are a new origin in the guest's own queue

`BotSessionOrigin` gains `{ kind: 'mention', hostBotId, messageId, threadId }`. The guest's execution goes through the guest's `dispatchExecution`. It uses the guest's container, slots, queue limit (20), sign-in and approval mode, so nothing about the host's admission changes. A refused dispatch (`busy`, disabled, deleting) becomes a "could not be reached" action entry in the host's thread, and the record advances.

### 4. The grant is derived from the execution's origin, not stored

`chat_list`, `chat_get` and `chat_post` take an optional `botId`. In `runtime.ts`, a new `channelAccess(source, botId, threadId)` returns one of: own; `post-any`; `read-any`; `thread`, when `source.origin.kind === 'mention'`, `origin.hostBotId === botId` and the thread equals `origin.threadId`; or forbidden. The setting is read from the bot's current record on every call, as ADR-0138 requires. A live check uses `this.current(id)`, so an ended or revoked execution is refused like any runtime call. Forbidden is returned before looking up the target bot, so it reveals nothing.

Reads through `read-any` reuse the allowlisted inspection projection (`runtimeInspect.ts`, `bots_chat_list` / `bots_chat_get`). The new `botId` path then has the same fields and redaction, and no second projection to keep in step.

### 5. Guest posts are rows in the host's log with `authorBotId`

`BotMessageStore.post` gains an optional `authorBotId`, accepted only with `author === 'bot'`. A row without it means the log's own bot, so stored state needs no rewrite. The idempotency hash includes `authorBotId` only when present, so existing keys hash as before.

`BotService.postGuestMessage(executionId, hostBotId, …)` redacts with the posting bot's credentials, captures attachments from the poster's container (`readBotAttachment` on the poster's bot ID), and stores them in the host's attachment storage. It posts under the host's `serialize` section, then records an action entry in the poster's own log. That entry's target is a new `bot-message` action target holding host bot ID, message ID and thread ID. Bot posts already never dispatch, so no change is needed to keep guests from starting executions.

`hasPost(botId, executionId)` and the bot-post notification keep working on the host's log. The guest execution's own ADR-0163 "did it post" check must also count a guest post. `hasPost` therefore takes the poster's execution ID across logs: the service checks the poster's own log and the action entry it recorded.

### 6. Briefings

In `runtime.ts briefing()`:

- **Host with a pending hand-over:** add `handOver: { waiting: [{botId, name}], threadId }` and fixed guidance text. It is never trimmed, since it is a few hundred bytes.
- **Mention origin:** add `mention: { host: {id, name}, thread }`, built like the existing `thread` context but read from the host's log, and trimmed in the same order.
- **Guest authors:** wherever messages are listed (`recentMessages`, thread replies), a row with `authorBotId` carries `authorBot: name`. The untrusted-data sentence is added once if any appear.

### 7. `mention_hand_over` runtime tool

It takes an optional `sessionId`. Allowed when the caller is the hand-over's `waitingOn` execution, or a check-in whose `origin.watchedSessionId` is that execution. It advances the record exactly as an end would, and the record's `waitingOn` becomes the newly dispatched execution. It is idempotent because it acts on the record only when `waitingOn` still matches.

### 8. Cancellation

- **Message delete, root delete and clear:** the message store emits `changed`, and `BotMentionHandOvers` drops records whose message is gone. Clearing drops all of the host's records.
- **Host deleted:** `removeBot`.
- **User Stop:** the existing user-stop path already distinguishes a user stop from coordination stops. It tells the hand-over module, which drops the record and records the "not asked" action entry. A stop by another execution (`sessions_stop`) or by a check-in counts as an end, and the record advances.

### 9. Edits

`editUserMessage` re-resolves mentions. `BotMentionHandOvers.edited()` keeps `dispatched` and the bots already passed, drops undispatched bots no longer named, and appends new ones. When a record has finished, an edit adds nothing.

### 10. Setting shape and load mapping

Protocol: `otherBots?: 'none' | 'read' | 'post'` replaces `inspectOtherBots?: boolean`. `store.ts` reads `otherBots` when present. When it is absent, a stored `inspectOtherBots: true` loads as `'read'`, and anything else as `'none'`. Saves write only `otherBots`. `runtimeInspect.ts` checks `otherBots !== 'none'`.

UI: in `BotAgentPanel.tsx` the switch becomes a `Choice` from the design system, anchored to its button and bleeding into it (rule 27). It saves on change like the other Agent-tab settings. The explanation for the chosen level sits below it, followed by the mention sentence.

### 11. Transcript

`transcriptModel.ts` and `BotTranscript.tsx` / `BotThreadPanel.tsx` choose the avatar and name from `authorBotId` when present, using `useServerBots` for the current name. A missing bot shows "Deleted bot" with a neutral avatar. Mentions are rendered by splitting the user text at the recorded names, shown as a token style from the design system. The message footer shows "Terminay is waiting to answer" from a `handOver` summary that the message list projection derives from the hand-over state.

## Risks / Trade-offs

- **A host that never ends blocks its mentioned bots indefinitely.** This is by design. Check-ins every 15 minutes name the waiting bots and can call `mention_hand_over`, and the user can stop the host. Stopping cancels the chain, so the user can then @mention again.
- **Guest content in the host's context is a prompt-injection path.** It is the same class as ADR-0138 reads. It is marked untrusted in tool descriptions and briefings, and the grant only lets the guest write into a thread the user created by mentioning it.
- **Cross-log writes take two `serialize` sections** (host log, then poster's action entry). Taking them in a fixed order (host then poster) avoids deadlock. A failure after the host post leaves the action entry missing, which is acceptable because it is not authoritative.
- **Briefing size.** Mention context competes with the guest's own recent messages. It is trimmed in the existing fixed order, thread-first.
- **The setting rename breaks external profile writers.** Only the server's own UI writes profiles, and the load mapping keeps stored bots working.

## Migration Plan

- A profile stored with `inspectOtherBots: true` loads as `otherBots: 'read'`, and anything else as `'none'`. The first save writes `otherBots` only.
- Message rows without `authorBotId` or `mentions` read as the log's own bot with no mentions.
- Hand-over state files are new. A missing file means no pending hand-overs.
- Rollback: an older server ignores `otherBots` and `authorBotId`. Guest posts would render as the host's, and inspection would read as off until set again. No data is lost.

## Open Questions

- In-force ADRs revisited: ADR-0138 (inspection is read-only, and the tools "grant no way to act on another bot") is superseded in part by the new cross-bot posting ADR. ADR-0149 (no bot time limits, check-ins) is superseded and widened by the new "waiting on an agent has no deadline" ADR, which keeps all of 0149's decisions.
