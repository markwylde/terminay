## Why

A user who edits a file in the Text or HEX view and closes its tab, or its project, loses the edits without being asked. The file viewer's "dirty confirmation" on close is specified but does not exist (issue #1450).

## What Changes

- Closing a file tab that holds unsaved edits asks first: **Save**, **Discard** or **Cancel**, whichever way the tab is closed.
- Closing a project that holds unsaved edits asks the same once, for all of its files.
- A save that fails leaves the tab or project open.
- The shared confirmation can offer a second answer beside its verb.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: unsaved edits are confirmed before a close.
- `workspace-and-project-tabs`: project close protection covers unsaved file edits.
- `project-folders`: deleting a folder asks about unsaved files before closing them.
- `design-system`: a confirmation may offer a second, destructive answer.

## Impact

`packages/design-system` (dialogs), `src/App.tsx` (panel and project close), `src/components/file-viewer` (the panel's close registration), E2E tests.
