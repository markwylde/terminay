## Context

`apps/terminay-server/src/webSocketByteTransport.ts` implements the server half
of the transport-neutral `ByteTransport` interface (`packages/protocol`). It
adapts one authenticated `ws` socket used by the local UI protocol stream. Its
constructor takes `maxFrameBytes` and `maxQueuedBytes` (defaulting to
`DEFAULT_PROTOCOL_LIMITS`, so 8 MiB and 16 MiB). `localUiServer.ts` builds it
with the negotiated `maxFrameBytes` only, so the queue limit is the default.

Outbound, `send` measures `socket.bufferedAmount` through `waitForWritable` and
refuses to write past `maxQueuedBytes`. Inbound, `receive` validates each frame
against `maxFrameBytes` and calls `push`, which hands the frame to a waiting
consumer or appends it to `this.values` and grows `this.buffered` — with no
check against `maxQueuedBytes`. A client that never lets the consumer drain can
grow `this.values` without bound.

The WebRTC data-channel transport
(`packages/server-core/src/remote/channelTransport.ts`) already bounds its
inbound side: `enqueueIncoming` fails with `{ code: 'resource', message:
'headless data channel inbound queue limit reached' }` once
`inboundBytes + frame.byteLength` would exceed `maxInboundBytes`. This change
brings the server WebSocket transport to the same contract.

## Goals / Non-Goals

**Goals:**

- `ServerWebSocketByteTransport` never retains more queued inbound bytes than
  its queue limit; above it the connection fails closed with a `resource`
  reason, matching the data-channel transport.
- A frame delivered to a consumer that is already waiting is not counted
  against the limit.

**Non-Goals:**

- Changing framing, `maxFrameBytes`, outbound backpressure, admission, or the
  transport lifecycle.
- Adding a separate inbound-limit constructor option; the existing
  `maxQueuedBytes` is the bound the issue names and is already validated to be
  at least `maxFrameBytes`.
- Fixing the same unbounded queue in the client WebSocket transport
  (`packages/client-core`). It is not the transport the issue reports; it needs
  its own change and tests.

## Decisions

- **Enforce the existing `maxQueuedBytes` on the inbound queue.** The
  constructor already receives the limit and `localUiServer` relies on the
  16 MiB default, so no plumbing changes and no new option. It is the field the
  issue names and the same value the outbound path already enforces. A separate
  `maxInboundBytes` (as the data-channel transport has) would be a wider change
  than the defect needs.
- **Fail closed rather than pause the socket.** Failing with a `resource`
  reason is what the data-channel transport does, and the transport already
  treats a dead inbound stream as a failed connection. To "pause" the socket,
  `ws` has no per-connection receive pause that is not also flow control over
  the whole TCP window, and holding frames anyway is the defect. Failing keeps
  one deterministic outcome and one typed reason.
- **Measure only frames that would be queued.** When a consumer waiter is
  pending, `push` hands the frame over synchronously and retains nothing, so the
  byte count cannot grow and there is nothing to bound. The check runs on the
  queueing branch only.
- **Check before appending, then fail.** `push` computes
  `buffered + copy.byteLength > maxQueuedBytes` on the queueing branch and calls
  the existing `fail({ code: 'resource', ... })`, so `finishIncoming` clears the
  queue and ends the consumer iterator in the same transition as any other
  failure.
- **Discard a frame that arrives after the transport has failed.** A failing
  `push` closes the socket, but `ws` can still deliver messages already queued
  below the close; without a guard those would be buffered again after
  `finishIncoming` cleared the queue, defeating the failure. `push` returns
  immediately when the state is `closed` or `failed`, exactly as the
  data-channel transport's `enqueueIncoming` returns when `inboundEnded` or the
  state is terminal. This is part of the fail-closed contract, not a change to
  the open-path lifecycle.

## Risks / Trade-offs

- **A legitimately slow consumer behind a sustained burst can now be
  disconnected.** → The bound is the same 16 MiB budget the outbound path
  already enforces. The connection layer bounds admitted application bytes with
  its own inbound feature queue (`connection.ts`, also `maxQueuedBytes`,
  `resource`), but not the raw frames `ws` has already handed the transport
  while the reader is paused (during the handshake, or on the every-128-frame
  yield), so this transport-level bound is what caps memory there. A peer that
  far behind is already a stalled connection and can reconnect. The alternative
  is unbounded server memory.
- **The bound is the transport's default queue, not the negotiated frame
  size.** `localUiServer` constructs the transport with the negotiated
  `maxFrameBytes` only, so `maxQueuedBytes` stays the default 16 MiB. The
  constructor already requires `maxQueuedBytes >= maxFrameBytes`, so a
  configuration whose frame limit exceeds the default queue limit would be
  rejected when the transport is built. This change does not alter that
  construction or that constraint.
- **The flooding peer sees a normal close, not a resource one.** The transport
  reports `resource` to the connection, but `closeCode` maps it to wire code
  1000 today (the same as the existing `readBufferedAmount` resource failure),
  and the client reads 1000 as a normal close. That is unchanged and acceptable
  for a misbehaving peer; the failure is still recorded server-side with the
  `resource` reason.
- **The client transport keeps the same hole.** → Called out as a Non-Goal and
  in the proposal's Impact so it is a known follow-up, not an unnoticed gap.

## Boundaries

This bounds memory on an already-authenticated connection. It crosses no
Electron-privilege, project/window, or terminal-session boundary and asserts no
new authority: every frame still passes the same `validateTransportFrame`
bounds before it is accepted, and the client remains untrusted.
