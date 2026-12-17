## 1. Reproduce

- [x] 1.1 Add `scripts/folder-task-watch-cleanup.test.mjs`: a browser harness that renders the real `FolderPanel` (folder = project root) in the Tasks view with a fake `fileObservationClient` that rejects `.` like the real client, and (a) changes the scanned task directories to a set without `a` while `a`'s `subscribeWatch` is held open, (b) rescans to a set that keeps `a` while it is held open, (c) leaves the Tasks view while it is held open, (d) leaves the Tasks view while `a`'s `startWatch` is held open, (e) closes the tab while it is held open, (f) makes `a`'s `subscribeWatch` always reject, (g) makes it reject after a rescan superseded its attempt, (h) has the server report `a` unavailable after every rescan, and (i) makes `a`'s `startWatch` always fail; the fake `stopWatch` rejects after stopping, the refresh interval is the 1 s minimum, and each case asserts the server's live watches and subscriptions, (f), (h) and (i) the number of task scans, and every case that no page error was raised. Verified: the bounded run below fails on unchanged code.
- [x] 1.2 Run it bounded after `npx turbo run build --filter=@terminay/design-system... --filter=@terminay/client-core... --filter=@terminay/protocol...`: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/folder-task-watch-cleanup.test.mjs`. Verified: the failing output on unchanged code is saved for the PR.

## 2. Fix the watch lifecycle

- [x] 2.1 In `src/components/folder-viewer/FolderPanel.tsx`, give each task directory its own `try`/`catch` with `startWatch`'s handle held outside it; release the started watch when `disposed` is set after `startWatch` or after `subscribeWatch`; in the `catch`, stop the started watch. Verified: cases (a)–(e) pass.
- [x] 2.2 Make `scheduleRefresh` a no-op once its run is disposed, and schedule a failure's catch-up rescan only once per directory through a `useRef<Set<string>>`, for a failed subscription and for an `unavailable` event alike. Verified: cases (f)–(i) pass.
- [x] 2.3 Start the watch for the project root as `''` and give every fire-and-forget `stopWatch` a `.catch(() => undefined)`. Verified: the harness's root watch is `''`; `scripts/folder-tasks-server-client.test.mjs`, `scripts/task16-connected-folder-panel-capability.test.mjs`, `scripts/file-viewer-shared-client.test.mjs`, and `scripts/terminal-authority-boundary.test.mjs` pass.

## 3. Spec and checks

- [x] 3.1 Sync the new requirement into `openspec/specs/file-explorer-and-folder-tabs/spec.md` and keep it in the change delta; tag the tests with `// @covers file-explorer-and-folder-tabs: A superseded or failed task-view watch attempt leaves no watch running`. Verified: `node scripts/spec-coverage.mjs` exits 0.
- [x] 3.2 Register the new test in the `test:scripts:browser` script. Verified: `node --test --test-force-exit --test-timeout=120000 scripts/script-test-reachability.test.mjs` passes.
- [x] 3.3 Run the Folder tab and Explorer browser tests bounded: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/folder-task-watch-cleanup.test.mjs scripts/folder-tab-expand-load.test.mjs scripts/file-explorer-watch-cleanup.test.mjs`. Verified: all pass.
- [x] 3.4 `npm run lint`, `npx tsc --noEmit -p .`, `openspec validate task-view-watch-cleanup`, and `openspec validate --all`. Verified: each exits 0.

## 4. Pull request and CI

- [ ] 4.1 Commit, push the branch to origin (Gitea), and open the PR with `tea` and `Closes #1245`, with the before and after test output under "Reproduction". Verified: the PR is listed with the expected head.
- [ ] 4.2 Wait for every Gitea Actions status on the PR head SHA to be `success` or `skipped`. Verified: `~/work/terminay-bin/pr-wait-ci.sh <pr>` reports the status list green. The change is archived afterwards in its own pull request, once this one is merged.
