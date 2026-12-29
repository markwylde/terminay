import test from "node:test";
import assert from "node:assert/strict";
import {
  CanonicalProjectPathResolver,
  LanguageSessionManager,
  OrderedEventJournal,
  ServerLanguageAdapter,
} from "../dist/index.js";
import { LANGUAGE_OPERATIONS, MAX_LANGUAGE_DOCUMENT_BYTES } from "@terminay/protocol";

const FILES = new Set(["/project", "/project/main.ts", "/project/notes.md", "/project/lib"]);
const storage = {
  realpath(path) {
    // A symlink out of the project canonicalizes to its target, which is how a
    // path escape reaches the resolver in the first place.
    if (path === "/project/escape.ts") return "/elsewhere/escape.ts";
    if (!FILES.has(path)) throw Object.assign(new Error(`ENOENT ${path}`), { code: "ENOENT" });
    return path;
  },
  stat(path) {
    if (path === "/project" || path === "/project/lib") return { isDirectory: true, isFile: false, size: 0 };
    return { isDirectory: false, isFile: true, size: 8 };
  },
};

function harness(options = {}) {
  const invocations = [];
  const provider = {
    extensionId: "example.language",
    languageServerId: "example.language:stub",
    contribution: { id: "stub", displayName: "Stub", languageIds: ["typescript"], fileExtensions: [".ts"] },
  };
  const extensions = {
    languageServersFor: (selector) => (selector === ".ts" || selector === "typescript" ? [provider] : []),
    async invokeLanguage(_extensionId, invocation) {
      invocations.push(invocation);
      return options.result?.(invocation) ?? { ok: true };
    },
    onLanguageDiagnostics: (listener) => {
      diagnosticsListener = listener;
      return () => undefined;
    },
    onLanguageSessionExit: () => () => undefined,
    onHostStateChanged: () => () => undefined,
  };
  let diagnosticsListener;
  const journal = new OrderedEventJournal();
  // The adapter's debounce runs on time the test controls.
  const timers = new Set();
  let adapter;
  const sessions = new LanguageSessionManager({
    extensions,
    projectRoot: async () => "/project",
    onDiagnostics: (event) => adapter.publishDiagnostics(event),
  });
  adapter = new ServerLanguageAdapter({
    serverId: "server-a",
    sessions,
    projects: { default: { projectId: "default", resolver: new CanonicalProjectPathResolver("/project", storage) } },
    eventJournal: journal,
    diagnosticsDebounceMs: 5,
    schedule: (callback, milliseconds) => {
      const timer = { callback, milliseconds };
      timers.add(timer);
      return timer;
    },
    cancelSchedule: (timer) => timers.delete(timer),
  });
  return {
    adapter,
    sessions,
    journal,
    timers,
    /** Let `milliseconds` pass: run every timer that is due by then. */
    advance(milliseconds) {
      for (const timer of [...timers]) {
        if (timer.milliseconds > milliseconds) continue;
        timers.delete(timer);
        timer.callback();
      }
    },
    invocations,
    operations: adapter.operations(),
    emitDiagnostics: (notification) => diagnosticsListener?.(notification),
  };
}

const context = () => ({
  connectionId: "connection-a",
  clientId: "client-a",
  authScope: "admin",
  claims: { projectId: "default" },
  signal: new AbortController().signal,
});

const query = (operation, payload) => ({
  envelope: { type: "query", queryId: "q1", operation, payload },
  body: new Uint8Array(),
  context: context(),
});
const command = (operation, payload, body = new Uint8Array()) => ({
  envelope: { type: "command", commandId: "c1", operation, payload },
  body,
  context: context(),
});

// @covers language-intelligence: A file is served by the language server whose selector matches it
test("capabilities report no provider for an unserved file without an error", async () => {
  const { operations } = harness();
  const result = await operations.queries[LANGUAGE_OPERATIONS.capabilities](
    query(LANGUAGE_OPERATIONS.capabilities, { projectId: "default", path: "notes.md" }),
  );
  assert.equal(result.state, "none");
  assert.equal(result.languageServerId, undefined);
  assert.deepEqual(result.features, { completion: false, hover: false, definition: false, diagnostics: false });
});

// @covers language-intelligence: Every language path is resolved by the canonical project resolver
test("a path that escapes the project root is rejected before any session is consulted", async () => {
  const { operations, invocations } = harness();
  await assert.rejects(
    operations.queries[LANGUAGE_OPERATIONS.completion](
      query(LANGUAGE_OPERATIONS.completion, {
        projectId: "default",
        path: "escape.ts",
        revision: 1,
        position: { line: 0, character: 0 },
      }),
    ),
    (error) => error.code === "path_escape",
  );
  await assert.rejects(
    operations.queries[LANGUAGE_OPERATIONS.completion](
      query(LANGUAGE_OPERATIONS.completion, {
        projectId: "default",
        path: "/etc/hosts",
        revision: 1,
        position: { line: 0, character: 0 },
      }),
    ),
  );
  await assert.rejects(
    operations.queries[LANGUAGE_OPERATIONS.completion](
      query(LANGUAGE_OPERATIONS.completion, {
        projectId: "default",
        path: "../secrets.ts",
        revision: 1,
        position: { line: 0, character: 0 },
      }),
    ),
  );
  assert.deepEqual(invocations, []);
});

// @covers language-intelligence: Bounded core-owned language protocol surface
test("an oversized completion result is truncated and marked", async () => {
  const documentation = "x".repeat(2_000);
  const { operations } = harness({
    result: (invocation) =>
      invocation.method === "language.completion"
        ? {
            isIncomplete: false,
            isTruncated: false,
            items: Array.from({ length: 200 }, (_value, index) => ({
              label: `item-${index}`,
              kind: "function",
              documentation,
            })),
          }
        : { ok: true },
  });
  const result = await operations.queries[LANGUAGE_OPERATIONS.completion](
    query(LANGUAGE_OPERATIONS.completion, {
      projectId: "default",
      path: "main.ts",
      revision: 4,
      position: { line: 0, character: 0 },
    }),
  );
  assert.equal(result.revision, 4);
  assert.equal(result.isTruncated, true);
  assert.ok(result.items.length < 200);
  assert.ok(JSON.stringify(result).length <= 256 * 1024);
});

// @covers language-intelligence: Diagnostics are pushed and other features are pulled
// @covers language-intelligence: Document text comes from the editor, project state from disk
test("document commands reach the session and diagnostics reach the journal debounced", async () => {
  const harnessed = harness();
  const opened = await harnessed.operations.commands[LANGUAGE_OPERATIONS.documentOpen](
    command(LANGUAGE_OPERATIONS.documentOpen, {
      projectId: "default",
      path: "main.ts",
      revision: 2,
      languageId: "typescript",
      text: "const a = 1;",
    }),
  );
  assert.deepEqual(opened, { projectId: "default", path: "main.ts", revision: 2 });
  const sessionId = harnessed.invocations[0].input.sessionId;
  const diagnostic = {
    range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
    severity: "error",
    message: "bad",
  };
  harnessed.emitDiagnostics({ sessionId, path: "main.ts", diagnostics: [diagnostic], isTruncated: false });
  harnessed.emitDiagnostics({ sessionId, path: "main.ts", diagnostics: [diagnostic, diagnostic], isTruncated: false });
  const diagnosticsEvents = async () =>
    (await harnessed.journal.replay(0)).events.filter((event) => event.event === LANGUAGE_OPERATIONS.diagnosticsEvent);
  // Nothing is written until the debounce window has passed.
  harnessed.advance(4);
  assert.deepEqual(await diagnosticsEvents(), []);
  harnessed.advance(5);
  const events = await diagnosticsEvents();
  // A burst of publishes for one file becomes one journal event.
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.serverId, "server-a");
  assert.equal(events[0].payload.projectId, "default");
  assert.equal(events[0].payload.revision, 2);
  assert.equal(events[0].payload.diagnostics.length, 2);
  harnessed.adapter.dispose();
  await harnessed.sessions.shutdown();
});

test("language operations declare read and write scopes", () => {
  const { operations } = harness();
  assert.equal(operations.policies[LANGUAGE_OPERATIONS.completion].scope, "read");
  assert.equal(operations.policies[LANGUAGE_OPERATIONS.capabilities].scope, "read");
  assert.equal(operations.policies[LANGUAGE_OPERATIONS.documentOpen].scope, "write");
});

// Issue #1024: document text over the frame-header limit travels in the body.
const largeText = () => "const label = \"ünïcödé ✓\"; // padding padding\n".repeat(2000);
const documentInvocations = (invocations) =>
  invocations.filter((invocation) => invocation.method === "language.document.open" || invocation.method === "language.document.change");
const open = (payload, body) =>
  command(LANGUAGE_OPERATIONS.documentOpen, { projectId: "default", path: "main.ts", revision: 1, languageId: "typescript", ...payload }, body);

test("document text in the command body reaches the language session", async () => {
  const harnessed = harness();
  const text = largeText();
  assert.ok(Buffer.byteLength(text) > 64 * 1024);
  await harnessed.operations.commands[LANGUAGE_OPERATIONS.documentOpen](open({}, new TextEncoder().encode(text)));
  await harnessed.operations.commands[LANGUAGE_OPERATIONS.documentChange](
    command(LANGUAGE_OPERATIONS.documentChange, { projectId: "default", path: "main.ts", revision: 2 }, new TextEncoder().encode(`${text}// more\n`)),
  );
  const sent = documentInvocations(harnessed.invocations);
  assert.deepEqual(sent.map((invocation) => [invocation.method, invocation.input.revision]), [["language.document.open", 1], ["language.document.change", 2]]);
  assert.equal(sent[0].input.text, text);
  assert.equal(sent[1].input.text, `${text}// more\n`);
});

// @covers language-intelligence: The server validates body-carried document text
test("document text only in the payload still reaches the language session", async () => {
  const harnessed = harness();
  await harnessed.operations.commands[LANGUAGE_OPERATIONS.documentOpen](open({ text: "const a = 1;" }));
  assert.equal(documentInvocations(harnessed.invocations)[0].input.text, "const a = 1;");
});

// @covers language-intelligence: The server validates body-carried document text
test("a malformed document body is a validation or resource error and never reaches the session", async () => {
  const harnessed = harness();
  const run = (payload, body) => harnessed.operations.commands[LANGUAGE_OPERATIONS.documentOpen](open(payload, body));
  await assert.rejects(run({ text: "a" }, new TextEncoder().encode("b")), (error) => error.code === "validation");
  await assert.rejects(run({ text: "" }, new TextEncoder().encode("b")), (error) => error.code === "validation");
  await assert.rejects(run({}, Uint8Array.from([0xc3, 0x28])), (error) => error.code === "validation");
  await assert.rejects(run({}, new Uint8Array(MAX_LANGUAGE_DOCUMENT_BYTES + 1)), (error) => error.code === "resource");
  await assert.rejects(run({ text: 42 }), (error) => error.code === "validation");
  assert.deepEqual(documentInvocations(harnessed.invocations), []);
});

// @covers language-intelligence: The server validates body-carried document text
test("a body-carried document keeps a leading byte-order mark, as inline text does", async () => {
  const harnessed = harness();
  const text = `﻿${largeText()}`;
  await harnessed.operations.commands[LANGUAGE_OPERATIONS.documentOpen](open({}, new TextEncoder().encode(text)));
  assert.equal(documentInvocations(harnessed.invocations)[0].input.text, text);
});

test("a malformed change body is rejected like a malformed open body", async () => {
  const harnessed = harness();
  const change = (payload, body) =>
    harnessed.operations.commands[LANGUAGE_OPERATIONS.documentChange](
      command(LANGUAGE_OPERATIONS.documentChange, { projectId: "default", path: "main.ts", revision: 2, ...payload }, body),
    );
  await assert.rejects(change({ text: "a" }, new TextEncoder().encode("b")), (error) => error.code === "validation");
  await assert.rejects(change({}, Uint8Array.from([0xff])), (error) => error.code === "validation");
  await assert.rejects(change({}, new Uint8Array(MAX_LANGUAGE_DOCUMENT_BYTES + 1)), (error) => error.code === "resource");
  assert.deepEqual(documentInvocations(harnessed.invocations), []);
});

// @covers language-intelligence: Document text comes from the editor, project state from disk
test("closing a document in one connection preserves hover in another", async () => {
  let providerDocumentOpen = false;
  const { operations, invocations, sessions } = harness({
    result({ method }) {
      if (method === "language.document.open") providerDocumentOpen = true;
      if (method === "language.document.close") providerDocumentOpen = false;
      if (method === "language.hover") {
        return { contents: providerDocumentOpen ? "const a: 1" : null };
      }
      return { ok: true };
    },
  });
  const document = { projectId: "default", path: "main.ts", revision: 1 };
  const second = context();
  second.connectionId = "connection-b";
  const openDocument = operations.commands[LANGUAGE_OPERATIONS.documentOpen];
  const closeDocument = operations.commands[LANGUAGE_OPERATIONS.documentClose];

  try {
    await openDocument(open({ text: "const a = 1;" }));
    await openDocument({ ...open({ text: "const a = 1;" }), context: second });
    await closeDocument(command(LANGUAGE_OPERATIONS.documentClose, document));

    const hover = await operations.queries[LANGUAGE_OPERATIONS.hover]({
      ...query(LANGUAGE_OPERATIONS.hover, { ...document, position: { line: 0, character: 6 } }),
      context: second,
    });
    assert.equal(hover.contents, "const a: 1", "the second connection can hover without another edit");

    await closeDocument({ ...command(LANGUAGE_OPERATIONS.documentClose, document), context: second });
    assert.equal(invocations.filter(({ method }) => method === "language.document.close").length, 1);
  } finally {
    await sessions.shutdown();
  }
});

test("clearing diagnostics for a changed root drops only that project's queued events", async () => {
  const { adapter, advance, journal, sessions } = harness();
  const event = {
    languageServerId: "example.language:stub",
    path: "main.ts",
    diagnostics: [],
    isTruncated: false,
  };
  adapter.publishDiagnostics({ ...event, projectId: "default" });
  adapter.publishDiagnostics({ ...event, projectId: "other" });
  adapter.clearProjectDiagnostics("default");
  advance(5);

  const { events } = await journal.replay(0);
  assert.deepEqual(events.map(({ payload }) => payload.projectId), ["other"]);
  adapter.dispose();
  await sessions.shutdown();
});
