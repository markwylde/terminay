## Context

`TerminalService.resize` (`packages/server-core/src/terminalService/service.ts`)
suppresses a resize when the requested columns and rows equal `mutable.dimensions`,
and it updates `mutable.dimensions` only **after** `await mutable.process.resize(next)`
returns. `PtyProcess.resize` may return a promise, so while one resize is in
flight, `mutable.dimensions` still holds the previous size.

A client that resizes 80×24 → 100×30 and then, before the first completes,
resizes back to 80×24 hits the suppression test with `next` equal to the stale
`mutable.dimensions`, so the second request is dropped as a no-op. The PTY
settles at 100×30 while the client believes it is 80×24.

`mutable.dimensions` is also what snapshots report and what
`TerminalInputSourceAdapter.resize` reads and `protocol.publishDimensions`
publishes to every attachment, and it is the size
`observePresentationResize` hands the presentation checkpoint. Any fix must
keep all four consistent with the size the PTY actually holds.

Both adapters shipped today (`nodePty.ts`, `sessionHolder/client.ts`) apply a
resize synchronously, so the window is narrow; the defect is in the contract and
the consumers of it. The contract is that `process.resize(next)` resolves once
the PTY has taken the size, so resizes settle in the order they are applied.

The boundary this touches is the terminal-session boundary inside Terminay
Server: the service is the sole authority over a session's PTY size and over the
canonical dimensions it reports. No new authority is granted and no data crosses
a client, project, or window boundary.

## Goals / Non-Goals

**Goals:**
- A resize whose size differs from the latest requested size always reaches the PTY, even while an earlier resize is in flight.
- The canonical dimensions and the presentation checkpoint reflect the size the PTY last applied, and never point at a size the PTY did not take.
- A resize that repeats the latest requested size is still suppressed.
- A rejected resize leaves a later request for the size the PTY actually holds deliverable.

**Non-Goals:**
- Serialising resizes or changing what the PTY adapter does. The service keeps handing every accepted resize to `process.resize` in request order.
- Reconciling a PTY adapter that applies resizes out of request order; that is an adapter contract violation, and the service trusts the resolution order as before.
- Any protocol, wire, or authorization change. Resize still requires the same live-session `write` authorization.
- The session holder's own `session.cols`/`rows` bookkeeping (`sessionHolder/holder.ts`), which records the size it applied to its child PTY and is not the reported defect.

## Decisions

### Compare suppression against the latest requested size

Add `resizeTarget` (the latest requested columns and rows) to `MutableSession`,
initialised at spawn. The suppression test compares the requested size against
`resizeTarget`, and `resizeTarget` is set to `next` synchronously before the PTY
call. `mutable.dimensions` keeps its meaning — the size the PTY last applied —
and is restored to being updated after every successful `process.resize`
completion, with no supersession guard, so snapshots, attachment publication,
and the checkpoint all follow the size the PTY actually took.

*Alternatives:* update `mutable.dimensions` before the await and keep comparing
there (rejected: conflates "requested" with "applied", so a rejected resize
would report a size the PTY never took and suppress a legitimate retry); skip
the `dimensions` update for a request that a newer one superseded (rejected: it
leaves `dimensions` at a size the PTY no longer holds, which was the original
bug one layer down, and it makes the superseded caller publish a size nobody
requested).

### Fall the target back to the applied size when nothing is in flight

Add `resizePending`, a count of accepted resizes not yet settled. Each resize
increments it before the PTY call and decrements it in a `finally`. When the
count reaches zero, `resizeTarget` falls back to the applied `dimensions`. This
covers a rejected resize (a retry of the size the PTY does not hold is
delivered) and a resize that is overtaken: if an older resize succeeds and a
newer one then fails, the target becomes the older, applied size rather than the
size from before both.

*Alternative:* a per-request sequence number, reverting only when the failing
request is the latest (rejected: it cannot see that an older, still-pending
resize will later succeed, so the target can be left pointing at a size the PTY
never took).

## Risks / Trade-offs

- [A PTY adapter that applies overlapping resizes out of request order still ends at its own last-applied size] → Unchanged from today; the contract is that a resize settles once applied, and the service reports the last settled size. Serialising is out of scope for this fix.
- [An earlier completion can publish its own applied size to attachments before a later one] → It is the size the PTY held at that moment, and the later completion publishes the size it applied; the final publication is the latest applied size.
- [A stuck `process.resize` can hold `resizePending` above zero, so the target does not fall back] → Same exposure as any in-flight PTY call; a later accepted resize still differs from the target and is delivered, and the counter returns to zero if the call ever settles.

## Migration Plan

None. The change is internal to `server-core`; no protocol, persisted state, or
setting changes.

## Open Questions

None.
