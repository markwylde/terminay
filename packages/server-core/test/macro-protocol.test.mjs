import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import test from "node:test";
import { MacroClient, TerminayClient, TerminayClientFacade } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { DEFAULT_PROTOCOL_LIMITS, encodeCanonicalJson, protocolError } from "@terminay/protocol";
import {
  createMacroOperationRegistry,
  createOperationDispatcher,
  createServerCoreComposition,
  HeadlessChannelTransport,
  MacroRepository,
  MacroRunner,
  OrderedEventJournal,
} from "../dist/index.js";

const target = Object.freeze({ serverId: "macro-server", projectId: "project-a", sessionId: "session-a" });

class FakeChannel {
  constructor(peer = null) {
    this.peer = peer;
    this.readyState = "open";
    this.bufferedAmount = 0;
    this.messages = new Set();
    this.states = new Set();
  }

  send(frame) {
    if (this.readyState !== "open") throw new Error("channel is not open");
    this.peer?.emit(new Uint8Array(frame));
  }

  close() {
    if (this.readyState === "closed") return;
    this.readyState = "closed";
    for (const listener of [...this.states]) listener("closed");
    if (this.peer !== null && this.peer.readyState !== "closed") this.peer.close();
  }

  onMessage(listener) { this.messages.add(listener); return () => this.messages.delete(listener); }
  onStateChange(listener) { this.states.add(listener); return () => this.states.delete(listener); }
  emit(frame) { for (const listener of [...this.messages]) listener(frame); }
}

function createMemoryBackend() {
  let persisted;
  return {
    async load() { return persisted; },
    async commit(state) { persisted = state; },
  };
}

function createPtyFactory() {
  return {
    spawn() {
      return {
        pid: 50_000,
        write() {},
        resize() {},
        kill() {},
        onData() { return () => undefined; },
        onExit() { return () => undefined; },
      };
    },
  };
}

/** Settles once `check` holds, re-checked on each change `subscribe` reports. */
function when(subscribe, check) {
  if (check()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = subscribe(() => {
      if (!check()) return;
      unsubscribe();
      resolve();
    });
  });
}

const runEvents = (journal, runId) =>
  journal.replay().events.filter((event) => event.event === "macros.run.changed" && event.payload.runId === runId);

/**
 * Settles once the server has published the run's end. That is published
 * after the runner has let the run go, so nothing of it is still running.
 */
const ended = (journal, runId) =>
  when((listener) => journal.subscribe(listener), () => runEvents(journal, runId).some((event) => event.payload.status !== "running"));

/** Re-checks every waiter whenever `changed` is called. */
function changes() {
  const waiters = new Set();
  return {
    changed: () => { for (const waiter of [...waiters]) waiter(); },
    until: (check) => when((listener) => { waiters.add(listener); return () => waiters.delete(listener); }, check),
  };
}

async function createPair(kind) {
  if (kind === "local") {
    const pair = createInMemoryTransportPair({ autoOpen: false });
    await pair.open();
    return { client: pair.client, server: pair.server, close: async () => { await pair.client.close(); await pair.server.close(); } };
  }
  const left = new FakeChannel();
  const right = new FakeChannel(left);
  left.peer = right;
  const client = new HeadlessChannelTransport(left);
  const server = new HeadlessChannelTransport(right);
  await Promise.all([client.open(), server.open()]);
  return { client, server, close: async () => { await client.close(); await server.close(); } };
}

// @covers server-runtime-and-protocol: Connection-scoped concurrent command idempotency
test("macro saves can reuse a command ID across connections", async () => {
  const repository = new MacroRepository(createMemoryBackend());
  const { operations } = createMacroOperationRegistry({
    serverId: target.serverId,
    repository,
    eventJournal: new OrderedEventJournal(),
    environmentFor() { assert.fail("saving a macro does not run it"); },
  });
  const dispatcher = createOperationDispatcher(operations);
  const save = (connectionId, expectedRevision, operation, payload) => dispatcher.command({
    envelope: {
      type: "command",
      commandId: "save-1",
      correlationId: "save-1-response",
      operation,
      payload,
      expectedRevision,
    },
    body: new Uint8Array(),
    context: { connectionId, clientId: connectionId, authScope: "write", signal: new AbortController().signal },
  });
  const macro = (id) => ({ id, title: id, steps: [{ id: "type", type: "type", content: id }] });

  const first = await save("desktop", 0, "macros.upsert", { macro: macro("macro-a") });
  assert.equal(first.ok, true);
  assert.equal(first.revision, 1);
  const second = await save("phone", 1, "macros.replace", {
    macros: [macro("macro-a"), macro("macro-b")],
    categories: ["Deployment"],
  });
  assert.equal(second.ok, true);
  assert.equal(second.revision, 2);
  assert.deepEqual(second.result.macros.map((entry) => entry.id), ["macro-a", "macro-b"]);
  assert.deepEqual(second.result.categories, ["Deployment"]);
  assert.deepEqual(await repository.load(), second.result);
});

// @covers macros: Server-owned revisioned macro persistence
test("a macro save retried while committing is applied once on its connection", async () => {
  const commitStarted = Promise.withResolvers();
  const finishCommit = Promise.withResolvers();
  const commits = [];
  const repository = new MacroRepository({
    load: async () => undefined,
    async commit(state) {
      commits.push(state.revision);
      commitStarted.resolve();
      await finishCommit.promise;
    },
  });
  const journal = new OrderedEventJournal();
  const { operations } = createMacroOperationRegistry({
    serverId: target.serverId,
    repository,
    eventJournal: journal,
    environmentFor() { assert.fail("saving a macro does not run it"); },
  });
  const dispatcher = createOperationDispatcher(operations);
  const submit = (correlationId) => dispatcher.command({
    envelope: {
      type: "command",
      commandId: "save-1",
      correlationId,
      operation: "macros.upsert",
      payload: { macro: { id: "deploy", title: "Deploy", steps: [{ id: "type", type: "type", content: "deploy" }] } },
      expectedRevision: 0,
    },
    body: new Uint8Array(),
    context: { connectionId: "desktop", clientId: "desktop", authScope: "write", signal: new AbortController().signal },
  });

  const original = submit("original");
  await commitStarted.promise;
  const retry = submit("retry");
  finishCommit.resolve();

  const [saved, replay] = await Promise.all([original, retry]);
  assert.equal(saved.ok, true);
  assert.equal(saved.revision, 1);
  assert.deepEqual(replay, { ...saved, correlationId: "retry" });
  assert.deepEqual(commits, [1]);
  assert.deepEqual(journal.replay(0).events.map((event) => event.event), ["macros.changed"]);
});

for (const kind of ["local", "remote"]) {
  test(`macro editing and execution use the shared server path over ${kind} framed transport`, async () => {
    const writes = [];
    const waits = [];
    const repository = new MacroRepository(createMemoryBackend());
    const runner = new MacroRunner({ maxDelayMs: 10_000 });
    const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
      serverId: target.serverId,
      serverVersion: "test",
      capabilities: ["macros"],
      ptyFactory: createPtyFactory(),
      authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
      macros: {
        repository,
        runner,
        environmentFor(_request, exactTarget) {
          if (exactTarget.projectId !== target.projectId || exactTarget.sessionId !== target.sessionId) throw protocolError("forbidden", "macro target is not an authorized terminal");
          return {
            target: exactTarget,
            write(candidate, bytes) {
              assert.deepEqual(candidate, exactTarget);
              writes.push({ target: candidate, text: new TextDecoder().decode(bytes) });
            },
            key(candidate, key) {
              assert.deepEqual(candidate, exactTarget);
              writes.push({ target: candidate, text: `<key:${key}>` });
            },
            waitForInactivity(candidate, milliseconds) {
              assert.deepEqual(candidate, exactTarget);
              waits.push(milliseconds);
            },
          };
        },
      },
    });
    const session = await composition.terminal.createSession({ projectId: target.projectId, sessionId: target.sessionId, cols: 80, rows: 24 });
    const pair = await createPair(kind);
    const connection = composition.core.accept(pair.server);
    const serverTask = connection.start();
    const protocolClient = new TerminayClient({ transport: pair.client, clientId: `${kind}-client`, capabilities: ["macros"] });
    const macroClient = new MacroClient(new TerminayClientFacade(protocolClient));

    try {
      await protocolClient.connect();
      const initial = await macroClient.get();
      const saved = await macroClient.upsert({
        id: "deploy",
        title: "Deploy",
        steps: [
          { id: "type", type: "type", content: "deploy {{Environment}} " },
          { id: "wait", type: "wait_inactivity", durationSeconds: "2" },
          { id: "enter", type: "key", key: "Enter" },
        ],
      }, { expectedRevision: initial.revision });
      assert.equal(saved.revision, 1);

      const run = await macroClient.run("deploy", target, { Environment: "prod" });
      await ended(composition.eventJournal, run.runId);
      assert.equal(runner.running, 0);
      assert.deepEqual(writes.map((entry) => entry.text), ["deploy prod ", "<key:Enter>"]);
      assert.deepEqual(waits, [2_000]);
      assert.equal(run.target.sessionId, session.sessionId);

      await assert.rejects(
        () => macroClient.run("deploy", { ...target, sessionId: "other-session" }),
        (error) => error.name === "ClientOperationError" && error.operation === "macros.run" && error.cause?.code === "forbidden",
      );

      const cancelState = await macroClient.upsert({ id: "cancel-me", steps: [{ id: "wait", type: "wait_time", durationSeconds: "5" }] }, { expectedRevision: saved.revision });
      const cancelRun = await macroClient.run("cancel-me", target);
      assert.equal(cancelRun.status, "running");
      await macroClient.cancel(cancelRun.runId, target);
      await ended(composition.eventJournal, cancelRun.runId);
      assert.equal(runner.running, 0);
      assert.equal(cancelState.revision, 2);

      // replace with categories sets them
      const categorised = await macroClient.replace(
        cancelState.macros.map((macro) => macro.id === "deploy" ? { ...macro, category: "Release" } : macro),
        { expectedRevision: cancelState.revision, categories: ["Release", "Empty"] },
      );
      assert.deepEqual(categorised.categories, ["Release", "Empty"]);
      assert.equal(categorised.macros.find((macro) => macro.id === "deploy").category, "Release");
      // replace without categories keeps them
      const kept = await macroClient.replace(categorised.macros, { expectedRevision: categorised.revision });
      assert.deepEqual(kept.categories, ["Release", "Empty"]);
      assert.equal(kept.macros.find((macro) => macro.id === "deploy").category, "Release");
      // a stored step the server does not execute is kept, and the macro does not run
      const stale = await macroClient.upsert({ id: "stale", title: "Stale", steps: [{ id: "t", type: "type", content: "sudo x" }, { id: "s", type: "secret", secretId: "api-token" }] }, { expectedRevision: kept.revision });
      assert.deepEqual(stale.macros.find((macro) => macro.id === "stale").steps[1], { id: "s", type: "unsupported", sourceType: "secret" });
      const writesBefore = writes.length;
      const rejected = await macroClient.run("stale", target);
      await ended(composition.eventJournal, rejected.runId);
      assert.equal(runner.running, 0);
      const finished = runner.list().find((candidate) => candidate.runId === rejected.runId) ?? rejected;
      assert.equal(writes.length, writesBefore);
      assert.notEqual(finished.status, "completed");
      // reset clears categories
      const cleared = await macroClient.reset({ expectedRevision: stale.revision });
      assert.deepEqual(cleared.categories, []);
    } finally {
      await protocolClient.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
      await serverTask.catch(() => undefined);
      await pair.close().catch(() => undefined);
      await composition.shutdown();
    }
  });
}

// @covers macros: Server-owned revisioned macro persistence
// @covers macros: Macro libraries can exceed the frame header size
test("a macro save above the frame header limit succeeds and refreshes another client", async () => {
  const repository = new MacroRepository(createMemoryBackend());
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: target.serverId,
    serverVersion: "test",
    capabilities: ["macros"],
    ptyFactory: createPtyFactory(),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    macros: { repository, environmentFor() { assert.fail("saving a macro does not run it"); } },
  });
  const connections = [];
  async function connect(clientId) {
    const pair = await createPair("local");
    const connection = composition.core.accept(pair.server);
    const serverTask = connection.start();
    const client = new TerminayClient({ transport: pair.client, clientId });
    connections.push({ pair, connection, serverTask, client });
    await client.connect();
    return new MacroClient(new TerminayClientFacade(client));
  }

  try {
    const writer = await connect("writer");
    const reader = await connect("reader");
    const changes = new EventEmitter();
    reader.onChanged((state) => changes.emit(`revision:${state.revision}`, state));
    const save = (revision) => writer.upsert({
      id: `macro-${revision}`,
      title: `Macro ${revision}`,
      steps: [{ id: "type", type: "type", content: "x".repeat(15_000) }],
    }, { expectedRevision: revision - 1 });

    for (let revision = 1; revision < 5; revision++) {
      await Promise.all([
        save(revision),
        once(changes, `revision:${revision}`, { signal: AbortSignal.timeout(3_000) }),
      ]);
    }

    const [saved, observed] = await Promise.allSettled([
      save(5),
      once(changes, "revision:5", { signal: AbortSignal.timeout(3_000) }),
    ]);
    const stored = await repository.load();
    assert.ok(Buffer.byteLength(JSON.stringify(stored)) > 64 * 1024);
    assert.equal(stored.revision, 5);
    assert.equal(stored.macros.length, 5);
    const loaded = await reader.get();
    assert.equal(loaded.revision, stored.revision);
    assert.deepEqual({
      save: saved.status === "fulfilled" ? saved.value.revision : String(saved.reason),
      otherClient: observed.status === "fulfilled" ? observed.value[0].revision : String(observed.reason),
    }, { save: 5, otherClient: 5 });
    assert.deepEqual(saved.value, loaded);
    assert.deepEqual(observed.value[0], loaded);
  } finally {
    for (const { pair, connection, serverTask, client } of connections) {
      await client.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
      await serverTask.catch(() => undefined);
      await pair.close().catch(() => undefined);
    }
    await composition.shutdown();
  }
});

// @covers macros: Macro libraries can exceed the frame header size
test("a large categorized replacement keeps the committed result on retry and validates the write", async (t) => {
  const repository = new MacroRepository(createMemoryBackend());
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: target.serverId,
    serverVersion: "test",
    capabilities: ["macros"],
    ptyFactory: createPtyFactory(),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: hello.clientId === "read-only" ? "read" : "write" }),
    macros: { repository, environmentFor() { assert.fail("saving a macro does not run it"); } },
  });
  const pair = await createPair("local");
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "large-replacement" });
  t.after(async () => {
    await client.close();
    await serverTask;
    await pair.close();
    await composition.shutdown();
  });
  await client.connect();
  const macros = new MacroClient(new TerminayClientFacade(client));
  const initial = await macros.get();
  const categories = ["Release", "Empty"];
  const definitions = Array.from({ length: 6 }, (_, i) => ({
    id: `macro-${i}`,
    title: `Macro ${i}`,
    category: "Release",
    steps: [{ id: "type", type: "type", content: "é".repeat(7_500) }],
  }));
  assert.ok(encodeCanonicalJson({ macros: definitions, categories }).byteLength > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes);
  const options = { commandId: "large-save", expectedRevision: initial.revision, categories };
  const saved = await macros.replace(definitions, options);
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.categories, categories);
  assert.deepEqual(saved.macros.map(({ id, category, steps }) => ({ id, category, steps })),
    definitions.map(({ id, category, steps }) => ({ id, category, steps })));

  const removed = await macros.remove(definitions[0].id, { expectedRevision: saved.revision });
  assert.equal(removed.revision, 2);
  assert.equal(removed.macros.length, 5);
  assert.deepEqual(await macros.replace(definitions, options), saved);
  await assert.rejects(
    macros.replace(definitions, { ...options, commandId: "stale-save" }),
    (error) => error.cause?.code === "conflict",
  );

  await assert.rejects(
    client.commandWithBody("macros.replace", { macros: [] }, encodeCanonicalJson({ macros: [] })),
    (error) => error.code === "validation",
  );
  await assert.rejects(
    client.commandWithBody("macros.upsert", {}, new Uint8Array([0xff])),
    (error) => error.code === "validation",
  );
  assert.deepEqual(await macros.get(), removed);

  const readerPair = await createPair("local");
  const readerTask = composition.core.accept(readerPair.server).start();
  const reader = new TerminayClient({ transport: readerPair.client, clientId: "read-only" });
  t.after(async () => {
    await reader.close();
    await readerTask;
    await readerPair.close();
  });
  await reader.connect();
  const readerMacros = new MacroClient(new TerminayClientFacade(reader));
  const largeMacro = {
    id: "large-macro",
    steps: Array.from({ length: 5 }, (_, i) => ({ id: `step-${i}`, type: "type", content: "x".repeat(15_000) })),
  };
  assert.ok(encodeCanonicalJson({ macro: largeMacro }).byteLength > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes);
  await assert.rejects(readerMacros.upsert(largeMacro), (error) => error.cause?.code === "forbidden");
  await assert.rejects(readerMacros.replace(definitions), (error) => error.cause?.code === "forbidden");
  assert.deepEqual(await readerMacros.get(), removed);

  const upserted = await macros.upsert(largeMacro, { expectedRevision: removed.revision });
  assert.equal(upserted.revision, 3);
  assert.deepEqual(upserted.macros.find(({ id }) => id === largeMacro.id).steps, largeMacro.steps);
});

// @covers macros: Launching-client disconnect policy
test("macro disconnect policy is applied by the server connection cleanup", async () => {
  const repository = new MacroRepository(createMemoryBackend());
  const runner = new MacroRunner({ maxDelayMs: 10_000 });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: target.serverId,
    serverVersion: "test",
    capabilities: ["macros"],
    ptyFactory: createPtyFactory(),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    macros: { repository, runner, environmentFor: (_request, exactTarget) => ({ target: exactTarget, write() {} }) },
  });
  const pair = createInMemoryTransportPair({ autoOpen: false });
  await pair.open();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "disconnect-client" });
  const macros = new MacroClient(new TerminayClientFacade(client));
  try {
    await client.connect();
    const saved = await macros.upsert({ id: "disconnect", steps: [{ id: "wait", type: "wait_time", durationSeconds: "5" }] });
    const run = await macros.run("disconnect", target);
    assert.equal(run.status, "running");
    await client.close();
    await when((listener) => composition.eventJournal.subscribe(listener), () => composition.eventJournal.replay().events.at(-1)?.payload.status === "canceled");
    assert.equal(runner.running, 0);
    assert.equal(composition.eventJournal.replay().events.at(-1).payload.status, "canceled");
    assert.equal(saved.revision, 1);
  } finally {
    await connection.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await pair.client.close().catch(() => undefined);
    await pair.server.close().catch(() => undefined);
    await composition.shutdown();
  }
});

test("a running macro publishes each step it reaches, so the macro queue can show its stage", async () => {
  const repository = new MacroRepository(createMemoryBackend());
  const runner = new MacroRunner({ maxDelayMs: 10_000 });
  // Each wait for inactivity holds until the test releases it.
  const idleGates = [];
  const observed = changes();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: target.serverId,
    serverVersion: "test",
    capabilities: ["macros"],
    ptyFactory: createPtyFactory(),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    macros: {
      repository,
      runner,
      environmentFor: (_request, exactTarget) => ({
        target: exactTarget,
        write() {},
        key() {},
        waitForInactivity: () => new Promise((resolve) => { idleGates.push(resolve); observed.changed(); }),
      }),
    },
  });
  const pair = createInMemoryTransportPair({ autoOpen: false });
  await pair.open();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "progress-client", capabilities: ["macros"] });
  const macros = new MacroClient(new TerminayClientFacade(client));
  const seen = [];
  try {
    await client.connect();
    macros.onRunChanged((snapshot) => { seen.push(snapshot); observed.changed(); });
    await macros.upsert({
      id: "three-prompts",
      title: "Three prompts",
      steps: [
        { id: "t1", type: "type", content: "something" },
        { id: "k1", type: "key", key: "Enter" },
        { id: "w1", type: "wait_inactivity", durationSeconds: "1" },
        { id: "t2", type: "type", content: "something else" },
        { id: "k2", type: "key", key: "Enter" },
        { id: "w2", type: "wait_inactivity", durationSeconds: "1" },
        { id: "t3", type: "type", content: "last thing" },
        { id: "k3", type: "key", key: "Enter" },
        { id: "w3", type: "wait_inactivity", durationSeconds: "1" },
      ],
    });
    const run = await macros.run("three-prompts", target);
    const latest = () => seen.filter((snapshot) => snapshot.runId === run.runId).at(-1);

    for (const [gate, waitStepIndex] of [[0, 2], [1, 5], [2, 8]]) {
      await observed.until(() => idleGates.length > gate);
      // The server is parked on this wait, and must already have published it.
      const published = runEvents(composition.eventJournal, run.runId).at(-1)?.payload;
      assert.equal(
        published?.stepIndex,
        waitStepIndex,
        `while waiting for idle at step ${waitStepIndex}, the last published snapshot is still at step ${published?.stepIndex}`,
      );
      // So a client is told, before anything that follows.
      await observed.until(() => latest()?.stepIndex === waitStepIndex);
      assert.equal(latest()?.status, "running");
      idleGates[gate]();
    }
    await observed.until(() => latest()?.status === "completed");
  } finally {
    for (const release of idleGates) release();
    await client.close().catch(() => undefined);
    await connection.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await pair.client.close().catch(() => undefined);
    await pair.server.close().catch(() => undefined);
    await composition.shutdown();
  }
});
