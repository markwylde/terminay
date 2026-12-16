## 1. Reproduce

- [x] 1.1 Add `test/websocket-byte-transport-browser-close.test.mjs` to `@terminay/client-core`, driving Node's built-in WebSocket against a `ws` server; verified by running it on unchanged code and seeing the protocol_error, unauthorized, unavailable, invalid-frame, failed-send and long-reason cases fail with "server never received a close frame".
- [x] 1.2 Add a long-reason case (surrogate-pair characters) to `apps/terminay-server/test/websocket-byte-transport.test.mjs` over a real `ws` pair; verified by it failing on unchanged code with `RangeError: The message must not be greater than 123 bytes`.
- [x] 1.3 Declare `ws` as a `devDependency` of `@terminay/client-core`; verified by `packages/client-core/package.json` listing it and `npm ci` succeeding with an unchanged lockfile apart from that entry.

## 2. Fix

- [x] 2.1 Add `webSocketCloseReason()` to `@terminay/protocol`, cutting a reason to at most 123 UTF-8 bytes on a code-point boundary; verified by protocol unit tests for ASCII, 2-byte, 4-byte (surrogate pair) and lone-surrogate input at the boundary.
- [x] 2.2 Map `protocol_error`, `unauthorized` and `unavailable` to 4002, 4008 and 4013 in the client transport's `closeCode()`; verified by the close-code cases in 1.1 passing.
- [x] 2.3 Use `webSocketCloseReason()` at both client close sites and both server close sites; verified by the long-reason cases in 1.1 and 1.2 passing.

## 3. Verify

- [x] 3.1 Run the `@terminay/protocol`, `@terminay/client-core` and `@terminay/server` WebSocket transport tests (bounded `node --test`); verified by every test passing.
- [x] 3.2 Run lint and typecheck for the repository; verified by both exiting 0.
- [x] 3.3 Run `openspec validate --all`; verified by no errors.
