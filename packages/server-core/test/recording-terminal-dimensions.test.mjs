import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordingsClient, TerminayClient, TerminayClientFacade, TerminayTerminalClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  NodeRecordingStorage,
  RecordingService,
  ServerRecordingAdapter,
  ServerSettingsRepository,
  ShellProfileCatalogueService,
  ShellProfileDiscoveryService,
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

function createPtyFactory({ startupOutput, startupExit } = {}) {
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
        onData(listener) {
          pty.dataListeners.add(listener);
          if (startupOutput !== undefined) listener(encoder.encode(startupOutput));
          return () => pty.dataListeners.delete(listener);
        },
        onExit(listener) {
          const exitCode = startupExit?.();
          if (exitCode !== undefined) queueMicrotask(() => listener({ exitCode, signal: null }));
          return () => undefined;
        },
        onForegroundProcess() { return () => undefined; },
        emit(text) { for (const listener of pty.dataListeners) listener(encoder.encode(text)); },
      };
      ptys.push(pty);
      return pty;
    },
  };
}

// @covers recording: Recording defaults and controls
// @covers recording: Capture lifecycle boundaries
test("workspace automatic recording captures the first shell output before the create reply", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-startup-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  const projectId = "project-a";
  const cwd = "/repo/project-a";
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId, viewId, root: cwd, name: "project-a" } }).ok, true);
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: join(home, "recordings"),
    serverId: SERVER,
    defaultRecordNewTerminals: true,
  });
  const first = "first shell output\r\n";
  const second = "second output\r\n";
  // A PTY can deliver buffered output as soon as its data listener is attached.
  const ptyFactory = createPtyFactory({ startupOutput: first });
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
  const client = new TerminayClient({ transport: pair.client, clientId: "recorder", capabilities: ["workspace.v1", "recordings"] });
  const recordings = new RecordingsClient(new TerminayClientFacade(client));
  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", { projectId, cwd, cols: 132, rows: 41 }, { commandId: "create" });
    assert.equal(created.ok, true);
    const { sessionId } = created.result;
    const automaticState = service.getState(sessionId);

    // Reproduce the follow-up start from the workspace and check idempotence.
    const started = await recordings.start(sessionId, { projectId });
    ptyFactory.ptys[0].emit(second);
    await recordings.stop(sessionId, { projectId });
    const chunk = await recordings.replay(started.recordingId);
    const [header, ...events] = chunk.content.trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(events.map((event) => [event[1], event[2]]), [["o", first], ["o", second]]);
    assert.equal(automaticState.status, "recording");
    assert.equal(automaticState.recordingId, started.recordingId);
    assert.deepEqual([header.term.cols, header.term.rows], [132, 41]);
    assert.equal((await recordings.list({ projectId })).total, 1);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown?.().catch?.(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Recording defaults and controls
// @covers recording: Capture lifecycle boundaries
// @covers recording: Recording failure does not affect the PTY
test("resolved workspace launches apply recording policy and publish the cast lifecycle", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-resolved-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  const projectId = "project-a";
  const cwd = "/repo/project-a";
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId, viewId, root: cwd, name: "Alpha", color: "#336699" } }).ok, true);
  assert.equal(workspace.apply({ commandId: "folder", command: { type: "folder.create", projectId, name: "Shells" } }).ok, true);
  const folderId = workspace.state.projects[projectId].folderIds.at(-1);
  const settings = new ServerSettingsRepository({ load: async () => undefined, commit: async () => undefined });
  await settings.load();
  const discovery = new ShellProfileDiscoveryService({
    platform: "linux",
    accountShell: "/bin/bash",
    readEtcShells: async () => "/bin/bash\n",
    probeExecutable: async (candidate) => candidate === "/bin/bash" ? candidate : null,
  });
  const profiles = new ShellProfileCatalogueService({ settings, discovery, projectReferences: () => [] });
  const root = join(home, "recordings");
  const storage = new NodeRecordingStorage({ homeDirectory: home, recordingRoot: root });
  const createRecording = storage.createRecording.bind(storage);
  let recorderUnavailable = false;
  storage.createRecording = (...args) => {
    if (recorderUnavailable) throw new Error("recording storage unavailable");
    return createRecording(...args);
  };
  let enabled = false;
  let exitCode;
  const service = new RecordingService({
    storage, recordingRoot: root, homeDirectory: home, serverId: SERVER,
    defaultRecordNewTerminals: () => enabled,
  });
  const pty = createPtyFactory({ startupOutput: "start\r\n", startupExit: () => exitCode });
  const spawn = pty.spawn.bind(pty);
  let spawnFailure = false;
  let spawningSessionId;
  pty.spawn = (launch) => {
    spawningSessionId = launch.sessionId;
    assert.equal(service.getState(launch.sessionId).status, recorderUnavailable ? "failed" : enabled ? "recording" : "idle");
    if (spawnFailure) throw new Error("PTY failed to start");
    return spawn(launch);
  };
  const composition = createServerCoreComposition({
    serverId: SERVER,
    serverVersion: "test",
    capabilities: [],
    ptyFactory: pty,
    workspace,
    terminalProfiles: profiles,
    terminalLaunchPathAuthority: {
      canonicalDirectory: async (value) => value === cwd || value === "/home" ? value : null,
      homeDirectory: async () => "/home",
      isRoot: (value) => value === "/",
    },
    recordings: new ServerRecordingAdapter(service, { serverId: SERVER }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
  });
  const connections = [];
  async function connect(clientId) {
    const pair = createInMemoryTransportPair();
    const task = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId, capabilities: ["workspace.v1", "workspace-auto-recording.v1"] });
    connections.push({ client, task });
    await pair.open();
    await client.connect();
    return client;
  }
  try {
    const client = await connect("creator");
    const recordings = new RecordingsClient(new TerminayClientFacade(client));
    const create = (commandId, fields = {}) => client.command("terminal.create", { projectId, cwd, folderId, ...fields }, { commandId });
    const off = await create("off", { recordNewTerminals: true });
    assert.equal(off.ok, true);
    assert.equal(service.activeCount, 0);

    enabled = true;
    exitCode = 7;
    const quick = await create("quick");
    assert.equal(quick.ok, true);
    assert.equal(quick.result.launch.profileId, "system");
    assert.equal(service.activeCount, 0);
    const completed = service.list({ projectId }).items[0];
    assert.equal(completed.sessionId, quick.result.sessionId);
    assert.equal(completed.title, "Terminal 2");
    assert.equal(completed.projectName, "Alpha");
    assert.equal(completed.shellName, "bash");
    assert.equal(completed.recordingState, "completed");
    assert.equal(completed.exitCode, 7);
    const lateStart = await recordings.start(quick.result.sessionId, { projectId });
    assert.equal(lateStart.status, "idle");
    assert.equal(service.list({ projectId }).total, 1);
    const quickPanel = Object.values(workspace.state.panels).find((panel) => panel.sessionId === quick.result.sessionId);
    assert.deepEqual(quickPanel.recording, { status: "idle", recordingId: completed.recordingId });
    await client.command("workspace.command", { command: { type: "panel.close", panelId: quickPanel.id } }, { commandId: "close-quick" });
    composition.terminal.releaseSession(quick.result.sessionId);
    await assert.rejects(recordings.start(quick.result.sessionId, { projectId }), /terminal session does not exist/i);
    assert.equal(service.list({ projectId }).total, 1);
    const cast = service.readRecordingChunk({ recordingId: completed.recordingId });
    const [, ...events] = cast.content.trimEnd().split("\n").map((line) => JSON.parse(line));
    assert.deepEqual(events.map((event) => event.slice(1)), [["o", "start\r\n"], ["x", "7"]]);

    exitCode = undefined;
    const live = await create("live");
    assert.equal(live.ok, true);
    const recordingId = service.getState(live.result.sessionId).recordingId;
    const observer = await connect("observer");
    const getPanel = async () => {
      const { result } = await observer.query("workspace.snapshot", {});
      return Object.values(result.panels).find((panel) => panel.sessionId === live.result.sessionId);
    };
    const activePanel = await getPanel();
    assert.equal(activePanel.folderId, folderId);
    assert.deepEqual(activePanel.recording, { status: "recording", recordingId });
    const revisionDuringRecording = workspace.state.revision;
    pty.ptys.at(-1).emit("no workspace commit for output\r\n");
    assert.equal(workspace.state.revision, revisionDuringRecording);
    await assert.rejects(client.command("workspace.command", {
      command: { type: "panel.update", panelId: activePanel.id, patch: { recording: { status: "idle", recordingId } } },
    }, { commandId: "forged" }), /recording state are server-assigned/u);
    assert.deepEqual((await getPanel()).recording, activePanel.recording);

    enabled = false;
    const later = await create("later");
    assert.equal(later.ok, true);
    assert.equal(service.getState(later.result.sessionId).status, "idle");
    assert.equal(service.getState(live.result.sessionId).status, "recording");
    await recordings.stop(live.result.sessionId, { projectId });
    assert.deepEqual((await getPanel()).recording, { status: "idle", recordingId });

    enabled = true;
    await assert.rejects(create("rejected", { cwd: "/missing" }), /terminal folder does not exist/i);
    assert.equal(service.list({ projectId }).total, 2);
    spawnFailure = true;
    await assert.rejects(create("failed"), /terminal process could not be started/i);
    assert.equal(service.activeCount, 0);
    assert.equal(service.list({ projectId, state: "failed" }).total, 1);
    assert.equal(service.getState(spawningSessionId).status, "failed");

    spawnFailure = false;
    recorderUnavailable = true;
    const stillStarts = await create("unavailable");
    assert.equal(stillStarts.ok, true);
    assert.equal(stillStarts.result.status, "running");
    assert.equal(service.getState(stillStarts.result.sessionId).status, "failed");
  } finally {
    for (const { client, task } of connections) {
      await client.close().catch(() => undefined);
      await task.catch(() => undefined);
    }
    await composition.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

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

// @covers recording: Writer integrity
test("a completed recording replays escape-heavy PTY output through EOF", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-escaped-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  const projectId = "project-a";
  const cwd = "/repo/project-a";
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId, viewId, root: cwd, name: "project-a" } }).ok, true);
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
  const client = new TerminayClient({ transport: pair.client, clientId: "recorder", capabilities: ["workspace.v1", "recordings"] });
  const recordings = new RecordingsClient(new TerminayClientFacade(client));
  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", { projectId, cwd, cols: 80, rows: 24 }, { commandId: "create" });
    assert.equal(created.ok, true);
    const { sessionId } = created.result;
    const { recordingId } = await recordings.start(sessionId, { projectId });
    const output = String.fromCharCode(0).repeat(48 * 1024);
    ptyFactory.ptys[0].emit(output);
    ptyFactory.ptys[0].emit("done");
    await recordings.stop(sessionId, { projectId });
    assert.equal((await recordings.get(recordingId)).recordingState, "completed");

    const readers = {
      service: (options) => service.readRecordingChunk({ recordingId, ...options }),
      framed: (options) => recordings.replay(recordingId, options),
    };
    for (const [name, read] of Object.entries(readers)) {
      await t.test(name, async () => {
        const maxBytes = 256 * 1024;
        const lines = [];
        let start = 0;
        let chunk;
        do {
          chunk = await read({ start, maxBytes });
          assert.equal(chunk.start, start);
          assert.ok(chunk.nextOffset > start);
          if (chunk.eof) assert.equal(chunk.incompleteTail, false);
          assert.ok(chunk.content.endsWith("\n"));
          assert.equal(Buffer.byteLength(chunk.content), chunk.nextOffset - start);
          assert.ok(chunk.nextOffset - start <= maxBytes);
          lines.push(...chunk.content.slice(0, -1).split("\n"));
          start = chunk.nextOffset;
        } while (!chunk.eof);
        assert.equal(start, chunk.totalSize);

        const [header, ...events] = lines.map((line) => JSON.parse(line));
        assert.equal(header.version, 3);
        assert.ok(events.every((event) => event[1] === "o"));
        assert.equal(events.at(-1)[2], "done");
        const replayed = events.map((event) => event[2]).join("");
        assert.deepEqual(encoder.encode(replayed), encoder.encode(`${output}done`));
      });
    }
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
    return {
      status: panel.recording?.status ?? "idle",
      id: panel.recording?.status === "recording" ? panel.recording.recordingId : null,
    };
  }

  const initiating = await connect("initiating-view");
  await t.test("recording follows a live session that has no workspace panel", async () => {
    const session = await composition.terminal.createSession({ projectId, cwd: "/repo/project-a", cols: 80, rows: 24 });
    assert.equal(workspace.state.terminalSessions[session.sessionId], undefined);
    await assert.rejects(initiating.recordings.start(session.sessionId, { projectId: "other-project" }));
    const recording = await initiating.recordings.start(session.sessionId, { projectId });
    assert.equal(recording.status, "recording");
    await initiating.recordings.stop(session.sessionId, { projectId });
  });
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
