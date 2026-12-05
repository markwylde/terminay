## 1. Reproduce

- [x] 1.1 Add `packages/client-core/test/terminal-retry-after-lost-reply.test.mjs`: a lost `terminal.ack` reply leaves recovery and Retry on the same client unsettled, while a fresh client attaches. Verified: fails on unchanged code with `recoveryCompleted: false, retryCompleted: false`.

## 2. Fix

- [x] 2.1 Add injectable `TerminalClientTimings` to `TerminayTerminalClient` (acknowledgement deadline 30 s, prior-operation wait 2 s). Verified by the tests below running with small values.
- [x] 2.2 Send coalesced acknowledgements with an abort deadline that re-arms whenever the timer fired late (suspension) and otherwise rejects the waiters with a plain message. Verified by tests: a lost reply rejects `ack()`; a late-firing timer re-arms instead.
- [x] 2.3 Bound the wait for the replaced attachment's detach and the acknowledgement flush inside detach; keep opens of one terminal serialised; delete a map entry only if it still holds that attachment. Verified by 1.1 passing, a test where a lost `terminal.detach`/`events.unsubscribe` reply neither blocks nor removes the replacement, and a test that a slow attach is never overlapped.
- [x] 2.4 Record `acknowledgement_timed_out` and `prior_operation_abandoned` diagnostics with ids and counts only. Verified by review of the diagnostic fields.

## 3. Verify

- [x] 3.1 `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` in `packages/client-core` (after build) passes, including the existing terminal client, recovery and panel tests.
- [x] 3.2 Root lint and typecheck pass.
- [x] 3.3 `openspec validate --all` passes for this change (failures in other changes already exist on main).
