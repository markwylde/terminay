## Context

`LocalUiServer` (`apps/terminay-server/src/localUiServer.ts`) accepts the startup pairing token (`authToken`) as an admin bearer for HTTP and the `/protocol/stream` upgrade. Since #1009 it does so only for a loopback peer. `matchesToken` also checks `authTokenExpiresAt` and an optional `authTokenAvailable()` hook, which defaults to `true` when absent.

The token is the secret of the pairing room the standalone server mints at startup (`remote.start()` in `cli.ts`). That room lives in the server's `RemotePairingStore`, which moves it from `active` to `consumed` when a device enrols with it, `rotated` when a replacement link is minted (including when a client exposes a not-yet-exposed server, ADR-0120), `locked` after too many bad attempts, and `expired` when its time passes, and eventually drops it. `createProtocolServer` passes only `authToken` and `authTokenExpiresAt`, so none of those transitions reach the listener. Reproduced on `main` @ f81a0eea6: after a loopback HTTP enrolment, and separately after `pairing --rotate` on a direct-exposed server, the original token still passes authentication (the request reaches the handler, 503) instead of 401.

Boundary crossed: the **remote-access pairing/approval boundary** (a pairing secret is one-time authority) and the project/window boundary, because a pairing-token client is an admin client.

## Goals / Non-Goals

**Goals:**
- The startup pairing token authenticates the local listener only while its room is `active` in the server's pairing store.
- No change to device tickets, already-open connections, or same-machine pairing while the room is live.

**Non-Goals:**
- Making a later room's token an HTTP bearer. The listener's bearer stays the startup token; later rooms pair through enrolment or the approved transport path, as today.
- Retiring the startup room when exposure stops. Stopping exposure does not touch the pairing store today, and an unexposed server's startup room has always lived until its expiry. That is a separate question from #1010.
- Changing `LocalUiServer`'s default for callers that pass no hook. Its only production caller is the CLI, which now passes one.
- Closing streams that were already open when the room changed. Authentication happens at the upgrade, as for every other credential.

## Decisions

- **Ask the pairing store, by room id.** `authTokenAvailable` is `() => remote.pairing.metadata(roomId)?.state === 'active'`, where `roomId` is the startup handoff's `pairingSessionId`. `metadata` has no side effect beyond expiring stale rooms and spends no pairing attempt, unlike `assertAvailable`, which counts a failed attempt on a secret mismatch. A room the store has dropped (`undefined`) and every non-`active` state, including ones added later, are unavailable.
- **Bind to the startup handoff only.** That is the room whose token the listener holds.
- **A hook that cannot answer fails closed.** `matchesToken` treats an exception from `authTokenAvailable`, or any answer but `true`, as unavailable, so the listener answers 401, not 500. Only an omitted hook keeps the default.
- **Keep `LocalUiServer`'s `?? true` default.** Rejected alternative: fail closed when the hook is absent, or require it whenever `authTokenExpiresAt` is set. Either is a wider `LocalUiServer` contract change than this fix needs; the one production caller now passes the hook, and the option's doc comment already says a pairing token needs it.

## Risks / Trade-offs

- [A same-machine client that relied on the startup token after pairing, for example to reconnect, is now refused] → That is the vulnerability. A paired device reconnects with its ticket; anything else needs a fresh link.
- [A client that exposes a not-yet-exposed server rotates the startup room, retiring the startup token for new connections] → Intended: the old link is replaced. Already-open streams stay open. The embedded Desktop server does not use this listener or token.
- [A party that can reach the pairing room can lock it with wrong secrets, which now also retires the startup token on the local listener] → Intended: a locked room means its secret is under attack, so the bearer fails closed with it. The cost is a local denial of that one bearer; the operator mints a fresh link, and device tickets are unaffected.
- [The rotate test needs the staged WebRTC runtime and a non-loopback address, so it skips on some machines] → It runs in the `real-webrtc` CI lane; the `LocalUiServer` cases cover the listener's refusal unconditionally.

## Migration Plan

None. The fix applies on upgrade. Rollback is a revert.

## Open Questions

None.
