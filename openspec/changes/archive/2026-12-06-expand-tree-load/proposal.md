## Why

A Folder tab's tree can show a directory's children that were read for a tree
the user has already replaced, and collapsing and re-expanding a folder can
throw away the children that were already on screen. Both are visible
correctness faults: after a refresh mid-expand the tree shows stale children,
and re-expanding resets a folder the user was working in.

## What Changes

- A directory-expand listing is applied only while it still belongs to the
  tree load that requested it; a refresh that replaces the tree causes an
  in-flight expansion to be dropped rather than merged.
- Re-expanding a folder that already has loaded children keeps those children
  instead of replacing them with the new listing.
- A browser-harness test covers both orderings, and the change is recorded in
  the `file-explorer-and-folder-tabs` capability.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: Folder tab tree loading gains a requirement
  that directory-expand results belong to the current tree load and that
  re-expanding a loaded folder does not reset its children.

## Impact

- `src/components/folder-viewer/FolderPanel.tsx` — the expand handler checks
  the tree-load request id before merging and leaves loaded children alone.
- `scripts/folder-tab-expand-load.test.mjs` — a browser-harness test for both
  orderings.
- No protocol, server, or persistence change; the tree is renderer-local.
