import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { ServerSettingsRepository } from "../dist/settings/index.js";

/** A backend whose commits take real time, like a durable fsync'd write. */
function slowBackend() {
  const backend = {
    persisted: undefined,
    commits: [],
    async load() { return backend.persisted; },
    async commit(state) {
      await delay(10);
      backend.commits.push(state.revision);
      backend.persisted = structuredClone(state);
    },
  };
  return backend;
}

// @covers server-owned-workspace-state: Server setting updates are applied in turn
test("concurrent settings updates are applied in turn, so none is lost", async () => {
  const backend = slowBackend();
  const repository = new ServerSettingsRepository(backend);
  const loaded = await repository.load();

  const [first, second] = await Promise.all([
    repository.set("shell.program", "/bin/fish"),
    repository.set("shell.extraArgs", "--login"),
  ]);

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.revision, loaded.revision + 1);
  assert.equal(second.revision, loaded.revision + 2);
  assert.deepEqual(backend.commits, [loaded.revision + 1, loaded.revision + 2]);
  for (const state of [repository.state, backend.persisted]) {
    assert.equal(state.revision, loaded.revision + 2);
    assert.equal(state.settings.shell.program, "/bin/fish");
    assert.equal(state.settings.shell.extraArgs, "--login");
  }
});

// @covers server-owned-workspace-state: Server setting updates are applied in turn
test("two clients racing on the same revision get one success and one conflict", async () => {
  const backend = slowBackend();
  const repository = new ServerSettingsRepository(backend);
  const loaded = await repository.load();

  const [first, second] = await Promise.all([
    repository.set("shell.program", "/bin/fish", loaded.revision),
    repository.set("shell.extraArgs", "--login", loaded.revision),
  ]);

  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.conflict.currentRevision, loaded.revision + 1);
  assert.equal(repository.state.settings.shell.program, "/bin/fish");
});

// @covers server-owned-workspace-state: Server setting updates are applied in turn
test("a failed commit does not block the settings updates queued behind it", async () => {
  const backend = slowBackend();
  const repository = new ServerSettingsRepository(backend);
  const loaded = await repository.load();
  const commit = backend.commit;
  let failNext = true;
  backend.commit = async (state) => {
    if (failNext) {
      failNext = false;
      await delay(5);
      throw new Error("disk full");
    }
    return commit(state);
  };

  const [failed, succeeded] = await Promise.allSettled([
    repository.set("shell.program", "/bin/fish"),
    repository.set("shell.extraArgs", "--login"),
  ]);

  assert.equal(failed.status, "rejected");
  assert.equal(succeeded.status, "fulfilled");
  assert.equal(succeeded.value.ok, true);
  assert.equal(succeeded.value.revision, loaded.revision + 1);
  assert.equal(repository.state.settings.shell.program, loaded.settings.shell.program);
  assert.equal(repository.state.settings.shell.extraArgs, "--login");
});

// @covers server-owned-workspace-state: A retried server setting update is applied once
test("a command retried while the original is queued is applied once", async () => {
  const backend = slowBackend();
  const repository = new ServerSettingsRepository(backend);
  const loaded = await repository.load();

  const [first, retry] = await Promise.all([
    repository.set("shell.program", "/bin/fish", undefined, "cmd-1"),
    repository.set("shell.program", "/bin/fish", undefined, "cmd-1"),
  ]);

  assert.equal(first.ok, true);
  assert.deepEqual(retry, first);
  assert.deepEqual(backend.commits, [loaded.revision + 1]);
});

/** A backend holding legacy settings, so the first load migrates them. */
function legacyBackend() {
  const calls = [];
  const backend = {
    calls,
    persisted: { shell: { program: "/bin/zsh" } },
    async load() { calls.push("load"); await delay(5); return structuredClone(backend.persisted); },
    async backup() { calls.push("backup"); await delay(5); },
    async commit(state) { calls.push("commit"); await delay(5); backend.persisted = structuredClone(state); },
  };
  return backend;
}

// @covers server-owned-workspace-state: Server settings are loaded once
test("settings first needed by several requests at once are loaded and migrated once", async () => {
  const backend = legacyBackend();
  const repository = new ServerSettingsRepository(backend);

  const [first, second, applied] = await Promise.all([
    repository.load(),
    repository.load(),
    repository.set("shell.extraArgs", "--login"),
  ]);

  assert.deepEqual(backend.calls.slice(0, 3), ["load", "backup", "commit"]);
  assert.equal(backend.calls.filter((call) => call === "load").length, 1);
  assert.equal(backend.calls.filter((call) => call === "backup").length, 1);
  assert.deepEqual(second, first);
  assert.equal(applied.ok, true);
  assert.equal(applied.revision, first.revision + 1);
  assert.equal(repository.state.settings.shell.program, "/bin/zsh");
  assert.equal(repository.state.settings.shell.extraArgs, "--login");
});

// @covers server-owned-workspace-state: Server settings are loaded once
test("a failed migration commit leaves settings unloaded so the next load retries", async () => {
  const backend = legacyBackend();
  const commit = backend.commit;
  backend.commit = async () => { throw new Error("disk full"); };
  const repository = new ServerSettingsRepository(backend);

  await assert.rejects(repository.load(), /disk full/);
  assert.throws(() => repository.state, /not loaded/);

  backend.commit = commit;
  const loaded = await repository.load();
  assert.equal(loaded.settings.shell.program, "/bin/zsh");
  assert.equal(backend.calls.filter((call) => call === "load").length, 2);
});

test("a load that finishes after an update has committed returns the update's revision", async () => {
  const backend = legacyBackend();
  let releaseAudit;
  let auditStarted;
  const auditRunning = new Promise((resolve) => { auditStarted = resolve; });
  backend.audit = () => { auditStarted(); return new Promise((resolve) => { releaseAudit = resolve; }); };
  const repository = new ServerSettingsRepository(backend);

  const loading = repository.load();
  await auditRunning; // the migration is committed; its audit is still running
  const applied = await repository.set("shell.extraArgs", "--login");
  releaseAudit();
  const loaded = await loading;

  assert.equal(applied.ok, true);
  assert.equal(loaded.revision, applied.revision);
  assert.equal(loaded.settings.shell.extraArgs, "--login");
});

test("a failed audit after a committed migration is not recorded as a failed migration", async () => {
  const backend = legacyBackend();
  const audits = [];
  backend.audit = async (outcome) => {
    audits.push(outcome.ok);
    if (outcome.ok) throw new Error("audit log full");
  };
  const repository = new ServerSettingsRepository(backend);

  await assert.rejects(repository.load(), /audit log full/);
  assert.deepEqual(audits, [true]);
  assert.equal(repository.state.settings.shell.program, "/bin/zsh");
});
