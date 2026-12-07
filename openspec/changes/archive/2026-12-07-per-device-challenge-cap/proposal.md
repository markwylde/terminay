## Why

The server holds at most 64 pending device challenges in one shared pool. A
device that reaches the pool's limit denies every other device a challenge, so
anyone holding a few leaked device ids can lock every device out of reconnect
until the 60-second challenge TTL drains the pool. A failed verify also leaves
its challenge in the pool for that whole TTL, so a wrong signature costs the
pool a slot instead of the attempt.

## What Changes

- The pending-challenge bound becomes per device: a device that reaches its own
  limit is refused, and no other device is affected. The shared pool bound is
  removed.
- A challenge is single-use on the attempt itself. `verify` spends the challenge
  before it checks the signature, so a failed verify cannot leave the challenge
  occupying the device's budget until expiry.
- The `maxChallenges` option becomes `maxChallengesPerDevice`; the default stays
  64, now counted per device.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-access`: pending device challenges are bounded per device rather than
  in one shared pool, and a challenge is consumed by any verify attempt.

## Impact

- `packages/server-core/src/remote/deviceAuthentication.ts`: the challenge
  bound, the `maxChallengesPerDevice` option, and the challenge lookup in
  `verify`.
- `packages/server-core/test/remote-device-authentication.test.mjs`: the
  regression tests that reproduce the lockout and the non-consuming failed
  verify, and keep covering both.
- `apps/terminay-server/test/server-device-authentication.test.mjs`: an
  integration test that drives the bound through `ServerRemoteExposure`.
- No protocol, transport, or UI change. A client sees the same challenge and
  ticket shapes; only which attempts are refused changes.
