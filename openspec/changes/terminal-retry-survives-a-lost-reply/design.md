## Context

`TerminayTerminalClient` (packages/client-core) owns terminal attachments for
one connection. Several of its waits have no bound, and `client.ts`
`sendRequest`/`sendPreparedRequest` give commands no client-side deadline:

1. `terminal.ack` waits on a reply only. The server applies an acknowledgement
   as stream credit (`connection.ts` `applyTerminalDeliveryCommand`), so a lost
   acknowledgement reply also stops that terminal's stream.
2. `open()` serialises every attach/resume for one client+session key behind
   the previous open. `openAttachment()` first awaits `detachMutable(prior)`,
   which awaits `flushAcknowledgement()` (the in-flight acknowledgement), then
   `subscription.unsubscribe()` and `terminal.detach`. `mutable.detached` is
   memoised, so one hung step blocks every later open for that key.
3. The open's own `events.subscribe`, `terminal.attach|resume` and checkpoint
   fetch are unbounded. The panel gives only automatic recovery a 15 s
   deadline; Retry, rebind and unpark have none, and a panel-level deadline
   does not free the client's queue anyway.

So the panel's recovery and the user's Retry both call `resume()` on the same
client and hang behind (2). A reload builds a new client with an empty map and
works, which is what #879 reports. `terminal-retry-after-lost-reply.test.mjs`
reproduces this chain on unchanged code.

Boundary: all of this is client-core logic in the untrusted renderer. The
server keeps owning attachment lifetime; a new attach already retires the
server's prior attachment for the same client (`replacedAttachmentId`), so the
client need not have its detach answered before asking for a replacement. No
protocol or server change.

## Goals / Non-Goals

**Goals:**
- No acknowledgement, replaced-attachment cleanup, or open can wait forever.
- Recovery and Retry on the same client complete after any one lost reply.
- A stalled acknowledgement is visible as a retryable error.
- Content-free diagnostics record each bounded wait that expires, so field
  logs can confirm the lost-reply cause.

**Non-Goals:**
- Finding why a reply is lost in the field (network, frame loss, server stall).
- Deadlines for unrelated client-core commands.
- UI changes: the panel already shows an error with Retry when `ack()` or an
  attach rejects.

## Decisions

- **Deadlines live in `TerminayTerminalClient` and are injectable.** A second
  constructor argument `TerminalClientTimings` overrides
  `acknowledgementDeadlineMs` (default 15 s, matching the panel's recovery
  attempt deadline), `priorOperationWaitMs` (2 s) and `openDeadlineMs` (20 s).
  Tests pass small values. Alternative: module constants only. Rejected:
  tests would take seconds each.
- **Acknowledgement deadline uses an abort signal and is suspension-aware
  (ADR-0041).** The timer reads its own lateness when it fires: if it fired far
  later than armed (the client was suspended), it re-arms once instead of
  failing. On expiry it aborts the request, which rejects the waiters; the
  panel's existing `ack().catch` fails that binding and shows Retry. Measuring
  from send includes time queued for request admission; 15 s is far beyond a
  healthy queue. Alternative: route an acknowledgement timeout into automatic
  re-attach. Rejected for now: a missing reply says this connection's control
  path is unreliable, and an explicit, visible state is what the silent-latch
  requirement asks for; Retry now works.
- **A new open waits at most `priorOperationWaitMs` for an earlier open or
  detach of the same key, then proceeds.** The flush inside a detach is bounded
  the same way. Late cleanup is made harmless: the attachment map entry is
  deleted only if it still holds that attachment, so a replaced attachment's
  late detach never removes the replacement.
- **Each open is bounded by `openDeadlineMs`.** On expiry the caller gets a
  rejection (the panel shows its retryable error) and an attachment that the
  late open eventually produces is detached rather than leaked.
- **Diagnostics** (`recordTerminalStreamDiagnostic`, ids and counts only):
  `acknowledgement_timed_out`, `prior_operation_abandoned`, `open_timed_out`.

## Risks / Trade-offs

- [A slow but healthy server answers after 15 s] → a retryable error it did not
  strictly need; Retry recovers it.
- [A replacement proceeds while the prior detach is still in flight] → the
  server already retires the replaced attachment on attach; a late detach for
  an unknown attachment is harmless, and the guarded delete keeps the client's
  map correct.
- [A late open result after its deadline] → detached on arrival.
