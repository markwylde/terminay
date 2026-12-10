## Why

A user who saves a file that an agent or `git checkout` has just rewritten loses
that rewrite without warning: the save reports success and the external change is
gone (issue #1028). The server's `FileSession.save()` writes without checking
the disk, the only path that marks a session conflicted, `observeDiskChange()`,
has no production caller, and the client's save sends nothing that says which
disk state its draft was based on. A Text or HEX save opens its server session
at save time, so the server cannot tell what the user last saw unless the client
says so, and the client ignores a save the server refuses.

## What Changes

- A file session records the disk state it last read or wrote (size, mtime, and
  host identity where the host supplies one) when it opens, reloads, observes a
  change, and after each save.
- `files.save` accepts an optional `expectedDiskState` (`size`, `mtimeMs`): the
  disk state the client's draft is based on. Before writing, a save stats the
  file. It refuses with `save_precondition`, writes nothing, keeps the draft and
  marks the session conflicted when the fresh state differs from
  `expectedDiskState` (when given) or from the session's recorded state (when
  not). When the fresh state equals the client's `expectedDiskState`, the client
  has seen the current disk, so the save rebases onto it and writes.
- A save whose stat fails writes nothing, keeps the draft and fails without
  marking a conflict; a storage permission failure is still named as one.
- A draft applied while a save is in flight stays dirty after the save.
- The server's file-watch observations drive open file sessions: a watch event
  for an open file's path restats it, and a real change advances the disk
  revision (clean) or creates a conflict (dirty). The session's own save is not
  reported as an external change.
- The client sends the disk state its draft is based on with every full save
  (Text, HEX through the server gateway, and Document view). The server gateway
  turns a refused save into a conflict error, which shows the existing conflict
  banner. **Keep local edits** takes the current disk state as the draft's base,
  so the next save writes the draft unless the file changes again.
- Both server hosts connect file observations to the file adapter and supply a
  host file identity (device and inode) in their storage stat.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: adds "Save checks the disk it replaces", "File sessions record
  their disk state" and "Server watches
  drive open file sessions"; existing save and watch requirements are unchanged.

## Impact

- `packages/server-core/src/fileService/fileSession.ts`, `adapter.ts`, `types.ts`
  — disk check, `expectedDiskState`, post-save restat, watch routing.
- `packages/client-core/src/fileViewer.ts` — `saveSession` carries
  `expectedDiskState`.
- `src/services/fileViewer/serverFileGateway.ts` and
  `src/components/file-viewer/FilePanel.tsx` — send the base disk state, surface
  a refused save as a conflict, refresh the base on Keep local edits. These are
  small additions next to the code issues #1026/#1027 change; merges keep both.
- `apps/terminay-server/src/cli.ts`, `electron/serverTerminalAuthority.ts` —
  connect file observations to the file adapter; add identity to storage stat.
- Tests in `packages/server-core/test/` and a standalone server test in
  `apps/terminay-server/test/` (ADR-0192). No new UI state.
