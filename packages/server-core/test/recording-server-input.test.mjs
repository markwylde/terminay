import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TerminayClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  RecordingService,
  ServerSettingsRepository,
  ServerRecordingAdapter,
  WorkspaceStore,
  createInitialWorkspace,
  createServerCoreComposition,
} from "../dist/index.js";

/**
 * Input reaches a server-hosted PTY only through the composition's input
 * boundary, so that boundary is the one place recording sees input. A
 * recording that captures input gets an `i` event for input written over the
 * terminal protocol, and one that does not gets none. Whether a recording
 * captures input follows the server's `recording.captureInput` setting.
 */

const SERVER = "recording-input-server";
const encoder = new TextEncoder();

function createPtyFactory({ respond } = {}) {
  const ptys = [];
  return {
    ptys,
    spawn() {
      const pty = {
        pid: 45_000 + ptys.length,
        writes: [],
        dataListeners: new Set(),
        write(data) {
          pty.writes.push(data);
          // A program can answer before the write resolves, as `sudo` does.
          const reply = respond?.(new TextDecoder().decode(data));
          if (reply !== undefined) pty.emit(reply);
        },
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

async function serverSettings(captureInput, { load = true } = {}) {
  let persisted;
  const settings = new ServerSettingsRepository({
    async load() { return persisted; },
    async commit(value) { persisted = value; },
  });
  if (!load) return settings;
  await settings.load();
  if (captureInput !== undefined) await settings.set("recording.captureInput", captureInput);
  return settings;
}

/**
 * Starts a recording, then sends each item of `steps` in order: a string is
 * typed over the terminal protocol and echoed back by the PTY, a function is
 * called with the settings repository. Returns the recorded events.
 */
async function recordInput({ captureInput, settings, steps = ["echo hi\r"], respond, echo = true, startOptions = {} }) {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-input-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/project-a", name: "project-a" } }).ok, true);
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: SERVER, ...(captureInput === undefined ? {} : { captureInput }) });
  const ptyFactory = createPtyFactory({ respond });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: ["workspace", "terminal", "recordings"],
    ptyFactory,
    workspace,
    recordings: new ServerRecordingAdapter(service, { serverId: SERVER }),
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "admin" }),
    ...(settings === undefined ? {} : { settings }),
  });
  const pair = createInMemoryTransportPair();
  const serverTask = composition.core.accept(pair.server).start();
  const client = new TerminayClient({ transport: pair.client, clientId: "typist", capabilities: ["workspace.v1", "terminal"] });
  try {
    await pair.open();
    await client.connect();
    const created = await client.command("terminal.create", { projectId: "project-a", cwd: "/repo/project-a", cols: 80, rows: 24 }, { commandId: "create" });
    const sessionId = created.result.sessionId;
    const identity = { serverId: SERVER, projectId: "project-a", sessionId };
    const attached = await client.command("terminal.attach", { identity, clientId: "typist", fromPosition: 0 }, { commandId: "attach" });

    const state = service.start(sessionId, { projectId: "project-a", ...startOptions });
    const typed = [];
    for (const [index, step] of steps.entries()) {
      if (typeof step === "function") { await step(settings, { composition, identity }); continue; }
      await client.command("terminal.input", { identity, attachmentId: attached.result.attachmentId, clientId: "typist", dataBase64: Buffer.from(step).toString("base64") }, { commandId: `type-${index}` });
      typed.push(step);
      if (echo) ptyFactory.ptys[0].emit(`ok${index}\r\n`);
    }
    // The PTY received every typed input, so each passed the server input
    // boundary. Anything else written is the server's own (a query reply).
    const written = ptyFactory.ptys[0].writes.map((bytes) => new TextDecoder().decode(bytes));
    assert.deepEqual(written.filter((text) => typed.includes(text)), typed);
    if (typed.length === 0) assert.ok(written.length > 0, "the server wrote to the PTY");
    service.stop(sessionId);

    const chunk = service.readRecordingChunk({ recordingId: state.recordingId, maxBytes: 64 * 1024 });
    const [, ...events] = chunk.content.split("\n").filter(Boolean).map((line) => JSON.parse(line));
    return events.map((event) => [event[1], event[2]]);
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown?.().catch?.(() => undefined);
    await rm(home, { recursive: true, force: true });
  }
}

// @covers recording: Input recording consent
// @covers recording: Capture lifecycle boundaries
test("protocol input to a server terminal is recorded as an i event when the recording captures input", async () => {
  assert.deepEqual(await recordInput({ captureInput: true }), [["i", "echo hi\r"], ["o", "ok0\r\n"]]);
});

// @covers recording: Input recording consent
test("protocol input to a server terminal is not recorded when the recording does not capture input", async () => {
  assert.deepEqual(await recordInput({ captureInput: false }), [["o", "ok0\r\n"]]);
});

// @covers recording: Input recording consent
test("the server's recording.captureInput setting decides whether input is recorded", async () => {
  assert.deepEqual(await recordInput({ settings: await serverSettings(true) }), [["i", "echo hi\r"], ["o", "ok0\r\n"]]);
  assert.deepEqual(await recordInput({ settings: await serverSettings(false) }), [["o", "ok0\r\n"]]);
  assert.deepEqual(await recordInput({ settings: await serverSettings(undefined) }), [["o", "ok0\r\n"]]);
});

// @covers recording: Input recording consent
test("turning recording.captureInput off mid-recording omits later input and keeps earlier input", async () => {
  const events = await recordInput({
    settings: await serverSettings(true),
    steps: ["first\r", (settings) => settings.set("recording.captureInput", false), "second\r"],
  });
  assert.deepEqual(events, [["i", "first\r"], ["o", "ok0\r\n"], ["o", "ok2\r\n"]]);
});

// @covers recording: Input recording consent
test("input is not recorded while the server's settings have not loaded", async () => {
  assert.deepEqual(await recordInput({ settings: await serverSettings(undefined, { load: false }) }), [["o", "ok0\r\n"]]);
});

// @covers recording: Input recording consent
test("a password typed at a prompt the command itself raised is not recorded", async () => {
  const events = await recordInput({
    captureInput: true,
    echo: false,
    respond: (typed) => (typed === "sudo ls\r" ? "[sudo] password for me: " : undefined),
    steps: ["sudo ls\r", "hunter2\r"],
  });
  assert.deepEqual(events, [["i", "sudo ls\r"], ["o", "[sudo] password for me: "], ["i", "\r"]]);
});

// @covers recording: Input recording consent
test("a recording cannot ask for more input capture than the server setting allows", async () => {
  assert.deepEqual(await recordInput({ settings: await serverSettings(false), startOptions: { captureInput: true } }), [["o", "ok0\r\n"]]);
  assert.deepEqual(await recordInput({ settings: await serverSettings(true), startOptions: { captureInput: false } }), [["o", "ok0\r\n"]]);
});

// @covers recording: Input recording consent
test("turning recording.captureInput on mid-recording, or settings loading, records only later input", async () => {
  const toggled = await recordInput({
    settings: await serverSettings(false),
    steps: ["first\r", (settings) => settings.set("recording.captureInput", true), "second\r"],
  });
  assert.deepEqual(toggled, [["o", "ok0\r\n"], ["i", "second\r"], ["o", "ok2\r\n"]]);
  const loaded = await recordInput({
    settings: await serverSettings(undefined, { load: false }),
    steps: ["first\r", async (settings) => { await settings.load(); await settings.set("recording.captureInput", true); }, "second\r"],
  });
  assert.deepEqual(loaded, [["o", "ok0\r\n"], ["i", "second\r"], ["o", "ok2\r\n"]]);
});

// @covers recording: Input recording consent
test("the server's recording.sensitiveInputPolicy decides how a password is recorded", async () => {
  const sudo = (typed) => (typed === "sudo ls\r" ? "[sudo] password for me: " : undefined);
  const withPolicy = async (policy) => {
    const settings = await serverSettings(true);
    await settings.set("recording.sensitiveInputPolicy", policy);
    return recordInput({ settings, echo: false, respond: sudo, steps: ["sudo ls\r", "hunter2\r"] });
  };
  assert.deepEqual(await withPolicy("mask"), [["i", "sudo ls\r"], ["o", "[sudo] password for me: "], ["i", "*******\r"]]);
  assert.deepEqual(await withPolicy("drop"), [["i", "sudo ls\r"], ["o", "[sudo] password for me: "], ["i", "\r"]]);
  assert.deepEqual(await withPolicy("anything-else"), [["i", "sudo ls\r"], ["o", "[sudo] password for me: "], ["i", "\r"]]);
});

// @covers recording: Capture lifecycle boundaries
test("a terminal query reply the server writes is not recorded as input", async () => {
  const events = await recordInput({
    captureInput: true,
    steps: [async (_settings, { composition, identity }) => composition.terminal.answerTerminalQuery(identity, new TextEncoder().encode("\x1b]7501;ok\x1b\\"))],
  });
  assert.deepEqual(events, []);
});
