# ADR-0210: A recording's cast is flushed to disk when it ends, not per event

Status: accepted
Date: 2026-12-16
Supersedes: none

## Context

A terminal recording appends one asciicast event per PTY callback, on the
server's event loop. Each append reopened the cast, wrote, `fsync`ed and
closed it, and rewrote the metadata sidecar durably, which flushed twice more.
Terminay Desktop's recorder rewrote its sidecar durably per event too. Under a
noisy build that is hundreds of disk waits a second, and every terminal and
client on the server stalls behind them (#1048). ADR-0044 forbids
per-output-event work that is not proportional to the event, and ADR-0088
already says writers that save on every output event have to batch.

## Decision

1. An active recording keeps one append descriptor open. Each event is one
   complete write to it with no flush. The descriptor is flushed and closed
   when the recording is finalized and at shutdown, and closed when a write
   fails, so a finalized recording is on stable storage.
2. An active recording's metadata sidecar is rewritten behind the shared ramp
   (ADR-0028 decision 5), still with the durable-replace primitive. Where the
   cast is held open by the recorder, the same ramp run flushes it. Finalize
   and failure write the sidecar at once and end the ramp.
3. While a recording runs, the recorder's in-memory metadata, not the sidecar,
   is what reads of that recording report. The first captured input is
   written to the sidecar at once.
4. Restart recovery takes an interrupted recording's event count, size, last
   dimensions and input flag from its cast, because the sidecar may trail.

Alternatives rejected:

- Keeping a flush per event and only dropping the reopen. The flush is the
  disk wait.
- Writing the cast asynchronously. Write failure would arrive after the state
  that claims the bytes, and ordering across events would need a queue; a
  buffered write costs microseconds.
- Writing the ramped sidecar asynchronously. A late replace could land over
  the final sidecar written at finalize.
- A fixed periodic flush timer. ADR-0028 forbids it; the ramp runs only when
  events arrive.

## Consequences

- A process crash loses no recorded event: written bytes are already in the
  kernel.
- An OS crash or power loss can lose events written since the last flush, at
  most one ramp interval's worth on the server. Restart recovery still marks
  the recording interrupted, takes its counts from the cast and keeps every
  complete event.
- Anything new on the recording write path keeps to one buffered write per
  event; a flush, reopen or durable replace per event is a regression.
