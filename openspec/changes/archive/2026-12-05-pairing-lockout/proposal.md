## Why

The non-consuming pairing availability check (`RemotePairingStore.assertAvailable`) rejects a wrong secret without counting the failure, while the store's bounded-failure lockout only runs on the consuming path. `assertAvailable` is where a client-supplied secret is checked on the enrollment request path and on loopback HTTP enrollment, so a client that has joined a room can present unlimited wrong tokens without ever locking it. (The signaling join's availability check passes the host's own derived token, so it cannot fail on a wrong secret.) The pairing secret is 256-bit, so this is a weakened defence rather than an open door, but it is the layer meant to bound online guessing.

## What Changes

- `RemotePairingStore.assertAvailable` counts a wrong secret as a failed attempt and moves the room to `locked` once failed attempts reach `maxFailedAttempts`, exactly as `consume` already does.
- The failure accounting is shared by `assertAvailable` and `consume` through one internal helper so the two admission checks cannot drift apart again.
- The `remote-access` specification gains an explicit requirement that every admission check on an active pairing room, consuming or not, bounds repeated wrong secrets and locks the room, and that a locked room is not revived.
- When a room locks while an enrollment approval is pending, the pending request is resolved as expired so the host and the waiting client hear an outcome, and `approveEnrollment` resolves a request it cannot enroll rather than dropping it silently.
- No wire, URL, or protocol change: the secret never appears in metadata, a correct secret behaves as before, and a malformed or overlong secret is still refused without counting.
- **Not changed**: `RemoteExposureController.consumePairing` still has no production caller. This change does not wire it in, because the availability check must not consume a valid one-time URL; the store lockout is the guard for that check.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities

- `remote-access`: adds the requirement that pairing admission attempts are bounded across both the non-consuming availability check and the consuming admission, locking the room after a bounded number of wrong secrets, while a correct or malformed secret is not counted.

## Impact

- `packages/server-core/src/remote/pairing.ts` — the availability check's failure accounting.
- `packages/server-core/test/remote-pairing.test.mjs` — store-level coverage for lockout through `assertAvailable`, no double counting with `consume`, and malformed secrets.
- `apps/terminay-server/test/pairing-approval.test.mjs` — caller-level coverage through `ServerRemoteExposure.requestEnrollment`, including a lock while an approval is pending.
- `apps/terminay-server/src/remote/serverExposure.ts` — resolves a pending approval when its room locks or when enrollment fails, so the host and client hear an outcome instead of a silent drop.
- No change to hosted/direct signaling, device enrollment order, the room state shape, or any persisted data.
