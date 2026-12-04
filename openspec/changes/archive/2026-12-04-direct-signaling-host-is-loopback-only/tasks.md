## 1. Reproduce

- [x] 1.1 Add a test to `apps/terminay-server/test/direct-signaling-relay.test.mjs` in which a peer presented as a LAN address sends `host-ready` and `device-host-ready`; verified on unchanged code: `node --test --test-force-exit --test-timeout=120000 test/direct-signaling-relay.test.mjs` fails with the LAN peer acknowledged as `{ type: 'host-registered', roomId: 'attacker-room' }` instead of closed with 1008.

## 2. Relay

- [x] 2.1 In `directSignalingRelay.ts`, record at upgrade whether the socket's kernel-reported peer address is loopback (`127.0.0.0/8`, `::1`, `::ffff:127.x.x.x`; unreadable counts as not loopback), never from a header; verified by the reproduction test.
- [x] 2.2 Refuse `host-ready` and `device-host-ready` from a non-loopback socket with 1008 `host-registration-needs-loopback` before the slot is consulted, through the existing `refuse()` so the diagnostic carries only the cause and no address; verified by the reproduction test passing and the LAN peer's `client-join` still reaching the host.
- [x] 2.3 Unit-test the loopback classifier against IPv4 loopback, IPv6 loopback, IPv4-mapped loopback, LAN, IPv4-mapped LAN, and undefined addresses; verified by `node --test` on the relay test file.

## 3. Operations

- [x] 3.1 In `docs/operations/standalone-server.md` (direct mode), say that host registration is accepted only from loopback, that the listener must bind a wildcard or `127.0.0.1`, and that a forwarder on the same machine (reverse proxy, `ssh -L`, `kubectl port-forward`) makes peers look like loopback; verified by reading the section.

## 4. Verify

- [x] 4.1 Run the server package's tests (`npm test --workspace @terminay/server`, bounded) and `scripts/desktop-hosted-connection.test.mjs`, whose host registers on a real direct relay over loopback; verified by clean runs.
- [x] 4.2 Run lint and typecheck for the touched package; verified by clean runs.
- [x] 4.3 Run `openspec validate --all`; verified by no errors.
