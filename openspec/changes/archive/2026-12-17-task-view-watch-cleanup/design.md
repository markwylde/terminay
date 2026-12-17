## Context

In the Tasks view, `FolderPanel` scans the folder's Markdown tasks through the
server and gets back `taskWatchedDirectories`: the folder plus every directory a
task file lives in. A React effect keyed on those directories (and the view
mode, project, root, client, and refresh interval) starts one server-owned watch
per directory (`files.watch.start`), subscribes to its events (`files.watch`),
and appends a cleanup that unsubscribes and stops the watch to a shared
`cleanups` array only after the subscription resolves. An event or failure calls
`scheduleRefresh`, which bumps `taskScanRefreshNonce` behind a throttle; every
rescan sets a new directories array, so the effect re-runs after each one.

Observed defects:

1. **Late subscription.** When the effect is cleaned up (directories change,
   view leaves Tasks, tab unmounts) while `subscribeWatch` is in flight, its
   cleanup has already run, so the cleanup its async body pushes afterwards is
   never called: the watch and its subscription stay alive.
2. **Failed subscription.** `Promise.all(...).catch(scheduleRefresh)` schedules
   a rescan but never stops the watch `startWatch` created.
3. **Failure loop.** `lastRefreshAt` is local to one effect run and starts at 0,
   so the first `scheduleRefresh` of every run fires at once. A watch that keeps
   failing rescans, re-runs the effect, fails, and rescans again with no pause,
   leaking a watch each round. That is sampling, which ADR-0028 (Decisions 1 and
   4) forbids.
4. **Post-cleanup timer.** `scheduleRefresh` called after cleanup arms a timer
   the cleanup already failed to clear, so a late failure rescans a tab that
   left Tasks or closed.
5. **Root resource.** `toRelativePath` returns `.` for the project root; the
   file-observation client and server reject `.` and accept `''` for the root
   (the Explorer maps it with `getWatchResourcePath`). A task view at the
   project root therefore always fails its root watch, which drives defect 3.

The renderer holds no filesystem authority: it can only ask the server to start
and stop watches. The fix stays inside that renderer/server watch boundary and
does not cross the project or terminal-session boundary: every watch is still
started and stopped for the tab's own project.

## Goals / Non-Goals

**Goals:**

- Whatever starts a task-view watch also stops it (ADR-0028 Decision 6): a watch
  started by a superseded or cleaned-up attempt is stopped, and its
  subscription released, as soon as the in-flight call returns; a watch whose
  subscription fails is stopped.
- A watch that cannot be established gets one catch-up rescan, then degrades to
  on-demand refresh (ADR-0028 Decision 4).
- Watch the project root with the resource the contract accepts.
- Reproduce the races against the real `FolderPanel` and keep the tests.

**Non-Goals:**

- Changing the server watch contract or the `FileObservationClient` API.
- Keeping watches across rescans that report the same directories (the effect
  still restarts its watches on every rescan; that churn is pre-existing and is
  not a leak once each restart stops what it started).
- An `unavailable` event the server publishes before the client has
  subscribed is not delivered to that subscription, so such a directory gets no
  catch-up rescan. Recovering it needs a cursor read after subscribing; the
  Explorer has the same gap, and it is not a leak.
- Sharing one watch-lifecycle helper between the Explorer and the Folder tab:
  the two effects differ in fallback and per-directory refresh, and the fix is a
  few lines in each.

## Decisions

1. **Per-directory `try`/`catch`, mirroring #1067.** Hold `startWatch`'s handle
   in a `let` outside the `try`. After `startWatch` and again after
   `subscribeWatch`, if `disposed` is set, release what was started and return
   without registering a cleanup. In the `catch`, stop the started handle if
   there is one. *Alternative:* keep the outer `Promise.all(...).catch` and track
   handles in a set the cleanup drains — the outer catch cannot know which
   handle failed, and a second mechanism diverges from the Explorer's shape.
2. **One catch-up rescan per unavailable directory, held in a ref.** A
   `useRef<Set<string>>` records directories whose watch could not be
   established: the subscription failed, or the server reported the watch
   `unavailable` (the host watcher could not be armed). Either path schedules a
   rescan only when the attempt is not disposed and the directory is not
   already in the set, then adds it. The set is never cleared by a later
   successful subscription: every rescan restarts every watch, so clearing it
   there would let a watch that is reported unavailable right after it
   subscribes earn a rescan every round. Same rule as the Explorer's
   `unavailableWatchFallbacksRef`. *Alternative:* hoist `lastRefreshAt` into a
   ref so the throttle spans runs — that bounds the loop to one rescan per
   interval but is still sampling, which ADR-0028 forbids.
3. **`scheduleRefresh` does nothing once its run is disposed.** That closes the
   post-cleanup timer for every caller (events, resyncs, failures).
4. **Root as `''`.** Map the tab folder's relative path `.` to `''` when
   starting a watch, as `getWatchResourcePath` does for the Explorer. The scan
   itself keeps `.`, which `getFolderMarkdownTasks` accepts.
5. **Fire-and-forget stops swallow their rejection.** `stopWatch` rethrows
   anything but connection loss; a stop issued from cleanup or a superseded
   attempt has no caller to report to, so it gets `.catch(() => undefined)`, as
   the folder-size observer in the same file already does.
6. **Test the real `FolderPanel` in a browser harness**, as
   `scripts/folder-tab-expand-load.test.mjs` does, with a fake
   `fileObservationClient` that validates resources like the real client,
   records live watches and subscriptions, and can hold or refuse a start or a
   subscription per resource.

## Risks / Trade-offs

- [Stopping a watch whose subscribe just resolved while the directory is still
  watched] → It belonged to the superseded attempt; the new attempt starts its
  own, so the directory keeps exactly one.
- [A directory whose watch stays unavailable no longer refreshes by itself after
  its one catch-up] → Intended by ADR-0028: unobservable means on demand. The
  Refresh action still rescans, and an event from any other watched directory
  still rescans the whole view.
- [A directory whose watch was unavailable once and later recovers gets no
  second catch-up if it fails again] → Its live watch still drives rescans while
  it works; only the extra catch-up is withheld.
- [The unavailable set outlives a folder change in the same tab] → Its keys are
  absolute directory paths, so a different folder's directories are distinct; a
  stale entry only suppresses one catch-up rescan.

## Migration Plan

None: behaviour-only fix. Rollback is a revert.

## Open Questions

None.
