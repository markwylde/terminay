import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { createServerCore, RecordingService, ServerRecordingAdapter } from "../dist/index.js";
import { RecordingsClient, TerminayClient, TerminayClientFacade } from "@terminay/client-core";

const item = {
  recordingId: "recording-a",
  sessionId: "session-a",
  serverId: "server-a",
  projectId: "project-a",
  projectName: "Project A",
  projectRoot: "/private/project",
  relativeCastPath: "recording-a.cast",
  title: "Shell",
  note: null,
  color: null,
  emoji: null,
  startedAt: "2026-07-27T10:00:00.000Z",
  endedAt: null,
  durationMs: null,
  exitCode: null,
  signal: null,
  recordingState: "completed",
  capturedInput: false,
  inputPolicy: "none",
  sensitiveInputPolicy: "drop",
  eventCount: 2,
  bytesWritten: 4,
  castSize: 32,
  castAvailable: true,
  cwdLabel: "project",
  shellName: "zsh",
  format: "asciicast",
  formatVersion: 3,
  errorMessage: null,
  // Legacy Desktop adapters once carried host presentation through recording
  // list data. A canonical client accepts an old response but never exposes
  // those fields to a shared renderer.
  cols: 120,
  rows: 40,
  projectTitle: "Old title",
  projectColor: "#ee00aa",
  projectEmoji: "🧪",
  theme: { background: "#000000" },
};

function fakeTransport() {
  const calls = [];
  return {
    calls,
    async query(operation, payload) {
      calls.push(["query", operation, payload]);
      if (operation === "recordings.list") return { items: [item], total: 1, offset: 0, limit: 20 };
      return { recordingId: "recording-a", start: 0, nextOffset: 4, totalSize: 4, content: "cast", eof: true, incompleteTail: false };
    },
    async command(operation, payload) {
      calls.push(["command", operation, payload]);
      if (operation === "recordings.delete") return null;
      if (operation === "recordings.reveal") return { recordingId: "recording-a", available: false, guidance: "Use replay." };
      return { sessionId: "session-a", recordingId: "recording-a", status: "recording", bytesWritten: 0, eventCount: 0, startedAt: null, errorMessage: null };
    },
  };
}

// @covers recording: Canonical recordings client facade
test("recordings client uses canonical operations, caches lists, and strips path fields", async () => {
  const transport = fakeTransport();
  const client = new RecordingsClient(transport);
  const first = await client.list({ projectId: "project-a", limit: 20 });
  const second = await client.list({ projectId: "project-a", limit: 20 });
  assert.deepEqual(first, second);
  assert.equal(first.items[0].recordingId, "recording-a");
  assert.equal("projectRoot" in first.items[0], false);
  assert.equal("relativeCastPath" in first.items[0], false);
  assert.equal("cols" in first.items[0], false);
  assert.equal("rows" in first.items[0], false);
  assert.equal("projectTitle" in first.items[0], false);
  assert.equal("projectColor" in first.items[0], false);
  assert.equal("projectEmoji" in first.items[0], false);
  assert.equal("theme" in first.items[0], false);
  assert.equal(transport.calls.filter(([kind, operation]) => kind === "query" && operation === "recordings.list").length, 1);
  await client.delete("recording-a", { stopFirst: true });
  await client.list({ projectId: "project-a", limit: 20 });
  assert.equal(transport.calls.filter(([kind, operation]) => kind === "query" && operation === "recordings.list").length, 2);
});

// @covers recording: Canonical recordings client facade
test("recordings client bounds replay and mutation payloads and validates state", async () => {
  const transport = fakeTransport();
  const client = new RecordingsClient(transport);
  assert.equal((await client.replay("recording-a", { start: 0, maxBytes: 1024 })).eof, true);
  assert.equal((await client.start("session-a", { projectId: "project-a", captureInput: false })).status, "recording");
  assert.equal((await client.stop("session-a", { projectId: "project-a" })).sessionId, "session-a");
  assert.equal((await client.reveal("recording-a")).available, false);
  await assert.rejects(() => client.replay("recording-a", { maxBytes: 1024 * 1024 + 1 }), /size/);
  await assert.rejects(() => client.start("session-a\0bad"), /sessionId/);
  await assert.rejects(() => client.list({ limit: 201 }), /limit/);
  assert.deepEqual(transport.calls.slice(0, 4).map(([kind, operation]) => [kind, operation]), [
    ["query", "recordings.replay"],
    ["command", "recordings.start"],
    ["command", "recordings.stop"],
    ["command", "recordings.reveal"],
  ]);
});

test("recording state and timeline run through the framed TerminayClient contract", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recordings-client-e2e-"));
  const pair = createInMemoryTransportPair();
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-e2e" });
  const adapter = new ServerRecordingAdapter(service, { serverId: "server-e2e" });
  const operations = adapter.operations();
  const server = createServerCore({
    serverId: "server-e2e",
    serverVersion: "test",
    capabilities: ["recordings"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin", claims: { projectId: "project-e2e" } }),
    queries: operations.queries,
    commands: operations.commands,
    policies: operations.policies,
  }).accept(pair.server);
  const serverLoop = server.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "client-e2e", capabilities: ["recordings"] });
  try {
    await pair.open();
    await client.connect();
    const recordings = new RecordingsClient(new TerminayClientFacade(client));
    const started = await recordings.start("session-e2e", { projectId: "project-e2e" });
    service.appendOutput("session-e2e", "recorded through the framed client\n");
    const listed = await recordings.list({ projectId: "project-e2e", limit: 20 });
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0].recordingId, started.recordingId);
    const replay = await recordings.replay(started.recordingId, { maxBytes: 256 * 1024 });
    assert.match(replay.content, /recorded through the framed client/);
    const stopped = await recordings.stop("session-e2e", { projectId: "project-e2e" });
    assert.equal(stopped.status, "idle");
  } finally {
    await client.close().catch(() => undefined);
    await serverLoop.catch(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Replay chunks transfer at any recorded size
test("a full replay chunk of escape-heavy output fits the framed contract", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recordings-client-escape-"));
  const pair = createInMemoryTransportPair();
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-e2e" });
  const operations = new ServerRecordingAdapter(service, { serverId: "server-e2e" }).operations();
  const server = createServerCore({
    serverId: "server-e2e",
    serverVersion: "test",
    capabilities: ["recordings"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin", claims: { projectId: "project-e2e" } }),
    queries: operations.queries,
    commands: operations.commands,
    policies: operations.policies,
  }).accept(pair.server);
  const serverLoop = server.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "client-e2e", capabilities: ["recordings"] });
  try {
    await pair.open();
    await client.connect();
    const recordings = new RecordingsClient(new TerminayClientFacade(client));
    const started = await recordings.start("session-e2e", { projectId: "project-e2e" });
    // Colour codes and quotes are escaped once in the cast file and again in a
    // JSON header, so a default 64 KiB chunk inflates well past 64 KiB inline.
    const line = '\u001b[38;5;208m"quoted"\u001b[0m \\path\\ ';
    for (let index = 0; index < 400; index += 1) service.appendOutput("session-e2e", `${line.repeat(8)}\r\n`);
    await recordings.stop("session-e2e", { projectId: "project-e2e" });
    let start = 0;
    let content = "";
    for (;;) {
      const chunk = await recordings.replay(started.recordingId, { start });
      content += chunk.content;
      if (chunk.eof || chunk.nextOffset === start) break;
      start = chunk.nextOffset;
    }
    assert.ok(Buffer.byteLength(content) > 64 * 1024);
    assert.equal(content.split("\n").filter((record) => record.includes("quoted")).length, 400);
  } finally {
    await client.close().catch(() => undefined);
    await serverLoop.catch(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Recording list pages through every recording
test("recordings client finds one recording by id through the list operation", async () => {
  const transport = fakeTransport();
  const client = new RecordingsClient(transport);
  const found = await client.get("recording-a");
  assert.equal(found?.recordingId, "recording-a");
  assert.deepEqual(transport.calls.at(-1), ["query", "recordings.list", { recordingId: "recording-a", limit: 1 }]);
  assert.equal(await client.get("recording-b"), undefined);
  await assert.rejects(() => client.get("../escape"), TypeError);

  // An older server ignores the filter and answers with its newest recording:
  // the client reads pages until it finds the one asked for.
  const older = Array.from({ length: 450 }, (_, index) => ({ ...item, recordingId: `recording-${index}` }));
  const olderCalls = [];
  const olderClient = new RecordingsClient({
    async query(operation, payload) {
      olderCalls.push(payload);
      const offset = payload.offset ?? 0;
      const limit = payload.limit ?? 200;
      // As the older adapter answered: its total was the length of the page.
      const items = older.slice(offset, offset + limit);
      return { items, total: items.length, offset, limit };
    },
    async command() { return null; },
  });
  assert.equal((await olderClient.get("recording-321"))?.recordingId, "recording-321");
  assert.deepEqual(olderCalls.map((call) => call.offset ?? 0), [0, 0, 200]);
  assert.equal(await olderClient.get("recording-999"), undefined);

  // Its newest recording is another server's, so the filtered page is empty.
  const emptyFirst = new RecordingsClient({
    async query(_operation, payload) {
      if (payload.recordingId !== undefined) return { items: [], total: 0, offset: 0, limit: 1 };
      const offset = payload.offset ?? 0;
      const items = older.slice(offset, offset + payload.limit);
      return { items, total: items.length, offset, limit: payload.limit };
    },
    async command() { return null; },
  });
  assert.equal((await emptyFirst.get("recording-5"))?.recordingId, "recording-5");
});

test("recordings client keeps at most 32 list results", async () => {
  const transport = fakeTransport();
  const client = new RecordingsClient(transport);
  const reads = () => transport.calls.filter(([kind, operation]) => kind === "query" && operation === "recordings.list").length;
  for (let offset = 0; offset < 33; offset += 1) await client.list({ offset });
  assert.equal(reads(), 33);
  await client.list({ offset: 32 });
  assert.equal(reads(), 33, "the newest result is still cached");
  await client.list({ offset: 0 });
  assert.equal(reads(), 34, "the oldest result was dropped");
});
