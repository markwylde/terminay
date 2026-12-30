import test from "node:test";
import assert from "node:assert/strict";
import { TerminayClient, TerminayClientFacade, TerminayTerminalClient } from "@terminay/client-core";
import { decodeFrame } from "@terminay/protocol";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  createOperationDispatcher,
  createTerminalOperationRegistry,
  OrderedEventJournal,
  createServerCore,
  ServerRuntime,
  TerminalInputSourceAdapter,
  TerminalPresentationLeaseAuthority,
  TerminalService,
} from "../dist/index.js";

function createPtyFactory() {
  const processes = [];
  return {
    processes,
    spawn(options) {
      const dataListeners = new Set();
      const exitListeners = new Set();
      const process = {
        pid: 9000 + processes.length,
        options,
        writes: [],
        resizes: [],
        write(bytes) { this.writes.push(new Uint8Array(bytes)); },
        resize(dimensions) { this.resizes.push({ ...dimensions }); },
        kill() {},
        onData(listener) { dataListeners.add(listener); return () => dataListeners.delete(listener); },
        onExit(listener) { exitListeners.add(listener); return () => exitListeners.delete(listener); },
        emitData(value) { const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value; for (const listener of dataListeners) listener(bytes); },
        emitExit(value = {}) { for (const listener of exitListeners) listener(value); },
      };
      processes.push(process);
      return process;
    },
  };
}

function request(operation, payload, commandId, authScope = "write", clientId = "client-a") {
  return {
    envelope: { type: "command", commandId, correlationId: `${commandId}-correlation`, operation, payload },
    body: new Uint8Array(),
    context: { connectionId: `connection-${clientId}`, clientId, authScope, signal: new AbortController().signal },
  };
}

/** Settles with the next event the journal publishes that matches. */
function nextPublished(journal, predicate) {
  return new Promise((resolve) => {
    const unsubscribe = journal.subscribe((event) => {
      if (!predicate(event)) return;
      unsubscribe();
      resolve(event);
    });
  });
}

const isOutput = (event) => event.event === "terminal" && event.payload.type === "output";

test("terminal operation registry binds the client contract to one server-owned session", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-a", ptyFactory: pty, generateSessionId: () => "session-a" });
  const session = await service.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const liveEvents = [];
  const unsubscribe = journal.subscribe((event) => liveEvents.push(event));
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: "server-a", projectId: "project-a", sessionId: session.sessionId };

  const attached = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity, fromPosition: 0 }, "attach-1"));
  assert.equal(attached.ok, true);
  const attachment = attached.result;
  assert.equal(attachment.position, 0);
  assert.equal(attachment.presentation.role, "controller");

  const helloPublished = nextPublished(journal, isOutput);
  pty.processes[0].emitData("hello");
  await helloPublished;
  assert.equal(journal.revision, 1);
  const outputEvent = liveEvents.find((event) => event.payload.type === "output");
  assert.equal(outputEvent.payload.clientId, "client-a");
  assert.equal(journal.replay(0).events.some((event) => event.payload.type === "output"), false);

  const controlled = await dispatcher.command(request("terminal.presentation", { clientId: "client-a", identity, attachmentId: attachment.attachmentId, mode: "acquire" }, "presentation-1"));
  assert.equal(controlled.ok, true, JSON.stringify(controlled));
  assert.equal(controlled.result.role, "controller");
  assert.equal(controlled.result.revision, 2);
  const renewed = await dispatcher.command(request("terminal.presentation", { clientId: "client-a", identity, attachmentId: attachment.attachmentId, mode: "renew" }, "presentation-renew-1"));
  assert.equal(renewed.ok, true, JSON.stringify(renewed));
  assert.equal(renewed.result.role, "controller");
  assert.equal(renewed.result.holder.clientId, "client-a");
  assert.equal(renewed.result.holder.attachmentId, attachment.attachmentId);
  const input = await dispatcher.command(request("terminal.input", { clientId: "client-a", identity, attachmentId: attachment.attachmentId, dataBase64: "aGk=" }, "input-1"));
  assert.equal(input.ok, true);
  assert.deepEqual([...pty.processes[0].writes[0]], [104, 105]);
  for (const source of ["macro", "dictation", "mcp"]) {
    const forged = await dispatcher.command(request("terminal.input", { clientId: "client-a", identity, attachmentId: attachment.attachmentId, source, dataBase64: "eA==" }, `forged-${source}`));
    assert.equal(forged.ok, false);
    assert.equal(forged.error.details.reason, "source_boundary");
  }
  assert.equal(pty.processes[0].writes.length, 1, "server-authorized sources use their separate ordered adapter path");

  const resized = await dispatcher.command(request("terminal.resize", { clientId: "client-a", identity, attachmentId: attachment.attachmentId, cols: 100, rows: 30 }, "resize-1"));
  assert.equal(resized.ok, true);
  assert.deepEqual(pty.processes[0].resizes, [{ cols: 100, rows: 30 }]);

  const spoofed = await dispatcher.command(request("terminal.input", { clientId: "client-b", identity, attachmentId: attachment.attachmentId, dataBase64: "eA==" }, "spoof-1"));
  assert.equal(spoofed.ok, false);
  assert.equal(service.getSession(identity).status, "running");
  registry.closeConnection("connection-client-a");
  unsubscribe();
  assert.equal(service.getSession(identity).status, "running");
});

// @covers server-runtime-and-protocol: Bounded extension protocol operations
test("a project operation takes its project from the server-owned session, not the client's claim", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-a", ptyFactory: pty, generateSessionId: () => "session-owned" });
  const session = await service.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const forged = { serverId: "server-a", projectId: "project-b", sessionId: session.sessionId };
  for (const [operation, payload] of [
    ["terminal.attach", { clientId: "client-a", identity: forged, fromPosition: 0 }],
    ["terminal.input", { clientId: "client-a", identity: forged, attachmentId: "attachment-x", dataBase64: "eA==" }],
  ]) {
    const result = await dispatcher.command(request(operation, payload, `forged-${operation}`));
    assert.equal(result.ok, false, operation);
  }
  assert.equal(pty.processes[0].writes.length, 0);
  const genuine = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity: { ...forged, projectId: "project-a" }, fromPosition: 0 }, "genuine"));
  assert.equal(genuine.ok, true, JSON.stringify(genuine));
  registry.closeConnection("connection-client-a");
});

// @covers terminal-stream-congestion-and-recovery: Server continues consuming PTY output
test("congestion suppression stops publishing raw output without stopping the PTY", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({
    serverId: "server-suppression",
    ptyFactory: pty,
    generateSessionId: () => "session-suppression",
  });
  const session = await service.createSession({ projectId: "project-suppression", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({
    service,
    eventJournal: journal,
    allowUnresolvedTestSessions: true,
  });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = {
    serverId: service.serverId,
    projectId: session.projectId,
    sessionId: session.sessionId,
  };

  try {
    const attached = await dispatcher.command(request(
      "terminal.attach",
      { clientId: "client-a", identity, fromPosition: 0 },
      "attach-suppression",
    ));
    assert.equal(attached.ok, true, JSON.stringify(attached));
    const attachmentId = attached.result.attachmentId;

    // Raw output is published transiently, so the journal revision never moves
    // for it. Observe the published stream itself instead.
    const published = [];
    const unsubscribe = journal.subscribe((event) => {
      if (event.event === "terminal" && event.payload.type === "output") published.push(event.payload.nextPosition);
    });

    const firstPublished = nextPublished(journal, isOutput);
    pty.processes[0].emitData("published");
    await firstPublished;
    assert.equal(published.length, 1, "live output is published before suppression");

    registry.suppressOutput(attachmentId, "connection-client-a");
    pty.processes[0].emitData(new Uint8Array(64 * 1024));
    assert.equal(service.getSession(identity).outputPosition, 64 * 1024 + 9, "the server-owned PTY stream continues advancing");

    const input = await dispatcher.command(request(
      "terminal.input",
      { clientId: "client-a", identity, attachmentId, dataBase64: "b2s=" },
      "input-after-suppression",
    ));
    assert.equal(input.ok, true, JSON.stringify(input));
    assert.equal(new TextDecoder().decode(pty.processes[0].writes.at(-1)), "ok");

    // Suppression is bounded by the attachment, not by an acknowledgement. No
    // output is published while it holds, so this client can never produce an
    // acknowledgement that advances past the discarded range: an ack-gated
    // exit is an exit that never runs, and the terminal stays silent forever.
    const acknowledged = await dispatcher.command(request(
      "terminal.ack",
      { clientId: "client-a", identity, attachmentId, position: service.getSession(identity).outputPosition },
      "ack-after-suppression",
    ));
    assert.equal(acknowledged.ok, true, JSON.stringify(acknowledged));
    pty.processes[0].emitData("still-muted");

    // Replacing the attachment is what recovery actually does, and it is the
    // only thing that resumes the stream.
    const replacement = await dispatcher.command(request(
      "terminal.attach",
      { clientId: "client-a", identity, fromPosition: service.getSession(identity).outputPosition },
      "attach-replacement",
    ));
    assert.equal(replacement.ok, true, JSON.stringify(replacement));
    assert.equal(replacement.result.replacedAttachmentId, attachmentId,
      "the superseded attachment is named so its delivery lane can be retired");
    const resumedPublished = nextPublished(journal, isOutput);
    pty.processes[0].emitData("resumed");
    const resumed = await resumedPublished;
    assert.equal(resumed.payload.nextPosition, service.getSession(identity).outputPosition,
      "the replacement attachment streams live output again");
    // Output is published in order, so anything published while suppressed
    // would have come before this.
    assert.equal(published.length, 2,
      "suppressed output never reaches the shared event journal, and an acknowledgement cannot unmute it");
    unsubscribe();
  } finally {
    await service.shutdown();
  }
});

test("high terminal output stays live without evicting retained workspace events", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({
    serverId: "server-journal-isolation",
    ptyFactory: pty,
    generateSessionId: () => "session-journal-isolation",
  });
  const session = await service.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal({ maxEvents: 2 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: session.projectId, sessionId: session.sessionId };
  const attached = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity, fromPosition: 0 }, "attach-journal-isolation"));
  assert.equal(attached.ok, true, JSON.stringify(attached));
  journal.append("workspace", { marker: "first" });
  journal.append("workspace", { marker: "second" });
  const outputEvents = [];
  const unsubscribe = journal.subscribe((event) => {
    if (event.event === "terminal" && event.payload.type === "output") outputEvents.push(event);
  });

  const framePublished = nextPublished(journal, isOutput);
  for (let index = 0; index < 10_000; index += 1) pty.processes[0].emitData("x");

  await framePublished;
  unsubscribe();
  assert.equal(outputEvents.length, 1, "small PTY callbacks share one live frame");
  assert.equal(outputEvents[0].body.byteLength, 10_000);
  assert.equal(outputEvents[0].payload.position, 0);
  assert.equal(outputEvents[0].payload.nextPosition, 10_000);
  assert.equal(journal.revision, 3, "raw output does not advance the durable revision");
  assert.deepEqual(journal.replay(1).events.map((event) => event.payload.marker), ["first", "second"]);
  await service.shutdown();
});

// @covers terminal-workspace: Initial presentation ownership
test("a newly created terminal reserves initial presentation for its authenticated creator", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({
    serverId: "server-created-owner",
    ptyFactory: pty,
    generateSessionId: () => "session-created-owner",
  });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({
    service,
    eventJournal: journal,
    allowUnresolvedTestSessions: true,
  });
  const dispatcher = createOperationDispatcher(registry.operations);

  const created = await dispatcher.command(request(
    "terminal.create",
    { projectId: "project-created-owner" },
    "create-by-desktop",
    "write",
    "desktop",
  ));
  assert.equal(created.ok, true, JSON.stringify(created));
  const identity = {
    serverId: created.result.serverId,
    projectId: created.result.projectId,
    sessionId: created.result.sessionId,
  };

  const browser = await dispatcher.command(request(
    "terminal.attach",
    { clientId: "browser", identity, fromPosition: 0 },
    "browser-attaches-first",
    "write",
    "browser",
  ));
  assert.equal(browser.ok, true, JSON.stringify(browser));
  assert.equal(browser.result.presentation.role, "read_only");
  assert.equal(browser.result.presentation.holder, undefined);

  const desktop = await dispatcher.command(request(
    "terminal.attach",
    { clientId: "desktop", identity, fromPosition: 0 },
    "desktop-attaches-second",
    "write",
    "desktop",
  ));
  assert.equal(desktop.ok, true, JSON.stringify(desktop));
  assert.equal(desktop.result.presentation.role, "controller");
  assert.equal(desktop.result.presentation.holder.clientId, "desktop");
  const browserPresentation = journal.replay(0).events.find((event) =>
    event.payload.type === "presentation" && event.payload.clientId === "browser"
  );
  assert.equal(browserPresentation.payload.role, "read_only");
  assert.equal(browserPresentation.payload.holder.clientId, "desktop");
});

// @covers terminal-stream-congestion-and-recovery: Invalid congestion strategies
test("terminal attach refuses an arbitrary replay suffix when the complete presentation exceeds the budget", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-replay-budget", ptyFactory: pty, generateSessionId: () => "session-replay-budget", maxReplayBytes: 128 });
  const session = await service.createSession({ projectId: "project-replay-budget", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: "server-replay-budget", projectId: "project-replay-budget", sessionId: session.sessionId };

  pty.processes[0].emitData("abcdef");

  try {
    const attached = await dispatcher.command(request("terminal.attach", {
      clientId: "client-a",
      identity,
      fromPosition: 0,
      maxInitialReplayBytes: 4,
    }, "attach-replay-budget"));

    assert.equal(attached.ok, true);
    assert.equal(attached.result.fromPosition, 6);
    assert.deepEqual(attached.result.events[0], {
      ...identity,
      attachmentId: attached.result.attachmentId,
      clientId: "client-a",
      type: "dimensions",
      cols: 80,
      rows: 24,
    });
    const unavailable = attached.result.events.find((event) => event.type === "presentation_unavailable");
    assert.equal(unavailable.requestedFromPosition, 0);
    assert.equal(unavailable.outputPosition, 6);
  } finally {
    await service.shutdown();
  }
});

// @covers terminal-workspace: Interactive presentation lease
// @covers terminal-workspace: Non-interactive sources do not own presentation
test("only the explicit presentation holder can forward emulator replies", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-emulators", ptyFactory: pty, generateSessionId: () => "session-emulators" });
  const session = await service.createSession({ projectId: "project-emulators", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: "project-emulators", sessionId: session.sessionId };
  const attach = async (clientId) => (await dispatcher.command(request("terminal.attach", { clientId, identity, fromPosition: 0 }, `attach-${clientId}`, "write", clientId))).result;
  const desktop = await attach("desktop");
  const browser = await attach("browser");
  assert.equal(desktop.presentation.role, "controller");
  assert.equal(browser.presentation.role, "read_only");
  assert.equal(browser.presentation.holder.attachmentId, desktop.attachmentId);
  const replyFamilies = ["\u001b]10;rgb:dddd/eeee/ffff\u0007", "\u001b[?1;2c", "\u001b[0n", "\u001b[12;40R", "\u001b[4;768;1024t", "\u001b[I", "\u001b[<0;1;1M"];
  const send = (attachment, clientId, value, id) => dispatcher.command(request("terminal.input", { clientId, identity, attachmentId: attachment.attachmentId, dataBase64: Buffer.from(value).toString("base64") }, id, "write", clientId));

  await dispatcher.command(request("terminal.presentation", { clientId: "desktop", identity, attachmentId: desktop.attachmentId, mode: "acquire" }, "control-desktop", "write", "desktop"));
  for (const [index, reply] of replyFamilies.entries()) {
    assert.equal((await send(browser, "browser", reply, `browser-rejected-${index}`)).ok, false);
    assert.equal((await send(desktop, "desktop", reply, `desktop-accepted-${index}`)).ok, true);
  }
  assert.deepEqual(pty.processes[0].writes.map((bytes) => new TextDecoder().decode(bytes)), replyFamilies);

  await dispatcher.command(request("terminal.presentation", { clientId: "browser", identity, attachmentId: browser.attachmentId, mode: "takeover" }, "control-browser", "write", "browser"));
  assert.equal((await send(desktop, "desktop", "stale", "desktop-after-takeover")).ok, false);
  assert.equal((await send(browser, "browser", "first", "browser-first-after-takeover")).ok, true);
  assert.equal(new TextDecoder().decode(pty.processes[0].writes.at(-1)), "first");
  await service.shutdown();
});

async function bracketedPasteFixture(t) {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-paste", ptyFactory: pty, generateSessionId: () => "session-paste" });
  t.after(() => service.shutdown());
  const session = await service.createSession({ projectId: "project-paste", cols: 80, rows: 24 });
  const inputSources = new TerminalInputSourceAdapter(service);
  const registry = createTerminalOperationRegistry({ service, inputSources, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: "project-paste", sessionId: session.sessionId };
  const dispatch = (operation, clientId, commandId, payload = {}, scope = "write") =>
    dispatcher.command(request(operation, { ...payload, clientId, identity }, commandId, scope, clientId));
  const command = async (...args) => {
    const reply = await dispatch(...args);
    assert.equal(reply.ok, true, JSON.stringify(reply));
    return reply.result;
  };
  const input = (clientId, attachment, id, data, bracketedPaste, scope) => dispatch("terminal.input", clientId, id, {
    attachmentId: attachment.attachmentId,
    dataBase64: Buffer.from(data).toString("base64"),
    ...(bracketedPaste === undefined ? {} : { bracketedPaste }),
  }, scope);
  const send = async (...args) => {
    const result = await input(...args);
    assert.equal(result.ok, true, JSON.stringify(result));
    return result.result;
  };
  const first = await command("terminal.attach", "desktop", "attach-desktop", { fromPosition: 0 });
  const process = pty.processes[0];
  const delivered = () => Buffer.concat(process.writes.map((bytes) => Buffer.from(bytes))).toString();
  return { command, input, send, first, delivered, process, inputSources, identity, registry };
}

for (const interruption of ["overflow", "reconnect", "takeover"]) {
  // @covers terminal-workspace: Interrupted bracketed paste closes before later input
  test(`the first input after a bracketed paste interrupted by ${interruption} reaches the PTY outside the paste`, async (t) => {
    const { command, send, first, delivered, registry } = await bracketedPasteFixture(t);
    const opening = `\x1b[200~${"p".repeat(16 * 1024 - 6)}`;
    await send("desktop", first, "paste-first-chunk", opening, { id: "paste-1", phase: "start" });

    // The panel throws away the unsent chunks after overflow or a lost result.
    // On takeover the new controller has no copy of the original panel queue.
    let controller = first;
    let clientId = "desktop";
    if (interruption === "reconnect") {
      registry.closeConnection("connection-desktop");
      controller = await command("terminal.attach", "desktop", "reattach-desktop", { fromPosition: 0 });
    } else if (interruption === "takeover") {
      clientId = "browser";
      controller = await command("terminal.attach", clientId, "attach-browser", { fromPosition: 0 });
      await command("terminal.presentation", clientId, "take-control", { attachmentId: controller.attachmentId, mode: "takeover" });
    }

    await send(clientId, controller, "first-input-after-interruption", "ls\r");
    assert.ok(delivered().startsWith(opening));
    assert.equal(delivered().slice(opening.length), "\x1b[201~ls\r", "the closing marker must reach the PTY before later keystrokes");
  });
}

test("a confirmed paste crosses a same-client attachment replacement and sends its end once", async (t) => {
  const { command, send, first, delivered } = await bracketedPasteFixture(t);
  await send("desktop", first, "open-paste", "\x1b[200~one", { id: "paste", phase: "start" });
  const replacement = await command("terminal.resume", "desktop", "resume-desktop", { fromPosition: 0 });
  assert.notEqual(replacement.attachmentId, first.attachmentId);
  await send("desktop", replacement, "continue-paste", "two", { id: "paste", phase: "continue" });
  await send("desktop", replacement, "finish-paste", "three\x1b[201~", { id: "paste", phase: "end" });

  const stopped = await send("desktop", replacement, "already-ended", "\x1b[201~", { id: "paste", phase: "cancel" });
  assert.equal(stopped.bytes, 0);
  await send("desktop", replacement, "later-input", "ls\r");
  assert.equal(delivered(), "\x1b[200~onetwothree\x1b[201~ls\r");
});

test("a reconnect after the PTY accepted the paste end does not send another close if the result was lost", async (t) => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-paste", ptyFactory: pty, generateSessionId: () => "session-paste" });
  t.after(() => service.shutdown());
  const session = await service.createSession({ projectId: "project-paste", cols: 80, rows: 24 });
  const identity = { serverId: service.serverId, projectId: "project-paste", sessionId: session.sessionId };
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const core = createServerCore({
    serverId: service.serverId,
    serverVersion: "test",
    capabilities: ["terminal"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    eventJournal: journal,
    ...registry.operations,
    onConnectionClosed: (connectionId) => registry.closeConnection(connectionId),
  });

  const clientId = "desktop";
  const connect = async (dropResultFor) => {
    const pair = createInMemoryTransportPair();
    if (dropResultFor !== undefined) {
      const send = pair.server.send.bind(pair.server);
      pair.server.send = async (frame, options) => {
        const { envelope } = decodeFrame(frame);
        if (envelope.type === "command_result" && envelope.commandId === dropResultFor && envelope.ok) {
          await pair.server.close();
          return;
        }
        await send(frame, options);
      };
    }

    const serverTask = core.accept(pair.server).start();
    const client = new TerminayClient({ transport: pair.client, clientId, capabilities: ["terminal"] });
    t.after(async () => {
      await client.close();
      await serverTask;
    });
    await pair.open();
    await client.connect();
    const terminal = new TerminayTerminalClient(client);
    return { terminal, serverTask };
  };

  const first = await connect("paste-end-result");
  const attachment = await first.terminal.attach({ ...identity, clientId });
  await attachment.write("\x1b[200~one", { bracketedPaste: { id: "paste", phase: "start" } });
  await assert.rejects(
    attachment.write("two\x1b[201~", {
      commandId: "paste-end-result",
      bracketedPaste: { id: "paste", phase: "end" },
    }),
    { code: "unknown_command_outcome" },
  );
  await first.serverTask;

  const reconnected = await connect();
  const replacement = await reconnected.terminal.attach({ ...identity, clientId });
  await replacement.write("ls\r");
  assert.deepEqual(
    pty.processes[0].writes.map((bytes) => Buffer.from(bytes).toString()),
    ["\x1b[200~one", "two\x1b[201~", "ls\r"],
  );
});

test("missing starts, rejected starts, and ordinary input do not introduce a closing marker", async (t) => {
  const { input, send, first, delivered } = await bracketedPasteFixture(t);
  const rejected = await input("desktop", first, "bad-start", "no marker", { id: "paste", phase: "start" });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, "validation");
  const oversized = await input("desktop", first, "bad-id", "\x1b[200~paste", { id: "p".repeat(37), phase: "start" });
  assert.equal(oversized.error.code, "validation");

  const stopped = await send("desktop", first, "stop-unstarted", "\x1b[201~", { id: "paste", phase: "cancel" });
  assert.equal(stopped.bytes, 0);
  await send("desktop", first, "plain-paste", "plain text");
  await send("desktop", first, "later-input", "ls\r");
  assert.equal(delivered(), "plain textls\r");
});

test("ownership and framing failures leave the open paste available to its controller", async (t) => {
  const { command, input, send, first, delivered } = await bracketedPasteFixture(t);
  const browser = await command("terminal.attach", "browser", "attach-browser", { fromPosition: 0 });
  await send("desktop", first, "open-paste", "\x1b[200~one", { id: "paste", phase: "start" });
  const readOnly = await input("browser", browser, "observer-input", "ordinary input");
  assert.equal(readOnly.error.details.reason, "presentation_owner");
  const readScope = await input("desktop", first, "read-scope-input", "ordinary input", undefined, "read");
  assert.equal(readScope.error.code, "forbidden");
  const malformed = await input("desktop", first, "bad-continuation", "\x1b[201~text", { id: "paste", phase: "continue" });
  assert.equal(malformed.error.code, "validation");
  const duplicate = await input("desktop", first, "duplicate-start", "\x1b[200~again", { id: "paste", phase: "start" });
  assert.equal(duplicate.error.details.reason, "bracketed_paste_interrupted");
  await send("desktop", first, "stop-other-paste", "\x1b[201~", { id: "other", phase: "cancel" });
  await send("desktop", first, "finish-paste", "two\x1b[201~", { id: "paste", phase: "end" });
  assert.equal(delivered(), "\x1b[200~onetwo\x1b[201~");
});

test("a different paste and a programmatic write each close an open paste before their own input", async (t) => {
  const { input, send, first, delivered, identity, inputSources } = await bracketedPasteFixture(t);
  await send("desktop", first, "open-first-paste", "\x1b[200~first", { id: "first", phase: "start" });
  await send("desktop", first, "open-second-paste", "\x1b[200~second", { id: "second", phase: "start" });
  await inputSources.write({
    identity,
    clientId: "automation",
    source: "automation",
    data: "ls\r",
    authorization: { ...identity, clientId: "automation", scope: "write" },
  });

  for (const [phase, data] of [["continue", "tail"], ["end", "tail\x1b[201~"]]) {
    const stale = await input("desktop", first, `orphan-${phase}`, data, { id: "second", phase });
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, "conflict");
    assert.equal(stale.error.retryable, false);
    assert.equal(stale.error.details.reason, "bracketed_paste_interrupted");
  }
  assert.equal(delivered(), "\x1b[200~first\x1b[201~\x1b[200~second\x1b[201~ls\r");
});

test("a refused recovery marker blocks later input and remains pending for the next write", async (t) => {
  const { input, send, first, delivered, process } = await bracketedPasteFixture(t);
  await send("desktop", first, "open-paste", "\x1b[200~paste", { id: "paste", phase: "start" });
  const write = process.write;
  process.write = function (bytes) {
    if (new TextDecoder().decode(bytes) === "\x1b[201~") throw new Error("PTY refused close");
    return write.call(this, bytes);
  };
  const failed = await input("desktop", first, "blocked-input", "discarded\r");
  assert.equal(failed.ok, false);
  assert.equal(delivered(), "\x1b[200~paste");
  process.write = write;
  await send("desktop", first, "fresh-input", "ls\r");
  assert.equal(delivered(), "\x1b[200~paste\x1b[201~ls\r");
});

// @covers terminal-stream-congestion-and-recovery: Input and lease handling during recovery
// @covers terminal-workspace: Takeover survives congestion recovery
test("same-client congestion resume transfers presentation ownership without leaving the lease unowned", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-resync-lease", ptyFactory: pty, generateSessionId: () => "session-resync-lease" });
  const actions = [];
  const presentations = new TerminalPresentationLeaseAuthority({
    onChanged: (state, action) => {
      actions.push({
        action,
        holder: state.holder?.clientId ?? null,
      });
    },
  });
  const registry = createTerminalOperationRegistry({
    service,
    eventJournal: new OrderedEventJournal(),
    presentations,
    allowUnresolvedTestSessions: true,
  });
  const dispatcher = createOperationDispatcher(registry.operations);
  const session = await service.createSession({ projectId: "project-resync-lease", cols: 80, rows: 24 });
  const identity = { serverId: service.serverId, projectId: "project-resync-lease", sessionId: session.sessionId };

  const first = (await dispatcher.command(request("terminal.attach", { clientId: "desktop", identity, fromPosition: 0 }, "attach-desktop", "write", "desktop"))).result;
  assert.equal(first.presentation.role, "controller");
  const observer = (await dispatcher.command(request("terminal.attach", { clientId: "browser", identity, fromPosition: 0 }, "attach-browser", "write", "browser"))).result;
  assert.equal(observer.presentation.role, "read_only");

  const resumed = (await dispatcher.command(request("terminal.attach", {
    clientId: "desktop",
    identity,
    fromPosition: 0,
    freshPresentation: true,
  }, "resume-desktop", "write", "desktop"))).result;
  assert.equal(resumed.presentation.role, "controller");
  assert.equal(resumed.presentation.holder.clientId, "desktop");
  assert.notEqual(resumed.attachmentId, first.attachmentId);
  assert.equal(actions.some((entry) => entry.action === "release" && entry.holder === null), false);
  assert.equal(actions.some((entry) => entry.action === "takeover" && entry.holder === "desktop"), true);
  await service.shutdown();
});

// @covers terminal-workspace: Canonical PTY grid owned by the holder
test("the presentation holder publishes canonical dimensions to every exact attachment", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-dimensions", ptyFactory: pty, generateSessionId: () => "session-dimensions" });
  const session = await service.createSession({ projectId: "project-dimensions", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: "project-dimensions", sessionId: session.sessionId };
  const attach = async (clientId) => (await dispatcher.command(request(
    "terminal.attach",
    { clientId, identity, fromPosition: 0 },
    `attach-${clientId}`,
    "write",
    clientId,
  ))).result;
  const resize = (attachment, clientId, cols, rows, id) => dispatcher.command(request(
    "terminal.resize",
    { clientId, identity, attachmentId: attachment.attachmentId, cols, rows },
    id,
    "write",
    clientId,
  ));

  try {
    const desktop = await attach("desktop");
    const browser = await attach("browser");
    assert.deepEqual(desktop.events[0], {
      ...identity,
      attachmentId: desktop.attachmentId,
      clientId: "desktop",
      type: "dimensions",
      cols: 80,
      rows: 24,
    });

    assert.equal((await resize(desktop, "desktop", 120, 40, "desktop-resize")).ok, true);
    assert.equal((await resize(browser, "browser", 40, 16, "observer-resize")).ok, false);

    const takeover = await dispatcher.command(request(
      "terminal.presentation",
      { clientId: "browser", identity, attachmentId: browser.attachmentId, mode: "takeover" },
      "browser-takeover",
      "write",
      "browser",
    ));
    assert.equal(takeover.ok, true);
    assert.equal((await resize(desktop, "desktop", 100, 30, "stale-desktop-resize")).ok, false);
    assert.equal((await resize(browser, "browser", 40, 16, "browser-resize")).ok, true);

    assert.deepEqual(pty.processes[0].resizes, [{ cols: 120, rows: 40 }, { cols: 40, rows: 16 }]);
    const dimensions = journal.replay(0).events
      .map((event) => event.payload)
      .filter((event) => event.type === "dimensions");
    assert.deepEqual(dimensions.map((event) => [event.clientId, event.attachmentId, event.cols, event.rows]), [
      ["desktop", desktop.attachmentId, 120, 40],
      ["browser", browser.attachmentId, 120, 40],
      ["desktop", desktop.attachmentId, 40, 16],
      ["browser", browser.attachmentId, 40, 16],
    ]);
  } finally {
    await service.shutdown();
  }
});

test("fresh presentation replay preserves complete hostile control sequences at every emitted byte boundary", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-boundaries", ptyFactory: pty, generateSessionId: () => "session-boundaries", maxReplayBytes: 64 * 1024 });
  const session = await service.createSession({ projectId: "project-boundaries", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: "project-boundaries", sessionId: session.sessionId };
  const transcript = new TextEncoder().encode("utf8-é\u001b[31mred\u001b[0m\u001b]0;title\u0007\u001bP1;2|dcs\u001b\\\u001b[?1049halternate\u001b[?1049l\u001b[?2004h\u001b[1;2H\u001b[1;4;7mstyle\u001b[?2026hsync\u001b[?2026l");
  for (const byte of transcript) pty.processes[0].emitData(new Uint8Array([byte]));
  const attached = await dispatcher.command(request("terminal.attach", { clientId: "fresh", identity, fromPosition: 0, freshPresentation: true, maxInitialReplayBytes: 32 * 1024 }, "attach-boundaries", "write", "fresh"));
  assert.equal(attached.ok, true);
  const replay = attached.result.events.find((event) => event.type === "output");
  assert.equal(replay.position, 0);
  assert.deepEqual(Buffer.from(replay.bytes, "base64"), Buffer.from(transcript));
  await service.shutdown();
});

// @covers terminal-workspace: Bounded command-result replay
test("framed terminal attach keeps an overstated fragmented replay inside the protocol header limit", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({
    serverId: "server-protocol-budget",
    ptyFactory: pty,
    generateSessionId: () => "session-protocol-budget",
    maxReplayBytes: 128 * 1024,
  });
  const session = await service.createSession({ projectId: "project-protocol-budget", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const pair = createInMemoryTransportPair();
  const server = createServerCore({
    serverId: "server-protocol-budget",
    serverVersion: "test",
    capabilities: ["terminal"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    eventJournal: journal,
    ...registry.operations,
    onConnectionClosed: (connectionId) => registry.closeConnection(connectionId),
  }).accept(pair.server);
  const serverTask = server.start();
  const protocolClient = new TerminayClient({ transport: pair.client, clientId: "client-a", capabilities: ["terminal"] });
  const facade = new TerminayClientFacade(protocolClient);
  const terminal = new TerminayTerminalClient({
    command: facade.command.bind(facade),
    subscribe: protocolClient.subscribe.bind(protocolClient),
  });

  for (let index = 0; index < 40_000; index += 1) pty.processes[0].emitData("x");

  try {
    await pair.open();
    await protocolClient.connect();
    const attached = await terminal.attach({
      serverId: "server-protocol-budget",
      projectId: "project-protocol-budget",
      sessionId: session.sessionId,
      clientId: "client-a",
      fromPosition: 0,
      maxInitialReplayBytes: 128 * 1024,
    });

    assert.equal(attached.initialEvents[0].type, "dimensions");
    assert.equal(attached.initialEvents[0].serverId, "server-protocol-budget");
    assert.equal(attached.initialEvents[0].projectId, "project-protocol-budget");
    assert.equal(attached.initialEvents[0].sessionId, session.sessionId);
    assert.equal(attached.initialEvents[0].cols, 80);
    assert.equal(attached.initialEvents[0].rows, 24);
    const unavailable = attached.initialEvents.find((event) => event.type === "presentation_unavailable");
    assert.equal(unavailable.requestedFromPosition, 0);
    assert.equal(attached.position, 40_000);
  } finally {
    await protocolClient.close();
    await server.close();
    await serverTask;
    await service.shutdown();
  }
});

test("protocol client close releases its resize lease without terminating the server-owned PTY", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-resize-close", ptyFactory: pty, generateSessionId: () => "session-resize-close" });
  const session = await service.createSession({ projectId: "project-resize-close", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: "server-resize-close", projectId: "project-resize-close", sessionId: session.sessionId };

  try {
    const firstAttachment = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity, fromPosition: 0 }, "attach-owner"));
    assert.equal(firstAttachment.ok, true);
    await dispatcher.command(request("terminal.presentation", { clientId: "client-a", identity, attachmentId: firstAttachment.result.attachmentId, mode: "acquire" }, "presentation-owner"));
    const firstResize = await dispatcher.command(request("terminal.resize", {
      clientId: "client-a", identity, attachmentId: firstAttachment.result.attachmentId, cols: 120, rows: 40,
    }, "resize-owner"));
    assert.equal(firstResize.ok, true);

    registry.closeConnection("connection-client-a");
    assert.equal(service.getSession(identity).status, "running");

    const secondAttachment = await dispatcher.command(request("terminal.attach", { clientId: "client-b", identity, fromPosition: 0 }, "attach-replacement", "write", "client-b"));
    assert.equal(secondAttachment.ok, true);
    assert.equal(secondAttachment.result.presentation.role, "controller");
    assert.equal(secondAttachment.result.presentation.holder.clientId, "client-b");
    await dispatcher.command(request("terminal.presentation", { clientId: "client-b", identity, attachmentId: secondAttachment.result.attachmentId, mode: "acquire" }, "presentation-replacement", "write", "client-b"));
    const secondResize = await dispatcher.command(request("terminal.resize", {
      clientId: "client-b", identity, attachmentId: secondAttachment.result.attachmentId, cols: 40, rows: 16, viewport: "mobile",
    }, "resize-replacement", "write", "client-b"));
    assert.equal(secondResize.ok, true, "the replacement client must not wait for the disconnected client's lease");
    assert.deepEqual(pty.processes[0].resizes, [{ cols: 120, rows: 40 }, { cols: 40, rows: 16 }]);
  } finally {
    await service.shutdown();
  }
});

// @covers terminal-workspace: Viewport dimension lease
test("terminal detach releases its resize lease for the next authenticated client", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-resize-detach", ptyFactory: pty, generateSessionId: () => "session-resize-detach" });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const session = await service.createSession({ projectId: "project-resize-detach", cols: 80, rows: 24 });
  const identity = { serverId: "server-resize-detach", projectId: "project-resize-detach", sessionId: session.sessionId };

  try {
    const first = await dispatcher.command(request("terminal.attach", { clientId: "client-a", identity, fromPosition: 0 }, "attach-detach-owner"));
    assert.equal(first.ok, true);
    await dispatcher.command(request("terminal.presentation", { clientId: "client-a", identity, attachmentId: first.result.attachmentId, mode: "acquire" }, "presentation-detach-owner"));
    const resize = await dispatcher.command(request("terminal.resize", {
      clientId: "client-a", identity, attachmentId: first.result.attachmentId, cols: 120, rows: 40,
    }, "resize-detach-owner"));
    assert.equal(resize.ok, true);
    const detached = await dispatcher.command(request("terminal.detach", {
      clientId: "client-a", identity, attachmentId: first.result.attachmentId,
    }, "detach-owner", "read"));
    assert.equal(detached.ok, true);

    const second = await dispatcher.command(request("terminal.attach", { clientId: "client-b", identity, fromPosition: 0 }, "attach-detach-replacement", "write", "client-b"));
    assert.equal(second.ok, true);
    await dispatcher.command(request("terminal.presentation", { clientId: "client-b", identity, attachmentId: second.result.attachmentId, mode: "acquire" }, "presentation-detach-replacement", "write", "client-b"));
    const replacementResize = await dispatcher.command(request("terminal.resize", {
      clientId: "client-b", identity, attachmentId: second.result.attachmentId, cols: 40, rows: 16,
    }, "resize-detach-replacement", "write", "client-b"));
    assert.equal(replacementResize.ok, true, "a detached client must not retain the terminal viewport");
    assert.equal(service.getSession(identity).status, "running");
  } finally {
    await service.shutdown();
  }
});

test("terminal creation is a write-scoped server operation with a server-owned session id", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-create", ptyFactory: pty, generateSessionId: () => "session-created" });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);

  const created = await dispatcher.command(request("terminal.create", { projectId: "project-create", cwd: "/workspace", cols: 120, rows: 40 }, "create-1"));
  assert.equal(created.ok, true);
  assert.deepEqual(created.result.dimensions, { cols: 120, rows: 40 });
  assert.equal(created.result.sessionId, "session-created");
  assert.equal(created.result.cwd, "/workspace");
  assert.equal(pty.processes[0].options.cwd, "/workspace");

  const forbidden = await dispatcher.command(request("terminal.create", { projectId: "project-create" }, "create-read", "read"));
  assert.equal(forbidden.ok, false);
  await service.shutdown();
});

test("framed ServerConnection exposes server-owned terminal operations through the canonical dispatcher", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-framed", ptyFactory: pty, generateSessionId: () => "session-framed" });
  const session = await service.createSession({ projectId: "project-framed", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({ service, eventJournal: journal, allowUnresolvedTestSessions: true });
  const pair = createInMemoryTransportPair();
  const server = createServerCore({
    serverId: "server-framed",
    serverVersion: "test",
    capabilities: ["terminal"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    eventJournal: journal,
    ...registry.operations,
    onConnectionClosed: (connectionId) => registry.closeConnection(connectionId),
  }).accept(pair.server);
  const serverTask = server.start();
  const protocolClient = new TerminayClient({ transport: pair.client, clientId: "client-framed", capabilities: ["terminal"] });
  const clientFacade = new TerminayClientFacade(protocolClient);
  const terminalClient = new TerminayTerminalClient({
    command: clientFacade.command.bind(clientFacade),
    subscribe: protocolClient.subscribe.bind(protocolClient),
  });
  const identity = { serverId: "server-framed", projectId: "project-framed", sessionId: session.sessionId };

  try {
    await pair.open();
    await protocolClient.connect();
    const attachment = await terminalClient.attach({ ...identity, clientId: "client-framed" });
    assert.equal(attachment.presentation.role, "controller");
    const output = new Promise((resolve) => {
      attachment.onEvent((event) => {
        if (event.type === "output") resolve(event);
      });
    });

    pty.processes[0].emitData("server-owned\n");
    assert.deepEqual([...((await output).bytes)], [...new TextEncoder().encode("server-owned\n")]);

    await attachment.write("echo framed");
    await attachment.resize({ cols: 100, rows: 30 });
    assert.deepEqual([...pty.processes[0].writes[0]], [...new TextEncoder().encode("echo framed")]);
    assert.deepEqual(pty.processes[0].resizes, [{ cols: 100, rows: 30 }]);

    const listed = await protocolClient.query("terminal.list", { projectId: identity.projectId });
    assert.equal(listed.result.sessions[0].sessionId, identity.sessionId);
    assert.equal(listed.result.sessions[0].projectId, identity.projectId);
    const inactive = await protocolClient.query("terminal.wait-inactivity", {
      projectId: identity.projectId, sessionId: identity.sessionId, durationMs: 0,
    });
    assert.deepEqual(inactive.result, { ...identity, inactive: true });
    await attachment.detach();
    assert.equal(service.getSession(identity).status, "running");
  } finally {
    await protocolClient.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await service.shutdown().catch(() => undefined);
  }
});

test("runtime shutdown owns the terminal service without exposing terminal content in diagnostics", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-runtime", ptyFactory: pty, generateSessionId: () => "runtime-session" });
  const session = await service.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const runtime = new ServerRuntime({
    serverId: "server-runtime",
    serverVersion: "1.0.0",
    dataRoot: "/tmp/terminay-task8",
    runtimeMode: "standalone",
    services: { terminal: service },
  });
  assert.deepEqual(runtime.diagnostics().terminal, { sessions: 1, runningSessions: 1 });
  await runtime.start();
  await runtime.stop();
  assert.equal(session.status, "interrupted");
  assert.equal(runtime.diagnostics().terminal.runningSessions, 0);
  assert.equal(JSON.stringify(runtime.diagnostics()).includes("hello"), false);
});

// @covers terminal-workspace: Presentation command result envelope
test("acquire, takeover and renew answer with presentation state in exactly one command result envelope", async () => {
  const pty = createPtyFactory();
  const service = new TerminalService({ serverId: "server-envelope", ptyFactory: pty, generateSessionId: () => "session-envelope" });
  const session = await service.createSession({ projectId: "project-envelope", cols: 80, rows: 24 });
  const registry = createTerminalOperationRegistry({ service, eventJournal: new OrderedEventJournal(), allowUnresolvedTestSessions: true });
  const dispatcher = createOperationDispatcher(registry.operations);
  const identity = { serverId: service.serverId, projectId: "project-envelope", sessionId: session.sessionId };
  const attach = async (clientId) => (await dispatcher.command(request("terminal.attach", { clientId, identity, fromPosition: 0 }, `attach-${clientId}`, "write", clientId))).result;
  const desktop = await attach("desktop");
  const browser = await attach("browser");
  const change = (clientId, attachment, mode) =>
    dispatcher.command(request("terminal.presentation", { clientId, identity, attachmentId: attachment.attachmentId, mode }, `${mode}-${clientId}`, "write", clientId));

  let lastRevision = 0;
  for (const [clientId, attachment, mode, holder] of [
    ["desktop", desktop, "acquire", desktop],
    ["browser", browser, "takeover", browser],
    ["browser", browser, "renew", browser],
  ]) {
    const response = await change(clientId, attachment, mode);
    assert.equal(response.ok, true, JSON.stringify(response));
    // One envelope: the presentation state is the result itself, not wrapped again.
    assert.equal(Object.hasOwn(response.result, "result"), false, `${mode}: ${JSON.stringify(response)}`);
    assert.equal(response.result.role, "controller", mode);
    assert.equal(response.result.holder.attachmentId, holder.attachmentId, mode);
    // The domain revision stays in the presentation state and is not lifted
    // into transport metadata.
    assert.equal(typeof response.result.revision, "number", mode);
    assert.ok(response.result.revision >= lastRevision, mode);
    assert.equal(response.revision, undefined, `${mode}: ${JSON.stringify(response)}`);
    lastRevision = response.result.revision;
  }
  registry.closeConnection("connection-desktop");
  registry.closeConnection("connection-browser");
  await service.shutdown();
});
