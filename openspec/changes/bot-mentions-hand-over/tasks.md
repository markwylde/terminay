## 1. Protocol and stored shapes

- [x] 1.1 In `packages/protocol/src/bots.ts`, replace `inspectOtherBots?: boolean` with `otherBots?: 'none' | 'read' | 'post'` on the profile. Add `authorBotId?: string`, `mentions?: readonly string[]` and `mentionsOverflow?: readonly string[]` to `BotMessage`. Add a `{ kind: 'mention'; hostBotId; messageId; threadId }` member to `BotSessionOrigin`, and a `bot-message` action target. Verified by `npx turbo run build --filter=@terminay/protocol` and a type check of server-core and the client.
- [x] 1.2 In `packages/server-core/src/botService/store.ts`, load `otherBots`. When it is absent, map stored `inspectOtherBots: true` to `'read'` and anything else to `'none'`. Write only `otherBots`, and default new bots to `'none'`. Verified by store unit tests covering all three cases and a round trip.
- [ ] 1.3 Update `packages/client-core/src/bots.ts` and `src/workspace/bots/botsModel.ts` (`canInspectOtherBots` becomes an `otherBots` reader). Verified by `botsModel.test.ts`.

## 2. Message store

- [x] 2.1 In `messages.ts`, `post()` accepts an optional `authorBotId` (only with `author === 'bot'`) and `mentions`/`mentionsOverflow` (only with `author === 'user'`). The idempotency hash includes them only when present. Thread summaries count guest authors as `bot`. Verified by unit tests: an old key hashes the same, a guest row round-trips, and a guest post triggers no dispatch state.
- [x] 2.2 Route message edit and delete in `messageProtocol.ts` through new `BotService.editMessage` / `removeMessage`. Edits re-resolve mentions, and edits, deletes (including root deletes) and clears notify the hand-over module. Verified by service tests for "Mention added by an edit", "Mention removed by an edit", "Running bot edited out", "Dispatched bot named again" and "Thread root deleted".

## 3. Mention parsing

- [x] 3.1 Add `botService/mentionParse.ts`: parse `@` + full bot name case-insensitively with the spec's explicit boundary sets (preceded by start/whitespace/`([{`, followed by end/whitespace/`.,;:!?)]}'"`), longest name first, dedupe, exclude the host, cap at five, and return the overflow IDs. Verified by unit tests for every scenario in the bot-mentions spec's "Mentions in a user's post" requirement (prefix names, email-like text, `_`/digit suffixes, punctuation after a name, repeated names, self-mention, unknown name, more than five).
- [x] 3.2 Call it from `postUserMessage` under `serialize`, store the result on the message, and resolve only user posts. Verified by a service test that a bot post containing `@Name` records no mentions and starts nothing.

## 4. Hand-over state

- [x] 4.1 Add `botService/mentions.ts` (`BotMentionHandOvers`): durable per-host state of `{ messageId, threadId, order[{botId,name}], overflow, next, waitingOn ('host-dispatch' | executionId), reserved }`, loaded with `loadRebuildableStateSync`, with `start`, `hostDispatched`, `ended`, `release`, `edited`, `cancelMessage`, `clear`, `removeBot`, `userStopped` and `reconcile`. Verified by unit tests with a fake host for order, at-most-once dispatch (a reserved ID written before dispatch, re-dispatched under the same ID on reconcile), "Restart between reserving and dispatching" and every cancellation.
- [x] 4.2 Wire it into `service.ts`: create the record in the same `serialize` section that persists a message with mentions (`waitingOn: 'host-dispatch'`), follow the message's dispatch to its execution, and treat a failed dispatch as ended, call `ended` from the session `state` listener, call `reconcile` after bot reconciliation, call `userStopped` from the user Stop path, and call `removeBot` from bot delete. Verified by service tests: "Host then two bots", "Host fails", "Host could not start", "Host queue full", "Server stops before the host starts", "A mentioned bot fails", "Restart while the host runs", "Restart after dispatch", "User stops the host".
- [x] 4.3 Dispatch a mentioned bot through its own `dispatchExecution` with the `mention` origin. On refusal (deleted, disabled, deleting, busy), record a "could not be reached" action entry in the host's thread and advance. Record overflow mentions the same way when the record finishes. Verified by service tests "Mentioned bot deleted before its turn" and "Queue full".

## 5. Runtime tools and grants

- [x] 5.1 In `runtime.ts`, add `channelAccess(source, botId, threadId)`. It returns own, post-any, read-any, thread (mention origin, same host and thread, live execution) or forbidden, reads the setting from the current record, and refuses before any target lookup. Verified by unit tests for each level, an ended execution, and an unknown target being indistinguishable from a real one.
- [x] 5.2 Extend `chat_list`, `chat_get` and `chat_post` with an optional `botId`. Reads through other bots reuse the `runtimeInspect.ts` allowlisted projection and redaction. Mention reads are limited to the thread: `chat_list` requires the grant's `threadId`, search runs within it, and the thread ID and search are folded into the cursor's HMAC-bound `filter`. Update tool descriptions to mark other bots' content as untrusted. Verified by runtime tests for "Reply in the thread", "Reading the thread", "Cursor reused outside the thread", "Outside the thread", "Posting bot replies in a thread", "Attachments and redaction across channels", "Posting bot may post anywhere", "Reader may not post" and "Unknown target".
- [x] 5.3 Add `BotService.postGuestMessage`: redact with the poster's credentials, capture attachments from the poster's container into the host's storage, post with `authorBotId` under the host's `serialize`, then record a best-effort `bot-message` action entry in the poster's log (a failure leaves the post standing and still returns it), and count the post for the poster's ADR-0163 check. Verified by service tests: the guest post appears in the host with author, the poster's log has the action entry, no execution starts, and a guest execution that posted is not asked why it was silent.
- [x] 5.4 Change `runtimeInspect.ts` to require `otherBots !== 'none'`. A mention origin does not enable the `bots_*` tools. Verified by updated inspection tests.
- [x] 5.5 Add the `mention_hand_over` runtime tool: no arguments for the holding execution, or `sessionId` for a check-in watching it. It is idempotent, and forbidden otherwise. Verified by runtime tests "Host releases early", "Check-in releases a stuck host", "Release while the host waits on the user" and "Repeated release".

## 6. Briefings and check-ins

- [x] 6.1 In `runtime.ts briefing()`, add the host's `handOver` block and guidance, the mention origin's `mention` block read from the host's log (trimmed thread-first in the fixed order), and `authorBot` names plus the untrusted sentence for guest rows. Verified by briefing tests for the host briefing, the mentioned-bot briefing, a large host thread trimming first, and a host reading a guest's reply.
- [x] 6.2 In `checkIns.ts`, extend the prompt with the waiting bots, the thread and the `mention_hand_over` line when the watched execution holds a hand-over, keeping the required opening text exactly. Verified by the check-in prompt tests, including "Watched execution holds a hand-over".

## 7. Client

- [ ] 7.1 In `BotAgentPanel.tsx`, replace the Inspect other bots switch with a design-system `Choice` (anchored, bleeding into its button per rule 27). It saves on change, sends only `otherBots`, shows the explanation for the chosen level, and has the mention sentence below. Read the `terminay-ui` skill first. Verified by component and model tests, and in the e2e.
- [ ] 7.2 In `transcriptModel.ts`, `BotTranscript.tsx` and `BotThreadPanel.tsx`, render guest posts with the posting bot's current name and avatar resolved from `useServerBots`, "Deleted bot" when missing from a loaded list, and "Bot" before it loads. Show recorded mentions set apart in user messages, and "X is waiting to answer" while a hand-over is pending (from a `handOver` summary on the message list). Render the `bot-message` action link to open the other bot's channel at the thread. Verified by `threadModel.test.ts` / transcript model tests (including "Guest renamed" and "Guest deleted") and in the e2e.
- [x] 7.3 Add the `handOver` summary to the message list projection on the server (waiting bot IDs per message, derived from `BotMentionHandOvers`). Verified by a service test that the summary appears while the host runs and clears when the hand-over finishes.

## 8. Specs, docs and checks

- [ ] 8.1 Update the bot instructions or tool descriptions that mention Inspect other bots so they name the Other bots levels. Verified by `rg -n "Inspect other bots" src packages apps` returning nothing.
- [ ] 8.2 Run the server-core and client unit tests with bounded `node --test --test-force-exit --test-timeout=120000` / the package scripts, after `npx turbo run build --filter=@terminay/server-core...`. Verified by every suite passing.
- [ ] 8.3 Add an e2e (`npm run test:e2e`) covering the Other bots choice on the Agent tab and a guest reply rendered in a host thread, with screenshots of both. Verified by the e2e passing in Docker.
- [ ] 8.4 Run `openspec validate --all` and `npm run lint` (or Biome check) clean. Verified by both exiting 0.
