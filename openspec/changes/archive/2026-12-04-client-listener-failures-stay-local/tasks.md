## 1. Reproduce

- [x] 1.1 Add tests to `packages/client-core/test/client.test.mjs`: a throwing event listener (client stays connected, a pending query still resolves, sibling listeners and other subscriptions keep delivering, the error is reported) and throwing resync and state-change listeners. Verified: on unchanged code both fail. The event-listener test ends `stale` with `ClientDisconnectedError` whose cause is `listener exploded`; the resync/state test fails with `state listener exploded` escaping `failDisconnected()`.

## 2. Isolate listeners

- [x] 2.1 Add `onListenerError?: (error: unknown, context: ClientListenerErrorContext) => void` and `ClientListenerErrorContext` (`kind`, `subscriptionId?`) to `packages/client-core/src/types.ts` and export the type from the package index. Verified: client-core typecheck passes.
- [x] 2.2 In `packages/client-core/src/client.ts`, route every event, resync and state-change listener call (including the late-attach replay in `onEvent`/`onResync`, and every `setState()` caller) through one guarded helper that reports to `onListenerError`, else `console.error`, and never throws. Verified: the section 1 tests pass.
- [x] 2.3 Add tests: late-attach replay continues past a throwing listener and reports its `subscriptionId`; a throwing `onListenerError` hook does not disconnect the client and falls back to `console.error`; with no hook, the error reaches `console.error` (stubbed); a state listener that throws on `connected` does not fail `connect()`, and one that throws on `stale` after a real transport failure leaves pending requests rejected with no unhandled rejection. Verified: the tests pass.
- [x] 2.4 Confirm non-listener read failures still disconnect: the existing "unexpected incoming error terminalizes the owned transport exactly once" test, plus a new regression guard that a malformed frame disconnects the client (it passes on unchanged code too, by design). Verified: both pass.
- [x] 2.5 Skip listeners removed during a dispatch (live events, resync, late-attach replay). Verified: "a listener removed during a dispatch is not called for the rest of it" passes.
- [x] 2.6 Make `ActivityClient` and `NotificationClient` reload from the server snapshot when their store refuses a live event, then rethrow. Verified: new tests in `activity-client.test.mjs` and `notifications.test.mjs` pass.

## 3. Regression

- [x] 3.1 Build with `npx turbo run build --filter=@terminay/client-core...` and run the full client-core suite with `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs`. Verified: all pass.
- [x] 3.2 Run `npm run lint`, the client-core typecheck and `openspec validate --all`. Verified: no errors.
