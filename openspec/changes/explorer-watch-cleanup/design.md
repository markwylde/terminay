## Context

The Explorer keeps one server-owned watch per expanded folder. A React effect
keyed on the sorted expanded paths starts a watch (`files.watch.start`),
subscribes to its events (`files.watch`), and returns a cleanup that
unsubscribes and stops the watch. When the effect re-runs, React runs the
previous cleanup (setting `disposed`) and then the new effect. Each folder's
start and subscribe run concurrently under `Promise.all`, and its cleanup is
appended to a shared `cleanups` array only after the subscription resolves.

The effect re-runs whenever the expanded set changes, but also when its other
dependencies change (`loadDirectory`, `scheduleDirectoryRefresh`, and the
project's id, root, or open state), so a folder can be superseded by a re-run
while it is still expanded. In every case the superseded run's cleanup has
already run by the time the in-flight subscribe returns, and its cleanup is
pushed into the already-drained `cleanups` array.

Two races leak a watch:

1. The effect re-runs while `subscribeWatch` is in flight. The superseded run's
   cleanup already ran, so the cleanup its async body then pushes is never
   called. The watch and its subscription stay alive. Expanding folder A and
   then B before A's subscription returns leaves A with two watches: the leaked
   one and the new run's.
2. `subscribeWatch` rejects after `startWatch` succeeded. The `catch` schedules
   a fallback refresh but never stops the watch `startWatch` created.

The renderer holds no filesystem authority: it can only ask the server to stop a
watch, so a leaked handle is a server-side watch the server keeps running and
publishing for (ADR-0059: each layer's work is proportional to the change;
ADR-0022: the Explorer watches rather than polls).

## Goals / Non-Goals

**Goals:**

- A watch started by a superseded effect run is stopped, and its subscription
  released, as soon as the in-flight subscribe returns, so each expanded folder
  has exactly one watch.
- A watch whose subscription fails is stopped.
- Reproduce both races against the real hook and keep the tests.

**Non-Goals:**

- Changing the server-side watch contract or the `FileObservationClient` API.
- Changing when watches are started (the effect's dependencies).
- The same race in the folder-tab task-view watch effect
  (`src/components/folder-viewer/FolderPanel.tsx`), which watches task
  directories rather than expanded folders. It is the same class of bug and is
  recorded as follow-up issue #1245, not fixed by this change.

## Decisions

1. **Re-check `disposed` after `subscribeWatch` and release both.** If the effect
   was cleaned up while the subscription was being made, unsubscribe and stop
   the watch at once and return without registering a cleanup. This holds
   whether the folder is still expanded (a superseded run) or not.
   *Alternative:* register the cleanup anyway and have the effect cleanup drain a
   live registry — the list is already drained, so that needs a second
   mechanism; the direct check is smaller and matches the existing `disposed`
   check after `startWatch`. That earlier check (a watch started but no longer
   wanted) predates this change and is now covered by a test as well.
2. **Keep the effect's single `try`/`catch` and stop the started handle in it.**
   `startWatch`'s handle is held in a `let` declared outside the `try`; the
   `catch` first schedules the existing fallback refresh and then stops the
   handle when it was started. Every stop is fire-and-forget (`void`, as the
   registered cleanup already does), so a stop that fails cannot re-enter the
   `catch` or skip the fallback, and a stop in the superseded path cannot fall
   into the `catch` because that path returns inside the `try`. Keeping one
   `try` also keeps the shape the architecture guard tests assert: the `catch`
   falls back to a refresh rather than surfacing a global error.
   *Alternative:* swallow `startWatch`'s failure with `.catch(() => undefined)`
   and wrap only the subscribe — it works, but it moves the fallback out of the
   `catch` and breaks the source-shape guard that pins this failure path.
3. **Test the real hook in a browser harness.**
   `scripts/file-explorer-unrelated-change.test.mjs` and
   `scripts/folder-tab-expand-load.test.mjs` already render the real hook with
   fake clients under Playwright and esbuild. The new test does the same: it
   holds one subscription open (and makes another reject) and asserts the server
   has exactly one live watch per expanded folder, none for a collapsed or
   failed folder, and none after the explorer unmounts.
   *Alternative:* extract the per-folder body into a unit-testable helper — the
   harness drives the real effect, so extraction buys no coverage and widens the
   diff.

## Risks / Trade-offs

- [Stopping a watch whose subscribe just resolved while the folder is still
  expanded] → That watch belonged to the superseded run; the new run starts its
  own watch for the folder, so the folder keeps exactly one.
- [The fallback refresh is scheduled even when the stop fails] → Unchanged
  intent: the folder still needs a refresh when its watch could not be
  established, and the stop is fire-and-forget so it cannot skip the fallback.
- [A stop that throws becomes an unhandled rejection] → It is the same
  fire-and-forget `void fileObservationClient.stopWatch(...)` the registered
  cleanup already uses; `stopWatch` swallows connection loss.

## Migration Plan

None: behaviour-only fix. Rollback is a revert.

## Open Questions

None.
