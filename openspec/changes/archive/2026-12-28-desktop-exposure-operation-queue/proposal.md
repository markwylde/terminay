## Why

Stopping Desktop remote exposure while it is still starting (for example right after automatic startup exposure on a slow network) closes nothing. A signaling host is left registered that neither a later stop nor app shutdown can close, and a late failure of the first start turns off a newer, working exposure (issue #1484).

`DesktopServerOwnedExposure.toggle()` marks the exposure as exposed before the signaling host registers, and calls are not queued.

## What Changes

- Desktop runs expose/stop, rotate, create pairing link, identity reset and shutdown one at a time, in the order requested, through the operation queue the standalone server uses.
- Whether a toggle exposes or stops is decided when it is requested, so a stop never turns into a start because the start before it failed.
- Nothing starts a signaling host once Desktop has begun shutting the exposure down.
- Stop, shutdown and an identity reset's revocations take effect when requested instead of waiting behind earlier operations.

## Capabilities

### New Capabilities

### Modified Capabilities

- `remote-access`: adds the requirement that Desktop exposure operations run one at a time.

## Impact

- `electron/remote/serverOwnedExposure.ts` (plus its test and `package.json` wiring). It reuses `apps/terminay-server/src/remote/pairingOperationQueue.ts`.
- No API, protocol, storage or UI change.
