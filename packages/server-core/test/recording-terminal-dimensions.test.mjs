import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordingsClient, TerminayClient, TerminayClientFacade, TerminayTerminalClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  RecordingService,
  ServerRecordingAdapter,
  WorkspaceStore,
  createInitialWorkspace,
  createServerCoreComposition,
} from "../dist/index.js";

/**
 * A cast replays a full-screen program faithfully only when its header and
 * resize events match the size the program drew for. Terminals are created at
 * their real size and resized through the terminal protocol, so the recorder
 * must learn both from the terminal service itself.
 */

const SERVER = "recording-size-server";
const encoder = new TextEncoder();

function createPtyFactory() {
  const ptys = [];
  return {
    ptys,
    spawn() {
      const pty = {
        pid: 44_000 + ptys.length,
        dataListeners: new Set(),
        write() {},
        resize() {},
        kill() {},
        onData(listener) { pty.dataListeners.add(listener); return () => pty.dataListeners.delete(listener); },
        onExit() { return () => undefined; },
        onForegroundProcess() { return () => undefined; },
        emit(text) { for (const listener of pty.dataListeners) listener(encoder.encode(text)); },
      };
      ptys.push(pty);
      return pty;
    },
  };
}

// @covers recording: Capture lifecycle boundaries
// @covers recording: Recorded dimensions match the terminal
test("a recording carries the terminal's live size and every protocol resize", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-size-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/project-a", name: "project-a" } }).ok, true);
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: SERVER });
  const ptyFactory = createPtyFactory();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: ["workspace", "terminal", "recordings"],
    ptyFactory,
    workspace,
    recordings: new ServerRecordingAdapter(service, { serverId: SERVER }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
  });
  const pair = createInMemoryTransportPair();
  const serverTask = composition.core.accept(pair.server).start();
  const client = new TerminayClient({ transport: pair.client, clientId: "recorder", capabilities: ["workspace.v1"] });
  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", { projectId: "project-a", cwd: "/repo/project-a", cols: 132, rows: 41 }, { commandId: "create" });
    const sessionId = created.result.sessionId;

    const state = service.start(sessionId, { projectId: "project-a" });
    ptyFactory.ptys[0].emit("before\r\n");
    // Protocol and host resizes both land in TerminalService.resize.
    await composition.terminal.resize(sessionId, { cols: 150, rows: 50 });
    ptyFactory.ptys[0].emit("after\r\n");
    service.stop(sessionId);

    const chunk = service.readRecordingChunk({ recordingId: state.recordingId, maxBytes: 64 * 1024 });
    const [header, ...events] = chunk.content.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    assert.deepEqual([header.term.cols, header.term.rows], [132, 41]);
    assert.deepEqual(events.map((event) => [event[1], event[2]]), [["o", "before\r\n"], ["r", "150x50"], ["o", "after\r\n"]]);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown?.().catch?.(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
});

// @covers terminal-stream-congestion-and-recovery: Independent PTY observers
test("a congested presentation lane does not bound what the recording retains", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-congestion-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/project-a", name: "project-a" } }).ok, true);
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: SERVER });
  const ptyFactory = createPtyFactory();
  const congestion = [];
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: ["workspace", "terminal", "recordings"],
    ptyFactory,
    workspace,
    recordings: new ServerRecordingAdapter(service, { serverId: SERVER }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
    maxTerminalUnconfirmedBytes: 4 * 1024,
    onTerminalCongestion: (attachmentId) => congestion.push(attachmentId),
  });
  const pair = createInMemoryTransportPair();
  const serverTask = composition.core.accept(pair.server).start();
  const client = new TerminayClient({ transport: pair.client, clientId: "viewer", capabilities: ["workspace.v1", "terminal", "events.resync"] });
  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", { projectId: "project-a", cwd: "/repo/project-a", cols: 80, rows: 24 }, { commandId: "create" });
    const sessionId = created.result.sessionId;
    const facade = new TerminayClientFacade(client);
    const terminal = new TerminayTerminalClient({ command: facade.command.bind(facade), subscribe: client.subscribe.bind(client) });
    const attachment = await terminal.attach({ serverId: SERVER, projectId: "project-a", sessionId, clientId: "viewer", fromPosition: 0 });
    const skips = [];
    attachment.onEvent((event) => { if (event.type === "skip") skips.push(event); });

    const state = service.start(sessionId, { projectId: "project-a" });
    // Never acknowledged: far more than the presentation lane may carry.
    const expected = [];
    for (let index = 0; index < 64; index += 1) {
      const line = `line-${String(index).padStart(3, "0")}-${"r".repeat(240)}\r\n`;
      expected.push(line);
      ptyFactory.ptys[0].emit(line);
    }
    for (let turn = 0; turn < 1_000 && skips.length === 0; turn += 1) await new Promise((resolve) => setImmediate(resolve));
    assert.equal(congestion.length > 0, true, "the presentation lane congested");
    assert.equal(skips.length > 0, true, "the renderer was told it skipped output");
    service.stop(sessionId);

    const chunk = service.readRecordingChunk({ recordingId: state.recordingId, maxBytes: 256 * 1024 });
    const [, ...events] = chunk.content.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const recorded = events.filter((event) => event[1] === "o").map((event) => event[2]).join("");
    assert.equal(recorded, expected.join(""), "recording retains the complete raw stream the renderer skipped");
    await attachment.detach().catch(() => undefined);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown?.().catch?.(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
});


// @covers recording: Replaceable recording observers
// @covers recording: Shared terminal tab recording state
test("recording state follows a terminal across clients and reloads", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-observers-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  const projectId = "project-a";
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId, viewId, root: "/repo/project-a", name: "Project A" } }).ok, true);
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: SERVER });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: ["workspace", "terminal", "recordings"],
    ptyFactory: createPtyFactory(),
    workspace,
    recordings: new ServerRecordingAdapter(service, { serverId: SERVER }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const connections = [];
  t.after(async () => {
    try {
      for (const close of connections) await close();
      await composition.shutdown();
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });

  async function connect(clientId) {
    const pair = createInMemoryTransportPair();
    const serverTask = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId, capabilities: ["workspace.v1"] });
    const close = async () => {
      await client.close();
      await serverTask;
    };
    connections.push(close);
    await pair.open();
    await client.connect();
    return { client, close, recordings: new RecordingsClient(new TerminayClientFacade(client)) };
  }

  async function terminalState(view, sessionId) {
    const { result: snapshot } = await view.client.query("workspace.snapshot");
    const panel = Object.values(snapshot.panels).find((candidate) => candidate.type === "terminal" && candidate.sessionId === sessionId);
    assert.ok(panel, "the workspace contains the exact terminal");
    return { status: panel.recordingStatus ?? "idle", id: panel.recordingId ?? null };
  }

  const initiating = await connect("initiating-view");
  const { result: { sessionId } } = await initiating.client.command("terminal.create", { projectId, cwd: "/repo/project-a", cols: 80, rows: 24 });
  const { result: { sessionId: otherSession } } = await initiating.client.command("terminal.create", { projectId, cwd: "/repo/project-a", cols: 80, rows: 24 });
  const started = await initiating.recordings.start(sessionId, { projectId });
  assert.equal(started.status, "recording");
  assert.ok(started.recordingId);
  const active = { status: "recording", id: started.recordingId };
  const idle = { status: "idle", id: null };

  const second = await connect("second-view");
  assert.equal((await second.recordings.get(started.recordingId))?.recordingState, "recording");
  await t.test("new connection sees active capture for the exact session", async () => {
    assert.deepEqual(await terminalState(second, sessionId), active);
    assert.deepEqual(await terminalState(second, otherSession), idle);
  });

  await second.close();
  connections.pop();
  const reloaded = await connect("second-view");
  await t.test("reloading the second view restores the active recording", async () => {
    assert.equal((await reloaded.recordings.get(started.recordingId))?.recordingState, "recording");
    assert.deepEqual(await terminalState(reloaded, sessionId), active);
  });

  await t.test("stopping from the second view clears the active recording in both views", async () => {
    const beforeStop = await terminalState(initiating, sessionId);
    const stopped = await reloaded.recordings.stop(sessionId, { projectId });
    assert.equal(stopped.status, "idle");
    assert.equal((await reloaded.recordings.get(started.recordingId))?.recordingState, "completed");
    assert.deepEqual({
      beforeStop,
      afterInInitiatingView: await terminalState(initiating, sessionId),
      afterInSecondView: await terminalState(reloaded, sessionId),
    }, {
      beforeStop: active,
      afterInInitiatingView: idle,
      afterInSecondView: idle,
    });
  });
});
