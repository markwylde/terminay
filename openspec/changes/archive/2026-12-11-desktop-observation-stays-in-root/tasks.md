## 1. Reproduce

- [x] 1.1 Add tests to `scripts/server-terminal-authority-host-bookkeeping.test.mjs` that open a project containing `link -> <outside dir>` through the embedded authority and (a) size `link`, (b) watch `link` and change an outside file. Verified: both fail on unchanged `main` (size `completed` counting 2 outside files; watch publishes `changed-outside.txt`).
- [x] 1.2 Align the watch test with the adapter contract: no outside name published and an `unavailable` event for the subscription. Verified: it still fails on unchanged code for the leak, and passes after 3.x.

## 2. Shared server-core helper

- [x] 2.1 Add `packages/server-core/src/fileService/folderSize.ts` (`resolveObservationTarget`, `resolveWatchTarget`, `calculateFolderSize`, `MAX_FOLDER_SIZE_DIRECTORIES`) per design decisions 1–3, exported from `packages/server-core/src/index.ts`. Verified: `npx turbo run build --filter=@terminay/server-core` succeeds.
- [x] 2.2 Add `packages/server-core/test/folder-size.test.mjs`: escaping symlink target and `link/sub` fail with `path_escape`; in-project symlink-to-directory sizes its target; symlink beneath is not counted; file target is one file; a cap of 1 fails on 2 directories and a non-integer cap is refused; abort before or during the walk stops it; a queued directory swapped for a symlink or removed is skipped; POSIX backslash names are sized; watch targets refuse a swapped-in symlink, a root replaced by a file, and a directory that no longer canonicalizes to itself. Verified: `node --test --test-force-exit --test-timeout=120000 packages/server-core/test/folder-size.test.mjs` passes.
- [x] 2.3 Use the helpers in `apps/terminay-server/src/cli.ts` `calculateFolderSize` and `watch`; remove `MAX_STANDALONE_FOLDER_SIZE_ENTRIES`. Verified: `grep MAX_STANDALONE_FOLDER_SIZE_ENTRIES -r apps` is empty; `npx turbo run typecheck --filter=@terminay/server` passes.

## 3. Desktop host containment

- [x] 3.1 Change `fileObservationHostForRoot` to take `resolverOf(projectId)`; `calculateFolderSize` calls the helper. Verified: the 1.1 size test passes.
- [x] 3.2 Desktop `watch` resolves through `resolveWatchTarget` and maps failure codes in `lost()`, including a synchronous `fs.watch` throw. Verified: the 1.2 watch test passes for `link` and `link/nested` and asserts `{ operation: 'files.watch.start', code: 'path_escape' }` reports.
- [x] 3.3 Wire the project host to `fileSessionProjects` resolvers and the linked-folder host to a resolver from the folder root; keep `fileProjectRoots`. Verified: a test in `scripts/server-terminal-authority-folders.test.mjs` shows an escaping symlink in a linked folder is sized `failed` and watched `unavailable`, and an in-project symlink-to-directory size completes with its target's counts.

- [x] 3.4 Prove the standalone server's surface (ADR-0192): `apps/terminay-server/test/standalone-observation-containment.test.mjs` sizes and watches an escaping symlink on a started server. Verified: it passes.

## 4. Checks

- [x] 4.1 `npm run lint`, `npx tsc --noEmit -p .` (root), `npm run typecheck:workspaces`, after `npm run build:workspaces`. Verified: all exit 0.
- [x] 4.2 Bounded runs (`node --test --test-force-exit --test-timeout=120000 --experimental-strip-types`) of `scripts/server-terminal-authority-host-bookkeeping.test.mjs`, `scripts/server-terminal-authority-folders.test.mjs`, `scripts/standalone-project-root-git-binding.test.mjs`, `scripts/file-observation-occurrence.test.mjs`, and the server-core `file-observation-adapter` and `folder-size` tests. Verified: all pass; output recorded in the PR.
- [x] 4.3 `openspec validate desktop-observation-stays-in-root` and `openspec validate --specs` pass. (`openspec validate --all` has pre-existing failures in unrelated changes.) Verified: command output.
