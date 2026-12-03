## Context

`ws` answers every ping with a pong (`autoPong`, on by default). Up to 8.22.2 it queued every pong on the socket with no limit. A peer that stops reading fills the kernel buffers, and from then on the server holds every further pong in memory. Terminay uses the same installed `ws` in several places:

- **`directSignalingRelay.ts`:** the `/signal` endpoint of direct exposure. It upgrades before any authentication, so anyone who can reach the listener can use it.
- **`localUiServer.ts`:** the framed stream on the local UI origin. It upgrades after token checks and is carried by `webSocketByteTransport.ts`.
- **Outbound clients:** `hostedPairingHost.ts`, and Desktop's `electron/remote/desktopHostedConnection.ts`, `service.ts` (WebRTC signaling), `desktopWebRtcBootstrap.ts` and `desktopReconnect.ts`. Desktop runs no `WebSocketServer`.

The boundary crossed is ADR-0011's untrusted-network edge: bytes from an unauthenticated peer must not be able to exhaust a resource the server owns.

## Goals / Non-Goals

**Goals:**
- No WebSocket peer can grow server memory without limit through pings.
- A regression test that fails on the vulnerable version.

**Non-Goals:**
- General per-connection outbound limits for data frames. The transport's own admission rules already bound those.
- Turning off `autoPong`. Pongs keep liveness checks working for any peer that uses them.

## Decisions

- **Upgrade `ws` to `^8.23.1` instead of patching around it.** 8.23.0 adds `maxPendingAutoPongs`, and 8.23.1 is the latest 8.x. The alternative was `autoPong: false` and answering pings ourselves with a counter. That was rejected because it duplicates what the library now does and leaves the dependency flagged by `npm audit`.
- **Cap at 60, set explicitly at every server construction site.** The value is ws's own default. It is spread from one `WEBSOCKET_PONG_LIMIT` constant, so a later option spread or a different ws default cannot drop the bound unnoticed. `@types/ws` 8.18 does not declare `maxPendingAutoPongs` yet, so the constant carries its own option type. The count is the number of automatic pongs not yet written to the socket. It is not the number the peer has left unread: the count falls when each write completes. So it climbs in two cases:
  - **The peer has stopped reading.** The kernel buffers fill and writes stall. This is the attack.
  - **The peer sends more than 60 pings in one read.** This can happen even when the peer reads normally.

  The second case cannot affect a legitimate peer. Browsers cannot send pings, and no Terminay component calls `ping()` on these sockets. Raising the cap would only give an attacker more memory per connection. The alternative was an explicit larger `maxPendingAutoPongs` at each server site. It was rejected because no client needs it. Desktop's sockets in `electron/remote/` are outbound clients of Terminay's own servers and keep the library default; the contract covers the server only.
- **Test through the real relay, with both sides of the bound.** The test drives `createDirectSignalingRelay` over a real HTTP upgrade. It sends pings in batches of 30, under the cap, and waits a 1 ms timer between batches so the server writes its replies before the next batch arrives. Yielding only with `setImmediate` lets batches pile up into one read and trips the cap on a reading peer, which would make the test pass for the wrong reason.
  - A client that pauses its socket must be dropped before 200,000 pings (on loopback it is dropped near 20,000). That happens only once the kernel buffers are full, so the test is not tripped by burst size alone. The test also requires more than 1,000 pings sent before the drop, which tells it apart from a burst trip, and that the relay reports no connections afterwards.
  - A client that reads every pong must stay connected through 5,000 pings, all answered.

## Risks / Trade-offs

- **A future peer that pings in large bursts would be disconnected.** → Any component that adds pings must keep each burst under 60. The second regression test shows the boundary.
- **A future `ws` release removes or renames the option.** → The flood test fails if the bound goes away. The value is set explicitly, so a change to ws's default does not affect the server. The spec states 60 as the ceiling, so raising it is a spec change.

## Migration Plan

This is a dependency bump only. To roll back, revert the version; nothing persists.

## Open Questions

- None.
