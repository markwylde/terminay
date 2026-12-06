## Why

A rotate (and a new-origin expose, and an identity reset) rebuilds the exposure
beside the one that is serving and swaps to it once the replacement's hosted
signaling host has connected. Desktop subscribed its approval-notification and
approval-resolution listeners to the replacement before that host started, so a
replacement that fails to start threw the serving exposure's notifications away
with it: the dead replacement kept the subscriptions and the live exposure was
left unable to show that a device was waiting for approval. The rotate failed,
but the pairing request that followed it raised nothing on the host.

## What Changes

- `DesktopServerOwnedExposure.register` subscribes the approval notification
  and resolution listeners on the exposure **after** `startHostedPairingHost`
  resolves, so a start that throws leaves the serving exposure's subscriptions
  in place.
- The replacement's hosted signaling host is captured in a local and returned
  only once its listeners are bound, keeping one owner of
  `stopApprovalSubscriptions`.
- The `remote-access` specification gains the requirement that a failed
  exposure replacement keeps the live exposure's host subscriptions.
- No wire, URL, protocol, or persisted-data change: a successful replacement
  behaves exactly as before, and a failed one now leaves the live exposure
  intact.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities

- `remote-access`: adds the requirement that a host replacing its exposure keeps
  the approval notifications and status projections of the exposure still
  serving until the replacement's hosted signaling host has started, and
  discards the replacement without touching them when that start fails.

## Impact

- `electron/remote/serverOwnedExposure.ts` — the order of the approval
  subscription and the hosted signaling start inside `register`.
- `scripts/desktop-exposure-approval-listeners.test.mjs` — new regression test
  driving a real `register` with the hosted signaling host stubbed, asserting a
  failed rotate still raises approval notifications on the live exposure.
- `package.json` — adds the new test to `test:desktop-pairing`.
- No change to hosted/direct signaling, the device registry, the pairing room
  lifecycle, or approval transport.
