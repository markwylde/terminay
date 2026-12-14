import assert from "node:assert/strict";
import test from "node:test";
import { TerminayClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { FEATURE_CAPABILITIES } from "@terminay/protocol";
import {
  APP_WINDOW_MIRROR_OPERATIONS,
  APP_WINDOW_OPERATIONS,
  ServerSettingsRepository,
  WorkspaceStore,
  createInitialWorkspace,
  createServerCoreComposition,
} from "../dist/index.js";

const SERVER = "rehome-server";
const SOURCE = { serverId: SERVER, projectId: "project-a", sessionId: "session-a" };
const TARGET = { ...SOURCE, projectId: "project-b" };

function recordingPty() {
  const processes = [];
  return {
    processes,
    spawn() {
      const process = {
        pid: 5000 + processes.length,
        writes: [],
        write(bytes) { process.writes.push(typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes)); },
        resize() {},
        kill() {},
        onData() { return () => undefined; },
        onExit() { return () => undefined; },
      };
      processes.push(process);
      return process;
    },
  };
}

/** A terminal in project A with one app window, and a second project to move it to. */
async function composed({ permissions = {} } = {}) {
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  for (const command of [
    { type: "project.create", projectId: "project-a", viewId, root: "/a", name: "A" },
    { type: "project.create", projectId: "project-b", viewId, root: "/b", name: "B" },
    { type: "terminal.createPanel", projectId: "project-a", sessionId: "session-a", panelId: "panel-a", title: "Terminal 1", cwd: "/a", createdAt: 1 },
  ]) assert.equal(workspace.apply({ commandId: `seed-${workspace.state.revision}`, command }).ok, true);
  let persisted;
  const settings = new ServerSettingsRepository({
    load: async () => structuredClone(persisted),
    commit: async (state) => { persisted = structuredClone(state); },
  });
  await settings.load();
  const pty = recordingPty();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: ["workspace"],
    ptyFactory: pty,
    authenticate: ({ hello }) => ({
      clientId: hello.clientId,
      authScope: "write",
      // `bound-a-…` and `bound-b-…` clients are bound to one project each.
      ...(hello.clientId.startsWith("bound-a") ? { claims: { projectId: "project-a" } } : {}),
      ...(hello.clientId.startsWith("bound-b") ? { claims: { projectId: "project-b" } } : {}),
    }),
    settings,
    workspace,
  });
  const cleanups = [];
  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair({ autoOpen: false });
    await pair.open();
    const connection = composition.core.accept(pair.server);
    const task = connection.start();
    const client = new TerminayClient({
      transport: pair.client,
      clientId,
      capabilities: [FEATURE_CAPABILITIES.appWindows, FEATURE_CAPABILITIES.appWindowMirror, "workspace"],
    });
    await client.connect();
    cleanups.push(async () => {
      await client.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
      await task.catch(() => undefined);
    });
    return client;
  };
  await composition.start();
  await settings.update({ terminayMcp: { enabled: true, permissions } });
  await composition.terminal.createSession({ projectId: SOURCE.projectId, sessionId: SOURCE.sessionId, cols: 80, rows: 24 });
  return {
    composition,
    workspace,
    pty,
    connect,
    close: async () => { for (const cleanup of cleanups) await cleanup(); await composition.shutdown(); },
  };
}

const bytes = (text) => new TextEncoder().encode(text);
const MOVE = { type: "panel.move", panelId: "panel-a", targetProjectId: "project-b" };
const openWindow = (server) => server.composition.appWindows.open({
  terminalSessionId: SOURCE.sessionId,
  projectId: SOURCE.projectId,
  title: "Deploy configurator",
  source: { kind: "agent" },
  html: "<button>Deploy</button>",
});
const publish = (client, window) => client.commandWithBody(
  APP_WINDOW_MIRROR_OPERATIONS.publish,
  { windowId: window.id, epoch: 1, seq: 0, kind: "snapshot" },
  bytes("[\"snapshot\"]"),
);
const session = { terminalSessionId: SOURCE.sessionId };

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => { assert.equal(error.code, code); return true; });
}

/** Settles once `check` holds, re-checked each time `subscribe` reports a change. */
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

// @covers terminal-app-windows: A window follows its terminal to another project
test("a window follows its terminal to another project, and the controlling client still speaks for it", async () => {
  const server = await composed();
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const window = server.composition.appWindows.open({
      terminalSessionId: SOURCE.sessionId,
      projectId: SOURCE.projectId,
      title: "Deploy configurator",
      source: { kind: "agent" },
      html: "<button>Deploy</button>",
    });

    await desktop.command("workspace.command", { command: { type: "panel.move", panelId: "panel-a", targetProjectId: "project-b" } });
    assert.equal(server.workspace.state.terminalSessions["session-a"].projectId, "project-b");
    // The retired identity's lease is gone; the client takes control under the new one.
    await desktop.command("terminal.attach", { clientId: "desktop", identity: TARGET, fromPosition: 0 });

    await desktop.command(APP_WINDOW_OPERATIONS.message, { windowId: window.id, text: "Deploy api" });
    await desktop.command(APP_WINDOW_OPERATIONS.context, { windowId: window.id, text: "chose eu-west-1" });
    assert.deepEqual(server.composition.appWindows.takeModelContext(SOURCE.sessionId), [{ title: "Deploy configurator", text: "chose eu-west-1" }]);
    assert.deepEqual(server.pty.processes[0].writes, ["Deploy api", "\r"]);
    const published = await desktop.commandWithBody(
      APP_WINDOW_MIRROR_OPERATIONS.publish,
      { windowId: window.id, epoch: 1, seq: 0, kind: "snapshot" },
      bytes("[\"snapshot\"]"),
    );
    assert.equal(published.result.delivered, 0);
    assert.deepEqual(server.composition.appWindows.list(SOURCE.sessionId).map((each) => each.projectId), ["project-b"]);
  } finally {
    await server.close();
  }
});

// @covers terminal-app-windows: A moved window leaves the old project's boundary
test("a move drops the old project's mirror watchers and hides the window from it; others keep watching", async () => {
  const server = await composed();
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const window = openWindow(server);
    const boundA = await server.connect("bound-a-phone");
    const phone = await server.connect("phone");
    const boundB = await server.connect("bound-b-phone");
    await boundA.command(APP_WINDOW_MIRROR_OPERATIONS.watch, session);
    await phone.command(APP_WINDOW_MIRROR_OPERATIONS.watch, session);
    assert.equal((await boundA.query(APP_WINDOW_OPERATIONS.list, {})).result.windows.length, 1);
    assert.deepEqual((await boundB.query(APP_WINDOW_OPERATIONS.list, {})).result.windows, []);
    assert.equal((await publish(desktop, window)).result.delivered, 2);

    await desktop.command("workspace.command", { command: MOVE });
    await desktop.command("terminal.attach", { clientId: "desktop", identity: TARGET, fromPosition: 0 });

    // Only the unbound phone still receives the mirror.
    assert.equal((await publish(desktop, window)).result.delivered, 1);
    await phone.command(APP_WINDOW_MIRROR_OPERATIONS.unwatch, session);
    assert.equal((await publish(desktop, window)).result.delivered, 0);
    assert.deepEqual((await boundA.query(APP_WINDOW_OPERATIONS.list, {})).result.windows, []);
    await rejectsWith(boundA.command(APP_WINDOW_MIRROR_OPERATIONS.watch, session), "not_found");
    await rejectsWith(boundA.command(APP_WINDOW_OPERATIONS.close, { windowId: window.id }), "not_found");
    assert.deepEqual((await boundB.query(APP_WINDOW_OPERATIONS.list, {})).result.windows.map((each) => each.id), [window.id]);
  } finally {
    await server.close();
  }
});

// @covers terminal-app-windows: A moved window leaves the old project's boundary
test("a watch left from a closed window does not outlive the move", async () => {
  const server = await composed();
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const first = openWindow(server);
    const boundA = await server.connect("bound-a-phone");
    await boundA.command(APP_WINDOW_MIRROR_OPERATIONS.watch, session);
    server.composition.appWindows.close(SOURCE.sessionId, first.id);

    await desktop.command("workspace.command", { command: MOVE });
    await desktop.command("terminal.attach", { clientId: "desktop", identity: TARGET, fromPosition: 0 });
    const second = server.composition.appWindows.open({
      terminalSessionId: SOURCE.sessionId,
      projectId: TARGET.projectId,
      title: "Second",
      source: { kind: "agent" },
      html: "<p>b</p>",
    });
    assert.equal((await publish(desktop, second)).result.delivered, 0);
  } finally {
    await server.close();
  }
});

// @covers terminal-app-windows: A move ends work a window began for the old project
test("a window message still waiting for approval when the terminal moves is never typed", async () => {
  const server = await composed({ permissions: { windowMessages: "ask" } });
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const window = openWindow(server);
    const sending = desktop.command(APP_WINDOW_OPERATIONS.message, { windowId: window.id, text: "Deploy api" });
    const approvals = server.composition.mcpApprovals;
    await when((listener) => approvals.subscribe(listener), () => approvals.list().length > 0);

    await desktop.command("workspace.command", { command: MOVE });

    await rejectsWith(sending, "forbidden");
    assert.deepEqual(approvals.list(), []);
    assert.deepEqual(server.pty.processes[0].writes, []);
  } finally {
    await server.close();
  }
});

// @covers terminal-app-windows: A move ends work a window began for the old project
test("a terminal's Allow for this terminal grant for window messages does not survive a move", async () => {
  const server = await composed({ permissions: { windowMessages: "ask" } });
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const window = openWindow(server);
    const approvals = server.composition.mcpApprovals;
    const first = desktop.command(APP_WINDOW_OPERATIONS.message, { windowId: window.id, text: "one" });
    await when((listener) => approvals.subscribe(listener), () => approvals.list().length > 0);
    approvals.decide(approvals.list()[0].id, "session");
    await first;

    await desktop.command("workspace.command", { command: MOVE });
    await desktop.command("terminal.attach", { clientId: "desktop", identity: TARGET, fromPosition: 0 });
    await desktop.command(APP_WINDOW_OPERATIONS.setState, { windowId: window.id, state: "open" });

    // Asked again under the new project.
    const second = desktop.command(APP_WINDOW_OPERATIONS.message, { windowId: window.id, text: "two" });
    await when((listener) => approvals.subscribe(listener), () => approvals.list().length > 0);
    assert.equal(approvals.list()[0].projectId, "project-b");
    approvals.decide(approvals.list()[0].id, "once");
    await second;
    assert.deepEqual(server.pty.processes[0].writes, ["one", "\r", "two", "\r"]);
  } finally {
    await server.close();
  }
});

// @covers terminal-app-windows: A moved window leaves the old project's boundary
test("a client bound to the old project is told a moved window does not exist when it publishes", async () => {
  const server = await composed();
  try {
    const desktop = await server.connect("desktop");
    await desktop.command("terminal.attach", { clientId: "desktop", identity: SOURCE, fromPosition: 0 });
    const window = openWindow(server);
    const boundA = await server.connect("bound-a-desktop");
    await rejectsWith(publish(boundA, window), "forbidden");
    await desktop.command("workspace.command", { command: MOVE });
    await rejectsWith(publish(boundA, window), "not_found");
  } finally {
    await server.close();
  }
});
