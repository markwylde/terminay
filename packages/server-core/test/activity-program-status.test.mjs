import assert from "node:assert/strict";
import test from "node:test";
import {
  createServerCoreComposition,
  createTerminalActivityReducer,
  parseTerminalSignals,
  createTerminalSignalParser,
  PROGRAM_STATUS_CHILD_IDS_PER_TERMINAL,
  PROGRAM_STATUS_PAYLOAD_MAX_BYTES,
  PROGRAM_STATUS_QUERY_REPLY,
  TerminalActivityService,
  TerminalProgramStatusRelay,
  TerminalService,
} from "../dist/index.js";

const REPLY = "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\";
const decode = (bytes) => new TextDecoder().decode(bytes);
const report = (fields) => `\x1b]7501;${fields}\x1b\\`;
const record = (payload) => ({ kind: "programStatusRecord", payload });

// The sequences OpenCode 2.4.2 wrote in a PTY that answered its query.
const OPENCODE_TURN = [
  "state=idle:app=opencode",
  "state=working:app=opencode:title=TmV3IHNlc3Npb24=",
  "state=working:id=ses_db7e8a82effef2IlIhkQuUPfUc:app=opencode:title=TmV3IHNlc3Npb24=",
  "state=clear:id=ses_db7e8a82effef2IlIhkQuUPfUc",
  "state=idle:app=opencode",
];

// @covers terminal-activity-signals: OSC 7501 program status capability reply
test("only an exact OSC 7501 ? is the query; only a status record is a record", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]7501;?\x1b\\"), [{ kind: "programStatusQuery" }]);
  assert.deepEqual(parseTerminalSignals("\x1b]7501;?\x07"), [{ kind: "programStatusQuery" }]);
  for (const payload of OPENCODE_TURN) assert.deepEqual(parseTerminalSignals(report(payload)), [record(payload)]);
  assert.deepEqual(parseTerminalSignals(report("state=blocked:kind=permission:id=ses_1:app=opencode")), [record("state=blocked:kind=permission:id=ses_1:app=opencode")]);
  // An echoed or printed reply is neither a query nor a record.
  for (const payload of [
    "?:states=idle",
    "?state=idle",
    " ?",
    "anything at all",
    "app=opencode",
    "state=busy",
    "state= idle",
    " state=idle",
    "state=clear:id=",
    "",
  ])
    assert.deepEqual(parseTerminalSignals(report(payload)), [], JSON.stringify(payload));
  assert.deepEqual(parseTerminalSignals("\x1b]75010;state=idle\x1b\\"), []);
});

test("a record over 4096 UTF-8 bytes is dropped, not truncated", () => {
  assert.equal(PROGRAM_STATUS_PAYLOAD_MAX_BYTES, 4096);
  const fits = `state=working:title=${"a".repeat(4096 - 20)}`;
  assert.equal(new TextEncoder().encode(fits).byteLength, 4096);
  assert.deepEqual(parseTerminalSignals(report(fits)), [record(fits)]);
  assert.deepEqual(parseTerminalSignals(report(`${fits}a`)), []);
  // Measured in bytes, not characters: 2049 two-byte characters is 4098 bytes.
  const wide = `state=idle:title=x${"é".repeat(2039)}`;
  assert.equal(wide.length, 2057);
  assert.equal(new TextEncoder().encode(wide).byteLength, 4096);
  assert.deepEqual(parseTerminalSignals(report(wide)), [record(wide)]);
  assert.deepEqual(parseTerminalSignals(report(`${wide}é`)), []);
  assert.deepEqual(parseTerminalSignals(report(`state=idle:${"x".repeat(5000)}`)), []);
});

test("an OSC 7501 record split across PTY chunks is reassembled", () => {
  const parser = createTerminalSignalParser();
  assert.deepEqual(parser.push("\x1b]7501;state=wor"), []);
  assert.deepEqual(parser.push("king:app=opencode\x1b"), []);
  assert.deepEqual(parser.push("\\"), [record("state=working:app=opencode")]);
});

test("the reducer ignores queries and unnamed working reports", () => {
  const reducer = createTerminalActivityReducer({ now: () => 0 });
  reducer.applySignal("s", { kind: "userInput" }, { projectId: "p", now: 1 });
  const before = reducer.snapshot();
  assert.equal(reducer.applySignal("s", record("state=working"), { projectId: "p", now: 9_000 }), undefined);
  assert.equal(reducer.applySignal("s", { kind: "programStatusQuery" }, { projectId: "p", now: 9_001 }), undefined);
  assert.deepEqual(reducer.snapshot(), before);
});

/** Feed the same evidence to two services, one also seeing program status. */
function twinServices() {
  let now = 1_000;
  const make = () => {
    const service = new TerminalActivityService({ serverId: "server-a", now: () => now });
    const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
    service.register(identity);
    return { service, identity };
  };
  return { plain: make(), reported: make(), advance: (ms) => { now += ms; } };
}

const comparable = (snapshot) => {
  const { updatedAt, ...rest } = snapshot;
  return rest;
};

test("reports from a different app leave activity alone", () => {
  const { plain, reported, advance } = twinServices();
  const both = (apply) => { apply(plain); apply(reported); };
  const foreground = (busy) => ({ kind: "foreground", busy, processName: busy ? "build" : "zsh" });

  both(({ service, identity }) => service.ingestSignal(identity, { kind: "userInput" }));
  advance(5_000);
  both(({ service, identity }) => service.ingestSignal(identity, foreground(true)));
  advance(5_000);
  // Another app reports idle and working while the build holds the foreground.
  for (const payload of ["state=idle:app=opencode", ...OPENCODE_TURN, "state=blocked:kind=permission:app=opencode"]) {
    reported.service.ingestPtyOutput(reported.identity, report(payload));
    plain.service.ingestPtyOutput(plain.identity, "");
    assert.deepEqual(comparable(reported.service.get(reported.identity)), comparable(plain.service.get(plain.identity)), payload);
    advance(5_000);
  }
  const snapshot = reported.service.get(reported.identity);
  assert.equal(snapshot.status, "working", "the foreground program still reads as running");
  assert.equal(snapshot.attention, false, "blocked raises nothing");
  assert.notEqual(snapshot.source, "structured:program-status");
});

// @covers terminal-activity-signals: OSC 7501 program status capability reply
test("a fresh Codex prompt stays idle through redraws, then yields to the bound journal", () => {
  const { reported: { service, identity }, advance } = twinServices();
  const idle = report("state=idle:app=codex");
  const working = report("state=working:app=codex");
  service.ingestSignal(identity, { kind: "userInput" });
  service.ingestPtyOutput(identity, idle);
  service.ingestSignal(identity, { kind: "foreground", busy: true, processName: "/bin/codex" });
  advance(60_000);
  service.tick();
  service.ingestPtyOutput(identity, "prompt redraw" + report("state=working:app=codex:id=child"));
  assert.equal(service.get(identity).status, "idle");
  assert.equal(service.get(identity).acknowledged, true);
  assert.equal(service.get(identity).authority, "structured");
  service.ingestPtyOutput(identity, working);
  assert.equal(service.get(identity).status, "working");
  service.ingestPtyOutput(identity, idle);
  assert.equal(service.get(identity).status, "idle");
  service.ingestProvider(identity, { provider: "fixture", state: "working", sequence: 1 });
  service.ingestPtyOutput(identity, idle);
  assert.equal(service.get(identity).status, "working");
  assert.equal(service.get(identity).authority, "provider");
  service.ingestProvider(identity, { provider: "fixture", state: "idle", sequence: 2 });
  service.ingestPtyOutput(identity, working);
  assert.equal(service.get(identity).status, "idle");
  service.shutdown();
});

test("only live root records apply, until clear, a new command or a foreground change", () => {
  const { reported: { service, identity } } = twinServices();
  const idle = report("state=idle:app=tool");
  const foreground = (processName) => service.ingestSignal(identity, { kind: "foreground", busy: true, processName });
  const status = () => service.get(identity).status;
  foreground("tool");
  service.ingestPtyOutput(identity, idle, { retained: true });
  assert.equal(status(), "working");
  service.ingestPtyOutput(identity, idle);
  assert.equal(status(), "idle");
  service.ingestPtyOutput(identity, report("state=clear"));
  assert.equal(status(), "working");
  service.ingestPtyOutput(identity, idle);
  foreground("build");
  foreground("tool");
  assert.equal(status(), "working");
  service.ingestPtyOutput(identity, idle);
  service.ingestSignal(identity, { kind: "command", phase: "executing" });
  assert.equal(status(), "working");
  service.ingestPtyOutput(identity, idle);
  assert.equal(status(), "idle");
  service.ingestSignal(identity, { kind: "progress", state: 3 });
  assert.equal(status(), "working");
  service.shutdown();
});

// @covers terminal-activity-signals: OSC 7501 program status capability reply
test("the activity service answers the query once, forwards records and ignores child records for activity", () => {
  const service = new TerminalActivityService({ serverId: "server-a", now: () => 100 });
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
  service.register(identity);
  const replies = [];
  const records = [];
  service.setTerminalQueryReplyListener((who, bytes) => replies.push({ who, text: decode(bytes) }));
  service.setProgramStatusRecordListener((who, payload) => records.push({ who, payload }));
  const events = service.ingestPtyOutput(identity, "\x1b]7501;?\x1b\\");
  assert.deepEqual(replies, [{ who: identity, text: REPLY }]);
  assert.deepEqual(records, [], "the query is not a record");
  assert.equal(decode(PROGRAM_STATUS_QUERY_REPLY), REPLY);
  assert.ok(events.every((event) => event.snapshot.source !== "structured:program-status"));
  assert.equal(service.get(identity).claimed, false, "a query is not a claim");

  service.ingestPtyOutput(identity, `text${report("?:states=idle")}${report("state=working:id=ses_1")}title\x1b]0;x\x07`);
  assert.equal(replies.length, 1, "an echoed reply is not answered");
  assert.deepEqual(records.map(({ payload }) => payload), ["state=working:id=ses_1"]);
  assert.equal(service.get(identity).claimed, false);

  service.setProgramStatusRecordListener(() => { throw new Error("listener failed"); });
  assert.doesNotThrow(() => service.ingestPtyOutput(identity, report("state=idle")));
});

// @covers terminal-activity-signals: OSC 7501 program status capability reply
test("answering the query leaves an unread, attention-raising terminal as it was", () => {
  let now = 1_000;
  const service = new TerminalActivityService({ serverId: "server-a", now: () => now });
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
  service.register(identity);
  service.ingestSignal(identity, { kind: "userInput" });
  now += 5_000;
  service.ingestSignal(identity, { kind: "bell" });
  now += 5_000;
  const before = service.get(identity);
  assert.equal(before.acknowledged, false);
  assert.equal(before.attention, true);
  const replies = [];
  service.setTerminalQueryReplyListener((_who, bytes) => replies.push(decode(bytes)));
  service.ingestPtyOutput(identity, "\x1b]7501;?\x1b\\");
  assert.deepEqual(replies, [REPLY]);
  const after = service.get(identity);
  assert.equal(after.acknowledged, false, "still unread");
  assert.equal(after.attention, true, "attention unchanged");
});

test("a provider-authoritative terminal still has its query answered", () => {
  const service = new TerminalActivityService({ serverId: "server-a", now: () => 100 });
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
  service.register(identity);
  service.ingestProvider(identity, { provider: "fixture", state: "working", sequence: 1, agentId: "root" });
  assert.equal(service.get(identity).authority, "provider");
  const replies = [];
  service.setTerminalQueryReplyListener((_who, bytes) => replies.push(decode(bytes)));
  service.ingestPtyOutput(identity, "\x1b]7501;?\x07");
  assert.deepEqual(replies, [REPLY]);
});

test("output a holder retained is neither answered nor forwarded", () => {
  const service = new TerminalActivityService({ serverId: "server-a", now: () => 100 });
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: "session-a" };
  service.register(identity);
  const replies = [];
  const records = [];
  service.setTerminalQueryReplyListener(() => replies.push("reply"));
  service.setProgramStatusRecordListener((_who, payload) => records.push(payload));
  service.ingestPtyOutput(identity, `\x1b]7501;?\x1b\\${report("state=working:id=ses_1")}`, { retained: true });
  assert.deepEqual([replies, records], [[], []]);
  service.ingestPtyOutput(identity, `\x1b]7501;?\x1b\\${report("state=working:id=ses_1")}`);
  assert.deepEqual([replies, records], [["reply"], ["state=working:id=ses_1"]]);
});

test("the relay ignores an empty id and an echoed reply after a valid root", () => {
  const relay = new TerminalProgramStatusRelay();
  relay.record("t", "state=idle:app=opencode", 9);
  relay.record("t", "state=working:id=ses_1");
  const live = [];
  relay.subscribe((delivery) => live.push(delivery.payload));
  live.length = 0;
  relay.record("t", "state=clear:id=");
  relay.record("t", "?:states=idle,working,done,blocked,error:kinds=permission,question,auth");
  relay.record("t", "app=opencode");
  assert.deepEqual(live, [], "none of them is delivered");
  const late = [];
  relay.subscribe((delivery) => late.push(delivery.payload));
  assert.deepEqual(late, ["state=idle:app=opencode", "state=working:id=ses_1"]);
  // Keys and values are read as written, as the library reads them.
  relay.record("t", "state=working: id=ses_2");
  assert.equal(late.at(-1), "state=working: id=ses_2");
  const root = [];
  relay.subscribe((delivery) => root.push(delivery.payload));
  assert.equal(root[0], "state=working: id=ses_2", "an untrimmed ` id` is not an id: this is the root");
});

test("the relay replays a terminal's latest root, then its children, to a late subscriber", () => {
  const relay = new TerminalProgramStatusRelay();
  relay.record("t-1", "state=idle:app=opencode", 501);
  relay.record("t-1", "state=working:id=ses_1:app=opencode");
  relay.record("t-1", "state=working:app=opencode");
  relay.record("t-2", "state=working:id=ses_2");
  const seen = [];
  relay.subscribe((delivery) => seen.push(delivery));
  assert.deepEqual(seen, [
    { terminal: "t-1", shellPid: 501, payload: "state=working:app=opencode" },
    { terminal: "t-1", shellPid: 501, payload: "state=working:id=ses_1:app=opencode" },
    { terminal: "t-2", payload: "state=working:id=ses_2" },
  ]);
  relay.record("t-2", "state=blocked:id=ses_2", 777);
  assert.deepEqual(seen.at(-1), { terminal: "t-2", shellPid: 777, payload: "state=blocked:id=ses_2" });
});

test("the relay keeps a cleared child, and a root clear drops every child", () => {
  const relay = new TerminalProgramStatusRelay();
  relay.record("t", "state=working:id=ses_1");
  relay.record("t", "state=clear:id=ses_1");
  const idle = [];
  const stop = relay.subscribe((delivery) => idle.push(delivery.payload));
  stop();
  assert.deepEqual(idle, ["state=clear:id=ses_1"]);

  relay.record("t", "state=working:id=ses_2");
  relay.record("t", "state=clear");
  const exited = [];
  relay.subscribe((delivery) => exited.push(delivery.payload));
  assert.deepEqual(exited, ["state=clear"]);
});

test("the relay keeps the 64 most recently updated child ids", () => {
  assert.equal(PROGRAM_STATUS_CHILD_IDS_PER_TERMINAL, 64);
  const relay = new TerminalProgramStatusRelay();
  for (let index = 0; index < 100; index += 1) relay.record("t", `state=working:id=ses_${index}`);
  // An early id updated again is recent again.
  relay.record("t", "state=blocked:id=ses_0");
  const seen = [];
  relay.subscribe((delivery) => seen.push(delivery.payload));
  assert.equal(seen.length, 64);
  assert.equal(seen[0], "state=working:id=ses_37");
  assert.equal(seen.at(-2), "state=working:id=ses_99");
  assert.equal(seen.at(-1), "state=blocked:id=ses_0");
});

test("the relay closes a terminal once, discards it, and stops delivering on unsubscribe", () => {
  const relay = new TerminalProgramStatusRelay();
  const seen = [];
  const unsubscribe = relay.subscribe((delivery) => seen.push(delivery));
  relay.subscribe(() => { throw new Error("one subscriber fails"); });
  relay.record("t", "state=working:id=ses_1", 42);
  relay.close("t");
  relay.close("t");
  relay.close("never-reported");
  assert.deepEqual(seen, [
    { terminal: "t", shellPid: 42, payload: "state=working:id=ses_1" },
    { terminal: "t", closed: true },
  ]);
  const late = [];
  relay.subscribe((delivery) => late.push(delivery));
  assert.deepEqual(late, [], "an ended terminal has no replay");
  unsubscribe();
  relay.record("u", "state=idle");
  assert.equal(seen.length, 2);
  assert.equal(late.length, 1);
});

function fakePty() {
  const processes = [];
  return {
    processes,
    spawn() {
      const dataListeners = new Set();
      const exitListeners = new Set();
      const process = {
        pid: 9100 + processes.length,
        writes: [],
        write(bytes) { this.writes.push(decode(bytes)); },
        resize() {}, kill() {},
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener); },
        onExit(listener) { exitListeners.add(listener); return () => exitListeners.delete(listener); },
        emitData(text) { for (const listener of dataListeners) listener(new TextEncoder().encode(text)); },
        emitExit() { for (const listener of exitListeners) listener({ exitCode: 0, signal: null }); },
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

test("a composed server answers OpenCode's query and forwards its records, replay and close", async (t) => {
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
  const relay = composition.terminalProgramStatus;
  assert.ok(relay instanceof TerminalProgramStatusRelay);
  await composition.terminal.createSession({ projectId: "project-a", sessionId: "session-a", cols: 80, rows: 24 });
  const identity = { serverId: "program-status", projectId: "project-a", sessionId: "session-a" };
  const process = pty.processes[0];
  const inputs = [];
  composition.terminal.onInput((who) => inputs.push(who));
  const early = [];
  relay.subscribe((delivery) => early.push(delivery));

  process.emitData("\x1b[?1049h\x1b]7501;?\x1b\\\x1b[c");
  await composition.terminal.settlePresentation(identity);
  assert.deepEqual(process.writes, [REPLY, "\x1b[?1;2c"]);
  assert.deepEqual(inputs, []);
  assert.deepEqual(early, [], "the query is not forwarded");

  process.emitData(`plain output\x1b]9;4;1;50\x07\x1b]2;title\x07`);
  for (const payload of OPENCODE_TURN.slice(0, 3)) process.emitData(report(payload));
  assert.deepEqual(early, OPENCODE_TURN.slice(0, 3).map((payload) => ({ terminal: "session-a", shellPid: 9100, payload })));
  assert.notEqual(activity.get(identity).source, "structured:program-status");

  // A source that starts after OpenCode reported sees the current state, then live.
  const late = [];
  relay.subscribe((delivery) => late.push(delivery));
  assert.deepEqual(late.map(({ payload }) => payload), [OPENCODE_TURN[1], OPENCODE_TURN[2]]);
  for (const payload of OPENCODE_TURN.slice(3)) process.emitData(report(payload));
  assert.deepEqual(late.slice(2).map(({ payload }) => payload), OPENCODE_TURN.slice(3));

  process.emitExit();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(early.at(-1), { terminal: "session-a", closed: true });
  assert.deepEqual(late.at(-1), { terminal: "session-a", closed: true });
  assert.equal(late.filter((delivery) => delivery.closed).length, 1);
  const after = [];
  relay.subscribe((delivery) => after.push(delivery));
  assert.deepEqual(after, [], "an ended terminal's replay is discarded");
});

test("a server adopting a held session does not answer a query from its retained output", async (t) => {
  const pty = fakePty();
  const activity = new TerminalActivityService({ serverId: "adopting" });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "adopting",
    serverVersion: "1.0.0",
    capabilities: ["desktop"],
    ptyFactory: pty,
    activity,
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
  });
  t.after(() => composition.shutdown());
  const delivered = [];
  composition.terminalProgramStatus.subscribe((delivery) => delivered.push(delivery));
  // A held process hands over what it retained as soon as a listener attaches.
  const retained = `\x1b]7501;?\x1b\\${report("state=working:id=ses_old:app=opencode")}`;
  const dataListeners = new Set();
  const held = {
    pid: 4321,
    writes: [],
    write(bytes) { this.writes.push(decode(bytes)); },
    resize() {}, kill() {},
    onData(listener) {
      dataListeners.add(listener);
      listener(new TextEncoder().encode(retained));
      return () => dataListeners.delete(listener);
    },
    onExit() { return () => {}; },
    emitData(text) { for (const listener of dataListeners) listener(new TextEncoder().encode(text)); },
  };
  const outputs = [];
  composition.terminal.onEvent((event) => { if (event.type === "output") outputs.push(event.retained === true); });
  composition.terminal.adoptSession({
    identity: { serverId: "adopting", projectId: "project-a", sessionId: "held-a" },
    cwd: "/tmp",
    createdAt: 1,
    cols: 80,
    rows: 24,
    process: held,
    outputPosition: 0,
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(held.writes, [], "the retained query was answered long ago");
  assert.deepEqual(delivered, [], "retained records are not forwarded");
  assert.deepEqual(outputs, [true]);

  held.emitData(`\x1b]7501;?\x1b\\${report("state=working:id=ses_new:app=opencode")}`);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(held.writes, [REPLY]);
  assert.deepEqual(delivered, [{ terminal: "held-a", shellPid: 4321, payload: "state=working:id=ses_new:app=opencode" }]);
  assert.deepEqual(outputs, [true, false]);
});
