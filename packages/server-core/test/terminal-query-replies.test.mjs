import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { TerminayClient, TerminayTerminalClient } from "@terminay/client-core";
import { decodeFrame, encodeFrame } from "@terminay/protocol";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import * as nodePty from "node-pty";
import {
  createNodePtyFactory,
  createServerCore,
  createTerminalOperationRegistry,
  OrderedEventJournal,
  TerminalPresentationCheckpointAuthority,
  TerminalPresentationLeaseAuthority,
  TerminalService,
} from "../dist/index.js";

const { Terminal } = createRequire(import.meta.url)("@xterm/headless");
const fixture = fileURLToPath(new URL("./fixtures/terminal-query.mjs", import.meta.url));

// @covers terminal-workspace: Non-interactive sources do not own presentation
test("a local PTY receives its cursor report before any tab attaches", { skip: process.platform === "win32", timeout: 10_000 }, async (t) => {
  const checkpoints = new TerminalPresentationCheckpointAuthority();
  const service = new TerminalService({
    serverId: "server-query",
    ptyFactory: createNodePtyFactory(nodePty),
    presentationCheckpoints: checkpoints,
  });
  t.after(() => service.shutdown());
  createTerminalOperationRegistry({ service, checkpoints, eventJournal: new OrderedEventJournal() });

  const session = await service.createSession({
    projectId: "project-query",
    shellPath: process.execPath,
    args: [fixture],
    cols: 80,
    rows: 24,
  });
  let output = "";
  await new Promise((resolve) => {
    service.subscribe(session.identity, {
      authorization: { ...session.identity, scope: "read", clientId: "fixture-reader" },
      onEvent(event) {
        if (event.type === "output") output += Buffer.from(event.bytes).toString("utf8");
        if (event.type === "exit") resolve();
      },
    });
  });

  const reported = output.match(/REPLY:([0-9a-f]*)\r?\n/u);
  assert.ok(reported, `fixture did not report its input: ${JSON.stringify(output)}`);
  assert.equal(Buffer.from(reported[1], "hex").toString(), "\x1b[2;3R", "PTY cursor report");
});

async function queryHarness(t, presentations) {
  const writes = [];
  const processes = [];
  const ptyFactory = {
    spawn() {
      let output;
      let exit;
      const process = {
        emit(data) { output(Buffer.from(data)); },
        write(data) { writes.push([process, Buffer.from(data).toString()]); },
        resize() {},
        kill() { exit?.({ exitCode: 0 }); },
        onData(listener) { output = listener; },
        onExit(listener) { exit = listener; },
      };
      processes.push(process);
      return process;
    },
  };
  const checkpoints = new TerminalPresentationCheckpointAuthority();
  const service = new TerminalService({ serverId: "server-query", ptyFactory, presentationCheckpoints: checkpoints });
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    await service.shutdown();
  });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({ service, checkpoints, eventJournal: journal, presentations });
  const server = createServerCore({
    serverId: service.serverId,
    serverVersion: "test",
    capabilities: ["terminal"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    eventJournal: journal,
    ...registry.operations,
    onConnectionClosed: (connectionId) => registry.closeConnection(connectionId),
  });
  async function connect(clientId, { binaryOutput = true } = {}) {
    const pair = createInMemoryTransportPair();
    if (!binaryOutput) {
      const send = pair.client.send.bind(pair.client);
      pair.client.send = (frame, options) => {
        const { envelope, body } = decodeFrame(frame);
        if (envelope.type === "client_hello") {
          frame = encodeFrame({
            ...envelope,
            capabilities: envelope.capabilities.filter((item) => item !== "terminal.binary-output"),
          }, body);
        }
        return send(frame, options);
      };
    }
    const connection = server.accept(pair.server);
    void connection.start().catch(() => {});
    const client = new TerminayClient({ transport: pair.client, clientId });
    clients.push(client);
    await pair.open();
    await client.connect();
    return new TerminayTerminalClient(client);
  }
  async function createSession(projectId = "project-query") {
    const session = await service.createSession({ projectId, cols: 80, rows: 24 });
    return { session, pty: processes.at(-1) };
  }
  return { connect, createSession, service, writes };
}

function nextOutput(attachment) {
  return new Promise((resolve) => {
    const off = attachment.onEvent((event) => {
      if (event.type === "output") {
        off();
        resolve(event);
      }
    });
  });
}

function render(terminal, bytes) {
  return new Promise((resolve) => terminal.write(bytes, resolve));
}

// @covers terminal-workspace: Non-interactive sources do not own presentation
test("headless replies use the query's cursor and colors, and only write to its own PTY", async (t) => {
  const h = await queryHarness(t);
  const first = await h.createSession();
  const second = await h.createSession("project-other");
  const input = [];
  h.service.onInputWrite((identity) => input.push(identity));
  h.service.onInput((identity) => input.push(identity));

  first.pty.emit("\x1b[2;3H\x1b[");
  first.pty.emit("6n\x1b[8;9H\x1b[c\x1b]11;#123456\x07\x1b]11;?");
  first.pty.emit("\x1b\\\x1b]4;16;?\x07\x1b]52;c;?\x07\x1b]7501;?\x07");
  second.pty.emit("\x1b[4;5H\x1b[6n");
  await Promise.all([
    h.service.settlePresentation(first.session.identity),
    h.service.settlePresentation(second.session.identity),
  ]);

  assert.deepEqual(h.writes.filter(([pty]) => pty === first.pty).map(([, data]) => data), [
    "\x1b[2;3R",
    "\x1b[?1;2c",
    "\x1b]11;rgb:1212/3434/5656\x1b\\",
    "\x1b]4;16;rgb:0000/0000/0000\x1b\\",
  ]);
  assert.deepEqual(h.writes.filter(([pty]) => pty === second.pty).map(([, data]) => data), ["\x1b[4;5R"]);
  assert.deepEqual(input, [], "automatic replies are not recording or activity input");
});

// @covers terminal-workspace: Non-interactive sources do not own presentation
test("a split query can finish live after checkpoint hydration and only the controller may reply", { timeout: 10_000 }, async (t) => {
  const h = await queryHarness(t);
  const { session, pty } = await h.createSession();
  const controller = await h.connect("controller");
  const observer = await h.connect("observer");
  pty.emit("\x1b[2;3H\x1b[");
  const live = await controller.attach({ ...session.identity, clientId: "controller", freshPresentation: true });
  const mirror = await observer.attach({ ...session.identity, clientId: "observer", freshPresentation: true });
  assert.equal(live.presentation.role, "controller");
  assert.equal(mirror.presentation.role, "read_only");

  assert.ok(live.initialEvents.some((event) => event.type === "output"), "checkpoint carried the incomplete query prefix");
  const emulator = new Terminal();
  t.after(() => emulator.dispose());
  const responses = [];
  emulator.onData((data) => responses.push(data));
  for (const event of live.initialEvents) {
    if (event.type === "checkpoint") await render(emulator, event.bytes);
    if (event.type === "output") {
      assert.equal(event.allowQueryReply, false);
      await render(emulator, event.bytes);
    }
  }
  assert.deepEqual(responses, [], "hydration preserved the incomplete escape");
  const delivered = Promise.all([nextOutput(live), nextOutput(mirror)]);
  pty.emit("6n");
  const [controllerOutput, observerOutput] = await delivered;
  assert.equal(controllerOutput.allowQueryReply, true);
  assert.equal(observerOutput.allowQueryReply, false);
  await render(emulator, controllerOutput.bytes);
  assert.deepEqual(responses, ["\x1b[2;3R"]);
  await live.write(responses[0]);
  await h.service.settlePresentation(session.identity);
  assert.deepEqual(h.writes, [[pty, "\x1b[2;3R"]]);

  await live.detach();
  const serverOwned = nextOutput(mirror);
  pty.emit("\x1b[8;9H\x1b[6n");
  assert.equal((await serverOwned).allowQueryReply, false);
  await mirror.changePresentation("acquire");
  const next = nextOutput(mirror);
  pty.emit("\x1b[6n");
  assert.equal((await next).allowQueryReply, true);
  await h.service.settlePresentation(session.identity);
  assert.deepEqual(h.writes, [[pty, "\x1b[2;3R"], [pty, "\x1b[8;9R"]]);

  const replay = await controller.resume({ ...session.identity, clientId: "controller", fromPosition: 0 });
  const replayed = replay.initialEvents.filter((event) => event.type === "output");
  assert.ok(replayed.length > 0);
  assert.ok(replayed.every((event) => event.allowQueryReply === false));
});

test("adopted terminal history cannot answer a previously emitted query", async (t) => {
  const h = await queryHarness(t);
  const identity = { serverId: h.service.serverId, projectId: "project-query", sessionId: "adopted" };
  const process = {
    write(data) { h.writes.push(data); },
    resize() {},
    kill() {},
    onData(listener) { listener(Buffer.from("\x1b[6n")); },
    onExit() {},
  };
  h.service.adoptSession({ identity, process, cwd: "/tmp", cols: 80, rows: 24, createdAt: 1, outputPosition: 0 });
  await h.service.settlePresentation(identity);
  assert.deepEqual(h.writes, []);
});

test("adjacent JSON output with different reply owners stays in separate frames", { timeout: 10_000 }, async (t) => {
  const presentations = new TerminalPresentationLeaseAuthority();
  const h = await queryHarness(t, presentations);
  const { session, pty } = await h.createSession();
  const clientId = "controller";
  const client = await h.connect(clientId, { binaryOutput: false });
  const attachment = await client.attach({ ...session.identity, clientId, fromPosition: 0 });
  const received = [];
  const frames = new Promise((resolve) => {
    attachment.onEvent((event) => {
      if (event.type === "output") {
        received.push([Buffer.from(event.bytes).toString(), event.allowQueryReply]);
        if (received.length === 2) resolve(received);
      }
    });
  });

  pty.emit("\x1b[5n");
  presentations.releaseAttachment({ ...session.identity, clientId, attachmentId: attachment.attachmentId });
  pty.emit("\x1b[6n");
  assert.deepEqual(await frames, [["\x1b[5n", true], ["\x1b[6n", false]]);
  await h.service.settlePresentation(session.identity);
  assert.deepEqual(h.writes, [[pty, "\x1b[1;1R"]]);
});
