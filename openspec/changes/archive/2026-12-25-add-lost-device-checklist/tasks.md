## 1. Reproduce misleading copy

- [x] 1.1 Write a test asserting that sign-out, account-wide forget and account-data deletion say they revoke nothing, and run it on unchanged code. Verified by the recorded failing output.

## 2. Copy

- [x] 2.1 Change the wording in `AccountSyncPanel.tsx` and the dialogs in `electron/main.ts`. Verified by the test from 1.1 passing.

## 3. Server

- [x] 3.1 Mark the reading device `thisDevice` in the remote access status and its renderer type. Verified by an `apps/terminay-server` test.
- [x] 3.2 Test with real server exposure and persistence that a revoked device is refused on reconnect and with a kept invite after a restart, and that a hand-paired device stays trusted. Verified by that test.

## 4. Checklist

- [x] 4.1 Model in `src/shared/lostDevice/`: server list, per-operation lane, outcome classification, retry, bounded waits. Verified by unit tests for two servers, duplicate names, offline, partial failure, permission denied, synced-only and retry.
- [x] 4.2 `ConnectionsContext` lends a short-lived lane to a saved server and uses a held connection's client where there is one. Verified by the unit tests and the E2E.
- [x] 4.3 Checklist component with the three steps, the reachability rows, the verified Puzed link and per-server revoke; entry points in Remote access and Sync. Verified by component tests.
- [x] 4.4 Electron E2E with two standalone servers, one stopped, revoking on one, with screenshots in light and dark at desktop and phone width. Verified by `npm run test:e2e`.

## 5. Checks

- [x] 5.0 Sync the delta into `openspec/specs/lost-device-response/spec.md`, record ADR-0239 and note it in `one-window-one-server`'s tasks. Verified by `openspec validate --all`.
- [x] 5.1 `@covers lost-device-response:` tags on the tests. Verified by `node scripts/spec-coverage.mjs`.
- [x] 5.2 Typecheck, lint, `check:ui`, `openspec validate --all`. Verified by each exiting 0.
