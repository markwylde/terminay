## Context

`FolderReconciler` (`packages/server-core/src/folderReconciler.ts`) keeps one linked folder per worktree. A pass makes three awaits: it reads the Git service's listing, resolves the project's canonical root, and asks `creatorOf` about new worktrees. Other code runs between them.

When Terminay renames or moves a worktree, the Git adapter's `onWorktreeMove` hook (`electron/serverFolders.ts`, the only external caller) does three things. It calls `suspend(projectId)` before the Git operation. Then it calls `relink()` to point the folder at the new path, but only if the move succeeded. Last, it calls the resume function. `suspend()` only increments a counter that stops new passes from starting. A pass already past `await worktrees()` keeps its listing from before the move. When that pass resumes, the relinked path is missing from the listing, so the folder is treated as gone. Moves made outside Terminay are rescued by following the branch, but a detached-HEAD worktree has no branch to follow. Its panels go to General, the folder is deleted, and a folder is created for the old path.

The bug is reproduced on unchanged code by `a pass already reading the listing when Terminay moves a worktree does not act on that stale listing` in `packages/server-core/test/folder-reconciler.test.mjs`.

## Goals / Non-Goals

**Goals:**
- No pass changes a folder, or records `known`/`branches`, from a listing read before a Terminay worktree operation began.
- A pass that is set aside always runs again once no operation is in flight, so no worktree change is lost.
- A pass that `release()` interrupts stops and does not run again, and writes none of the state `release()` cleared.
- `suspend()` and `relink()` stay synchronous for their caller.

**Non-Goals:**
- Changing how moves made outside Terminay are detected.
- Changing the Git service's listing or watch. ADR-0028 rules out a new timer or watcher.

## Decisions

**1. Each pass holds a token, and is set aside once the token is invalidated.** At its start, a pass stores a fresh object as the project's current token. The public `suspend()` and `relink()` delete the token. `release()` replaces it with a shared `RELEASED` marker if a pass is running, and deletes it otherwise. After each await (listing, canonical root, creator lookup), the pass checks whether the project is suspended or its token is no longer current. If either holds, it stops before writing anything more.

Object identity cannot repeat, so a suspend followed by a release can never restore a token the pass still recognises (no ABA problem). A counter that `release()` resets could repeat.

The pass's own branch-following relink goes through a private method that leaves the token alone. Otherwise the pass would invalidate itself.

Alternative considered: check only `suspended.has(projectId)`. That misses a whole suspend/relink/resume that fits inside one await, which is exactly the reproduction case.

**2. A pass set aside by an operation always runs again; one set aside by release never does.** When a pass stops and the token is not `RELEASED`, it adds the project to `again`. There are two cases:
- The operation is still in flight. The loop exits because the project is suspended, and the resume function sees `again` and starts a pass.
- The operation has already ended. The loop's `while` sees `again` and runs the next pass itself.

When the token is `RELEASED`, the pass stops without marking `again`. `release()` already cleared `again`, so the loop ends.

**3. Close the lost-rerun window.** Today `running` is cleared in a `.finally` attached outside `loop()`. That runs a microtask after the loop's final `while` check. A `reconcile()` landing in between, such as from `resume()`, adds to `again` and returns the finishing promise, and that `again` is never read. The fix is to clear `running` inside `loop()`, in a `finally` that runs synchronously right after the last check. `RELEASED` markers are cleaned up there too.

**4. Where the checks go.** The checks sit right after `await worktrees()`, which is before `known` is written, and right after `await canonicalRoot()`, which is before any folder command or `branches` write. One more check follows each `await creatorOf()`. A pass stopped at a creator lookup has already removed or relinked folders and written `branches`. Those writes were made from a listing that was still current when they were made, because the check before them passed. The rerun then reconciles from the latest state. A first pass that is set aside leaves `settled` unset. That is correct: the rerun is the first pass to finish.

**5. A creator found before the pass is set aside is kept.** Asking `creatorOf` answers only once: a remembered command is used up, and a matching process may already have exited. So a pass set aside right after that lookup stores the answer, keyed by project and worktree link, and the pass that runs next uses it instead of asking again. The stored answers are dropped when a pass finishes or the project is released.

**6. A failed read during an operation is set aside as well.** If the listing or root read rejects, the pass applies the same check before passing on the error. A read that failed because the operation was under way therefore still gets its rerun.

Alternative considered: make `suspend()` wait for the running pass, as the issue suggests. That would make the synchronous `onWorktreeMove` hook asynchronous, and a rename would then wait for a pass that itself waits on Git. The pass's listing would be out of date anyway once the move finishes. Setting the pass aside costs less and keeps the hook synchronous.

No security or architectural boundary is crossed. The change stays inside the server-core reconciler, and the project/window boundary is untouched.

## Risks / Trade-offs

- [A long run of overlapping operations keeps setting passes aside] → Each set-aside pass leaves exactly one pending rerun (`again` is a set). The rerun goes ahead as soon as no operation is in flight, and operations are short and started by the user.
- [A move fails and nothing is relinked] → `resume()` still triggers the rerun, which reads the real listing and leaves the folder linked to its original path.
- [`relink()` is public] → It now invalidates any running pass itself. Correctness therefore does not depend on callers wrapping it in `suspend()`.
- [A project released and bound again while a move is in flight loses its suspension] → This problem predates the change and is left as it is: `release()` already cleared `suspended`. It is out of scope here and noted for a follow-up.
