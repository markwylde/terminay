## Why

A standalone server started without `--expose` cannot be exposed from a client
once it has been up for five minutes: **Expose this server…** fails with
`remote exposure is not active` until the server restarts. An exposed server that
sleeps past its own window is stuck the same way, with no new pairing link and no
recovery by turning exposure off and on (#1460).

The technical cause is that the server's internal exposure window expires, and
minting a hosted pairing room checks for a live window before reaching the step
that renews it.

## What Changes

- Minting a hosted pairing room renews a lapsed exposure window.
- An exposure the administrator stopped, or one that has shut down, is still not
  renewed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-access`: Pairing room lifecycle and QR rotation gains the scenarios for
  exposing, and minting a link, after the server's exposure window has passed.

## Impact

`apps/terminay-server/src/remote/serverExposure.ts`. No protocol, storage, or UI
change. The embedded Desktop server shares this code: its running pairing host's
refresh now renews a lapsed window too. Its own commands still check the live
window first, and changing that is out of scope.
