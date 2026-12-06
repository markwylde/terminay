## Why

The File Viewer's Diff panel refreshes its diff whenever the file changes on
disk, the Diff or Tasks view opens, or a save finishes. Those refreshes
overlap, and the panel has no ordering: it applies whichever response arrives
last. After two quick changes a slower earlier response can land after a faster
later one, so the panel shows the older diff. The person then reads a diff that
does not match the file in front of them.

## What Changes

- The Diff panel delivers a refresh's result only when that refresh is the
  newest one started. A response for a superseded refresh is dropped.
- A superseded refresh's failure is dropped too, so a slow error cannot replace
  a newer successful diff.
- The newest refresh still updates the diff, its status, and the repository
  information exactly as before; nothing else about Diff mode changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: the Diff panel keeps the newest refresh's result when
  refreshes for one file overlap.

## Impact

- `src/components/file-viewer/FilePanel.tsx` (`refreshDiff`).
- `src/components/file-viewer/latestRequestRunner.ts` (new, framework-free).
- `scripts/file-viewer-diff-sequencing.test.mjs` (new), run by `npm run smoke`.
