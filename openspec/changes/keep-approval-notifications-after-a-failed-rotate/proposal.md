## Why

After a rotate fails, the host stops showing approval requests: the next device
that pairs shows nothing on the host, so the administrator cannot compare the
match code or approve it. A rotate builds a replacement exposure beside the one
serving and swaps to it only when the replacement's hosted signaling host
connects; the host had already bound its approval-notification and status
listeners to the replacement before that start was attempted, so a start that
failed took the serving exposure's notifications with it and left them on a
replacement that was discarded.

## What Changes

- `DesktopServerOwnedExposure.register` binds the approval notification and
  resolution listeners on the exposure **after** `startHostedPairingHost`
  resolves. The replacement path (`replaceExposure`, used by a rotate and by an
  identity reset) therefore leaves the serving exposure's listeners in place
  when the replacement cannot start.
- The `remote-access` specification gains the requirement that a host replacing
  its exposure keeps the approval notifications and status updates of the
  exposure it is still serving until the replacement is ready to serve.
- No wire, URL, protocol, or persisted-data change: a replacement that starts
  behaves exactly as before, and one that fails now leaves the serving exposure
  intact.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities

- `remote-access`: adds the requirement that a host replacing its exposure keeps
  the approval notifications and status updates of the exposure still serving
  until the replacement is ready, and discards a replacement that cannot start
  without disturbing them.

## Impact

- `electron/remote/serverOwnedExposure.ts` — the order of the approval listener
  binding and the hosted signaling start inside `register`.
- `scripts/desktop-exposure-approval-listeners.test.mjs` — new regression test
  driving a real `register` with the hosted signaling host stubbed, asserting a
  failed rotate still notifies and still re-projects status on the serving
  exposure, and that a successful rotate moves notifications to the replacement.
- `package.json` — adds the new test to `test:desktop-pairing`.
- No change to hosted/direct signaling, the device registry, the pairing room
  lifecycle, approval transport, or the new-session-origin path (`toggle`
  shuts the previous exposure down before rebuilding, so it is not a
  replacement).
