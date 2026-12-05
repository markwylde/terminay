## 1. Reproduce

- [x] 1.1 Add a store-level test to `packages/server-core/test/remote-pairing.test.mjs` that presents repeated wrong secrets to `assertAvailable` on a room with a small `maxFailedAttempts`, then asserts the room is `locked`, that `metadata().failedAttempts` reached the bound, and that both `assertAvailable` and `consume` refuse it. Verified by: build the package, run the test on the unmodified source, and record the failing output (the room stays `active`).
- [x] 1.2 Add a caller-level test to `apps/terminay-server/test/pairing-approval.test.mjs` that drives repeated wrong tokens through the existing `request(exposure, handoff, { pairingToken })` helper and asserts the room locks and a later correct request fails. Verified by: build the server app, run the test on the unmodified source, and record the failing output.
- [x] 1.3 Save both before outputs together for the PR's Reproduction section. Verified by: the saved before output shows the same reproduction failing for the issue's reason on unchanged code.

## 2. Implement

- [x] 2.1 Extract the wrong-secret accounting in `RemotePairingStore` into one private helper that increments `failedAttempts`, moves the room to `locked` at `maxFailedAttempts`, and throws `pairing secret is invalid`; call it from `consume`. Verified by: the existing `remote-pairing` suite still passes.
- [x] 2.2 Call the same helper from `assertAvailable` after its type/length check so a well-formed wrong secret is counted. Verified by: the 1.1 test now passes.
- [x] 2.3 Extend the tests with the invariants: a correct secret through `assertAvailable` records no failure and a later `consume` still succeeds; a non-string or overlong secret is refused without counting; a `locked` room is refused by both checks and never returns to active; a loopback-style `enrollDevice` counts exactly one failure per wrong secret; and a room locked while an approval is pending resolves it and enrolls no device. Verified by: the bounded `remote-pairing` and `pairing-approval` suites pass.
- [x] 2.4 Resolve a pending approval instead of dropping it silently: clear a room's pending request as expired when it locks in `requestEnrollment`, and resolve a request whose enrollment fails in `approveEnrollment`. Verified by: the `pairing-approval` test observes one `expired` resolution, an empty pending list, and no enrolled device.

## 3. Validate

- [x] 3.1 Confirm the implementation matches the `remote-access` delta spec and the design (only the availability check's accounting changes; no wire, URL, room-state, or host-UI change). Verified by: a read of the final diff shows no other behavior changed.
- [x] 3.2 Build workspace dependencies and run the affected suites bounded. Verified by: `npx turbo run build --filter=@terminay/server-core...` and the server app build succeed, and the `remote-pairing`, `remote-exposure`, and `pairing-approval` suites pass under `node --test --test-force-exit --test-timeout=120000`.
- [x] 3.3 Validate the change. Verified by: `openspec validate pairing-lockout --type change` and `openspec validate --all --archived` report this change valid (pre-existing failures elsewhere are unrelated).

## 4. Ship

- [ ] 4.1 Open the pull request on Gitea (`origin`, not the github mirror) with `Closes #760` and the Reproduction before/after results, linking this change. Verified by: the PR URL and that `tea pr create` reported success.
- [ ] 4.2 Drive CI green. Verified by: every commit status on the PR head SHA reads `success` or `skipped` with a non-empty status list.

Spec sync and archive are deferred to a separate change-archive pull request opened after this one merges, per the project workflow.
