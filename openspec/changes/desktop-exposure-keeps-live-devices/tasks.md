## 1. Reproduce

- [x] 1.1 Add `scripts/desktop-exposure-device-continuity.test.mjs`: the real `DesktopServerOwnedExposure` (bundled with esbuild, only hosted-signaling registration stubbed) is driven through revoke + pair → rotate, revoke + pair → re-expose at a new origin, and pair → reset identity. Verified by it failing on unchanged code with the revoked device `trusted` and the newly paired device `missing`.
- [x] 1.2 Extend it with: a revoke and a pairing on the current exposure while `rotate()` is registering the candidate; reset identity before the first exposure; and the next saved list checked through a real save (`revokeDevice` after the replacement). Verified by the new cases failing on unchanged code.

## 2. Fix

- [x] 2.1 `electron/remote/serverOwnedExposure.ts`: hold `restingDevices` (from `initialDevices`); the default factory restores the list it is given; `toggle()` builds the new exposure from the old one's list, read after its shutdown. Verified by the rotate and new-origin cases passing.
- [x] 2.2 `rotate()` reconciles the candidate with the current exposure just before the swap (restore missing records, revoke devices revoked on the current exposure). Verified by the revoke-during-rotate case passing.
- [x] 2.3 `resetIdentity()` with no exposure revokes and saves every resting device; when exposed, its replacement revokes every device it carries, including one paired during the replacement. Verified by the reset cases passing (the during-reset case fails without the revoke-everything reconciliation).
- [x] 2.4 Add the test to `npm run test:desktop-pairing` (run in CI by `npm run smoke`). Verified by `timeout 600 npm run test:desktop-pairing` passing locally.

## 3. Checks

- [x] 3.1 `npx tsc --noEmit -p .` and `npx biome lint` on the changed files pass. Verified by exit status 0.
- [x] 3.2 `openspec validate --all` passes. Verified by its output.
- [ ] 3.3 The PR's commit statuses are read back with `pr-wait-ci.sh` and every one is `success` or `skipped`.
