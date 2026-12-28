import assert from "node:assert/strict";
import test from "node:test";
import {
  createOperationDispatcher,
  createSettingsOperationRegistry,
  OrderedEventJournal,
  ServerSettingsRepository,
} from "../dist/index.js";

const context = {
  connectionId: "settings-connection",
  clientId: "settings-client",
  authScope: "write",
  signal: new AbortController().signal,
};

// @covers server-runtime-and-protocol: Connection-scoped concurrent command idempotency
test("settings updates can reuse a command ID across connections", async () => {
  let persisted;
  const repository = new ServerSettingsRepository({
    load: async () => persisted,
    commit: async (state) => { persisted = structuredClone(state); },
  });
  const journal = new OrderedEventJournal();
  const dispatcher = createOperationDispatcher(createSettingsOperationRegistry(repository, journal).operations);
  const update = (connectionId, expectedRevision, scrollback) => dispatcher.command({
    envelope: {
      type: "command",
      commandId: "save-1",
      correlationId: "save-1-response",
      operation: "settings.update",
      payload: { settings: { scrollback } },
      expectedRevision,
    },
    body: new Uint8Array(),
    context: { ...context, connectionId },
  });

  const first = await update("desktop", 0, 7000);
  assert.equal(first.ok, true);
  assert.equal(first.revision, 1);
  const second = await update("phone", 1, 8000);
  assert.equal(second.ok, true);
  assert.equal(second.revision, 2);
  assert.equal(second.result.settings.scrollback, 8000);
  assert.equal(persisted.settings.scrollback, 8000);
  assert.deepEqual(journal.replay(0).events.map((event) => event.payload.revision), [1, 2]);
});

// @covers server-owned-workspace-state: A retried server setting update is applied once
test("a settings update retried while committing is applied once on its connection", async () => {
  const commitStarted = Promise.withResolvers();
  const finishCommit = Promise.withResolvers();
  const commits = [];
  const repository = new ServerSettingsRepository({
    load: async () => undefined,
    async commit(state) {
      commits.push(state.revision);
      commitStarted.resolve();
      await finishCommit.promise;
    },
  });
  const journal = new OrderedEventJournal();
  const dispatcher = createOperationDispatcher(createSettingsOperationRegistry(repository, journal).operations);
  const submit = (correlationId) => dispatcher.command({
    envelope: {
      type: "command",
      commandId: "save-1",
      correlationId,
      operation: "settings.update",
      payload: { settings: { scrollback: 7000 } },
      expectedRevision: 0,
    },
    body: new Uint8Array(),
    context,
  });

  const original = submit("original");
  await commitStarted.promise;
  const retry = submit("retry");
  finishCommit.resolve();

  const [saved, replay] = await Promise.all([original, retry]);
  assert.equal(saved.ok, true);
  assert.equal(saved.revision, 1);
  assert.deepEqual(replay, { ...saved, correlationId: "retry" });
  assert.deepEqual(commits, [1]);
  assert.deepEqual(journal.replay(0).events.map((event) => event.event), ["settings.changed"]);
});

test("settings protocol exposes revisioned state and publishes committed changes", async () => {
  let persisted;
  const repository = new ServerSettingsRepository({
    load: async () => persisted,
    commit: async (state) => { persisted = structuredClone(state); },
  });
  const journal = new OrderedEventJournal();
  const registry = createSettingsOperationRegistry(repository, journal);
  const dispatcher = createOperationDispatcher(registry.operations);

  const initial = await dispatcher.query({
    envelope: { type: "query", queryId: "settings-get", operation: "settings.get", payload: {} },
    body: new Uint8Array(),
    context,
  });
  assert.equal(initial.envelope.ok, true);
  assert.equal(initial.envelope.result.revision, 0);

  const updated = await dispatcher.command({
    envelope: {
      type: "command",
      commandId: "settings-update",
      correlationId: "settings-update-correlation",
      operation: "settings.update",
      payload: { settings: { scrollback: 7000 } },
      expectedRevision: 0,
    },
    body: new Uint8Array(),
    context,
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.revision, 1);
  assert.equal(updated.result.settings.scrollback, 7000);
  assert.deepEqual(journal.replay(0).events.map((event) => event.event), ["settings.changed"]);

  const conflict = await dispatcher.command({
    envelope: {
      type: "command",
      commandId: "settings-conflict",
      correlationId: "settings-conflict-correlation",
      operation: "settings.reset",
      payload: {},
      expectedRevision: 0,
    },
    body: new Uint8Array(),
    context,
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "conflict");
  assert.equal(repository.revision, 1);
});
