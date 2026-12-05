import assert from "node:assert/strict";
import test from "node:test";
import {
  createServerCoreComposition,
  createTerminalActivityReducer,
  parseTerminalSignals,
  createTerminalSignalParser,
  PROGRAM_STATUS_QUERY_REPLY,
  TerminalActivityService,
  TerminalService,
} from "../dist/index.js";

const REPLY = "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\";
const decode = (bytes) => new TextDecoder().decode(bytes);
const report = (fields) => `\x1b]7501;${fields}\x1b\\`;

// The sequences OpenCode 2.4.2 wrote in a PTY that answered its query.
const OPENCODE_TURN = [
  report("state=idle:app=opencode"),
  report("state=working:app=opencode:title=TmV3IHNlc3Npb24="),
  report("state=working:id=ses_db7e8a82effef2IlIhkQuUPfUc:app=opencode:title=TmV3IHNlc3Npb24="),
  report("state=clear:id=ses_db7e8a82effef2IlIhkQuUPfUc"),
  report("state=idle:app=opencode"),
];

test("OSC 7501 query and root reports are parsed; sub-task records and malformed reports are not", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]7501;?\x1b\\"), [{ kind: "programStatusQuery" }]);
  assert.deepEqual(parseTerminalSignals("\x1b]7501;?\x07"), [{ kind: "programStatusQuery" }]);
  for (const state of ["idle", "working", "done", "blocked", "error", "clear"]) {
    assert.deepEqual(parseTerminalSignals(report(`state=${state}:app=opencode`)), [{ kind: "programStatus", state }]);
  }
  assert.deepEqual(parseTerminalSignals(report("state=blocked:kind=permission:progress=40:app=opencode:msg=UGVybWlzc2lvbg==")), [
    { kind: "programStatus", state: "blocked" },
  ]);
  assert.deepEqual(parseTerminalSignals(report("state=working:id=ses_1:app=opencode")), []);
  assert.deepEqual(parseTerminalSignals(report("state=clear:id=ses_1/child")), []);
  assert.deepEqual(parseTerminalSignals(report("state=busy")), []);
  assert.deepEqual(parseTerminalSignals(report("app=opencode")), []);
  assert.deepEqual(parseTerminalSignals("\x1b]75010;state=idle\x1b\\"), []);
});

test("an OSC 7501 report split across PTY chunks is reassembled", () => {
  const parser = createTerminalSignalParser();
  assert.deepEqual(parser.push("\x1b]7501;state=wor"), []);
  assert.deepEqual(parser.push("king:app=opencode\x1b"), []);
  assert.deepEqual(parser.push("\\"), [{ kind: "programStatus", state: "working" }]);
});

function reducerWith(...signals) {
  let now = 1_000;
  const reducer = createTerminalActivityReducer({ now: () => now });
  // Each signal lands 5 s after the last, outside the input-echo window.
  const apply = (signal) => {
    now += 5_000;
    reducer.applySignal("s", signal, { projectId: "p", now });
    return reducer.snapshot().sessions.s;
  };
  for (const signal of signals) apply(signal);
  return { reducer, apply, get: () => reducer.snapshot().sessions.s };
}

const program = (state) => ({ kind: "programStatus", state });
const foreground = (busy, processName = busy ? "opencode" : "zsh") => ({ kind: "foreground", busy, processName });

test("an idle program in the foreground reads finished, not working", () => {
  const { apply } = reducerWith({ kind: "userInput" }, foreground(true));
  assert.equal(apply(foreground(true)).status, "working", "without a claim the foreground is working");
  const idle = apply(program("idle"));
  assert.equal(idle.status, "idle");
  assert.equal(idle.claimed, true);
  assert.equal(idle.source, "structured:program-status");
});

test("a program's turn reads working and then finished and unread", () => {
  const { apply } = reducerWith(foreground(true), program("idle"), { kind: "userInput" });
  assert.equal(apply(program("working")).status, "working");
  const finished = apply(program("idle"));
  assert.equal(finished.status, "idle");
  assert.equal(finished.acknowledged, false);
});

test("done and error mark the terminal unread", () => {
  for (const state of ["done", "error"]) {
    const { apply } = reducerWith(foreground(true), program("idle"), { kind: "userInput" });
    const snapshot = apply(program(state));
    assert.equal(snapshot.status, "idle", state);
    assert.equal(snapshot.acknowledged, false, state);
  }
});

test("a blocked program raises attention, and leaving blocked withdraws it", () => {
  const { apply } = reducerWith(foreground(true), program("working"));
  const blocked = apply(program("blocked"));
  assert.equal(blocked.status, "idle");
  assert.equal(blocked.attention, true);
  const resumed = apply(program("working"));
  assert.equal(resumed.attention, false);
  assert.equal(resumed.status, "working");
});

test("a program claim outranks an executing shell command", () => {
  const { apply } = reducerWith({ kind: "command", phase: "executing" }, foreground(true));
  assert.equal(apply(foreground(true)).status, "working");
  assert.equal(apply(program("idle")).status, "idle");
  assert.equal(apply(program("working")).status, "working");
});

test("clear ends the claim and the remaining evidence decides", () => {
  const { apply } = reducerWith(foreground(true), program("idle"));
  const cleared = apply(program("clear"));
  assert.equal(cleared.status, "working", "the program is still in the foreground");
  const shell = apply(foreground(false));
  assert.equal(shell.status, "idle");
});

test("the shell back in front ends a claim that was never cleared", () => {
  const { apply, get } = reducerWith(foreground(true), program("working"));
  assert.equal(get().status, "working");
  const shell = apply(foreground(false));
  assert.equal(shell.status, "idle");
  assert.equal(shell.acknowledged, false, "unfinished work reads as finished and unread");
  // A later command is followed by ordinary foreground evidence again.
  assert.equal(apply(foreground(true, "npm")).status, "working");
});

test("program status never changes a provider-backed session", () => {
  const reducer = createTerminalActivityReducer({ now: () => 0 });
  reducer.applyProviderActivity("s", { provider: "codex", state: "working", sequence: 1, agentId: "root" }, { now: 1 });
  assert.equal(reducer.applySignal("s", program("idle"), { now: 2 }), undefined);
  assert.equal(reducer.applySignal("s", program("blocked"), { now: 3 }), undefined);
  const snapshot = reducer.snapshot().sessions.s;
  assert.equal(snapshot.providerState, "working");
  assert.equal(snapshot.attention, false);
});

test("the activity service answers the query once and never feeds it to the reducer", () => {
  const service = new TerminalActivityService({ serverId: "server-a", now: () => 100 });
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
  service.register(identity);
  const replies = [];
  service.setTerminalQueryReplyListener((who, bytes) => replies.push({ who, text: decode(bytes) }));
  const events = service.ingestPtyOutput(identity, "\x1b]7501;?\x1b\\");
  assert.deepEqual(replies, [{ who: identity, text: REPLY }]);
  assert.equal(decode(PROGRAM_STATUS_QUERY_REPLY), REPLY);
  assert.ok(events.every((event) => event.snapshot.source !== "structured:program-status"));
  assert.equal(service.get(identity).claimed, false, "a query is not a claim");
});

function fakePty() {
  const processes = [];
  return {
    processes,
    spawn() {
      const dataListeners = new Set();
      const process = {
        pid: 9100 + processes.length,
        writes: [],
        write(bytes) { this.writes.push(decode(bytes)); },
        resize() {}, kill() {},
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener); },
        onExit() { return () => {}; },
        emitData(text) { for (const listener of dataListeners) listener(new TextEncoder().encode(text)); },
      };
      processes.push(process);
      return process;
    },
  };
}

test("answerTerminalQuery writes to the PTY without telling input listeners", async () => {
  const pty = fakePty();
  const service = new TerminalService({ serverId: "server-a", ptyFactory: pty });
  const { identity: session } = await service.createSession({ projectId: "project-a", sessionId: "session-a", cols: 80, rows: 24 });
  const inputs = [];
  service.onInput((identity) => inputs.push(identity));
  await service.answerTerminalQuery(session, PROGRAM_STATUS_QUERY_REPLY);
  assert.deepEqual(pty.processes[0].writes, [REPLY]);
  assert.deepEqual(inputs, []);
  await assert.rejects(
    service.answerTerminalQuery({ ...session, projectId: "project-b" }, PROGRAM_STATUS_QUERY_REPLY),
    { code: "forbidden" },
  );
  await service.answerTerminalQuery({ ...session, sessionId: "missing" }, PROGRAM_STATUS_QUERY_REPLY);
  assert.equal(pty.processes[0].writes.length, 1);
});

test("a composed server answers OpenCode's query and follows its turn to idle", async (t) => {
  const pty = fakePty();
  const activity = new TerminalActivityService({ serverId: "program-status" });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "program-status",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
  });
  t.after(() => composition.shutdown());
  await composition.terminal.createSession({ projectId: "project-a", sessionId: "session-a", cols: 80, rows: 24 });
  const identity = { serverId: "program-status", projectId: "project-a", sessionId: "session-a" };
  const process = pty.processes[0];
  const inputs = [];
  composition.terminal.onInput((who) => inputs.push(who));

  process.emitData("\x1b[?1049h\x1b]7501;?\x1b\\\x1b[c");
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(process.writes, [REPLY]);
  assert.deepEqual(inputs, []);

  for (const chunk of OPENCODE_TURN.slice(0, 3)) process.emitData(chunk);
  assert.equal(activity.get(identity).status, "working");
  for (const chunk of OPENCODE_TURN.slice(3)) process.emitData(chunk);
  assert.equal(activity.get(identity).status, "idle");
  assert.equal(activity.get(identity).claimed, true);
});
