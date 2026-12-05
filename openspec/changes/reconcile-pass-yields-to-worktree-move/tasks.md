## 1. Reproduce

- [x] 1.1 Add `a pass already reading the listing when Terminay moves a worktree does not act on that stale listing` to `packages/server-core/test/folder-reconciler.test.mjs`, holding the listing read across `suspend()`/`relink()`/resume for a detached-HEAD worktree. Verified: on unchanged code it fails with the folder replaced and its panel moved to General.

## 2. Fix

- [x] 2.1 Give each pass a token in `FolderReconciler`; invalidate it from the public `suspend()` and `relink()`, mark it `RELEASED` from `release()`, and route the pass's own relink through a private method that leaves it alone. Verified by the tests in 3.1.
- [x] 2.2 After each await in a pass (listing, canonical root, creator lookup) and before writing `known`, `branches` or any folder command, stop if the project is suspended or the token is not current; mark `again` unless released. Verified: the reproduction test passes.
- [x] 2.3 Clear `running` (and any `RELEASED` marker) inside `loop()`'s own `finally`, so a `reconcile()` arriving as the loop ends is never lost. Verified by the in-flight and failed-move tests in 3.1, which rely on the resume starting a fresh loop.

- [x] 2.4 Keep a creator found by a pass that is then set aside for the next pass, and set aside a pass whose listing or root read rejects during an operation. Verified by the creator and failed-read tests in 3.1.

## 3. Tests

- [x] 3.1 Add tests for: a pass set aside while the operation is still in flight (the resume runs it); a pass set aside at the canonical-root await; a failed move (no relink) during which a worktree is added, which still gets its folder; `release()` during a pass (no rerun, no `known` written); a bare `relink()` during a pass; a pass set aside after its creator lookup; a listing read that fails during a move. Verified: all pass with `node --test --test-force-exit --test-timeout=120000 test/folder-reconciler.test.mjs` in `packages/server-core` after `npx turbo run build --filter=@terminay/server-core...`.

## 4. Checks and delivery

- [x] 4.1 `npm run lint`, `npm run typecheck --workspace @terminay/server-core` and `npm run test:ci --workspace @terminay/server-core` (under `timeout`) pass. Verified by their exit codes.
- [x] 4.2 `openspec validate --all` reports no new failures for this change. Verified by its output.
- [ ] 4.3 Open the pull request on Gitea with `tea` and read back every commit status as `success` or `skipped`. Verified with `~/work/terminay-bin/pr-wait-ci.sh`.
