## Why

A standalone server exposed with `--expose direct` can lose its own pairing and reconnect slot to anyone on the LAN. The `/signal` endpoint listens on every interface with no credential, and the first socket to send `host-ready` or `device-host-ready` becomes the host. The server's real host reopens its socket on every pairing refresh, so a peer that sends `host-ready` in that window owns the slot, and direct pairing and reconnects fail until the server restarts (issue #756).

## What Changes

- The direct signaling relay accepts `host-ready` and `device-host-ready` only from a peer whose TCP connection comes from a loopback address (`127.0.0.0/8`, `::1`, or IPv4-mapped loopback). Any other peer that sends either frame has its connection closed with code 1008 and reason `host-registration-needs-loopback`, and does not touch the host slot.
- Clients are unaffected: `client-join`, `device-join`, and the offer, answer and ICE frames are still accepted from any address, as today.
- The server's own host already connects to its relay over `127.0.0.1` (`connectHost: '127.0.0.1'`), so no host-side change is needed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-access`: adds the requirement "Only the server's own host registers on the direct signaling endpoint", which says only a loopback peer may register either host slot.

## Impact

- `apps/terminay-server/src/remote/directSignalingRelay.ts`: records at upgrade whether each socket's peer is loopback, and refuses host registration from any other peer.
- `apps/terminay-server/test/direct-signaling-relay.test.mjs`: a reproduction test for #756 that drives a connection presented as a LAN peer.
- `docs/operations/standalone-server.md`: notes that the endpoint accepts host registration only from loopback. A forwarder on the same machine (reverse proxy, `ssh -L`, `kubectl port-forward`) makes every peer look like loopback, which leaves host registration first-come as before.
- No protocol, client, hosted-relay, or configuration change.
