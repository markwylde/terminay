## Why

A client whose protocol range does not overlap the server's — an old build that
only speaks a retired version, or a newer build that only speaks a future one —
connects and then hears nothing (#1011). It cannot tell "this server needs an
upgrade" from "this server is unreachable", so the connection menu cannot say
which side to upgrade, and every retry leaves another socket open on the server.

The client already handles an `incompatible_version` reply. The server never
sends one: `handleHello` runs `negotiateVersion` unguarded, the thrown
`ProtocolException` escapes into `readLoop`'s `finally`, which tidies internal
state but neither answers the hello nor closes the transport.

## What Changes

- When an authenticated client's hello range does not overlap the server's, the
  server answers with `incompatible_version` (supported range, requested range,
  `incompatible` error) and then closes the connection.
- When the hello range is inverted (minimum above maximum), the server answers
  with a `validation` error and closes the connection.
- Nothing follows the reply, no session opens, and the connection ends without
  rejecting `start()`, even if the peer leaves while the reply is written.
- A connection closed during its handshake (refused hello, or failed
  authentication) is reported closed once, not once as `normal` and again as
  `unavailable`.
- Regression tests cover both refusals, the auth-first boundary, and the
  connection lifecycle after a refusal.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds how a hello with a non-overlapping or
  inverted protocol range is answered.

## Impact

- `packages/server-core/src/connection.ts` (`handleHello`, `readLoop`).
- New test `packages/server-core/test/incompatible-hello.test.mjs`.
- No wire format or client change: `incompatible_version` already exists and
  `TerminayClient` already rejects the handshake with it.
