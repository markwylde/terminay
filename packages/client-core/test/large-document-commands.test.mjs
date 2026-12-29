import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PROTOCOL_LIMITS, LANGUAGE_OPERATIONS, decodeFrame, encodeFrame } from "@terminay/protocol";
import { FileViewerClient, LanguageClient, TerminayClient, TerminayClientFacade } from "../dist/index.js";

// A draft larger than the 64 KiB frame-header limit must still reach the
// server. Every frame goes through the real encoder, so a document carried in
// the JSON header fails here exactly as it does on the wire.

function createTransport() {
  const frames = [];
  const queued = [];
  let waiter;
  let closed = false;
  const push = (frame) => {
    if (waiter !== undefined) {
      const resolve = waiter;
      waiter = undefined;
      resolve({ value: frame, done: false });
    } else queued.push(frame);
  };
  return {
    state: "open",
    queuedBytes: 0,
    bufferedBytes: 0,
    frames,
    incoming: {
      [Symbol.asyncIterator]() {
        return {
          next() {
            if (queued.length > 0) return Promise.resolve({ value: queued.shift(), done: false });
            if (closed) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve) => { waiter = resolve; });
          },
          return() {
            closed = true;
            waiter?.({ value: undefined, done: true });
            return Promise.resolve({ value: undefined, done: true });
          },
        };
      },
    },
    open: async () => {},
    async send(frame) {
      const decoded = decodeFrame(frame);
      frames.push(decoded);
      // Answer every command so the caller's promise settles.
      if (decoded.envelope.type === "command") {
        const { commandId, correlationId } = decoded.envelope;
        queueMicrotask(() => push(encodeFrame({ type: "command_result", commandId, correlationId, ok: true, result: { accepted: true } })));
      }
    },
    waitForWritable: async () => {},
    async close() {
      closed = true;
      waiter?.({ value: undefined, done: true });
    },
    onStateChange: () => () => {},
    pushRaw: push,
  };
}

async function connected() {
  const transport = createTransport();
  const client = new TerminayClient({ transport, clientId: "large-doc-client" });
  const connecting = client.connect();
  transport.pushRaw(encodeFrame({
    type: "server_hello", protocolVersion: 1, serverId: "server-1", serverVersion: "test", clientId: "large-doc-client",
    capabilities: [], limits: DEFAULT_PROTOCOL_LIMITS, authScope: "admin",
  }));
  await connecting;
  return { client, transport, facade: new TerminayClientFacade(client) };
}

/** About 70 KB of source with multi-byte characters, past maxHeaderBytes. */
function largeDocument() {
  const line = "export const value = \"ünïcödé ✓ 🚀\"; // padding padding padding\n";
  const text = line.repeat(Math.ceil((70 * 1024) / Buffer.byteLength(line)));
  assert.ok(Buffer.byteLength(text) > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes);
  return text;
}

const lastCommand = (transport, operation) => transport.frames.findLast(({ envelope }) => envelope.type === "command" && envelope.operation === operation);

// @covers file-viewer: A draft edit carries its text in the command body
test("editSession sends a draft larger than the header limit as the command body", async () => {
  const { client, transport, facade } = await connected();
  const text = largeDocument();
  await new FileViewerClient(facade).editSession("session-1", text, 3);
  const sent = lastCommand(transport, "files.edit");
  assert.ok(sent, "files.edit was never sent");
  assert.equal(new TextDecoder().decode(sent.body), text);
  assert.equal(sent.envelope.payload.text, undefined);
  assert.equal(sent.envelope.payload.sessionId, "session-1");
  assert.equal(sent.envelope.payload.expectedDraftRevision, 3);
  await client.close();
});

test("editSession sends non-UTF-8 bytes larger than the header limit verbatim", async () => {
  const { client, transport, facade } = await connected();
  const bytes = new Uint8Array(DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes + 1);
  bytes.set([0xef, 0xbb, 0xbf, 0xff, 0x80]);
  await new FileViewerClient(facade).editSession("session-1", bytes, 3);
  const sent = lastCommand(transport, "files.edit");
  assert.deepEqual(sent.body, bytes);
  assert.deepEqual(sent.envelope.payload, { sessionId: "session-1", expectedDraftRevision: 3 });
  await client.close();
});

test("an oversized binary edit is refused before sending a command", async () => {
  const { client, transport, facade } = await connected();
  const bytes = new Uint8Array(DEFAULT_PROTOCOL_LIMITS.maxBodyBytes + 1);
  await assert.rejects(new FileViewerClient(facade).editSession("session-1", bytes), /body exceeds limit/);
  assert.equal(lastCommand(transport, "files.edit"), undefined);
  await client.close();
});

test("editSession refuses bytes on a transport without command bodies", async () => {
  const files = new FileViewerClient({
    async query() { return null; },
    async command() { assert.fail("the transport received a binary draft as JSON"); },
  });
  await assert.rejects(files.editSession("session-1", Uint8Array.of(0xff)), {
    name: "ClientBinaryUploadUnavailableError",
  });
});

test("editSession sends an empty draft so the file can be cleared", async () => {
  const { client, transport, facade } = await connected();
  await new FileViewerClient(facade).editSession("session-1", "");
  const sent = lastCommand(transport, "files.edit");
  assert.equal(sent.body.byteLength, 0);
  assert.equal(sent.envelope.payload.text, undefined);
  await client.close();
});

// @covers language-intelligence: Large document text travels in the command body
test("LanguageClient open sends a document larger than the header limit as the command body", async () => {
  const { client, transport, facade } = await connected();
  const text = largeDocument();
  await new LanguageClient(facade).openDocument({ projectId: "default", path: "main.ts", revision: 1, languageId: "typescript", text });
  const sent = lastCommand(transport, LANGUAGE_OPERATIONS.documentOpen);
  assert.ok(sent, "language document open was never sent");
  assert.equal(new TextDecoder().decode(sent.body), text);
  assert.equal(sent.envelope.payload.text, undefined);
  assert.deepEqual(
    { projectId: sent.envelope.payload.projectId, path: sent.envelope.payload.path, revision: sent.envelope.payload.revision, languageId: sent.envelope.payload.languageId },
    { projectId: "default", path: "main.ts", revision: 1, languageId: "typescript" },
  );
  await client.close();
});

// @covers language-intelligence: Large document text travels in the command body
test("LanguageClient change sends a document larger than the header limit as the command body", async () => {
  const { client, transport, facade } = await connected();
  const text = largeDocument();
  await new LanguageClient(facade).changeDocument({ projectId: "default", path: "main.ts", revision: 2, text });
  const sent = lastCommand(transport, LANGUAGE_OPERATIONS.documentChange);
  assert.ok(sent, "language document change was never sent");
  assert.equal(new TextDecoder().decode(sent.body), text);
  assert.equal(sent.envelope.payload.text, undefined);
  assert.equal(sent.envelope.payload.revision, 2);
  await client.close();
});

// @covers language-intelligence: Large document text travels in the command body
test("a small language document stays in the payload, which older servers read", async () => {
  const { client, transport, facade } = await connected();
  await new LanguageClient(facade).openDocument({ projectId: "default", path: "main.ts", revision: 1, languageId: "typescript", text: "const a = 1;\n" });
  const sent = lastCommand(transport, LANGUAGE_OPERATIONS.documentOpen);
  assert.equal(sent.body.byteLength, 0);
  assert.equal(sent.envelope.payload.text, "const a = 1;\n");
  await client.close();
});

test("a transport without command bodies still sends the text in the payload", async () => {
  const sent = [];
  const transport = {
    async query() { return null; },
    async command(operation, payload) { sent.push({ operation, payload }); return null; },
    async subscribeEvents() { return () => undefined; },
  };
  await new FileViewerClient(transport).editSession("session-1", "small draft", 2);
  await new LanguageClient(transport).changeDocument({ projectId: "default", path: "main.ts", revision: 4, text: "x".repeat(70 * 1024) });
  assert.deepEqual(sent[0], { operation: "files.edit", payload: { sessionId: "session-1", expectedDraftRevision: 2, text: "small draft" } });
  assert.equal(sent[1].operation, LANGUAGE_OPERATIONS.documentChange);
  assert.equal(sent[1].payload.text.length, 70 * 1024);
});

test("a failed body-carried edit keeps the server's error code", async () => {
  const refused = Object.assign(new Error("refused"), { code: "conflict" });
  const failing = {
    query: async () => ({ result: null }),
    command: async () => { throw refused; },
    commandWithBody: async () => { throw refused; },
  };
  await assert.rejects(
    new FileViewerClient(new TerminayClientFacade(failing)).editSession("session-1", largeDocument()),
    (error) => error.code === "conflict" && error.message === "refused",
  );
});

test("a document that fits the header stays inline, so older servers keep reading it", async () => {
  const { client, transport, facade } = await connected();
  const text = "const a = 1; // plain ascii\n".repeat(Math.ceil((45 * 1024) / 28));
  await new LanguageClient(facade).openDocument({ projectId: "default", path: "main.ts", revision: 1, languageId: "typescript", text });
  const sent = lastCommand(transport, LANGUAGE_OPERATIONS.documentOpen);
  assert.equal(sent.body.byteLength, 0);
  assert.equal(sent.envelope.payload.text, text);
  await client.close();
});

test("a document whose escaped JSON would overflow the header goes in the body", async () => {
  const { client, transport, facade } = await connected();
  // 30 KB of raw text that JSON-escapes to well over 64 KB.
  const text = "\"\\\n\u001b".repeat(7 * 1024);
  assert.ok(Buffer.byteLength(text) < 32 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(text)) > 64 * 1024);
  await new LanguageClient(facade).changeDocument({ projectId: "default", path: "main.ts", revision: 2, text });
  const sent = lastCommand(transport, LANGUAGE_OPERATIONS.documentChange);
  assert.equal(new TextDecoder().decode(sent.body), text);
  assert.equal(sent.envelope.payload.text, undefined);
  await client.close();
});
