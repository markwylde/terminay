import test from "node:test";
import assert from "node:assert/strict";
import { MAX_WEBSOCKET_CLOSE_REASON_BYTES, webSocketCloseReason } from "../dist/index.js";

const bytes = (value) => Buffer.byteLength(value, "utf8");

test("webSocketCloseReason keeps a reason that already fits", () => {
  assert.equal(webSocketCloseReason(undefined), undefined);
  assert.equal(webSocketCloseReason(""), "");
  assert.equal(webSocketCloseReason("remote stream failed"), "remote stream failed");
  const exact = "a".repeat(MAX_WEBSOCKET_CLOSE_REASON_BYTES);
  assert.equal(webSocketCloseReason(exact), exact);
});

// @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
test("webSocketCloseReason cuts ASCII, 2-, 3- and 4-byte characters to 123 bytes on a code-point boundary", () => {
  for (const [char, width] of [["a", 1], ["é", 2], ["€", 3], ["😀", 4]]) {
    const message = char.repeat(200);
    const reason = webSocketCloseReason(message);
    assert.ok(message.startsWith(reason), char);
    assert.ok(bytes(reason) <= MAX_WEBSOCKET_CLOSE_REASON_BYTES, char);
    assert.ok(bytes(reason) > MAX_WEBSOCKET_CLOSE_REASON_BYTES - width, char);
    assert.equal(reason, Buffer.from(reason, "utf8").toString("utf8"), `${char} keeps whole code points`);
  }
});

// @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
test("webSocketCloseReason does not split a surrogate pair at the boundary", () => {
  const message = `${"a".repeat(121)}😀tail`;
  assert.equal(webSocketCloseReason(message), "a".repeat(121));
});

test("webSocketCloseReason counts a lone surrogate as the 3 bytes it encodes to", () => {
  const message = `${"a".repeat(120)}\uD800bc`;
  const reason = webSocketCloseReason(message);
  assert.equal(reason, `${"a".repeat(120)}\uD800`);
  assert.equal(new TextEncoder().encode(reason).byteLength, 123);
});
