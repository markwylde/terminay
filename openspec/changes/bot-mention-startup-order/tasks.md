## 1. Dispatch and hand-over

- [x] 1.1 Wire the fake agent's release file and run the same host-order regression before and after the fix. Save both results as pull request evidence.
- [x] 1.2 Register live dispatches atomically with the pending write and exclude them from startup's pending-message recovery. Verify a concurrent post during the startup retry keeps its guests waiting for the host.
- [x] 1.3 Verify a real sign-in refusal advances the hand-over after engine recovery, and a persisted mention with no live dispatch or execution still records a restart failure and hands over when the engine is available.
- [x] 1.4 Tag the service regressions with `// @covers bot-mentions: Mentioned bots run after the host, one at a time`.
- [x] 1.5 Assert that the successful mention scenarios and a user retry go directly from pending to started. Verify a banner action acknowledges its message while startup reconciliation is still in progress, then dispatches successfully.

## 2. Verification

- [x] 2.1 Build server-core and its dependencies with `npx turbo run build --filter=@terminay/server-core...` through `heavy.sh` before running the tests. Run `bot-mentions-service.test.mjs`, `bot-mention-hand-overs.test.mjs`, `bot-message-retry.test.mjs`, `bot-restart.test.mjs` and `bot-restart-per-bot.test.mjs` with `node --test --test-force-exit --test-timeout=120000`. All five suites must pass.
- [x] 2.2 Validate the change with `openspec validate --all` and verify the regression's requirement tag with `node scripts/spec-coverage.mjs`.
- [x] 2.3 Run the repository's lint and server-core type check and resolve failures introduced by the change.
