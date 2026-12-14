## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-failed-turn-cleanup.test.mjs` with a test where four held turns fill the work slots, an `eagain` turn's agent exits 1 and its one `--kill` fails, and a `normal` message waits behind it. Assert the bot is not blocked, the failed turn keeps reason "The agent could not start a process (EAGAIN).", its runner output records the cleanup failure, and the waiting message completes. Verified by running it on unchanged code and seeing it fail with the bot blocked.
- [x] 1.2 In the same file, add a test where three consecutive `eagain` turns each fail their `--kill`: the bot stays unblocked with each earlier turn keeping its own reason until the third, which carries the blocking reason and cause `engine`; the next message retries all three kills, records "cleanup confirmed on retry" in each, and completes. Verified by it failing on unchanged code and passing after 2.1.

## 2. Fix

- [x] 2.1 In `runNow` in `packages/server-core/src/botService/service.ts`, replace the failure path's `await this.closeLive(record.id, 'failure')` with setting a `closeReason` of `'failure'`, and have the `finally` close a live agent with `closeLive(record.id, closeReason)` (default `'end'`) inside its existing `BotCleanupError` handler. Verified by 1.1 and 1.2 passing, and by `bot-cleanup-recovery.test.mjs`, `bot-failure-cause.test.mjs` and `bot-failure-follow-ups.test.mjs` still passing.

## 3. Checks

- [x] 3.1 Tag both tests `// @covers terminay-bots: Stopping a turn and closing an agent`. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 3.2 Run `npx turbo run build --filter=@terminay/server-core...`, `npm run lint`, `npm run typecheck:workspaces`, and every `packages/server-core/test/bot-*.test.mjs` under `timeout 1500 node --test --test-force-exit --test-timeout=120000 --test-concurrency=6`. Verified by all passing.
- [x] 3.3 Run `openspec validate failed-turn-cleanup-counts-toward-limit --strict` and `openspec validate --specs`. Verified by both passing; `openspec validate --all` reports no failure in this change.
