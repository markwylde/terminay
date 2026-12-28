## 1. Tests

- [x] 1.1 Regression test in `packages/server-core/test/bot-runtime.test.mjs`, marked `// @covers bot-message-log: Briefings report recent failures`: six failures followed by six failed or timed-out remember passes; the briefing lists the 5 latest failures. Verify: fails on unchanged code with an empty list.

## 2. Fix

- [x] 2.1 Pass `hideRemember: true` in the recent-failures query. Verify: rebuild, then the test passes.

## 3. Checks

- [x] 3.1 `npx turbo run build --filter=@terminay/server-core...`, `npm run test:ci --workspace @terminay/server-core`, `npm run typecheck --workspace @terminay/server-core`, `npm run lint`, `openspec validate --all`, `node scripts/spec-coverage.mjs`, `node --test --test-force-exit --test-timeout=120000 scripts/spec-task-links.test.mjs`. Verify: all exit 0.
