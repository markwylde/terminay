## Context

`TerminalService.finish()` records a session's exit and delivers it, but keeps the session in `sessionsById`, along with its replay ring (up to `maxReplayBytes`, 1 MiB by default). Keeping it is intended: a panel left open on an ended terminal resubscribes and gets the retained output followed by the exit, and `restoreEndedSession` registers ended terminals after a restart for the same reason. The problem is that nothing ever removes them. `sessionsById` shrinks only when a spawn fails, and it is cleared only on detach. The limit check in `createSession`, `createResolvedSession` and `adoptSession` is `sessionsById.size >= maxSessions`, so it counts ended sessions.

Every create path also registers the terminal with `TerminalActivityService` through `prepareTerminalSession`. That service never deletes a terminal, and it refuses with `session_limit` once it holds `maxSessions` (4096 by default). `AgentStatusService` already forgets a terminal when it exits.

A terminal panel's lifetime is recorded in the workspace. `panel.close`, closing a project, and the restart discard all remove the terminal's `terminalSessions` record, and the store's commit record lists it under `removed.terminalSessions`. Moving a panel between projects keeps the record. Composition already subscribes to removals to end held sessions (`releaseClosedHeldSessions`), but only when there is a session holder. A running terminal without a record gets a new panel and record from `bindLiveTerminalPanels` after a grace period.

The protocol layer (`terminalOperations`) keeps per-identity attachments, presentation leases, input sources and path grants until clients detach, or until `retireIdentity` runs, as it does on a re-home. Desktop's `ServerTerminalAuthority` keeps `sessions` (host metadata) and `buffers` (bounded recent output) per session and never clears either for an ended session. It also pre-creates a buffer for a requested id before creation, and leaves it behind if creation fails.

This crosses the terminal-session boundary. A released session can no longer be subscribed to, read, or written, under any authorization. Nothing that is running, or that has a panel, is released, except under the ended-terminal bound.

## Goals / Non-Goals

**Goals:**
- After any number of terminals have opened and ended, a new one opens as long as fewer than the limit are running.
- An ended terminal whose panel is closed holds nothing in the terminal service, the activity service, the protocol layer, or the Desktop authority.
- Memory held for ended terminals stays bounded even when nothing closes them.

**Non-Goals:**
- Changing what an open panel on an ended terminal shows.
- Changing how running terminals end when a panel closes; that remains `closeTerminalSessions` → `kill`.
- The activity reducer's fence of exited ids, which holds only id strings.

## Decisions

1. **The limits count running terminals only.** `TerminalService` counts entries whose status is `running`, walking at most `maxSessions` running plus `maxSessions` ended entries, so each create stays O(limit). `TerminalActivityService.register` likewise counts only terminals that have not exited. Alternative: keep a counter. Rejected, because every status change would have to keep it in step, and the walk is bounded and cheap.
2. **`TerminalService.releaseSession(sessionId)` releases ended sessions only.** It returns `false` for a running or unknown session and does nothing to it. For an ended session it closes any remaining subscriptions with `service_shutdown`, as `rehomeSession` does, deletes the entry, calls each `onRelease` listener with the identity, and returns `true`. A push subscription has already received the exit. A pull subscription that has not drained its queue loses it; no production caller relies on draining after exit. Alternative: mark running sessions to be removed on exit inside the service. Rejected, because the service cannot see whether the terminal has a panel again by then.
3. **Composition decides when a terminal is let go.** When there is a workspace, composition subscribes to `removed.terminalSessions`, with or without a session holder; the held-session end keeps its own subscription. For each removed id:
   - If the session has ended, it is released at once.
   - If it is running, its id is remembered. When its exit event arrives, composition waits one macrotask so exit listeners such as the automation executor's output-tail capture can still read it. It then releases the session only if the workspace still has no record for it. A terminal that `bindLiveTerminalPanels` gave a panel again is kept.
4. **Composition retires everything that belongs to a released terminal.** An `onRelease` listener calls `terminalOperations.retireIdentity(identity)` and `activity.releaseSession(identity)`. The same path runs for releases caused by the bound, and for a session whose spawn failed, which `TerminalService` also reports through `onRelease` because its lifecycle observers had already registered it. `TerminalActivityService.releaseSession` deletes the terminal's state and lifts the reducer's fence on the id: nothing more can arrive for a released terminal, so the fence would only grow.
5. **The service keeps at most `maxSessions` ended sessions.** After `finish()`, if more than `maxSessions` ended or interrupted sessions remain, the one with the oldest exit is released, through `releaseSession`. `restoreEndedSession` is not bounded, because the terminals it restores at startup each have a workspace record and are released when their panels close. With decision 1, the service holds at most `2 × maxSessions` sessions at run time. Alternative: no bound, relying only on panel close. Rejected, because a terminal that ends during the live-panel grace has no record, and a server without a workspace never releases anything.
6. **Desktop drops its maps through `onRelease`.** `ServerTerminalAuthority` subscribes next to its `onEvent` subscription and deletes `sessions` and `buffers` for the released id, then unsubscribes at shutdown. Output cannot arrive after release, because `finish()` unsubscribes from the PTY before any release. The authority pre-creates a buffer for a requested id only when no session holds that id, and deletes it again when creating the terminal throws. Alternative: have the authority watch the workspace itself. Rejected, because it would duplicate composition's decision.

## Risks / Trade-offs

- [More than `maxSessions` ended terminals left open] → The oldest are let go while their panels are open. Reopening such a panel finds no session. The renderer already treats `session_not_found` as an ended terminal (`src/components/terminalExitInteraction.ts`), but it shows no exit code or scrollback. This is a new state, and it takes 256 ended terminals still open to reach it. It is the price of bounded memory.
- [A client still holds a subscription to a terminal being let go] → The subscription closes with `service_shutdown` after the exit has been delivered, the same as on a re-home.
- [Detach at shutdown] → `detachAll` clears the service without calling `onRelease`. That is harmless, because the Desktop authority and composition stop at the same time.

## Migration Plan

None. No persisted state or protocol changes.

## Open Questions

None.
