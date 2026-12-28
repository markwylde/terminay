## Context

`files()` in `docker/terminay-bot/bin/terminay-source` holds `watches: wd -> path`.
After each batch of events `establish()` walks the root and adds watches, but
skips any path already in `watches.values()`. An inotify watch belongs to an
inode, so after a rename the entry names a path its inode no longer has. Only
`IN_IGNORED` removes an entry, and a rename does not send it.

## Goals / Non-Goals

**Goals:** whatever stands at a watched path after a move or delete is watched;
the moved-away folder is no longer watched.

**Non-Goals:** polling; noticing a rename of a folder two or more levels above
the watched path, which the kernel reports to no watch the source holds;
following symbolic links (a symlinked root stays refused).

## Decisions

- Keep both `wd -> path` (as now) and `path -> wd`, one to one: a descriptor
  returned for a second path (a folder renamed inside the tree) moves to it.
  The configured path is normalised first, so its parent is the real parent.
- On `IN_MOVE_SELF`, close the inotify descriptor, open a new one and watch the
  tree afresh. Folders moved with their parent get no event of their own, and
  removing their watches one by one queues an event each, which overflows the
  queue on a large tree. The snapshot comparison covers the gap.
- On `IN_IGNORED` (which follows `IN_DELETE_SELF`), drop only that watch: a
  folder is empty before it can be deleted, and scanning for a subtree on each
  event of a large recursive delete would be quadratic.
- On `IN_DELETE` of a watched path, drop its watch: a file that is still open
  or hard-linked gets no event of its own. `IN_EXCL_UNLINK` keeps the parent
  watch from reporting writes to the unlinked file.
- Events for a descriptor that is no longer held are discarded. They are
  queued events from a folder that left the path; the snapshot comparison
  before each firing still reports the net difference.
- `establish()` calls `inotify_add_watch` for every path on every pass instead
  of skipping known paths. The kernel returns the existing descriptor for an
  already-watched inode, so this is idempotent. A different descriptor means
  the path has a new inode, and the old watch is removed.
  The watch limit counts paths not already watched.
- A path that vanishes between the walk and the add (`ENOENT`, `ENOTDIR`) is
  skipped. Its parent is watched first and reports the change, which runs
  `establish()` again. So is one made unreadable after the source started
  (`EACCES`), which the old bookkeeping never re-added. Other errors still fail
  the source.

- A move or delete of a watched folder, or a folder event, at, above or below
  the watched path starts the debounce even when the include and exclude
  patterns do not match the folder name; such a folder event never pushes
  back a debounce already running. The snapshot comparison decides what
  changed; the patterns filter that. With nothing left to report, the source
  sends no changes and no snapshot, only a changed waiting/watching status, so
  the server cannot fire on a difference the patterns leave out.
- `snapshot()` skips an entry that vanishes while it is being read, as a swap
  in progress would otherwise end the source.

Alternative considered: compare `st_ino` per watched path. It duplicates what
the returned descriptor already says and is racier.

The change stays inside the bot container's source worker and crosses no
security boundary: symbolic links are still refused and `IN_DONT_FOLLOW` stays.

## Risks / Trade-offs

- One `inotify_add_watch` per folder after each event batch. The pass already
  walks every folder, so the cost is of the same order.
- A running bot keeps the old worker until its container moves to the new bot
  image (ADR-0188), like any other worker change.
