## Why

An administrator who revokes a device expects it to lose access at once. A device connected over the server's own HTTP listener keeps its open socket, and with it full administrative access, until it disconnects by itself; the administrator is not told, because the connection is missing from the connections list (issue #1461). Technically, only the WebRTC pairing host listens for revocation, and `/protocol/stream` connections are not tracked by device.

## What Changes

- Revoking a device (including a server identity reset) closes every connection it opened on the server's own listener.
- Those connections appear in the remote-access connections list under the device, like its other connections.
- Closing one from the list closes all of that device's connections; the device stays trusted.
- A connection authenticated by a device that is no longer trusted is refused.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds `Device connections on the server's own listener`.

## Impact

`apps/terminay-server`: `localUiServer.ts`, `remote/standaloneRemoteAccess.ts`, `cli.ts`. No protocol, payload or UI change. Terminay Desktop's embedded server does not use this listener.
