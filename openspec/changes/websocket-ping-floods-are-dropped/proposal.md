## Why

Anyone who can open a WebSocket to a Terminay Server can make it run out of memory. The direct signaling endpoint at `/signal` (`remote-access`, "Direct self-hosted signaling exposure") accepts connections before any authentication. A peer can open one, send pings as fast as it likes and never read the replies. The server answers every ping with a pong, and the pongs it cannot deliver pile up in memory with no limit until the process dies, taking every terminal and client on that server with it.

The cause is the `ws` library at 8.22.2, which both `@terminay/server` and Desktop depend on. Every 8.x release below 8.23.0 queues automatic pong replies without a bound (GHSA-37g9-w4hg-h9qr, high severity), and `npm audit` reports it. ws 8.23.0 adds `maxPendingAutoPongs`, default 60: the number of automatic pongs a connection may hold that are not yet written to its socket. A connection that goes past it is terminated.

## What Changes

- `ws` moves from `^8.22.2` to `^8.23.1` in the root `package.json` and `apps/terminay-server/package.json`. The lockfile resolves a single copy at 8.23.1, which Desktop and the standalone server share.
- Every WebSocket the server constructs sets the cap explicitly. A new `apps/terminay-server/src/webSocketPongLimit.ts` exports `WEBSOCKET_PONG_LIMIT` (`autoPong: true`, `maxPendingAutoPongs: 60`), which is spread into:
  - the direct signaling relay's `WebSocketServer`;
  - the local UI server's framed-stream `WebSocketServer` (`localUiServer.ts` upgrades, `webSocketByteTransport.ts` carries it);
  - the hosted pairing host's outbound relay socket.

  A later option change or a new ws default cannot quietly remove the bound. Desktop's outbound sockets in `electron/remote/` share the fixed `ws` and get its default of 60, but they are clients of servers Terminay runs and are outside this contract.
- A new regression test drives the real direct signaling relay:
  - A client that stops reading and keeps pinging must be disconnected. On 8.22.2 the connection stays open after 200,000 unread pings; on 8.23.1 it is dropped after about 20,000, once the kernel buffers are full.
  - A client that reads its pongs and pings in small batches must stay connected, with every ping answered.
- **Behaviour change:** two kinds of WebSocket peer are now disconnected:
  - a peer whose unanswered pings leave more than 60 pongs the server cannot write;
  - a peer that sends more than 60 pings in a single burst, even one that reads.

  Browsers cannot send pings, and no Terminay component sends any, so neither case affects a legitimate client.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that a WebSocket peer cannot grow the server's memory by sending pings whose replies it never reads.

## Impact

- `package.json`, `apps/terminay-server/package.json` and `package-lock.json`: the `ws` version.
- `apps/terminay-server/src/webSocketPongLimit.ts` (new), used by `directSignalingRelay.ts`, `localUiServer.ts` and `hostedPairingHost.ts`.
- WebSocket users affected at runtime:
  - `apps/terminay-server/src/remote/directSignalingRelay.ts`
  - `apps/terminay-server/src/localUiServer.ts` and `src/webSocketByteTransport.ts`
  - `apps/terminay-server/src/remote/hostedPairingHost.ts`
  - Desktop's `electron/remote/desktopHostedConnection.ts`, `service.ts`, `desktopWebRtcBootstrap.ts` and `desktopReconnect.ts`
- Tests: new `apps/terminay-server/test/websocket-ping-flood.test.mjs`.
- No protocol, persistence or UI change.
