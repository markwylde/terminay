## Context

Two hosts implement `FileObservationHost` for the server's file-observation
adapter. The standalone server (`apps/terminay-server/src/cli.ts`) resolves a
target with the project's `CanonicalProjectPathResolver`, `lstat`s the canonical
path, skips symlinks during an iterative walk, and stops after
`MAX_STANDALONE_FOLDER_SIZE_ENTRIES` (50,000) directories. The embedded desktop
host (`fileObservationHostForRoot` in `electron/serverTerminalAuthority.ts`) is
handed only a root string, joins the request onto it with `path.resolve`, and
calls `stat`, `readdir` and `fs.watch` on the result. All three follow a
symlink, so `link -> /` leaves the root; its recursive walk has no cap and emits
progress per entry. The same host serves linked folders, whose root comes from
`ServerFolders`.

`ServerFileObservationAdapter.watch()` already answers a watch start whose host
`watch()` rejects, and publishes `unavailable` for it
(`file-observation-adapter.test.mjs`: "a watch the host cannot start is still
answered, and reported unavailable").

Boundaries crossed:
- Server filesystem service → project root (ADR-0011, ADR-0020): client
  resources never define authority; only canonical containment does.
- Server filesystem service → linked-folder root (ADR-0050): a folder request is
  contained in the folder's server-resolved root.
- Host composition → server-core (ADR-0192): file-operation logic lives once in
  server-core; hosts supply resolvers and storage.

## Goals / Non-Goals

**Goals:**
- Desktop watch and folder-size never touch a path outside the project or
  linked-folder root.
- One folder-size implementation, in server-core, for both hosts.
- Reproduce the escape against the real embedded authority and keep that test.

**Non-Goals:**
- Unifying the two hosts' watch event shapes (desktop publishes `renamed` and
  `relatedResource`; standalone publishes joined resources). Clients handle
  both; merging them is a separate change.
- Changing the adapter's watch contract to reject the command.
- Depth or byte caps beyond the directory cap; `files.size` (`FileCatalog.size`)
  keeps its own caps and truncation.

## Decisions

1. **One server-core helper owns folder-size and target resolution.**
   `fileService/folderSize.ts` exports `resolveObservationTarget` (`root()` for
   `''`, else `resolve()`), `resolveWatchTarget` (the contained directory to
   hand `fs.watch`, plus the file name for a file target),
   `calculateFolderSize`, and `MAX_FOLDER_SIZE_DIRECTORIES = 50_000`. Both
   hosts call them; each canonicalizes the root once per request.
   *Alternative:* fix the desktop copy and export only the constant — keeps two
   walks that already drifted once (ADR-0192 rejects this).
2. **The walk is iterative, non-following and cheap.** An explicit stack,
   abort checks between directories and entries, progress once per directory.
   A child the directory read reports as a symlink is skipped and a reported
   directory is pushed without a probe; only files are `lstat`ed, for their
   size, and an entry whose kind is not reported is `lstat`ed (ADR-0020 D4).
   Before listing a queued directory the walk realpaths it and lists it only
   if it still canonicalizes to itself inside the root, so a directory swapped
   for a symlink, or removed, mid-walk is skipped. The path separator is taken
   from the canonical root alone, so a backslash in a POSIX name is an ordinary
   character. The cap is checked only for a directory that will be listed, and
   must be a positive safe integer. *Alternative:* `lstat` every child, as the standalone copy does —
   doubles syscalls for directories and still misses a swap after the probe.
   The window between the re-check and the read remains; closing it needs
   `openat`/`O_NOFOLLOW`, which Node's directory APIs do not offer.
3. **The cap counts directories listed, as shipped.** Renamed
   `MAX_FOLDER_SIZE_DIRECTORIES` to say what it counts; it is a helper parameter
   so a test can use a small cap. *Alternative:* count every entry — a project
   with a large `node_modules` would start failing on the standalone server; a
   flat directory is already bounded by one directory read.
4. **The desktop host is handed a resolver, not a root.**
   `fileObservationHostForRoot` takes `resolverOf(projectId)`. Projects use the
   resolver registered in `fileSessionProjects`; linked folders build one from
   the folder root with `nodeFileCatalogStorage`, as `ServerFolders` does for
   catalog and content. *Alternative:* an inline realpath check in Electron —
   a third containment implementation.
5. **A watch arms only on a contained, current target.** `resolveWatchTarget`
   refuses a target that has become a symlink, refuses a watched directory
   outside the root (so a root replaced by a file never falls back to its
   parent), re-checks that the directory canonicalizes to itself, and checks
   the abort signal first and last. A failure rejects `watch()`, so the adapter
   reports `unavailable`.
   *Alternative:* reject the command — would change the shared adapter contract
   for both hosts and every client.
6. **Failures report the resolver's code.** On Desktop, `lost()` maps a
   `FileServiceError` code (`path_escape`, `path_missing`, …) and `ENOENT`, else
   `internal`, for every failure in watch start, including resolution and a
   synchronous `fs.watch` throw. Folder-size failures reach the client as a
   `failed` job. *Alternative:* keep
   `internal` — hides why an observation was refused.

## Risks / Trade-offs

- [A user relies on sizing a symlink to an outside folder] → That is the escape
  the issue reports; the Explorer already shows such links as inaccessible.
- [Very large in-project trees fail at 50,000 directories on Desktop] → The
  standalone server has shipped that bound; the job ends `failed` rather than
  running unbounded.
- [Resolver adds canonicalization per start] → One root and one target
  canonicalization per request, not per event or entry.

## Migration Plan

None: behaviour-only fix. Rollback is a revert.

## Open Questions

None.
