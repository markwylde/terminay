import assert from "node:assert/strict";
import test from "node:test";
import { connectWithCompatibility, TerminayClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { decodeFrame, encodeFrame, PROTOCOL_MAX_VERSION, PROTOCOL_MIN_VERSION } from "@terminay/protocol";
import { createServerCore } from "../dist/index.js";

const TIMEOUT = Symbol("timeout");

function within(promise, ms = 2000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), ms); }),
  ]).finally(() => clearTimeout(timer));
}

const hello = (protocolMin, protocolMax) => encodeFrame({
  type: "client_hello", protocolMin, protocolMax, clientId: "old-client",
  clientVersion: "test", capabilities: [], limits: {},
});

function createCore(overrides = {}) {
  const seen = { opened: 0, dispatched: 0 };
  const core = createServerCore({
    serverId: "incompatible-hello-server", serverVersion: "test", capabilities: [],
    authenticate: ({ hello: clientHello }) => ({ clientId: clientHello.clientId, authScope: "read" }),
    onConnectionOpened: () => { seen.opened += 1; },
    queries: { "probe.ping": () => { seen.dispatched += 1; return { ok: true }; } },
    ...overrides,
  });
  return { core, seen };
}

async function startConnection(core) {
  const pair = createInMemoryTransportPair();
  const diagnostics = [];
  const connection = core.accept(pair.server, {
    onDeliveryDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
  });
  const task = connection.start().then(() => "resolved", (error) => error);
  await pair.open();
  const iterator = pair.client.incoming[Symbol.asyncIterator]();
  return { pair, connection, task, iterator, diagnostics };
}

async function expectOnlyReplyThenClose({ pair, connection, task, iterator, diagnostics }, check) {
  try {
    const first = await within(iterator.next());
    assert.notEqual(first, TIMEOUT, "the server answered the hello with silence");
    assert.equal(first.done, false, "the server closed the socket without answering the hello");
    check(decodeFrame(first.value).envelope);

    // An unauthorized close ends the peer's stream with an error, a normal close
    // ends it; either way the socket is closed.
    const next = await within(iterator.next().catch((error) => ({ done: true, error })));
    assert.notEqual(next, TIMEOUT, "the socket was left open after refusing the hello");
    assert.equal(next.done, true, "no frame may follow the refusal");
    assert.equal(await within(task), "resolved", "the connection must end cleanly, not throw");
    assert.equal(connection.state, "closed");
    assert.equal(
      diagnostics.filter((diagnostic) => diagnostic.phase === "closed").length, 1,
      `a refused connection is reported closed once, got ${JSON.stringify(diagnostics)}`,
    );
  } finally {
    await pair.client.close().catch(() => undefined);
    await within(task);
  }
}

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
for (const [label, protocolMin, protocolMax] of [
  ["a client that only speaks an older protocol", 0, 0],
  ["a client that only speaks a future protocol", PROTOCOL_MAX_VERSION + 1, PROTOCOL_MAX_VERSION + 5],
]) {
  test(`${label} is answered with incompatible_version and the connection is closed`, async () => {
    const { core } = createCore();
    const started = await startConnection(core);
    await started.pair.client.send(hello(protocolMin, protocolMax));
    await expectOnlyReplyThenClose(started, (envelope) => {
      assert.equal(envelope.type, "incompatible_version");
      assert.equal(envelope.supportedMin, PROTOCOL_MIN_VERSION);
      assert.equal(envelope.supportedMax, PROTOCOL_MAX_VERSION);
      assert.equal(envelope.requestedMin, protocolMin);
      assert.equal(envelope.requestedMax, protocolMax);
      assert.equal(envelope.error.code, "incompatible");
    });
  });
}

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
test("an inverted hello protocol range is answered with a validation error and the connection is closed", async () => {
  const { core } = createCore();
  const started = await startConnection(core);
  await started.pair.client.send(hello(3, 2));
  await expectOnlyReplyThenClose(started, (envelope) => {
    assert.equal(envelope.type, "error");
    assert.equal(envelope.error.code, "validation");
  });
});

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
test("an unauthenticated client with an incompatible range learns only that it is unauthorized", async () => {
  const { core } = createCore({ authenticate: () => { throw new Error("bad credentials"); } });
  const started = await startConnection(core);
  await started.pair.client.send(hello(0, 0));
  await expectOnlyReplyThenClose(started, (envelope) => {
    assert.equal(envelope.type, "error");
    assert.equal(envelope.error.code, "unauthorized");
    assert.equal(envelope.error.supportedMin, undefined);
    assert.equal(envelope.error.supportedMax, undefined);
  });
});

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
test("nothing runs behind a refused hello and its connection slot is released", async () => {
  const { core, seen } = createCore({ maxConnections: 1 });
  const started = await startConnection(core);
  await started.pair.client.send(hello(0, 0));
  await started.pair.client.send(encodeFrame({ type: "query", queryId: "q-1", operation: "probe.ping", payload: {} }));
  await expectOnlyReplyThenClose(started, (envelope) => assert.equal(envelope.type, "incompatible_version"));
  assert.equal(seen.opened, 0, "a refused hello must not be reported as an opened connection");
  assert.equal(seen.dispatched, 0, "no operation may run behind a refused hello");
  assert.equal(started.connection.client, undefined);

  const next = await startConnection(core);
  try {
    await next.pair.client.send(hello(PROTOCOL_MIN_VERSION, PROTOCOL_MAX_VERSION));
    const reply = await within(next.iterator.next());
    assert.notEqual(reply, TIMEOUT);
    assert.equal(decodeFrame(reply.value).envelope.type, "server_hello");
  } finally {
    await next.pair.client.close().catch(() => undefined);
    await within(next.task);
  }
});

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
for (const [label, overrides, protocolRange] of [
  ["an incompatible hello", {}, [0, 0]],
  ["a hello that fails authentication", { authenticate: () => { throw new Error("bad credentials"); } }, [1, 1]],
]) {
  test(`a peer that drops while the refusal of ${label} is written still ends the connection cleanly`, async () => {
    const { core } = createCore(overrides);
    const pair = createInMemoryTransportPair();
    const diagnostics = [];
    const connection = core.accept(pair.server, {
      onDeliveryDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    });
    const task = connection.start().then(() => "resolved", (error) => error);
    await pair.open();
    // The transport itself fails mid-write, as a reset socket would, so its
    // inbound side also ends with an error.
    pair.server.send = async () => {
      pair.server.fail({ code: "unavailable", message: "peer reset" });
      throw new Error("peer reset");
    };
    try {
      await pair.client.send(hello(...protocolRange));
      const outcome = await within(task);
      assert.notEqual(outcome, TIMEOUT, "the connection did not end after the peer dropped");
      assert.equal(outcome, "resolved", `a failed refusal must not reject start(), got ${outcome}`);
      assert.equal(connection.state, "closed");
      assert.equal(
        diagnostics.filter((diagnostic) => diagnostic.phase === "closed").length, 1,
        `a refused connection is reported closed once, got ${JSON.stringify(diagnostics)}`,
      );
    } finally {
      await pair.client.close().catch(() => undefined);
      await within(task);
    }
  });
}

// @covers server-runtime-and-protocol: Refused client hellos are answered and closed
test("a real client classifies the refusal as incompatible even though the server closes right after it", async () => {
  const { core } = createCore();
  const pair = createInMemoryTransportPair();
  const connection = core.accept(pair.server);
  const task = connection.start().then(() => "resolved", (error) => error);
  // Stand in for a client build that only speaks a future protocol by
  // rewriting the range in the hello it sends.
  const futureTransport = new Proxy(pair.client, {
    get(target, property) {
      if (property === "send") {
        return (frame, options) => {
          const { envelope, body } = decodeFrame(frame);
          if (envelope.type !== "client_hello") return target.send(frame, options);
          return target.send(encodeFrame({
            ...envelope, protocolMin: PROTOCOL_MAX_VERSION + 1, protocolMax: PROTOCOL_MAX_VERSION + 1,
          }, body), options);
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const client = new TerminayClient({ transport: futureTransport, clientId: "future-client" });
  try {
    await pair.open();
    const result = await within(connectWithCompatibility(client));
    assert.notEqual(result, TIMEOUT, "the client never learned the outcome of its hello");
    assert.equal(result.compatibility.state, "incompatible");
    assert.equal(result.compatibility.reason, "protocol");
    assert.deepEqual(result.compatibility.serverProtocol, { minimum: PROTOCOL_MIN_VERSION, maximum: PROTOCOL_MAX_VERSION });
    assert.equal(await within(task), "resolved");
  } finally {
    await client.close().catch(() => undefined);
    await within(task);
  }
});
