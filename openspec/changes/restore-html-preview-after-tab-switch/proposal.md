## Why

An open HTML preview can return as a blank white pane after the user switches to a terminal tab. Toggling Text and Preview restores the document. The Docker regression test reproduces the blank pane after switching within the preview's worktree, with the file unchanged. Returning directly from another worktree succeeded in the same test.

## What Changes

- Restore the HTML page when its open preview tab comes back into view after switching to another tab in the same worktree or a tab in another worktree.
- Use the current built document and the existing sandbox when a detached preview frame is recreated.

## Capabilities

### Modified Capabilities

- `file-viewer` gains a return-to-preview scenario under its existing sandboxed HTML rendering requirement.

## Impact

The change affects the shared HTML preview frame in Terminay Desktop and browser clients. Docker E2E covers a read-only file like the one shown in issue #1926 and an editable page with an unsaved draft in the browser.
