## 1. Reproduction

- [x] 1.1 Add `packages/server-core/test/terminal-resize-pending-target.test.mjs` with an asynchronous PTY double whose first resize is held in flight: resize 80×24 → 100×30, then resize back to 80×24 before the first completes, and assert the PTY receives both resizes in request order. Verified by running the file on the unchanged tree and capturing the assertion failure that shows only `{cols:100,rows:30}` was delivered.
- [x] 1.2 Add a case using the terminal input adapter: two overlapping holder resizes, asserting the ownership columns and rows end at the latest request. Verified by running the file on the unchanged tree and capturing the failure where the ownership keeps the earlier completion's size.
- [x] 1.3 Add guards that pass on the unchanged tree too, so the new target tracking cannot reintroduce their regressions: a rejected resize leaves the same size deliverable again, and a resize overtaken by a failing newer one leaves the size that succeeded canonical. Verified by the cases passing on both trees.

## 2. Implementation

- [x] 2.1 In `packages/server-core/src/terminalService/service.ts`, add `resizeTarget` (latest requested columns and rows) and a `resizePending` count to `MutableSession`, initialising both at every construction site. Verified by `npm run typecheck --workspace @terminay/server-core`.
- [x] 2.2 Change `TerminalService.resize` to suppress against `resizeTarget`, set `resizeTarget` before the PTY call, update `mutable.dimensions` and call `observePresentationResize` after each successful completion, and — once `resizePending` reaches zero — fall `resizeTarget` back to the applied dimensions. Verified by the reproduction and guard cases from tasks 1.1–1.3 passing.
- [x] 2.3 Comment the comparison and the fallback so the reason survives. Verified by reading the diff.

## 3. Verification

- [x] 3.1 Run the full `@terminay/server-core` unit suite through its bounded script `npm test --workspace @terminay/server-core`. Verified by 3347 passing, 0 failures of the resize surface; one unrelated `bot-composition` subtest hit a 15 s timeout under concurrency and passed 22/22 when run alone.
- [x] 3.2 Add the input-source/ownership coverage in the same file (task 1.2). Verified by the assertion passing.
- [x] 3.3 Run `npm run typecheck --workspace @terminay/server-core` after the suite, and `openspec validate` for the change. Verified by clean exits.
- [x] 3.4 Capture the before (failing) and after (passing) test output for the pull request's Reproduction section. Verified by both outputs being present in the PR description.

## 4. Ship

- [ ] 4.1 Commit, push the branch to origin, and open a pull request that links the change and states "Closes #766". Verified by the PR URL.
- [ ] 4.2 Get CI green on the PR head SHA. Verified by every status being `success` or `skipped` and the PR having no merge conflicts.
- [ ] 4.3 After the pull request is merged, archive the change on a follow-up branch and pull request with `openspec-archive-change`, then run `openspec validate --all --archived`. Verified by the archive directory and the validation exit. (The maintainer merges; this change is not merged by the implementer.)

## 5. Out of Scope

- [x] 5.1 The session holder's own `session.cols`/`rows` bookkeeping in `packages/server-core/src/sessionHolder/holder.ts` records the size it applied to its child PTY and is not the reported defect; it is left unchanged. Verified by the diff touching only `terminalService` and its tests.
