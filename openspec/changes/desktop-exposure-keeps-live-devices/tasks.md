## 1. Reproduce

- [x] 1.1 Add `scripts/desktop-exposure-device-continuity.test.mjs`: the real `DesktopServerOwnedExposure` (bundled with esbuild, only hosted-signaling registration stubbed) is driven through revoke + pair → rotate, revoke + pair → re-expose at a new origin, and pair → reset identity. Verified by it failing on unchanged code with the revoked device `trusted` and the newly paired device `missing`.
- [x] 1.2 Extend it with: a revoke and a pairing on the current exposure while `rotate()` is registering the candidate; reset identity before the first exposure; and the next saved list checked through a real save (`revokeDevice` after the replacement). Verified by the new cases failing on unchanged code.

## 2. Fix

- [ ] 2.1 `electron/remote/serverOwnedExposure.ts`: hold `restingDevices` (from `initialDevices`); the default factory restores the list it is given; `toggle()` passes the old exposure's list captured before shutdown. Verified by the rotate and new-origin cases passing.
- [ ] 2.2 `rotate()` reconciles the candidate with the current exposure just before the swap (restore missing records, revoke devices revoked on the current exposure). Verified by the revoke-during-rotate case passing.
- [ ] 2.3 `resetIdentity()` with no exposure revokes and saves every resting device. Verified by the reset-before-exposure case passing.
- [ ] 2.4 Add the test to `npm run test:desktop-pairing` (run in CI by `npm run smoke`). Verified by `timeout 600 npm run test:desktop-pairing` passing locally.

## 3. Checks

- [ ] 3.1 `npm run typecheck` (or the root typecheck script) and `npm run lint` pass. Verified by exit status 0.
- [ ] 3.2 `openspec validate --all` passes. Verified by its output.
- [ ] 3.3 The PR's commit statuses are read back with `pr-wait-ci.sh` and every one is `success` or `skipped`.
