import test from "node:test";
import assert from "node:assert/strict";
import {
  MacroRepository,
  MacroRunner,
  MacroServiceError,
  normalizeMacro,
  normalizeMacroState,
  renderMacroTemplate,
} from "../dist/macroService/index.js";

const target = Object.freeze({ serverId: "server-1", projectId: "project-1", sessionId: "session-1" });

test("a stored secret step loads as unsupported and carries no secretId", () => {
  const macro = normalizeMacro({
    id: "deploy",
    title: "Deploy",
    template: "echo {{Environment}}",
    steps: [{ id: "s1", type: "secret", secretId: "api-token", value: "plaintext-secret" }],
  });
  assert.deepEqual(macro.steps[0], { id: "s1", type: "unsupported", sourceType: "secret" });
  assert.equal(JSON.stringify(macro).includes("api-token"), false);
  assert.equal(JSON.stringify(macro).includes("plaintext-secret"), false);
  // Normalizing again keeps the original type name rather than "unsupported".
  assert.deepEqual(normalizeMacro(macro).steps[0], macro.steps[0]);
});

// @covers macros: Unsupported steps are preserved and never run
test("an unknown step type does not fail the library", () => {
  const state = normalizeMacroState({
    schemaVersion: 2,
    macros: [
      { id: "odd", steps: [{ type: "teleport-somewhere-that-has-a-very-long-type-name", where: "x" }] },
      { id: "fine", steps: [{ type: "type", content: "echo ok" }] },
    ],
  });
  assert.equal(state.macros.length, 2);
  assert.equal(state.macros[0].steps[0].type, "unsupported");
  assert.equal(state.macros[0].steps[0].sourceType.length, 32);
  assert.equal("where" in state.macros[0].steps[0], false);
  assert.equal(state.macros[1].steps[0].type, "type");
});

// @covers macros: Server-owned revisioned macro persistence
// @covers macros: Template rendering is a data-only subset
// @covers macros: Wait step durations in seconds
test("macro normalization migrates template-only definitions", () => {

  const migrated = normalizeMacroState({ macros: [{ id: "legacy", template: "echo {{Name}}" }] });
  assert.equal(migrated.macros[0].steps[0].type, "type");
  assert.equal(migrated.macros[0].fields[0].name, "Name");
  const durationMigrated = normalizeMacro({ id: "wait", steps: [{ type: "wait_time", durationMs: 2500 }] });
  assert.equal(durationMigrated.steps[0].durationSeconds, "2.5");
  assert.equal(renderMacroTemplate("<% if (message === 'one') { %>first<% } else { %>second<% } %>", { message: "one" }), "first");
  assert.equal(renderMacroTemplate("<% if (message === 'one') { %>first<% } else { %>second<% } %>", { message: "two" }), "second");
  assert.throws(() => renderMacroTemplate("<% process.exit() %>", {}), /not allowed/);
});

test("macro normalization collapses duplicate persisted fields before enforcing limits", () => {
  const duplicateFields = Array.from({ length: 129 }, (_value, index) => ({
    id: `field-${index}`,
    name: "Environment",
    label: "Environment",
    type: "text",
  }));
  const state = normalizeMacroState({
    macros: [{ id: "deploy", template: "deploy {{Environment}}", fields: duplicateFields }],
  });

  assert.equal(state.macros[0].fields.length, 1);
  assert.equal(state.macros[0].fields[0].name, "Environment");
  assert.throws(
    () => normalizeMacro({
      id: "too-many-fields",
      fields: Array.from({ length: 129 }, (_value, index) => ({ name: `field_${index}` })),
    }),
    /macro field count exceeds the limit/,
  );
});

// @covers macros: Server-owned revisioned macro persistence
test("macro repository persists revisioned updates, rejects stale clients, and resets explicitly", async () => {
  let persisted;
  const repository = new MacroRepository({
    async load() { return persisted; },
    async commit(state) { persisted = state; },
  });
  const first = await repository.load();
  assert.equal(first.revision, 0);
  const created = await repository.upsert({ id: "hello", title: "Hello", steps: [{ type: "type", content: "echo hi" }] }, first.revision, "command-1");
  assert.equal(created.ok, true);
  const repeated = await repository.upsert({ id: "hello", title: "different", steps: [] }, first.revision, "command-1");
  assert.deepEqual(repeated, created);
  const stale = await repository.upsert({ id: "other", steps: [] }, first.revision);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.conflict.currentRevision, 1);
  const reset = await repository.reset(1);
  assert.equal(reset.ok, true);
  assert.equal(repository.state.macros.length, 0);
});

// @covers macros: Unsupported steps are preserved and never run
test("a macro with an unsupported step is rejected before any PTY write", async () => {
  const macro = normalizeMacro({
    id: "deploy",
    title: "Deploy",
    steps: [
      { type: "type", content: "sudo deploy" },
      { type: "key", key: "Enter" },
      { type: "secret", secretId: "api-token" },
      { type: "key", key: "Enter" },
    ],
  });
  const writes = [];
  const keys = [];
  let resolved = false;
  const runner = new MacroRunner();
  const result = await runner.run(macro, {
    target,
    async write(_candidate, bytes) { writes.push(Buffer.from(bytes).toString()); },
    async key(_candidate, key) { keys.push(key); },
    // A host that still offers a resolver is never asked.
    async resolveSecret() { resolved = true; return Buffer.from("secret-value"); },
  }, { authorization: { target, scope: "write" } });
  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "invalid_macro");
  assert.equal(result.bytesWritten, 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(keys, []);
  assert.equal(resolved, false);
});

// @covers macros: Template rendering is a data-only subset
test("a later unsupported template tag prevents all PTY input", async () => {
  const macro = normalizeMacro({
    id: "unsupported-tag",
    steps: [
      { type: "type", content: "sentinel text" },
      { type: "key", key: "Enter" },
      { type: "type", content: "<%= 1 + 2 %>" },
    ],
  });
  const input = [];
  const result = await new MacroRunner().run(macro, {
    target,
    write(_target, bytes) { input.push(new TextDecoder().decode(bytes)); },
    key(_target, key) { input.push(key); },
  }, { authorization: { target, scope: "write" } });

  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "invalid_macro");
  assert.deepEqual(input, []);
  assert.equal(result.bytesWritten, 0);
});

const invalidTemplateSteps = {
  "fixed wait": { type: "wait_time", durationSeconds: "<%= Delay + 1 %>" },
  "inactivity wait": { type: "wait_inactivity", durationSeconds: "<%= Delay + 1 %>" },
  "interpolation in a skipped branch": {
    type: "type",
    content: "<% if (mode === 'skip') { %><%= 1 + 2 %><% } %>",
  },
  "raw interpolation in a skipped else branch": {
    type: "type",
    content: "<% if (mode === 'render') { %>valid<% } else { %><%~ 1 + 2 %><% } %>",
  },
  "statement in a skipped branch": {
    type: "type",
    content: "<% if (mode === 'skip') { %><% 1 + 2 %><% } %>",
  },
  "nested condition in a skipped branch": {
    type: "type",
    content: "<% if (mode === 'skip') { %><% if (mode === other) { %>text<% } %><% } %>",
  },
  "orphan else": { type: "type", content: "<% } else { %>text" },
  "repeated else": {
    type: "type",
    content: "<% if (mode === 'skip') { %>one<% } else { %>two<% } else { %>three<% } %>",
  },
  "trailing code in an else tag": {
    type: "type",
    content: "<% if (mode === 'skip') { %>one<% } else { 1 + 2 %>two<% } %>",
  },
  "unmatched closing tag": { type: "type", content: "<% } %>" },
  "unterminated branch": { type: "type", content: "<% if (mode === 'skip') { %>text" },
};

for (const [description, step] of Object.entries(invalidTemplateSteps)) {
  // @covers macros: Template rendering is a data-only subset
  test(`invalid template in ${description} prevents all PTY input`, async () => {
    const macro = normalizeMacro({
      id: "invalid-template",
      fields: [{ name: "mode" }],
      steps: [
        { type: "type", content: "sentinel text" },
        { type: "key", key: "Enter" },
        { type: "wait_inactivity", durationSeconds: 1 },
        step,
      ],
    });
    const effects = [];
    const result = await new MacroRunner().run(macro, {
      target,
      write() { effects.push("write"); },
      key() { effects.push("key"); },
      waitForInactivity() { effects.push("wait"); },
    }, { authorization: { target, scope: "write" }, values: { mode: "render" } });

    assert.equal(result.status, "failed");
    assert.equal(result.errorCode, "invalid_macro");
    assert.deepEqual(effects, []);
    assert.equal(result.bytesWritten, 0);
  });
}

// @covers macros: Eta template syntax for type steps
// @covers macros: Template rendering is a data-only subset
test("a valid template renders branches and inserts field values verbatim", async () => {
  const macro = normalizeMacro({
    id: "valid-template",
    fields: [{ name: "mode" }, { name: "value" }],
    steps: [
      { type: "type", content: "sentinel text" },
      {
        type: "type",
        content: "<% if (mode === 'chosen') { %>"
          + "<% if (mode === 'other') { %>skipped<% } else { %>{literal} {{Field Name}} <%= value %><% } %>"
          + "<% } else { %>skipped<% } %>",
      },
      { type: "type", content: "literal opener <% without a closing delimiter" },
    ],
  });
  const value = "<%= 1 + 2 %> {{Other}}";
  const writes = [];
  const result = await new MacroRunner().run(macro, {
    target,
    write(_target, bytes) { writes.push(new TextDecoder().decode(bytes)); },
  }, { authorization: { target, scope: "write" }, values: { mode: "chosen", "Field Name": "label", value } });

  assert.equal(result.status, "completed");
  assert.deepEqual(writes, [
    "sentinel text",
    `{literal} label ${value}`,
    "literal opener <% without a closing delimiter",
  ]);
});

// @covers macros: Just-in-time rendering of type steps
test("field expansion exceeds the rendered string limit only when its step runs", async () => {
  const macro = normalizeMacro({
    id: "expansion-limit",
    fields: [{ name: "value" }],
    steps: [
      { type: "type", content: "earlier {{label}}" },
      { type: "type", content: "<%= value %><%= value %>" },
    ],
  });
  const writes = [];
  const result = await new MacroRunner({ maxStringBytes: 256 }).run(macro, {
    target,
    write(_target, bytes) { writes.push(new TextDecoder().decode(bytes)); },
  }, { authorization: { target, scope: "write" }, values: { label: "sentinel", value: "x".repeat(150) } });

  assert.equal(result.status, "failed");
  assert.equal(result.errorCode, "limit");
  assert.equal(result.stepIndex, 1);
  assert.deepEqual(writes, ["earlier sentinel"]);
});

// @covers macros: Bounded macro run execution
// @covers server-owned-workspace-state: Secret exposure limits
test("a macro run reads no vault entry", async () => {
  const macro = normalizeMacro({
    id: "everything",
    steps: [
      { type: "type", content: "deploy {{Environment}}" },
      { type: "key", key: "Enter" },
      { type: "wait_time", durationSeconds: "0" },
      { type: "wait_inactivity", durationSeconds: "0" },
      { type: "select_line" },
    ],
  });
  const vault = new Proxy({}, { get() { throw new Error("a macro run touched the vault"); } });
  const runner = new MacroRunner();
  const result = await runner.run(macro, {
    target,
    vault,
    write() {},
    key() {},
    waitForInactivity() {},
    resolveSecret() { throw new Error("a macro run asked for a secret"); },
  }, { authorization: { target, scope: "write" }, values: { Environment: "prod" } });
  assert.equal(result.status, "completed");
});

// @covers macros: Server ownership of macro execution
test("macro runner types rendered text and requires exact target authorization", async () => {
  const macro = normalizeMacro({
    id: "deploy",
    steps: [
      { type: "type", content: "deploy {{Environment}} " },
      { type: "key", key: "Enter" },
    ],
  });
  const writes = [];
  const keys = [];
  const runner = new MacroRunner({ maxOutputBytes: 128 });
  const result = await runner.run(macro, {
    target,
    authorize(candidate) { return candidate.serverId === target.serverId && candidate.projectId === target.projectId && candidate.sessionId === target.sessionId; },
    async write(candidate, bytes) { writes.push({ candidate, text: Buffer.from(bytes).toString() }); },
    async key(candidate, key) { keys.push({ candidate, key }); },
  }, { authorization: { target, scope: "write" }, values: { Environment: "prod" } });
  assert.equal(result.status, "completed");
  assert.deepEqual(writes.map((entry) => entry.text), ["deploy prod "]);
  assert.equal(keys[0].key, "Enter");

  await assert.rejects(
    () => runner.run(macro, { target, write() {} }, { authorization: { target: { ...target, sessionId: "other" }, scope: "write" } }),
    (error) => error instanceof MacroServiceError && error.code === "unauthorized_target",
  );
});

test("macro runner reports each step as it begins", async () => {
  const macro = normalizeMacro({
    id: "steps",
    steps: [
      { type: "type", content: "one" },
      { type: "key", key: "Enter" },
      { type: "wait_inactivity", durationSeconds: "0" },
    ],
  });
  const reported = [];
  const runner = new MacroRunner();
  const result = await runner.run(macro, { target, write() {}, key() {}, waitForInactivity() {} }, {
    authorization: { target, scope: "write" },
    onStep: (snapshot) => reported.push([snapshot.stepIndex, snapshot.status]),
  });
  assert.equal(result.status, "completed");
  assert.deepEqual(reported, [[0, "running"], [1, "running"], [2, "running"]]);
});

// @covers macros: Bounded macro run execution
test("macro runner bounds waits and cancellation without retaining completed runs", async () => {
  const macro = normalizeMacro({ id: "wait", steps: [{ type: "wait_time", durationSeconds: "5" }] });
  const runner = new MacroRunner({ maxDelayMs: 10_000 });
  const handle = runner.start(macro, { target, write() {} }, { authorization: { target, scope: "write" } });
  assert.equal(runner.running, 1);
  handle.cancel();
  const result = await handle.promise;
  assert.equal(result.status, "canceled");
  assert.equal(runner.running, 0);
  const tooLong = normalizeMacro({ id: "too-long", steps: [{ type: "wait_time", durationSeconds: "99" }] });
  const limited = new MacroRunner({ maxDelayMs: 100 });
  const failed = await limited.run(tooLong, { target, write() {} }, { authorization: { target, scope: "write" } });
  assert.equal(failed.status, "failed");
  assert.equal(failed.errorCode, "limit");
});

// @covers macros: Wait step durations in seconds
test("a wait step renders its duration from supported forms through the runner", async () => {
  const macro = normalizeMacro({
    id: "field-wait",
    steps: [
      2,
      "{Delay}",
      "{{Delay}}",
      "<%= Delay %>",
      "<% if (Delay === 2.5) { %>{ConditionalDelay}<% } else { %>{{Other Delay}}<% } %>",
    ].map((durationSeconds) => ({ type: "wait_inactivity", durationSeconds })),
  });
  assert.deepEqual(macro.fields.map(({ name }) => name), ["Delay", "ConditionalDelay", "Other Delay"]);
  const waits = [];
  const runner = new MacroRunner();
  const result = await runner.run(macro, {
    target,
    write() {},
    waitForInactivity(_target, milliseconds) { waits.push(milliseconds); },
  }, { authorization: { target, scope: "write" }, values: { Delay: 2.5, ConditionalDelay: 1.5, "Other Delay": 3 } });
  assert.equal(result.status, "completed");
  assert.deepEqual(waits, [2000, 2500, 2500, 2500, 1500]);
});

for (const type of ["wait_time", "wait_inactivity"]) {
  // @covers macros: Wait step durations in seconds
  test(`${type} parses its rendered duration when the step is reached`, async () => {
    const macro = normalizeMacro({
      id: "invalid-wait-value",
      fields: [{ name: "Delay" }],
      steps: [{ type: "type", content: "sentinel text" }, { type, durationSeconds: "<%= Delay %>" }],
    });
    const writes = [];
    const result = await new MacroRunner().run(macro, {
      target,
      write(_target, bytes) { writes.push(new TextDecoder().decode(bytes)); },
      waitForInactivity() { assert.fail("an invalid duration must not schedule a wait"); },
    }, { authorization: { target, scope: "write" }, values: { Delay: "invalid duration" } });

    assert.equal(result.status, "failed");
    assert.equal(result.errorCode, "invalid_macro");
    assert.equal(result.stepIndex, 1);
    assert.deepEqual(writes, ["sentinel text"]);
  });
}

// @covers macros: Bounded macro run execution
// @covers macros: Wait step durations in seconds
test("macro runner uses the server inactivity wait and bounds output and concurrency", async () => {
  const inactivity = normalizeMacro({ id: "inactivity", steps: [{ type: "wait_inactivity", durationSeconds: "2" }] });
  const waits = [];
  const runner = new MacroRunner({ maxConcurrentRuns: 1, maxOutputBytes: 4 });
  const result = await runner.run(inactivity, {
    target,
    write() {},
    waitForInactivity(_target, milliseconds) { waits.push(milliseconds); },
  }, { authorization: { target, scope: "write" } });
  assert.equal(result.status, "completed");
  assert.deepEqual(waits, [2000]);

  const output = normalizeMacro({ id: "output", steps: [{ type: "type", content: "x".repeat(1025) }] });
  const bounded = await runner.run(output, { target, write() {} }, { authorization: { target, scope: "write" } });
  assert.equal(bounded.status, "failed");
  assert.equal(bounded.errorCode, "limit");

  const longWait = normalizeMacro({ id: "concurrent", steps: [{ type: "wait_time", durationSeconds: "5" }] });
  const handle = runner.start(longWait, { target, write() {} }, { authorization: { target, scope: "write" } });
  assert.throws(
    () => runner.start(longWait, { target, write() {} }, { authorization: { target, scope: "write" } }),
    (error) => error instanceof MacroServiceError && error.code === "limit",
  );
  handle.cancel();
  await handle.promise;
});

// @covers macros: Launching-client disconnect policy
test("macro runner applies cancel or continue policy when the launching connection disconnects", async () => {
  const wait = normalizeMacro({ id: "disconnect", steps: [{ type: "wait_time", durationSeconds: "5" }] });
  const runner = new MacroRunner({ maxDelayMs: 10_000 });
  const cancelHandle = runner.start(wait, { target, write() {} }, {
    authorization: { target, scope: "write" },
    launcherId: "connection-cancel",
    disconnectPolicy: "cancel",
  });
  runner.launcherDisconnected("connection-cancel");
  assert.equal((await cancelHandle.promise).status, "canceled");

  const continueMacro = normalizeMacro({ id: "continue", steps: [{ type: "type", content: "done" }] });
  const continueHandle = runner.start(continueMacro, { target, write() {} }, {
    authorization: { target, scope: "write" },
    launcherId: "connection-continue",
    disconnectPolicy: "continue",
  });
  runner.launcherDisconnected("connection-continue");
  assert.equal((await continueHandle.promise).status, "completed");
});

test("duplicate and empty category names are dropped", () => {
  const state = normalizeMacroState({
    schemaVersion: 2,
    categories: ["  Deploy  ", "deploy", "", 7, "x".repeat(65), "bad\u0007name", "Review"],
    macros: [],
  });
  assert.deepEqual(state.categories, ["Deploy", "Review"]);
});

test("a macro in an unknown category has none", () => {
  const state = normalizeMacroState({
    schemaVersion: 2,
    categories: ["Deploy"],
    macros: [
      { id: "a", title: "A", category: "deploy", steps: [] },
      { id: "b", title: "B", category: "Gone", steps: [] },
    ],
  });
  // A case-only difference resolves to the listed name.
  assert.equal(state.macros[0].category, "Deploy");
  assert.equal(state.macros[1].category, "");
});

// @covers macros: Macro categories
test("an empty category persists across a commit", async () => {
  let persisted;
  const repository = new MacroRepository({
    async load() { return persisted; },
    async commit(state) { persisted = state; },
  });
  await repository.load();
  const saved = await repository.replace([{ id: "a", title: "A", category: "Used", steps: [] }], 0, undefined, ["Used", "Empty"]);
  assert.equal(saved.ok, true);
  assert.deepEqual(persisted.categories, ["Used", "Empty"]);
  const reopened = new MacroRepository({ async load() { return persisted; }, async commit() {} });
  assert.deepEqual((await reopened.load()).categories, ["Used", "Empty"]);

  // A client that knows nothing about categories cannot erase them.
  const legacy = await repository.replace([{ id: "a", title: "A", category: "Used", steps: [] }]);
  assert.deepEqual(legacy.state.categories, ["Used", "Empty"]);
  assert.equal(legacy.state.macros[0].category, "Used");

  // An upsert naming an unlisted category lands with none.
  const upserted = await repository.upsert({ id: "b", title: "B", category: "Nowhere", steps: [] });
  assert.equal(upserted.state.macros.find((macro) => macro.id === "b").category, "");

  const reset = await repository.reset();
  assert.deepEqual(reset.state.categories, []);
});

test("version 1 state gains prefix categories once", () => {
  const v1 = {
    schemaVersion: 1,
    revision: 4,
    macros: [
      { id: "1", title: "pr:create", steps: [] },
      { id: "2", title: "pr:create-and-green", steps: [] },
      { id: "3", title: "spec:create", steps: [] },
      { id: "4", title: "Say thing", steps: [] },
      { id: "5", title: ":odd", steps: [] },
    ],
  };
  const migrated = normalizeMacroState(v1);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.revision, 4);
  assert.deepEqual(migrated.categories, ["pr"]);
  assert.deepEqual(migrated.macros.map((macro) => macro.category), ["pr", "pr", "", "", ""]);

  // Once at the current version nothing is derived again, even after the user
  // has emptied the list and a shared prefix still exists.
  assert.deepEqual(normalizeMacroState(migrated), migrated);
  const cleared = normalizeMacroState({ ...migrated, categories: [], macros: migrated.macros.map((macro) => ({ ...macro, category: "" })) });
  assert.deepEqual(cleared.categories, []);
});

// @covers macros: Server-owned revisioned macro persistence
test("two saves overlapping one disk write do not both succeed at the same revision", async () => {
  let stored;
  const repository = new MacroRepository({
    load: async () => stored,
    commit: async (state) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      stored = structuredClone(state);
    },
  });
  await repository.load();

  const results = await Promise.all([
    repository.upsert({ id: "phone" }, 0),
    repository.upsert({ id: "desktop" }, 0),
  ]);

  const saved = results.filter((result) => result.ok);
  assert.deepEqual(
    saved.map((result) => result.revision),
    [1],
    "only one save may report success at revision 1",
  );
  assert.equal(results.find((result) => !result.ok).conflict.currentRevision, 1);
  assert.deepEqual(stored.macros.map((macro) => macro.id), ["phone"]);
});

function memoryBackend(initial) {
  const backend = {
    stored: initial,
    loads: 0,
    load: async () => {
      backend.loads += 1;
      return backend.stored;
    },
    commit: async (state) => {
      await new Promise((resolve) => setImmediate(resolve));
      backend.stored = structuredClone(state);
    },
  };
  return backend;
}

const storedIds = (backend) => backend.stored.macros.map((macro) => macro.id);

// @covers macros: Server-owned revisioned macro persistence
test("overlapping saves without an expected revision are all kept", async () => {
  const backend = memoryBackend();
  const repository = new MacroRepository(backend);

  const results = await Promise.all([repository.upsert({ id: "phone" }), repository.upsert({ id: "desktop" })]);

  assert.deepEqual(results.map((result) => result.revision), [1, 2]);
  assert.deepEqual(storedIds(backend), ["phone", "desktop"]);
  assert.equal(backend.loads, 1);
});

// @covers macros: Server-owned revisioned macro persistence
test("a command repeated while it is being written is applied once", async () => {
  const backend = memoryBackend();
  const commit = backend.commit;
  let commits = 0;
  backend.commit = async (state) => {
    commits += 1;
    await commit(state);
  };
  const repository = new MacroRepository(backend);

  const [first, second] = await Promise.all([
    repository.upsert({ id: "phone" }, 0, "command-1"),
    repository.upsert({ id: "phone" }, 0, "command-1"),
  ]);

  assert.deepEqual(second, first);
  assert.equal(commits, 1);
});

// @covers macros: Server-owned revisioned macro persistence
test("a save that is rejected or cannot be written does not stop later saves", async () => {
  const backend = memoryBackend();
  const commit = backend.commit;
  let failures = 1;
  backend.commit = async (state) => {
    if (failures-- > 0) throw new Error("disk full");
    await commit(state);
  };
  const repository = new MacroRepository(backend);

  const unwritten = repository.upsert({ id: "lost" });
  const invalid = repository.apply({ command: { type: "nonsense" } });
  const later = repository.upsert({ id: "kept" }, 0);

  await assert.rejects(unwritten, /disk full/);
  await assert.rejects(invalid, /unknown macro command/);
  assert.equal((await later).revision, 1);
  assert.deepEqual(storedIds(backend), ["kept"]);
});

// @covers macros: Server-owned revisioned macro persistence
test("a save during the normalising write of a load is applied after it", async () => {
  const backend = memoryBackend({ macros: [{ id: "old", template: "echo" }] });
  const commit = backend.commit;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let commits = 0;
  backend.commit = async (state) => {
    commits += 1;
    if (commits === 1) await held;
    await commit(state);
  };
  const repository = new MacroRepository(backend);

  const loading = repository.load();
  await new Promise((resolve) => setImmediate(resolve));
  const saving = repository.upsert({ id: "new" });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(commits, 1, "the save waits for the load's write");
  release();
  await Promise.all([loading, saving]);

  assert.deepEqual(storedIds(backend), ["old", "new"]);
  assert.equal(backend.loads, 1);
});

// @covers macros: Server-owned revisioned macro persistence
test("a load whose normalising write fails is tried again", async () => {
  const backend = memoryBackend({ macros: [{ id: "old", template: "echo" }] });
  const commit = backend.commit;
  let failures = 1;
  backend.commit = async (state) => {
    if (failures-- > 0) throw new Error("disk full");
    await commit(state);
  };
  const repository = new MacroRepository(backend);

  await assert.rejects(repository.load(), /disk full/);
  assert.throws(() => repository.state, /not loaded/);
  assert.equal((await repository.load()).macros[0].id, "old");
  assert.equal(backend.loads, 2);
});

// @covers macros: Server-owned revisioned macro persistence
test("overlapping loads share one read, and a failed read is tried again", async () => {
  const backend = memoryBackend();
  const load = backend.load;
  let failures = 1;
  backend.load = async () => {
    const stored = await load();
    if (failures-- > 0) throw new Error("unreadable");
    return stored;
  };
  const repository = new MacroRepository(backend);

  const failed = [repository.load(), repository.load()];
  for (const attempt of failed) await assert.rejects(attempt, /unreadable/);
  assert.equal(backend.loads, 1);

  await Promise.all([repository.load(), repository.load()]);
  assert.equal(backend.loads, 2);
});
