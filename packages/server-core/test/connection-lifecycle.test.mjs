import assert from "node:assert/strict";
import test from "node:test";
import { TerminayClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { decodeFrame, encodeFrame } from "@terminay/protocol";
import { createServerCore, OrderedEventJournal } from "../dist/index.js";

test("closed connections release the server connection limit", async () => {
  const core = createServerCore({
    serverId: "connection-limit-server", serverVersion: "test", capabilities: [], maxConnections: 1,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });
  const firstPair = createInMemoryTransportPair();
  const first = core.accept(firstPair.server);
  const firstTask = first.start();
  const firstClient = new TerminayClient({ transport: firstPair.client, clientId: "first-client" });
  await firstPair.open();
  await firstClient.connect();
  assert.throws(() => core.accept(createInMemoryTransportPair().server), /connection limit/u);
  await firstClient.close();
  await firstTask;

  const secondPair = createInMemoryTransportPair();
  const second = core.accept(secondPair.server);
  const secondTask = second.start();
  const secondClient = new TerminayClient({ transport: secondPair.client, clientId: "second-client" });
  await secondPair.open();
  await secondClient.connect();
  await secondClient.close();
  await secondTask;
});

test("bounded event replay sends event_resync only to clients that advertised the capability", async () => {
  const journal = new OrderedEventJournal({ maxEvents: 1, snapshot: () => ({ revision: journal.revision, cursor: journal.cursor, payload: { hidden: true } }) });
  journal.append("terminal", { value: 1 });
  journal.append("terminal", { value: 2 });
  const core = createServerCore({
    serverId: "resync-capability-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });

  const legacy = await subscribeWithCapabilities(core, [], "legacy-client");
  assert.equal(legacy.result.type, "command_result");
  assert.equal(legacy.result.error?.code, "validation");
  assert.equal(await nextFrameOrTimeout(legacy.iterator), undefined);
  await legacy.transport.close();
  await legacy.task;

  const capable = await subscribeWithCapabilities(core, ["events.resync"], "capable-client");
  assert.equal(capable.result.type, "command_result");
  const resync = await nextFrameOrTimeout(capable.iterator);
  assert.deepEqual(resync, { type: "event_resync", subscriptionId: "subscription", revision: 2, cursor: "2" });
  await capable.transport.close();
  await capable.task;
});

// @covers server-runtime-and-protocol: Oversized subscription events signal resynchronization
test("oversized events resync the subscriber during replay and live delivery", async (t) => {
  const journal = new OrderedEventJournal();
  const large = "x".repeat(64 * 1024);
  journal.append("projection", { topic: "hidden", text: large });
  const replayed = journal.append("projection", { topic: "visible", text: large });
  journal.append("projection", { topic: "visible", text: "after replay gap" });
  const core = createServerCore({
    serverId: "oversized-event-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });
  const subscription = await subscribeFrom(core, ["events.resync"], "oversized-event-client", 0, { topic: "visible" });
  t.after(async () => {
    await subscription.transport.close();
    await subscription.task;
  });
  assert.equal(subscription.result.ok, true);
  const next = () => nextFrameOrTimeout(subscription.iterator, 1_000);
  const resyncFor = ({ revision, cursor }) => ({ type: "event_resync", subscriptionId: "subscription", revision, cursor });
  assert.deepEqual(await next(), resyncFor(replayed));
  assert.equal((await next())?.payload.text, "after replay gap");

  const live = journal.append("projection", { topic: "visible", text: large });
  journal.append("projection", { topic: "visible", text: "after live gap" });
  assert.deepEqual(await next(), resyncFor(live));
  assert.equal((await next())?.payload.text, "after live gap");
});

test("a client cursor from before a server restart resyncs instead of returning no events", async () => {
  // The server restarts: the journal begins again at revision 0 with no events,
  // while the reconnecting client still holds a revision it confirmed before.
  const journal = new OrderedEventJournal();
  const core = createServerCore({
    serverId: "restart-resync-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });

  const pair = createInMemoryTransportPair();
  const connection = core.accept(pair.server);
  const task = connection.start();
  await pair.open();
  const iterator = pair.client.incoming[Symbol.asyncIterator]();
  await pair.client.send(encodeFrame({ type: "client_hello", protocolMin: 1, protocolMax: 1, clientId: "restarted-client", clientVersion: "test", capabilities: ["events.resync"], limits: {} }));
  assert.equal(decodeFrame((await iterator.next()).value).envelope.type, "server_hello");
  await pair.client.send(encodeFrame({
    type: "command", commandId: "subscribe-command", correlationId: "subscribe-correlation", operation: "events.subscribe",
    payload: { subscriptionId: "subscription", event: null, fromRevision: 5 },
  }));
  assert.equal(decodeFrame((await iterator.next()).value).envelope.type, "command_result");
  const frame = await nextFrameOrTimeout(iterator);
  assert.equal(frame?.type, "event_resync", "a cursor ahead of the restarted journal must resync the client");
  assert.equal(frame.revision, 0);
  assert.equal(frame.cursor, "0");
  await pair.client.close();
  await task;
});

// @covers server-runtime-and-protocol: Ordered event replay and resync
test("journal replay from a revision ahead of the journal resyncs at its current revision", async () => {
  const journal = new OrderedEventJournal();
  journal.append("terminal", { value: 1 });
  const ahead = await journal.replay(5);
  assert.equal(ahead.kind, "resync");
  assert.equal(ahead.revision, 1);
  assert.equal(ahead.cursor, "1");
  const caughtUp = await journal.replay(1);
  assert.equal(caughtUp.kind, "events");
  assert.deepEqual(caughtUp.events, []);
});

test("a snapshot below a behind client's revision is rejected", async () => {
  const journal = new OrderedEventJournal({
    maxEvents: 1,
    snapshot: () => ({ revision: 0, cursor: "0", payload: {} }),
  });
  journal.append("terminal", { value: 1 });
  journal.append("terminal", { value: 2 });
  journal.append("terminal", { value: 3 });
  await assert.rejects(Promise.resolve(journal.replay(1)), /snapshot revision is invalid/);
});

// @covers server-runtime-and-protocol: Ordered event replay and resync
test("an ahead client resyncs at the snapshot's revision when a provider is present", async () => {
  const journal = new OrderedEventJournal({
    maxEvents: 1,
    snapshot: () => ({ revision: journal.revision, cursor: journal.cursor, payload: { hidden: true } }),
  });
  journal.append("terminal", { value: 1 });
  journal.append("terminal", { value: 2 });
  const core = createServerCore({
    serverId: "snapshot-resync-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });

  const subscription = await subscribeFrom(core, ["events.resync"], "snapshot-client", 5);
  assert.equal(subscription.result.type, "command_result");
  const resync = await nextFrameOrTimeout(subscription.iterator);
  assert.deepEqual(resync, { type: "event_resync", subscriptionId: "subscription", revision: 2, cursor: "2" });
  await subscription.transport.close();
  await subscription.task;
});

test("a client behind the retained window keeps its own revision as the resync watermark", async () => {
  const journal = new OrderedEventJournal({ maxEvents: 1 });
  journal.append("terminal", { value: 1 });
  journal.append("terminal", { value: 2 });
  journal.append("terminal", { value: 3 });
  const core = createServerCore({
    serverId: "behind-window-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });

  const subscription = await subscribeFrom(core, ["events.resync"], "behind-client", 0);
  assert.equal(subscription.result.type, "command_result");
  const resync = await nextFrameOrTimeout(subscription.iterator);
  assert.deepEqual(resync, { type: "event_resync", subscriptionId: "subscription", revision: 0, cursor: "0" });
  await subscription.transport.close();
  await subscription.task;
});

// @covers server-runtime-and-protocol: Ordered event replay and resync
test("a live event after an ahead resync reaches the client", async () => {
  const journal = new OrderedEventJournal();
  const core = createServerCore({
    serverId: "ahead-live-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });

  const subscription = await subscribeFrom(core, ["events.resync"], "ahead-live-client", 5);
  assert.equal(subscription.result.type, "command_result");
  assert.equal((await nextFrameOrTimeout(subscription.iterator)).type, "event_resync");
  // Activation flips out of replay buffering once the resync frame has been
  // handed off; give that a moment before appending the live event.
  await new Promise((resolve) => setTimeout(resolve, 50));
  journal.append("terminal", { value: 1 });
  const live = await nextFrameOrTimeout(subscription.iterator, 500);
  assert.equal(live?.type, "event");
  assert.equal(live.revision, 1);
  assert.deepEqual(live.payload, { value: 1 });
  await subscription.transport.close();
  await subscription.task;
});

// @covers server-runtime-and-protocol: Connection-scoped failure containment
test("a failed live event send closes the connection without an unhandled rejection", async () => {
  const journal = new OrderedEventJournal();
  const pair = createInMemoryTransportPair();
  let failSends = false;
  const transport = {
    get state() { return pair.server.state; },
    get incoming() { return pair.server.incoming; },
    get queuedBytes() { return pair.server.queuedBytes; },
    get bufferedBytes() { return pair.server.bufferedBytes; },
    open: (signal) => pair.server.open(signal),
    send: (frame, options) => failSends
      ? Promise.reject(new Error("simulated disconnected event stream"))
      : pair.server.send(frame, options),
    waitForWritable: (requiredBytes, signal) => pair.server.waitForWritable(requiredBytes, signal),
    close: (reason, options) => pair.server.close(reason, options),
    onStateChange: (listener) => pair.server.onStateChange(listener),
  };
  const core = createServerCore({
    serverId: "event-send-failure-server", serverVersion: "test", capabilities: [], eventJournal: journal,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });
  const connection = core.accept(transport);
  const task = connection.start();
  await pair.client.open();
  const iterator = pair.client.incoming[Symbol.asyncIterator]();
  await pair.client.send(encodeFrame({
    type: "client_hello", protocolMin: 1, protocolMax: 1, clientId: "event-client", clientVersion: "test", capabilities: ["events.resync"], limits: {},
  }));
  assert.equal(decodeFrame((await iterator.next()).value).envelope.type, "server_hello");
  await pair.client.send(encodeFrame({
    type: "command", commandId: "subscribe-command", correlationId: "subscribe-correlation", operation: "events.subscribe",
    payload: { subscriptionId: "subscription", event: null, fromRevision: 0 },
  }));
  const subscriptionResult = decodeFrame((await iterator.next()).value).envelope;
  assert.equal(subscriptionResult.type, "command_result");
  assert.equal(subscriptionResult.ok, true);
  await new Promise((resolve) => setImmediate(resolve));

  failSends = true;
  journal.append("activity", { status: "working" });

  await task;
  assert.equal(connection.state, "closed");
});

test("unknown feature projections resync without entering the fatal control queue", async () => {
  const journal = new OrderedEventJournal();
  const pair = createInMemoryTransportPair();
  let blocked = false;
  let release = () => undefined;
  let gate = Promise.resolve();
  const serverTransport = new Proxy(pair.server, {
    get(target, property) {
      if (property === "waitForWritable") return async (requiredBytes, signal) => {
        if (blocked) await gate;
        return target.waitForWritable(requiredBytes, signal);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const core = createServerCore({
    serverId: "generic-projection-server",
    serverVersion: "test",
    capabilities: [],
    eventJournal: journal,
    queries: { "workspace.ping": () => ({ ok: true }) },
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read" }),
  });
  const connection = core.accept(serverTransport);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "projection-client", capabilities: ["events.resync"] });
  let subscription;
  let resyncs = 0;
  try {
    await pair.open();
    await client.connect();
    subscription = await client.subscribe("future-feature");
    subscription.onResync(() => { resyncs += 1; });
    blocked = true;
    gate = new Promise((resolve) => { release = resolve; });

    for (let revision = 0; revision < 2_000; revision += 1) {
      journal.append("future-feature", { revision });
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(connection.state, "open");

    blocked = false;
    release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(resyncs, 1);
    assert.deepEqual((await client.query("workspace.ping")).result, { ok: true });
  } finally {
    release();
    await subscription?.unsubscribe().catch(() => undefined);
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
  }
});

async function subscribeWithCapabilities(core, capabilities, clientId) {
  return subscribeFrom(core, capabilities, clientId, 0);
}

async function subscribeFrom(core, capabilities, clientId, fromRevision, selector) {
  const pair = createInMemoryTransportPair();
  const connection = core.accept(pair.server);
  const task = connection.start();
  await pair.open();
  const iterator = pair.client.incoming[Symbol.asyncIterator]();
  await pair.client.send(encodeFrame({ type: "client_hello", protocolMin: 1, protocolMax: 1, clientId, clientVersion: "test", capabilities, limits: {} }));
  const hello = decodeFrame((await iterator.next()).value).envelope;
  assert.equal(hello.type, "server_hello");
  await pair.client.send(encodeFrame({
    type: "command", commandId: "subscribe-command", correlationId: "subscribe-correlation", operation: "events.subscribe",
    payload: { subscriptionId: "subscription", event: null, fromRevision, ...(selector === undefined ? {} : { payload: selector }) },
  }));
  const result = decodeFrame((await iterator.next()).value).envelope;
  return { iterator, task, transport: pair.client, result };
}

async function nextFrameOrTimeout(iterator, timeout = 25) {
  const result = await Promise.race([
    iterator.next(),
    new Promise((resolve) => setTimeout(() => resolve({ done: true }), timeout)),
  ]);
  return result.done ? undefined : decodeFrame(result.value).envelope;
}

function handshakeCore(authenticate) {
  return createServerCore({
    serverId: "handshake-server", serverVersion: "test", capabilities: [],
    authenticate: authenticate ?? (({ hello }) => ({ clientId: hello.clientId, authScope: "read" })),
  });
}

test("the handshake observer hears the hello and then the open connection", async () => {
  const stages = [];
  const pair = createInMemoryTransportPair();
  const connection = handshakeCore().accept(pair.server, {
    onHandshake: (stage) => { stages.push(stage); throw new Error("an observer that fails"); },
    onClosed: () => stages.push("closed"),
  });
  const task = connection.start();
  await pair.open();
  assert.deepEqual(stages, []);
  const client = new TerminayClient({ transport: pair.client, clientId: "handshake-client" });
  await client.connect();
  // The client has the answer a moment before the server's send settles.
  for (let turn = 0; stages.length < 2 && turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(stages, ["hello-received", "opened"]);
  await client.close();
  await task;
  assert.deepEqual(stages, ["hello-received", "opened", "closed"]);
});

test("a refused hello, and one whose connection closes while it is answered, never open", async () => {
  for (const authenticate of [
    () => { throw new Error("refused"); },
    async ({ hello }) => { await closeIt(); return { clientId: hello.clientId, authScope: "read" }; },
  ]) {
    const stages = [];
    const pair = createInMemoryTransportPair();
    const connection = handshakeCore(authenticate).accept(pair.server, {
      onHandshake: (stage) => stages.push(stage),
      onClosed: () => stages.push("closed"),
    });
    closeIt = () => connection.close();
    const task = connection.start().catch(() => undefined);
    await pair.open();
    const client = new TerminayClient({ transport: pair.client, clientId: "handshake-client" });
    await client.connect().then(() => assert.fail("must not connect"), () => undefined);
    await task;
    assert.deepEqual(stages, ["hello-received", "closed"]);
  }
});
let closeIt = async () => undefined;
