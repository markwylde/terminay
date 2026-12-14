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

function createPtyFactory() {
  const ptys = [];
  return {
    ptys,
    spawn() {
      const pty = {
        pid: 45_000 + ptys.length,
        writes: [],
        dataListeners: new Set(),
        write(data) { pty.writes.push(data); },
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
async function recordInput({ captureInput, settings, steps = ["echo hi\r"] }) {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-input-"));
  const workspace = new WorkspaceStore(createInitialWorkspace(SERVER));
  const viewId = workspace.state.viewOrder[0];
  assert.equal(workspace.apply({ commandId: "project", command: { type: "project.create", projectId: "project-a", viewId, root: "/repo/project-a", name: "project-a" } }).ok, true);
  const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: SERVER, ...(captureInput === undefined ? {} : { captureInput }) });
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

    const state = service.start(sessionId, { projectId: "project-a" });
    const typed = [];
    for (const [index, step] of steps.entries()) {
      if (typeof step === "function") { await step(settings); continue; }
      await client.command("terminal.input", { identity, attachmentId: attached.result.attachmentId, clientId: "typist", dataBase64: Buffer.from(step).toString("base64") }, { commandId: `type-${index}` });
      typed.push(step);
      ptyFactory.ptys[0].emit(`ok${index}\r\n`);
    }
    // The PTY received every input, so each passed the server input boundary.
    assert.deepEqual(ptyFactory.ptys[0].writes.map((bytes) => new TextDecoder().decode(bytes)), typed);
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
