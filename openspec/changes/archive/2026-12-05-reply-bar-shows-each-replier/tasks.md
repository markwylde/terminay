## 1. Server

- [x] 1.1 Add `replyBots` to `BotThreadSummary` and derive it in `BotMessageStore.threads` from each bot reply's `authorBotId`, else the log's bot — verified by "a summary names each bot that replied, most recent first" in `packages/server-core/test/bot-message-threads.test.mjs`
- [x] 1.2 Runtime inspection passes `replyBots` with the rest of the summary — verified by `packages/server-core` tests passing

## 2. Renderer

- [x] 2.1 `replyFaces` in `threadModel.ts` orders the user and each bot by recency, caps at four, and falls back to the log's bot without `replyBots` — verified by its test in `src/workspace/bots/threadModel.test.ts`
- [x] 2.2 `ReplyBar` draws each bot by its own profile, named on hover — verified by "a reply bar shows the avatar of each bot that replied" in `scripts/bots-ui.test.mjs`, with its screenshot on the pull request

## 3. Verification

- [x] 3.1 `npx tsc --noEmit`, the changed files' Biome check and `openspec validate --all` pass
- [ ] 3.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped`
