## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/incompatible-hello.test.mjs`: over an in-memory protocol connection, send a hello with range 0–0, a future range, and an inverted range (3–2). Verified: on unchanged code all three fail with "the server answered ... with silence".

## 2. Fix

- [x] 2.1 In `handleHello`, catch the `ProtocolException` from `negotiateVersion`; answer `incompatible` with `incompatible_version` (supported and requested ranges, error) and any other code with an `error` envelope, then `close()`; a failed send still closes without rejecting. Verified by 1.1 passing: the reply is the only frame, the client transport ends, `start()` resolves and the connection state is `closed`.
- [x] 2.2 In `readLoop`, stop reading once the handshake has closed the connection, and in its `finally` treat a connection whose `close()` has started as not disconnected; guard the authentication refusal's send the same way as the version refusal's. Verified by tests that a refused hello and a failed authentication each emit exactly one `closed` delivery diagnostic, and that a transport failing mid-refusal (either kind) still resolves `start()`; both fail without the fix.
- [x] 2.3 Extend the test: an unauthenticated client with an incompatible range gets only `unauthorized`; a query pipelined behind a refused hello is not dispatched, `onConnectionOpened` is not called, and a second connection fits under `maxConnections: 1`; a transport whose send fails during the refusal still closes and `start()` resolves; a real `TerminayClient` with a future range gets `incompatible` from `connectWithCompatibility` although the server closes right after replying. Verified: all pass.

## 3. Verify

- [x] 3.1 `npx turbo run build --filter=@terminay/server-core...`, then `npm run test:ci` in `packages/server-core` passes with no failures. Verified: 3606 pass, 0 fail, 35 skipped; `npm run test:ci` in `packages/client-core` 364/364.
- [x] 3.2 `npm run lint` at the root and `npm run typecheck` in `packages/server-core` pass. Verified: lint reports no errors; typecheck exits 0.
- [x] 3.3 `openspec validate --all` reports this change valid. Verified: `✓ change/incompatible-hello-is-answered`; the 18 failures it lists are other changes already on `main`, untouched here.
