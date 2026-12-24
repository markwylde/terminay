## 1. Origin and storage

- [x] 1.1 Add the `mention-replies` origin to `packages/protocol/src/bots.ts`, type `BotQueue` item kinds as the origins that can be queued, and accept the origin in `botService/sessions.ts`; verified by type checks and by a test that a stored session with the origin is read back
- [x] 1.2 Add `BotMessageStore.hasGuestReply(botId, threadId, executionIds)`, which creates no log for a bot without one; verified by a direct test covering a reply, a deleted reply, a reply in another thread, an action entry, and another execution's post

## 2. Hand-over

- [x] 2.1 Settle a hand-over in `mentions.ts`: wait for every execution of it, then reserve and dispatch the host's closing turn when a mentioned bot replied, else end; verified by unit tests for one bot, several bots, no reply, a reply from a bot that then failed, a released execution still running, a host whose first dispatch failed, and empty `waiting()` / `holding()` while settling
- [x] 2.2 Cancel the closing turn when the user stops any execution it waits for, and keep the overflow notice; verified by unit tests for the last bot, a released host, and overflow
- [x] 2.3 Cancel it when the message or thread root is deleted, the channel cleared or the host deleted; verified by unit tests
- [x] 2.4 Ignore edits once the last mentioned bot's turn has ended; verified by a unit test
- [x] 2.5 Record an action entry when the closing turn cannot start, and nothing when its message was deleted meanwhile; verified by unit tests
- [x] 2.6 Dispatch at most once across a restart, before and after the execution is created; verified by unit tests on a reloaded state folder
- [x] 2.7 Wire `service.ts`: the hooks, the closing prompt, a check that the message exists before a session is created, and closing a session record a refused start left queued; verified by 4.1
- [x] 2.8 Pass who is stopping to `BotService.stop`, so only a user's stop cancels a hand-over; verified by a service test in which another execution stops the holder with `sessions_stop`

## 3. Briefing and labels

- [x] 3.1 Brief the closing turn in `runtime.ts`: the user's message without copying attachments, the origin's thread with its latest replies and their authors, the fixed text, where to post, the untrusted-data sentence, and `replyThreadId`; verified by a service test on the received briefing for a top-level and a threaded mention
- [x] 3.2 Tell the host's first execution that it runs again if a mentioned bot replies; verified by extending the host briefing test
- [x] 3.3 Add the origin's filter label, chip, title and detail label in `botsModel.ts`, following the `terminay-ui` wording rules; verified by `botsModel.test.ts`

## 4. Tests and checks

- [x] 4.1 Add service tests that drive a real hand-over through the fake agent: a reply runs the host once more, a silent guest does not, the closing turn's own post starts nothing, its actions are filed in the thread, and ending silently is not followed up; verified by running them
- [x] 4.2 Sync the deltas into `openspec/specs/` and tag the tests with `// @covers <capability>: <Requirement title>`; verified by `node scripts/spec-coverage.mjs`, which reads the main specs
- [x] 4.3 Build with `npx turbo run build --filter=@terminay/server-core...`, then run the server-core bot tests, the workspace bot tests, lint, type checks and `openspec validate --all`; verified by every one passing
