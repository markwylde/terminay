## 1. Wake-up accounting

- [x] 1.1 In `BotNativeClient` (`packages/server-core/src/botService/native.ts`), track `uncarried` and `carried` notifications as design decision 1 describes. A main-agent tool result moves `uncarried` into `carried`. The next main-agent assistant event subtracts `carried` from `claudePendingWakeups` and re-emits the wait state while waiting. `result` and `system init` zero both. Verified by the tests in 2.x.
- [x] 1.2 Keep `stopped` notifications, done checks, chat follow-up turns and the `followUps` reporting path as they are. Verified by `bot-native`, `bot-done-check`, `bot-done-check-service` and `bot-chat-follow-up` passing.

## 2. Tests (`packages/server-core/test/bot-native.test.mjs`)

- [x] 2.1 A background notification followed by a main-agent tool result and a main-agent assistant event, then a result with no listed tasks, closes stdin at that result. Same for a `failed` notification. Verified by failing before 1.1 and passing after.
- [x] 2.2 A foreground command's notification, its tool result and an assistant event, then a result, closes stdin. Verified the same way.
- [x] 2.3 A subagent's own notifications plus a background one, followed by sub-only tool results, then the main tool result and an assistant event, closes stdin at the result (probe 5 order). Verified the same way.
- [x] 2.4 A notification followed by a main-agent tool result, then a main assistant thinking event, then the notification during that model call, then a result keeps stdin open until its `init` and result (probe 3 order, with a tool result before the notification). Verified by stdin staying open, then closing.
- [x] 2.5 A notification followed by a main-agent tool result and then directly a result (no assistant event) keeps stdin open. Same for a notification followed only by a subagent's tool result and assistant event. Verified by stdin staying open.
- [x] 2.6 (`bot-done-check.test.mjs`) During a done check's turn, a notification absorbed by a tool result and assistant event in that turn does not hold the session after the check turn's result. Verified by stdin closing.
- [x] 2.7 With a listed task still holding the session, the `background-wait` state emitted at the result reports `followUps` 0 for a notification the turn absorbed. Verified by asserting the last emitted wait (in `bot-done-check.test.mjs`, which has the wait harness).

## 3. Checks

- [x] 3.1 Run `npx turbo run build --filter=@terminay/server-core...`, then `node --test --test-force-exit --test-timeout=120000` over the server-core `bot-*.test.mjs` files. Verified by all passing.
- [x] 3.2 Run the repository's typecheck and Biome lint for the touched files. Verified by zero errors.
- [x] 3.3 Run `openspec validate --all` and confirm this change is valid. Verified by no errors for this change.
