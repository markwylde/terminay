// The remote stream transport runs on the browser WebSocket API in the web and
// renderer clients. That API's close() accepts only 1000 and 3000–4999 and a
// reason of at most 123 UTF-8 bytes; anything else throws and leaves the socket
// open. These tests drive Node's built-in WHATWG WebSocket, which enforces the
// same rules, against a real server and check the server sees the close.
import test from "node:test";
import assert from "node:assert/strict";
import { WebSocketServer } from "ws";
import { WebSocketByteTransport } from "../dist/index.js";

const AUTH_TOKEN = "pairing-token-123456";
const CLOSE_WAIT_MS = 2000;

test("the browser WebSocket API rejects the 1xxx codes a client might send", () => {
  assert.equal(typeof globalThis.WebSocket, "function", "Node's WHATWG WebSocket is required");
  const socket = new globalThis.WebSocket("ws://127.0.0.1:9");
  socket.addEventListener("error", () => {});
  for (const code of [1002, 1008, 1013])
    assert.throws(() => socket.close(code), { name: "InvalidAccessError" });
  socket.close(1000);
});

for (const [reasonCode, expectedCode] of [
  ["protocol_error", 4002],
  ["unauthorized", 4008],
  ["unavailable", 4013],
  ["normal", 1000],
]) {
  // @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
  test(`close({ code: '${reasonCode}' }) closes a browser WebSocket with ${expectedCode}`, async (t) => {
    const server = await startServer(t);
    const transport = await openTransport(server);
    const connection = await server.nextConnection;

    await transport.close({ code: reasonCode, message: `scripted ${reasonCode}` });

    assert.equal(transport.state, "closed");
    const closed = await connection.closed;
    assert.equal(closed.code, expectedCode);
    assert.equal(closed.reason, `scripted ${reasonCode}`);
  });
}

// @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
test("an invalid frame from the server closes the browser WebSocket as a protocol error", async (t) => {
  const server = await startServer(t);
  const transport = await openTransport(server);
  const connection = await server.nextConnection;

  connection.socket.send("not a binary frame");

  const closed = await connection.closed;
  assert.equal(closed.code, 4002);
  assert.equal(transport.state, "closed");
});

// @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
test("a failed send closes the browser WebSocket as unavailable", async (t) => {
  const server = await startServer(t);
  const transport = await openTransport(server, (socket) => {
    socket.send = function sendThatThrows(_data) {
      throw new Error("scripted send failure");
    };
  });
  const connection = await server.nextConnection;

  await assert.rejects(transport.send(new Uint8Array([1])), /scripted send failure/u);

  assert.equal(transport.state, "failed");
  const closed = await connection.closed;
  assert.equal(closed.code, 4013);
});

for (const [label, message] of [
  ["2-byte characters", "é".repeat(120)],
  ["surrogate pairs", "😀".repeat(60)],
]) {
  // @covers server-runtime-and-protocol: Closing a WebSocket transport always closes its socket
  test(`a close reason longer than 123 UTF-8 bytes (${label}) still closes the browser WebSocket`, async (t) => {
    const server = await startServer(t);
    const transport = await openTransport(server);
    const connection = await server.nextConnection;

    await transport.close({ code: "unavailable", message });

    const closed = await connection.closed;
    assert.equal(closed.code, 4013);
    assert.ok(Buffer.byteLength(closed.reason) <= 123, `reason is ${Buffer.byteLength(closed.reason)} bytes`);
    assert.ok(message.startsWith(closed.reason));
  });
}

async function startServer(t) {
  const wss = new WebSocketServer({
    host: "127.0.0.1",
    port: 0,
    handleProtocols: (protocols) => (protocols.has("terminay.v1") ? "terminay.v1" : false),
  });
  await new Promise((resolve) => wss.once("listening", resolve));
  t.after(() => new Promise((resolve) => {
    for (const client of wss.clients) client.terminate();
    wss.close(() => resolve());
  }));
  const nextConnection = new Promise((resolve) => {
    wss.once("connection", (socket) => {
      const closed = new Promise((resolveClosed, rejectClosed) => {
        const timer = setTimeout(
          () => rejectClosed(new Error(`server never received a close frame within ${CLOSE_WAIT_MS}ms; the client socket is still open`)),
          CLOSE_WAIT_MS,
        );
        socket.once("close", (code, reason) => {
          clearTimeout(timer);
          resolveClosed({ code, reason: reason.toString("utf8") });
        });
      });
      resolve({ socket, closed });
    });
  });
  return { origin: `http://127.0.0.1:${wss.address().port}`, nextConnection };
}

async function openTransport(server, patchSocket) {
  const BrowserWebSocket = globalThis.WebSocket;
  const WebSocket = function BrowserWebSocketForTest(url, protocols) {
    const socket = new BrowserWebSocket(url, protocols);
    patchSocket?.(socket);
    return socket;
  };
  const transport = new WebSocketByteTransport({
    origin: server.origin,
    authToken: AUTH_TOKEN,
    WebSocket,
  });
  await transport.open();
  return transport;
}
