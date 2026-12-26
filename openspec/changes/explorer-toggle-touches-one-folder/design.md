## Context

One React effect, keyed on the sorted expanded paths, started a watch for each
of them and stopped all of them in its cleanup. Any toggle changed the key, so
it stopped and restarted every watch, and each restarted watch reads its
directory again to cover the gap it had just made. `expandedPaths` never lost a
deleted directory, so that read failed with `not_found` on every toggle. A
failed read opens the workspace banner and any successful one closes it, so
the banner opened and closed within one toggle.

## Goals / Non-Goals

**Goals:**

- A toggle costs one watch and at most the reads of the folder toggled.
- A deleted folder is a change to the tree, not a failure.

**Non-Goals:**

- How the workspace banner is laid out.
- The Folder tab's tree and its task-view watches.

## Decisions

1. **Reconcile watches against the directories on screen.** `directoryWatches.ts`
   holds one watch per directory and is told the wanted set; it opens and closes
   the difference. One effect owns its lifetime (client, project, root), another
   passes it the set. *Alternative:* keep one effect and diff inside it with
   refs. That mixes the two lifetimes the bug came from.
2. **Derive the set by walking the listings from the root.** A directory is on
   screen when it is expanded and every directory above it is expanded and still
   lists it. A deleted directory drops out when its parent is read, with nothing
   to prune, and one that comes back is still expanded. *Alternative:* delete
   from `expandedPaths` when a listing lacks an entry. That collapses folders a
   branch switch removes and restores.
3. **Answer `not_found` for a non-root directory by reading its parent.** The
   parent decides: it no longer lists the row, or it does and the row carries the
   note. If the parent is missing too this climbs, and the root reports as
   before, so a missing project is never hidden.
4. **Re-open a directory's watch when its parent's watch names it.** A watch is
   on the directory, not its name, so a directory replaced on disk leaves a dead
   one. Restarting everything on each toggle hid this; it now needs its own
   answer.

The server still authorizes every path (ADR-0011). The client decides only which
authorized directories it asks for.

## Risks / Trade-offs

- [A platform that reports a child directory's own changes through its parent
  re-opens that child's watch more than needed] → one stop, one start and one
  read, with nothing drawn.
- [A folder inside a collapsed one can be out of date] → it is read again when
  shown, and its old rows stay until then.

## Migration Plan

None: behaviour-only fix. Rollback is a revert.

## Open Questions

None.
