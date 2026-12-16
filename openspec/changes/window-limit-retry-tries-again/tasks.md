## 1. Reproduce

- [x] 1.1 Add tests to `scripts/remote-endpoint-reconnect-retry.test.mjs` for Retry and reload after a `window-limit` refusal. Verify by running them on the unchanged code and recording that they fail because Retry answers `window-limit` without an attempt and reload makes no attempt.

## 2. Fix

- [x] 2.1 In `electron/serverUiDocumentEndpoint.ts`, add one helper that decides whether a held failure answers a request, letting `manual-retry` and `document-reload` release a held `window-limit`; use it in both `recover()` and `recoverConnection()`. Verify with the tests from 1.1 passing and the existing pairing-refusal test still passing.
- [x] 2.2 Cover "Retry while the server is still full": a Retry against a still-full server makes one attempt, answers `window-limit` again, and makes no attempt on its own afterwards. Verify with a test in the same file.
- [x] 2.3 Tag the tests `// @covers connections-and-client-hosts: Retry after a window-limit refusal tries again`. Verify with `node scripts/spec-coverage.mjs` after 3.1.

## 3. Spec sync and checks

- [x] 2.4 Let a document with no endpoint ask main with generation `0`: main answers by the same held-failure rules as a document with an endpoint, makes a Retry's attempt (skipping backoff), answers a first lane still opening once it settles, releases a reload's hold once per document; the preload waits only on `pending` or `retired`, within one setup deadline, and a joined Retry reaches main. Verify with tests in `scripts/remote-endpoint-reconnect-retry.test.mjs` (reload while still full, first load, first lane refused, duplicate load start, backoff) and `scripts/remote-preload-unclaimed-recovery.test.mjs`, each failing on the unchanged code.

- [x] 3.1 Sync the delta into `openspec/specs/connections-and-client-hosts/spec.md`. Verify with `openspec validate --all` reporting no new failures and `node scripts/spec-coverage.mjs` passing.
- [x] 3.2 Run `node --test --test-force-exit --test-timeout=120000 scripts/remote-endpoint-reconnect-retry.test.mjs scripts/remote-preload-unclaimed-recovery.test.mjs`, `npm run lint`, and `npx tsc --noEmit -p tsconfig.json` after building workspace packages. Verify all pass.
