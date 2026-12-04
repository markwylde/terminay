## Context

`TerminalService` in `packages/server-core/src/terminalService/service.ts` has two creation paths:

- `createResolvedSession(launch)` — the production path. It checks `stopping`, the duplicate id and the session limit, then `await spawn(...)`, and only then puts the session in `sessionsById`.
- `createSession(options)` — an internal, test-only path. It puts the session in `sessionsById` before `await spawn(...)`, so it already holds its place, but if `shutdown()` ends the session while the spawn is in flight, the process lands on an ended session, is attached anyway, and is never killed.

`shutdown()` snapshots the running sessions in `sessionsById`, kills each `mutable.process`, and returns. A `createResolvedSession` spawn in flight is not in the map, so it is missed; when it lands the session is registered on a stopped service with a live PTY. With the detached session holder (ADR-0035) the PTY lives in another process, so it outlives the server too, until the holder's unattached limit ends it.

The same window lets concurrent `createResolvedSession` calls all pass `runningSessionCount() >= maxSessions` and `sessionsById.has(id)` before any of them registers.

Hosts call shutdown more than once. On quit with "end terminals", Desktop calls `terminal.shutdown()` (ending), then `sessionHolder.endAll()`, then `composition.shutdown()`, which calls `terminal.shutdown({ detach: true })`. The server runtime races its whole `stop()` against `shutdownTimeoutMs` (5 s by default), and the vault lock and service stops run after the terminal shutdown inside that budget.

The boundary this touches is the terminal-session boundary: the service is the only authority over which PTYs exist for a server, and shutdown is its promise that none are left behind.

## Goals / Non-Goals

**Goals:**
- No PTY spawned by the service outlives a shutdown, of either kind, whose creation was reported as failed.
- The session limit and session-id uniqueness hold for concurrent creates.
- Shutdown stays well inside the runtime's stop budget.

**Non-Goals:**
- Cancelling a spawn already handed to the PTY factory. `PtyFactory` has no cancellation seam; the process is ended once it lands.
- Changing what `shutdown({ detach: true })` does to terminals that are already running.
- `markInterrupted`/`interruptAll`: they mark sessions interrupted without stopping the service, so a later creation is legitimate.

## Decisions

### Reserve the place in a separate in-flight map, not in `sessionsById`

Each creation records its session id in a `spawning` map (id → promise that settles once the landed spawn has been handled) before it awaits the spawn, and removes it in a `finally`. The duplicate-id check in `createResolvedSession`, `createSession`, `adoptSession` and `restoreEndedSession` consults `sessionsById` and `spawning`; `nextSessionId` skips reserved ids. The limit counts running sessions plus reservations that are not already in `sessionsById` (the internal path registers first, so it is already counted).

*Alternative:* register the half-built session in `sessionsById` before spawning, as `createSession` does. Rejected: it makes a session without a process visible to `listSessions`, `requireSession`, write/resize/subscribe, and protocol snapshots, which would all have to handle a session with no PTY. The separate map keeps every visible session backed by a process.

### Kill a process that lands after shutdown began, in both shutdown kinds

Immediately after `await spawn(...)` the service checks `this.stopping`. If it is set, it does not register, report `terminalStarted`, or attach the process. In `createResolvedSession` it marks the attempt as landed-after-shutdown and goes through the existing rollback: kill and dispose the process, tell the lifecycle observer the terminal exited, release what was prepared for it. The rollback rejects with `service_shutdown` for that attempt, never `spawn_failed`, and does not log it as a spawn failure.

The internal `createSession` registers its session before spawning, so it also has to handle a session that was ended while its process was starting:

- **Closed mid-start, service still running:** the process is ended and the caller gets the already-ended handle, as before.
- **Shutdown began:** the process is ended and creation rejects with `service_shutdown`. This is true whether the process landed or the spawn failed.
- **Detaching shutdown:** that shutdown let the session go without finishing it, so the lifecycle observer and release listeners are told here.

This is the same for a detaching shutdown. The creation has already failed from the client's point of view; if the process were let go, the session holder would keep it and the next server would recover it into a project of its own (ADR-0071), showing a terminal that was reported as never opened. Killing in both kinds also means a detach after an ending shutdown cannot let such a process survive.

*Alternative:* let the process go under detach, matching how running sessions are treated. Rejected for the reason above.

### Only an ending shutdown waits, briefly, alongside ending running terminals

An ending `shutdown()` sets `stopping`, then ends the running sessions and, in parallel, waits for the reservations' promises, raced against a timer of `TerminalShutdownOptions.spawnWaitMs` (default 1000 ms). Running terminals are signalled at once rather than after the wait. A spawn that lands within the wait has been killed before `shutdown()` resolves, which matters when the host exits right after: with the session holder, a process that lands after the server exits would otherwise run until the holder's unattached limit. The timer is cleared when the wait ends.

A detaching shutdown does not wait: it stays synchronous in effect, and a process landing later is still killed by the landing check while the server is alive.

*Alternatives:* a 5 s wait (rejected: it uses up the runtime's whole default stop budget before the vault lock and service stops run); an unbounded wait (rejected: a stuck factory would hang quit).

## Risks / Trade-offs

- [Quit takes up to one second longer when a spawn is in flight] → Only when a spawn is in flight, and in parallel with ending running terminals.
- [A process that lands after the host process has exited is not killed by the service] → The wait covers the common case; the session holder still ends unattached sessions after its limit (ADR-0035 §4).
- [A reservation leaks if a code path between reserve and spawn throws] → The reservation is taken immediately before the `try` around the spawn and released in its `finally`.

## Migration Plan

None. The change is internal to `server-core`; no protocol, persisted state, or setting changes.

## Open Questions

None.
