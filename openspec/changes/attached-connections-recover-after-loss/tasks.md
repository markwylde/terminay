## 1. Reproduce

- [x] 1.1 Add node tests to `scripts/desktop-window-connections.test.mjs` that attach, mark the lane lost, re-attach a connected profile, and simulate main-frame navigation and render-process-gone, asserting a fresh lane under a new id is opened and the old one released. Verify with `timeout 300 node --test --test-force-exit --test-timeout=120000 scripts/desktop-window-connections.test.mjs` that they fail on unchanged code with the stale id returned and `openLane` not called.

## 2. Fix

- [x] 2.1 In `DesktopWindowConnections.attach`, share a record only while it is opening and let a concurrent caller await that open; otherwise install a new record, close the old lane, then open under a new id. Verify with the lost, connected-replacement, close-before-open, and concurrent success/failure tests.
- [x] 2.2 Give each record an `AbortController`, abort it on detach, replacement, release, and dispose, pass the signal through `openLane`, and treat a loss during the open as a failed attach. Verify with the in-flight-release and lost-while-opening tests.
- [x] 2.3 Add `releaseDocument()` (closes and clears the set, keeps the registry usable, later opens await the close) and `releaseOnDocumentLoss()`. Verify with the navigation, render-process-gone, ordering, and fake-emitter tests.
- [x] 2.4 In `electron/main.ts`, wire `releaseOnDocumentLoss` for every server-UI window, pass the signal to `openDesktopRemoteLanes`, and check it before posting an endpoint. Verify with the fake-emitter test's wiring assertion and the Desktop typecheck (`npx tsc --noEmit -p tsconfig.json` shows no new errors against `main`).

## 3. Prove it

- [x] 3.1 Sync the ADDED requirement into `openspec/specs/connections-and-client-hosts/spec.md` and tag the tests `// @covers connections-and-client-hosts: Attached connections recover after loss`. Verify `node scripts/spec-coverage.mjs` passes.
- [ ] 3.2 Run the test file bounded (as in 1.1), `npm run lint`, the Desktop typecheck, `openspec validate attached-connections-recover-after-loss --strict`, and `openspec validate --all` (no failures beyond those on `main`). Record before/after results.
