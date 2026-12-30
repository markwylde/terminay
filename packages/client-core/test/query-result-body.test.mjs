import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMAND_RESULT_BODY_CAPABILITY, DEFAULT_PROTOCOL_LIMITS, QUERY_RESULT_BODY_CAPABILITY, decodeFrame, encodeCanonicalJson, encodeFrame,
} from "@terminay/protocol";
import { TerminayClient } from "../dist/index.js";

/** A scripted transport: records what the client sends and plays back frames. */
function createTransport() {
  const frames = [];
  const queued = [];
  let waiter;
  let closed = false;
  return {
    state: "open",
    queuedBytes: 0,
    bufferedBytes: 0,
    frames,
    incoming: {
      [Symbol.asyncIterator]() {
        return {
          next() {
            if (queued.length > 0) return Promise.resolve({ value: queued.shift(), done: false });
            if (closed) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve) => { waiter = resolve; });
          },
          return() {
            closed = true;
            waiter?.({ value: undefined, done: true });
            return Promise.resolve({ value: undefined, done: true });
          },
        };
      },
    },
    open: async () => {},
    async send(frame) { frames.push(decodeFrame(frame)); },
    waitForWritable: async () => {},
    async close() {
      closed = true;
      waiter?.({ value: undefined, done: true });
    },
    onStateChange: () => () => {},
    pushRaw(frame) {
      if (waiter !== undefined) {
        const resolve = waiter;
        waiter = undefined;
        resolve({ value: frame, done: false });
      } else queued.push(frame);
    },
  };
}

async function connected() {
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "body-client" });
  const connecting = client.connect();
  transport.pushRaw(encodeFrame({
    type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "body-client",
    capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "read",
  }));
  await connecting;
  return { client, transport };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function answer(transport, envelope, body) {
  await tick();
  const query = transport.frames.findLast(({ envelope: sent }) => sent.type === "query").envelope;
  transport.pushRaw(encodeFrame({ ...envelope, queryId: query.queryId }, body));
}

const bigResult = { items: Array.from({ length: 2500 }, (_, index) => ({ index, title: `PR ${index} ünïcödé 🚀` })) };

test("the client opts in to body-carried results in its hello", async () => {
  const { client, transport } = await connected();
  const hello = transport.frames.find(({ envelope }) => envelope.type === "client_hello").envelope;
  assert.ok(hello.capabilities.includes(QUERY_RESULT_BODY_CAPABILITY));
  assert.ok(hello.capabilities.includes(COMMAND_RESULT_BODY_CAPABILITY));
  await client.close();
});

test("a result carried in the body is returned exactly as a header result", async () => {
  const { client, transport } = await connected();
  const body = encodeCanonicalJson(bigResult);
  assert.ok(body.byteLength > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes);
  const pending = client.query("review.big");
  await answer(transport, { type: "query_result", ok: true, resultInBody: true, bodyLength: body.byteLength }, body);
  const result = await pending;
  assert.deepEqual(result.result, bigResult);
  assert.equal(result.ok, true);
  assert.equal("resultInBody" in result, false);
  assert.equal("bodyLength" in result, false);
  await client.close();
});

// @covers server-runtime-and-protocol: Body-carried query results are validated on both ends
test("a body that is not UTF-8 fails the query as an invalid response", async () => {
  const { client, transport } = await connected();
  const body = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]);
  const pending = client.query("review.big");
  await answer(transport, { type: "query_result", ok: true, resultInBody: true, bodyLength: body.byteLength }, body);
  await assert.rejects(pending, (error) => error.code === "invalid_response");
  await client.close();
});

test("a body that is not JSON fails the query as an invalid response", async () => {
  const { client, transport } = await connected();
  const body = new TextEncoder().encode("{not json");
  const pending = client.query("review.big");
  await answer(transport, { type: "query_result", ok: true, resultInBody: true, bodyLength: body.byteLength }, body);
  await assert.rejects(pending, (error) => error.code === "invalid_response");
  await client.close();
});

// @covers server-runtime-and-protocol: Body-carried query results are validated on both ends
test("a JSON query with a body but no marker is still rejected", async () => {
  const { client, transport } = await connected();
  const body = encodeCanonicalJson({ ok: true });
  const pending = client.query("review.big");
  await answer(transport, { type: "query_result", ok: true, result: { meta: 1 }, bodyLength: body.byteLength }, body);
  await assert.rejects(pending, (error) => error.code === "invalid_response");
  await client.close();
});

// @covers server-runtime-and-protocol: Large JSON command results travel in the frame body
test("an invalid UTF-8 or JSON command result body fails the request without disconnecting", async () => {
  const { client, transport } = await connected();
  try {
    for (const body of [new Uint8Array([0xff]), new TextEncoder().encode("{not json")]) {
      const pending = client.command("review.big");
      await tick();
      const { commandId, correlationId } = transport.frames.findLast(({ envelope }) => envelope.type === "command").envelope;
      transport.pushRaw(encodeFrame({
        type: "command_result", commandId, correlationId, ok: true, resultInBody: true, bodyLength: body.byteLength,
      }, body));
      await assert.rejects(pending, { code: "invalid_response" });
      assert.equal(client.state, "connected");
    }
  } finally {
    await client.close();
  }
});
