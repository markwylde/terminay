import test from "node:test";
import assert from "node:assert/strict";
import { TerminayClient, TerminayClientFacade, TerminayTerminalClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  createServerCore,
  createTerminalOperationRegistry,
  OrderedEventJournal,
  TerminalPresentationCheckpointAuthority,
  TerminalService,
} from "../dist/index.js";

/**
 * Issue #879: a terminal that fell behind could never re-attach.
 *
 * A display reconnects by resuming from the exact position it last rendered.
 * The server answered with every retained byte since then inside the attach
 * reply, and a command reply travels in the frame header, which the protocol
 * caps at 64 KiB. A display more than a few dozen KiB behind therefore got
 * "response exceeded protocol limits", and because Retry asks for the same
 * position again, every Retry failed the same way. Only a reload, which asks
 * for a fresh presentation, came back.
 *
 * A resume the reply cannot carry must be refused as presentation_unavailable,
 * which the panel already answers with a fresh presentation from the live head.
 */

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
        emitData(value) {
          const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
          for (const listener of dataListeners) listener(bytes);
        },
      };
      processes.push(process);
      return process;
    },
  };
}


async function harness() {
  const pty = createPtyFactory();
  const checkpoints = new TerminalPresentationCheckpointAuthority();
  const service = new TerminalService({
    serverId: "server-behind",
    ptyFactory: pty,
    generateSessionId: (() => { let n = 0; return () => `session-behind-${++n}`; })(),
    presentationCheckpoints: checkpoints,
  });
  const session = await service.createSession({ projectId: "project-behind", cols: 80, rows: 24 });
  const journal = new OrderedEventJournal();
  const registry = createTerminalOperationRegistry({
    service,
    eventJournal: journal,
    checkpoints,
    allowUnresolvedTestSessions: true,
  });
  const pair = createInMemoryTransportPair();
  const connection = createServerCore({
    serverId: "server-behind",
    serverVersion: "test",
    capabilities: ["terminal"],
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write" }),
    eventJournal: journal,
    ...registry.operations,
    onConnectionClosed: (connectionId) => registry.closeConnection(connectionId),
    terminalDeliveryNow: () => 0,
  }).accept(pair.server);
  const task = connection.start().catch(() => undefined);
  const client = new TerminayClient({ transport: pair.client, clientId: "device-web", capabilities: ["terminal", "events.resync"] });
  const facade = new TerminayClientFacade(client);
  const terminal = new TerminayTerminalClient({
    command: facade.command.bind(facade),
    subscribe: client.subscribe.bind(client),
    queryWithBody: client.queryWithBody.bind(client),
  });
  await pair.open();
  await client.connect();
  const identity = { serverId: "server-behind", projectId: "project-behind", sessionId: session.sessionId };
  return { client, connection, identity, pty, service, task, terminal };
}

async function outputReaches(h, position) {
  for (let i = 0; i < 2000; i += 1) {
    if ((h.service.getSession(h.identity)?.outputPosition ?? 0) >= position) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`terminal output never reached ${position}`);
}

/** Output a busy shell might print while a display was away: varied, not compressible. */
function busyOutput(bytes) {
  const lines = [];
  let total = 0;
  for (let n = 0; total < bytes; n += 1) {
    const line = `build step ${n}: compiled module-${(n * 7919) % 100003} in ${(n * 13) % 997}ms\r\n`;
    lines.push(line);
    total += line.length;
  }
  return lines.join("").slice(0, bytes);
}

async function renderedThenAway(h, awayBytes) {
  const first = await h.terminal.attach({ ...h.identity, clientId: "device-web", fromPosition: 0 });
  h.pty.processes[0].emitData("prompt$ ");
  await outputReaches(h, 8);
  const renderedPosition = h.service.getSession(h.identity).outputPosition;
  await h.terminal.detach(first);
  h.pty.processes[0].emitData(busyOutput(awayBytes));
  await outputReaches(h, renderedPosition + awayBytes);
  return renderedPosition;
}

async function close(h) {
  await h.client.close().catch(() => undefined);
  await h.task;
  await h.service.dispose?.();
}

async function outcome(promise) {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

test("a display far behind is told to start fresh instead of failing every retry", async () => {
  const h = await harness();
  try {
    const renderedPosition = await renderedThenAway(h, 256 * 1024);
    const attempts = [];
    // The first resume is the automatic recovery; the next two are the user
    // pressing Retry. Every one asks for the position the display rendered.
    for (let i = 0; i < 3; i += 1) {
      const result = await outcome(
        h.terminal.resume({ ...h.identity, clientId: "device-web", fromPosition: renderedPosition }),
      );
      attempts.push(
        !result.ok
          ? `failed: ${result.message}`
          : result.value.initialEvents.some((event) => event.type === "presentation_unavailable")
            ? "start fresh"
            : "resumed",
      );
    }
    assert.deepEqual(
      attempts,
      ["start fresh", "start fresh", "start fresh"],
      "every resume from the rendered position fails, so the stream stays stuck and Retry does nothing",
    );

    // The panel answers presentation_unavailable with a fresh presentation,
    // which must attach and then stream live output.
    const fresh = await h.terminal.attach({ ...h.identity, clientId: "device-web", fromPosition: 0, freshPresentation: true });
    assert.ok(
      fresh.initialEvents.some((event) => event.type === "checkpoint"),
      "the fresh presentation hydrates from a checkpoint",
    );
    const live = new Promise((resolve) => fresh.onEvent((event) => {
      if (event.type === "output" && new TextDecoder().decode(event.bytes).includes("live")) resolve();
    }));
    h.pty.processes[0].emitData("live");
    await live;
  } finally {
    await close(h);
  }
});

test("a display a little behind still resumes with its exact missed output", async () => {
  const h = await harness();
  try {
    const renderedPosition = await renderedThenAway(h, 4 * 1024);
    const resumed = await h.terminal.resume({ ...h.identity, clientId: "device-web", fromPosition: renderedPosition });
    const replayed = resumed.initialEvents
      .filter((event) => event.type === "output")
      .reduce((sum, event) => sum + event.bytes.byteLength, 0);
    assert.equal(replayed, 4 * 1024, "the missed output is replayed byte for byte");
    assert.ok(!resumed.initialEvents.some((event) => event.type === "presentation_unavailable"));
  } finally {
    await close(h);
  }
});
