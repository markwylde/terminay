## 1. Reproduce

- [x] 1.1 Make the fake GitHub endpoint in `extensions/github/test/forge.test.mjs` reject documents with conflicting field selections (`data: null`, `errors`), and add a detail test expecting the comment count and recent comments; verified by the test failing on unchanged code with "GitHub did not answer with that item"
- [x] 1.2 Bound the checker's loops at the end of the token list and throw on an unbalanced document; verified by a test that `fieldConflicts('{ a { b }')` throws instead of hanging

## 2. Fix

- [x] 2.1 Alias the detail's recent comments as `recentComments: comments(last: 10)` in `DETAIL_QUERY`, read them from `recentComments.nodes`, and update the `detail()` node type to match; verified by the reproduction test passing
- [x] 2.2 Update the existing issue detail test's canned answer to the aliased shape and assert its comment count; verified by `npm run compile && timeout 300 node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` in `extensions/github` passing

## 3. Checks

- [x] 3.1 Typecheck and lint the extension (`npm run typecheck` in `extensions/github`, `npx biome check extensions/github`); verified by clean output
- [x] 3.2 `openspec validate github-item-detail-loads` passes and `openspec validate --all` reports no failures beyond those already on `main`
