## 1. Reproduce

- [x] 1.1 Add a test to `packages/server-core/test/provider-cli.test.mjs` that
  writes the four bytes of 😀 in two stdout writes with a gap. Verified:
  `node --test --test-force-exit --test-timeout=120000 packages/server-core/test/provider-cli.test.mjs`
  fails on unchanged code with `actual: '���'`, `expected: '😀'`.
- [x] 1.2 Add a stderr variant of the same test (a split character written to
  stderr, which becomes the error text). Verified: it also fails on unchanged
  code before the fix.

## 2. Fix

- [x] 2.1 In `runCli` in `packages/server-core/src/aiService/cliProvider.ts`,
  call `setEncoding('utf8')` on the child's stdout and stderr before their
  `data` handlers. Verified by 1.1 and 1.2 passing.
- [x] 2.2 Narrow `append`'s chunk parameter to `string` now that both streams
  are decoded. Verified by `npm run typecheck --workspace @terminay/server-core`
  and by 1.1 and 1.2 still passing.
- [x] 2.3 Add a test for a character split across three or more chunks (one
  byte per write). Verified by the suite passing; it exercises the same decode
  path as 1.1 and 1.2.

## 3. Verify

- [x] 3.1 Build first, then run the suite:
  `npx turbo run build --filter=@terminay/server-core...` followed by
  `node --test --test-force-exit --test-timeout=120000 packages/server-core/test/provider-cli.test.mjs`
  passes.
- [x] 3.2 `npm run lint` and
  `npm run typecheck --workspace @terminay/server-core` pass.
- [x] 3.3 `openspec validate --all` passes for this change, and
  `openspec validate --all --archived` reports no new failure.
