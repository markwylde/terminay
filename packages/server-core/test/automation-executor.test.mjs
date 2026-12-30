import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  AUTOMATION_PRINCIPAL,
  AUTOMATION_SPACE_PROJECT_ID,
  AutomationAuditLog,
  AutomationExecutor,
  AutomationRepository,
  AutomationRunLog,
  MacroRepository,
  MacroRunner,
  TerminalLaunchResolver,
  TerminalService,
  WorkspaceStore,
  createAutomationOperationRegistry,
  createInitialWorkspace,
  createWorkspaceOperationRegistry,
  nonInteractiveLaunch,
  OrderedEventJournal,
} from "../dist/index.js";

const SERVER = "exec-server";
const posix = process.platform !== "win32";

/**
 * End a shell and everything it started, as closing its terminal does. An
 * interactive shell ignores SIGTERM and runs each job in a process group of its
 * own, so neither a signal to the shell nor one to its group is enough: the
 * shell is stopped so it cannot start more, then it and each descendant is killed.
 */
function killTree(pid) {
  try { process.kill(pid, "SIGSTOP"); } catch { return; }
  const parents = new Map();
  for (const line of spawnSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" }).stdout.split("\n")) {
    const [child, parent] = line.trim().split(/\s+/).map(Number);
    if (Number.isSafeInteger(child) && Number.isSafeInteger(parent)) parents.set(child, parent);
  }
  const tree = [pid];
  for (let index = 0; index < tree.length; index += 1)
    for (const [child, parent] of parents) if (parent === tree[index]) tree.push(child);
  for (const each of tree) {
    try { process.kill(each, "SIGKILL"); } catch { /* already gone */ }
  }
}

/** A real process behind the PtyProcess contract (pipes, not a TTY). */
function processPtyFactory() {
  return {
    spawn(options) {
      const child = spawn(options.shellPath, options.args, {
        cwd: options.cwd,
        env: Object.fromEntries(Object.entries(options.env ?? {}).filter(([, value]) => value !== undefined)),
        detached: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      const data = new Set();
      const exits = new Set();
      let exited;
      // A PTY's line discipline turns \n into \r\n (onlcr); pipes do not.
      const emit = (chunk) => {
        const bytes = new TextEncoder().encode(chunk.toString("utf8").replace(/\r?\n/g, "\r\n"));
        for (const listener of [...data]) listener(bytes);
      };
      child.stdout.on("data", emit);
      child.stderr.on("data", emit);
      let open = 2;
      let code;
      const finish = () => {
        if (exited !== undefined || code === undefined || open > 0) return;
        exited = code;
        for (const listener of [...exits]) listener(exited);
      };
      const closed = () => { open -= 1; finish(); };
      child.stdout.on("close", closed);
      child.stderr.on("close", closed);
      child.on("exit", (exitCode, signal) => {
        code = { exitCode: exitCode ?? 128 + 15, signal: signal === null ? null : 15 };
        // Exit is reported once the pipes have closed too, so it follows all output.
        finish();
      });
      child.on("error", () => { code = { exitCode: 127, signal: null }; open = 0; finish(); });
      return {
        pid: child.pid,
        write: (bytes) => new Promise((resolve) => child.stdin.write(Buffer.from(bytes), () => resolve())),
        resize() {},
        kill: () => killTree(child.pid),
        onData(listener) { data.add(listener); return () => data.delete(listener); },
        onExit(listener) {
          exits.add(listener);
          if (exited !== undefined) listener(exited);
          return () => exits.delete(listener);
        },
      };
    },
  };
}

function memoryBackend() {
  let persisted;
  return { async load() { return persisted; }, async commit(state) { persisted = structuredClone(state); } };
}

function definition(overrides = {}) {
  return {
    id: "auto-1",
    name: "Nightly\nbuild",
    enabled: true,
    trigger: { kind: "schedule", cron: "0 * * * *" },
    action: { kind: "runCommand", command: "true", maxDurationSeconds: 60 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 60 },
    evaluatedThrough: 0,
    ...overrides,
  };
}

async function harness(t, { ptyFactory = processPtyFactory(), ...options } = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "terminay-exec-")));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "p", command: { type: "project.create", projectId: "project-a", viewId, root: home, name: "Alpha" } }).ok, true);
  const workspaceOperations = createWorkspaceOperationRegistry(workspace, {});
  const terminal = new TerminalService({ serverId: SERVER, ptyFactory });
  terminal.onEvent((event) => {
    if (event.type === "exit")
      workspaceOperations.applyHostCommand(`exit:${event.sessionId}`, { type: "terminal.markExited", sessionId: event.sessionId, exitCode: event.exitCode });
  });
  const shellProfile = {
    id: "system", name: "System default", target: { kind: "executable", executable: "/bin/sh" }, args: ["-i"],
    startupMode: "default", environment: {}, kind: "system", readOnly: true, source: "system", availability: { available: true },
  };
  const resolver = new TerminalLaunchResolver({
    serverId: SERVER,
    profiles: {
      catalogue: async () => ({ settingsRevision: 1, defaultProfileId: "system", cwdPolicy: "project", entries: [shellProfile], projectReferences: {} }),
      resolveProfile: async (_id, catalogue) => ({ profile: shellProfile, definition: shellProfile, settingsRevision: catalogue.settingsRevision, target: shellProfile.target }),
    },
    workspaceSnapshot: () => workspace.state,
    defaultEnvironment: {
      PATH: process.env.PATH,
      HOME: home,
      TERMINAY_AUTOMATION_ID: "stale-inherited",
      TERMINAY_AGENT_STATE: "stale-inherited",
    },
  });
  const runLog = new AutomationRunLog(options.backend ?? memoryBackend());
  await runLog.load();
  const audit = new AutomationAuditLog({ serverId: SERVER });
  const marks = [];
  const inputs = [];
  terminal.onInput((identity, bytes) => inputs.push({ sessionId: identity.sessionId, text: new TextDecoder().decode(bytes) }));
  // Every terminal's output and exit, re-checked by whoever waits on them as each arrives.
  const output = new Map();
  const exited = new Set();
  const waiters = new Set();
  terminal.onEvent((event) => {
    if (event.type === "output") output.set(event.sessionId, (output.get(event.sessionId) ?? "") + new TextDecoder().decode(event.bytes));
    else if (event.type === "exit") exited.add(event.sessionId);
    else return;
    for (const waiter of [...waiters]) waiter();
  });
  const until = (check) => {
    if (check()) return Promise.resolve();
    return new Promise((resolve) => {
      const waiter = () => {
        if (!check()) return;
        waiters.delete(waiter);
        resolve();
      };
      waiters.add(waiter);
    });
  };
  /** Settles once the session has written output matching `pattern`. */
  const printed = (sessionId, pattern) => until(() => pattern.test(output.get(sessionId) ?? ""));
  /** Settles once the session's process has exited. */
  const exitedSession = (sessionId) => until(() => exited.has(sessionId));
  const executor = new AutomationExecutor({
    serverId: SERVER,
    runLog,
    terminal,
    workspace,
    workspaceOperations,
    resolveLaunch: (intent) => resolver.resolve(intent),
    homeDirectory: async () => home,
    runTerminalRegistry: { mark: (id) => marks.push(["mark", id]), unmark: (id) => marks.push(["unmark", id]) },
    audit,
    ...options,
  });
  t.after(async () => {
    await executor.dispose();
    await terminal.shutdown().catch(() => undefined);
    await rm(home, { recursive: true, force: true });
  });
  return { home, workspace, workspaceOperations, terminal, runLog, audit, executor, marks, inputs, printed, exitedSession, resolver };
}

/** Settles with the run's entry once the run log records it finished. */
function finished(runLog, runId) {
  const done = () => (runLog.get(runId)?.status === "finished" ? runLog.get(runId) : undefined);
  if (done() !== undefined) return Promise.resolve(done());
  return new Promise((resolve) => {
    const unsubscribe = runLog.subscribe(() => {
      const entry = done();
      if (entry === undefined) return;
      unsubscribe();
      resolve(entry);
    });
  });
}

/** Timers the test fires itself: the run's max-duration timer never runs on the wall clock. */
function manualTimers() {
  const pending = new Set();
  return {
    setTimer: (callback, ms) => {
      const timer = { callback, ms };
      pending.add(timer);
      return timer;
    },
    clearTimer: (timer) => pending.delete(timer),
    count: () => pending.size,
    /** Run the one pending timer due after `ms`, as though that much time had passed. */
    fire(ms) {
      const due = [...pending].filter((timer) => timer.ms === ms);
      assert.equal(due.length, 1, `one timer is due after ${ms} ms`);
      pending.delete(due[0]);
      due[0].callback();
    },
  };
}

/** A live subject terminal in project-a, with its panel. */
async function subjectTerminal(h, sessionId) {
  await h.terminal.createSession({ projectId: "project-a", sessionId, cwd: h.home, cols: 80, rows: 24, shell: "/bin/cat", args: [] });
  const snapshot = h.terminal.getSession(sessionId);
  assert.equal(h.workspaceOperations.applyHostCommand(`panel:${sessionId}`, { type: "terminal.createPanel", sessionId, projectId: "project-a", panelId: `p:${sessionId}`, title: "Agent tab", cwd: h.home }).ok, true);
  return { kind: "terminal", serverId: SERVER, projectId: "project-a", sessionId, sessionCreatedAt: snapshot.createdAt };
}

// @covers automations: Event subject and context
// @covers automations: Run command action
test("run command: real echo / exit 3 in the automation space with bounded context, tail, and close", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const automation = definition({
    trigger: { kind: "event", event: "agent.finished" },
    action: {
      kind: "runCommand",
      maxDurationSeconds: 60,
      command: "printf '\\033[31mred\\033[0m\\n'; echo \"cwd=$(pwd)\"; env | grep '^TERMINAY_' | sort; exit 3",
    },
  });
  const entry = await h.executor.start({
    automation,
    startedBy: "trigger",
    firedAt: Date.UTC(2026, 8, 24, 9, 0, 0),
    event: "agent.finished",
    subject: { kind: "terminal", serverId: SERVER, projectId: "project-a", sessionId: "subject-1", title: "Agent\ttab" },
    context: { agentProvider: "codex", agentState: "done", agentOutcome: "error\nsecret-looking" },
  });
  assert.equal(entry.status, "running");
  const sessionId = entry.sessionId;
  assert.ok(sessionId);
  assert.equal(h.terminal.getSession(sessionId).projectId, AUTOMATION_SPACE_PROJECT_ID);
  assert.equal(h.workspace.state.projects[AUTOMATION_SPACE_PROJECT_ID].kind, "automations");
  assert.equal(h.executor.isRunning("auto-1"), true);

  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "failed");
  assert.equal(done.exitCode, 3);
  assert.equal(done.sessionId, undefined, "a closed run terminal is no longer linked");
  assert.ok(done.durationMs >= 0);
  const tail = done.outputTail;
  assert.match(tail, /^red$/m, "control sequences are stripped");
  assert.equal(tail.includes("\u001b"), false);
  assert.match(tail, new RegExp(`^cwd=${h.home}$`, "m"), "cwd defaults to home");
  assert.match(tail, /^TERMINAY_EVENT=agent\.finished$/m);
  assert.match(tail, /^TERMINAY_FIRED_AT=2026-09-24T09:00:00\.000Z$/m);
  assert.match(tail, /^TERMINAY_AUTOMATION_ID=auto-1$/m);
  assert.match(tail, /^TERMINAY_AUTOMATION_NAME=Nightly build$/m, "newlines never reach a value");
  assert.match(tail, /^TERMINAY_TERMINAL_HANDLE=subject-1$/m);
  assert.match(tail, /^TERMINAY_TERMINAL_TITLE=Agent tab$/m);
  assert.match(tail, /^TERMINAY_PROJECT_TITLE=Alpha$/m);
  assert.match(tail, /^TERMINAY_AGENT_PROVIDER=codex$/m);
  assert.match(tail, /^TERMINAY_AGENT_STATE=done$/m, "inherited context is replaced");
  assert.match(tail, /^TERMINAY_AGENT_OUTCOME=error secret-looking$/m);
  const names = [...tail.matchAll(/^(TERMINAY_[A-Z_]+)=/gm)].map((match) => match[1]).sort();
  assert.deepEqual(names, [
    "TERMINAY_AGENT_OUTCOME", "TERMINAY_AGENT_PROVIDER", "TERMINAY_AGENT_STATE", "TERMINAY_AUTOMATION_ID",
    "TERMINAY_AUTOMATION_NAME", "TERMINAY_EVENT", "TERMINAY_FIRED_AT", "TERMINAY_PROJECT_TITLE",
    "TERMINAY_TERMINAL_HANDLE", "TERMINAY_TERMINAL_TITLE",
  ]);
  assert.equal(h.workspace.state.panels[`p:${sessionId}`], undefined, "the run terminal closes by default");
  assert.deepEqual(h.marks, [["mark", sessionId], ["unmark", sessionId]]);
  assert.equal(h.executor.isRunning("auto-1"), false);
  assert.equal(h.executor.isRunTerminal(sessionId), false);

  const trail = h.audit.list().filter((record) => record.runId === entry.runId);
  assert.deepEqual(trail.map((record) => [record.operation, record.principal, record.actor.clientId]).reverse(), [
    ["automation.run.started", "automation", AUTOMATION_PRINCIPAL.clientId],
    ["automation.run.finished", "automation", AUTOMATION_PRINCIPAL.clientId],
  ]);
  assert.equal(trail[0].outcome, "failed");
});

test("run command: keep terminal after run keeps the exited terminal and its session link", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const automation = definition({
    action: { kind: "runCommand", command: "echo kept", maxDurationSeconds: 60, cwd: "/" },
    settings: { keepTerminalAfterRun: true, recordSession: false, cooldownSeconds: 60 },
  });
  const entry = await h.executor.start({ automation, startedBy: "user", firedAt: 1, actor: { clientId: "desk", connectionId: "c1" } });
  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "succeeded");
  assert.equal(done.exitCode, 0);
  assert.equal(done.sessionId, entry.sessionId);
  assert.match(done.outputTail, /^kept$/m);
  const panel = h.workspace.state.panels[`p:${entry.sessionId}`];
  assert.equal(panel.projectId, AUTOMATION_SPACE_PROJECT_ID);
  assert.equal(panel.title, "Nightly build");
  assert.equal(h.workspace.state.terminalSessions[entry.sessionId].status, "exited");
  assert.equal(h.terminal.getSession(entry.sessionId).cwd, "/");
  assert.equal(h.audit.list().find((record) => record.runId === entry.runId).requestedBy.clientId, "desk");
});

test("terminals a run opens through MCP are recorded on the run, transitively, and outlive its terminal", { skip: !posix }, async (t) => {
  const h = await harness(t);
  // A script that keeps running until it is told to finish.
  const automation = definition({ action: { kind: "runCommand", command: "read line; exit 0", maxDurationSeconds: 60 } });
  const entry = await h.executor.start({ automation, startedBy: "trigger", firedAt: 1 });
  const runTerminal = entry.sessionId;
  assert.ok(runTerminal);

  // The script opens an agent terminal; the agent opens a helper of its own.
  assert.equal(await h.executor.recordOpenedTerminal(runTerminal, "agent-1"), entry.runId);
  assert.equal(await h.executor.recordOpenedTerminal("agent-1", "helper-1"), entry.runId);
  assert.equal(await h.executor.recordOpenedTerminal(runTerminal, "agent-1"), entry.runId, "recording twice is harmless");
  // A terminal no run owns records nothing.
  assert.equal(await h.executor.recordOpenedTerminal("stranger", "other-1"), undefined);
  assert.deepEqual(h.runLog.get(entry.runId).openedSessions, ["agent-1", "helper-1"]);

  await h.terminal.write(runTerminal, "done\n");
  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "succeeded");
  assert.equal(done.sessionId, undefined, "the run terminal closed");
  assert.deepEqual(done.openedSessions, ["agent-1", "helper-1"], "finishing the run keeps what it opened");

  // After the run ended, a terminal it opened still opens under that run.
  assert.equal(await h.executor.recordOpenedTerminal("helper-1", "helper-2"), entry.runId);
  assert.deepEqual(h.runLog.get(entry.runId).openedSessions, ["agent-1", "helper-1", "helper-2"]);
  assert.equal(h.runLog.list().find((run) => run.runId === entry.runId).status, "finished");
});

// @covers automations: Run command action
test("run command: the max-duration timer closes the terminal and logs timed out; stop logs stopped", { skip: !posix }, async (t) => {
  const timers = manualTimers();
  const h = await harness(t, { setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const timed = await h.executor.start({
    automation: definition({ action: { kind: "runCommand", command: "echo started; sleep 30", maxDurationSeconds: 2 } }),
    startedBy: "trigger", firedAt: 1,
  });
  await h.printed(timed.sessionId, /started/);
  timers.fire(2_000);
  const done = await finished(h.runLog, timed.runId);
  assert.equal(done.outcome, "timedOut");
  assert.match(done.reason, /maximum duration/);
  assert.match(done.outputTail, /started/);
  assert.equal(h.workspace.state.panels[`p:${timed.sessionId}`], undefined);

  const long = await h.executor.start({
    automation: definition({ id: "auto-2", action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } }),
    startedBy: "user", firedAt: 1,
  });
  assert.equal(await h.executor.stop(long.runId), true);
  assert.equal((await finished(h.runLog, long.runId)).outcome, "stopped");
  assert.equal(await h.executor.stop(long.runId), false);
});

async function stopThroughProtocol(t, h) {
  const [entry] = h.runLog.list();
  assert.equal(entry.status, "running");
  const { runId } = entry;
  const registry = createAutomationOperationRegistry({
    serverId: SERVER,
    repository: new AutomationRepository(memoryBackend()),
    runLog: h.runLog,
    eventJournal: new OrderedEventJournal(),
    controller: h.executor,
  });
  t.after(registry.dispose);
  const result = await registry.operations.commands["automations.stop"]({
    envelope: { type: "command", commandId: "stop-1", correlationId: "stop-1", operation: "automations.stop", payload: { runId } },
    body: new Uint8Array(),
    context: { connectionId: "conn-1", clientId: "editor", authScope: "write", signal: new AbortController().signal },
  });
  assert.deepEqual(result, { runId, stopped: true });
  return runId;
}

for (const [title, submit] of [
  ["public Stop during a deferred write prevents Enter and records stopped", true],
  ["public Stop during the final write keeps delivered text and records stopped", false],
]) {
  // @covers automations: Stop prevents pending automation input and launches
  test(title, { skip: !posix, timeout: 20_000 }, async (t) => {
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    const writes = [];
    const ptyFactory = processPtyFactory();
    const spawnPty = ptyFactory.spawn;
    t.mock.method(ptyFactory, "spawn", (options) => {
      const pty = spawnPty(options);
      const write = pty.write;
      pty.write = async (bytes) => {
        const text = new TextDecoder().decode(bytes);
        await write(bytes);
        writes.push(text);
        if (text === "continue") {
          entered.resolve();
          await release.promise;
        }
      };
      return pty;
    });
    const h = await harness(t, { ptyFactory });
    const subject = await subjectTerminal(h, "agent-stopping");
    const starting = h.executor.start({
      automation: definition({
        trigger: { kind: "event", event: "agent.needsInput" },
        action: { kind: "writeText", text: "continue", submit },
      }),
      startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject,
    });
    await entered.promise;
    let runId;
    try {
      assert.deepEqual(writes, ["continue"]);
      runId = await stopThroughProtocol(t, h);
    } finally {
      release.resolve();
      await starting;
    }
    const done = await finished(h.runLog, runId);
    assert.deepEqual({ writes, outcome: done.outcome }, { writes: ["continue"], outcome: "stopped" });
  });
}

// @covers automations: Stop prevents pending automation input and launches
test("public Stop during a deferred launch prevents a spawn and records stopped", { skip: !posix, timeout: 20_000 }, async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const ptyFactory = processPtyFactory();
  const spawnPty = t.mock.method(ptyFactory, "spawn");
  const h = await harness(t, {
    ptyFactory,
    homeDirectory: async () => {
      entered.resolve();
      await release.promise;
      return h.home;
    },
  });
  const starting = h.executor.start({ automation: definition(), startedBy: "trigger", firedAt: 1 });
  await entered.promise;
  let runId;
  try {
    assert.equal(spawnPty.mock.callCount(), 0);
    runId = await stopThroughProtocol(t, h);
  } finally {
    release.resolve();
    await starting;
  }
  const done = await finished(h.runLog, runId);
  assert.deepEqual(
    { spawns: spawnPty.mock.callCount(), outcome: done.outcome },
    { spawns: 0, outcome: "stopped" },
  );
});

// @covers automations: Stop prevents pending automation input and launches
test("public Stop while resolving a Prompt agent launch leaves no process or panel", { skip: !posix, timeout: 20_000 }, async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const h = await harness(t);
  const resolve = h.resolver.resolve.bind(h.resolver);
  t.mock.method(h.resolver, "resolve", async (intent) => {
    entered.resolve();
    await release.promise;
    return resolve(intent);
  });
  const starting = h.executor.start({
    automation: definition({ action: { kind: "promptAgent", command: "true", prompt: "test", maxDurationSeconds: 60 } }),
    startedBy: "trigger", firedAt: 1,
  });
  await entered.promise;
  try {
    await stopThroughProtocol(t, h);
  } finally {
    release.resolve();
  }
  const done = await starting;
  assert.equal(done.outcome, "stopped");
  assert.equal(done.sessionId, undefined);
  assert.deepEqual(h.marks, []);
  assert.deepEqual(h.terminal.listSessions(), []);
  assert.ok(Object.values(h.workspace.state.panels).every((panel) => panel.projectId !== AUTOMATION_SPACE_PROJECT_ID));
});

// @covers automations: Stop prevents pending automation input and launches
test("public Stop awaits an issued creation and requests kill after placing its panel", { skip: !posix, timeout: 20_000 }, async (t) => {
  const spawning = Promise.withResolvers();
  const release = Promise.withResolvers();
  const stopEntered = Promise.withResolvers();
  const ptyFactory = processPtyFactory();
  const spawnPty = ptyFactory.spawn;
  const killRequests = [];
  t.mock.method(ptyFactory, "spawn", async (options) => {
    spawning.resolve();
    await release.promise;
    const pty = spawnPty(options);
    const kill = pty.kill;
    pty.kill = () => {
      killRequests.push(h.workspace.state.panels[`p:${options.sessionId}`]?.sessionId);
      return kill();
    };
    return pty;
  });
  const h = await harness(t, { ptyFactory });
  const stop = h.executor.stop.bind(h.executor);
  t.mock.method(h.executor, "stop", (id) => {
    const result = stop(id);
    stopEntered.resolve();
    return result;
  });
  const starting = h.executor.start({
    automation: definition({
      action: { kind: "runCommand", command: "read line", maxDurationSeconds: 60 },
      settings: { keepTerminalAfterRun: true, recordSession: false, cooldownSeconds: 60 },
    }),
    startedBy: "trigger", firedAt: 1,
  });
  await spawning.promise;
  let acknowledged = false;
  const stopping = stopThroughProtocol(t, h).then((id) => {
    acknowledged = true;
    return id;
  });
  try {
    await stopEntered.promise;
    await new Promise(setImmediate);
    assert.equal(acknowledged, false);
  } finally {
    release.resolve();
  }
  const runId = await stopping;
  const entry = await starting;
  assert.deepEqual(killRequests, [entry.sessionId]);
  assert.ok(entry.sessionId);
  const done = await finished(h.runLog, runId);
  assert.equal(done.outcome, "stopped");
  assert.equal(done.sessionId, entry.sessionId);
});

// @covers automations: Stop prevents pending automation input and launches
test("public Stop withdraws queued automation text before the preceding write completes", { skip: !posix, timeout: 20_000 }, async (t) => {
  const blocked = Promise.withResolvers();
  const release = Promise.withResolvers();
  const queued = Promise.withResolvers();
  const h = await harness(t);
  const subject = await subjectTerminal(h, "agent-queued");
  const input = h.terminal.input.bind(h.terminal);
  t.mock.method(h.terminal, "input", async (identity, bytes, authority) => {
    if (new TextDecoder().decode(bytes) === "before") {
      blocked.resolve();
      await release.promise;
    }
    return input(identity, bytes, authority);
  });
  const adapter = h.executor.inputSources;
  const write = adapter.write.bind(adapter);
  t.mock.method(adapter, "write", (request) => {
    const result = write(request);
    if (request.source === "automation") queued.resolve();
    return result;
  });
  const keyboard = { identity: { serverId: SERVER, projectId: subject.projectId, sessionId: subject.sessionId }, clientId: "editor", source: "keyboard" };
  const before = adapter.write({ ...keyboard, data: "before" });
  await blocked.promise;
  const starting = h.executor.start({
    automation: definition({
      trigger: { kind: "event", event: "agent.needsInput" },
      action: { kind: "writeText", text: "continue", submit: true },
    }),
    startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject,
  });
  await queued.promise;
  const after = adapter.write({ ...keyboard, data: "after" });
  try {
    await stopThroughProtocol(t, h);
    assert.equal((await starting).outcome, "stopped");
    assert.deepEqual(h.inputs, []);
  } finally {
    release.resolve();
    await Promise.all([before, after]);
  }
  assert.deepEqual(h.inputs.map(({ text }) => text), ["before", "after"]);
});

// @covers automations: Stop prevents pending automation input and launches
test("public Stop during a Macro lookup prevents the Macro from starting", { skip: !posix, timeout: 20_000 }, async (t) => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const repository = new MacroRepository(memoryBackend());
  await repository.load();
  await repository.upsert({ id: "greet", title: "Greet", steps: [{ type: "type", content: "hi" }] });
  const load = repository.load.bind(repository);
  t.mock.method(repository, "load", async () => {
    entered.resolve();
    await release.promise;
    return load();
  });
  const runner = new MacroRunner();
  const startMacro = t.mock.method(runner, "start");
  const h = await harness(t, { macros: { repository, runner, environmentFor: (_request, target) => ({ target }) } });
  const subject = await subjectTerminal(h, "agent-macro-stopping");
  const starting = h.executor.start({
    automation: definition({
      trigger: { kind: "event", event: "agent.needsInput" },
      action: { kind: "runMacro", macroId: "greet", fieldValues: {} },
    }),
    startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject,
  });
  await entered.promise;
  try {
    await stopThroughProtocol(t, h);
  } finally {
    release.resolve();
  }
  assert.equal((await starting).outcome, "stopped");
  assert.equal(startMacro.mock.callCount(), 0);
});

test("disposal does not join an issued creation and still observes the late terminal exit", { skip: !posix, timeout: 20_000 }, async (t) => {
  const spawning = Promise.withResolvers();
  const release = Promise.withResolvers();
  const ptyFactory = processPtyFactory();
  const spawnPty = ptyFactory.spawn;
  t.mock.method(ptyFactory, "spawn", async (options) => {
    spawning.resolve();
    await release.promise;
    return spawnPty(options);
  });
  const h = await harness(t, { ptyFactory });
  const starting = h.executor.start({
    automation: definition({ action: { kind: "runCommand", command: "read line", maxDurationSeconds: 60 } }),
    startedBy: "trigger", firedAt: 1,
  });
  await spawning.promise;
  try {
    await h.executor.dispose();
  } finally {
    release.resolve();
  }
  const entry = await starting;
  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "stopped");
  assert.equal(done.sessionId, undefined);
  assert.equal(h.executor.runningCount, 0);
  assert.deepEqual(h.marks, [["mark", entry.sessionId], ["unmark", entry.sessionId]]);
  assert.equal(h.workspace.state.panels[`p:${entry.sessionId}`], undefined);
});

test("disposal after Write text delivered bytes records stopped and suppresses Enter", { skip: !posix, timeout: 20_000 }, async (t) => {
  const written = Promise.withResolvers();
  const release = Promise.withResolvers();
  const h = await harness(t);
  const subject = await subjectTerminal(h, "agent-disposing");
  const input = h.terminal.input.bind(h.terminal);
  t.mock.method(h.terminal, "input", async (...args) => {
    await input(...args);
    written.resolve();
    await release.promise;
  });
  const starting = h.executor.start({
    automation: definition({
      trigger: { kind: "event", event: "agent.needsInput" },
      action: { kind: "writeText", text: "continue", submit: true },
    }),
    startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject,
  });
  await written.promise;
  try {
    await h.executor.dispose();
  } finally {
    release.resolve();
  }
  assert.equal((await starting).outcome, "stopped");
  assert.deepEqual(h.inputs.map(({ text }) => text), ["continue"]);
});

test("run command: the 50-terminal cap skips with automationSpaceFull", { skip: !posix }, async (t) => {
  const h = await harness(t);
  h.workspaceOperations.ensureAutomationSpace(h.home);
  for (let index = 0; index < 50; index += 1)
    assert.equal(h.workspaceOperations.applyHostCommand(`fill-${index}`, { type: "terminal.create", sessionId: `fill-${index}`, projectId: AUTOMATION_SPACE_PROJECT_ID }).ok, true);
  const entry = await h.executor.start({ automation: definition(), startedBy: "trigger", firedAt: 1 });
  assert.equal(entry.outcome, "skipped");
  assert.equal(entry.skipReason, "automationSpaceFull");
  assert.equal(h.terminal.listSessions().length, 0, "no terminal was spawned");
});

// @covers automations: Optional session recording for runs
test("recording starts before the command writes output and a failure never fails the run", { skip: !posix }, async (t) => {
  const starts = [];
  let fail = false;
  const h = await harness(t, {
    recordings: {
      start(sessionId, metadata) {
        starts.push({ sessionId, existed: h.terminal.getSession(sessionId) !== undefined, metadata });
        if (fail) throw new Error("disk full");
        return { recordingId: "rec-1", status: "recording" };
      },
    },
  });
  const automation = definition({ settings: { keepTerminalAfterRun: false, recordSession: true, cooldownSeconds: 60 }, action: { kind: "runCommand", command: "echo recorded", maxDurationSeconds: 60 } });
  const recorded = await finished(h.runLog, (await h.executor.start({ automation, startedBy: "user", firedAt: 1 })).runId);
  assert.equal(recorded.outcome, "succeeded");
  assert.equal(recorded.recordingId, "rec-1");
  assert.equal(starts[0].existed, false, "recording starts before the PTY exists");
  assert.equal(starts[0].metadata.projectId, AUTOMATION_SPACE_PROJECT_ID);

  fail = true;
  const failed = await finished(h.runLog, (await h.executor.start({ automation, startedBy: "user", firedAt: 2 })).runId);
  assert.equal(failed.outcome, "succeeded");
  assert.equal(failed.recordingId, undefined);
});

// @covers automations: Subject terminal actions
test("write text renders the Eta subset over event context, submits, and the loop guard suppresses the same terminal only", { skip: !posix }, async (t) => {
  let now = 1_000_000;
  const h = await harness(t, { now: () => now });
  const admitted = [];
  const write = h.executor.inputSources.write.bind(h.executor.inputSources);
  h.executor.inputSources.write = request => { admitted.push(request); return write(request); };
  const subject = await subjectTerminal(h, "agent-1");
  const other = await subjectTerminal(h, "agent-2");
  const automation = definition({
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "writeText", text: "continue {{terminalTitle}}<% if (it.agentState == \"waiting\") { %>!<% } %>", submit: true },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 0 },
  });
  const request = { automation, startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject, context: { agentState: "waiting" } };
  const first = await h.executor.start(request);
  assert.equal(first.outcome, "succeeded");
  assert.equal(admitted.length, 2);
  assert.deepEqual(admitted.map(input => input.source), ['automation', 'automation']);
  assert.ok(admitted.every(input => input.clientId === AUTOMATION_PRINCIPAL.clientId));
  assert.deepEqual(h.inputs, [{ sessionId: "agent-1", text: "continue Agent tab!" }, { sessionId: "agent-1", text: "\r" }]);

  // Cooldown 0 is clamped to the 5 s subject-action minimum.
  now += 4_000;
  assert.equal(await h.executor.fire({ ...request, firedAt: now }), undefined);
  const suppressed = await h.executor.start({ ...request, firedAt: now });
  assert.equal(suppressed.runId, first.runId);
  assert.equal(h.runLog.get(first.runId).suppressedEvents, 2);
  assert.equal(h.inputs.length, 2, "nothing written while suppressed");

  const different = await h.executor.start({ ...request, subject: other });
  assert.equal(different.outcome, "succeeded");
  assert.equal(h.inputs.filter((input) => input.sessionId === "agent-2").length, 2);

  now += 2_000;
  assert.equal((await h.executor.start({ ...request, firedAt: now })).outcome, "succeeded", "fires again after the cooldown");
});

// @covers automations: Subject terminal actions
test("write text keeps single braces in typed text and inserts a value verbatim", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const subject = await subjectTerminal(h, "agent-braces");
  const shellText = "echo ${HOME} | awk '{print $1}'";
  const direct = await h.executor.start({
    automation: definition({ id: "auto-direct", trigger: { kind: "event", event: "agent.needsInput" }, action: { kind: "writeText", text: shellText, submit: false } }),
    startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject,
  });
  assert.equal(direct.outcome, "succeeded");
  const interpolated = await h.executor.start({
    automation: definition({ id: "auto-verbatim", trigger: { kind: "event", event: "agent.needsInput" }, action: { kind: "writeText", text: "run <%= agentState %> now", submit: false } }),
    startedBy: "trigger", firedAt: 2, event: "agent.needsInput", subject, context: { agentState: shellText },
  });
  assert.equal(interpolated.outcome, "succeeded");
  assert.deepEqual(h.inputs, [
    { sessionId: "agent-braces", text: shellText },
    { sessionId: "agent-braces", text: `run ${shellText} now` },
  ]);
});

// @covers automations: Loop guard
test("the loop guard holds for two events for one subject that arrive together", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const subject = await subjectTerminal(h, "agent-burst");
  const automation = definition({
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "writeText", text: "continue", submit: true },
  });
  const request = { automation, startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject };
  // Neither call waits for the other: the second arrives while the first is
  // still recording its run.
  const [first, second] = await Promise.all([h.executor.fire(request), h.executor.fire({ ...request, firedAt: 2 })]);
  assert.equal(first?.outcome, "succeeded");
  assert.equal(second, undefined, "the second event is suppressed");
  assert.equal(h.inputs.filter((input) => input.text === "continue").length, 1, "written once");
  assert.equal(h.runLog.get(first.runId).suppressedEvents, 1);
});

// @covers automations: Loop guard
test("the loop guard applies to run-terminal automations for their subject terminal", { skip: !posix }, async (t) => {
  let now = 1_000_000;
  const h = await harness(t, { now: () => now });
  const subject = await subjectTerminal(h, "agent-cmd");
  const other = await subjectTerminal(h, "agent-cmd-other");
  const runTerminal = (id, cooldownSeconds) => definition({
    id,
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds },
  });
  const request = { automation: runTerminal("auto-cmd", 60), startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject };
  const first = await h.executor.start(request);
  assert.equal(first.status, "running");

  // A second event for the same terminal inside the cooldown is suppressed,
  // counted on the latest run, and starts no second run.
  now += 5_000;
  const suppressed = await h.executor.start({ ...request, firedAt: now });
  assert.equal(suppressed.runId, first.runId);
  assert.equal(h.runLog.get(first.runId).suppressedEvents, 1);
  assert.equal(h.executor.runningCount, 1, "only one run is in progress");

  // A different terminal is not suppressed.
  const different = await h.executor.start({ ...request, subject: other, firedAt: now });
  assert.equal(different.status, "running");

  // After the cooldown elapses the same terminal fires again.
  now += 60_000;
  const later = await h.executor.start({ ...request, firedAt: now });
  assert.equal(later.status, "running");

  // A prompt-agent automation is guarded the same way.
  const promptAutomation = definition({
    id: "auto-prompt",
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "promptAgent", command: "cat", prompt: "go", maxDurationSeconds: 600 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 30 },
  });
  const promptRequest = { automation: promptAutomation, startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject };
  const promptFirst = await h.executor.start(promptRequest);
  assert.equal(promptFirst.status, "running");
  now += 1_000;
  const promptRepeat = await h.executor.start({ ...promptRequest, firedAt: now });
  assert.equal(promptRepeat.runId, promptFirst.runId, "the prompt-agent repeat is suppressed and counted");
  assert.equal(h.runLog.get(promptFirst.runId).suppressedEvents, 1);

  // A cooldown of zero disables the guard.
  const zero = { automation: runTerminal("auto-zero", 0), startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject };
  const zeroFirst = await h.executor.start(zero);
  assert.equal(zeroFirst.status, "running");
  const zeroSecond = await h.executor.start({ ...zero, firedAt: now + 1 });
  assert.equal(zeroSecond.status, "running", "a zero cooldown fires on every event");

  for (const entry of [first, different, later, promptFirst, zeroFirst, zeroSecond]) {
    await h.executor.stop(entry.runId);
    await finished(h.runLog, entry.runId);
  }
});

// @covers automations: Loop guard
test("run-terminal guards arm before the run is recorded and on manual runs", { skip: !posix }, async (t) => {
  let now = 2_000_000;
  const h = await harness(t, { now: () => now });
  const subject = await subjectTerminal(h, "agent-race");
  const automation = definition({
    id: "auto-race",
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 60 },
  });
  const request = { automation, startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject };
  // Neither event waits for the other: both pass the suppression check before
  // either has finished arming, so only one may start.
  const [first, second] = await Promise.all([h.executor.fire(request), h.executor.fire({ ...request, firedAt: now + 1 })]);
  assert.equal(first?.status, "running");
  assert.equal(second, undefined, "the second event is suppressed");
  assert.equal(h.executor.runningCount, 1);
  assert.equal(h.runLog.get(first.runId).suppressedEvents, 1);

  // A manual run for a terminal arms the cooldown for triggers that follow,
  // though the manual run itself is never suppressed.
  const manualAutomation = definition({
    id: "auto-manual",
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 60 },
  });
  const manual = await h.executor.start({ automation: manualAutomation, startedBy: "user", firedAt: now, event: "agent.needsInput", subject });
  assert.equal(manual.status, "running");
  now += 1_000;
  assert.equal(await h.executor.fire({ automation: manualAutomation, startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject }), undefined, "the manual run armed the cooldown");

  await h.executor.stop(first.runId);
  await finished(h.runLog, first.runId);
  await h.executor.stop(manual.runId);
  await finished(h.runLog, manual.runId);
});

// @covers automations: Loop guard
test("a start skipped by a gate arms no loop-guard cooldown", { skip: !posix }, async (t) => {
  let now = 3_000_000;
  const h = await harness(t, { now: () => now, maxConcurrentRuns: 1 });
  const subject = await subjectTerminal(h, "agent-skip");
  const automation = definition({
    id: "auto-skip",
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 },
    settings: { keepTerminalAfterRun: false, recordSession: false, cooldownSeconds: 60 },
  });
  const request = { automation, startedBy: "trigger", firedAt: now, event: "agent.needsInput", subject };
  const busy = await h.executor.start({ automation: definition({ id: "busy" }), startedBy: "trigger", firedAt: now });
  assert.equal(busy.status, "running");
  const skipped = await h.executor.start(request);
  assert.equal(skipped.skipReason, "concurrencyLimit");
  await h.executor.stop(busy.runId);
  await finished(h.runLog, busy.runId);

  // The skipped start armed nothing: the same terminal fires immediately.
  const started = await h.executor.start({ ...request, firedAt: now + 1 });
  assert.equal(started.status, "running");
  await h.executor.stop(started.runId);
  await finished(h.runLog, started.runId);
});


// @covers automations: Subject terminal actions
test("subject actions skip with subjectGone for a closed or replaced subject and write nothing anywhere", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const subject = await subjectTerminal(h, "agent-3");
  await subjectTerminal(h, "bystander");
  const automation = definition({
    trigger: { kind: "event", event: "agent.needsInput" },
    action: { kind: "writeText", text: "continue", submit: true },
  });
  const replaced = await h.executor.start({ automation, startedBy: "trigger", firedAt: 1, event: "agent.needsInput", subject: { ...subject, sessionCreatedAt: subject.sessionCreatedAt - 1 } });
  assert.equal(replaced.outcome, "skipped");
  assert.equal(replaced.skipReason, "subjectGone");

  await h.terminal.kill("agent-3");
  await h.exitedSession("agent-3");
  const closed = await h.executor.start({ automation, startedBy: "trigger", firedAt: 2, event: "agent.needsInput", subject });
  assert.equal(closed.skipReason, "subjectGone");
  const macro = await h.executor.start({ automation: definition({ trigger: automation.trigger, action: { kind: "runMacro", macroId: "m", fieldValues: {} } }), startedBy: "trigger", firedAt: 3, event: "agent.needsInput", subject });
  assert.equal(macro.skipReason, "subjectGone");
  assert.deepEqual(h.inputs, [], "nothing was written to any terminal");
});

test("run macro uses MacroRunner with the exact target and the automation principal", { skip: !posix }, async (t) => {
  const repository = new MacroRepository(memoryBackend());
  await repository.load();
  await repository.upsert({ id: "greet", title: "Greet", fields: [{ name: "Name", type: "text", required: true }], steps: [{ type: "type", content: "hi {{Name}}" }] });
  const seen = [];
  let terminalRef;
  const h = await harness(t, {
    macros: {
      repository,
      runner: new MacroRunner(),
      environmentFor: (request, target) => {
        seen.push({ clientId: request.context.clientId, scope: request.context.authScope, target });
        return { target, write: (candidate, bytes) => terminalRef.input(candidate, bytes, { ...candidate, scope: "write" }) };
      },
    },
  });
  terminalRef = h.terminal;
  const subject = await subjectTerminal(h, "agent-4");
  const entry = await h.executor.start({
    automation: definition({ trigger: { kind: "event", event: "agent.blocked" }, action: { kind: "runMacro", macroId: "greet", fieldValues: { Name: "Ada" } } }),
    startedBy: "trigger", firedAt: 1, event: "agent.blocked", subject,
  });
  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "succeeded");
  assert.deepEqual(seen, [{ clientId: AUTOMATION_PRINCIPAL.clientId, scope: "write", target: { serverId: SERVER, projectId: "project-a", sessionId: "agent-4" } }]);
  assert.deepEqual(h.inputs, [{ sessionId: "agent-4", text: "hi Ada" }]);
});

// @covers automations: Schedule trigger
test("a scheduled occurrence never overlaps a run of the same automation in progress", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const automation = definition({ action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } });

  const first = await h.executor.start({ automation, startedBy: "trigger", firedAt: 1 });
  assert.equal(first.status, "running");
  assert.equal(h.executor.isRunning("auto-1"), true);

  const overlap = await h.executor.start({ automation, startedBy: "trigger", firedAt: 2 });
  assert.equal(overlap.outcome, "skipped");
  assert.equal(overlap.skipReason, "previousRunStillRunning");
  assert.equal(h.executor.runningCount, 1, "no second run started");

  await h.executor.stop(first.runId);
  await finished(h.runLog, first.runId);
  assert.equal(h.executor.isRunning("auto-1"), false);
});

// @covers automations: Run log
test("public Stop reaches a live run after 100 skipped occurrences", { skip: !posix, timeout: 20_000 }, async (t) => {
  let now = 60_000;
  const h = await harness(t, { now: () => now });
  const automation = definition({
    trigger: { kind: "schedule", cron: "* * * * *" },
    action: { kind: "runCommand", command: "sleep 60", maxDurationSeconds: 7200 },
  });
  const registry = createAutomationOperationRegistry({
    serverId: SERVER,
    repository: new AutomationRepository(memoryBackend()),
    runLog: h.runLog,
    controller: h.executor,
    eventJournal: new OrderedEventJournal(),
  });
  t.after(() => registry.dispose());

  const first = await h.executor.start({ automation, startedBy: "trigger", firedAt: now });
  assert.equal(first.status, "running");
  let oldestSkip;
  let newestSkip;
  for (let count = 1; count <= 100; count += 1) {
    now += 60_000;
    newestSkip = await h.executor.start({ automation, startedBy: "trigger", firedAt: now });
    assert.equal(newestSkip.outcome, "skipped");
    assert.equal(newestSkip.skipReason, "previousRunStillRunning");
    oldestSkip ??= newestSkip;
    if (count === 99) {
      assert.equal(h.runLog.list(automation.id).length, 100);
      assert.equal(h.runLog.get(first.runId)?.status, "running");
    }
  }
  assert.equal(h.executor.runningCount, 1);

  const operation = "automations.stop";
  const reply = await registry.operations.commands[operation]({
    envelope: { type: "command", commandId: "stop-1", correlationId: "stop-1", operation, payload: { runId: first.runId } },
    body: new Uint8Array(),
    context: { connectionId: "conn-1", clientId: "operator", authScope: "write", signal: new AbortController().signal },
  });
  assert.deepEqual(reply, { runId: first.runId, stopped: true });
  const done = await finished(h.runLog, first.runId);
  assert.equal(done.outcome, "stopped");
  assert.equal(h.executor.runningCount, 0);
  assert.equal(h.runLog.list(automation.id).length, 100);
  assert.equal(h.runLog.get(oldestSkip.runId), undefined);
  assert.equal(h.runLog.get(newestSkip.runId)?.outcome, "skipped");
});

for (const startedBy of ["user", "trigger", "mcp"]) {
  const origin = { user: "Run now", trigger: "a trigger", mcp: "MCP" }[startedBy];
  // @covers automations: Schedule trigger
  test(`a scheduled occurrence skips while ${origin} is committing its first history entry`, { skip: !posix, timeout: 20_000 }, async (t) => {
    const writing = Promise.withResolvers();
    const released = Promise.withResolvers();
    const stored = memoryBackend();
    let commits = 0;
    let now = 59_000;
    const h = await harness(t, {
      now: () => now,
      backend: {
        load: stored.load,
        async commit(state) {
          if (++commits === 1) {
            writing.resolve();
            await released.promise;
          }
          await stored.commit(state);
        },
      },
    });
    t.after(() => released.resolve());
    const automation = definition({
      trigger: { kind: "schedule", cron: "* * * * *" },
      action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 600 },
    });
    // Observe the scheduled decision before releasing the real backend write.
    const decided = Promise.withResolvers();
    const record = h.runLog.record.bind(h.runLog);
    h.runLog.record = (entry) => {
      const result = record(entry);
      if (entry.firedAt === 60_000) decided.resolve();
      return result;
    };
    const manual = h.executor.start({ automation, startedBy, firedAt: now });
    let scheduled;
    let runningDuringCommit;
    try {
      assert.ok(await settlesSoon(writing.promise), "the first history commit was not reached");
      assert.equal(h.runLog.latest(automation.id).status, "running");
      runningDuringCommit = h.executor.isRunning(automation.id);
      now = 60_000;
      scheduled = h.executor.start({ automation, startedBy: "trigger", firedAt: now });
      assert.ok(await settlesSoon(decided.promise), "the scheduled occurrence was not decided while the commit was pending");
    } finally {
      released.resolve();
      await Promise.allSettled([manual, scheduled]);
    }
    const [first, overlap] = await Promise.all([manual, scheduled]);
    t.diagnostic(JSON.stringify({ runningDuringCommit, first: { status: first.status, sessionId: first.sessionId }, overlap: { status: overlap.status, sessionId: overlap.sessionId, skipReason: overlap.skipReason }, liveRuns: h.executor.runningCount }));
    assert.equal(first.status, "running");
    assert.equal(overlap.outcome, "skipped", "the scheduled occurrence must not start a second live session");
    assert.equal(overlap.skipReason, "previousRunStillRunning");
    assert.equal(runningDuringCommit, true, "an admitted start is in progress while its history commit is pending");
    assert.equal(h.executor.runningCount, 1);
    assert.equal(h.marks.filter(([kind]) => kind === "mark").length, 1, "only the admitted start spawned a terminal");
    assert.equal(h.runLog.get(overlap.runId).skipReason, "previousRunStillRunning");
    await stopAll(h, [first, overlap]);
    assert.equal(h.executor.isRunning(automation.id), false);
  });
}

// @covers automations: Schedule trigger
// @covers automations: Run log
test("a failed initial history commit frees its automation for the next scheduled occurrence", { skip: !posix, timeout: 20_000 }, async (t) => {
  const released = Promise.withResolvers();
  const backend = faultyBackend({ failing: [1], hold: { commit: 1, released: released.promise } });
  const h = await harness(t, {
    backend,
    maxConcurrentRuns: 1,
  });
  t.after(() => released.resolve());
  const automation = definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 600 } });
  const rejected = assert.rejects(h.executor.start({ automation, startedBy: "user", firedAt: 59_000 }), /ENOSPC/);
  try {
    await until(() => h.runLog.latest(automation.id)?.status === "running");
    assert.equal(h.executor.isRunning(automation.id), true);
  } finally {
    released.resolve();
    await rejected;
  }
  assert.equal(h.executor.isRunning(automation.id), false, "a failed commit releases the pending start without a log change event");
  assert.equal(h.executor.runningCount, 0);
  assert.deepEqual(h.marks, [], "the failed start never spawned a terminal");
  const afterRejection = h.runLog.list(automation.id).map(({ runId, status }) => ({ runId, status }));
  const next = await h.executor.start({ automation, startedBy: "trigger", firedAt: 120_000 });
  assert.equal(next.status, "running", "both the automation reservation and the global slot were released");
  const afterNextWrite = h.runLog.list(automation.id).map(({ runId }) => runId);
  const persistedAfterNextWrite = (await backend.load()).runs[automation.id].map(({ runId }) => runId);
  await stopAll(h, [next]);
  assert.equal(h.executor.isRunning(automation.id), false);
  assert.deepEqual(
    { afterRejection, afterNextWrite, persistedAfterNextWrite },
    { afterRejection: [], afterNextWrite: [next.runId], persistedAfterNextWrite: [next.runId] },
    "the rejected start must be absent from history and must not be saved by the next successful write",
  );
});

// @covers automations: Schedule trigger
test("a failed manual start does not release another pending start of the same automation", { skip: !posix, timeout: 20_000 }, async (t) => {
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const writing = [Promise.withResolvers(), Promise.withResolvers()];
  const stored = memoryBackend();
  let commits = 0;
  const h = await harness(t, {
    backend: {
      load: stored.load,
      async commit(state) {
        const index = commits++;
        if (index < gates.length) {
          writing[index].resolve();
          await gates[index].promise;
        }
        if (index === 0) throw new Error("ENOSPC: no space left on device");
        await stored.commit(state);
      },
    },
  });
  t.after(() => { for (const gate of gates) gate.resolve(); });
  const automation = definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 600 } });
  const rejected = assert.rejects(h.executor.start({ automation, startedBy: "user", firedAt: 59_000 }), /ENOSPC/);
  const second = h.executor.start({ automation, startedBy: "user", firedAt: 59_001 });
  const decided = Promise.withResolvers();
  const record = h.runLog.record.bind(h.runLog);
  h.runLog.record = (entry) => {
    const result = record(entry);
    if (entry.firedAt === 60_000) decided.resolve();
    return result;
  };
  let scheduled;
  try {
    assert.ok(await settlesSoon(writing[0].promise));
    gates[0].resolve();
    await rejected;
    assert.ok(await settlesSoon(writing[1].promise), "the other manual start was admitted");
    assert.equal(h.executor.isRunning(automation.id), true, "the second start retains its own reservation");
    scheduled = h.executor.start({ automation, startedBy: "trigger", firedAt: 60_000 });
    assert.ok(await settlesSoon(decided.promise));
  } finally {
    for (const gate of gates) gate.resolve();
    await Promise.allSettled([rejected, second, scheduled]);
  }
  const [active, overlap] = await Promise.all([second, scheduled]);
  assert.equal(active.status, "running");
  assert.equal(overlap.skipReason, "previousRunStillRunning");
  assert.equal(h.executor.runningCount, 1);
  await stopAll(h, [active]);
  assert.equal(h.executor.isRunning(automation.id), false);
});

// @covers automations: Schedule trigger
test("a pending start does not block a scheduled occurrence of another automation", { skip: !posix, timeout: 20_000 }, async (t) => {
  const released = Promise.withResolvers();
  const h = await harness(t, { backend: faultyBackend({ hold: { commit: 1, released: released.promise } }) });
  t.after(() => released.resolve());
  const automation = definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 600 } });
  const first = h.executor.start({ automation, startedBy: "user", firedAt: 59_000 });
  let second;
  const decided = Promise.withResolvers();
  const record = h.runLog.record.bind(h.runLog);
  h.runLog.record = (entry) => {
    const result = record(entry);
    if (entry.automationId === "auto-2") decided.resolve(entry);
    return result;
  };
  try {
    await until(() => h.runLog.latest(automation.id)?.status === "running");
    second = h.executor.start({ automation: { ...automation, id: "auto-2" }, startedBy: "trigger", firedAt: 60_000 });
    assert.ok(await settlesSoon(decided.promise));
    assert.equal((await decided.promise).status, "running", "the unrelated occurrence was admitted while the first commit was pending");
  } finally {
    released.resolve();
    await Promise.allSettled([first, second]);
  }
  const entries = await Promise.all([first, second]);
  assert.deepEqual(entries.map((entry) => entry.status), ["running", "running"]);
  await stopAll(h, entries);
});

// @covers automations: Schedule trigger
test("a failed finishing write does not leave a run counted in progress, so the next scheduled run starts", { skip: !posix }, async (t) => {
  // The finish write fails once, as on a full disk. The run log advances in
  // memory before its commit, so the run reads finished with no change event.
  let failNextCommit = false;
  let persisted;
  const backend = {
    async load() { return persisted; },
    async commit(state) {
      if (failNextCommit) {
        failNextCommit = false;
        throw new Error("ENOSPC: no space left on device");
      }
      persisted = structuredClone(state);
    },
  };
  const runLog = new AutomationRunLog(backend);
  await runLog.load();
  const h = await harness(t, { runLog });
  // Stopping ends a real process, which a loaded CI runner can take a while to
  // report: wait on time (bounded), not on a fixed number of event-loop turns.
  const settled = async (check) => {
    const deadline = Date.now() + 5_000;
    while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
    return check();
  };
  const automation = definition({ action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } });

  const first = await h.executor.start({ automation, startedBy: "trigger", firedAt: 1 });
  assert.equal(first.status, "running");
  failNextCommit = true;
  await h.executor.stop(first.runId);
  assert.equal(await settled(() => runLog.get(first.runId)?.status === "finished"), true, "the run reads finished in memory");
  assert.equal(h.executor.isRunning("auto-1"), false, "the run ended before its failing write committed");

  const next = await h.executor.start({ automation, startedBy: "trigger", firedAt: 2 });
  assert.equal(next.status, "running", "the next scheduled run is admitted");
  await h.executor.stop(next.runId);
  await finished(runLog, next.runId);
});

/** Settles once `check` holds. */
async function until(check) {
  const deadline = Date.now() + 5_000;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setImmediate(resolve));
  assert.ok(check(), "the awaited state was never reached");
}

/** Whether `promise` settles within five seconds. */
function settlesSoon(promise) {
  let timer;
  return Promise.race([
    promise.then(() => true),
    new Promise((resolve) => { timer = setTimeout(resolve, 5_000, false); }),
  ]).finally(() => clearTimeout(timer));
}

/** A run log store whose commits `failing` (counted from 1) report a full disk,
 * or, with `hold`, never settles until released. */
function faultyBackend({ failing, hold }) {
  const stored = memoryBackend();
  let commits = 0;
  return {
    load: stored.load,
    async commit(state) {
      commits += 1;
      if (commits === hold?.commit) await hold.released;
      if (failing?.includes(commits)) throw new Error("ENOSPC: no space left on device");
      await stored.commit(state);
    },
  };
}

// @covers automations: Run command action
for (const keepTerminalAfterRun of [false, true]) {
  test(`a run whose log write fails after spawn is stopped (keep terminal: ${keepTerminalAfterRun})`, { skip: !posix, timeout: 20_000 }, async (t) => {
    // Commit 1 records the run; commit 2 links its terminal.
    const h = await harness(t, { backend: faultyBackend({ failing: [2] }) });
    const automation = definition({
      action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 60 },
      settings: { keepTerminalAfterRun, recordSession: false, cooldownSeconds: 0 },
    });
    const started = await h.executor.start({ automation, startedBy: "trigger", firedAt: Date.now() });
    const sessionId = h.marks[0][1];
    assert.ok(await settlesSoon(h.exitedSession(sessionId)), "the failed run's process is still running");
    const entry = await finished(h.runLog, started.runId);
    assert.equal(entry.outcome, "failed");
    assert.match(entry.reason, /ENOSPC/);
    assert.equal(entry.exitCode, undefined);
    assert.equal(h.executor.isRunning(automation.id), false);
    const panels = Object.values(h.workspace.state.panels).filter((panel) => panel.sessionId === sessionId);
    assert.equal(panels.length, keepTerminalAfterRun ? 1 : 0);
    assert.equal(entry.sessionId, keepTerminalAfterRun ? sessionId : undefined);
    assert.equal(h.executor.isRunTerminal(sessionId), keepTerminalAfterRun);
  });
}

/** A terminal service whose kill the process ignores until `obey()`. */
function ignoringKills(terminal) {
  const kill = terminal.kill.bind(terminal);
  const ignored = [];
  terminal.kill = async (...args) => { ignored.push(args); };
  return { ignored, obey: () => { terminal.kill = kill; } };
}

// @covers automations: Run command action
test("a run is stopped and closed when the disk stays full", { skip: !posix, timeout: 20_000 }, async (t) => {
  // Every write after the first fails, the finishing one included.
  const h = await harness(t, { backend: faultyBackend({ failing: [2, 3, 4, 5] }) });
  const automation = definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 60 } });
  await h.executor.start({ automation, startedBy: "trigger", firedAt: Date.now() });
  const sessionId = h.marks[0][1];
  assert.ok(await settlesSoon(h.exitedSession(sessionId)), "the failed run's process is still running");
  assert.ok(await settlesSoon(until(() => !h.executor.isRunning(automation.id))), "the run is still in progress");
  assert.equal(Object.values(h.workspace.state.panels).some((panel) => panel.sessionId === sessionId), false);
  assert.equal(h.executor.isRunTerminal(sessionId), false);
  assert.equal(h.runLog.latest(automation.id).outcome, "failed");
});

// @covers automations: Run command action
test("a failed run stays in progress and stoppable until its process exits", { skip: !posix, timeout: 20_000 }, async (t) => {
  const h = await harness(t, { backend: faultyBackend({ failing: [2] }) });
  const kills = ignoringKills(h.terminal);
  t.after(() => kills.obey());
  const automation = definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 60 } });
  const started = await h.executor.start({ automation, startedBy: "trigger", firedAt: Date.now() });
  assert.equal(kills.ignored.length, 1);
  assert.equal(h.executor.isRunning(automation.id), true);
  const second = await h.executor.start({ automation, startedBy: "trigger", firedAt: Date.now() });
  assert.equal(second.skipReason, "previousRunStillRunning");
  assert.ok(Object.values(h.workspace.state.panels).some((panel) => panel.sessionId === h.marks[0][1]), "a running terminal stays on show");
  kills.obey();
  assert.equal(await h.executor.stop(started.runId), true);
  assert.equal((await finished(h.runLog, started.runId)).outcome, "stopped");
});

// @covers automations: Run command action
for (const command of ["sleep 600", "true"]) {
  test(`a run whose terminal gets no panel keeps no terminal (${command})`, { skip: !posix, timeout: 20_000 }, async (t) => {
    let workspaceOperations;
    const h = await harness(t, {
      workspaceOperations: {
        ensureAutomationSpace: (home) => workspaceOperations.ensureAutomationSpace(home),
        applyHostCommand: (id, hostCommand) =>
          hostCommand.type === "terminal.createPanel" ? { ok: false } : workspaceOperations.applyHostCommand(id, hostCommand),
      },
    });
    workspaceOperations = h.workspaceOperations;
    const started = await h.executor.start({
      automation: definition({
        action: { kind: "runCommand", command, maxDurationSeconds: 60 },
        settings: { keepTerminalAfterRun: true, recordSession: false, cooldownSeconds: 0 },
      }),
      startedBy: "user",
      firedAt: Date.now(),
    });
    const entry = await finished(h.runLog, started.runId);
    assert.equal(entry.outcome, "failed");
    assert.equal(entry.sessionId, undefined);
    assert.equal(h.executor.isRunTerminal(h.marks[0][1]), false);
  });
}

// @covers automations: Run command action
test("the max-duration limit applies while the run log write after spawn is still pending", { skip: !posix, timeout: 20_000 }, async (t) => {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  let limit;
  let armed;
  const timerArmed = new Promise((resolve) => { armed = resolve; });
  const h = await harness(t, {
    backend: faultyBackend({ hold: { commit: 2, released } }),
    setTimer: (callback) => { limit = callback; armed(); return 1; },
    clearTimer: () => {},
  });
  t.after(() => release());
  const started = h.executor.start({
    automation: definition({ action: { kind: "runCommand", command: "sleep 600", maxDurationSeconds: 1 } }),
    startedBy: "user",
    firedAt: Date.now(),
  });
  assert.ok(await settlesSoon(timerArmed), "no max-duration timer is set while the log write is pending");
  limit();
  assert.ok(await settlesSoon(h.exitedSession(h.marks[0][1])), "the run outlived its limit");
  release();
  const done = await finished(h.runLog, (await started).runId);
  assert.equal(done.outcome, "timedOut");
  assert.equal(h.executor.isRunning("auto-1"), false);
});

// @covers automations: Run command action
test("a command that exits during a slow log write is not timed out", { skip: !posix, timeout: 20_000 }, async (t) => {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  const timers = manualTimers();
  let armed;
  const timerArmed = new Promise((resolve) => { armed = resolve; });
  const h = await harness(t, {
    backend: faultyBackend({ hold: { commit: 2, released } }),
    setTimer: (callback, ms) => { armed(); return timers.setTimer(callback, ms); },
    clearTimer: timers.clearTimer,
  });
  t.after(() => release());
  const started = h.executor.start({ automation: definition(), startedBy: "user", firedAt: Date.now() });
  await timerArmed;
  await h.exitedSession(h.marks[0][1]);
  assert.ok(await settlesSoon(until(() => timers.count() === 0)), "the limit is still armed for an exited command");
  release();
  assert.equal((await finished(h.runLog, (await started).runId)).outcome, "succeeded");
});

test("the server-wide limit of 8 runs skips over-limit runs; scheduled runs never overlap", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const started = [];
  for (let index = 0; index < 8; index += 1)
    started.push(await h.executor.start({ automation: definition({ id: `busy-${index}`, action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } }), startedBy: "trigger", firedAt: 1 }));
  assert.equal(h.executor.runningCount, 8);
  const over = await h.executor.start({ automation: definition({ id: "late" }), startedBy: "user", firedAt: 1 });
  assert.equal(over.outcome, "skipped");
  assert.equal(over.skipReason, "concurrencyLimit");
  await h.executor.stop(started[7].runId);
  await finished(h.runLog, started[7].runId);
  const overlap = await h.executor.start({ automation: definition({ id: "busy-0", action: { kind: "runCommand", command: "true", maxDurationSeconds: 60 } }), startedBy: "trigger", firedAt: 2 });
  assert.equal(overlap.skipReason, "previousRunStillRunning");
  for (const entry of started) await h.executor.stop(entry.runId);
  for (const entry of started) await finished(h.runLog, entry.runId);
});

// @covers automations: Loop guard
test("a burst of triggers fired together never starts more runs than the server-wide limit (#743)", { skip: !posix }, async (t) => {
  const h = await harness(t);
  // Ten terminals go idle at once: every trigger is dispatched without awaiting the one before.
  const burst = Array.from({ length: 10 }, (_, index) => h.executor.fire({
    automation: definition({ id: `idle-${index}`, trigger: { kind: "event", event: "terminal.idle" }, action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } }),
    startedBy: "trigger", firedAt: 1, event: "terminal.idle",
  }));
  const entries = await Promise.all(burst);
  const started = entries.filter((entry) => entry.status === "running");
  const skipped = entries.filter((entry) => entry.outcome === "skipped");
  const inProgress = h.executor.runningCount;
  for (const entry of started) await h.executor.stop(entry.runId);
  for (const entry of started) await finished(h.runLog, entry.runId);
  assert.equal(inProgress, 8, `${inProgress} runs in progress at once; the limit is 8`);
  assert.equal(started.length, 8);
  assert.equal(skipped.length, 2);
  for (const entry of skipped) assert.equal(entry.skipReason, "concurrencyLimit");
});

function sleeper(id) {
  return definition({ id, trigger: { kind: "event", event: "terminal.idle" }, action: { kind: "runCommand", command: "sleep 30", maxDurationSeconds: 600 } });
}

function idleFire(h, automation, extra = {}) {
  return h.executor.fire({ automation, startedBy: "trigger", firedAt: 1, event: "terminal.idle", ...extra });
}

async function stopAll(h, entries) {
  const started = entries.filter((entry) => entry?.status === "running");
  for (const entry of started) await h.executor.stop(entry.runId);
  for (const entry of started) await finished(h.runLog, entry.runId);
  return started;
}

test("a burst of exactly the limit starts every run", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const entries = await Promise.all(Array.from({ length: 8 }, (_, index) => idleFire(h, sleeper(`idle-${index}`))));
  const inProgress = h.executor.runningCount;
  const started = await stopAll(h, entries);
  assert.equal(inProgress, 8);
  assert.equal(started.length, 8);
});

test("a start that ends without a run frees its place before it is logged", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const gone = { kind: "terminal", serverId: SERVER, projectId: "project-a", sessionId: "gone", sessionCreatedAt: 1 };
  const burst = [
    ...Array.from({ length: 4 }, (_, index) => idleFire(h, definition({ id: `write-${index}`, trigger: { kind: "event", event: "terminal.idle" }, action: { kind: "writeText", text: "hi", submit: false } }), { subject: gone })),
    ...Array.from({ length: 8 }, (_, index) => idleFire(h, sleeper(`idle-${index}`))),
  ];
  const entries = await Promise.all(burst);
  const started = await stopAll(h, entries);
  assert.deepEqual(entries.slice(0, 4).map((entry) => entry.skipReason), ["subjectGone", "subjectGone", "subjectGone", "subjectGone"]);
  assert.equal(started.length, 8);
  assert.equal(entries.filter((entry) => entry.skipReason === "concurrencyLimit").length, 0);
});

test("a burst into a full automation space holds no place from subject actions", { skip: !posix }, async (t) => {
  const h = await harness(t);
  h.workspaceOperations.ensureAutomationSpace(h.home);
  for (let index = 0; index < 50; index += 1)
    assert.equal(h.workspaceOperations.applyHostCommand(`fill-${index}`, { type: "terminal.create", sessionId: `fill-${index}`, projectId: AUTOMATION_SPACE_PROJECT_ID }).ok, true);
  const subjects = [await subjectTerminal(h, "live-1"), await subjectTerminal(h, "live-2")];
  const entries = await Promise.all([
    ...Array.from({ length: 8 }, (_, index) => idleFire(h, sleeper(`idle-${index}`))),
    ...subjects.map((subject, index) => idleFire(h, definition({ id: `write-${index}`, trigger: { kind: "event", event: "terminal.idle" }, action: { kind: "writeText", text: "hi", submit: false } }), { subject })),
  ]);
  assert.deepEqual(entries.slice(0, 8).map((entry) => entry.skipReason), Array(8).fill("automationSpaceFull"));
  for (const entry of entries.slice(8)) await finished(h.runLog, entry.runId);
  assert.deepEqual(entries.slice(8).map((entry) => h.runLog.get(entry.runId).outcome), ["succeeded", "succeeded"]);
});

test("a start that throws leaks no place under the limit", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const record = h.runLog.record.bind(h.runLog);
  let fail = true;
  h.runLog.record = async (entry) => {
    if (fail && entry.status === "running") { fail = false; throw new Error("the run log is unavailable"); }
    return record(entry);
  };
  await assert.rejects(idleFire(h, sleeper("broken")), /run log is unavailable/);
  const entries = await Promise.all(Array.from({ length: 8 }, (_, index) => idleFire(h, sleeper(`idle-${index}`))));
  const started = await stopAll(h, entries);
  assert.equal(started.length, 8);
});

test("a start admitted before the executor is disposed never spawns after it", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const record = h.runLog.record.bind(h.runLog);
  let open;
  let arrived;
  const gate = new Promise((resolve) => { open = resolve; });
  const allWaiting = new Promise((resolve) => { arrived = resolve; });
  let waiting = 0;
  h.runLog.record = async (entry) => {
    if (entry.status === "running") {
      waiting += 1;
      if (waiting === 3) arrived();
      await gate;
    }
    return record(entry);
  };
  const burst = Array.from({ length: 3 }, (_, index) => idleFire(h, sleeper(`idle-${index}`)));
  // Every fire has passed admission and waits on the run log.
  await allWaiting;
  await h.executor.dispose();
  open();
  const entries = await Promise.all(burst);
  for (const entry of entries) {
    assert.equal(entry.outcome, "skipped");
    assert.equal(entry.skipReason, "executorUnavailable");
  }
  assert.equal(h.executor.runningCount, 0);
  for (let index = 0; index < 3; index += 1)
    assert.equal(h.executor.isRunning(`idle-${index}`), false, "shutdown released the pending start");
  assert.deepEqual(h.marks, []);
});

test("the audit trail records definition changes with the editing actor", async () => {
  const audit = new AutomationAuditLog({ serverId: SERVER });
  const repository = new AutomationRepository(memoryBackend());
  const runLog = new AutomationRunLog(memoryBackend());
  const registry = createAutomationOperationRegistry({
    serverId: SERVER, repository, runLog, eventJournal: new OrderedEventJournal(),
    onAudit: (record) => audit.recordRequest(record),
  });
  const upsert = registry.operations.commands["automations.upsert"];
  await upsert({
    envelope: { type: "command", commandId: "save-1", correlationId: "save-1", operation: "automations.upsert", payload: { automation: { id: "a1", name: "A", trigger: { kind: "schedule", cron: "0 * * * *" }, action: { kind: "runCommand", command: "true" } } } },
    body: new Uint8Array(),
    context: { connectionId: "conn-1", clientId: "editor", authScope: "write", signal: new AbortController().signal },
  });
  const [entry] = audit.list();
  assert.equal(entry.type, "definition");
  assert.equal(entry.principal, "client");
  assert.equal(entry.automationId, "a1");
  assert.deepEqual(entry.actor, { clientId: "editor", connectionId: "conn-1" });
  assert.equal(JSON.stringify(entry).includes("runCommand"), false, "metadata only");
  registry.dispose();
});

// @covers automations: Prompt agent action
test("prompt agent: the prompt reaches the command verbatim as PROMPT and is never parsed as shell", { skip: !posix }, async (t) => {
  const h = await harness(t);
  const prompt = "line one\nit's \"quoted\" `tick` $(echo injected) $HOME *";
  const automation = definition({
    action: {
      kind: "promptAgent",
      command: "printf '<<%s>>\\n' \"$PROMPT\"; echo \"cwd=$(pwd)\"; echo \"event=$TERMINAY_EVENT\"; exit 4",
      prompt,
      maxDurationSeconds: 60,
    },
  });
  const entry = await h.executor.start({ automation, startedBy: "user", firedAt: 1 });
  assert.equal(h.terminal.getSession(entry.sessionId).projectId, AUTOMATION_SPACE_PROJECT_ID);
  const done = await finished(h.runLog, entry.runId);
  assert.equal(done.outcome, "failed");
  assert.equal(done.exitCode, 4, "the outcome is the command's exit code");
  assert.ok(done.outputTail.includes(`<<${prompt}>>`), done.outputTail);
  assert.match(done.outputTail, new RegExp(`^cwd=${h.home}$`, "m"), "cwd defaults to home");
  assert.match(done.outputTail, /^event=schedule$/m, "the run still sees its context");
});

test("prompt agent: the max-duration timer applies as it does to a command", { skip: !posix }, async (t) => {
  const timers = manualTimers();
  const h = await harness(t, { setTimer: timers.setTimer, clearTimer: timers.clearTimer });
  const timed = await h.executor.start({
    automation: definition({ action: { kind: "promptAgent", command: "echo started; sleep 30", prompt: "wait", maxDurationSeconds: 2 } }),
    startedBy: "trigger", firedAt: 1,
  });
  await h.printed(timed.sessionId, /started/);
  timers.fire(2_000);
  const done = await finished(h.runLog, timed.runId);
  assert.equal(done.outcome, "timedOut");
  assert.match(done.reason, /maximum duration of 2 s/);
});

test("a run's own variables replace inherited spellings, reach WSL, and are absent unless given", () => {
  const resolved = { shellPath: "/bin/zsh", args: ["-l"], env: { PATH: "/bin", Prompt: "inherited", TERMINAY_EVENT: "stale" } };
  const prompted = nonInteractiveLaunch(resolved, "agent \"$PROMPT\"", { TERMINAY_EVENT: "manual" }, { PROMPT: "a\nb" });
  assert.deepEqual(prompted.args, ["-l", "-c", "agent \"$PROMPT\""], "the command line is never rewritten");
  assert.deepEqual(prompted.env, { PATH: "/bin", TERMINAY_EVENT: "manual", PROMPT: "a\nb" });

  const plain = nonInteractiveLaunch(resolved, "true", { TERMINAY_EVENT: "manual" });
  assert.deepEqual(plain.env, { PATH: "/bin", Prompt: "inherited", TERMINAY_EVENT: "manual" }, "a command run sets no PROMPT of its own");

  const wsl = nonInteractiveLaunch(
    { shellPath: "wsl.exe", args: ["--distribution", "Ubuntu"], env: { WSLENV: "FOO/p" } },
    "agent \"$PROMPT\"", { TERMINAY_EVENT: "manual" }, { PROMPT: "hi" },
  );
  assert.equal(wsl.env.WSLENV, "FOO/p:TERMINAY_EVENT:PROMPT");
});

test("a run gets no shell integration and reads the user's own ZDOTDIR", () => {
  const resolved = {
    shellPath: "/bin/zsh",
    args: ["-l"],
    shellIntegration: true,
    env: {
      PATH: "/bin",
      ZDOTDIR: "/data/shell-integration/zsh",
      TERMINAY_USER_ZDOTDIR: "/home/u/.config/zsh",
      TERMINAY_SHELL_INTEGRATION: "1",
      TERMINAY_COMMAND_DEFAULTS: "codex\u001f--no-daemon",
      TERMINAY_MCP_SOCKET: "kept",
    },
  };
  const run = nonInteractiveLaunch(resolved, "true", {});
  assert.equal(run.shellIntegration, false);
  assert.deepEqual(run.env, { PATH: "/bin", ZDOTDIR: "/home/u/.config/zsh", TERMINAY_MCP_SOCKET: "kept" });
  const plain = nonInteractiveLaunch({ ...resolved, env: { ...resolved.env, TERMINAY_USER_ZDOTDIR: undefined } }, "true", {});
  assert.equal("ZDOTDIR" in plain.env, false);
  const untouched = nonInteractiveLaunch({ shellPath: "/bin/zsh", args: [], shellIntegration: false, env: { ZDOTDIR: "/mine" } }, "true", {});
  assert.equal(untouched.env.ZDOTDIR, "/mine");
});
