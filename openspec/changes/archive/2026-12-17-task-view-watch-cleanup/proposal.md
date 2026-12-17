## Why

A Folder tab showing Tasks can leave a watch running on the Terminay Server that
keeps publishing events nobody reads until the client disconnects (issue #1245).
It happens when the task scan's watched directories change, the view leaves
Tasks, or the tab closes while a directory's watch is still being subscribed,
and whenever a watch's subscription fails. The server pays for the watch and its
stray events for the rest of the session. A watch that cannot be established
also makes the tab rescan its tasks back to back, without a pause, for as long
as the Tasks view is open: polling that ADR-0028 forbids.

The Folder tab's task-view watch effect starts one server-owned watch per
directory the task scan found Markdown in. It checks whether its run was
superseded after `startWatch` but not after `subscribeWatch`, so a watch whose
subscription is still in flight when the effect is cleaned up is registered in
an already-drained cleanup list and never stopped; and its failure path
schedules a rescan without stopping the watch `startWatch` created. Every rescan
re-runs the effect and resets its throttle, so a failing watch rescans at once,
fails again, and loops. The tab's own folder is always one of those
directories, and when it is the project root the effect asks for the resource
`.`, which the file-observation client and server reject (the root is `''`), so
a task view at the project root never gets its root watch and always takes the
failure path. This is the same race #1067 fixed for the Explorer's
expanded-folder watches, in a separate effect with a separate trigger.

## What Changes

- When the task-view watch attempt for a directory is superseded or cleaned up
  before the watch's subscription returns, the Folder tab unsubscribes and stops
  that watch at once, so each watched directory has exactly one watch and none
  outlive the Tasks view or the tab.
- When subscribing to a watch that was started fails, the Folder tab stops that
  watch.
- A directory whose watch cannot be established gets at most one catch-up
  rescan for the life of the tab, not a rescan on every round; after that its
  changes are picked up when the person refreshes, as ADR-0028 requires. A
  failure that arrives after the attempt was superseded schedules nothing.
- The tab's folder, when it is the project root, is watched as `''`, the root
  resource the file-observation contract accepts.
- Stopping a watch never surfaces an unhandled rejection.
- A browser-harness test renders the real `FolderPanel` and asserts the server
  has no watch it should not after each race, and that a failing watch does not
  loop.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: adds a requirement that a superseded or
  failed task-view watch attempt leaves no watch running and does not poll.

## Impact

- `src/components/folder-viewer/FolderPanel.tsx`: the task-view watch effect and
  its root resource.
- New `scripts/folder-task-watch-cleanup.test.mjs`, registered in the
  `test:scripts:browser` script in `package.json`.
- `openspec/specs/file-explorer-and-folder-tabs/spec.md`: gains the new
  requirement.
- No protocol, server, client-core, or UI change.
