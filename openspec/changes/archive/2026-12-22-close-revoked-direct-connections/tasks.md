All tests run as `node --test --test-force-exit --test-timeout=120000 <file>` after building `@terminay/server` and its dependencies.

## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/standalone-device-revocation.test.mjs` over the real CLI; verified failing on unchanged code (socket open, admin query succeeds).

## 2. Fix

- [x] 2.1 `StandaloneRemoteAccess`: admit and release direct device connections, list them, close them on revocation, reset and from the list; verified by cases in `standalone-remote-access.test.mjs` (both routes, stopped exposure, other devices, refusal).
- [x] 2.2 `LocalUiServer`: `deviceConnections` option around each accepted stream; verified by cases in `local-ui-stream.test.mjs` (refused admission is never started).
- [x] 2.3 `cli.ts`: wire the two; verified by the test in 1.1, extended to several listed connections closed by one action, with the administrator left open.

## 3. Verify

- [x] 3.1 Typecheck, lint, server tests, `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 3.2 Sync the delta into `openspec/specs/server-runtime-and-protocol`; verified by `node scripts/spec-coverage.mjs`.
