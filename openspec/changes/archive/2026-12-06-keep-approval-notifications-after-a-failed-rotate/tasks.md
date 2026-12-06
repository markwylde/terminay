## 1. Reproduce

- [x] 1.1 Add `scripts/desktop-exposure-approval-listeners.test.mjs`, which bundles the real `electron/remote/serverOwnedExposure.ts` with the hosted signaling host stubbed, exposes a Desktop, fails the next rotate, then raises an enrollment on the serving exposure and asserts the host is notified. Verified by: run it on the unmodified source and record the failing assertion (the serving exposure raises no notification).
- [x] 1.2 Confirm the failure is for the issue's reason: after the failed rotate the serving exposure is still exposed (`getStatus().isRunning` true) but no approval notification arrives, because the binding was moved to the discarded replacement. Verified by: the recorded before output shows the empty notification list against the expected pending approval id.
- [x] 1.3 Save the before and after outputs for the PR's Reproduction section. Verified by: the before output fails on unchanged code and the after output passes on the fixed code.

## 2. Implement

- [x] 2.1 In `DesktopServerOwnedExposure.register`, capture the started host in a local and return it only after binding the approval listeners. Verified by: `npx tsc --noEmit -p tsconfig.json` is clean for `electron/`.
- [x] 2.2 Bind the `onApprovalRequested` and `onApprovalResolved` listeners after `startHostedPairingHost` resolves, so a throwing start never reaches the unbind or the bind. Verified by: the 1.1 test now passes.
- [x] 2.3 Keep `stopApprovalSubscriptions` the single owner: the failure path writes it not at all, and the success path still unbinds the replaced exposure before binding the replacement. Verified by: the existing `desktop-exposure-device-continuity` suite still passes.

## 3. Validate

- [x] 3.1 Run the affected pairing suite bounded. Verified by: `timeout 900 npm run test:desktop-pairing` (which builds shared and the server, then runs the pairing tests with `--experimental-strip-types`) passes, including the two new cases.
- [x] 3.2 Type-check the workspace root. Verified by: `npx tsc --noEmit -p tsconfig.json` exits 0 after building `@terminay/protocol`, `@terminay/server-core`, `@terminay/design-system`, and `@terminay/web`.
- [x] 3.3 Lint the changed files. Verified by: `npx biome lint electron/remote/serverOwnedExposure.ts scripts/desktop-exposure-approval-listeners.test.mjs` reports no findings.
- [x] 3.4 Validate the change. Verified by: `openspec validate --all --archived` reports this change valid (the remaining failures are pre-existing incomplete tasks in unrelated archived changes) and `openspec validate keep-approval-notifications-after-a-failed-rotate --type change` reports it valid.

## 4. Ship

- [x] 4.1 Open the pull request on Gitea (`origin`, not the github mirror) with `Closes #762` and the Reproduction before/after results. Verified by: PR #939 on `origin` with `Closes #762` and the before/after reproduction in the body.
- [x] 4.2 Drive CI green. Verified by: every commit status on PR #939's head `aff0fe3c` reads `success` (30/30, non-empty).

Spec sync and archive happen in a separate change-archive pull request opened after this one merges, per the project workflow.
