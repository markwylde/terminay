import assert from "node:assert/strict";
import test from "node:test";
import { serialize } from "node:v8";
import { CommandOutcomes } from "../dist/commandOutcomes.js";
import { MacroRepository } from "../dist/macroService/repository.js";
import { ServerSettingsRepository } from "../dist/settings/repository.js";

const backend = { async load() {}, async commit() {} };

const repositories = [
  {
    name: "macro",
    create: (storage = backend) => new MacroRepository(storage),
    save: (repository, index, revision, commandId, content = "payload".repeat(500) + index) => repository.upsert(
      { id: "one", steps: [{ type: "type", content }] },
      revision,
      commandId,
    ),
  },
  {
    name: "settings",
    create: (storage = backend) => new ServerSettingsRepository(storage),
    save: (repository, index, revision, commandId, value = `--opt=${index}`) =>
      repository.set("shell.extraArgs", value, revision, commandId),
  },
];

for (const { name, create, save } of repositories) {
  // @covers server-owned-workspace-state: Remembered command outcomes are bounded in size
  test(`${name} repository evicts old outcomes after repeated edits and replays a recent save`, async () => {
    const repository = create();
    let recent;
    for (let index = 0; index < 600; index++) {
      recent = await save(repository, index, index, `cmd-${index}`);
      assert.equal(recent.ok, true);
    }

    await save(repository, 600, 600, "cmd-600");
    assert.deepEqual(await save(repository, 599, 599, "cmd-599"), recent);
    assert.equal(repository.revision, 601);

    const oldest = await save(repository, 0, 0, "cmd-0");
    assert.equal(oldest.ok, false, "the first command's success should have been evicted");
    assert.equal(oldest.conflict.currentRevision, 601);
    assert.equal(repository.revision, 601);
  });
}

for (const { name, create, save } of repositories) {
  test(`${name} repository keeps exactly 512 small outcomes and evicts in insertion order`, async () => {
    const repository = create();
    const first = await save(repository, 0, 0, "first");
    for (let index = 1; index < 512; index++) {
      const conflict = await save(repository, index, 0, `conflict-${index}`);
      assert.equal(conflict.ok, false);
    }
    assert.deepEqual(await save(repository, 0, 0, "first"), first);
    await save(repository, 512, 0, "conflict-512");
    await save(repository, 513, 1, "next-success");

    const recent = await save(repository, 512, 0, "conflict-512");
    assert.equal(recent.conflict.currentRevision, 1);
    const oldest = await save(repository, 0, 0, "first");
    assert.equal(oldest.conflict.currentRevision, 2);
    const evictedConflict = await save(repository, 1, 0, "conflict-1");
    assert.equal(evictedConflict.conflict.currentRevision, 2);
  });

  test(`${name} repository evicts by bytes before reaching the count limit`, async () => {
    const repository = create();
    const first = await save(repository, 0, 1, "old-conflict");
    assert.equal(first.conflict.currentRevision, 0);
    let recent;
    for (let index = 0; index < 100; index++) {
      const value = "漢".repeat(5400) + index;
      recent = await save(repository, index, index, `large-${index}`, value);
      assert.equal(recent.ok, true);
    }
    await save(repository, 100, 100, undefined);

    assert.deepEqual(await save(repository, 99, 99, "large-99", "changed"), recent);
    assert.equal((await save(repository, 0, 0, "large-0")).conflict.currentRevision, 101);
    assert.equal((await save(repository, 0, 1, "old-conflict")).conflict.currentRevision, 101);
  });

  test(`${name} repository skips caching an oversized ID without displacing an earlier outcome`, async () => {
    const repository = create();
    const first = await save(repository, 0, 0, "first");
    const oversizedId = "😀".repeat(262_145);
    const large = await save(repository, 1, 1, oversizedId);
    assert.equal(large.ok, true);
    assert.deepEqual(await save(repository, 0, 0, "first"), first);
    assert.equal((await save(repository, 1, 1, oversizedId)).conflict.currentRevision, 2);
  });

  test(`${name} repository handles duplicates queued during a failed write`, async () => {
    let commits = 0;
    const repository = create({
      ...backend,
      async commit() {
        if (++commits === 1) throw new Error("backend write failed");
      },
    });
    const failed = save(repository, 0, 0, "first");
    const queued = save(repository, 0, 0, "first");
    const duplicate = save(repository, 0, 0, "first");

    await assert.rejects(failed, /backend write failed/);
    const success = await queued;
    assert.equal(success.ok, true);
    assert.deepEqual(await duplicate, success);
    assert.equal(commits, 2);
    assert.equal(repository.revision, 1);
  });

  test(`${name} repository isolates replays and retries a failed write by the same ID`, async () => {
    let commits = 0;
    const repository = create({
      ...backend,
      async commit() {
        if (++commits === 2) throw new Error("backend write failed");
      },
    });
    let notifications = 0;
    repository.onChange?.(() => { notifications++; });

    const first = await save(repository, 0, 0, "first");
    const firstSnapshot = structuredClone(first);
    first.state.revision = 42;
    await assert.rejects(save(repository, 1, 1, "second"), /backend write failed/);

    if (repository instanceof ServerSettingsRepository) {
      const peek = repository.commandOutcome("first");
      assert.deepEqual(peek, firstSnapshot);
      peek.state.revision = 43;
      assert.equal(repository.commandOutcome("second"), undefined);
    }

    const replay = await save(repository, 0, 0, "first");
    assert.deepEqual(replay, firstSnapshot);
    replay.state.revision = 44;
    assert.deepEqual(await save(repository, 0, 0, "first"), firstSnapshot);
    assert.equal(commits, 2);

    assert.equal((await save(repository, 1, 1, "second")).ok, true);
    assert.equal(commits, 3);
    assert.equal(repository.revision, 2);
    if (repository instanceof ServerSettingsRepository) assert.equal(notifications, 2);
  });
}

test("one recorded outcome can use the whole byte budget after FIFO eviction", () => {
  const outcomes = new CommandOutcomes();
  const value = { ok: true };
  const idSize = 1024 * 1024 - serialize(value).byteLength;
  const exact = "e".repeat(idSize);

  outcomes.remember("first", value);
  outcomes.remember("second", value);
  outcomes.remember(`${exact}!`, value);
  assert.deepEqual(outcomes.get("first"), value);
  assert.deepEqual(outcomes.get("second"), value);
  assert.equal(outcomes.get(`${exact}!`), undefined);

  outcomes.remember(exact, value);
  assert.equal(outcomes.get("first"), undefined);
  assert.equal(outcomes.get("second"), undefined);
  assert.deepEqual(outcomes.get(exact), value);

  outcomes.remember(exact, { ok: false });
  assert.deepEqual(outcomes.get(exact), value);
});

test("an oversized macro snapshot is committed and leaves earlier retries available", async () => {
  const repository = new MacroRepository(backend);
  const first = await repository.upsert({ id: "one", steps: [] }, 0, "first");
  const largeMacro = {
    id: "one",
    steps: Array.from({ length: 80 }, (_, index) => ({
      id: `step-${index}`,
      type: "type",
      content: "payload".repeat(2200),
    })),
  };

  const large = await repository.upsert(largeMacro, 1, "large");
  assert.equal(large.ok, true);
  assert.equal(large.state.macros[0].steps.length, 80);
  assert.deepEqual(await repository.upsert({ id: "one" }, 0, "first"), first);
  assert.equal((await repository.upsert(largeMacro, 1, "large")).conflict.currentRevision, 2);
});

test("an oversized settings snapshot is committed and leaves earlier retries available", async () => {
  const repository = new ServerSettingsRepository(backend);
  const first = await repository.set("shell.extraArgs", "--first", 0, "first");
  const widgets = Array.from({ length: 80 }, (_, index) => ({
    id: `widget-${index}`,
    content: "payload".repeat(2200),
  }));
  const large = await repository.set("homeDashboard.widgets", widgets, 1, "large");
  assert.equal(large.ok, true);
  assert.deepEqual(large.state.settings.homeDashboard.widgets, widgets);
  assert.equal(repository.commandOutcome("large"), undefined);
  assert.deepEqual(repository.commandOutcome("first"), first);
  assert.equal((await repository.set("homeDashboard.widgets", widgets, 1, "large")).conflict.currentRevision, 2);
});
