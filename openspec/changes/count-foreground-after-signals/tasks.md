## 1. Reproduce

- [x] 1.1 Add a reducer test for a silent command after ended progress and see it fail (`node --test --test-force-exit --test-timeout=120000 packages/server-core/test/activity-reducer.test.mjs`)

## 2. Fix

- [x] 2.1 Suppress foreground evidence per signal sender in `reducer.ts`, including provider release; after a server-core build the 1.1 test passes
- [x] 2.2 Add tests for each scenario, stale expiry, unsettled observation and provider release, tagged `// @covers terminal-activity-signals: A signalling program is not working by presence`; they pass

## 3. Verify

- [ ] 3.1 `openspec validate --all`, `node scripts/spec-coverage.mjs`, lint, typecheck and the server-core tests pass
- [x] 3.2 Sync the added requirement into the main spec; `node scripts/spec-coverage.mjs` accepts its tags
