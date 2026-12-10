## Why

In a bot's Chat, pressing Enter leaves the message in the composer until the server answers the post. When the server is slow, text the user keeps typing is appended to the message still in the box, and the next Enter posts the first message again with the new text after it (issue #1092). A second Enter pressed while the post is pending is ignored. The composer holds the message hostage to the network, so the user can neither trust what is in the box nor keep writing.

## What Changes

- Sending a message (Enter or Send) hands it to the chat at once: the composer clears its text and pending files immediately, and the message appears in the log as **Sending…** under the user's name.
- The composer never waits on a post. The user can keep typing and send again while earlier messages are still going; messages are posted one at a time, in the order they were sent.
- Once the server answers, the sending row is replaced by the stored message, and the message is never shown twice, even when the server announces the stored message before it answers.
- A post that fails shows the message in the log as **Not sent**, with the reason, **Retry** and **Discard**. Retry posts it again with the same idempotency key and any uploads already made, so it cannot be duplicated. Discard removes it without sending. Text typed since stays in the composer.
- A refusal that needs sign-in shows **Open Sign-in** on the failed message.
- Thread replies behave the same in the thread panel.
- **BREAKING** (UI behaviour only): a refused post no longer keeps its text and files in the composer; they stay with the failed message instead.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: Communication UI's composer and send-failure behaviour change; a new requirement specifies sending messages at once with pending and failed states.

## Impact

- `src/workspace/bots/BotComposer.tsx`: hands each send to an outbox and clears at once; no in-flight state.
- New `src/workspace/bots/outboxModel.ts` (pure, unit-tested) and `useBotOutbox.ts` (posting loop) owned by `BotChat`.
- `BotChat.tsx`, `BotThreadPanel.tsx`: render outgoing rows after the log / thread; new styles in `bots.css` using design-system tokens.
- Tests: `scripts/bots-ui.test.mjs` (with a held-post control in `scripts/bots-ui-harness.tsx`), `src/workspace/bots/outboxModel.test.ts`, and the composer section of `e2e/bots.spec.ts`.
- No protocol or server change: the existing idempotent post is reused.
