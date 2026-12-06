## 1. Reproduce

- [x] 1.1 Add `scripts/desktop-exposure-approval-listeners.test.mjs`, which bundles the real `electron/remote/serverOwnedExposure.ts` with the hosted signaling host stubbed, exposes a Desktop, fails the next rotate, then raises an enrollment on the live exposure and asserts the host is notified. Verified by: run it on the unmodified source and record the failing assertion (the live exposure raises no notification).
- [x] 1.2 Confirm the failure is for the issue's reason: after the failed rotate the live exposure is still serving (`getStatus().isRunning` true) but no approval notification arrives, because the subscription was moved to the discarded replacement. Verified by: the recorded before output shows the empty notification list against the expected pending approval id.
- [x] 1.3 Save the before and after outputs for the PR's Reproduction section. Verified by: the before output fails on unchanged code and the after output passes on the fixed code.

## 2. Implement

- [x] 2.1 In `DesktopServerOwnedExposure.register`, capture the started host in a local and return it only after binding the approval listeners. Verified by: `npx tsc --noEmit -p tsconfig.json` is clean for `electron/`.
- [x] 2.2 Bind the `onApprovalRequested` and `onApprovalResolved` listeners after `startHostedPairingHost` resolves, so a throwing start never reaches the unsubscribe or the bind. Verified by: the 1.1 test now passes.
- [x] 2.3 Keep `stopApprovalSubscriptions` the single owner: the failure path writes it not at all, and the success path still unsubscribes the replaced exposure before binding the replacement. Verified by: the existing `desktop-exposure-device-continuity` suite still passes.

## 3. Validate

- [x] 3.1 Run the affected pairing suite bounded. Verified by: `node --test --test-force-exit --test-timeout=120000 scripts/desktop-exposure-approval-listeners.test.mjs scripts/desktop-exposure-device-continuity.test.mjs` passes.
- [x] 3.2 Type-check the workspace root. Verified by: `npx tsc --noEmit -p tsconfig.json` exits 0 after building `@terminay/protocol`, `@terminay/server-core`, `@terminay/design-system`, and `@terminay/web`.
- [x] 3.3 Validate the change. Verified by: `openspec validate keep-approval-notifications-after-a-failed-rotate --type change` reports it valid.

## 4. Ship

- [ ] 4.1 Open the pull request on Gitea (`origin`, not the github mirror) with `Closes #762` and the Reproduction before/after results. Verified by: the PR URL and that `tea pr create` reported success.
- [ ] 4.2 Drive CI green. Verified by: every commit status on the PR head SHA reads `success` or `skipped` with a non-empty status list.

Spec sync and archive are deferred to a separate change-archive pull request opened after this one merges, per the project workflow.
