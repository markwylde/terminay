## Why

On a standalone or Linux server, every file opens with the Diff view disabled,
even a tracked file that `git status` reports as modified. Hovering Diff says
"Nothing to compare: this file is not tracked by Git", which is false (issue
#1004).

The standalone server never registers `file.get-git-diff`. Only the
Desktop-embedded composition (`electron/serverTerminalAuthority.ts`) does, so
on a standalone server every diff request ends in `unknown operation
file.get-git-diff`. `file.mutation-revision` and `file.save-sparse` are missing
there too, so a Performant (large-file) sparse save also fails. The panel then
treats the failed query as "not tracked" and offers no way to recover.

## What Changes

- Move the file diff projection, mutation-revision query and sparse save
  command into one `@terminay/server-core` adapter that every server host
  registers. The standalone server and the Desktop-embedded authority both
  compose it instead of keeping their own copies.
- Move the bounded sparse-file writer from `electron/` into server-core so the
  standalone server can serve `file.save-sparse` as well.
- The shared operations check the connection's scope and project claim, as the
  other file adapters do. A sparse save names its project, and the server
  checks the client's root against that project's or folder's root instead of
  searching open projects for a match.
- In the file panel, a failed Git query keeps Diff selectable. The Diff view
  shows the real error with Try again, and the panel never calls a file "not
  tracked" because a query failed. Selecting Diff, Try again, or a later change
  to the file queries again.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: every server composition, not only the embedded Desktop one,
  registers the diff projection, mutation-revision query and sparse save
  command, under the connection's scope and project claim. A failed diff query
  is reported as an error with Try again, not as an untracked file.

## Impact

- `packages/server-core/src/fileService/gitAdapter.ts`, `sparseSave.ts`, and
  the `fileService` and package indexes: the shared adapter and writer.
- `packages/client-core/src/fileViewer.ts`: a sparse save carries its project id.
- `apps/terminay-server/src/cli.ts`: registers the shared operations.
- `electron/serverTerminalAuthority.ts`, `electron/fileViewer/fileBufferService.ts`:
  use the shared adapter and writer.
- `src/components/file-viewer/FilePanel.tsx`, `diffAvailability.ts`,
  `modes/DiffViewer.tsx`: Diff availability and Try again after an error.
- `package.json`: the new unit test joins `npm run smoke`.
- Tests: a standalone server test, a server-core adapter test, and a unit test
  for Diff availability.
