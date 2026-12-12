## Context

`ServerConnection.handleHello` authenticates, then calls
`negotiateVersion(hello.protocolMin, hello.protocolMax)`. That throws a
`ProtocolException` with code `incompatible` (carrying `supportedMin` and
`supportedMax`) when the ranges do not overlap, or `validation` when the range
is inverted. Authentication failures are already answered with an `error`
envelope and `close()`; negotiation failures were not caught at all, so the
throw propagated out of `readLoop`, rejected `start()`, and left the transport
open.

Separately, `readLoop`'s `finally` decides whether the transport disconnected
by checking `currentState !== 'closing'`. A `close()` awaited from inside the
handshake has already moved the state to `closed` by then, so the `finally`
reported a second, `unavailable` close after the `normal` one.

## Goals / Non-Goals

**Goals:**

- Every hello that passes frame validation gets an answer: `server_hello`,
  `incompatible_version`, or an `error`.
- A refused hello closes the connection, so retries do not leak sockets.
- A connection closed during its handshake is reported closed once.

**Non-Goals:**

- Answering frames that fail `decodeFrame`/`validateEnvelope` before
  `handleHello` (wrong types, unknown fields). That is the generic
  invalid-frame path, not version negotiation.
- Adding `serverVersion` to `incompatible_version`. The envelope is unchanged;
  the client already classifies the refusal from it.
- Changing the transport close code for a refused hello.

## Decisions

- **Catch negotiation failures inside `handleHello`, mirroring the auth path.**
  Send the reply, then `close()`. Alternative considered: catch in `readLoop`
  around the handshake `process()`; rejected because only `handleHello` knows the
  requested range and that authentication already passed.
- **`incompatible` → `incompatible_version`; any other `ProtocolException` →
  `error`.** The dedicated envelope tells the client which side must upgrade and
  only makes sense when the ranges are well formed. A non-`ProtocolException` is
  a server bug and is rethrown. Alternative considered: `incompatible_version`
  for every negotiation failure; rejected because an inverted range has no
  meaningful requested range to report.
- **A failed send still closes, and does not reject.** Both refusals (version
  and authentication) are written in `try`/`catch`; the peer may already be gone, and `close()` runs regardless.
  Alternative considered: let the send error propagate; rejected because it
  reintroduces the rejected `start()` this change removes.
- **`readLoop` treats a connection that began closing itself as not
  disconnected** (`closeTask !== undefined`), instead of comparing against the
  transient `closing` state. Alternative considered: return early from the
  handshake without awaiting `close()`; rejected because the auth path awaits it
  and both need the same fix.
- **`readLoop` stops reading once the handshake has closed the connection.**
  Otherwise it pulls the next frame from a transport that may have failed while
  the refusal was written, and that failure rejects `start()`. Alternative
  considered: swallow inbound errors after `close()`; rejected because breaking
  also avoids decoding frames pipelined behind a refused hello.
- **Keep authentication before negotiation.** Alternative considered:
  negotiate first so even unauthenticated clients learn about the mismatch;
  rejected because it discloses the server's protocol range to any peer.

Boundary: this stays inside the server's connection/handshake boundary, which
is the security boundary for remote access. No feature dispatch, project or
session state is reached before the refusal, and the authenticated client is
never recorded for a refused hello.

## Risks / Trade-offs

- An authenticated client now learns the server's supported range from the
  reply. → This is the purpose of `incompatible_version`, and it is sent only
  after authentication succeeds.
- The client may see its transport close right after the refusal. → Its
  handshake promise has already rejected with `ProtocolIncompatibleError`, which
  `connectWithCompatibility` classifies as incompatible before the close lands.
