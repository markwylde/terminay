## 1. Reproduce

- [x] 1.1 Add `packages/client-core/test/terminal-retry-after-lost-reply.test.mjs`: a lost `terminal.ack` reply leaves recovery and Retry on the same client unsettled, while a fresh client attaches. Verified: fails on unchanged code with `recoveryCompleted: false, retryCompleted: false`.

## 2. Fix

- [x] 2.1 Add injectable `TerminalClientTimings` to `TerminayTerminalClient` (acknowledgement deadline 15 s, prior-operation wait 2 s, open deadline 20 s). Verified by the tests below running with small values.
- [x] 2.2 Send coalesced acknowledgements with an abort deadline that re-arms once when the timer fired late (suspension) and otherwise rejects the waiters. Verified by tests: a lost reply rejects `ack()`; a late-firing timer re-arms instead.
- [x] 2.3 Bound the wait for an earlier open/detach of the same key and the acknowledgement flush inside detach; delete a map entry only if it still holds that attachment. Verified by 1.1 passing and a test where a lost `terminal.detach`/`events.unsubscribe` reply neither blocks nor removes the replacement.
- [x] 2.4 Bound each open by the open deadline and detach a late result. Verified by a test where a lost `terminal.resume` reply rejects and a second Retry attaches.
- [x] 2.5 Record `acknowledgement_timed_out`, `prior_operation_abandoned` and `open_timed_out` diagnostics with ids and counts only. Verified by review of the diagnostic fields.

## 3. Verify

- [x] 3.1 `node --test --test-force-exit --test-timeout=120000 test/*.test.mjs` in `packages/client-core` (after build) passes, including the existing terminal client, recovery and panel tests.
- [ ] 3.2 Root lint and typecheck pass.
- [ ] 3.3 `openspec validate --all` passes.
