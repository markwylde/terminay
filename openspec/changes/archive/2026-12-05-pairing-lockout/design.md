## Context

`RemotePairingStore` owns a short-lived, one-time pairing room and holds its
failure state (`failedAttempts`, and the `locked` room state). Two admission
checks read that room:

- `consume` spends the room on a correct secret and already counts a wrong
  secret.
- `assertAvailable` is a non-consuming availability check. It is called from
  `ServerRemoteExposure.assertPairingAvailable`, `requestEnrollment`, and
  `enrollDevice`. Only the last two hand a client-supplied secret to the check;
  `assertPairingAvailable` is called by the hosted signaling host with the
  host's own `derived.pairingToken`, so it can never fail on a wrong secret.

`assertAvailable` does not count a wrong secret, so a client that can reach
`requestEnrollment` (a peer that joined the room) or loopback HTTP enrollment
can present unlimited wrong tokens without ever moving the room to `locked`.
`RemoteExposureController.consumePairing` wraps the consuming check with a
per-room rate limiter and audit records, but it has no production caller — the
real enrollment path calls `pairing.consume` directly. This change does not
wire that layer in; see Decisions.

This is the remote-device boundary recorded in ADR-0011 (device keys and
approval), ADR-0013 (device-bound approval; credentials only on
transport-authenticated channels), ADR-0015 (direct signaling exposure), and
ADR-0048 (a live connection belongs to a device). The pairing secret is a
credential; the lockout is the bound on online guessing against a room, applied
inside the server-owned store before any device-key work.

## Goals / Non-Goals

**Goals:**

- Make the store's bounded-failure lockout run for every wrong secret presented
  to an active room, on both the non-consuming availability check and the
  consuming admission.
- Keep the two checks from drifting apart again.
- Preserve all existing observable behavior for a correct secret, a malformed
  secret, and consumed, expired, or unavailable rooms.

**Non-Goals:**

- No change to the pairing secret, URL, room id, wire protocol, or persisted
  shape.
- No new caller for `RemoteExposureController.consumePairing`; it cannot serve
  the availability check because that check must not consume a valid one-time
  URL.
- No new host UI for a locked room, no audit event for a lock, and no
  operator-facing knob to raise the bound.
- No change to device enrollment order, match-code approval, or room rotation.

## Decisions

**Decision: count failures inside `RemotePairingStore`, not at the controller.**

The store owns per-room failure state and both checks run through it. The
controller's `consumePairing` cannot be reused here because it spends the room;
an availability check must not consume a valid one-time URL. Counting in the
store keeps the lockout where the state lives and covers every caller of either
check.

Alternatives considered: wrapping `assertAvailable` with the controller's rate
limiter. Rejected because that limiter is keyed and reset for the consuming
path, it has no production caller today, and adding one there would still not
lock the room for the lifetime the store already tracks.

**Decision: one internal helper applies a wrong-secret failure to a room.**

Both `assertAvailable` and `consume` call a private helper that increments
`failedAttempts`, moves the room to `locked` at `maxFailedAttempts`, and throws
`pairing secret is invalid`. `consume` keeps its success path unchanged. This
is the property a future check needs to preserve, so it lives in one place.

**Decision: only a well-formed wrong secret counts.**

The helper runs only after the input passes the type and length check and the
constant-time digest comparison fails. A non-string or overlong secret is
refused as invalid without touching the counter, because it can never be the
one-time secret and is a malformed request rather than a guess. A correct
secret never counts, so in `enrollDevice`, where both checks run for one
attempt, only a correct secret reaches `consume` and no attempt is double
counted.

**Decision: locked rooms stay locked and are not revived.**

A wrong secret past the bound sets the room to `locked`; because both checks
already treat any state other than `active` as unavailable, a locked room is
refused by both with the existing `pairing room is unavailable` error. The
store never moves a locked room back to active; the room is replaced only by
the existing rotation or expiry. No new room state or error is introduced.

**Decision: a locked room resolves its pending approval.**

Approval state lives in `ServerRemoteExposure`, not the store. When a room
locks, `requestEnrollment` resolves any pending request for that room as
`expired`, and `approveEnrollment` resolves a request whose enrollment fails
(locked, expired, replaced, or already spent) instead of dropping it silently.
The host and the waiting client therefore receive an outcome and a fresh link
is the recovery, matching the existing expiry path. The store stays free of
approval state.

**Decision: do not wire the controller rate limiter into the availability
check.**

`consumePairing` remains a controller-level admission wrapper with no
production caller. Wiring it into `assertAvailable` would spend the room or
require a second non-consuming limiter path, and the store lockout already
covers the guess surface. It is left as future work.

## Risks / Trade-offs

- **A peer that knows the room id can lock a short-lived room.** → The room is
  short-lived (default 5 minutes) and the secret is 256-bit, so the lockout is
  a defence-in-depth bound, not the primary control; the alternative — no bound
  — is the defect. The lock is per room, never per server or per device, so it
  cannot deny another room or an existing connection.
- **A legitimate client that mistypes can burn a room.** → No CLI or Desktop
  setting exposes `maxFailedAttempts` today, so this is not configurable; the
  bound is 5 and the room lifetime is short, so recovery is minting a fresh
  room through the existing pairing-link controls. Documented, not mitigated by
  a new setting.
- **A lock during a pending approval aborts that approval.** → The exposure
  layer resolves the pending request as `expired` when its room locks, so the
  host and client receive an outcome and the client falls back to a fresh
  pairing link as for any unavailable room; `approveEnrollment` also resolves a
  request it cannot enroll instead of dropping it silently.

## Migration Plan

None. Room state is in-memory and per-process; no persisted data, wire message,
or stored secret changes. Rollback is reverting the source change; locked rooms
disappear with the process.

## Open Questions

None.
