## Context

`TerminayTerminalClient` (packages/client-core) owns terminal attachments for
one connection, and `client.ts` `sendRequest`/`sendPreparedRequest` give
commands no client-side deadline. Two waits on the re-attach path never end
when a reply is lost:

1. `terminal.ack` waits on its reply only. The server applies an
   acknowledgement as stream credit (`connection.ts`
   `applyTerminalDeliveryCommand`), so a lost acknowledgement reply also stops
   that terminal's stream.
2. `open()` serialises every attach/resume for one client+session key, and
   `openAttachment()` first awaits `detachMutable(prior)`. That awaits
   `flushAcknowledgement()` (the in-flight acknowledgement from 1), then
   `subscription.unsubscribe()` and `terminal.detach`. `mutable.detached` is
   memoised, so one hung step blocks every later open for that key.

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
- No acknowledgement or replaced-attachment cleanup can wait forever.
- Recovery and Retry on the same client complete after a lost acknowledgement,
  detach or unsubscribe reply.
- A stalled acknowledgement is visible as a retryable error.
- Content-free diagnostics record each bounded wait that expires, so field
  logs can confirm the lost-reply cause.

**Non-Goals:**
- Finding why a reply is lost in the field (network, frame loss, server stall).
- A lost reply to `terminal.attach|resume`, `events.subscribe` or the
  checkpoint fetch. Bounding those safely needs a generation fence so a late
  attach can never retire or overwrite a newer one, and a bound that scales
  with checkpoint size. A review of a first attempt found that a flat open
  deadline and a bounded wait on an in-flight open both did harm. That is a
  separate change.
- The shared terminal route (`SharedTerminalRouteBody`), a read-only text view
  that already discards acknowledgement errors.
- UI changes: the panel already shows an error with Retry when `ack()` rejects.

## Decisions

- **Timings are injectable.** A second constructor argument
  `TerminalClientTimings` overrides `acknowledgementDeadlineMs` (default 30 s)
  and `priorOperationWaitMs` (2 s). Tests pass small values. Alternative:
  module constants only. Rejected: tests would take seconds each.
- **Acknowledgements carry a suspension-aware deadline (ADR-0041).** The timer
  reads its own lateness when it fires: more than 1 s past due means the client
  was suspended, so it re-arms instead of failing, as many times as the client
  sleeps. On expiry it aborts the request and rejects the waiters regardless of
  whether the transport honours the abort; the panel's existing `ack().catch`
  fails that binding and shows Retry with a plain message. The deadline counts
  time queued behind other requests, such as a large upload on the same
  connection; 30 s is far beyond that on a working link. Alternative: route an
  acknowledgement timeout into automatic re-attach. Rejected for now: an
  explicit, visible state is what the silent-latch requirement asks for, and
  Retry now works.
- **A re-attach waits at most `priorOperationWaitMs` for the replaced
  attachment's cleanup, then proceeds.** The acknowledgement flush inside a
  detach is bounded the same way. Opens of one terminal stay strictly
  serialised: a re-attach never starts while an earlier attach is in flight,
  so a replaced attachment's one-use checkpoint fetch is never cut short. Late
  cleanup is made harmless: the attachment map entry is deleted only if it
  still holds that attachment.
- **Diagnostics** (`recordTerminalStreamDiagnostic`, ids and counts only):
  `acknowledgement_timed_out`, `prior_operation_abandoned`.

## Risks / Trade-offs

- [A slow but healthy server answers an acknowledgement after 30 s] → a
  retryable error it did not strictly need; Retry recovers it.
- [A replacement proceeds while the prior detach is still in flight] → the
  server already retires the replaced attachment on attach; a late detach for
  an unknown attachment is harmless, and the guarded delete keeps the client's
  map correct.
- [A lost attach reply] → still hangs that client's Retry; out of scope and
  recorded as a non-goal.
