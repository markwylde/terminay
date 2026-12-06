## 1. Reproduce

- [x] 1.1 Extract the refresh decision into the framework-free `createLatestRequestRunner` with the unchanged (unsequenced) behaviour, and route `FilePanel.refreshDiff` through it, keeping the loading status, `keepPrevious`, and unmount checks — verified by `npx tsc -p tsconfig.json --noEmit`
- [x] 1.2 Add `scripts/file-viewer-diff-sequencing.test.mjs`, which bundles the runner and drives two overlapping refreshes where the older response settles after the newer one, and run it on the unsequenced runner — verified by the run failing 2 of 3 tests with `['newer diff', 'older diff']` and `['Error: older failure']`, the reason the issue describes

## 2. Implement

- [x] 2.1 `createLatestRequestRunner` assigns each call the next request id and applies its result only if no later call has started, dropping a superseded success and a superseded failure — verified by `scripts/file-viewer-diff-sequencing.test.mjs`
- [x] 2.2 Hold one runner per mounted panel in a lazily initialised ref so the counter survives re-renders and a `refreshDiff` whose identity changed with the file gateway — verified by `npx tsc -p tsconfig.json --noEmit`
- [x] 2.3 The test also asserts that `FilePanel.refreshDiff` routes through the runner, so it fails if the panel stops using it — verified by `scripts/file-viewer-diff-sequencing.test.mjs`
- [x] 2.4 `saveSparseDraft`'s `await refreshDiff(...)` still resolves when its refresh is superseded, because the runner always settles — verified by the lone-request case in `scripts/file-viewer-diff-sequencing.test.mjs` and by `npx tsc -p tsconfig.json --noEmit`

## 3. Verify

- [x] 3.1 The reproduction test passes after the fix, in the same run — verified by `node --test --test-force-exit --test-timeout=120000 scripts/file-viewer-diff-sequencing.test.mjs`
- [x] 3.2 The test runs in CI — verified by adding it to `npm run smoke` beside `scripts/file-viewer-view-modes.test.mjs`; the run itself is `npm run smoke` in the CI job at `.gitea/workflows/ci.yml:617`
- [x] 3.3 `npx tsc -p tsconfig.json --noEmit` and `npm run lint` pass — verified by running both
- [x] 3.4 `openspec validate latest-diff-response-wins --type change` is valid — verified by running it and `openspec validate --all --archived`

## 4. Ship

- [x] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request that closes #776 and records the before/after reproduction — verified by `tea pr create` and by reading the PR back
- [x] 4.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified with `~/work/terminay-bin/pr-wait-ci.sh`

## 5. Archive

- [x] 5.1 After the pull request is merged, sync the delta into the main spec and archive the change in its own pull request on `issue-776-archive-latest-diff-response-wins` — verified by `openspec validate --all --archived`
