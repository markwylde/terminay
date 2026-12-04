## Context

`WebSocketByteTransport` in `@terminay/client-core` carries the framed application protocol for the web client and the Desktop renderer (`src/shared/remoteStreamTransport.ts`), on the platform `WebSocket`. Its `close()` and private `fail()` map a `TransportCloseReason` to a socket close code with `closeCode()`: `protocol_error` → 1002, `unauthorized` → 1008, `unavailable` → 1013, else 1000. They pass `reason.message?.slice(0, 120)` as the close reason.

The WHATWG `WebSocket.close(code, reason)` throws `InvalidAccessError` unless the code is 1000 or 3000–4999, and `SyntaxError` if the reason is longer than 123 UTF-8 bytes. Both call sites catch and ignore the error, then report `closed` / `failed`. The socket stays open, so the server keeps streaming to a client that has stopped reading. Reproduced with Node 24's built-in WHATWG WebSocket against a `ws` server: the server never sees a close.

The server's own `ws`-based transport (`apps/terminay-server/src/webSocketByteTransport.ts`) may send 1xxx codes, since `ws` is not bound by the browser rules, and it maps any client close code other than 1000 to `unavailable`. It shares the reason-length half of the bug: `ws` throws `RangeError` for a reason over 123 bytes, and the server's `close()` has no catch, so it rejects before `finishClosed`, the transport stays `closing`, and an invalid inbound frame turns that into an unhandled rejection through `void this.close(...)`. Reproduced with a real `ws` pair.

The decision crosses the client/server transport boundary only in the wire close code; no authority, credential, or workspace boundary is involved.

## Goals / Non-Goals

**Goals:**
- Every client close or failure actually closes the socket in a browser.
- Every server close actually closes its `ws` socket, whatever the reason text.
- Close codes keep the reason distinguishable on the wire.

**Non-Goals:**
- Changing the server transport's codes or how it interprets client codes. It already maps every non-1000 code to `unavailable`, which is what it did for 1002/1008/1013.
- A distinct code for `resource` or other reasons. They closed with 1000 before and still do; the server reads every non-1000 code alike, so a new code would carry no behaviour.
- Changing how the client interprets codes the server sends (still 1xxx from `ws`).

## Decisions

- **4000 + N for the three typed reasons.** The issue suggests "1000 or 4000+N application codes". 4002/4008/4013 keep the last digits of the familiar 1xxx codes, so logs read the same. The 4000–4999 range is reserved for private application use, so it cannot collide with a registered code. Alternative: send 1000 for everything. Rejected because a server-side log or future handler loses why the client gave up.
- **Truncate the reason by UTF-8 bytes, on a code-point boundary, in one shared helper.** `slice(0, 120)` counts UTF-16 code units, and 120 non-ASCII characters can be up to 360 bytes. `webSocketCloseReason()` in `@terminay/protocol` (beside the other transport types both transports already import) walks code points and keeps whole ones while the UTF-8 total stays ≤ 123. A lone surrogate counts as 3 bytes, which is what both `TextEncoder` and the WebSocket API's USVString conversion turn it into. Alternative: drop the reason. Rejected because it is useful diagnostics. Alternative: a helper per transport. Rejected because the two copies drifting is how this bug arose.
- **Regression test uses Node's built-in WebSocket, not a fake.** A fake that copies the browser checks would only test our reading of the spec. Node 24's `WebSocket` (undici) implements the WHATWG checks, so the test fails for the reason a browser fails. `ws` becomes a dev dependency of `@terminay/client-core` for the test server.

- **A new requirement, not a MODIFIED "Transport adapter lifecycle fidelity".** That requirement is about reported lifecycle matching the channel; this one pins the wire codes and reason limit the WebSocket APIs impose. Keeping them apart avoids restating the whole lifecycle requirement for a narrow API constraint.

## Risks / Trade-offs

- [A server or tool that expects 1002/1008/1013 from the client] → None in this repository: the server treats every non-1000 code alike, and a grep finds no other consumer.
- [Node's WebSocket differs from a browser in some corner] → The close-code and reason checks come from the same WHATWG algorithm, and the test also asserts that Node rejects 1002/1008/1013, so a change in Node would show as a test failure rather than a silent pass.

## Migration Plan

None. Clients and servers of any version interoperate, since the server already accepts any close code.

## Open Questions

None.
