## Context

`packages/client-core` owns the client half of the application protocol. Its
`WebSocketByteTransport` implements the `ByteTransport` transport-neutral
interface (`packages/protocol/src/transport.ts`). Each `send(frame, options)`
first awaits `waitForWritable(frame.byteLength, signal)` — a loop that polls
`socket.bufferedAmount` every 5 ms until the frame fits under `maxQueuedBytes`
— and then writes the frame to the socket.

The client has no outbound pump that serialises sends. `TerminayClient.sendRequest`
admits requests through `RequestAdmission`, which bounds *how many* requests are
outstanding and *how many* bytes they hold, but admits up to 128 requests
concurrently; each admitted request calls `transport.send` directly. Two
admitted sends therefore run their `waitForWritable` loops concurrently. A frame
that needs the socket to drain waits; a smaller frame sent afterwards can see
`bufferedAmount + small <= maxQueuedBytes`, skip the wait, and write first.

The server already serialises: `OutboundDeliveryPump.drain`
(`packages/server-core/src/outboundDelivery.ts:634`) holds one
`activeDelivery` and `await`s `transport.send` before taking the next frame, so
the server's `ServerWebSocketByteTransport` is never called concurrently. ADR-0168
puts compression, queueing, and ordering decisions on the original frame before
the transport; this change keeps ordering at the same layer and does not touch
compression or the wire format.

## Goals / Non-Goals

**Goals:**

- Accepted frames leave the client WebSocket transport in the order `send` was
  called, including when an earlier send is waiting for backpressure.
- A send's abort signal still rejects that send promptly — while it waits, and
  while it is queued — without failing the transport or disturbing the sends
  around it.
- Keep every other transport behaviour: frame validation, the backpressure
  limit, fail-closed lifecycle, and the public `waitForWritable` contract.

**Non-Goals:**

- Changing framing, compression, `maxFrameBytes`, `maxQueuedBytes`, admission
  limits, or reconnect behaviour.
- Adding a client-side outbound pump, or changing `RequestAdmission`.
- Changing the server transport, which is already serialised by its pump.
- Fixing the same per-send wait in the other adapters —
  `electron/remote/rtcDataChannelTransport.ts` and
  `src/shared/serverPortTransport.ts`. They are not the transport the issue
  reports, and each needs its own change, tests, and a decision about
  control-frame priority. Sweeping them here would widen a low-severity fix
  into every transport without the coverage to prove it.

## Decisions

- **Serialise inside `WebSocketByteTransport.send` with a FIFO chain that
  advances when the frame is handed to the socket.** Each call captures the
  current chain tail and continues from it. This is the fix the issue names and
  puts the guarantee in the one function every client WebSocket write goes
  through, rather than requiring each caller to serialise. It is preferred over
  a queue object because the chain composes with the existing `async send`
  shape and needs no drain loop or new state beyond one field.
- **Release the chain at hand-off, not at flush completion.** WebSocket writes
  keep their order once `socket.send` is called, and `bufferedAmount` grows at
  the call, so the next send only has to wait until the previous frame was
  handed to the socket — not until the socket reports it flushed. Chaining on
  the write callback would stop pipelining and let one callback that never
  fires stall every later send. The chain therefore advances as soon as
  `socket.send` returns, while the returned promise still settles on the
  socket's completion callback (or immediately when the socket has no callback
  form), preserving today's `send` contract.
- **The chain advances on failure and abort, and a queued abort never skips the
  queue.** The stored tail is the turn with its rejection folded to
  `undefined`, so one rejected or aborted send cannot wedge later sends. A send
  aborted while queued rejects its caller promptly, but its turn still waits
  for the send before it and only then skips; the send that followed it chains
  on that same turn, so it can never overtake the earlier send. A send that
  reaches its turn against a failed transport hits `assertWritable` and rejects
  with the transport's real state, preserving fail-closed semantics.
- **`waitForWritable` stays a public, unchanged primitive.** Ordering is a
  property of `send`, not of the wait; callers that only need to know whether
  one frame size fits keep using it as before.

## Risks / Trade-offs

- **Head-of-line blocking delays later frames.** A large frame waiting on
  backpressure now delays later small frames, including heartbeat
  (`connection.ping`) and cancel frames that bypass admission. → The delay is
  the large frame's backpressure wait, which is bounded by `maxQueuedBytes`
  and is the same wait the large frame already performed; releasing the chain
  at hand-off means later frames are not held for the large frame's flush. A
  keystroke can no longer arrive before the paste it followed.
- **A send callback that never fires would stall that send's caller.** → The
  chain no longer depends on the callback, so later sends proceed. The adapters
  used here either call the two-argument callback (`ws`) or have a
  single-argument `send` and resolve immediately (the browser `WebSocket`
  API), so a caller promise always settles.
- **The same pattern remains in the WebRTC and MessagePort adapters.** → Called
  out as a Non-Goal and in the proposal's Impact so it is a known follow-up,
  not an unnoticed gap.

## Boundaries

This is client-side ordering of frames on an already-authorised connection.
It crosses no Electron-privilege, project/window, or terminal-session boundary
and asserts no new authority: renderer and client code remain untrusted and
every frame still passes the same `validateTransportFrame` bounds before it is
written.
