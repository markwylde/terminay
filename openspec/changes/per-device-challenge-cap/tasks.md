## 1. Reproduce

- [x] 1.1 Add the regression test `one device filling its pending-challenge budget does not lock out another device` to `packages/server-core/test/remote-device-authentication.test.mjs`: fill one device's pending challenges until it is refused, assert the refusal names the limit, then assert a second device still receives one. Verified by building `@terminay/server-core` and running the file on unchanged code, where it fails with `Error: remote challenge limit reached`.
- [x] 1.2 Add the regression test `a failed verify consumes the challenge instead of leaving it pending` to the same file: verify a challenge with a wrong signature, then assert a second verify with the correct signature is refused as unavailable. Verified by running the file on unchanged code, where it fails with `AssertionError [ERR_ASSERTION]: Missing expected exception`.

## 2. Bound pending challenges per device

- [x] 2.1 In `packages/server-core/src/remote/deviceAuthentication.ts`, rename the `maxChallenges` option and field to `maxChallengesPerDevice` (default 64) and change the `createChallenge` bound to count only the requesting device's pending challenges via a `pendingChallengeCount(deviceId)` helper. Verified by `npx turbo run build --filter=@terminay/server-core...` then `node --test --test-force-exit --test-timeout=120000 packages/server-core/test/remote-device-authentication.test.mjs` passing, including the lockout test.
- [x] 2.2 In the same file, spend the challenge in `verify` immediately after it matches the requesting device, server, and origin and before the signature check, so a failed attempt cannot leave it pending. Verified by the same run passing, including the failed-verify test.

## 3. Cover the bound and the spend

- [x] 3.1 Add `a device is refused at its own pending-challenge bound` (a small `maxChallengesPerDevice`, assert exactly that many succeed and the next is refused), `a verify that names another device does not spend the challenge`, `a verify on another origin does not spend the challenge`, `a failed verify frees the device pending-challenge slot`, and `an expired challenge stops counting toward the device bound` to `packages/server-core/test/remote-device-authentication.test.mjs`. Verified by the file passing.
- [x] 3.2 Add `one device at its challenge bound does not lock another device out of the exposure` to `apps/terminay-server/test/server-device-authentication.test.mjs`, driving `createServerRemoteExposure` with a small `maxChallengesPerDevice` and the default rate limiter. Verified by `npx turbo run build --filter=@terminay/server...` then `node --test --test-force-exit --test-timeout=120000 apps/terminay-server/test/server-device-authentication.test.mjs` passing.

## 4. Verify

- [x] 4.1 Run the full `@terminay/server-core` suite and typecheck bounded: `npx turbo run build --filter=@terminay/server-core...`, `npm run typecheck -w @terminay/server-core`, and `node --test --test-force-exit --test-timeout=120000 --test-concurrency=6 packages/server-core/test/*.test.mjs`. Verified by every test passing.
- [x] 4.2 Run the affected `terminay-server` tests: `npx turbo run build --filter=@terminay/server...` then `node --test --test-force-exit --test-timeout=120000 apps/terminay-server/test/server-device-authentication.test.mjs apps/terminay-server/test/pairing-approval.test.mjs`. Verified by every test passing.
- [x] 4.3 Run `openspec validate per-device-challenge-cap --type change` and `openspec validate --all`, confirming this change is valid and that the only `--all` failures are pre-existing in-progress changes already failing on `main`. Verified by the command output.
- [ ] 4.4 Commit on `issue-761-per-device-challenge-cap`, push to `origin` (Gitea, not the github mirror), and open the pull request with `tea`, including the reproduction before/after under "Reproduction" and `Closes #761`. Verified by the PR URL and by reading every commit status on its head SHA back as `success` or `skipped`.
- [ ] 4.5 Archive the OpenSpec change in a separate pull request on branch `issue-761-archive-per-device-challenge-cap` only after this PR is merged, and remove the worktree. Verified by the archive PR URL and the folded main specs.
