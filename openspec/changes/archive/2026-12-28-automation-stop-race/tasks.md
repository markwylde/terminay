## 1. Reproduce

- [x] 1.1 Reproduce deferred write and deferred launch through public Stop
  in the process-backed executor. Record the two expected assertion failures
  for the PR.

## 2. Implement and test

- [x] 2.1 Enforce Stop during launch preparation and an issued PTY creation.
  Verify with deferred home and profile-resolution tests, an in-flight PTY
  creation test, and the executor's shutdown tests.
- [x] 2.2 Cancel queued and subsequent Write text input and pending Macro
  setup. Verify with public Stop tests for a queued write, an in-flight final
  write, and a deferred Macro lookup. Verify queue order and budget.
- [x] 2.3 Document the shared run-controller guarantee, add coverage tags
  and sync the Stop requirement into the main automations spec. Verify
  `node scripts/spec-coverage.mjs` passes.

## 3. Verify

- [x] 3.1 Build with `npx turbo run build --filter=@terminay/server-core...`.
  Verify that the original two regression tests pass with their original
  command, using `node --test --test-force-exit --test-timeout=120000`.
- [x] 3.2 Verify zero exits from `openspec validate --all`, lint, the
  server-core typecheck, the server-core suite and the spec-task-links test.
  Run heavy commands through `~/work/terminay-bin/heavy.sh`.
