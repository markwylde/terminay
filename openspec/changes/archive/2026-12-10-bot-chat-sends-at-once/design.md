## Context

`BotComposer` owns the whole send today: it uploads pending files, awaits `client.post`, and only then clears the draft, and only if the draft still reads exactly what was sent. While the post is pending a `sending` flag ignores Enter and shows **Posting…**. On the server, `postUserMessage` stores the message, announces it with a `message.posted` event, and then starts the reply execution before it answers, so the answer can lag the stored message by seconds (container start). Any text typed during that wait is appended to the still-present draft, so the draft no longer matches and is not cleared, and the next Enter posts the old text again with the new text after it. The reproduction in `scripts/bots-ui.test.mjs` shows posts `["first", "firstsecond"]` for the main chat and `["one", "onetwo"]` for a thread.

The post itself is already idempotent: the client sends a key, and the server returns the original message for a repeated key with the same content (ADR-0093 message log; Durable messages and attachments). This change stays entirely in the workspace UI; it crosses no server, protocol or authority boundary. The renderer still reaches the server only through `BotMessagesClient` over the existing transport.

## Goals / Non-Goals

**Goals:**
- The composer clears the moment a message is sent and never waits on the network.
- Every sent message is visible at once, with a sending state, and turns into the stored message exactly once.
- A failed post is visible where it was sent, with Retry (same key, same upload tokens) and Discard.
- The same behaviour for thread replies.

**Non-Goals:**
- No protocol change (for example, echoing the idempotency key on stored messages).
- No persistence of unsent messages across reloads or tab closes.
- No change to start-failure warnings (a stored message whose execution fails to start), which keep their existing Retry/Dismiss.

## Decisions

### An outbox owned by the bot's tab, not the composer

The bot's tab (`BotTab`) owns one outbox for the bot's chat, so a failed message is still there after the user visits Configure (to fix sign-in, say) and comes back. `BotChat` binds its view of the log to it while shown, and it is shared by the main composer and the thread panel's composer. The composer validates (non-empty, no unanswered large image), builds an outgoing entry `{ key, text, files, threadId }` with a fresh idempotency key, hands it to the outbox, and clears its draft and pending files at once. Object URLs for file thumbnails move with the entry and are revoked when the entry leaves the outbox.

Alternative: keep the send in the composer and just clear the draft before awaiting. That fixes the doubled text, but the message would disappear from view until answered, a failure would have nowhere to show except by restoring text into a box the user is typing in, and a thread composer that unmounts mid-send would lose its failure. Owning it above the chat keeps the state alive while panels open and close and while Configure is shown. Each entry is pinned to the server and bot it was sent to; an answer for another bot is never applied to the chat shown.

### One post at a time, in order

The outbox posts the oldest waiting entry, waits for its answer, then the next. The server orders messages by arrival, so sending concurrently could reorder a quick correction ahead of the message it corrects. A failed entry does not block the entries behind it; Retry puts it back at the end of the queue. Uploads happen inside the entry's turn, and each file's token is kept on the entry so Retry does not upload again.

### Pure model plus a small hook

`outboxModel.ts` holds pure transitions (`add`, `next`, `start`, `succeed`, `fail`, `retry`, `discard`, and `shown`, which decides what the log shows, and `forget`) with `node --test` unit tests. `useBotOutbox.ts` runs the posting loop with refs, so a post that is already under way keeps going, and its result is applied only while the chat is mounted.

### Showing a stored message once

An entry is hidden as soon as its stored message is in view. The answer names the stored message's ID, and the entry is removed on answer. Before the answer, the server's `message.posted` event may already have added the stored message. Because the outbox posts one entry at a time, the entry being posted is matched to the first user-authored message in the same thread (or top level) whose sequence is above the highest sequence the chat had loaded when the post began. That message hides the entry until the answer removes it. A user message a banner action posted (it carries an `origin`) is never matched. The highest sequence counts each loaded root's latest reply sequence and the replies the thread panel has shown, so an existing reply is never taken for a new one. Until a place's history has loaded (the chat's first page, or a thread's replies) a post records no such sequence and matches nothing; its row stays until answered.

A post that fails always shows as not sent, even if a stored copy was matched: the match is a heuristic, and dropping the entry on a wrong match would lose the message silently. If the post was in fact stored (its answer was lost), Retry under the same key returns the stored message and the entry leaves, so nothing is duplicated.

Alternative: match by text. The server redacts secrets before storing, so the stored text can differ from what was sent. Alternative: add the idempotency key to stored messages. That is a protocol and storage change for a display concern; it is left for later if the sequence match proves too loose.

### Where entries render and what they look like

Top-level entries render after the transcript in the main log, before start-failure warnings, and replies at the end of their thread panel. They sit in their own `bots-tx bots-tx--chat` container, so the chat's user-row rules (tint, avatar, header line, content zoom) apply unchanged and a sent message does not jump when it becomes stored. Images show as bounded thumbnails and other files as chips with name and size. Unsent rows have no message menu or toolbar: there is nothing on the server to quote, edit or delete. The not-sent reason is announced (`role="alert"`). Sending pins the main log to its end, and the scroll-follow observer watches the outgoing rows as well as the transcript, so a new row is brought into view. A sending entry is dimmed and shows **Sending…** where the time goes. A failed entry shows **Not sent** and the reason in the danger tone, with quiet **Retry** and **Discard** buttons (design-system `Button`), plus **Open Sign-in** when the reason names sign-in. The send button always reads **Send** or **Reply**.

### Sign-in notice on an accepted post

When a post is accepted but its reply could not start because the bot is not signed in, the composer still shows the notice with **Open Sign-in**, as it does today. The outbox reports the answer to the chat, which passes the notice to the composer the message came from; it clears when that composer sends again. Open Sign-in is offered only for a reason that matches "not signed in", not any text containing "sign".

### Unsent messages follow the log

On `messages.cleared`, every entry is forgotten: waiting and failed ones leave at once, and one being posted leaves when it is answered or fails. A deleted root does the same to its thread's entries. `BotChat` is keyed per bot, so a bot change starts a fresh outbox.

## Risks / Trade-offs

- [A refusal that Retry cannot fix, such as a file name the server will not store] → The message shows the reason; the user can Discard it and send it again without the file. Its text stays selectable in the row. Putting it back into a composer the user is typing in would mix two drafts.
- [A reply fails after its thread panel closed] → It waits in that thread and shows when the panel reopens; the main stream does not mark the thread.

- [A different client posts as the user in the same thread while an entry is sending] → That message can hide the entry early. The entry still leaves on its own answer, and a failure still shows it as not sent, so nothing is lost.
- [Unsent entries are lost if the bot tab closes] → The current post keeps going after the tab closes. Entries not yet started are dropped with the tab, as unsent drafts are today.
- [A clear arrives while new messages are being sent] → A clear or root deletion forgets only messages sent before it, so a message sent right after **Clear chat** is kept. A forgotten message being uploaded is not posted, and an answer for one is not shown.
- [Many queued messages behind a slow post] → Each shows as sending, so the wait is visible; nothing is lost.

## Migration Plan

UI-only. No data or protocol migration; rollback is reverting the change.

## Open Questions

None.
