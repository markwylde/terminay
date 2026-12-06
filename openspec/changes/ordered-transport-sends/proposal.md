## Why

When a large paste and a later keystroke are sent close together while the
connection is under backpressure, the keystroke can reach the terminal before
the paste, so typed characters land in the session ahead of the paste they
followed.

The client's WebSocket byte transport waits for backpressure per send: each
`send()` polls `socket.bufferedAmount` on its own timer. A small frame sent
after a large one sees room it can use, skips the wait, and writes first.

## What Changes

- The client WebSocket byte transport delivers accepted frames in `send` call
  order: a later send begins its backpressure wait only after the earlier send
  has handed its frame to the socket.
- Each send still waits for transport backpressure before writing, and a
  send's own abort signal still rejects that send without failing the
  transport or disturbing the sends around it.
- Framing, backpressure limits, admission, and transport lifecycle are
  unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: the client WebSocket byte transport preserves
  the caller's frame order when concurrent sends meet backpressure.

## Impact

- `packages/client-core/src/webSocketByteTransport.ts` (`send`).
- `packages/client-core/test/websocket-byte-transport.test.mjs` (new cases).

The same per-send wait pattern exists in the WebRTC and MessagePort adapters
(named in the design's Non-Goals); those are not the transport the issue
reports, and each needs its own change and tests.
