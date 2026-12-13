import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  SETTINGS_SCHEMA_VERSION,
  ServerSettingsRepository,
  settingsMigrationBackupPath,
  writeSettingsMigrationBackup,
} from "../dist/settings/index.js";

const fsPromises = createRequire(import.meta.url)("node:fs/promises");

const POSIX = process.platform !== "win32";

async function dataRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "terminay-migration-backup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

const read = async (path) => readFile(path, "utf8");
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

test("a backup is named by the source's schema version and revision", () => {
  const file = "/data/settings.v1.json";
  assert.equal(
    settingsMigrationBackupPath(file, { schemaVersion: 2, revision: 7 }),
    "/data/settings.v1.json.pre-migration.schema-2.revision-7.json",
  );
  assert.equal(
    settingsMigrationBackupPath(file, { shell: { program: "/bin/sh" } }),
    "/data/settings.v1.json.pre-migration.schema-none.revision-none.json",
  );
  for (const malformed of [-1, 1.5, "2", "../x", Number.NaN, 2 ** 60, null, {}])
    assert.equal(
      settingsMigrationBackupPath(file, { schemaVersion: malformed, revision: malformed }),
      "/data/settings.v1.json.pre-migration.schema-none.revision-none.json",
      String(malformed),
    );
  assert.equal(
    settingsMigrationBackupPath(file, { schemaVersion: 0, revision: 0 }),
    "/data/settings.v1.json.pre-migration.schema-0.revision-0.json",
  );
  assert.equal(
    settingsMigrationBackupPath(file, { schemaVersion: 2 }),
    "/data/settings.v1.json.pre-migration.schema-2.revision-none.json",
  );
  assert.equal(
    settingsMigrationBackupPath(file, { revision: 4 }),
    "/data/settings.v1.json.pre-migration.schema-none.revision-4.json",
  );
  for (const source of [null, [1, 2], "text", 3, undefined])
    assert.equal(
      settingsMigrationBackupPath(file, source),
      "/data/settings.v1.json.pre-migration.schema-none.revision-none.json",
    );
});

// @covers server-owned-workspace-state: Every settings migration keeps its own backup
test("each migration keeps its own backup and an earlier one is never changed", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "nested", "settings.v1.json");
  const first = { shell: { program: "/bin/sh" } };
  const second = { schemaVersion: 2, revision: 7, settings: { convertEol: true } };

  const firstPath = await writeSettingsMigrationBackup(file, first);
  const secondPath = await writeSettingsMigrationBackup(file, second);

  assert.equal(firstPath, `${file}.pre-migration.schema-none.revision-none.json`);
  assert.equal(secondPath, `${file}.pre-migration.schema-2.revision-7.json`);
  assert.equal(await read(firstPath), JSON.stringify(first));
  assert.equal(await read(secondPath), JSON.stringify(second));
  if (POSIX) {
    assert.equal((await stat(join(root, "nested"))).mode & 0o777, 0o700);
    assert.equal((await stat(firstPath)).mode & 0o777, 0o600);
    assert.equal((await stat(secondPath)).mode & 0o777, 0o600);
  }
  // No temporary files are left behind.
  assert.deepEqual((await readdir(join(root, "nested"))).sort(), [
    "settings.v1.json.pre-migration.schema-2.revision-7.json",
    "settings.v1.json.pre-migration.schema-none.revision-none.json",
  ]);
});

// @covers server-owned-workspace-state: Every settings migration keeps its own backup
test("a retried migration finds its own backup and writes no duplicate", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const source = { schemaVersion: 2, revision: 3, settings: { fontSize: 14 } };
  const path = await writeSettingsMigrationBackup(file, source);
  assert.equal(await writeSettingsMigrationBackup(file, source), path);
  assert.deepEqual(await readdir(root), [
    "settings.v1.json.pre-migration.schema-2.revision-3.json",
  ]);
});

test("a different source with the same schema and revision is kept beside the first", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const original = { schemaVersion: 2, revision: 3, settings: { fontSize: 14 } };
  const other = { schemaVersion: 2, revision: 3, settings: { fontSize: 18 } };
  const third = { schemaVersion: 2, revision: 3, settings: { fontSize: 20 } };

  const originalPath = await writeSettingsMigrationBackup(file, original);
  const otherPath = await writeSettingsMigrationBackup(file, other);
  const thirdPath = await writeSettingsMigrationBackup(file, third);

  assert.equal(otherPath, `${file}.pre-migration.schema-2.revision-3.${digest(other)}.json`);
  assert.equal(thirdPath, `${file}.pre-migration.schema-2.revision-3.${digest(third)}.json`);
  assert.equal(await read(originalPath), JSON.stringify(original));
  assert.equal(await read(otherPath), JSON.stringify(other));
  assert.equal(await read(thirdPath), JSON.stringify(third));
  if (POSIX) assert.equal((await stat(otherPath)).mode & 0o777, 0o600);
  // Retrying the second source reuses its digest-named backup.
  assert.equal(await writeSettingsMigrationBackup(file, other), otherPath);
  assert.equal((await readdir(root)).length, 3);
});

test("a torn backup under the plain name is kept and the source goes beside it", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const source = { schemaVersion: 2, revision: 4 };
  const plain = settingsMigrationBackupPath(file, source);
  await writeFile(plain, Buffer.alloc(12));
  const path = await writeSettingsMigrationBackup(file, source);
  assert.notEqual(path, plain);
  assert.equal(await read(path), JSON.stringify(source));
  assert.deepEqual(await readFile(plain), Buffer.alloc(12));
});

test("a damaged digest-named backup stops the migration", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const source = { schemaVersion: 2, revision: 5, settings: { a: 1 } };
  const plain = settingsMigrationBackupPath(file, source);
  await writeFile(plain, JSON.stringify({ different: true }));
  await writeFile(
    `${file}.pre-migration.schema-2.revision-5.${digest(source)}.json`,
    "damaged",
  );
  await assert.rejects(
    writeSettingsMigrationBackup(file, source),
    /does not hold the content its name was derived from/,
  );
});

test("an existing backup that cannot be read stops the migration", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const source = { schemaVersion: 2, revision: 6 };
  // A directory where the backup should be: reading it fails with EISDIR.
  await mkdir(settingsMigrationBackupPath(file, source));
  await assert.rejects(writeSettingsMigrationBackup(file, source), { code: "EISDIR" });
});

test("a backup that cannot be written stops the migration", { skip: !POSIX || process.getuid?.() === 0 }, async (t) => {
  const root = await dataRoot(t);
  const locked = join(root, "locked");
  await mkdir(locked, { mode: 0o500 });
  try {
    await assert.rejects(
      writeSettingsMigrationBackup(join(locked, "settings.v1.json"), { schemaVersion: 2 }),
      { code: "EACCES" },
    );
  } finally {
    await chmod(locked, 0o700);
  }
});

test("without hard links the backup is still created exclusively and kept on retry", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const source = { schemaVersion: 2, revision: 8 };
  const link = fsPromises.link;
  // A filesystem with no hard links (Windows reports EISDIR on FAT/exFAT).
  fsPromises.link = async () => {
    throw Object.assign(new Error("no hard links"), { code: "EISDIR" });
  };
  syncBuiltinESMExports();
  try {
    const path = await writeSettingsMigrationBackup(file, source);
    assert.equal(path, settingsMigrationBackupPath(file, source));
    assert.equal(await read(path), JSON.stringify(source));
    if (POSIX) assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.equal(await writeSettingsMigrationBackup(file, source), path);
    assert.deepEqual(await readdir(root), ["settings.v1.json.pre-migration.schema-2.revision-8.json"]);
  } finally {
    fsPromises.link = link;
    syncBuiltinESMExports();
  }
});

test("a failed backup leaves the stored settings unmigrated, and a later load migrates them", async (t) => {
  const root = await dataRoot(t);
  const file = join(root, "settings.v1.json");
  const stored = { schemaVersion: 2, revision: 9, cursor: "9", settings: { convertEol: true }, secretReferences: {} };
  const commits = [];
  const repository = () =>
    new ServerSettingsRepository({
      load: async () => structuredClone(stored),
      backup: (source) => writeSettingsMigrationBackup(file, source),
      commit: async (state) => {
        commits.push(state);
      },
    });
  const obstruction = settingsMigrationBackupPath(file, stored);
  await mkdir(obstruction);
  await assert.rejects(repository().load(), { code: "EISDIR" });
  assert.equal(commits.length, 0);

  await rmdir(obstruction);
  const state = await repository().load();
  assert.equal(state.schemaVersion, SETTINGS_SCHEMA_VERSION);
  assert.equal(commits.length, 1);
  assert.equal(await read(obstruction), JSON.stringify(stored));
});
