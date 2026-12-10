## Context

`LocalUiServer` (`apps/terminay-server/src/localUiServer.ts`) is the authenticated HTTP/WebSocket listener of a standalone server. By default it binds loopback. With `--expose direct` it binds `--http-host` (typically `0.0.0.0`) and also serves the direct signalling endpoint on the same TLS listener. It carries two pairing-authority paths that predate direct exposure and assume a same-machine caller:

1. `POST /api/devices/enroll` calls the host's `enroll` callback (`cli.ts`). That callback runs `remote.enrollDevice` and `issueConnectionTicket` with no approval step, on the reasoning that loopback HTTP is same-machine.
2. `matchesToken` accepts the pairing token (`authToken`, the pairing token of the handoff minted at start-up, valid until that handoff's expiry) as a bearer for HTTP and for the `/protocol/stream` upgrade, mapped to an admin client.

Neither looks at the peer. The browser-origin (CORS) gate only applies when an `Origin` header is present. A non-browser client sends none, so it passes. Reproduced on `main` @ 9ea0b6d9: a peer at a LAN address enrolled a device and got a ticket, and opened an admin stream with the pairing token.

The direct signalling relay already enforces the same kind of boundary for host registration (`isLoopbackPeerAddress`, spec "Only the server's own host registers on the direct signaling endpoint").

Boundary crossed: the **remote-access pairing/approval boundary**, which says first pairing needs the fragment plus host approval. It also touches the project/window security boundary, because a pairing-token stream is an admin client.

## Goals / Non-Goals

**Goals:**
- No non-loopback peer gets a device, a ticket or a protocol stream from the pairing secret alone, on any listener.
- Same-machine HTTP enrolment and approved-device reconnect keep working.

**Non-Goals:**
- Adding an approval step to HTTP enrolment. Off-loopback pairing already has an approved path (signalling plus data channels).
- Changing the CORS policy for requests that carry an `Origin`.
- Changing the signalling relay or the hosted pairing host.
- Challenge/verify and ticket-bearer handling on the listener. The main spec already says HTTP device endpoints are a loopback local-UI path and that direct-mode credentials cross only data channels. No client uses those endpoints off loopback (Desktop sends every `https:` origin through WebRTC). Gating them too would be a separate change with its own review of container port-publishing. This change states no contract for them.

## Decisions

- **Gate on peer address in `LocalUiServer`, not by unmounting.** The issue offers two fixes: refuse off-loopback peers, or don't mount the endpoints on off-loopback listeners. A wildcard bind (`0.0.0.0`) serves loopback and LAN peers on one socket, so a per-listener mount decision would either break same-machine pairing or leave LAN peers exposed. A per-request check on `request.socket.remoteAddress` is exact. It also applies to every listener, not just direct mode, which covers a container publishing `0.0.0.0` without `--expose direct`. Alternative rejected: checking `Host`/`X-Forwarded-For`, which the client controls.
- **Reuse `isLoopbackPeerAddress`** from `directSignalingRelay.ts`, so loopback means one thing everywhere: 127/8, `::1`, and `::ffff:127/8`. An unreadable address counts as not loopback.
- **Only the pairing-token bearer is gated.** `matchesToken` gets the peer address, and the pairing-token digest match requires a loopback peer. `acceptCredential` (device tickets) is unchanged, because tickets are minted only after approval or for an already-approved device.
- **Enrolment refusal is 403 and happens after the 404 for a listener without device authentication and before reading the body**, so a refused peer cannot spend a pairing attempt, lock the room, or make the listener parse its body.
- **The peer address is read defensively** (`request.socket?.remoteAddress`), so an unreadable address is refused (403/401) rather than raising a 500.

## Risks / Trade-offs

- [A deployment that relied on non-loopback HTTP enrolment, such as a browser on the docker host reaching a container's published port, can no longer pair that way] → This is the vulnerability itself. Such a device pairs through hosted or direct exposure with match-code approval, which the operations docs already describe as the supported pairing path.
- [A reverse proxy, `ssh -L` or port forwarder on the same machine makes every peer it forwards look like loopback. Unlike the relay host-registration case (ADR-0167), where this only degrades to denial of service, here it would restore unapproved enrolment] → Documented in `docs/operations/standalone-server.md`: put no forwarder in front of the authenticated listener. Direct exposure terminates TLS in-process and needs none. Unmounting HTTP enrolment on a direct listener would close this too, but it would also break same-machine pairing on a wildcard bind. It is noted as a possible follow-up.
- [Another local user on a multi-user host is also a loopback peer] → Unchanged from today's loopback trust model. The pairing secret is still required.

## Migration Plan

None. The fix applies on upgrade. Rollback is a revert.

## Open Questions

None.
