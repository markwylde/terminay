## Context

`toggle()` calls `exposure.start()` and then awaits `register()`. A second call in that gap sees an exposed state with no `this.hosted`. `StandaloneRemoteAccess` avoids this with `createPairingOperationQueue()` and a `closed` flag.

## Goals / Non-Goals

**Goals:** no leaked signaling host; a failed start never affects a later one.

**Non-Goals:** queueing device operations (approve, deny, keep, revoke, close connection); changing status projection during a start; any UI change.

## Decisions

- **Queue the whole public operation** (`toggle`, `rotate`, `createPairingLink`, `resetIdentity`, `shutdown`) with the existing `createPairingOperationQueue()`. Alternative: a generation counter that closes a host arriving after a stop. Rejected: every operation would need its own checks, and the standalone server already uses the queue.
- **`toggle` fixes its intent at call time** (the opposite of the last pending request, otherwise of the current state). Deciding when it runs would turn a stop queued behind a failing start into a new start, so start, stop, start with a failing first registration would end stopped.
- **`resetIdentity` calls the private `replaceExposure`, never the queued `rotate`**, so the queue cannot deadlock on itself.
- **Device revocation stays outside the queue**, so revoking takes effect at once even while a registration is in flight. `replaceExposure` already carries such revocations over, as "Device trust carries across a replaced exposure" requires.
- **A `closed` flag set synchronously by `shutdown`** is checked in `register()`, the one path to a signaling host, both before starting and after it resolves (closing the arriving host).

This crosses the remote exposure boundary (server-owned exposure and device trust); it changes ordering only, not authority.

## Risks / Trade-offs

- [A stop, reset or shutdown waits for an in-flight registration] → `startHostedPairingHost` bounds room registration at 10 s.
- [Quit and End Terminals during a stalled registration can exceed the 15 s quit deadline] → Accepted: it needs both at once, and the deadline still quits the app.
- [Status reports running while a registration is still in flight] → Unchanged here; a toggle then means stop, which is what that status offers.
