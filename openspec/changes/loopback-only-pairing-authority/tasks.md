## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/direct-enrollment-approval.test.mjs`. It starts a server with `--expose direct --http-host 0.0.0.0` and checks that a non-loopback peer holding the QR-derived secret is refused enrolment and the pairing-token stream, and that a loopback peer still enrols and its ticket opens a stream. Verified: on unchanged code the two network tests fail (enrol returns 200 with a ticket; the stream opens) and the loopback test passes.
- [x] 1.2 Harden that test. Skip when the WebRTC runtime is not staged, as the other real-WebRTC tests in that folder do. Assert the refused stream gets 401, not just "not opened". Assert a refused enrolment leaves the room usable by enrolling over loopback afterwards. Add an HTTP `Authorization: Bearer <pairing token>` refusal. Verified by bounded `node --test` with the runtime staged (passes) and unstaged (skips).

## 2. Enforce loopback-only pairing authority

- [x] 2.1 In `LocalUiServer`, refuse `POST /api/devices/enroll` with 403 when `request.socket?.remoteAddress` is not loopback per `isLoopbackPeerAddress`. The check comes after the 404 for a listener with no device authentication and before the body is read. Verified by the network enrolment tests passing.
- [x] 2.2 Make `matchesToken` take the peer address and accept the pairing-token digest only from a loopback peer, for HTTP and the stream upgrade. Leave `acceptCredential` (device tickets) unchanged. Verified by the pairing-token tests passing and the loopback token/ticket streams still opening.
- [x] 2.3 Correct the comment on the `enroll` callback in `cli.ts` to name the listener's loopback gate as the boundary. Verified by reading the diff.
- [x] 2.4 Add the same-machine reverse-proxy / port-forwarder caveat to `docs/operations/standalone-server.md` next to the direct-exposure section. Verified by reading the diff.

## 3. Coverage

- [x] 3.1 Add a `LocalUiServer` unit test that needs no WebRTC runtime and no network interface. Each accepted socket is given the peer address the case names. LAN, IPv4-mapped LAN and unreadable peers are refused enrolment with 403 and the enrol callback is never called. That includes requests with `Origin: null`, `file://`, an allowed web origin, `X-Forwarded-For`/`X-Real-IP`/`Host` naming loopback, a malformed body or an oversized body. A listener without device authentication still answers 404. The pairing token is refused as a stream and HTTP bearer under the same headers, and accepted from loopback. Every loopback form enrols, and a device ticket is accepted from a LAN peer. One more case uses a real non-loopback interface where one exists. Verified by bounded `node --test`: it fails on unchanged code and passes with the fix.
- [x] 3.2 Confirm `isLoopbackPeerAddress` forms (`127/8`, `::1`, `::ffff:127/8`, `undefined`) are covered by the existing relay tests, or add the missing ones. Verified by reading or running `direct-signaling-relay.test.mjs`.
- [x] 3.3 Add the server-level test to `npm run test:real-webrtc`, so CI runs it with the staged runtime. Verified by `package.json` and the `real-webrtc` CI status.

## 4. Validate

- [x] 4.1 Build (`npx turbo run build --filter=@terminay/server...` and the server's postcompile), then run the server package's bounded test suite, lint and typecheck; all pass. Verified by command output.
- [x] 4.2 Run the new server-level test locally with the WebRTC runtime staged (`node --test --test-force-exit --test-timeout=120000 test/direct-enrollment-approval.test.mjs`); it passes. Verified by command output.
- [x] 4.3 `openspec validate loopback-only-pairing-authority --type change` passes, and `openspec validate --all` reports no failures beyond main's baseline (18 pre-existing). Verified by command output.
- [ ] 4.4 After the PR is opened, every Gitea commit status on its head is `success` or `skipped`. Verified with `~/work/terminay-bin/pr-wait-ci.sh`.
