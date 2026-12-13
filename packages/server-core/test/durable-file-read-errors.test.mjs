import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  isStateReadError,
  loadCanonicalStateSync,
  loadRebuildableStateSync,
  loadSecretStateSync,
  observeRebuiltState,
  readStateFileSync,
  takeStateRecoveryNotices,
} from "../dist/index.js";
import { storageFailure } from "../dist/storageFailure.js";

// A failed read is not corrupt content (#746). EMFILE, EIO and EACCES say
// nothing about the bytes on disk, so they must never move a file aside,
// restore an older copy, or reset a secret store.

const fsCjs = createRequire(import.meta.url)("node:fs");
const root = () => mkdtempSync(join(tmpdir(), "terminay-durable-read-"));
const json = (value) => JSON.stringify(value);
const corruptCopies = (directory) => readdirSync(directory).filter((entry) => entry.includes(".corrupt-"));

/** Make every readFileSync of `path` fail with `code`, as a full descriptor
 * table or a failing disk would, until the returned restore is called. */
function failReadsOf(path, code) {
  const original = fsCjs.readFileSync;
  fsCjs.readFileSync = function (file, ...rest) {
    if (String(file) === path) {
      const error = new Error(`${code}: simulated failure, open '${path}'`);
      error.code = code;
      throw error;
    }
    return original.call(this, file, ...rest);
  };
  syncBuiltinESMExports();
  return () => {
    fsCjs.readFileSync = original;
    syncBuiltinESMExports();
  };
}

/** Run `read` while `path` fails with `code`; return what it threw. */
function readWhileFailing(path, code, read) {
  const restore = failReadsOf(path, code);
  try {
    read();
  } catch (error) {
    return error;
  } finally {
    restore();
  }
  return undefined;
}

const devices = [{ id: "phone", token: "t-1" }];

/** The load failed with a read error that carries the original cause. */
function assertReadError(thrown, code, message) {
  assert.equal(isStateReadError(thrown), true, message);
  assert.equal(thrown.readCode, code);
  assert.equal(thrown.cause?.code, code);
}

for (const code of ["EMFILE", "EIO", "EACCES"]) {
  test(`${code} reading a secret store throws and leaves the store in place`, () => {
    takeStateRecoveryNotices();
    const directory = root();
    const target = join(directory, "remote-devices.v1.json");
    writeFileSync(target, json(devices));
    const thrown = readWhileFailing(target, code, () => loadSecretStateSync(target, "paired devices"));
    assert.deepEqual(corruptCopies(directory), [], "nothing is moved aside");
    assert.deepEqual(takeStateRecoveryNotices(), [], "no secret-reset notice");
    assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), devices, "every paired device is kept");
    assertReadError(thrown, code, "the read error reaches the caller");
    assert.deepEqual(loadSecretStateSync(target, "paired devices"), devices, "the next read succeeds");
  });

  // @covers server-runtime-and-protocol: A failed read is not corrupt state
  test(`${code} reading canonical state throws and never rolls back to the previous copy`, () => {
    takeStateRecoveryNotices();
    const directory = root();
    const target = join(directory, "server-settings.v1.json");
    writeFileSync(target, json({ version: 2 }));
    writeFileSync(`${target}.previous`, json({ version: 1 }));
    const thrown = readWhileFailing(target, code, () => loadCanonicalStateSync(target, "server-settings"));
    assert.deepEqual(corruptCopies(directory), [], "nothing is moved aside");
    assert.deepEqual(takeStateRecoveryNotices(), [], "no restored notice");
    assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), { version: 2 }, "the current save is not rolled back");
    assertReadError(thrown, code, "the read error reaches the caller");
    const direct = readWhileFailing(target, code, () => readStateFileSync(target, { kind: "canonical", acceptFresh: true }));
    assert.deepEqual(corruptCopies(directory), [], "starting fresh does not move it aside either");
    assertReadError(direct, code);
  });

  // @covers server-runtime-and-protocol: A failed read is not corrupt state
  test(`${code} reading the previous copy of a missing canonical file throws and keeps it`, () => {
    const directory = root();
    const target = join(directory, "macros.json");
    writeFileSync(`${target}.previous`, json({ version: 1 }));
    const thrown = readWhileFailing(`${target}.previous`, code, () => readStateFileSync(target, { kind: "canonical", acceptFresh: true }));
    assert.deepEqual(corruptCopies(directory), [], "the previous copy is not moved aside");
    assert.equal(existsSync(`${target}.previous`), true);
    assertReadError(thrown, code, "the read error reaches the caller");
  });

  test(`${code} reading rebuildable state throws and does not report a rebuild`, () => {
    const seen = [];
    observeRebuiltState((store) => seen.push(store));
    const directory = root();
    const target = join(directory, "holder.json");
    writeFileSync(target, json({ pid: 1 }));
    const thrown = readWhileFailing(target, code, () => loadRebuildableStateSync(target, "session holder record"));
    observeRebuiltState(undefined);
    assert.deepEqual(corruptCopies(directory), [], "the record is not moved aside");
    assert.deepEqual(seen, [], "no rebuild is reported");
    assertReadError(thrown, code, "the read error reaches the caller");
  });
}

test("a real permission error on a secret store does not revoke paired devices", { skip: process.platform === "win32" || process.getuid?.() === 0 }, () => {
  takeStateRecoveryNotices();
  const directory = root();
  const target = join(directory, "remote-devices.v1.json");
  writeFileSync(target, json(devices));
  chmodSync(target, 0o000);
  let thrown;
  try {
    loadSecretStateSync(target, "paired devices");
  } catch (error) {
    thrown = error;
  }
  for (const entry of readdirSync(directory)) chmodSync(join(directory, entry), 0o600);
  assert.deepEqual(corruptCopies(directory), [], "the device list is not moved aside");
  assert.deepEqual(takeStateRecoveryNotices(), [], "no secret-reset notice");
  assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), devices);
  assertReadError(thrown, "EACCES");
  const named = storageFailure(thrown, directory);
  assert.equal(named?.code, "unavailable", "storage failure reporting names the system cause");
  assert.equal(named?.retryable, false);
});

for (const acceptFresh of [false, true]) {
  test(`a corrupt target whose previous copy cannot be read is left in place (acceptFresh ${acceptFresh})`, () => {
    takeStateRecoveryNotices();
    const directory = root();
    const target = join(directory, "macros.json");
    writeFileSync(target, Buffer.alloc(64));
    writeFileSync(`${target}.previous`, json({ version: 1 }));
    const thrown = readWhileFailing(`${target}.previous`, "EIO", () => readStateFileSync(target, { kind: "canonical", acceptFresh }));
    assert.deepEqual(corruptCopies(directory), [], "neither file is moved aside");
    assert.equal(readFileSync(target).length, 64);
    assert.deepEqual(takeStateRecoveryNotices(), []);
    assertReadError(thrown, "EIO");
  });
}

test("a read error names no path and keeps the path for the host", () => {
  const directory = root();
  const target = join(directory, "remote-devices.v1.json");
  writeFileSync(target, json(devices));
  const thrown = readWhileFailing(target, "EMFILE", () => loadSecretStateSync(target, "paired devices"));
  assert.equal(thrown.message.includes(directory), false);
  assert.equal(thrown.statePath, target);
  assert.equal(thrown.code, "state_read_failed");
});
