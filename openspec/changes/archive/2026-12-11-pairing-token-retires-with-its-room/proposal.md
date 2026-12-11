## Why

A pairing link is supposed to be single-use. After a device pairs with it, or after the owner mints a replacement link, a copy of the old link should grant nothing. Today the pairing token from the link a standalone server prints at startup keeps authenticating that server's local listener as an admin client, over HTTP and the protocol stream, until its original expiry. A captured pairing URL stays live after it was "used" or replaced (issue #1010).

The listener already has a hook for the pairing room's state, documented as required because the token alone cannot tell a live room from a used one. The standalone server never supplies it, so the listener treats the room as always live.

## What Changes

- The standalone server tells its listener whether the startup pairing room is still active. The startup pairing token authenticates only while it is: not after the room is consumed, rotated, locked or expired.
- If that check itself fails, the listener refuses the token instead of erroring.
- Device tickets, already-open streams and every other credential are unchanged.
- **BREAKING** (security): a same-machine client that kept reconnecting with the startup pairing token after its room was consumed or rotated is refused. It must use its device ticket or a fresh pairing link.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-access`: adds a requirement that the startup pairing token stops authenticating the local listener once its room is no longer active.

## Impact

- `apps/terminay-server/src/cli.ts`: `createProtocolServer` takes the startup handoff's room id and passes `authTokenAvailable`, bound to that room in the server's pairing store.
- `apps/terminay-server/src/localUiServer.ts`: `matchesToken` treats a throwing `authTokenAvailable` as unavailable.
- Tests: `apps/terminay-server/test/pairing-token-retired.test.mjs` (compiled CLI: consume case in the default suite; rotate case needs the staged WebRTC runtime and a non-loopback IPv4 address, and runs in the `real-webrtc` CI lane), plus `LocalUiServer` cases in `test/local-ui-pairing-authority.test.mjs` that run unconditionally.
- Root `package.json`: the new test file joins `npm run test:real-webrtc`.
- No protocol, UI or persisted-data changes.
