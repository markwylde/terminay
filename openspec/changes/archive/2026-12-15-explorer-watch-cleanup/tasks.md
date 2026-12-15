## 1. Reproduce

- [x] 1.1 Add `scripts/file-explorer-watch-cleanup.test.mjs`: a browser harness that renders the real `useFileExplorerController` and (a) expands a second folder while the first folder's `subscribeWatch` is held open, (b) collapses a folder whose `subscribeWatch` is held open, (c) collapses a folder whose `startWatch` is still pending, (d) makes a folder's `subscribeWatch` reject, and (e) unmounts the explorer with a `subscribeWatch` held open; each asserts the server's live watches and subscriptions. Verified: on unchanged code (a), (b), (d), and (e) fail (actual `['','one','one','two']`, `['','one']`, `['','two']`, `['one']`; expected `['','one','two']`, `['']`, `['']`, `[]`), and (c) passes — it covers the pre-existing `disposed` check after `startWatch` that this change also touches.
- [x] 1.2 Run it bounded after `npx turbo run build --filter=@terminay/protocol --filter=@terminay/design-system`. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/file-explorer-watch-cleanup.test.mjs`; before and after output recorded in the PR under "Reproduction".

## 2. Fix the watch lifecycle

- [x] 2.1 In `src/workspace/useFileExplorerController.ts`, hold `startWatch`'s handle outside the `try`; when `disposed` is set after the subscription resolves, unsubscribe and stop the watch at once; in the `catch`, keep the existing fallback refresh and then stop the started watch. Verified: the five 1.1 cases pass, and `scripts/task16-app-feature-ownership.test.mjs` and `scripts/task16-file-explorer-bounded-load.test.mjs` still pass.

## 3. Spec and checks

- [x] 3.1 Sync the new requirement into `openspec/specs/file-explorer-and-folder-tabs/spec.md` and keep it in the change delta; tag the tests with `// @covers file-explorer-and-folder-tabs: A superseded or failed watch attempt leaves no watch running`. Verified: `node scripts/spec-coverage.mjs` exits 0.
- [x] 3.2 Register the new test in the `test:scripts:browser` script. Verified: `node --test --test-force-exit --test-timeout=120000 scripts/script-test-reachability.test.mjs` passes.
- [x] 3.3 Run the explorer browser tests bounded: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/file-explorer-unrelated-change.test.mjs scripts/file-explorer-watch-cleanup.test.mjs scripts/folder-tab-expand-load.test.mjs`. Verified: all 11 pass.
- [x] 3.4 `npm run lint`, `npx tsc --noEmit -p .`, `openspec validate explorer-watch-cleanup`, and `openspec validate --all` (the change and the modified spec are clean; the 19 failures are pre-existing, unrelated changes). Verified: exit 0 and command output.

## 4. Pull request and CI

- [x] 4.1 Commit, push the branch to origin (Gitea), and open the PR with `tea` and `Closes #1067`, including the "Reproduction" section. Verified: the PR is listed with the expected head.
- [x] 4.2 Wait for every Gitea Actions status on the PR head SHA to be `success` or `skipped`. Verified: `~/work/terminay-bin/pr-wait-ci.sh <pr>` reports the status list green.
