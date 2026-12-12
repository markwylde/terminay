import assert from "node:assert/strict";
import test from "node:test";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  DEFAULT_PROTOCOL_LIMITS, QUERY_RESULT_BODY_CAPABILITY, decodeCanonicalJson, decodeFrame, encodeFrame,
} from "@terminay/protocol";
import { createServerCore } from "../dist/index.js";

const bigResult = (count) => ({
  items: Array.from({ length: count }, (_, index) => ({ index, title: `Pull request ${index} — ünïcödé 🚀`, labels: ["bug", "ready"] })),
});

async function open(t, capabilities, limits) {
  const pair = createInMemoryTransportPair();
  const connection = createServerCore({
    serverId: "result-body-server",
    serverVersion: "test",
    capabilities: [],
    ...(limits === undefined ? {} : { limits }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
    queries: {
      "review.big": (request) => bigResult(request.envelope.payload.count),
      "review.small": () => ({ ok: true }),
    },
  }).accept(pair.server);
  const task = connection.start();
  await pair.open();
  const iterator = pair.client.incoming[Symbol.asyncIterator]();
  t.after(async () => {
    await pair.client.close?.().catch?.(() => undefined);
    await task.catch(() => undefined);
  });
  await pair.client.send(encodeFrame({
    type: "client_hello", protocolMin: 1, protocolMax: 1, clientId: "result-body-client", clientVersion: "test", capabilities, limits: {},
  }));
  assert.equal(decodeFrame((await iterator.next()).value).envelope.type, "server_hello");
  let counter = 0;
  const query = async (operation, payload = {}) => {
    await pair.client.send(encodeFrame({ type: "query", queryId: `q-${++counter}`, operation, payload }));
    return decodeFrame((await iterator.next()).value, { ...DEFAULT_PROTOCOL_LIMITS, ...(limits ?? {}) });
  };
  return { connection, query };
}

// @covers server-runtime-and-protocol: Large JSON query results travel in the frame body
test("an opted-in client receives a result too large for the header in the body", async (t) => {
  const { query } = await open(t, [QUERY_RESULT_BODY_CAPABILITY]);
  const frame = await query("review.big", { count: 2500 });
  assert.equal(frame.envelope.ok, true);
  assert.equal(frame.envelope.resultInBody, true);
  assert.equal("result" in frame.envelope, false);
  assert.equal(frame.envelope.bodyLength, frame.body.byteLength);
  assert.ok(frame.body.byteLength > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes);
  assert.deepEqual(decodeCanonicalJson(frame.body), bigResult(2500));
});

// @covers server-runtime-and-protocol: Large JSON query results travel in the frame body
test("a result that fits the header stays in the header for an opted-in client", async (t) => {
  const { query } = await open(t, [QUERY_RESULT_BODY_CAPABILITY]);
  const frame = await query("review.small");
  assert.deepEqual(frame.envelope.result, { ok: true });
  assert.equal("resultInBody" in frame.envelope, false);
  assert.equal(frame.body.byteLength, 0);
});

// @covers server-runtime-and-protocol: Large JSON query results travel in the frame body
test("a client that did not opt in gets a resource error and keeps its connection", async (t) => {
  const { connection, query } = await open(t, []);
  const frame = await query("review.big", { count: 2500 });
  assert.equal(frame.envelope.ok, false);
  assert.equal(frame.envelope.error.code, "resource");
  assert.equal("resultInBody" in frame.envelope, false);
  assert.equal(connection.state, "open");
  assert.deepEqual((await query("review.small")).envelope.result, { ok: true });
});

// @covers server-runtime-and-protocol: Body-carried query results are bounded by the frame limits
test("a result over the body limit fails as a resource error and the connection stays open", async (t) => {
  const limits = { ...DEFAULT_PROTOCOL_LIMITS, maxBodyBytes: 256 * 1024 };
  const { connection, query } = await open(t, [QUERY_RESULT_BODY_CAPABILITY], limits);
  const frame = await query("review.big", { count: 5000 });
  assert.equal(frame.envelope.ok, false);
  assert.equal(frame.envelope.error.code, "resource");
  assert.equal(connection.state, "open");
  assert.deepEqual((await query("review.small")).envelope.result, { ok: true });
});

test("TerminayClient receives a large result from the server end to end", async (t) => {
  const { TerminayClient } = await import("@terminay/client-core");
  const pair = createInMemoryTransportPair();
  const connection = createServerCore({
    serverId: "result-body-server",
    serverVersion: "test",
    capabilities: [],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
    queries: { "review.big": () => bigResult(2500) },
  }).accept(pair.server);
  const task = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "result-body-e2e" });
  t.after(async () => {
    await client.close();
    await task.catch(() => undefined);
  });
  await pair.open();
  await client.connect();
  const result = await client.query("review.big");
  assert.deepEqual(result.result, bigResult(2500));
});

// @covers server-runtime-and-protocol: Body-carried query results are bounded by the frame limits
test("a result that fits the body but not the frame fails as a resource error", async (t) => {
  const limits = { ...DEFAULT_PROTOCOL_LIMITS, maxFrameBytes: 256 * 1024 };
  const { connection, query } = await open(t, [QUERY_RESULT_BODY_CAPABILITY], limits);
  const frame = await query("review.big", { count: 5000 });
  assert.equal(frame.envelope.ok, false);
  assert.equal(frame.envelope.error.code, "resource");
  assert.equal(connection.state, "open");
});
