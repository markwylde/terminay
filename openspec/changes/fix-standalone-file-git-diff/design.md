## Context

The file viewer's Diff view, Performant sparse save and its revision
precondition use three operations: `file.get-git-diff`,
`file.mutation-revision` and `file.save-sparse`. The client (`FileViewerClient`)
calls them on whichever server the window is connected to. Their handlers were
private methods of `ServerTerminalAuthority` in `electron/`, so only the
Desktop-embedded server answered them. `apps/terminay-server/src/cli.ts`
composes the same `@terminay/server-core` file adapters (session, content,
catalog, documentation, MDX runtime) but had no equivalent of these three, and
nothing tested that the two compositions register the same file surface.

Both hosts already hold what the handlers need:

- a map of project id to the project's `CanonicalProjectPathResolver`,
- a `FolderScopeResolver` that resolves a folder's root for one operation
  (ADR-0050),
- a `GitService` bound to every open project,
- the workspace state, which says which project a folder belongs to.

## Goals / Non-Goals

**Goals:**

- One implementation of the three operations, in server-core, registered by
  both server hosts.
- The standalone server serves Diff, the mutation revision and sparse saves.
- The panel reports a failed Git query as an error and can recover from it.

**Non-Goals:**

- Changing the diff wire format or the `GitService` diff itself.
- Changing what the Changes pane or `git.*` operations do.

## Decisions

### A server-core `ServerFileGitAdapter` owns the three operations

`packages/server-core/src/fileService/gitAdapter.ts` exposes
`ServerFileGitAdapter`, whose `operations()` returns `{ queries, commands }` in
the same shape as the other file adapters. Its options are the
project resolver map, the folder scope resolver, the `GitService` (`diff`,
`worktrees`), the sparse writer (the shared one unless a host overrides it),
and an optional diff diagnostic callback. Every host therefore registers all
three operations; none can drop `file.save-sparse` by leaving an option out. The scope logic that was
`ServerTerminalAuthority.fileRequestScope` moves with it unchanged: the named
project's root, or the folder's server-resolved root and its worktree id.

*Alternative:* copy the handlers into `cli.ts`. Rejected. Two copies of a
path-containment check drift apart, and drift is how this bug happened.

*Boundary:* authorization and project containment. Like the content adapter,
the diff and revision queries require read scope and the sparse save write
scope; a project claim limits the connection to that project, and without one
only admin scope reaches a project. Terminal path grants are refused before the
handler runs (ADR-0160), and again inside the adapter. The adapter resolves every path through the canonical
resolver of the project or folder the request names and refuses a path outside
it. A sparse save now carries `projectId`, and its client-named root must equal
that project's root or the named folder's server-resolved root. The embedded
authority used to accept any open project's root, which searched open projects
in breach of *Path validation against project scope*. An absolute diff path must
also be a regular file.

### The sparse writer moves to server-core

The bounded, revision-checked, atomic sparse writer in
`electron/fileViewer/fileBufferService.ts` is plain Node. It moves to
`packages/server-core/src/fileService/sparseSave.ts` as `saveSparseFile`.
`FileBufferService` keeps its home-relative path normalization and delegates to
it, so the Desktop behaviour and its existing tests stay unchanged. The
standalone server passes the shared writer to the adapter.

*Boundary:* the privileged filesystem write stays in the server process.
Electron's renderer still has no file channel.

### Diff availability is a pure function of the panel's Git state

`src/components/file-viewer/diffAvailability.ts` decides whether Diff is
selectable and why it is not. A failed query (`diffStatus === 'error'`) leaves
Diff selectable. The existing `DiffViewer` error banner then shows the real
message, and selecting Diff re-runs the query through the existing mode effect.
A file watch refresh or save also re-queries when the last query failed, not
only when Diff or Tasks is showing. A sparse save keeps its rule of never
building a diff outside Diff and Tasks, because its files are 100 MB or more.
The Diff view's error banner carries a Try again action, so a panel already in
Diff can retry without leaving it.

*Boundary:* none. This is client presentation state.

*Alternative:* keep Diff disabled and put the error in its tooltip. Rejected,
because a disabled tab cannot be clicked to retry.

## Risks / Trade-offs

- [The embedded authority's handlers move] → The existing
  `scripts/server-terminal-authority-folders.test.mjs` cases for
  `file.get-git-diff`, `file.mutation-revision` and `file.save-sparse` cover
  them and must pass unchanged.
- [A failed query now shows the Diff tab enabled for a file that may be
  untracked] → The Diff view states the error. The next successful query
  disables Diff again if the file really is untracked.
- [A sparse save from a client that does not send `projectId` is refused] →
  Each server ships its own client UI, so the client and server change
  together.

## Migration Plan

None. No persisted state or protocol shape changes. Rollback is a revert.

## Open Questions

None.
