import test from "node:test";
import assert from "node:assert/strict";
import { LanguageSessionManager } from "../dist/index.js";

const firstConnection = { connectionId: "connection-a", signal: new AbortController().signal };
const secondConnection = { connectionId: "connection-b", signal: new AbortController().signal };

function contribution(id = "stub") {
  return { id, displayName: "Stub", languageIds: ["typescript"], fileExtensions: [".ts"] };
}

function bridge(options = {}) {
  const calls = [];
  const diagnosticsListeners = new Set();
  const exitListeners = new Set();
  const stateListeners = new Set();
  const provider = {
    extensionId: "example.language",
    languageServerId: "example.language:stub",
    contribution: contribution(),
  };
  return {
    calls,
    provider,
    emitDiagnostics: (notification) => {
      for (const listener of diagnosticsListeners) listener(notification);
    },
    emitExit: (exit) => {
      for (const listener of exitListeners) listener(exit);
    },
    emitState: (status) => {
      for (const listener of stateListeners) listener(status);
    },
    languageServersFor: (selector) =>
      selector === ".ts" || selector === "typescript" ? [provider] : [],
    async invokeLanguage(extensionId, invocation) {
      calls.push({ extensionId, method: invocation.method, input: invocation.input });
      if (options.fail?.(invocation) === true) throw new Error("language server refused");
      return options.result?.(invocation) ?? { ok: true };
    },
    onLanguageDiagnostics(listener) {
      diagnosticsListeners.add(listener);
      return () => diagnosticsListeners.delete(listener);
    },
    onLanguageSessionExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
    onHostStateChanged(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
  };
}

function manager(extensions, overrides = {}) {
  return new LanguageSessionManager({
    extensions,
    projectRoot: async (projectId) => `/tmp/projects/${projectId}`,
    ...overrides,
  });
}

function idleClock() {
  let now = 0;
  const timers = new Set();
  return {
    options: {
      now: () => now,
      idleMs: 500,
      schedule(callback) {
        timers.add(callback);
        return callback;
      },
      cancelSchedule: (callback) => timers.delete(callback),
    },
    async advanceIdlePeriod() {
      now += 500;
      for (const callback of [...timers]) {
        timers.delete(callback);
        callback();
      }
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

// @covers language-intelligence: Language sessions are per project and language, shared and idle-reaped
test("one session serves every client of a project and language", async () => {
  const extensions = bridge();
  const sessions = manager(extensions);
  await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
  await sessions.openDocument("default", "b.ts", "typescript", "const b = 2;", 1, secondConnection);
  await sessions.positionRequest("default", "a.ts", "language.hover", { line: 0, character: 0 });
  const starts = extensions.calls.filter((call) => call.method === "language.session.start");
  assert.equal(starts.length, 1);
  assert.equal(starts[0].input.languageServerId, "stub");
  assert.equal(starts[0].input.projectRoot, "/tmp/projects/default");
  assert.deepEqual(sessions.states(), [
    {
      projectId: "default",
      languageServerId: "example.language:stub",
      state: "ready",
      openDocuments: 2,
    },
  ]);
  await sessions.shutdown();
});

// @covers language-intelligence: Language sessions are per project and language, shared and idle-reaped
test("an idle session with nothing open is reaped", async () => {
  const extensions = bridge();
  const clock = idleClock();
  const sessions = manager(extensions, clock.options);
  await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
  await sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
  await clock.advanceIdlePeriod();
  assert.ok(extensions.calls.some((call) => call.method === "language.session.stop"));
  assert.deepEqual(sessions.states(), []);
  await sessions.shutdown();
});

// @covers language-intelligence: Language sessions are per project and language, shared and idle-reaped
test("a request beyond the session cap returns a typed unavailable outcome", async () => {
  const extensions = bridge();
  const sessions = manager(extensions, { maxSessions: 1 });
  await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
  const failure = await sessions
    .openDocument("second", "a.ts", "typescript", "const a = 1;", 1, firstConnection)
    .then(() => undefined, (error) => error);
  assert.equal(failure.code, "unavailable");
  assert.match(failure.message, /capacity/u);
  assert.equal(extensions.calls.filter((call) => call.method === "language.session.start").length, 1);
  await sessions.shutdown();
});

// @covers language-intelligence: Session failure degrades quietly
test("a session that cannot start is unavailable rather than retried on every keystroke", async () => {
  const extensions = bridge({ fail: (invocation) => invocation.method === "language.session.start" });
  const sessions = manager(extensions, { failureCooldownMs: 60_000 });
  await assert.rejects(
    sessions.positionRequest("default", "a.ts", "language.hover", { line: 0, character: 0 }),
    // The reason a client sees is from a fixed vocabulary: the failure text can
    // name host paths and never crosses the wire.
    /launch-failed/u,
  );
  await assert.rejects(
    sessions.positionRequest("default", "a.ts", "language.hover", { line: 0, character: 0 }),
  );
  assert.equal(extensions.calls.filter((call) => call.method === "language.session.start").length, 1);
  assert.equal(sessions.describe("default", "a.ts").state, "unavailable");
  await sessions.shutdown();
});

test("capabilities report no provider without an error and start on first ask", async () => {
  const extensions = bridge();
  const sessions = manager(extensions);
  assert.deepEqual(sessions.describe("default", "notes.md"), { state: "none" });
  const first = sessions.describe("default", "a.ts");
  assert.equal(first.state, "starting");
  assert.equal(first.languageServerId, "example.language:stub");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sessions.describe("default", "a.ts").state, "ready");
  await sessions.shutdown();
});

test("diagnostics are attributed to the project and revision of their session", async () => {
  const events = [];
  const extensions = bridge();
  const sessions = manager(extensions, { onDiagnostics: (event) => events.push(event) });
  await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 7, firstConnection);
  const sessionId = extensions.calls[0].input.sessionId;
  extensions.emitDiagnostics({
    sessionId,
    path: "a.ts",
    diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, severity: "error", message: "bad" }],
    isTruncated: false,
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].projectId, "default");
  assert.equal(events[0].revision, 7);
  assert.equal(events[0].languageServerId, "example.language:stub");
  await sessions.shutdown();
});

test("an extension that stops ends its sessions", async () => {
  const extensions = bridge();
  const sessions = manager(extensions);
  await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
  extensions.emitState({ extensionId: "example.language", state: "quarantined", consecutiveCrashes: 5 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sessions.states(), []);
  await sessions.shutdown();
});

test("a session that is still starting is told to stop rather than orphaned", async () => {
  let release = () => {};
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const extensions = bridge();
  const started = extensions.invokeLanguage.bind(extensions);
  extensions.invokeLanguage = async (extensionId, invocation) => {
    if (invocation.method === "language.session.start") await gate;
    return started(extensionId, invocation);
  };
  const sessions = manager(extensions);
  // `describe` starts a session fire-and-forget; shutdown lands mid-start.
  assert.equal(sessions.describe("default", "a.ts").state, "starting");
  const shutdown = sessions.shutdown();
  release();
  await shutdown;
  assert.ok(
    extensions.calls.some((call) => call.method === "language.session.stop"),
    "a starting session must still be stopped",
  );
  assert.deepEqual(sessions.states(), []);
});

// @covers language-intelligence: Document text comes from the editor, project state from disk
test("changes acquire a hold and repeated opens and non-holder closes are idempotent", async () => {
  const extensions = bridge({
    fail: ({ input }) => input.text === "rejected",
  });
  const sessions = manager(extensions);
  const closes = () => extensions.calls.filter(({ method }) => method === "language.document.close");

  try {
    await sessions.changeDocument("default", "a.ts", "const a = 1;", 1, firstConnection);
    assert.equal(extensions.calls[1].method, "language.document.open");
    assert.equal(extensions.calls[1].input.languageId, "typescript");
    await assert.rejects(sessions.openDocument("default", "a.ts", "typescript", "rejected", 1, secondConnection), /refused/);
    await assert.rejects(sessions.changeDocument("default", "a.ts", "rejected", 1, secondConnection), /refused/);
    await sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
    assert.equal(closes().length, 1);

    await sessions.openDocument("default", "a.ts", "typescript", "const a = 2;", 2, firstConnection);
    await sessions.openDocument("default", "a.ts", "typescript", "const a = 2;", 2, firstConnection);
    await sessions.closeDocument("default", "a.ts", secondConnection.connectionId);
    assert.equal(closes().length, 1);
    await sessions.changeDocument("default", "a.ts", "const a = 3;", 2, secondConnection);
    await sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
    await sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
    assert.equal(closes().length, 1);
    await sessions.closeDocument("default", "a.ts", secondConnection.connectionId);
    assert.equal(closes().length, 2);
    assert.equal(sessions.states()[0].openDocuments, 0);
  } finally {
    await sessions.shutdown();
  }
});

// @covers language-intelligence: Document text comes from the editor, project state from disk
test("disconnect releases documents in each project even when one provider close fails", async () => {
  const extensions = bridge({
    fail: ({ method, input }) => method === "language.document.close" && input.path === "b.ts",
  });
  const clock = idleClock();
  const sessions = manager(extensions, clock.options);
  try {
    await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
    await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, secondConnection);
    await sessions.openDocument("default", "b.ts", "typescript", "const b = 1;", 1, firstConnection);
    await sessions.openDocument("second", "a.ts", "typescript", "const a = 2;", 1, firstConnection);

    await sessions.closeConnection(firstConnection.connectionId);
    const closes = extensions.calls.filter(({ method }) => method === "language.document.close");
    assert.deepEqual(closes.map(({ input }) => input.path).sort(), ["a.ts", "b.ts"]);
    const starts = extensions.calls.filter(({ method }) => method === "language.session.start");
    assert.equal(closes.find(({ input }) => input.path === "a.ts").input.sessionId, starts[1].input.sessionId);
    assert.deepEqual(sessions.states().map(({ openDocuments }) => openDocuments), [1, 0]);
    await clock.advanceIdlePeriod();
    assert.deepEqual(sessions.states().map(({ projectId }) => projectId), ["default"]);
    await sessions.closeConnection(secondConnection.connectionId);
    assert.equal(sessions.states()[0].openDocuments, 0);
    await clock.advanceIdlePeriod();
    assert.deepEqual(sessions.states(), []);
  } finally {
    await sessions.shutdown();
  }
});

for (const release of ["close", "disconnect"]) {
  // @covers language-intelligence: Document text comes from the editor, project state from disk
  test(`${release} waits for an in-flight change to settle`, async () => {
    const controller = new AbortController();
    const connection = { ...firstConnection, signal: controller.signal };
    const updateStarted = Promise.withResolvers();
    const finishUpdate = Promise.withResolvers();
    const extensions = bridge({
      result({ method }) {
        if (method !== "language.document.change") return undefined;
        updateStarted.resolve();
        return finishUpdate.promise;
      },
    });
    const sessions = manager(extensions);
    const closes = () => extensions.calls.filter(({ method }) => method === "language.document.close");

    try {
      await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, connection);
      const changing = sessions.changeDocument("default", "a.ts", "const a = 2;", 2, connection);
      await updateStarted.promise;
      let updateResult = changing;
      if (release === "disconnect") {
        updateResult = assert.rejects(changing, { name: "AbortError" });
        controller.abort();
      }
      const closing = release === "disconnect"
        ? sessions.closeConnection(connection.connectionId)
        : sessions.closeDocument("default", "a.ts", connection.connectionId);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(closes().length, 0);
      finishUpdate.resolve();
      await Promise.all([updateResult, closing]);
      assert.equal(closes().length, 1);
      assert.equal(sessions.states()[0].openDocuments, 0);
    } finally {
      finishUpdate.resolve();
      await sessions.shutdown();
    }
  });
}

for (const release of ["close", "disconnect"]) {
  // @covers language-intelligence: Document text comes from the editor, project state from disk
  test(`${release} during startup leaves the session eligible for idle reaping`, async () => {
    const starting = Promise.withResolvers();
    const finishStartup = Promise.withResolvers();
    const extensions = bridge({
      result({ method }) {
        if (method !== "language.session.start") return undefined;
        starting.resolve();
        return finishStartup.promise;
      },
    });
    const clock = idleClock();
    const sessions = manager(extensions, clock.options);
    const controller = new AbortController();
    try {
      const opening = sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, {
        connectionId: firstConnection.connectionId,
        signal: controller.signal,
      });
      await starting.promise;
      let result = opening;
      if (release === "disconnect") {
        result = assert.rejects(opening, { name: "AbortError" });
        controller.abort();
      }
      const closing = release === "disconnect"
        ? sessions.closeConnection(firstConnection.connectionId)
        : sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
      finishStartup.resolve();
      await Promise.all([result, closing]);
      const expected = release === "disconnect"
        ? ["language.session.start"]
        : ["language.session.start", "language.document.open", "language.document.close"];
      assert.deepEqual(extensions.calls.map(({ method }) => method), expected);

      await clock.advanceIdlePeriod();
      assert.deepEqual(extensions.calls.map(({ method }) => method), [...expected, "language.session.stop"]);
      assert.deepEqual(sessions.states(), []);
    } finally {
      finishStartup.resolve();
      await sessions.shutdown();
    }
  });
}

// @covers language-intelligence: Document text comes from the editor, project state from disk
test("an aborted update on a shared document leaves ownership with its existing holder", async () => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const extensions = bridge({
    result({ method }) {
      if (method !== "language.document.change") return undefined;
      started.resolve();
      return finish.promise;
    },
  });
  const controller = new AbortController();
  const sessions = manager(extensions);
  const closes = () => extensions.calls.filter(({ method }) => method === "language.document.close");

  try {
    await sessions.openDocument("default", "a.ts", "typescript", "const a = 1;", 1, firstConnection);
    const changeResult = assert.rejects(
      sessions.changeDocument("default", "a.ts", "const a = 2;", 2, {
        ...secondConnection,
        signal: controller.signal,
      }),
      { name: "AbortError" },
    );
    await started.promise;
    controller.abort();
    finish.resolve();
    await changeResult;
    assert.equal(closes().length, 0);
    assert.equal(sessions.states()[0].openDocuments, 1);
    await sessions.closeDocument("default", "a.ts", firstConnection.connectionId);
    assert.equal(closes().length, 1);
    assert.equal(sessions.states()[0].openDocuments, 0);
  } finally {
    finish.resolve();
    await sessions.shutdown();
  }
});

test("retiring a project detaches all providers while startup and requests drain", async () => {
  const extensions = bridge();
  const javascript = {
    ...extensions.provider,
    languageServerId: "example.language:javascript",
    contribution: contribution("javascript"),
  };
  const select = extensions.languageServersFor;
  extensions.languageServersFor = (selector) => selector === ".js" ? [javascript] : select(selector);
  const starting = Promise.withResolvers();
  const finishStart = Promise.withResolvers();
  const querying = Promise.withResolvers();
  const finishQuery = Promise.withResolvers();
  const invoke = extensions.invokeLanguage;
  extensions.invokeLanguage = async (extensionId, invocation) => {
    const result = await invoke(extensionId, invocation);
    if (invocation.method === "language.session.start" && invocation.input.languageServerId === "javascript") {
      starting.resolve();
      await finishStart.promise;
    }
    if (invocation.method === "language.hover") {
      querying.resolve();
      await finishQuery.promise;
    }
    return result;
  };

  const diagnostics = [];
  const sessions = manager(extensions, { onDiagnostics: (event) => diagnostics.push(event) });
  try {
    await sessions.openDocument("default", "a.ts", "typescript", "a", 1, firstConnection);
    const query = sessions.positionRequest("default", "a.ts", "language.hover", { line: 0, character: 0 });
    const queryRejected = assert.rejects(query, { code: "unavailable" });
    const open = sessions.openDocument("default", "b.js", "javascript", "b", 1, firstConnection);
    const openRejected = assert.rejects(open, { code: "unavailable" });
    await Promise.all([querying.promise, starting.promise]);

    const retiring = sessions.closeProject("default", "project root changed");
    assert.deepEqual(sessions.states(), []);
    const oldSessionIds = extensions.calls.filter(({ method }) => method === "language.session.start")
      .map(({ input }) => input.sessionId);
    extensions.emitDiagnostics({ sessionId: oldSessionIds[0], path: "a.ts", diagnostics: [], isTruncated: false });
    assert.deepEqual(diagnostics, []);

    await sessions.openDocument("default", "new.ts", "typescript", "new file", 1, firstConnection);
    finishStart.resolve();
    finishQuery.resolve();
    await Promise.all([retiring, queryRejected, openRejected]);
    const stoppedSessionIds = extensions.calls.filter(({ method }) => method === "language.session.stop")
      .map(({ input }) => input.sessionId);
    assert.deepEqual(stoppedSessionIds.sort(), oldSessionIds.sort());
    assert.equal(sessions.states().length, 1);
  } finally {
    finishStart.resolve();
    finishQuery.resolve();
    await sessions.shutdown();
  }
});
