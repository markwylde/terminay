## Why

Issue #738 reports that saving a file opened through a symlink (for example a stow-managed `~/.zshrc`) replaces the link with a regular file, so the dotfiles repository never gets the edit. The code it names, `FileBufferService.saveFile` in the Desktop main process, does have that defect: a unit test that saves through a symlink fails on `main` because the link becomes a regular file. But no client can reach it. Its only caller is the `file:save` IPC handler, and nothing has invoked a `file:*` channel since the Desktop preload that exposed them was deleted. Every real save, on Desktop and remote alike, goes through the server file session. That session resolves the opened path to its canonical real path inside the project and writes there, so the link is kept.

The orphaned `file:*` handlers are still registered on every Desktop window. They are an unscoped, any-path read, write, watch and diff surface in the privileged process, contrary to the file viewer's contract that clients never access the filesystem directly. Leaving them in place keeps a latent data-loss bug and a needless privileged primitive alive.

## What Changes

- Remove the Desktop `file:*` IPC handlers (`file:get-info`, `file:read-bytes`, `file:read-text`, `file:save`, `file:get-text-metadata`, `file:read-text-lines`, `file:save-sparse`, `file:watch`, `file:unwatch`, `file:get-preview-source`, `file:get-git-repo-info`, `file:get-git-diff`) and the services only they used: `FileWatchService`, `GitDiffService`, and every `FileBufferService` method except the bounded sparse save that the embedded server's `file.saveSparse` command still uses.
- Remove the tests that exercised only that dead code. Keep the tests for the live sparse save and the renderer's diff row models.
- Add a server file-session test on real disk proving that a save through a symlink writes the target and keeps the link, and that dangling or out-of-project links are refused and left in place.
- Add a guard test, run in CI, that no Desktop main-process source registers a `file:*` IPC channel.
- Specify both behaviours in the file viewer spec.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: saving a file opened through a symbolic link writes its canonical target and keeps the link; the Desktop host registers no direct file channel.

## Impact

- `electron/main.ts`, `electron/fileViewer/{ipc,fileWatchService,gitDiffService,fileBufferService}.ts`.
- Tests: `scripts/file-viewer-performant.test.mjs`, `scripts/file-viewer-diff.test.mjs`, `scripts/file-viewer-shared-client.test.mjs`, `scripts/trusted-ipc-sender.test.mjs`, `scripts/git-worktree-status.test.mjs` (deleted), new `scripts/desktop-no-file-ipc.test.mjs` in `test:security-boundaries`, `package.json` scripts; new `packages/server-core/test/file-save-through-symlink.test.mjs`, which runs in CI through `test:workspaces`.
- No user-visible behaviour changes: nothing called the removed channels.
