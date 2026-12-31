## Why

Diff tells users that a new untracked file matches HEAD even though Git has no version of the file to compare. This hides the file viewer's existing explanation for files with nothing to compare.

## What Changes

- Report tracking for the selected file in its own worktree, including when its Git diff is empty.
- Open untracked text files in Text when Diff is requested, and show the reason on the disabled Diff tab.
- Keep the existing Diff results for unchanged tracked files, staged additions, and oversized diffs.
- Report a failed tracking lookup as a Git query error.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer` distinguishes an untracked file from an unchanged tracked file in the server-generated diff contract.

## Impact

The shared Git service and file diff adapter serve the corrected result to the browser and Desktop. The existing file viewer consumes the tracking flag and presents the reason.
