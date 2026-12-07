## Why

An authenticated client that floods the local UI WebSocket stream with large
binary frames grows server memory without bound. `ServerWebSocketByteTransport`
buffers every decoded frame in an inbound queue but never checks the transport's
queue limit, so a client that sends faster than the connection consumes
accumulates frames indefinitely. The WebRTC data-channel transport already
fails a connection whose inbound queue would exceed its limit; the server
WebSocket transport does not.

## What Changes

- `ServerWebSocketByteTransport` enforces its queue limit on the inbound path:
  when buffering a frame would take the queued byte count above
  `maxQueuedBytes`, the transport fails closed with a `resource` close reason
  instead of retaining the frame.
- A frame handed directly to a consumer that is already waiting does not count
  against the limit, because the consumer is draining the queue.
- Framing, `maxFrameBytes`, outbound backpressure, admission, and transport
  lifecycle are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: the server WebSocket byte transport bounds the
  frames it buffers for its consumer and fails closed above the queue limit,
  matching the WebRTC data-channel transport's existing inbound bound.

## Impact

- `apps/terminay-server/src/webSocketByteTransport.ts` (`push`).
- `apps/terminay-server/test/web-socket-byte-transport.test.mjs` (new cases).

The client transport (`packages/client-core/src/webSocketByteTransport.ts`) has
the same unbounded inbound queue, but it is not the transport the issue reports;
it needs its own change and tests and is out of scope here.
