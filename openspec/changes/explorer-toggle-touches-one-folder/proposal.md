## Why

Expanding or collapsing a folder in the Files pane makes the tree flash and
jump, and sometimes the whole window shifts as "Explorer scope is no longer
available" appears above the workspace and goes again.

Every toggle closes and re-opens the watch of every expanded folder and lists
each of them again, drawing a "Loading…" line under each meanwhile. A folder
that was expanded and has since been deleted stays in that set, so each toggle
asks for it again. The server answers `not_found`, the workspace banner opens
and pushes everything down, and the next folder to list successfully closes it.

## What Changes

- Expanding or collapsing a folder starts or stops that folder's watch only. No
  other folder is watched again or listed again.
- Only folders on screen are watched. One inside a collapsed folder is watched,
  and read again, when it is next shown.
- A folder that already has rows keeps them while it is read again, with no
  loading line. A first load says nothing for 300ms (UI rule 40).
- A folder that has been deleted leaves the tree with no workspace failure. One
  its parent still lists says so in its own place in the tree. A missing root is
  still a workspace failure.
- A folder deleted and made again under the same name is watched afresh when its
  parent's watch names it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: adds that a toggle disturbs no other folder
  and that a deleted folder leaves the tree quietly; a folder still shown keeps
  the watch attempt it has when another folder is expanded.

## Impact

- `src/workspace/useFileExplorerController.ts`, with the watch lifecycle in the
  new `directoryWatches.ts` and the tree walks in the new
  `explorerDirectories.ts`.
- `src/workspace/FileExplorerTree.tsx`, `src/App.css`: the loading line.
- `src/shared/featureQueryAuthority.ts`: recognising a missing resource.
- No protocol, server or client-core change.
