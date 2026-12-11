## Why

On Terminay Desktop, asking for the size of a folder that is really a symlink
to `/` (or anywhere else outside the project) makes the server walk that whole
target tree, with no limit on how many entries it visits, and watching such a
link publishes the names of files changing outside the project to every
subscribed client (issue #1019). The project root is a security boundary for
remote access, MCP and agents, so a desktop project must never be observed past
it.

The embedded desktop host resolves an observation request with
`resolve(root, resource)` and then calls `stat`/`readdir`/`fs.watch` on the
result. Its only check is the protocol's lexical `..` rejection, so a symlink
anywhere in the requested path leaves the root, and its folder-size walk has no
cap. The standalone server already resolves the same requests through the
project's `CanonicalProjectPathResolver` and caps a size walk at 50,000
directories, but in its own private copy of the code, which is how the two
hosts drifted apart.

## What Changes

- Folder-size traversal for `files.folder-size` jobs moves into one
  `@terminay/server-core` helper that both hosts call. It resolves the target
  through the canonical resolver of the project or linked folder, never follows
  a symlink, sizes a file target as one file, and stops at the shared
  50,000-directory cap.
- The desktop host resolves every `files.watch.start` target through that same
  canonical resolver. A target outside the root is never watched. The watch
  start is answered and reported `unavailable`, as for any watch the host
  cannot start (the existing adapter contract).
- A refused desktop watch start is reported to the operator log with the
  resolver's failure code (`path_escape`, `path_missing`), not `internal`.
- The file-explorer spec states these rules for every server host.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: adds requirements that watch and folder-size
  targets resolve inside the project or linked-folder root, and that
  `files.folder-size` jobs are non-following and capped on every host.

## Impact

- New `packages/server-core/src/fileService/folderSize.ts`
  (`calculateFolderSize`, `resolveWatchTarget`, `resolveObservationTarget`,
  `MAX_FOLDER_SIZE_DIRECTORIES`), exported from `packages/server-core/src/index.ts`.
- `apps/terminay-server/src/cli.ts`: standalone folder size and watch call the
  helpers; its private cap constant goes.
- `electron/serverTerminalAuthority.ts`: `fileObservationHostForRoot` takes a
  resolver lookup; project and linked-folder observation are wired to
  resolvers. `fileProjectRoots` stays (tests and bookkeeping use it).
- `electron/serverFolders.ts` is unchanged: its `observationHost(root)` hook
  still receives the folder root; the authority builds the resolver from it.
- Tests: `scripts/server-terminal-authority-host-bookkeeping.test.mjs`,
  `scripts/server-terminal-authority-folders.test.mjs`,
  `packages/server-core/test/folder-size.test.mjs`, and
  `apps/terminay-server/test/standalone-observation-containment.test.mjs`.
- No protocol, client or UI change.
