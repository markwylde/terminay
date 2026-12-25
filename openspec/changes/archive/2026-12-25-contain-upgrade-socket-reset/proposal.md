## Why

`terminay-server` can exit, dropping every connected client, because of one
broken connection. Any client that can reach the local UI port can do it: it
starts a WebSocket upgrade and resets the TCP connection while the credential
check is pending. The upgrade socket has no `error` listener at that point, so
Node ends the process with `Unhandled 'error' event: read ECONNRESET` (#1577).
No valid credential is needed.

## What Changes

- The local UI listener takes ownership of an upgrade socket's errors as soon as
  the upgrade starts, and destroys the socket.
- A listener with no protocol core also handles errors on the stream it turns
  away, so a bad frame there cannot end the process either.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: a connection that breaks during a WebSocket
  upgrade ends only that connection.

## Impact

- `apps/terminay-server/src/localUiServer.ts` (`handleUpgrade`).
- One new test and its fixture in `apps/terminay-server/test/`.
