## Why

In a bot's Chat, a thread's reply bar always shows the avatar of the bot whose chat it is. When the user mentions another bot in that chat and only the other bot answers in the thread, the bar still shows the chat's own bot, so it names someone who never replied. The cause is the thread summary: it records only that "the bot" replied, never which bot.

## What Changes

- The thread summary carries `replyBots`: the bots that replied, most recent first, each once by ID, with the log's own bot for its replies and the posting bot for a guest reply.
- The reply bar shows one face per replier, most recent first, up to four: the user's and each bot's own avatar, named on hover.
- A summary without `replyBots`, from an older server, still shows the log's own bot for a bot reply.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: adds "Reply bar shows each replier": the thread summary names each bot that replied, and the reply bar shows each of them.

## Impact

- `packages/protocol` (`BotThreadSummary`), `packages/server-core` bot message store and runtime inspection, `src/workspace/bots` reply bar.
- No stored data changes: the summary stays derived when read.
