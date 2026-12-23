## 1. Reproduce

- [x] 1.1 Add clocked tests for exposing at 6 minutes, and for minting and toggling
  after 26, to
  `apps/terminay-server/test/standalone-remote-access.test.mjs`. Verify: they fail
  with `remote exposure is not active` on unchanged code.

## 2. Fix

- [x] 2.1 Track the standing exposure in `ServerRemoteExposure` and renew a lapsed
  window in `rotateHostedPairing()`. Verify: after rebuilding with turbo, the
  tests from 1.1 pass.
- [x] 2.2 Cover stopped and shut-down exposure with a test tagged
  `// @covers remote-access: Pairing room lifecycle and QR rotation`. Verify: the
  test passes and `node scripts/spec-coverage.mjs` passes.

## 3. Check

- [x] 3.1 Run the `@terminay/server` tests and typecheck, the root lint,
  `npm run test:desktop-pairing` and `openspec validate --all`. Verify: all succeed.
