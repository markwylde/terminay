## 1. Reproduction

- [x] 1.1 Run the isolated relay regression on unchanged scripts. Record the adapter exit for a large Unicode reply, the disconnect on a large Unicode request, and the disconnect when a request cannot fit its forwarding envelope.

## 2. Implementation

- [x] 2.1 Encode forwarded JSON frames as compact UTF-8. Verify that the synthetic request and reply retain their text, including isolated surrogate escapes, and fit the byte budget.
- [x] 2.2 Enforce the byte budget on forwarded frames and send bounded per-call size errors. Verify the exact forwarding limit, correlated errors in both directions, silent drops for oversized notifications or unreturnable IDs, and same-connection continuity.

## 3. Verification

- [x] 3.1 Rerun the isolated regression and record the exact command and before and after outcomes in the pull request.
- [x] 3.2 Sync the relay requirement so CI can resolve the new coverage tag, then run `openspec validate --all` and `node scripts/spec-coverage.mjs`.
