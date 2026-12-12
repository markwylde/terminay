import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import test from "node:test";
import {
  createInitialWorkspace,
  createOperationDispatcher,
  createTerminalOperationRegistry,
  OrderedEventJournal,
  TerminalService,
  WorkspaceStore,
} from "../dist/index.js";

/**
 * ADR-0190: the server classifies each terminal's shell into a path quoting,
 * keeps it with the session, and reports it to clients.
 */

function ptyFactory() {
  const processes = [];
  return {
    processes,
    spawn(options) {
      const process = {
        pid: 7000 + processes.length,
        options,
        write() {},
        resize() {},
        kill() {},
        onData() { return () => {}; },
        onExit() { return () => {}; },
      };
      processes.push(process);
      return process;
    },
  };
}

function request(operation, payload, commandId) {
  return {
    envelope: { type: "command", commandId, correlationId: `${commandId}-c`, operation, payload },
    body: new Uint8Array(),
    context: { connectionId: "connection-a", clientId: "client-a", authScope: "write", signal: new AbortController().signal },
  };
}

const resolvedLaunch = (service, sessionId, shellPath, args = []) => ({
  identity: service.allocateIdentity("project-a", sessionId),
  createdAt: 1,
  workspaceRevision: 1,
  settingsRevision: 1,
  profile: { id: "system", revision: 1, name: "System", targetSummary: "shell" },
  shellPath,
  args,
  cwd: "/",
  env: {},
  cols: 80,
  rows: 24,
});

// @covers terminal-workspace: A terminal reports its path quoting
test("a spawned session records the path quoting of the shell it runs", async () => {
  const service = new TerminalService({ serverId: "server-a", ptyFactory: ptyFactory() });
  const cases = [
    ["cmd", "C:\\Windows\\System32\\CMD.EXE", [], "cmd"],
    ["pwsh", "pwsh", [], "powershell"],
    ["winps", "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", [], "powershell"],
    ["fish", "/usr/bin/fish", ["-l"], "fish"],
    ["zsh", "/bin/zsh", ["-l"], "posix"],
    ["wsl", "C:\\Windows\\System32\\wsl.exe", ["--distribution", "Ubuntu"], "posix"],
    ["wsl-fish", "wsl.exe", ["--distribution", "Ubuntu", "--exec", "/usr/bin/fish"], "fish"],
  ];
  for (const [sessionId, shellPath, args, expected] of cases) {
    const session = await service.createResolvedSession(resolvedLaunch(service, sessionId, shellPath, args));
    const snapshot = session.snapshot();
    assert.equal(snapshot.pathQuoting, expected, sessionId);
    assert.equal(snapshot.launch.pathQuoting, expected, sessionId);
  }
});

test("an adopted session prefers the quoting it is given, then the one its launch recorded", () => {
  const service = new TerminalService({ serverId: "server-a", ptyFactory: ptyFactory() });
  const process = { pid: 1, write() {}, resize() {}, kill() {}, onData() { return () => {}; }, onExit() { return () => {}; }, dispose() {} };
  const base = (sessionId) => ({
    identity: service.allocateIdentity("project-a", sessionId),
    cwd: "/",
    createdAt: 1,
    cols: 80,
    rows: 24,
    outputPosition: 0,
    process: { ...process },
  });
  service.adoptSession({ ...base("given"), pathQuoting: "cmd" });
  service.adoptSession({
    ...base("recorded"),
    launch: { profileId: "p", profileRevision: 1, profileName: "P", targetSummary: "fish", workspaceRevision: 1, settingsRevision: 1, pathQuoting: "fish" },
    pathQuoting: "posix",
  });
  service.adoptSession({
    ...base("launch-only"),
    launch: { profileId: "p", profileRevision: 1, profileName: "P", targetSummary: "fish", workspaceRevision: 1, settingsRevision: 1, pathQuoting: "fish" },
  });
  service.adoptSession(base("unknown"));
  assert.equal(service.getSession("given").pathQuoting, "cmd");
  assert.equal(service.getSession("recorded").pathQuoting, "posix");
  assert.equal(service.getSession("launch-only").pathQuoting, "fish");
  assert.equal(service.getSession("unknown").pathQuoting, undefined);
  // A quoting a newer build persisted is never emitted by this one.
  service.adoptSession({
    ...base("newer"),
    launch: { profileId: "p", profileRevision: 1, profileName: "P", targetSummary: "nu", workspaceRevision: 1, settingsRevision: 1, pathQuoting: "nushell" },
  });
  assert.equal(service.getSession("newer").pathQuoting, undefined);
});

test("terminal.attach and terminal.list report the session's path quoting", async () => {
  const service = new TerminalService({ serverId: "server-a", ptyFactory: ptyFactory(), generateSessionId: () => "session-cmd" });
  await service.createSession({ projectId: "project-a", shellPath: "C:\\Windows\\System32\\cmd.exe", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-cmd" };

  const attached = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity, fromPosition: 0 }, "attach-1"));
  assert.equal(attached.ok, true, JSON.stringify(attached));
  assert.equal(attached.result.pathQuoting, "cmd");

  const listed = await dispatcher.query(request("terminal.list", { projectId: "project-a" }, "list-1"));
  assert.equal(listed.envelope.ok, true, JSON.stringify(listed));
  assert.equal(listed.envelope.result.sessions[0].pathQuoting, "cmd");
  registry.closeConnection("connection-a");
});

test("workspace launch metadata keeps a known path quoting and drops any other", () => {
  const launch = (pathQuoting) => ({
    profileId: "system", profileRevision: 1, profileName: "System", targetSummary: "cmd.exe",
    workspaceRevision: 1, settingsRevision: 1, ...(pathQuoting === undefined ? {} : { pathQuoting }),
  });
  const create = (sessionId, pathQuoting) => ({
    commandId: `create-${sessionId}`,
    command: { type: "terminal.createPanel", sessionId, projectId: "default", panelId: `panel-${sessionId}`, title: "T", cwd: "/", createdAt: 1, launch: launch(pathQuoting) },
  });
  const store = new WorkspaceStore(createInitialWorkspace("server-a"));
  const viewId = store.state.viewOrder[0];
  assert.equal(store.apply({ commandId: "project", command: { type: "project.create", projectId: "default", viewId, root: tmpdir(), name: "Project" } }).ok, true);
  assert.equal(store.apply(create("kept", "powershell")).ok, true);
  assert.equal(store.state.terminalSessions.kept.launch.pathQuoting, "powershell");
  assert.equal(store.apply(create("plain")).ok, true);
  assert.equal("pathQuoting" in store.state.terminalSessions.plain.launch, false);
  // A quoting this build does not know is dropped, never a refusal.
  assert.equal(store.apply(create("newer", "nushell")).ok, true);
  assert.equal("pathQuoting" in store.state.terminalSessions.newer.launch, false);
});
