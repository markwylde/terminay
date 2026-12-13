import assert from "node:assert/strict";
import test from "node:test";
import { TerminayClient, TerminayClientFacade, TerminayTerminalClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  ServerSettingsRepository,
  ShellProfileCatalogueService,
  ShellProfileDiscoveryService,
  WorkspaceStore,
  createInitialWorkspace,
  createServerCoreComposition,
} from "../dist/index.js";

/**
 * A workspace is shared across devices: two clients connected to one server
 * see the same terminals, with the same title, project, shell and output, and
 * a terminal closed on one device is gone on the other.
 */

function createPtyFactory() {
  const processes = [];
  return {
    processes,
    spawn(options) {
      const dataListeners = new Set();
      const exitListeners = new Set();
      const process = {
        pid: 9300 + processes.length,
        options,
        kills: [],
        write() {},
        resize() {},
        kill(signal) { this.kills.push(signal ?? null); },
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener); },
        onExit(listener) { exitListeners.add(listener); return () => exitListeners.delete(listener); },
        emitData(value) {
          const bytes = new TextEncoder().encode(value);
          for (const listener of dataListeners) listener(bytes);
        },
      };
      processes.push(process);
      return process;
    },
  };
}

async function sharedServer() {
  const serverId = "server-devices";
  let persisted;
  const settings = new ServerSettingsRepository({ load: async () => persisted, commit: async (state) => { persisted = structuredClone(state); } });
  await settings.load();
  const discovery = new ShellProfileDiscoveryService({
    platform: "linux",
    accountShell: "/bin/bash",
    readEtcShells: async () => "/bin/bash\n",
    probeExecutable: async (candidate) => (candidate === "/bin/bash" ? candidate : null),
  });
  const workspace = new WorkspaceStore(createInitialWorkspace(serverId));
  const profiles = new ShellProfileCatalogueService({ settings, discovery, projectReferences: () => [] });
  const pty = createPtyFactory();
  const composition = createServerCoreComposition({
    serverId,
    serverVersion: "1.0.0",
    capabilities: ["workspace"],
    ptyFactory: pty,
    workspace,
    terminalProfiles: profiles,
    terminalLaunchPathAuthority: {
      canonicalDirectory: async (value) => (value === "/project" || value === "/home" ? value : null),
      homeDirectory: async () => "/home",
      isRoot: (value) => value === "/",
    },
    terminalLaunchEnvironment: { PATH: "/usr/bin:/bin" },
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
  });
  const viewId = workspace.state.viewOrder[0];
  composition.workspaceOperations.applyHostCommand("h0", { type: "project.create", projectId: "project-a", viewId, root: "/project", name: "A" });

  const devices = [];
  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair();
    const task = composition.core.accept(pair.server).start().catch(() => undefined);
    const client = new TerminayClient({ transport: pair.client, clientId, capabilities: ["terminal", "events.resync"] });
    const facade = new TerminayClientFacade(client);
    const terminal = new TerminayTerminalClient({
      command: facade.command.bind(facade),
      subscribe: client.subscribe.bind(client),
      queryWithBody: client.queryWithBody.bind(client),
    });
    await pair.open();
    await client.connect();
    const device = { client, clientId, task, terminal, snapshot: async () => (await client.query("workspace.snapshot", {})).result };
    devices.push(device);
    return device;
  };
  return {
    serverId, pty, connect,
    async close() {
      for (const device of devices) await device.client.close().catch(() => undefined);
      for (const device of devices) await device.task;
      await composition.shutdown();
    },
  };
}

function outputOf(attachment) {
  const chunks = [];
  const waiters = new Set();
  attachment.onEvent((event) => {
    if (event.type !== "output") return;
    chunks.push(new TextDecoder().decode(event.bytes));
    for (const waiter of [...waiters]) {
      if (!chunks.join("").includes(waiter.text)) continue;
      waiters.delete(waiter);
      waiter.resolve();
    }
  });
  return (text) => chunks.join("").includes(text) ? Promise.resolve() : new Promise((resolve) => waiters.add({ text, resolve }));
}

// @covers terminal-workspace: Workspace facts sync to every device
test("a terminal created on one device appears on another with its title, project, shell and output, and closing it removes it everywhere", async () => {
  const server = await sharedServer();
  try {
    const desktop = await server.connect("device-desktop");
    const phone = await server.connect("device-phone");

    const created = await desktop.client.command("terminal.create", { projectId: "project-a", cols: 80, rows: 24 });
    const sessionId = created.result.sessionId;

    // The other device reads the same terminal from the server's workspace.
    const seen = await phone.snapshot();
    const panel = Object.values(seen.panels).find((candidate) => candidate.type === "terminal" && candidate.sessionId === sessionId);
    assert.ok(panel, "the terminal exists on the other device");
    assert.equal(panel.title, "Terminal 1");
    assert.equal(panel.projectId, "project-a");
    assert.equal(seen.terminalSessions[sessionId].projectId, "project-a");
    assert.equal(seen.terminalSessions[sessionId].status, "running");
    const desktopView = await desktop.snapshot();
    assert.deepEqual(seen.terminalSessions[sessionId].launch, desktopView.terminalSessions[sessionId].launch);
    assert.equal(typeof seen.terminalSessions[sessionId].launch?.profileName, "string", "the shell it runs is shared");
    assert.equal(server.pty.processes[0].options.shellPath, "/bin/bash");

    // Its output reaches the other device too.
    const identity = { serverId: server.serverId, projectId: "project-a", sessionId };
    const desktopAttachment = await desktop.terminal.attach({ ...identity, clientId: "device-desktop", fromPosition: 0 });
    const phoneAttachment = await phone.terminal.attach({ ...identity, clientId: "device-phone", fromPosition: 0 });
    const desktopSeen = outputOf(desktopAttachment);
    const phoneSeen = outputOf(phoneAttachment);
    server.pty.processes[0].emitData("shared-output\n");
    await Promise.all([desktopSeen("shared-output"), phoneSeen("shared-output")]);

    // Closing it on the desktop removes it on the phone, because it is gone.
    await desktop.client.command("workspace.command", { command: { type: "panel.close", panelId: panel.id } });
    assert.deepEqual(server.pty.processes[0].kills, [null]);
    const after = await phone.snapshot();
    assert.equal(after.panels[panel.id], undefined);
    assert.equal(after.terminalSessions[sessionId], undefined);
  } finally {
    await server.close();
  }
});
