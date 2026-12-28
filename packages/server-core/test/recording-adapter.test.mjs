import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  RECORDING_OPERATIONS,
  RecordingService,
  RecordingServiceError,
  ServerRecordingAdapter,
} from "../dist/index.js";

const auth = (scope, projectId) => ({ serverId: "server-a", scope, ...(projectId === undefined ? {} : { projectId }) });

// @covers recording: Recording security and privacy
test("recording start resolves the canonical terminal project and rejects forged session scope", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-session-scope-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, {
      serverId: "server-a",
      resolveSessionProject: (sessionId) => ["session-a", "ended"].includes(sessionId) ? "project-a" : undefined,
      isSessionRunning: (sessionId) => sessionId === "session-a",
    });
    assert.throws(
      () => adapter.start({ authorization: auth("write", "project-a"), sessionId: "unknown", projectId: "project-a" }),
      (error) => error instanceof RecordingServiceError && error.code === "not_found",
    );
    assert.throws(
      () => adapter.start({ authorization: auth("admin"), sessionId: "session-a", projectId: "project-b" }),
      (error) => error instanceof RecordingServiceError && error.code === "forbidden",
    );
    assert.throws(
      () => adapter.start({ authorization: auth("write", "project-b"), sessionId: "ended" }),
      (error) => error instanceof RecordingServiceError && error.code === "forbidden",
    );
    assert.equal(adapter.start({ authorization: auth("write", "project-a"), sessionId: "ended" }).status, "idle");
    assert.equal(adapter.stop({ authorization: auth("write", "project-a"), sessionId: "ended" }).status, "idle");
    assert.equal(adapter.start({
      authorization: auth("write", "project-a"),
      sessionId: "session-a",
      projectId: "project-a",
    }).status, "recording");
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Recording deletion
// @covers recording: Recording security and privacy
// @covers recording: Timeline listing and actions
test("protocol-facing recording adapter keeps capture alive across client loss and bounds opaque replay", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-adapter-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    let revealedPath;
    const adapter = new ServerRecordingAdapter(service, {
      serverId: "server-a",
      hasHostRevealCapability: (authorization) => authorization.clientId === "host-client",
      revealOnHost: (castPath) => { revealedPath = castPath; },
    });
    const started = adapter.start({ authorization: auth("write", "project-a"), sessionId: "session-a", projectId: "project-a", metadata: { title: "A" } });
    service.appendOutput("session-a", "survives adapter/client disconnect\n");
    const listed = adapter.list({ authorization: auth("read", "project-a"), options: { projectId: "project-a", limit: 10 } });
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0].recordingId, started.recordingId);
    assert.doesNotMatch(JSON.stringify(listed), new RegExp(home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    const replay = adapter.replay({ authorization: auth("read", "project-a"), recordingId: started.recordingId, maxBytes: 256 });
    assert.ok(replay.content.includes("survives adapter"));
    assert.throws(() => adapter.replay({ authorization: { ...auth("read"), serverId: "server-b" }, recordingId: started.recordingId }), (error) => error instanceof RecordingServiceError && error.code === "forbidden");
    const remoteReveal = await adapter.reveal({ authorization: { ...auth("read", "project-a"), clientId: "remote" }, recordingId: started.recordingId });
    assert.equal(remoteReveal.available, false);
    assert.equal("path" in remoteReveal, false);
    const hostReveal = await adapter.reveal({ authorization: { ...auth("read", "project-a"), clientId: "host-client" }, recordingId: started.recordingId });
    assert.equal(hostReveal.available, true);
    assert.equal(typeof revealedPath, "string");
    assert.equal("path" in hostReveal, false);
    assert.throws(() => adapter.delete({ authorization: auth("admin", "project-a"), recordingId: started.recordingId }), (error) => error instanceof RecordingServiceError && error.code === "active_recording");
    adapter.stop({ authorization: auth("write", "project-a"), sessionId: "session-a", projectId: "project-a" });
    adapter.delete({ authorization: auth("admin", "project-a"), recordingId: started.recordingId });
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Terminay Server recording ownership
test("recording operations expose bounded query/command handlers without filesystem paths", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-ops-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, { serverId: "server-a" });
    const operations = adapter.operations();
    const context = { connectionId: "connection-a", clientId: "client-a", authScope: "write", signal: new AbortController().signal };
    const command = { envelope: { type: "command", commandId: "command-a", correlationId: "correlation-a", operation: RECORDING_OPERATIONS.start, payload: { sessionId: "session-b", projectId: "project-b", metadata: { title: "B" } } }, body: new Uint8Array(), context };
    const started = await operations.commands[RECORDING_OPERATIONS.start](command);
    assert.equal(started.sessionId, "session-b");
    service.appendOutput("session-b", "protocol output\n");
    const list = await operations.queries[RECORDING_OPERATIONS.list]({ envelope: { type: "query", queryId: "query-a", operation: RECORDING_OPERATIONS.list, payload: { projectId: "project-b", limit: 1 } }, body: new Uint8Array(), context: { ...context, authScope: "read" } });
    assert.equal(list.items.length, 1);
    assert.equal("relativeCastPath" in list.items[0], false);
    assert.equal(JSON.stringify(list).includes("recordings/"), false);
    assert.equal(JSON.stringify(list).includes(home), false);
    await operations.commands[RECORDING_OPERATIONS.stop]({ envelope: { type: "command", commandId: "command-b", correlationId: "correlation-b", operation: RECORDING_OPERATIONS.stop, payload: { sessionId: "session-b", projectId: "project-b" } }, body: new Uint8Array(), context });
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Replaceable recording observers
test("reloaded protocol observers reuse one server capture without duplicate cast events", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-adapter-observers-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, { serverId: "server-a" });
    const statesA = [];
    const statesB = [];
    const removeA = service.subscribe((state) => statesA.push(state));
    const removeB = service.subscribe((state) => statesB.push(state));
    const started = adapter.start({ authorization: auth("write"), sessionId: "observer-session", metadata: { title: "Observer" } });
    service.appendOutput("observer-session", "event-before-reload\n");
    const firstView = adapter.list({ authorization: auth("read"), options: { limit: 10 } });
    assert.equal(firstView.items[0].recordingId, started.recordingId);
    removeA();
    service.appendOutput("observer-session", "event-after-reload\n");
    const secondView = adapter.list({ authorization: auth("read"), options: { limit: 10 } });
    assert.equal(secondView.items[0].eventCount, 2);
    removeB();
    adapter.stop({ authorization: auth("write"), sessionId: "observer-session" });
    const replay = adapter.replay({ authorization: auth("read"), recordingId: started.recordingId, maxBytes: 256 * 1024 });
    assert.equal(replay.content.split("\n").filter((line) => line.includes('"o"')).length, 2);
    assert.equal(statesA.length >= 2, true);
    assert.equal(statesB.length >= 3, true);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("concurrent stop commands are idempotent and finalize one cast", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-adapter-stop-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, { serverId: "server-a" });
    const authorization = auth("write");
    adapter.start({ authorization, sessionId: "concurrent-stop" });
    service.appendOutput("concurrent-stop", "one event\n");
    const states = await Promise.all([
      Promise.resolve().then(() => adapter.stop({ authorization, sessionId: "concurrent-stop" })),
      Promise.resolve().then(() => adapter.stop({ authorization, sessionId: "concurrent-stop" })),
    ]);
    assert.deepEqual(states.map((state) => state.status), ["idle", "idle"]);
    const [item] = service.listRecordings();
    assert.equal(item.recordingState, "completed");
    assert.equal(item.eventCount, 1);
  } finally { await rm(home, { recursive: true, force: true }); }
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// @covers recording: Recording list pages through every recording
test("timeline list reports the real total and pages and searches past the newest 200 recordings", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-adapter-paging-"));
  const root = join(home, "recordings");
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: root, serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, { serverId: "server-a" });
    const record = (owner, sessionId, title) => {
      owner.start(sessionId, { title, serverId: owner === service ? "server-a" : "server-b" });
      owner.appendOutput(sessionId, `${title}\n`);
      owner.finalize(sessionId);
    };
    // 30 old recordings whose title matches the search, then 220 newer ones of
    // this server and 210 newer still from another server in the same library.
    for (let index = 0; index < 30; index += 1) record(service, `needle-${index}`, `needle ${index}`);
    await pause(5);
    for (let index = 0; index < 220; index += 1) record(service, `own-${index}`, `own ${index}`);
    await pause(5);
    const foreign = new RecordingService({ homeDirectory: home, recordingRoot: root, serverId: "server-b" });
    for (let index = 0; index < 210; index += 1) record(foreign, `foreign-${index}`, `foreign ${index}`);

    const read = (options) => adapter.list({ authorization: auth("read"), options });
    const first = read({});
    assert.equal(first.total, 250, "total counts every recording this server may show");
    assert.equal(first.items.length, 200, "the first page is full");
    assert.ok(first.items.every((item) => item.serverId === "server-a"));

    const seen = new Set(first.items.map((item) => item.recordingId));
    const second = read({ offset: 200, limit: 200 });
    assert.equal(second.total, 250);
    assert.equal(second.items.length, 50);
    for (const item of second.items) seen.add(item.recordingId);
    assert.equal(seen.size, 250, "paging reaches every recording exactly once");

    const needles = read({ search: "needle" });
    assert.equal(needles.total, 30);
    assert.equal(needles.items.length, 30);
    assert.ok(needles.items.every((item) => item.title.startsWith("needle ")));

    const oldest = second.items.at(-1);
    assert.match(oldest.title, /^needle /);
    const found = read({ recordingId: oldest.recordingId, limit: 1 });
    assert.deepEqual(found.items.map((item) => item.recordingId), [oldest.recordingId]);
    assert.equal(found.total, 1);
    const forged = adapter.list({ authorization: auth("read"), options: { visibleServerId: "server-b", limit: 200 } });
    assert.equal(forged.total, 250, "a client cannot choose whose recordings it sees");
    const foreignId = foreign.list({ limit: 1 }).items[0].recordingId;
    assert.equal(read({ recordingId: foreignId }).total, 0, "another server's recording is not found by id");
    assert.ok(adapter.replay({ authorization: auth("read"), recordingId: oldest.recordingId, maxBytes: 4096 }).content.includes(oldest.title));
    adapter.delete({ authorization: auth("write"), recordingId: oldest.recordingId });
    assert.equal(read({ offset: 200 }).total, 249);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Recording list pages through every recording
test("search matches a recording's working folder by its name, never by the host path", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-adapter-search-path-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    const adapter = new ServerRecordingAdapter(service, { serverId: "server-a" });
    service.start("cwd-session", { title: "Shell", cwd: "/home/alice/secret-client/api", serverId: "server-a" });
    service.finalize("cwd-session");
    const search = (text) => adapter.list({ authorization: auth("read"), options: { search: text } }).total;
    assert.equal(search("api"), 1);
    assert.equal(search("secret-client"), 0);
    assert.equal(search("/home/alice"), 0);
  } finally { await rm(home, { recursive: true, force: true }); }
});
