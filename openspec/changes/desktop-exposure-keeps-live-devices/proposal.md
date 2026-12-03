## Why

On Desktop, revoking a paired device or choosing **Reset server identity** does not stick. The next time Desktop rotates its exposure (Reset identity does this itself) or is exposed again at a different session origin, the revoked device is trusted again and can sign in, while any device paired since Desktop started is silently forgotten. The next device write then saves both mistakes to disk (issue #731).

The cause is that Desktop builds every replacement exposure from the device list it read once at startup, instead of from the devices as they stand now.

## What Changes

- A replacement Desktop exposure (pairing rotation, identity reset, exposure at a new session origin) starts with the device records of the exposure it replaces, as they stand at the moment of replacement, including revocations and pairings made while a rotation was connecting.
- Desktop keeps the startup device list only until it has an exposure; **Reset server identity** before the first exposure revokes and saves that list too, so a reset can never be undone by exposing later.
- A regression test drives the real Desktop exposure through revoke → rotate, pair → rotate, revoke during rotate, re-expose at a new origin, and reset identity before and while exposed, and checks the list Desktop saves next.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `remote-access`: new requirement **Device trust carries across a replaced exposure**; **Server identity reset** gains scenarios for a reset while exposed and a reset before the server is exposed.

## Impact

- `electron/remote/serverOwnedExposure.ts` (Desktop exposure factory, `toggle`, `rotate`).
- New `scripts/desktop-exposure-device-continuity.test.mjs`, added to `npm run test:desktop-pairing` (run in CI by `npm run smoke`).
- No protocol, storage-format, or UI change. The standalone server builds its exposure once and rotates in place, so it is unaffected.
