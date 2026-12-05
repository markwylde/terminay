## Why

Renaming or moving a worktree through Terminay can empty its folder: the folder's terminals land in General and the folder is deleted, even though Terminay relinked it to the new path. It happens when a folder pass was already reading the worktree listing as the move began. That pass keeps going with the listing from before the move, sees the relinked path missing from it, and treats the worktree as removed (issue #747). A detached-HEAD worktree has no branch the pass could follow to its new path, so nothing recovers it.

## What Changes

- A folder pass that is under way when Terminay begins its own worktree operation abandons its listing at its next step instead of acting on it. It changes no folder after that point.
- The abandoned pass is not lost: a fresh pass runs once the operation ends, with a listing read after it.
- The behaviour a user sees: a worktree renamed or moved through Terminay keeps its folder and its terminals whatever the timing, including detached-HEAD worktrees.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `project-folders`: "Every worktree has a folder" gains two scenarios: a worktree renamed through Terminay while the server is reading its worktrees keeps its folder, and a worktree added during such a rename still gets its folder. The requirement text, which already says a folder stays linked through a Terminay move, is unchanged.

## Impact

- `packages/server-core/src/folderReconciler.ts`: `suspend()` and the pass loop.
- `packages/server-core/test/folder-reconciler.test.mjs`: reproduction test for the race, plus tests for each path a pass can be set aside on.
- No protocol, preload or UI change. `electron/serverFolders.ts` keeps its synchronous `suspend()`/`relink()` calls.
