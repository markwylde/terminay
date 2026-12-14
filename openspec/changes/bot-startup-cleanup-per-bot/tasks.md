Build before every test run: `npx turbo run build --filter=@terminay/server-core...` (or `npm run build` in `packages/server-core`). Run tests as `timeout 600 node --test --test-force-exit --test-timeout=120000 <files>` from `packages/server-core`.

## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-restart-per-bot.test.mjs`: two bots, B's startup `--kill-all` fails; assert A dispatches, B is refused with the unconfirmed-cleanup reason, refusals re-sweep only B, and B recovers once its cleanup succeeds. Let the runtime fixture's `execFailure` receive the container name. Verify: it fails on unchanged code.

## 2. Per-bot startup cleanup

- [x] 2.1 Add `startupUncleaned` and `retryStartupCleanup(botId)` (one in-flight retry per bot, live container check shared with `retryCleanup`, logged failures); `dispatchExecution` calls it after the server-wide gate and refuses with `BOT_CLEANUP_UNCONFIRMED` while the bot stays unconfirmed. Verify: repro test passes.
- [x] 2.2 `reconcileNow`: a full run marks every bot unconfirmed; a private `retryReconcile()` skips confirmed bots and never adds any; a full `reconcile()` waits out an in-flight retry instead of joining it; per-bot sweeps run concurrently; `initialized` reflects only driver, environment and helper removal. Verify: repro and engine-unavailable tests, `bot-restart.test.mjs`.
- [x] 2.3 Resume failure follow-ups per confirmed bot; drop a removed bot from the set. Verify: follow-up test in 3.1; existing `bot-failure-follow-ups` and deletion tests pass.

## 3. Tests, spec sync and checks

- [x] 3.1 In `bot-restart-per-bot.test.mjs`, tagged `// @covers terminay-bots: Startup cleanup is confirmed per bot`, add tests for: engine unavailable at startup; helper removal failing with A confirmed and a retry during an engine outage (A not swept again); B's container stopped before the retry (confirmed without exec) and paused (still refused); two concurrent messages to B sharing one retry; a trigger firing on B refused with the unconfirmed-cleanup reason while A's runs; follow-ups resuming for A at startup and for B on recovery; deleting B while unconfirmed. Verify: the file passes.
- [x] 3.2 Sync the delta requirement into `openspec/specs/terminay-bots/spec.md`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.3 Run `npx biome lint` on the changed files, `npm run typecheck` in `packages/server-core`, and `test/bot-*.test.mjs` bounded. Verify: all pass.
- [x] 3.4 `openspec validate bot-startup-cleanup-per-bot --type change` and `openspec validate --specs`. Verify: no errors (`--all` also reports unrelated pre-existing failures).
