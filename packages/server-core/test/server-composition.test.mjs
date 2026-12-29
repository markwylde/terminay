import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { TerminayClient } from "@terminay/client-core";
import { LANGUAGE_OPERATIONS } from "@terminay/protocol";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  AgentStatusService,
  CanonicalProjectPathResolver,
  createServerCoreComposition,
  TerminalActivityService,
  TerminalService,
  ServerSettingsRepository,
  WorkspaceStore,
  createInitialWorkspace,
} from "../dist/index.js";

/** Every server composes MCP approvals, workspace view and app windows
 * (ADR-0108), so every server advertises them. */
const ALWAYS_COMPOSED_CAPABILITIES = [
  "mcp-approvals.v1", "workspace-view.v1", "app-windows.v1", "app-window-mirror.v1", "app-window-attachments.v1",
  "terminal-file-drop.v1",
];
const ALWAYS_COMPOSED_QUERIES = [
  "app-windows.content", "app-windows.list", "app-windows.mirror.status", "app-windows.view-response", "mcp.approvals.get",
];
const ALWAYS_COMPOSED_COMMANDS = [
  "app-windows.close", "app-windows.context", "app-windows.message", "app-windows.message-begin",
  "app-windows.message-cancel", "app-windows.message-finish", "app-windows.message-part",
  "app-windows.mirror.publish", "app-windows.mirror.resync", "app-windows.mirror.unwatch",
  "app-windows.mirror.watch", "app-windows.set-state", "app-windows.view-request",
  "mcp.approvals.decide", "workspace-view.attach", "workspace-view.respond",
];


/**
 * Publish reduced entries as the session-source bridge would: one revision per
 * step, bound to the terminal `identity` names.
 */
async function publishAgentLifecycle(agents, identity, steps) {
  const providerId = "example.agent/test";
  const sessionId = `provider-${identity.sessionId}`;
  let current = {
    entryId: `entry-${identity.sessionId}`,
    kind: "root",
    provider: providerId,
    harness: "example-cli",
    agentId: sessionId,
    sessionId,
    activationTerminalSessionId: identity.sessionId,
    external: false,
    projectIds: [identity.projectId],
    state: "idle",
    stateStartedAt: 1,
    createdAt: 1,
    updatedAt: 1,
    active: true,
    activeTools: [],
    unread: false,
    terminalSessionId: identity.sessionId,
    inProcess: false,
    openSubagents: 0,
  };
  for (const step of steps) {
    current = step.kind === "wait.started"
      ? { ...current, state: step.state, waitingReason: step.reason, unread: true, updatedAt: current.updatedAt + 1 }
      : { ...current, ...(step.title === undefined ? {} : { displayName: step.title }), updatedAt: current.updatedAt + 1 };
    assert.equal(agents.applyEntries([current]), true);
  }
}

/**
 * Records a subscription's payloads; `received(count)` settles once that many
 * have arrived.
 */
function recordEvents(subscription) {
  const payloads = [];
  const waiters = new Set();
  const remove = subscription.onEvent((event) => {
    payloads.push(event.payload);
    for (const waiter of [...waiters]) waiter();
  });
  const received = (count) => new Promise((resolve) => {
    const check = () => {
      if (payloads.length < count) return;
      waiters.delete(check);
      resolve();
    };
    waiters.add(check);
    check();
  });
  return { payloads, remove, received };
}

function createPtyFactory() {
  const processes = [];
  const spawnWaiters = new Set();
  return {
    processes,
    /** Settles once this many PTYs have been spawned. */
    spawned: (count) => new Promise((resolve) => {
      if (processes.length >= count) return resolve();
      spawnWaiters.add({ count, resolve });
    }),
    spawn(options) {
      const dataListeners = new Set();
      const exitListeners = new Set();
      const process = {
        pid: 7100 + processes.length,
        options,
        writes: [],
        resizes: [],
        kills: [],
        write(bytes) { this.writes.push(new Uint8Array(bytes)); },
        resize(dimensions) { this.resizes.push({ ...dimensions }); },
        kill(signal) { this.kills.push(signal ?? null); },
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener); },
        onExit(listener) { exitListeners.add(listener); return () => exitListeners.delete(listener); },
        emitData(value) { for (const listener of dataListeners) listener(value); },
      };
      processes.push(process);
      for (const waiter of [...spawnWaiters]) {
        if (processes.length < waiter.count) continue;
        spawnWaiters.delete(waiter);
        waiter.resolve();
      }
      return process;
    },
  };
}

test("composition owns TerminalService and exposes a complete merged registry", async () => {
  const pty = createPtyFactory();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "embedded-server",
    serverVersion: "1.0.0",
    capabilities: ["workspace"],
    ptyFactory: pty,
    operations: {
      queries: { "workspace.ping": () => ({ ok: true }) },
      policies: { "workspace.ping": { scope: "read" } },
    },
  });

  assert.ok(composition.terminal instanceof TerminalService);
  assert.equal(composition.terminal.serverId, "embedded-server");
  assert.equal(composition.operations.queries.get("terminal.list") !== undefined, true);
  assert.equal(composition.operations.queries.get("terminal.presentation-checkpoint") !== undefined, true);
  assert.equal(composition.operations.commands.get("terminal.attach") !== undefined, true);
  assert.equal(composition.operations.queries.get("workspace.ping") !== undefined, true);
  assert.deepEqual(composition.coreOptions.capabilities, ["workspace", "terminal.v1", "server.upgrade", "server.upgrade.attempts", "host-stats.v1", "server-performance.v1", ...ALWAYS_COMPOSED_CAPABILITIES]);
  assert.equal(composition.coreOptions.commands.get("terminal.input") !== undefined, true);

  const identity = {
    serverId: "embedded-server",
    projectId: "project-a",
    sessionId: "session-a",
  };
  const session = await composition.terminal.createSession({
    projectId: identity.projectId,
    sessionId: identity.sessionId,
    cols: 80,
    rows: 24,
  });
  assert.equal(session.sessionId, identity.sessionId);

  await composition.shutdown();
  assert.equal(composition.terminal.getSession(identity).status, "interrupted");
});

test("composition enumerates every server-ready AI, Git, recording, and settings operation", async () => {
  const gitOperations = {
    queries: Object.fromEntries([
      "git.status", "git.branch", "git.diff", "git.worktrees.list",
    ].map((name) => [name, () => null])),
    commands: Object.fromEntries([
      "git.worktree.open-terminal", "git.worktree.switch-project",
      "git.worktree.rename", "git.worktree.reveal", "git.worktree.copy",
      "git.worktree.pull", "git.worktree.remove", "git.quick-push.propose",
      "git.quick-push.approve",
    ].map((name) => [name, () => null])),
  };
  gitOperations.policies = Object.fromEntries([
    ...Object.keys(gitOperations.queries).map((name) => [name, { scope: "read" }]),
    ...Object.keys(gitOperations.commands).map((name) => [name, { scope: "write" }]),
  ]);
  const recordingOperations = {
    queries: {
      "recordings.list": () => null,
      "recordings.replay": () => null,
    },
    commands: Object.fromEntries([
      "recordings.start", "recordings.stop", "recordings.delete", "recordings.reveal",
    ].map((name) => [name, () => null])),
  };
  recordingOperations.policies = Object.fromEntries([
    ...Object.keys(recordingOperations.queries).map((name) => [name, { scope: "read" }]),
    ...Object.keys(recordingOperations.commands).map((name) => [name, { scope: "write" }]),
  ]);
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "surface-server",
    serverVersion: "1.0.0",
    capabilities: [],
    ptyFactory: createPtyFactory(),
    ai: {
      listModels: async () => [],
      status: () => undefined,
      generate: async () => null,
      transcribe: async () => null,
      cancel: () => false,
    },
    git: { operations: () => gitOperations },
    recordings: {
      service: {
        appendOutput() {},
        finalize() {},
        shutdown() {},
      },
      operations: () => recordingOperations,
    },
    settings: new ServerSettingsRepository({
      load: async () => undefined,
      commit: async () => undefined,
    }),
  });
  try {
    const expectedQueries = [
      "ai.dictation.credential.status", "ai.dictation.runtime.status",
      "ai.models.list", "ai.request.status",
      ...Object.keys(gitOperations.queries),
      ...Object.keys(recordingOperations.queries),
      "settings.get",
      "server.upgrade.attempt", "server.upgrade.status",
      "server-performance.snapshot",
      "terminal.cwd", "terminal.launchers", "terminal.list", "terminal.presentation-checkpoint", "terminal.wait-inactivity",
      ...ALWAYS_COMPOSED_QUERIES,
    ];
    const expectedCommands = [
      "ai.dictation.credential.clear", "ai.dictation.credential.set",
      "ai.dictation.runtime.install", "ai.dictation.transcribe",
      "ai.metadata.generate", "ai.request.cancel",
      ...Object.keys(gitOperations.commands),
      ...Object.keys(recordingOperations.commands),
      "settings.update", "settings.reset",
      "server.upgrade.start", "server.upgrade.check",
      "host-stats.watch", "host-stats.unwatch",
      "terminal.create", "terminal.attach", "terminal.resume", "terminal.ack",
      "terminal.input", "terminal.presentation", "terminal.resize", "terminal.kill", "terminal.detach",
      "terminal.materialize-clipboard-image",
      "terminal.drop-begin", "terminal.drop-part", "terminal.drop-finish", "terminal.drop-cancel",
      ...ALWAYS_COMPOSED_COMMANDS,
    ];
    assert.deepEqual([...composition.operations.queries.keys()].sort(), expectedQueries.sort());
    assert.deepEqual([...composition.operations.commands.keys()].sort(), expectedCommands.sort());
    for (const operation of [...expectedQueries, ...expectedCommands]) {
      assert.equal(composition.coreOptions.policies.get(operation) !== undefined, true, operation);
    }
    assert.deepEqual(
      composition.coreOptions.capabilities,
      ["terminal.v1", "server.upgrade", "server.upgrade.attempts", "host-stats.v1", "server-performance.v1", ...ALWAYS_COMPOSED_CAPABILITIES, "dictation.v1", "git.v1", "recording.v1", "settings.v1"],
    );
  } finally {
    await composition.shutdown();
  }
});

test("composition does not advertise optional authorities that are absent", async () => {
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "minimal-surface-server",
    serverVersion: "1.0.0",
    capabilities: [],
    ptyFactory: createPtyFactory(),
  });
  try {
    // Every server says whether it has an upgrade to offer; this one has none.
    assert.deepEqual(composition.coreOptions.capabilities, ["terminal.v1", "server.upgrade", "server.upgrade.attempts", "host-stats.v1", "server-performance.v1", ...ALWAYS_COMPOSED_CAPABILITIES]);
    for (const prefix of ["ai.", "git.", "recordings.", "settings.", "macros."]) {
      assert.equal(
        [...composition.operations.queries.keys(), ...composition.operations.commands.keys()]
          .some((operation) => operation.startsWith(prefix)),
        false,
        prefix,
      );
    }
  } finally {
    await composition.shutdown();
  }
});

test("the composed core serves terminal operations through its transport-neutral accept surface", async () => {
  const pty = createPtyFactory();
  const closedClients = [];
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "message-port-server",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    onConnectionClosed: (connectionId, clientId) => closedClients.push({ connectionId, clientId }),
  });
  const identity = {
    serverId: "message-port-server",
    projectId: "project-a",
    sessionId: "session-a",
  };
  await composition.terminal.createSession({
    projectId: identity.projectId,
    sessionId: identity.sessionId,
    cols: 80,
    rows: 24,
  });

  // This is the exact structural surface an Electron MessagePort adapter will
  // implement: a framed ByteTransport passed to ServerCore.accept().
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({
    transport: pair.client,
    clientId: "desktop-client",
    capabilities: ["desktop"],
  });

  try {
    await pair.open();
    const hello = await client.connect();
    assert.equal(hello.serverId, identity.serverId);
    assert.deepEqual(hello.capabilities, ["desktop", "terminal.v1", "server.upgrade", "server.upgrade.attempts", "host-stats.v1", "server-performance.v1", ...ALWAYS_COMPOSED_CAPABILITIES]);

    const listed = await client.query("terminal.list", { projectId: identity.projectId });
    assert.equal(listed.result.sessions[0].sessionId, identity.sessionId);
    const attached = await client.command("terminal.attach", {
      clientId: "desktop-client",
      identity,
      fromPosition: 0,
    });
    assert.equal(typeof attached.result.attachmentId, "string");
    await client.command("terminal.detach", {
      clientId: "desktop-client",
      identity,
      attachmentId: attached.result.attachmentId,
    });
    assert.equal(composition.terminal.getSession(identity).status, "running");
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }

  assert.equal(closedClients.length, 1);
  assert.equal(closedClients[0].clientId, "desktop-client");
  assert.equal(closedClients[0].connectionId, connection.connectionId);
  assert.equal(composition.terminal.getSession(identity).status, "interrupted");
});

test("terminal.create commits a server-owned terminal panel before publishing workspace state", async () => {
  const workspace = new WorkspaceStore(createInitialWorkspace("workspace-terminal-server"));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(
    workspace.apply({
      commandId: "project-a",
      command: {
        type: "project.create",
        projectId: "project-a",
        viewId,
        root: "/repo/a",
        name: "Project A",
      },
    }).ok,
    true,
  );
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "workspace-terminal-server",
    serverVersion: "1.0.0",
    capabilities: ["workspace"],
    ptyFactory: createPtyFactory(),
    workspace,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({
    transport: pair.client,
    clientId: "workspace-terminal-client",
  });

  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", {
      projectId: "project-a",
      cwd: "/repo/a",
      cols: 80,
      rows: 24,
    });
    const sessionId = created.result.sessionId;
    const state = workspace.state;
    const panel = Object.values(state.panels).find((candidate) => candidate.sessionId === sessionId);
    assert.ok(panel);
    assert.equal(state.terminalSessions[sessionId].projectId, "project-a");
    assert.equal(panel.projectId, "project-a");
    assert.equal(panel.type, "terminal");
    assert.equal(panel.cwd, "/repo/a");
    assert.deepEqual(state.projects["project-a"].panelIds, [panel.id]);
    assert.equal(state.projects["project-a"].activePanelId, panel.id);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("project.close terminates project terminal sessions and removes their workspace records", async () => {
  const workspace = new WorkspaceStore(createInitialWorkspace("workspace-close-server"));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project-a", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/a", name: "Project A" } }).ok, true);
  const pty = createPtyFactory();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "workspace-close-server",
    serverVersion: "1.0.0",
    capabilities: ["workspace"],
    ptyFactory: pty,
    workspace,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({
    transport: pair.client,
    clientId: "workspace-close-client",
  });

  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", {
      projectId: "project-a",
      cwd: "/repo/a",
      cols: 80,
      rows: 24,
    });
    const sessionId = created.result.sessionId;
    assert.equal(workspace.state.terminalSessions[sessionId].projectId, "project-a");

    await client.command("workspace.command", {
      command: { type: "project.close", projectId: "project-a" },
    });

    assert.deepEqual(pty.processes[0].kills, [null]);
    assert.equal(workspace.state.projects["project-a"], undefined);
    assert.equal(workspace.state.terminalSessions[sessionId], undefined);
    assert.deepEqual(Object.values(workspace.state.panels), []);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("panel.close terminates a terminal session and removes it from the workspace snapshot", async () => {
  const pty = createPtyFactory();
  const workspace = new WorkspaceStore(createInitialWorkspace("workspace-panel-close-server"));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project-a", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/a", name: "A" } }).ok, true);
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "workspace-panel-close-server",
    serverVersion: "1.0.0",
    capabilities: ["workspace"],
    ptyFactory: pty,
    workspace,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({
    transport: pair.client,
    clientId: "workspace-panel-close-client",
  });

  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", {
      projectId: "project-a",
      cwd: "/repo/a",
      cols: 80,
      rows: 24,
    });
    const { sessionId } = created.result;
    const panelId = Object.values(workspace.state.panels).find((panel) => panel.sessionId === sessionId)?.id;
    assert.equal(typeof panelId, "string");
    assert.equal(workspace.state.terminalSessions[sessionId].projectId, "project-a");
    assert.equal(workspace.state.panels[panelId].sessionId, sessionId);

    await client.command("workspace.command", {
      command: { type: "panel.close", panelId },
    });

    assert.deepEqual(pty.processes[0].kills, [null]);
    assert.equal(workspace.state.panels[panelId], undefined);
    assert.equal(workspace.state.terminalSessions[sessionId], undefined);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("composition feeds PTY bytes into the activity service and serves its snapshot through the same protocol", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "activity-server" });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "activity-server",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const identity = { serverId: "activity-server", projectId: "project-a", sessionId: "session-a" };
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
  await composition.terminal.input(identity, "\u001b[I");
  assert.equal(activity.get(identity).source, "init");
  await composition.terminal.input(identity, "echo activity\r");
  assert.equal(activity.get(identity).source, "structured:user-input");
  pty.processes[0].emitData("\u0007");
  assert.equal(activity.get(identity).attention, true);

  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "desktop-client" });
  try {
    await pair.open();
    await client.connect();
    assert.equal(composition.operations.queries.get("activity.close-preflight") !== undefined, true);
    const snapshot = await client.query("activity.snapshot");
    assert.equal(snapshot.result.sessions[identity.sessionId].attention, true);
    await client.command("activity.acknowledge", { projectId: identity.projectId, sessionId: identity.sessionId });
    assert.equal(activity.get(identity).acknowledged, true);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("thousands of pre-provider PTY callbacks remain one semantic activity transition and preserve terminal creation", async () => {
  const pty = createPtyFactory();
  let now = 0;
  const activity = new TerminalActivityService({ serverId: "activity-throughput-server", now: () => now, setTimeout: () => 1, clearTimeout: () => undefined });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "activity-throughput-server",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const identity = { serverId: "activity-throughput-server", projectId: "project-a", sessionId: "noisy-session" };
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
  const pair = createInMemoryTransportPair();
  let blockServerWrites = false;
  let releaseServerWrites = () => undefined;
  let serverWriteGate = Promise.resolve();
  const serverTransport = new Proxy(pair.server, {
    get(target, property) {
      if (property === "waitForWritable") return async (requiredBytes, signal) => {
        if (blockServerWrites) await serverWriteGate;
        return target.waitForWritable(requiredBytes, signal);
      };
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const connection = composition.core.accept(serverTransport);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "throughput-client", capabilities: ["events.resync"] });
  let subscription;
  try {
    await pair.open();
    await client.connect();
    subscription = await client.subscribe("activity");
    blockServerWrites = true;
    serverWriteGate = new Promise((resolve) => { releaseServerWrites = resolve; });
    for (let index = 0; index < 5_000; index += 1) {
      now += 1;
      pty.processes[0].emitData("codex transcript output\r\n");
    }
    assert.equal(activity.revision, 1, "raw throughput publishes only idle-to-working");
    assert.equal(activity.get(identity).updatedAt, 1);
    const create = client.command("terminal.create", { projectId: "project-a", cwd: "/repo/a", cols: 80, rows: 24 });
    // The server has handled the create while every write it makes is held.
    await pty.spawned(2);
    assert.equal(connection.state, "open");
    releaseServerWrites();
    blockServerWrites = false;
    const created = await create;
    assert.equal(typeof created.result.sessionId, "string");
    assert.equal(composition.terminal.listSessions().filter((session) => session.projectId === "project-a").length, 2);
  } finally {
    releaseServerWrites();
    await subscription?.unsubscribe().catch(() => undefined);
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("framed activity snapshots preserve OSC progress and command completion for the exact session", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "activity-completion-server" });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "activity-completion-server",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const identity = { serverId: "activity-completion-server", projectId: "project-a", sessionId: "session-a" };
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
  const pair = createInMemoryTransportPair();
  const serverTask = composition.core.accept(pair.server).start();
  const client = new TerminayClient({ transport: pair.client, clientId: "completion-client" });
  try {
    await pair.open();
    await client.connect();
    pty.processes[0].emitData("\u001b]9;4;0\u0007");
    let snapshot = await client.query("activity.snapshot");
    assert.equal(snapshot.result.sessions["session-a"].status, "idle");
    assert.equal(snapshot.result.sessions["session-a"].claimed, true);
    assert.equal(snapshot.result.sessions["session-a"].source, "structured:progress");

    pty.processes[0].emitData("\u001b]133;C\u0007");
    pty.processes[0].emitData("\u001b]133;D;0\u0007");
    snapshot = await client.query("activity.snapshot");
    assert.equal(snapshot.result.sessions["session-a"].status, "idle");
    assert.equal(snapshot.result.sessions["session-a"].exitCode, 0);
    assert.equal(snapshot.result.sessions["session-a"].source, "structured:command");
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("composition is the single owner of agent and PTY lifecycle", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "agent-lifecycle-server" });
  const agents = new AgentStatusService({
    activity,
  });
  let stopCalls = 0;
  const stop = agents.stop.bind(agents);
  agents.stop = async () => {
    stopCalls += 1;
    await stop();
  };
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "agent-lifecycle-server",
    serverVersion: "1.0.0",
    capabilities: ["agents"],
    ptyFactory: pty,
    activity,
    agents,
  });

  await composition.start();
  const identity = { serverId: "agent-lifecycle-server", projectId: "project-a", sessionId: "session-a" };
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
  assert.equal(agents.listening, true);
  assert.deepEqual(pty.processes[0].options.env ?? {}, {});

  await composition.shutdown();
  assert.equal(composition.terminal.getSession(identity).status, "interrupted");
  assert.equal(agents.listening, false);
  assert.equal(stopCalls, 1);
});

test("composition coalesces concurrent lifecycle calls and cannot restart after shutdown", async () => {
  const activity = new TerminalActivityService({ serverId: "composition-lifecycle-server" });
  const agents = new AgentStatusService({ activity });
  let starts = 0;
  let stops = 0;
  const start = agents.start.bind(agents);
  const stop = agents.stop.bind(agents);
  agents.start = async () => { starts += 1; await start(); };
  agents.stop = async () => { stops += 1; await stop(); };
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "composition-lifecycle-server", serverVersion: "1.0.0", capabilities: ["agents"],
    ptyFactory: createPtyFactory(), activity, agents,
  });
  await Promise.all([composition.start(), composition.start()]);
  assert.equal(starts, 1);
  await Promise.all([composition.shutdown(), composition.shutdown()]);
  assert.equal(stops, 1);
  await assert.rejects(() => composition.start(), /stopped/u);
});

test("activity acknowledgement survives a real client reconnect and remains project/session-bound", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "activity-reconnect-server" });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "activity-reconnect-server",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const projectA = { serverId: "activity-reconnect-server", projectId: "project-a", sessionId: "session-a" };
  const projectB = { serverId: "activity-reconnect-server", projectId: "project-b", sessionId: "session-b" };
  await composition.terminal.createSession({ projectId: projectA.projectId, sessionId: projectA.sessionId, cols: 80, rows: 24 });
  await composition.terminal.createSession({ projectId: projectB.projectId, sessionId: projectB.sessionId, cols: 80, rows: 24 });
  pty.processes[0].emitData("\u0007");

  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair();
    const serverTask = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId });
    await pair.open();
    await client.connect();
    return { client, serverTask };
  };

  const first = await connect("activity-client-one");
  try {
    const beforeDisconnect = await first.client.query("activity.snapshot");
    assert.equal(beforeDisconnect.result.sessions[projectA.sessionId].attention, true);
    assert.equal(beforeDisconnect.result.sessions[projectA.sessionId].acknowledged, false);
  } finally {
    await first.client.close();
    await first.serverTask.catch(() => undefined);
  }

  const reconnected = await connect("activity-client-two");
  try {
    const afterReconnect = await reconnected.client.query("activity.snapshot");
    assert.equal(afterReconnect.result.sessions[projectA.sessionId].attention, true);
    assert.equal(afterReconnect.result.sessions[projectA.sessionId].acknowledged, false);

    await assert.rejects(
      () => reconnected.client.command("activity.acknowledge", { projectId: projectA.projectId, sessionId: projectB.sessionId }),
      (error) => error?.code === "internal",
    );
    const afterRejectedAcknowledgement = await reconnected.client.query("activity.snapshot");
    assert.equal(afterRejectedAcknowledgement.result.sessions[projectA.sessionId].acknowledged, false);
    await reconnected.client.command("activity.acknowledge", {
      projectId: projectA.projectId,
      sessionId: projectA.sessionId,
    });
    const afterAcknowledgement = await reconnected.client.query("activity.snapshot");
    assert.equal(afterAcknowledgement.result.sessions[projectA.sessionId].acknowledged, true);
  } finally {
    await reconnected.client.close();
    await reconnected.serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("two clients receive one canonical reduced agent sequence and reconnect to the live snapshot", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "agent-sequence-server", now: () => 100 });
  const agents = new AgentStatusService({ activity, now: () => 100 });
  await agents.start();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "agent-sequence-server",
    serverVersion: "1.0.0",
    capabilities: ["agents"],
    ptyFactory: pty,
    activity,
    agents,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const identity = { serverId: "agent-sequence-server", projectId: "project-a", sessionId: "session-a" };
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });

  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair();
    const serverTask = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId });
    await pair.open();
    await client.connect();
    return { client, serverTask };
  };
  const first = await connect("agent-client-one");
  const second = await connect("agent-client-two");
  const firstSubscription = await first.client.subscribe("agent");
  const secondSubscription = await second.client.subscribe("agent");
  const firstRecord = recordEvents(firstSubscription);
  const secondRecord = recordEvents(secondSubscription);
  const { payloads: firstEvents, remove: removeFirst } = firstRecord;
  const { payloads: secondEvents, remove: removeSecond } = secondRecord;
  try {
    await publishAgentLifecycle(agents, identity, [
      { kind: "session.started", title: "Agent session" },
      { kind: "wait.started", waitId: "wait-1", state: "waiting", reason: "approval" },
    ]);
    await Promise.all([firstRecord.received(2), secondRecord.received(2)]);
    const firstSnapshot = await first.client.query("agent.snapshot");
    const secondSnapshot = await second.client.query("agent.snapshot");
    // Each snapshot reply is ordered after any further event on its connection.
    assert.equal(firstEvents.length, 2);
    assert.deepEqual(firstEvents, secondEvents);
    assert.doesNotMatch(JSON.stringify(firstEvents), /agent-sequence-token|fingerprint|fixture/);
    assert.deepEqual(firstSnapshot.result, secondSnapshot.result);

    await first.client.close();
    await first.serverTask.catch(() => undefined);
    const reconnected = await connect("agent-client-one-reconnected");
    try {
      const reconnectedSnapshot = await reconnected.client.query("agent.snapshot");
      assert.deepEqual(reconnectedSnapshot.result, secondSnapshot.result);
    } finally {
      await reconnected.client.close();
      await reconnected.serverTask.catch(() => undefined);
    }
  } finally {
    removeFirst();
    removeSecond();
    await firstSubscription.unsubscribe().catch(() => undefined);
    await secondSubscription.unsubscribe().catch(() => undefined);
    await second.client.close().catch(() => undefined);
    await second.serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("a terminal without a process-bound journal keeps fallback activity", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "agent-no-journal-server", now: () => 100 });
  const agents = new AgentStatusService({ activity, now: () => 100 });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "agent-no-journal-server",
    serverVersion: "1.0.0",
    capabilities: ["agents"],
    ptyFactory: pty,
    activity,
    agents,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const identity = { serverId: "agent-no-journal-server", projectId: "project-a", sessionId: "session-a" };
  const pair = createInMemoryTransportPair();
  const serverTask = composition.core.accept(pair.server).start();
  const client = new TerminayClient({ transport: pair.client, clientId: "no-journal-client" });
  try {
    await composition.start();
    await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
    pty.processes[0].emitData(new TextEncoder().encode("ordinary unmanaged output"));

    await pair.open();
    await client.connect();
    const agentSnapshot = await client.query("agent.snapshot");
    const activitySnapshot = await client.query("activity.snapshot");
    assert.deepEqual(agentSnapshot.result.entries, {});
    assert.equal(activitySnapshot.result.sessions[identity.sessionId].source, "raw:output");
    assert.equal(activitySnapshot.result.sessions[identity.sessionId].provider, undefined);

  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("project-scoped clients receive only their own agent snapshots and live events", async () => {
  const pty = createPtyFactory();
  const activity = new TerminalActivityService({ serverId: "agent-scope-server", now: () => 100 });
  const agents = new AgentStatusService({ activity, now: () => 100 });
  await agents.start();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "agent-scope-server",
    serverVersion: "1.0.0",
    capabilities: ["agents"],
    ptyFactory: pty,
    activity,
    agents,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "read", claims: { projectId: hello.clientId === "project-a-client" ? "project-a" : "project-b" } }),
  });
  const projectA = { serverId: "agent-scope-server", projectId: "project-a", sessionId: "session-a" };
  const projectB = { serverId: "agent-scope-server", projectId: "project-b", sessionId: "session-b" };
  await composition.terminal.createSession({ projectId: projectA.projectId, sessionId: projectA.sessionId, cols: 80, rows: 24 });
  await composition.terminal.createSession({ projectId: projectB.projectId, sessionId: projectB.sessionId, cols: 80, rows: 24 });
  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair();
    const serverTask = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId });
    await pair.open();
    await client.connect();
    return { client, serverTask };
  };
  const a = await connect("project-a-client");
  const b = await connect("project-b-client");
  const aSubscription = await a.client.subscribe("agent");
  const bSubscription = await b.client.subscribe("agent");
  const aRecord = recordEvents(aSubscription);
  const bRecord = recordEvents(bSubscription);
  const { payloads: aEvents, remove: removeA } = aRecord;
  const { payloads: bEvents, remove: removeB } = bRecord;
  try {
    await publishAgentLifecycle(agents, projectA, [{ kind: "session.started", title: "Project A" }]);
    await publishAgentLifecycle(agents, projectB, [{ kind: "session.started", title: "Project B" }]);
    await Promise.all([aRecord.received(1), bRecord.received(1)]);
    const snapshotA = await a.client.query("agent.snapshot");
    const snapshotB = await b.client.query("agent.snapshot");
    assert.deepEqual(Object.values(snapshotA.result.entries).map((entry) => entry.activationTerminalSessionId), ["session-a"]);
    assert.deepEqual(Object.values(snapshotB.result.entries).map((entry) => entry.activationTerminalSessionId), ["session-b"]);
    assert.ok(aEvents.length > 0);
    assert.ok(bEvents.length > 0);
    for (const payload of aEvents) assert.equal(Object.values(payload.entries).every((entry) => entry.activationTerminalSessionId === "session-a"), true);
    for (const payload of bEvents) assert.equal(Object.values(payload.entries).every((entry) => entry.activationTerminalSessionId === "session-b"), true);
    assert.equal(aEvents.some((payload) => Object.values(payload.entries).some((entry) => entry.activationTerminalSessionId === "session-a")), true);
    assert.equal(bEvents.some((payload) => Object.values(payload.entries).some((entry) => entry.activationTerminalSessionId === "session-b")), true);
  } finally {
    removeA(); removeB();
    await aSubscription.unsubscribe().catch(() => undefined);
    await bSubscription.unsubscribe().catch(() => undefined);
    await a.client.close().catch(() => undefined);
    await b.client.close().catch(() => undefined);
    await a.serverTask.catch(() => undefined);
    await b.serverTask.catch(() => undefined);
    await composition.shutdown();
  }
});

test("the composition modules have no Electron dependency", async () => {
  const coreSource = await readFile(new URL("../src/composition.ts", import.meta.url), "utf8");
  assert.doesNotMatch(coreSource, /(?:from|import\()\s*["']electron(?:["']|\/)/u);
});

test("duplicate operation names are rejected during composition", () => {
  assert.throws(
    () => createServerCoreComposition({
    allowUnresolvedTestSessions: true,
      serverId: "collision-server",
      serverVersion: "1.0.0",
      capabilities: [],
      ptyFactory: createPtyFactory(),
      operations: { queries: { "terminal.list": () => null } },
    }),
    /query operation is registered more than once: terminal\.list/u,
  );
});

test("startup does not wait for bot reconciliation, and bot triggers start once it finishes", async () => {
  let finishReconcile;
  const reconciled = new Promise((resolve) => { finishReconcile = resolve; });
  const calls = [];
  // Anything the composition reads that this test does not care about is a
  // no-op, so the fake stands in for the whole bot service.
  const inert = () => new Proxy(() => {}, {
    get: (_target, key) => (key === "then" ? undefined : inert()),
    apply: () => undefined,
  });
  const bots = new Proxy({
    reconcile: async () => { calls.push("reconcile"); await reconciled; calls.push("reconciled"); },
    triggers: { start: async () => { calls.push("triggers.start"); }, stop: () => { calls.push("triggers.stop"); } },
    additionalOperations: () => [],
    on: () => undefined,
    off: () => undefined,
    shutdown: async () => { calls.push("shutdown"); },
  }, { get: (target, key) => (key in target ? target[key] : key === "then" ? undefined : inert()) });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "bot-startup-server", serverVersion: "1.0.0", capabilities: [],
    ptyFactory: createPtyFactory(), bots,
  });
  await composition.start();
  assert.deepEqual(calls, ["reconcile"], "startup finished while reconciliation was still waiting");
  finishReconcile();
  for (let i = 0; i < 50 && !calls.includes("triggers.start"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, ["reconcile", "reconciled", "triggers.start"]);
  await composition.shutdown();
});

test("shutdown waits for bot reconciliation and never starts triggers after it", async () => {
  let finishReconcile;
  const reconciled = new Promise((resolve) => { finishReconcile = resolve; });
  const calls = [];
  const inert = () => new Proxy(() => {}, {
    get: (_target, key) => (key === "then" ? undefined : inert()),
    apply: () => undefined,
  });
  const bots = new Proxy({
    reconcile: async () => { await reconciled; calls.push("reconciled"); },
    triggers: { start: async () => { calls.push("triggers.start"); }, stop: () => { calls.push("triggers.stop"); } },
    additionalOperations: () => [],
    on: () => undefined,
    off: () => undefined,
    shutdown: async () => { calls.push("shutdown"); },
  }, { get: (target, key) => (key in target ? target[key] : key === "then" ? undefined : inert()) });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "bot-shutdown-server", serverVersion: "1.0.0", capabilities: [],
    ptyFactory: createPtyFactory(), bots,
  });
  await composition.start();
  const stopping = composition.shutdown();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(calls, [], "shutdown is waiting for reconciliation");
  finishReconcile();
  await stopping;
  assert.equal(calls[0], "reconciled");
  assert.ok(!calls.includes("triggers.start"));
  assert.ok(calls.includes("shutdown"));
});

// @covers language-intelligence: Document text comes from the editor, project state from disk
test("connection teardown releases its language documents, including an open in flight", { timeout: 10000 }, async () => {
  const provider = {
    extensionId: "example.language",
    languageServerId: "example.language:stub",
    contribution: { id: "stub", languageIds: ["typescript"], fileExtensions: [".ts"] },
  };
  const startedOpen = Promise.withResolvers();
  const finishOpen = Promise.withResolvers();
  const exclusiveClosed = Promise.withResolvers();
  const sharedClosed = Promise.withResolvers();
  const providerDocuments = new Set();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "language-server",
    serverVersion: "1.0.0",
    capabilities: [],
    ptyFactory: createPtyFactory(),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    language: {
      projects: {
        default: {
          projectId: "default",
          resolver: new CanonicalProjectPathResolver("/project", {
            realpath: (path) => path,
            stat: (path) => ({ isDirectory: path === "/project", isFile: path !== "/project", size: 0 }),
          }),
        },
      },
      extensions: {
        languageServersFor: (selector) => selector === ".ts" ? [provider] : [],
        onLanguageDiagnostics: () => () => undefined,
        onLanguageSessionExit: () => () => undefined,
        onHostStateChanged: () => () => undefined,
        async invokeLanguage(_extensionId, { method, input }) {
          if (method === "language.document.open") {
            if (input.path === "exclusive.ts") {
              startedOpen.resolve();
              await finishOpen.promise;
            }
            providerDocuments.add(input.path);
          }
          if (method === "language.document.close") {
            providerDocuments.delete(input.path);
            if (input.path === "exclusive.ts") exclusiveClosed.resolve();
            if (input.path === "shared.ts") sharedClosed.resolve();
          }
          if (method === "language.hover") {
            return { contents: providerDocuments.has(input.path) ? "const value: 1" : null };
          }
          return { ok: true };
        },
      },
    },
  });

  const connections = ["first", "second"].map(() => {
    const pair = createInMemoryTransportPair();
    const serverTask = composition.core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId: "same-client" });
    return { pair, serverTask, client };
  });
  const [first, second] = connections;
  const shared = { projectId: "default", path: "shared.ts", revision: 1 };
  const open = (connection, path) => connection.client.command(LANGUAGE_OPERATIONS.documentOpen, {
    ...shared, path, languageId: "typescript", text: "const value = 1;",
  });
  try {
    for (const { pair, client } of connections) {
      await pair.open();
      await client.connect();
    }
    assert.equal((await open(first, shared.path)).ok, true);
    assert.equal((await open(second, shared.path)).ok, true);
    const opening = open(first, "exclusive.ts").catch(() => undefined);
    await startedOpen.promise;

    await first.client.close();
    await first.serverTask;
    finishOpen.resolve();
    await opening;
    await exclusiveClosed.promise;

    const hover = await second.client.query(LANGUAGE_OPERATIONS.hover, { ...shared, position: { line: 0, character: 6 } });
    assert.equal(hover.result.contents, "const value: 1");
    await second.client.close();
    await second.serverTask;
    await sharedClosed.promise;
    assert.equal(providerDocuments.size, 0);
    assert.equal(composition.languageSessions.states()[0].openDocuments, 0);
  } finally {
    finishOpen.resolve();
    await Promise.all(connections.map(({ client }) => client.close().catch(() => undefined)));
    await Promise.all(connections.map(({ serverTask }) => serverTask.catch(() => undefined)));
    await composition.shutdown();
  }
});
