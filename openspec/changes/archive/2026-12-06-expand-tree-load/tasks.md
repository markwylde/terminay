## 1. Reproduce

- [x] 1.1 Add a browser-harness test (`scripts/folder-tab-expand-load.test.mjs`) with cases for a listing that resolves after a refresh, a listing that fails after a refresh, a listing that resolves after navigating into another folder, and re-expanding a folder with loaded children. Verified by running `node --test --test-force-exit --test-timeout=120000 scripts/folder-tab-expand-load.test.mjs` on the unchanged code: all four cases fail, and the failing output is recorded for the pull request's "Reproduction" section.

## 2. Fix the tree load

- [x] 2.1 In `FolderPanel.handleExpandDirectory`, capture `treeLoadRequestRef.current` when the expansion starts and drop the result on both the resolve and reject paths when the current load no longer matches. Verified by the refresh case, the stale-failure case, and the navigation case passing.
- [x] 2.2 In the resolve merge, leave a directory whose children are already loaded untouched so re-expanding keeps them; the first updater's existing `childrenLoaded` guard needs no change. Verified by the re-expand case passing.
- [x] 2.3 Leave the reject merge's `childrenLoaded` guard in place so a re-expanded loaded folder gains no error. Verified by the code matching the spec's stale-failure scenario.

## 3. Verify

- [x] 3.1 Re-run `node --test --test-force-exit --test-timeout=120000 scripts/folder-tab-expand-load.test.mjs` and confirm every case passes.
- [x] 3.2 Run `npx biome lint src/components/folder-viewer/FolderPanel.tsx scripts/folder-tab-expand-load.test.mjs`, `npx tsc -p tsconfig.json`, and `npm run typecheck:workspaces`; all pass.
- [x] 3.3 Run the folder-related unit suites (`npm run test:linked-folders`) and `openspec validate expand-tree-load`; both pass.

## 4. Delivery

- [x] 4.1 Open a pull request on `origin` with the reproduction before/after results in the description under "Reproduction" and `Closes #777`. Verified by PR #942.
- [x] 4.2 Read back every commit status on the head SHA and resolve failures until each is `success` or `skipped`. Verified by combined `success`, 30 checks, on the PR head; the one environmental systemd-container failure was re-run and passed.
