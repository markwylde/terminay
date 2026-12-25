## 1. Reproduce

- [x] 1.1 Add a test that runs the listener in a child process with a delayed `acceptCredential` and resets an upgrading client, for a check that accepts, refuses and fails. Verified: all three fail on unchanged code with `Unhandled 'error' event: read ECONNRESET`.

## 2. Fix

- [x] 2.1 Attach the upgrade socket's `error` listener at the start of `handleUpgrade`. Verified: the test from 1.1 passes.
- [x] 2.2 Tag the test `// @covers server-runtime-and-protocol: Connection-scoped failure containment` and assert that no protocol connection is opened. Verified: `node scripts/spec-coverage.mjs` passes.

- [x] 2.3 Handle errors on the stream a listener with no protocol core turns away. Verified: the bad-frame test fails with `Invalid WebSocket frame: MASK must be set` before the fix and passes after.

## 3. Check

- [x] 3.1 Build `@terminay/server` and run its local UI tests with bounded `node --test`. Verified: all pass.
- [x] 3.2 Typecheck, lint the changed files and run `openspec validate --all`. Verified: no errors.
