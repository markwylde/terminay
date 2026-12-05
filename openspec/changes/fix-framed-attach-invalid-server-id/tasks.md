## 1. Regression tests

- [x] 1.1 Add a test to `apps/terminay-web/test/framed-connection-host.test.mjs`
  that attaches a profile whose delegate returns a server id failing the
  identifier grammar, and asserts the frame gets an `attach-failed` error, the
  opened transport is closed, the manager's connection is released, and no
  unhandled rejection is raised. Evidence: on unchanged code the test fails with
  `TypeError: framed connection server id is invalid` thrown from `attach`.
- [x] 1.2 Add a test for a failure before the attached entry is committed
  (`createChannel` throws) that asserts the transport is closed, the manager is
  released, and the frame is answered with `attach-failed`.
- [x] 1.3 Add a test for a failure after the attached entry is committed (the
  result post throws) that asserts the transport is closed, the manager is
  released, and no unhandled rejection escapes.
- [x] 1.4 Add a test that a second attach for the same profile succeeds after a
  failed attach, proving the in-flight claim is released.

## 2. Fix the attach path

- [x] 2.1 In `framedConnectionHost.ts`, resolve `identifier(opened.serverId,
  'server id')` inside the `try`, before the attached entry is committed or the
  result is posted. Verified by the regression test and `npm run typecheck`.
- [x] 2.2 On any failure after the transport is open, release the transport and
  the manager's connection record — pre-commit via a best-effort transport close
  plus `delegate.closeConnection`, post-commit via the existing `releasePort` —
  and answer the request with `attach-failed`. Verified by the regression tests
  asserting the transport and manager record are released.
- [x] 2.3 Make the message listener consume a handler's rejection so a throwing
  handler cannot become an unhandled rejection. Verified by test 1.3.

## 3. Verification

- [x] 3.1 Build the package and its dependencies with
  `npx turbo run build --filter=@terminay/web...`, then run
  `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` in
  `apps/terminay-web`; every test passes. Verified by the command's exit status.
- [x] 3.2 Run `npm run typecheck --workspace @terminay/web` and `biome check` on
  the changed files. Verified by their exit status.
- [x] 3.3 Run `openspec validate --all`; the change validates (pre-existing
  failures in other unarchived changes are not this change's). Verified by the
  command's exit status.

## 4. Land the change

- [ ] 4.1 Commit, push the branch to `origin` (Gitea, not the github mirror),
  and open the PR with `Closes #783` and a "Reproduction" section containing the
  before/after test commands and results. Verified by the PR URL.
- [ ] 4.2 Read back every Gitea Actions status on the PR head; each is
  `success` or `skipped`. Verified by the status list.
- [ ] 4.3 After the PR is merged, archive this change (deltas fold into the main
  spec) on its own branch and open an archive PR. Verified by
  `openspec validate --all --archived` and the archive PR.
