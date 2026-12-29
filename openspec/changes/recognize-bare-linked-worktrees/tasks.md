## 1. Regression and implementation

- [x] 1.1 Keep a real-Git regression in `packages/server-core/test/git-service.test.mjs` with coverage tags for both removal requirements. Verify it fails on unchanged service code and passes after the fix. Assert summary and diagnostic classification, forced and clean-only removal of linked checkouts, bare-entry protection in both flows, and pruning a missing locked checkout while preserving its branch. Verify the clean-only flow refuses the prunable entry.
- [x] 1.2 Classify the primary checkout from the first porcelain record and share that classification across summaries, observation, and mutation identity resolution. Verify with the regression and the existing non-bare listing, removal, and Git observation tests.

## 2. Verification

- [x] 2.1 Run lint, typecheck, the server-core tests, `openspec validate --all`, and `node scripts/spec-coverage.mjs`. Capture the reproduction results for the pull request.
