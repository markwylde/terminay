import test from "node:test";
import assert from "node:assert/strict";
import { decodeFrame, encodeFrame, DEFAULT_PROTOCOL_LIMITS, MAX_ID_LENGTH } from "@terminay/protocol";
import { ClientDisconnectedError, FileObservationClient, createHostCapabilityProvider, TerminayClient } from "../dist/index.js";

test("host capabilities are normalized and enforced", () => {
  const host = createHostCapabilityProvider({ clipboard: true, nativeWindows: false });
  assert.equal(host.has("clipboard"), true);
  assert.equal(host.has("nativeWindows"), false);
  assert.throws(() => host.require("nativeWindows"), /unavailable/);
});

function createTransport() {
  const frames = [];
  const queued = [];
  let waiter;
  let waiterReject;
  let closed = false;
  let incomingError;
  const closeReasons = [];

  const incoming = {
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (incomingError !== undefined) return Promise.reject(incomingError);
          if (queued.length > 0) return Promise.resolve({ value: queued.shift(), done: false });
          if (closed) return Promise.resolve({ value: undefined, done: true });
          return new Promise((resolve, reject) => { waiter = resolve; waiterReject = reject; });
        },
        return() {
          closed = true;
          waiter?.({ value: undefined, done: true });
          waiter = undefined;
          waiterReject = undefined;
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };

  return {
    state: "open",
    incoming,
    queuedBytes: 0,
    bufferedBytes: 0,
    frames,
    closeReasons,
    open: async () => {},
    async send(frame, options = {}) {
      if (options.signal?.aborted) throw options.signal.reason ?? new DOMException("The operation was aborted", "AbortError");
      frames.push(decodeFrame(frame));
    },
    waitForWritable: async () => {},
    async close(reason) {
      closeReasons.push(reason);
      closed = true;
      waiter?.({ value: undefined, done: true });
      waiter = undefined;
      waiterReject = undefined;
    },
    onStateChange: () => () => {},
		end() {
			closed = true;
			waiter?.({ value: undefined, done: true });
			waiter = undefined;
			waiterReject = undefined;
		},
    fail(error) {
      incomingError = error;
      waiterReject?.(error);
      waiter = undefined;
      waiterReject = undefined;
    },
    push(envelope) {
      this.pushRaw(encodeFrame(envelope, new Uint8Array(), DEFAULT_PROTOCOL_LIMITS));
    },
    pushRaw(frame) {
      if (waiter !== undefined) {
        const resolve = waiter;
        waiter = undefined;
        resolve({ value: frame, done: false });
      } else {
        queued.push(frame);
      }
    },
  };
}

// @covers server-runtime-and-protocol: Stale-state handling on transport loss
test("disconnect marks confirmed state stale and a fresh client resumes subscriptions from its watermark", async () => {
	const first = await connectedClient();
	first.transport.push({
		type: "event",
		subscriptionId: "unrouted",
		revision: 7,
		cursor: "7",
		event: "workspace.changed",
		payload: {},
	});
	await new Promise((resolve) => setImmediate(resolve));
	first.transport.end();
	await new Promise((resolve) => setImmediate(resolve));

	assert.deepEqual(
		{
			state: first.client.snapshot.state,
			stale: first.client.snapshot.stale,
			revision: first.client.snapshot.revision,
			cursor: first.client.snapshot.cursor,
		},
		{ state: "stale", stale: true, revision: 7, cursor: "7" },
	);
	await assert.rejects(first.client.command("workspace.mutate"), /not connected/u);

	const secondTransport = createTransport();
	const secondClient = new TerminayClient({
		transport: secondTransport,
		clientId: "test-client-reconnected",
		initialWatermark: { revision: 7, cursor: "7" },
	});
	assert.notEqual(secondTransport, first.transport);
	const connecting = secondClient.connect();
	secondTransport.push({
		type: "server_hello",
		protocolVersion: 1,
		serverId: "server-1",
		serverVersion: "test",
		clientId: "test-client-reconnected",
		capabilities: [],
		limits: DEFAULT_PROTOCOL_LIMITS,
		authScope: "write",
	});
	await connecting;
	const subscribing = secondClient.subscribe("workspace.changed", {
		subscriptionId: "workspace-resume",
	});
	const subscribeFrame = secondTransport.frames.find(
		({ envelope }) =>
			envelope.type === "command" && envelope.operation === "events.subscribe",
	);
	assert.deepEqual(subscribeFrame.envelope.payload, {
		subscriptionId: "workspace-resume",
		event: "workspace.changed",
		fromRevision: 7,
		cursor: "7",
	});
	secondTransport.push({
		type: "command_result",
		commandId: subscribeFrame.envelope.commandId,
		correlationId: subscribeFrame.envelope.correlationId,
		ok: true,
		result: { subscriptionId: "workspace-resume" },
	});
	await subscribing;
	await secondClient.close();
});

for (const [name, interrupt] of [
  ["completion", (transport) => transport.end()],
  ["error", (transport) => transport.fail(new Error("reader failed"))],
]) {
  // @covers terminal-stream-congestion-and-recovery: Protocol liveness is transport-generation liveness
  test(`unexpected incoming ${name} terminalizes the owned transport exactly once`, async () => {
    const { client, transport } = await connectedClient();

    interrupt(transport);
    await new Promise((resolve) => setImmediate(resolve));
    await client.close();

    assert.equal(client.snapshot.state, "closed");
    assert.equal(transport.closeReasons.length, 1);
    assert.equal(transport.closeReasons[0]?.code, "unavailable");
    assert.notEqual(transport.closeReasons[0]?.code, "normal");
  });
}

test("a reconnect watermark must be canonical and internally consistent", () => {
	for (const initialWatermark of [
		{ revision: -1, cursor: "-1" },
		{ revision: 4, cursor: "3" },
		{ revision: 4, cursor: "workspace-secret" },
	]) {
		assert.throws(
			() => new TerminayClient({ transport: createTransport(), initialWatermark }),
			/initial connection watermark is invalid/u,
		);
	}
});

async function connectedClient(clientId = "test-client") {
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId });
  const connecting = client.connect();
  transport.push({
    type: "server_hello",
    protocolVersion: 1,
    serverId: "server-1",
    serverVersion: "test",
    clientId,
    capabilities: [],
    limits: DEFAULT_PROTOCOL_LIMITS,
    authScope: "write",
  });
  await connecting;
  return { client, transport };
}

for (const length of [1, MAX_ID_LENGTH - 2, MAX_ID_LENGTH - 1, MAX_ID_LENGTH]) {
  // @covers server-runtime-and-protocol: Connection-scoped concurrent command idempotency
  test(`command IDs are valid on the wire with a ${length}-character client ID`, async (t) => {
    const { client, transport } = await connectedClient("c".repeat(length));
    t.after(() => client.close());

    async function send(commandId) {
      const pending = client.commandWithBody("workspace.mutate", {}, Uint8Array.of(1), { commandId });
      const { envelope } = transport.frames.at(-1);
      assert.equal(envelope.type, "command");
      transport.push({ type: "command_result", commandId: envelope.commandId, correlationId: envelope.correlationId, ok: true });
      await pending;
      return envelope.commandId;
    }

    const explicitId = "custom:".padEnd(MAX_ID_LENGTH, "x");
    assert.equal(await send(explicitId), explicitId);

    const generatedIds = new Set();
    // Cross the rollover from z to 10 in the base-36 counter.
    for (let index = 0; index < 37; index += 1) {
      const commandId = await send();
      assert.ok(commandId.length <= MAX_ID_LENGTH);
      assert.ok(!generatedIds.has(commandId), `reused command ID ${commandId}`);
      generatedIds.add(commandId);
    }
  });
}

test("live terminal presentation does not move the durable connection watermark backwards", async () => {
  const { client, transport } = await connectedClient();
  transport.push({
    type: "event",
    subscriptionId: "unrouted",
    revision: 7,
    cursor: "7",
    event: "workspace.changed",
    payload: {},
  });
  transport.push({
    type: "event",
    subscriptionId: "unrouted",
    revision: 6,
    cursor: "6",
    event: "terminal",
    payload: { type: "output", attachmentId: "attachment-a" },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(client.snapshot.revision, 7);
  assert.equal(client.snapshot.cursor, "7");
  await client.close();
});

test("aborting an accepted command sends one validated cancel frame for its correlation", async () => {
  const { client, transport } = await connectedClient();
  const controller = new AbortController();
  const command = client.command("workspace.slow", {}, { signal: controller.signal });
  const commandFrame = transport.frames.find(({ envelope }) => envelope.type === "command");
  assert.ok(commandFrame);

  controller.abort();
  await assert.rejects(command, (error) => error?.name === "AbortError");

  const cancelFrames = transport.frames.filter(({ envelope }) => envelope.type === "cancel");
  assert.equal(cancelFrames.length, 1);
  assert.deepEqual(cancelFrames[0].envelope, {
    type: "cancel",
    correlationId: commandFrame.envelope.correlationId,
    reason: "client-abort",
  });
  await client.close();
});

test("a pre-aborted command does not send a command or cancel frame", async () => {
  const { client, transport } = await connectedClient();
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(client.command("workspace.never", {}, { signal: controller.signal }), (error) => error?.name === "AbortError");
  assert.deepEqual(transport.frames.filter(({ envelope }) => envelope.type === "command" || envelope.type === "cancel"), []);
  await client.close();
});

test("a response that wins before abort does not produce a cancel frame", async () => {
  const { client, transport } = await connectedClient();
  const controller = new AbortController();
  const command = client.command("workspace.fast", {}, { signal: controller.signal });
  const commandFrame = transport.frames.find(({ envelope }) => envelope.type === "command");
  assert.ok(commandFrame);

  transport.push({ type: "command_result", commandId: commandFrame.envelope.commandId, correlationId: commandFrame.envelope.correlationId, ok: true, result: { done: true } });
  assert.equal((await command).result.done, true);
  controller.abort();
  await Promise.resolve();
  assert.equal(transport.frames.some(({ envelope }) => envelope.type === "cancel"), false);
  await client.close();
});

test("an in-flight web terminal write becomes outcome-unknown when its WebRTC client disconnects", async () => {
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "web-webrtc-reproduction" });
  const connecting = client.connect();
  transport.push({
    type: "server_hello",
    protocolVersion: 1,
    serverId: "server-1",
    serverVersion: "test",
    clientId: "web-webrtc-reproduction",
    capabilities: [],
    limits: DEFAULT_PROTOCOL_LIMITS,
    authScope: "write",
  });
  await connecting;

  const pendingWrite = client.command("terminal.write", {
    attachmentId: "attachment-mobile",
    bytes: [97],
  });
  const sentWrite = transport.frames.find(
    ({ envelope }) => envelope.type === "command" && envelope.operation === "terminal.write",
  );
  assert.ok(sentWrite, "the terminal write reached the transport before it disconnected");

  transport.end();

  await assert.rejects(pendingWrite, (error) => {
    assert.equal(error?.name, "CommandOutcomeUnknownError");
    assert.equal(error?.message, `command outcome is unknown: ${sentWrite.envelope.commandId}`);
    assert.match(error?.commandId ?? "", /^web-webrtc-reproduction-/);
    return true;
  });
});

test("subscription buffers an initial replay until its caller attaches a listener", async () => {
  const { client, transport } = await connectedClient();
  const subscribing = client.subscribe("agent", { subscriptionId: "agent-subscription" });
  const subscribeFrame = transport.frames.find(({ envelope }) => envelope.type === "command" && envelope.operation === "events.subscribe");
  assert.ok(subscribeFrame);
  transport.push({ type: "command_result", commandId: subscribeFrame.envelope.commandId, correlationId: subscribeFrame.envelope.correlationId, ok: true, result: { subscriptionId: "agent-subscription" } });
  transport.push({ type: "event", subscriptionId: "agent-subscription", revision: 2, cursor: "2", event: "agent", payload: { revision: 2 } });
  const subscription = await subscribing;
  await new Promise((resolve) => setImmediate(resolve));
  const received = [];
  subscription.onEvent((event) => received.push(event.revision));
  assert.deepEqual(received, [2]);
  await client.close();
});

test("subscription exposes an explicit bounded-replay resync signal", async () => {
  const { client, transport } = await connectedClient();
  const subscribing = client.subscribe("agent", { subscriptionId: "agent-resync" });
  const subscribeFrame = transport.frames.find(({ envelope }) => envelope.type === "command" && envelope.operation === "events.subscribe");
  assert.ok(subscribeFrame);
  transport.push({ type: "command_result", commandId: subscribeFrame.envelope.commandId, correlationId: subscribeFrame.envelope.correlationId, ok: true, result: { subscriptionId: "agent-resync" } });
  const subscription = await subscribing;
  const received = [];
  const remove = subscription.onResync((resync) => received.push(resync));
  transport.push({ type: "event_resync", subscriptionId: "agent-resync", revision: 8, cursor: "8" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(received, [{ subscriptionId: "agent-resync", revision: 8, cursor: "8" }]);
  assert.equal(client.snapshot.stale, true);
  const late = [];
  subscription.onResync((resync) => late.push(resync));
  assert.deepEqual(late, [{ subscriptionId: "agent-resync", revision: 8, cursor: "8" }]);
  // A resync notice reports a hole in history. It is not the end of the
  // stream, and a listener registered after one is a real listener.
  //
  // This previously asserted the opposite: that events stopped and later
  // notices were ignored. No consumer ever honoured the re-subscribe contract
  // that would have made silence safe, so in practice one congested projection
  // lane left a subscription permanently deaf while the connection still
  // reported itself connected.
  const events = [];
  subscription.onEvent((event) => events.push(event.revision));
  transport.push({ type: "event", subscriptionId: "agent-resync", revision: 9, cursor: "9", event: "agent", payload: { revision: 9 } });
  transport.push({ type: "event_resync", subscriptionId: "agent-resync", revision: 10, cursor: "10" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, [9], "live events continue past a resync notice");
  assert.deepEqual(received, [
    { subscriptionId: "agent-resync", revision: 8, cursor: "8" },
    { subscriptionId: "agent-resync", revision: 10, cursor: "10" },
  ], "every hole is reported, not only the first");
  remove();
  await client.close();
});

/**
 * The freeze this pins.
 *
 * One congested projection lane made the server replace a backlog with a single
 * `event_resync` marker. The client latched on that marker and never cleared
 * it, which silently disabled the subscription three ways at once: live events
 * were dropped, later markers were ignored, and `onEvent` returned a phantom
 * disposer without registering the listener.
 *
 * The workspace therefore refreshed exactly once and then never saw another
 * change, so a terminal created afterwards never appeared; and a terminal panel
 * that correctly detected congestion and re-attached wired its listener into
 * nothing. The connection reported itself connected throughout, because nothing
 * had failed. Only a reload recovered it.
 */
test("a resynchronized subscription keeps delivering to listeners registered afterwards", async () => {
  const { client, transport } = await connectedClient();
  const subscribing = client.subscribe("workspace.changed", { subscriptionId: "resync-liveness" });
  const subscribeFrame = transport.frames.find(({ envelope }) => envelope.type === "command" && envelope.operation === "events.subscribe");
  assert.ok(subscribeFrame);
  transport.push({ type: "command_result", commandId: subscribeFrame.envelope.commandId, correlationId: subscribeFrame.envelope.correlationId, ok: true, result: { subscriptionId: "resync-liveness" } });
  const subscription = await subscribing;

  transport.push({ type: "event_resync", subscriptionId: "resync-liveness", revision: 4, cursor: "4" });
  await new Promise((resolve) => setImmediate(resolve));

  // The panel re-attaching after congestion registers here. It must be wired up.
  const seen = [];
  const remove = subscription.onEvent((event) => seen.push(event.revision));
  assert.equal(typeof remove, "function");

  transport.push({ type: "event", subscriptionId: "resync-liveness", revision: 5, cursor: "5", event: "workspace.changed", payload: { revision: 5 } });
  transport.push({ type: "event", subscriptionId: "resync-liveness", revision: 6, cursor: "6", event: "workspace.changed", payload: { revision: 6 } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [5, 6], "a subscription is never permanently deafened by a resync");

  // And the disposer is real, not a no-op standing in for a registration that
  // never happened.
  remove();
  transport.push({ type: "event", subscriptionId: "resync-liveness", revision: 7, cursor: "7", event: "workspace.changed", payload: { revision: 7 } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [5, 6]);
  await client.close();
});

test("subscription unsubscribe after client close is local and idempotent", async () => {
  const { client, transport } = await connectedClient();
  const subscribing = client.subscribe("workspace.changed", { subscriptionId: "workspace-subscription" });
  const subscribeFrame = transport.frames.find(({ envelope }) => envelope.type === "command" && envelope.operation === "events.subscribe");
  assert.ok(subscribeFrame);
  transport.push({ type: "command_result", commandId: subscribeFrame.envelope.commandId, correlationId: subscribeFrame.envelope.correlationId, ok: true, result: { subscriptionId: "workspace-subscription" } });
  const subscription = await subscribing;

  await client.close();
  await assert.doesNotReject(subscription.unsubscribe());
  await assert.doesNotReject(subscription.unsubscribe());

  assert.equal(
    transport.frames.some(({ envelope }) => envelope.type === "command" && envelope.operation === "events.unsubscribe"),
    false,
  );
});

test("file observation stop cleanup suppresses expected disconnect failures", async () => {
  const client = new FileObservationClient({
    query: async () => null,
    command: async () => {
      throw new ClientDisconnectedError();
    },
    subscribeEvents: async () => () => {},
  });

  await assert.doesNotReject(client.stopWatch("watch-a"));
  await assert.doesNotReject(client.cancelFolderSize("size-a"));
});

test("an unbounded ready frame stream yields to timers", async () => {
  const hello = encodeFrame({
    type: "server_hello",
    protocolVersion: 1,
    serverId: "server",
    serverVersion: "test",
    clientId: "client",
    capabilities: [],
    limits: DEFAULT_PROTOCOL_LIMITS,
    authScope: "write",
  }, new Uint8Array(), DEFAULT_PROTOCOL_LIMITS);
  const event = encodeFrame({
    type: "event",
    subscriptionId: "missing",
    revision: 1,
    cursor: "1",
    event: "test",
    payload: {},
  }, new Uint8Array(), DEFAULT_PROTOCOL_LIMITS);
  let first = true;
  let closed = false;
  const transport = {
    state: "open",
    incoming: {
      [Symbol.asyncIterator]() {
        return {
          next: async () => {
            if (closed) return { done: true, value: undefined };
            const value = first ? hello : event;
            first = false;
            return { done: false, value };
          },
        };
      },
    },
    queuedBytes: 0,
    bufferedBytes: 0,
    open: async () => {},
    send: async () => {},
    waitForWritable: async () => {},
    close: async () => { closed = true },
    onStateChange: () => () => {},
  };
  const client = new TerminayClient({ transport, clientId: "client" });
  await client.connect();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("reader starved the timer")), 250);
    setTimeout(() => {
      clearTimeout(timeout);
      resolve();
    }, 0);
  });
  await client.close();
});

async function subscribed(client, transport, subscriptionId) {
  const subscribing = client.subscribe("workspace.changed", { subscriptionId });
  const frame = transport.frames.find(({ envelope }) => envelope.type === "command" && envelope.operation === "events.subscribe" && envelope.payload.subscriptionId === subscriptionId);
  assert.ok(frame);
  transport.push({ type: "command_result", commandId: frame.envelope.commandId, correlationId: frame.envelope.correlationId, ok: true, result: { subscriptionId } });
  return subscribing;
}

/**
 * Issue #758. Listeners ran inside the reader's try with no guard of their
 * own, so one listener that threw on an unexpected payload was treated as a
 * broken transport: the client went stale, every pending request was rejected
 * and every subscription was dropped.
 */
// @covers server-runtime-and-protocol: A failing client listener stays local to that listener
test("a throwing event listener does not disconnect the client", async () => {
  const reported = [];
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "test-client", onListenerError: (error, context) => reported.push({ message: error.message, context }) });
  const connecting = client.connect();
  transport.push({ type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "test-client", capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "write" });
  await connecting;

  const faulty = await subscribed(client, transport, "faulty");
  const healthy = await subscribed(client, transport, "healthy");
  const faultySiblings = [];
  const healthyEvents = [];
  faulty.onEvent(() => { throw new Error("listener exploded"); });
  faulty.onEvent((event) => faultySiblings.push(event.revision));
  healthy.onEvent((event) => healthyEvents.push(event.revision));

  const querying = client.query("workspace.read").then((value) => ({ value }), (error) => ({ error }));
  const queryFrame = transport.frames.find(({ envelope }) => envelope.type === "query" && envelope.operation === "workspace.read");
  assert.ok(queryFrame);

  transport.push({ type: "event", subscriptionId: "faulty", revision: 3, cursor: "3", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(client.snapshot.state, "connected", `the client stays connected (error: ${client.snapshot.error?.message}, cause: ${client.snapshot.error?.cause?.message})`);
  assert.equal(client.snapshot.error, undefined);
  assert.deepEqual(faultySiblings, [3], "later listeners on the same subscription still run");

  transport.push({ type: "query_result", queryId: queryFrame.envelope.queryId, ok: true, result: { ok: true } });
  const outcome = await querying;
  assert.equal(outcome.error, undefined, "pending requests are not rejected");
  assert.deepEqual(outcome.value.result, { ok: true }, "pending requests still resolve");

  transport.push({ type: "event", subscriptionId: "healthy", revision: 4, cursor: "4", event: "workspace.changed", payload: {} });
  transport.push({ type: "event", subscriptionId: "faulty", revision: 5, cursor: "5", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(healthyEvents, [4], "other subscriptions keep delivering");
  assert.deepEqual(faultySiblings, [3, 5], "the faulty subscription keeps delivering");
  assert.deepEqual(reported.map(({ message, context }) => [message, context.kind, context.subscriptionId]), [
    ["listener exploded", "event", "faulty"],
    ["listener exploded", "event", "faulty"],
  ], "the listener's failure is reported, not swallowed");
  await client.close();
});

// @covers server-runtime-and-protocol: A failing client listener stays local to that listener
test("throwing resync and state-change listeners do not disconnect the client", async () => {
  const reported = [];
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "test-client", onListenerError: (_error, context) => reported.push(context.kind) });
  const connecting = client.connect();
  transport.push({ type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "test-client", capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "write" });
  await connecting;
  const subscription = await subscribed(client, transport, "resyncing");
  const events = [];
  subscription.onEvent((event) => events.push(event.revision));
  subscription.onResync(() => { throw new Error("resync listener exploded"); });
  client.onStateChange(() => { throw new Error("state listener exploded"); });

  transport.push({ type: "event_resync", subscriptionId: "resyncing", revision: 8, cursor: "8" });
  transport.push({ type: "event", subscriptionId: "resyncing", revision: 9, cursor: "9", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(client.snapshot.state, "connected", `the client stays connected (cause: ${client.snapshot.error?.cause?.message})`);
  assert.deepEqual(events, [9]);
  assert.ok(reported.includes("resync"));
  assert.ok(reported.includes("state"));
  await client.close();
});

async function helloClient(options = {}) {
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "test-client", ...options });
  const connecting = client.connect();
  transport.push({ type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "test-client", capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "write" });
  return { client, transport, connecting };
}

function captureConsoleError(t) {
  const logged = [];
  t.mock.method(console, "error", (...args) => { logged.push(args); });
  return logged;
}

test("a listener that throws during late-attach replay still receives the rest of the replay", async () => {
  const reported = [];
  const { client, transport, connecting } = await helloClient({ onListenerError: (_error, context) => reported.push(context) });
  await connecting;
  const subscription = await subscribed(client, transport, "replayed");
  transport.push({ type: "event", subscriptionId: "replayed", revision: 2, cursor: "2", event: "workspace.changed", payload: {} });
  transport.push({ type: "event", subscriptionId: "replayed", revision: 3, cursor: "3", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));
  const seen = [];
  subscription.onEvent((event) => {
    seen.push(event.revision);
    if (event.revision === 2) throw new Error("first replayed event exploded");
  });
  assert.deepEqual(seen, [2, 3]);
  assert.deepEqual(reported, [{ kind: "event", subscriptionId: "replayed" }]);
  assert.equal(client.snapshot.state, "connected");
  await client.close();
});

test("a listener error goes to console.error when no hook is given, and when the hook throws", async (t) => {
  const logged = captureConsoleError(t);
  const plain = await helloClient();
  await plain.connecting;
  const first = await subscribed(plain.client, plain.transport, "plain");
  const thrown = new Error("plain listener exploded");
  first.onEvent(() => { throw thrown; });
  plain.transport.push({ type: "event", subscriptionId: "plain", revision: 2, cursor: "2", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(plain.client.snapshot.state, "connected");
  assert.ok(logged.some((args) => args.includes(thrown)), "the listener's own error is logged");
  await plain.client.close();

  logged.length = 0;
  const hooked = await helloClient({ onListenerError: () => { throw new Error("hook exploded"); } });
  await hooked.connecting;
  const second = await subscribed(hooked.client, hooked.transport, "hooked");
  const later = [];
  second.onEvent((event) => { if (event.revision === 2) throw thrown; later.push(event.revision); });
  hooked.transport.push({ type: "event", subscriptionId: "hooked", revision: 2, cursor: "2", event: "workspace.changed", payload: {} });
  hooked.transport.push({ type: "event", subscriptionId: "hooked", revision: 3, cursor: "3", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(hooked.client.snapshot.state, "connected", "a throwing hook does not disconnect the client");
  assert.deepEqual(later, [3]);
  assert.ok(logged.some((args) => args.includes(thrown)), "the listener's error still reaches console.error");
  await hooked.client.close();
});

test("a state listener that throws does not fail connect() or close()", async () => {
  const reported = [];
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "test-client", onListenerError: (_error, context) => reported.push(context.kind) });
  client.onStateChange(() => { throw new Error("state listener exploded"); });
  const connecting = client.connect();
  transport.push({ type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "test-client", capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "write" });
  await connecting;
  assert.equal(client.snapshot.state, "connected");
  await client.close();
  assert.equal(client.snapshot.state, "closed");
  assert.deepEqual(transport.closeReasons, [{ code: "normal" }]);
  assert.ok(reported.length >= 3 && reported.every((kind) => kind === "state"));
});

test("a state listener that throws on stale after a transport failure leaves the failure intact", async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const { client, transport, connecting } = await helloClient({ onListenerError: () => {} });
    await connecting;
    client.onStateChange(({ current }) => { if (current.state === "stale") throw new Error("stale listener exploded"); });
    const querying = client.query("workspace.read").then(() => undefined, (error) => error);
    transport.fail(new Error("reader failed"));
    const error = await querying;
    assert.ok(error instanceof ClientDisconnectedError, "the pending request is rejected as disconnected");
    assert.equal(client.snapshot.state, "stale");
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

// @covers server-runtime-and-protocol: A failing client listener stays local to that listener
test("a malformed frame still disconnects the client", async () => {
  const { client, transport, connecting } = await helloClient({ onListenerError: () => {} });
  await connecting;
  const querying = client.query("workspace.read").then(() => undefined, (error) => error);
  transport.pushRaw(new Uint8Array([0xff, 0x00, 0x01, 0x02]));
  const error = await querying;
  assert.ok(error instanceof ClientDisconnectedError);
  assert.equal(client.snapshot.state, "stale");
  assert.equal(transport.closeReasons.length, 1);
});

test("a listener removed during a dispatch is not called for the rest of it", async () => {
  const { client, transport, connecting } = await helloClient({ onListenerError: () => {} });
  await connecting;
  const subscription = await subscribed(client, transport, "removal");
  const calls = [];
  let removeSecond;
  subscription.onEvent((event) => { calls.push(["first", event.revision]); removeSecond(); throw new Error("first exploded"); });
  removeSecond = subscription.onEvent((event) => calls.push(["second", event.revision]));
  transport.push({ type: "event", subscriptionId: "removal", revision: 2, cursor: "2", event: "workspace.changed", payload: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, [["first", 2]]);
  assert.equal(client.snapshot.state, "connected");
  await client.close();
});
