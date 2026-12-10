## Why

Anyone on the network who glimpses a direct pairing QR or link while it is live can become a paired, full-control device without the owner ever seeing a match code. With `--expose direct`, the server's authenticated HTTP listener is bound off loopback. That listener serves `POST /api/devices/enroll`, which enrols a durable device and returns a connection ticket on the pairing secret alone. It also accepts the pairing token itself as the bearer for the admin protocol stream. Neither checks who is asking. A request with no `Origin` header also skips the browser-origin gate. This breaks the remote-access contract that "a captured QR grants nothing without approval" (issue #1009).

## What Changes

- The authenticated HTTP listener grants pairing authority only to a loopback peer, judged by the kernel-reported connection address and never by a request header. Both HTTP enrolment (`/api/devices/enroll`) and the pairing token as a protocol-stream bearer are refused to any other peer, whatever `Origin`, `Host` or forwarding headers they send, on every listener whatever host it is bound to.
- An off-loopback peer still pairs, but only through the approved transport path: direct or hosted signalling, the transcript-authenticated data channels, and match-code approval on the host. Device challenge/verify and ticket handling on the listener are out of scope and unchanged.
- Same-machine enrolment over loopback HTTP keeps working unchanged.
- **BREAKING** (security): a client that enrolled over a non-loopback HTTP route using only the fragment (for example, a browser reaching a container's published port) is refused. It must pair through the approved transport path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `remote-access`: adds a requirement that HTTP pairing authority (enrolment and the pairing-token bearer) is loopback-only on the authenticated listener.

## Impact

- `apps/terminay-server/src/localUiServer.ts`: peer-address gate on `/api/devices/enroll` and on the pairing-token match in `matchesToken` (HTTP and WebSocket upgrade).
- `apps/terminay-server/src/remote/directSignalingRelay.ts`: its existing `isLoopbackPeerAddress` is reused, so there is one loopback definition.
- `apps/terminay-server/src/cli.ts`: the enrol callback's comment is corrected to state the boundary that now enforces it.
- `docs/operations/standalone-server.md`: a caveat that a same-machine reverse proxy or port forwarder in front of the listener makes remote peers look like loopback.
- Tests: a server-level reproduction (`test/direct-enrollment-approval.test.mjs`, which needs the staged WebRTC runtime, skips without it, and runs in the `real-webrtc` CI lane) and a `LocalUiServer` unit test that runs in the default suite.
- No protocol, UI or persisted-data changes.
