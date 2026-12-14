## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-memories-oversized.test.mjs`: listing tests tagged `// @covers terminay-bots: One memory never hides the others` and context and dispatch tests tagged `// @covers terminay-bots: One memory never stops an execution`. Verified by building server-core and running `node --test --test-force-exit --test-timeout=120000` on it against unchanged code: it fails.

## 2. Fix

- [x] 2.1 `BotMemories.list()` reads a 64 KiB head for the title, a 1 MiB head when the trimmed search is not empty (matching on the trimmed search), lists an unreadable memory under its file name, and leaves out an unreadable index, logging each failure. Verified by the listing tests (distinct `# Build log` title, search inside a >1 MiB memory, unreadable memory, unreadable index, bounded head sizes) passing.
- [x] 2.2 `BotMemories.context()` lists the directory, reads only pinned `file` entries other than the index with `readHead` bounded by the budget left after heading and line break, never calls `readHead` with a size under 1, appends the heading only after a successful read, drops a missing pin silently and logs an unreadable one. Verified by the context tests (unpinned memory never read, >1 MiB pin cut within 16 KiB, tight budget, gone pin, unreadable pin with log) and the `BotService.send` test passing.
- [x] 2.3 Extend the test file with the scenarios in 2.1 and 2.2 that 1.1 did not cover. Verified by each scenario in the change's spec having an asserting test.

## 3. Verify

- [x] 3.1 Rebuild with `npx turbo run build --filter=@terminay/server-core...`, then run the whole server-core suite with `node --test --test-force-exit --test-timeout=120000 --test-concurrency=6 test/*.test.mjs`. Verified by exit status 0.
- [x] 3.2 `npm run typecheck --workspace @terminay/server-core` and `npx biome lint` on the changed files pass. Verified by exit status 0.
- [x] 3.3 Sync the change's delta into `openspec/specs/terminay-bots/spec.md`, then run `node scripts/spec-coverage.mjs`, `openspec validate memory-list-survives-oversized-file` and `openspec validate --specs`. Verified by exit status 0 for each (`validate --all` already fails on main for unrelated changes).
