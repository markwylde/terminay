## Why

Clients cannot match a structured Git diff to its status row when Git quotes a filename. Issue #1715 reproduces this with `résumé.md`, an embedded double quote, and a rename with a quoted path.

## What Changes

- Return repository-relative filenames from structured Git diffs with Git's C-style quoting decoded.
- Report a rename's destination in `path` and source in `previousPath`, using the same names as Git status.

## Capabilities

### Modified Capabilities

- `git-worktrees-and-quick-push` covers filename identity in structured diffs.

## Impact

The selected Terminay Server normalizes filename fields in its existing read-only Git diff response. The operation still uses one bounded Git command and returns the original patch.
