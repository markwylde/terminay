import test from "node:test";
import assert from "node:assert/strict";
import {
  FILE_OBSERVATION_OPERATIONS,
  OrderedEventJournal,
  ServerFileObservationAdapter,
  createFileObservationEventProjector,
} from "../dist/index.js";

const context = (clientId = "client-a", projectId = "project-a") => ({
  connectionId: `connection-${clientId}`, clientId, authScope: "read",
  claims: { projectId }, signal: new AbortController().signal,
});
const command = (operation, payload, requestContext = context()) => ({
  envelope: { type: "command", commandId: `command-${operation}`, correlationId: `correlation-${operation}`, operation, payload },
  body: new Uint8Array(), context: requestContext,
});
const query = (operation, payload, requestContext = context()) => ({
  envelope: { type: "query", queryId: `query-${operation}`, operation, payload },
  body: new Uint8Array(), context: requestContext,
});

/** Settles once the journal holds an event matching `check`, re-checked as each is published. */
function journaled(journal, check) {
  const found = () => journal.replay(0).events.some(check);
  if (found()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = journal.subscribe(() => {
      if (!found()) return;
      unsubscribe();
      resolve();
    });
  });
}

test("file observations are project scoped, ordered, idempotent, and cancelled with their client", async () => {
  const journal = new OrderedEventJournal();
  let watcher;
  const host = {
    watch(input) { watcher = input; },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  const read = adapter.operations.queries[FILE_OBSERVATION_OPERATIONS.watchRead];
  const handle = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" }));
  const duplicate = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" }));
  assert.equal(duplicate.subscriptionId, handle.subscriptionId);
  assert.equal(watcher.resource, "");

  const stop = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStop];
  await stop(command(FILE_OBSERVATION_OPERATIONS.watchStop, { subscriptionId: handle.subscriptionId }));
  assert.equal(watcher.signal.aborted, false);

  watcher.publish({ resource: "docs/readme.md", kind: "changed" });
  const batch = await read(query(FILE_OBSERVATION_OPERATIONS.watchRead, { subscriptionId: handle.subscriptionId }));
  assert.equal(batch.events[0].resource, "docs/readme.md");
  assert.equal(batch.events[0].sequence, 1);
  assert.deepEqual(journal.replay(0).events[0].payload, {
    subscriptionId: handle.subscriptionId, clientId: "client-a", projectId: "project-a",
    resource: "docs/readme.md", kind: "changed", sequence: 1,
  });

  assert.throws(() => start(command(FILE_OBSERVATION_OPERATIONS.watchStart, {
    projectId: "project-b", resource: "",
  })), /authenticated project/u);
  adapter.closeConnection("connection-client-a");
  assert.equal(watcher.signal.aborted, true);
  await assert.rejects(() => read(query(FILE_OBSERVATION_OPERATIONS.watchRead, {
    subscriptionId: handle.subscriptionId,
  })), /unavailable/u);
});

// @covers file-explorer-and-folder-tabs: Server-owned watch delivery
test("closing one connection keeps a watch its sibling connection still consumes", async () => {
  const journal = new OrderedEventJournal();
  let watcher;
  const host = {
    watch(input) { watcher = input; },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  const read = adapter.operations.queries[FILE_OBSERVATION_OPERATIONS.watchRead];
  // One device, two live connections: the reconnect replacement and the
  // superseded original both consume the same deduplicated watch.
  const first = { ...context(), connectionId: "connection-first" };
  const second = { ...context(), connectionId: "connection-second" };
  const handle = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" }, first));
  const shared = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" }, second));
  assert.equal(shared.subscriptionId, handle.subscriptionId);

  adapter.closeConnection("connection-first");
  assert.equal(watcher.signal.aborted, false, "the surviving connection keeps the watch open");
  watcher.publish({ resource: "docs/readme.md", kind: "changed" });
  const batch = await read(query(FILE_OBSERVATION_OPERATIONS.watchRead, { subscriptionId: handle.subscriptionId }, second));
  assert.equal(batch.events[0].resource, "docs/readme.md");

  adapter.closeConnection("connection-second");
  assert.equal(watcher.signal.aborted, true, "the last consumer releases the watch");
});

test("folder-size progress is bounded and cancellation aborts host work", async () => {
  const journal = new OrderedEventJournal();
  let sizeInput;
  const host = {
    watch() {},
    calculateFolderSize(input) {
      sizeInput = input;
      input.progress({ bytes: 5, files: 1, directories: 0 });
      return new Promise((_resolve, reject) => input.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal, maxFolderSizeJobs: 1 });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.folderSizeStart];
  const cancel = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.folderSizeCancel];
  const handle = await start(command(FILE_OBSERVATION_OPERATIONS.folderSizeStart, { projectId: "project-a", resource: "docs" }));
  await journaled(journal, (event) => event.payload.phase === "progress");
  assert.deepEqual(journal.replay(0).events[0].payload, {
    jobId: handle.jobId, clientId: "client-a", projectId: "project-a", resource: "docs",
    phase: "progress", bytes: 5, files: 1, directories: 0,
  });
  assert.throws(() => start(command(FILE_OBSERVATION_OPERATIONS.folderSizeStart, {
    projectId: "project-a", resource: "other",
  })), /limit/u);
  await cancel(command(FILE_OBSERVATION_OPERATIONS.folderSizeCancel, { jobId: handle.jobId }));
  assert.equal(sizeInput.signal.aborted, true);
  await journaled(journal, (event) => event.payload.phase === "cancelled");
  assert.equal(journal.replay(0).events.at(-1).payload.phase, "cancelled");
});

test("file observation event projector isolates exact client and project", () => {
  const event = {
    revision: 1, cursor: "1", event: FILE_OBSERVATION_OPERATIONS.watchEvent,
    payload: { clientId: "client-a", projectId: "project-a" },
  };
  assert.equal(createFileObservationEventProjector(event, { clientId: "client-b", authScope: "read" }), undefined);
  assert.equal(createFileObservationEventProjector(event, { clientId: "client-a", authScope: "read", claims: { projectId: "project-b" } }), undefined);
  assert.equal(createFileObservationEventProjector(event, { clientId: "client-a", authScope: "read", claims: { projectId: "project-a" } }), event);
});

test("a watch start is answered only once the host is observing", async () => {
  const journal = new OrderedEventJournal();
  let observing;
  let watchCalled;
  const watching = new Promise((resolve) => { watchCalled = resolve; });
  const host = {
    watch() { watchCalled(); return new Promise((resolve) => { observing = resolve; }); },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  let answered = false;
  const first = Promise.resolve(start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" })))
    .then((handle) => { answered = true; return handle; });
  // A second consumer of the same watch waits on the same arming.
  let sharedAnswered = false;
  const shared = Promise.resolve(start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" })))
    .then((handle) => { sharedAnswered = true; return handle; });
  // The host has been asked to observe. Between here and an answer the
  // adapter runs only promise continuations (no timer, no I/O, against this
  // host), and a macrotask turn runs after every one of them: an adapter that
  // did not wait for the host would have answered by then.
  await watching;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(answered, false, "answered before the host was observing");
  assert.equal(sharedAnswered, false);
  observing();
  assert.equal((await shared).subscriptionId, (await first).subscriptionId);
  adapter.close();
});

test("a watch the host cannot start is still answered, and reported unavailable", async () => {
  const journal = new OrderedEventJournal();
  const host = {
    async watch() { throw new Error("no such directory"); },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  const handle = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "" }));
  assert.equal(journal.replay(0).events[0].payload.kind, "unavailable");
  assert.equal(journal.replay(0).events[0].payload.subscriptionId, handle.subscriptionId);
  adapter.close();
});

test("a watch the host could not start is armed again by the next start, not shared dead", async () => {
  const journal = new OrderedEventJournal();
  const watchers = [];
  const host = {
    async watch(input) {
      watchers.push(input);
      if (watchers.length === 1) throw new Error("no such directory");
    },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  const stop = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStop];
  const read = adapter.operations.queries[FILE_OBSERVATION_OPERATIONS.watchRead];
  const first = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "replaced" }));
  const again = await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "replaced" }));
  assert.equal(watchers.length, 2, "the host was asked to observe again");
  assert.equal(again.subscriptionId, first.subscriptionId);

  // The first start's holder lets go; the watch it now shares keeps observing.
  await stop(command(FILE_OBSERVATION_OPERATIONS.watchStop, { subscriptionId: first.subscriptionId }));
  assert.equal(watchers[1].signal.aborted, false);
  watchers[1].publish({ resource: "replaced", kind: "renamed", relatedResource: "later.txt" });
  const batch = await read(query(FILE_OBSERVATION_OPERATIONS.watchRead, { subscriptionId: again.subscriptionId, afterSequence: again.cursor }));
  assert.equal(batch.events.at(-1).relatedResource, "later.txt");

  await stop(command(FILE_OBSERVATION_OPERATIONS.watchStop, { subscriptionId: again.subscriptionId }));
  assert.equal(watchers[1].signal.aborted, true);
  adapter.close();
});

test("a start that shares a watch still arming gets its own when that one fails", async () => {
  const journal = new OrderedEventJournal();
  const watchers = [];
  let failFirst;
  const host = {
    watch(input) {
      watchers.push(input);
      if (watchers.length === 1) return new Promise((_, reject) => { failFirst = () => reject(new Error("no such directory")); });
    },
    async calculateFolderSize() { return { bytes: 0, files: 0, directories: 0 }; },
  };
  const adapter = new ServerFileObservationAdapter({ serverId: "server-a", host, eventJournal: journal });
  const start = adapter.operations.commands[FILE_OBSERVATION_OPERATIONS.watchStart];
  const first = start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "replaced" }));
  await new Promise((resolve) => setImmediate(resolve));
  const shared = start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "replaced" }));
  failFirst();
  assert.equal((await shared).subscriptionId, (await first).subscriptionId);
  assert.equal(watchers.length, 2, "the shared start armed the host again");
  watchers[1].publish({ resource: "replaced", kind: "unavailable" });
  await start(command(FILE_OBSERVATION_OPERATIONS.watchStart, { projectId: "project-a", resource: "replaced" }));
  assert.equal(watchers.length, 3, "a watch that stopped observing is armed again too");
  adapter.close();
});
