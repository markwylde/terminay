## Why

Operators have had to restart `terminay-server` to get hosted remote access back
(issue #1689). A server can stop taking clients for good, or for many minutes,
after an ordinary network outage, and it exits at startup when hosted signaling
is briefly unreachable.

Five server-side faults are reproduced by tests:

- Startup fails with "Hosted signaling could not connect." and the process exits.
- A registration the relay never answers is never retried.
- A signaling socket whose path has died is believed registered until its next
  scheduled refresh, up to 20 minutes later.
- Overlapping refreshes leave a second retry loop that later tears down the
  registration that had succeeded.
- A connection ended by the server's heartbeat leaves its peer live when no lane
  reports `close`, holding one of the device's window slots.

## What Changes

- Standalone startup with unreachable signaling keeps running and retries.
- Registration attempts are time-bounded; a silent signaling socket is dropped.
- One refresh chain per registration scope, with a 2 s to 30 s retry delay.
- A finished application connection releases its peer.
- Failed attempts record why.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: the printed pairing URL may still be registering.
- `remote-access`: hosted signaling recovery, startup with unreachable
  signaling, and release of a finished peer.

## Impact

`apps/terminay-server/src/remote/hostedPairingHost.ts`,
`standaloneRemoteAccess.ts`, `cli.ts`, test fakes. No protocol, relay, client, or UI change.
Terminay Desktop still reports a failure to expose.
