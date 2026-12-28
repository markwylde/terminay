## 1. Reproduce

- [x] 1.1 Add `scripts/desktop-exposure-operation-queue.test.mjs` with the signaling host stubbed to finish on command, tagged `// @covers remote-access: Desktop exposure operations run one at a time`, driving each delta scenario; verified by it failing on unchanged code

## 2. Fix

- [x] 2.1 Queue toggle, rotate, createPairingLink, resetIdentity and shutdown in `electron/remote/serverOwnedExposure.ts`, with a `closed` flag; verified by the new test passing
- [x] 2.2 Add the test to `test:desktop-pairing` in `package.json`; verified by `npm run test:desktop-pairing`

## 3. Verify

- [x] 3.1 Add the requirement to `openspec/specs/remote-access/spec.md`; verified by `node scripts/spec-coverage.mjs`
- [x] 3.2 `npx tsc --noEmit`, `npm run lint` and `openspec validate --all` pass; `scripts/expose-on-startup.test.mjs` passes
