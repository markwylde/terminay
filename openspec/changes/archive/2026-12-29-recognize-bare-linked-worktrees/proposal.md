## Why

Terminay blocks deletion of an ordinary linked checkout in a bare repository because it marks the first checkout as main. The same classification prevents a missing locked checkout in that position from being marked prunable.

## What Changes

- Classify every checkout attached to a bare repository as linked.
- Allow eligible linked checkouts in bare repositories to use the existing forced and clean-only removal flows, including pruning missing locked registrations through confirmed removal.
- Keep the bare repository and the primary checkout of a non-bare repository protected.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `git-worktrees-and-quick-push` covers listing and removing linked checkouts of a bare repository.

## Impact

The server Git service and its real-Git regression tests cover worktree classification and removal. The workspace sorts and enables actions per entry, so it can display a listing with zero main checkouts. Issue #1499.
