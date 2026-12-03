## Why

When the web or renderer client gives up on a remote stream after a protocol error, a refused credential, or a failed send, it reports the stream closed but the server keeps streaming to it and the bytes keep buffering. The client's WebSocket transport closes the socket with codes 1002, 1008 and 1013, and the browser `WebSocket.close()` accepts only 1000 and 3000–4999, so the call throws `InvalidAccessError`. The transport swallows that error, so its reported state and the real socket disagree (Gitea #734). A close reason longer than 123 UTF-8 bytes throws `SyntaxError` the same way. The server's `ws` transport has the reason-length half of the bug: `ws` throws `RangeError` for a reason over 123 bytes, so the server's `close()` rejects and the transport is left `closing` with its socket open.

## What Changes

- The client WebSocket byte transport closes with application codes 4000 + N for the reasons it used to send as 1002, 1008 and 1013: `protocol_error` is 4002, `unauthorized` is 4008, `unavailable` is 4013. Every other reason, `normal` and `resource` included, closes with 1000 as it did before.
- A shared `@terminay/protocol` helper cuts a WebSocket close reason to at most 123 UTF-8 bytes on a code-point boundary. Both the client and the server transport use it at every close site.
- Regression tests:
  - The client test drives Node's built-in WHATWG WebSocket, which enforces the browser rules, against a real server. It checks the server receives the close for each reason, for an invalid frame, for a failed send, and for long reasons with 2-byte and surrogate-pair characters.
  - The server test drives the server transport over a real `ws` pair and checks a long reason still closes the socket.
- The server transport keeps its 1xxx codes, since `ws` is not a browser. It already treats any client code other than 1000 as `unavailable`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that closing a WebSocket byte transport always closes the underlying socket, using codes and reasons the WebSocket APIs accept.

## Impact

- `packages/protocol/src/transport.ts` (new close-reason helper), `packages/client-core/src/webSocketByteTransport.ts`, `apps/terminay-server/src/webSocketByteTransport.ts`.
- `packages/client-core/test/websocket-byte-transport-browser-close.test.mjs` (new), `apps/terminay-server/test/websocket-byte-transport.test.mjs`, and `ws` as a `devDependency` of `@terminay/client-core`.
- Users: the web client and Desktop renderer, whose remote streams use the client transport, and the standalone server's WebSocket stream. No protocol, API, or UI change.
