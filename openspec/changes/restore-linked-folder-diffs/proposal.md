## Why

Changes lists modified files in a linked folder, but Diff shows no changes when the project opens a repository subfolder. The server interprets the linked folder's path relative to the project subfolder and adds that subfolder twice.

## What Changes

- Return the linked worktree's changes against its HEAD when a file diff names that folder.
- Cover the subfolder project case with a real Git repository and linked worktree.

## Capabilities

### Modified Capabilities

- `file-viewer` specifies diff results for linked folders of subfolder projects.

## Impact

The shared file Git adapter and Git service handle the path translation for standalone and embedded servers.
