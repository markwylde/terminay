## 1. Compressed frames

- [x] 1.1 `packages/protocol`: `TRMZ` codec (`wrapCompressedFrame`, `isCompressedFrame`, `compressedFrameOriginalLength`, `compressedFramePayload`) and `DEFLATE_FRAMES_CAPABILITY`. Verified by `packages/protocol/test/compressed-frame.test.mjs` (3 pass)
- [x] 1.2 `OutboundDeliveryPump` wire encoder applied in `drain` after a frame is chosen; queue and terminal budgets stay in original bytes. The queueing and budget code is untouched. Verified by the existing `outbound-delivery`, connection and terminal suites, unchanged (348 pass, see 4.1)
- [x] 1.3 `ServerConnection` installs the encoder after `server_hello` when the client advertised the capability and the route allows it (`compressFrames`: on for the standalone hosted and WebSocket routes and the desktop's embedded hosted route, off for the in-process route). Verified by `packages/server-core/test/frame-compression.test.mjs`: compressing route, non-compressing route, hello never compressed
- [x] 1.4 `TerminayClient` advertises the capability when `DecompressionStream('deflate-raw')` exists, and inflates `TRMZ` frames in the read loop with the declared-length and frame-limit bounds. Verified by `frame-compression.test.mjs`: identical round trip through a real client, and inflation refused past its declared length, short of it, and over the frame limit

## 2. Traffic summary

- [x] 2.1 Per-kind counters in the pump and a `ConnectionTrafficSummary` every 10 s with traffic and on close (`onTrafficSummary`). Verified by `frame-compression.test.mjs` (final summary per kind, original and wire bytes)
- [x] 2.2 `createServerTrafficLogger` writes `component: server-connection, event: traffic` for the hosted and WebSocket routes. Verified by `apps/terminay-server/test/hosted-stream-diagnostics.test.mjs` (10 pass)

## 3. Hidden terminals park on remote connections

- [x] 3.1 The connection context says whether hidden terminals park (host profile known and not local), with the rule in `src/components/terminalParking.ts`. Verified by `src/components/terminalParking.test.ts` (2 pass)
- [x] 3.2 `TerminalPanel` parks when off screen: no attach on an off-screen mount, detach on leaving the screen, resume from the rendered position on return, wake on session exit and on dispatched input. Verified by structure tests in `scripts/terminal-panel-context.test.mjs` (6 new, pass). There is no rendered component test, because the panel needs a real xterm; the e2e suites in 4.2 cover the behaviour
- [x] 3.3 Reconnect rebind skips parked panels. Verified by the same structure tests

## 4. Verification

- [x] 4.1 `openspec validate --all`, renderer and workspace typecheck, and lint on the touched files pass. Protocol (149) and client-core (327) suites pass, as do 348 server-core delivery, conformance, compression, connection and terminal tests. Other local failures are environmental (`EMFILE` file-watch exhaustion on the host, and a server harness without the post-compile step) and are left to CI
- [ ] 4.2 `npm run test:e2e` suites pass in CI
- [ ] 4.3 Pull request CI statuses all `success` or `skipped`
- [ ] 4.4 On a phone, the `traffic` log shows a reconnect sending the visible terminal, compressed, instead of about 13 MB
