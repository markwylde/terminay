## Context

Terminay Desktop has two recording writers. The server-owned recorder
(`packages/server-core/src/recordingService`) captures at the server PTY
boundary and already finalizes active recordings as `interrupted` in its
`shutdown()`, called from the composed server's shutdown. The desktop host also
owns its own recorder (`electron/recording/service.ts`, `TerminalRecordingService`)
that writes casts under the configured recording root; nothing finalizes it when
the app quits. Its `finalize()` flushes the decoder and ends the cast stream, but
the quit path never calls it, so the last buffered chunk is lost and the sidecar
stays `recording` until the next start's recovery rewrites it.

The graceful quit path is `runDesktopShutdown` (`electron/desktopShutdown.ts`),
driven from `app.on('before-quit')` through `createGracefulQuitHandler`. It
already orders: stop persisting MCP capabilities, optionally end every terminal,
stop the endpoint/exposure/authority, then close logs and diagnostics. It is the
only place with a defined ordering and an awaited completion before `app.quit()`.

This change crosses the Electron privileged boundary: recording bytes and
metadata are written by the main process, and the quit lifecycle is a main-process
concern. It does not touch the project/window or terminal-session boundaries, and
it changes no protocol or storage format.

## Goals / Non-Goals

**Goals:**
- A recording still being written when the host quits gracefully is finalized as
  `interrupted`, with its buffered events flushed to disk before the process
  exits.
- A terminal that exited cleanly during the same quit keeps its `completed`
  state.
- The finalization cannot hide or block the rest of shutdown.

**Non-Goals:**
- Changing the server-owned recorder's shutdown, which already finalizes.
- Removing or rewiring the desktop recorder. It is a second writer whose casts
  the Recordings timeline does not list, so this change only guarantees the tail
  of what it writes survives a quit; deciding whether it should exist at all is a
  separate, larger change (see Open Questions).
- Guaranteeing a flush on the abandoned-deadline path, where shutdown is already
  being abandoned; startup recovery still marks such a recording interrupted.

## Decisions

**Finalize in the graceful quit path, not in a process-exit hook.**
`runDesktopShutdown` already has the ordering guarantee and an awaited
completion before quit. A `process.on('exit')` hook cannot await an asynchronous
stream flush, and `before-quit` can fire more than once. Chosen over a hook for
correctness of ordering and flush.

**Add `shutdown()` to the desktop recorder, mirroring the server recorder.**
The server-core recorder already exposes `shutdown(): void` that finalizes every
active recording as `interrupted`. The desktop recorder gets the same operation,
so both writers use one vocabulary and one contract. It finalizes each active
session through the existing `finalize(sessionId, null, null, 'interrupted')`,
which already decodes the trailing bytes, writes the sidecar, and ends the
stream.

**Await each cast stream's close, guarded against an already-closed stream, and
keep finalizing after one failure.**
`finalize()` writes metadata synchronously but ends the stream asynchronously;
the buffered tail reaches disk only when the stream closes. `shutdown()` captures
each stream's close promise before finalizing and awaits them. It checks
`stream.closed` first and resolves immediately for a stream that already closed,
and it listens only for `close`, so an error that `markFailed` already handled
cannot reject the wait and a closed stream cannot hang it. Each `finalize` runs in
its own try/catch, so one recording that will not finalize cannot leave the rest
active; the first failure is rethrown once every close has been awaited.

**Run it after terminals and the other stops.**
`endAllTerminalSessions()` fires exit events that finalize ended terminals, and
`terminalAuthority.shutdown()` may also emit terminal events. Running the
recording shutdown after the `Promise.allSettled` stops means those events have
all fired, so only the recordings with no exit event at all are left for it.
Finalization is idempotent, so an order mistake cannot double-finalize.

**Map the terminal exit reason to the recording state, in both recorders.**
`terminal.shutdown()` kills each shell and emits an exit event with exit code
143 and reason `shutdown`; a terminal that cannot be reattached emits reason
`interrupted`. Both the server-owned recorder (wired in `composition.ts`) and the
desktop host's recorder (`main.ts`) finalized every exit as `completed`, so a
quit that ends terminals recorded them as if the shells had exited cleanly. A
shared `recordingLifecycleForExitReason` maps `shutdown` and `interrupted` to
`interrupted` and every other reason to `completed`, and both exit boundaries use
it. Chosen over handling only the desktop recorder so the visible server
recordings and the desktop recorder agree, and over changing `finalize`'s
default so the many explicit-stop callers keep `completed`.

**Attempt it like every other shutdown step.**
It is one more `attempt(...)` in `runDesktopShutdown`, so a failure is recorded
and the remaining stops and `closeLast` still run. The desktop recording service
is an optional service on the shutdown interface (`| null`), like `mcpHost` and
`remoteExposure`.

## Risks / Trade-offs

- [A slow or hung stream close delays quit] → the graceful path already has a
  15-second deadline (`GracefulQuitDeadlineError`) and `onDeadline` abandons
  shutdown; the recording step is bounded by the same deadline.
- [A terminal the quit ends could be recorded as a clean exit] → the exit reason
  is mapped, so `shutdown`/`interrupted` reasons finalize as `interrupted` and
  only a genuine exit stays `completed`.
- [The abandoned-deadline path still loses the tail] → accepted; it is an
  exceptional path, and startup recovery still marks the recording interrupted
  and preserves its valid events.
- [The sidecar can claim more bytes than reached disk if the deadline abandons
  shutdown mid-flush] → accepted; `finalize` writes the sidecar before the stream
  closes, and a kill mid-flush is the same exceptional path as above.
- [The change keeps a second, unlisted recording writer alive] → out of scope
  for this low-severity fix; the writer already exists and this change only stops
  it losing data. Removing it is raised under Open Questions.

## Migration Plan

No data migration. Existing recordings keep their format and state. Deployment is
a normal Desktop release; rollback is reverting the change, after which the old
behaviour (recovery marks the recording interrupted on next start) resumes.

## Open Questions

- The desktop recorder is a second writer whose casts the Recordings timeline
  does not list (the server-owned recorder serves the timeline). Removing it
  would eliminate the duplicate writes and the bug outright, but that is a larger
  change touching the e2e recordings suite and the input boundary. Recorded here
  for the owner; this change deliberately only finalizes the existing writer.
