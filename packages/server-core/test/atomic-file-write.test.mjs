import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicTemporaryPath, saveSparseFile, writeFileAtomically } from "../dist/index.js";
import { applyPermissionBits, keptPermissionBits } from "../dist/fileService/atomicFileWrite.js";

// Issue #1029 / ADR-0204. Modes are POSIX; Windows has only a read-only bit.
const posix = { skip: process.platform === "win32" ? "POSIX file modes" : false };
const encode = (text) => new TextEncoder().encode(text);
process.umask(0o022);

async function folder(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "terminay-atomic-write-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const modeOf = async (target) => (await stat(target)).mode & 0o7777;

// @covers file-viewer: Saving keeps the file's mode
test("a replaced file keeps its permission bits past the umask, without setuid", posix, async (t) => {
  const root = await folder(t);
  for (const [name, mode, expected] of [["deploy.sh", 0o755, 0o755], ["shared.txt", 0o664, 0o664], ["private", 0o600, 0o600], ["suid", 0o4755, 0o755]]) {
    const target = path.join(root, name);
    await writeFile(target, "old");
    await chmod(target, mode);
    await writeFileAtomically(target, encode("new"));
    assert.equal(await readFile(target, "utf8"), "new");
    assert.equal((await modeOf(target)).toString(8), expected.toString(8), name);
  }
  assert.deepEqual((await readdir(root)).sort(), ["deploy.sh", "private", "shared.txt", "suid"]);
});

// @covers file-explorer-and-folder-tabs: Creating a file works for every name and gets the default mode
test("a new file gets the default mode for the umask, and a fixed mode wins over both", posix, async (t) => {
  const root = await folder(t);
  await writeFileAtomically(path.join(root, "new.txt"), encode("x"));
  assert.equal((await modeOf(path.join(root, "new.txt"))).toString(8), "644");
  await writeFileAtomically(path.join(root, "bundle.json"), encode("{}"), { mode: 0o600 });
  assert.equal((await modeOf(path.join(root, "bundle.json"))).toString(8), "600");
  await writeFile(path.join(root, "shared.json"), "{}");
  await chmod(path.join(root, "shared.json"), 0o644);
  await writeFileAtomically(path.join(root, "shared.json"), encode("{}"), { mode: 0o600 });
  assert.equal((await modeOf(path.join(root, "shared.json"))).toString(8), "600");
});

// @covers file-viewer: Atomic save on disk
// @covers file-explorer-and-folder-tabs: Creating a file works for every name and gets the default mode
test("a 255-byte name is created and replaced; the temporary name never depends on it", async (t) => {
  const root = await folder(t);
  const name = `${"n".repeat(251)}.txt`;
  assert.equal(Buffer.byteLength(name), 255);
  const target = path.join(root, name);
  await writeFileAtomically(target, encode("one"));
  await writeFileAtomically(target, encode("two"));
  assert.equal(await readFile(target, "utf8"), "two");
  assert.deepEqual(await readdir(root), [name]);
  const temporary = atomicTemporaryPath(target);
  assert.equal(path.dirname(temporary), root);
  assert.match(path.basename(temporary), /^\.terminay-[0-9a-f]{24}\.tmp$/);
});

// @covers file-viewer: A save never widens who can read the file
test("the temporary file of an existing target is owner-only while it is written", posix, async (t) => {
  const root = await folder(t);
  const target = path.join(root, "shared.txt");
  await writeFile(target, "old");
  await chmod(target, 0o664);
  // The helper checks its signal after creating the temporary file and before
  // writing; that is where the unfinished file is observed.
  const seen = [];
  const signal = {
    aborted: false,
    throwIfAborted() {
      seen.push(readdirSync(root).filter((name) => name.startsWith(".terminay-")).map((name) => statSync(path.join(root, name)).mode & 0o7777));
    },
  };
  await writeFileAtomically(target, encode("new"), { signal });
  assert.deepEqual(seen, [[], [], [0o600], [0o664]]);
  assert.equal((await modeOf(target)).toString(8), "664");
});

test("failures leave the target and no temporary file", async (t) => {
  const root = await folder(t);
  const target = path.join(root, "file.txt");
  await writeFile(target, "kept");

  // Aborted before the rename.
  const controller = new AbortController();
  let calls = 0;
  const signal = { get aborted() { return controller.signal.aborted; }, throwIfAborted() { calls += 1; if (calls === 4) controller.abort(); controller.signal.throwIfAborted(); } };
  await assert.rejects(writeFileAtomically(target, encode("lost"), { signal }));
  assert.equal(await readFile(target, "utf8"), "kept");
  assert.deepEqual(await readdir(root), ["file.txt"]);

  // A directory target fails before anything is written.
  await mkdir(path.join(root, "folder"));
  await assert.rejects(writeFileAtomically(path.join(root, "folder"), encode("x")), { code: "EISDIR" });
  assert.deepEqual((await readdir(root)).sort(), ["file.txt", "folder"]);

  // A target that is not a regular file (a FIFO here) fails before anything is written.
  if (process.platform !== "win32") {
    execFileSync("mkfifo", [path.join(root, "pipe")]);
    await assert.rejects(writeFileAtomically(path.join(root, "pipe"), encode("x")), { code: "EINVAL" });
    await rm(path.join(root, "pipe"));
  }

  // A stat failure other than a missing file fails before anything is written.
  await assert.rejects(writeFileAtomically(path.join(root, "file.txt", "child"), encode("x")), { code: "ENOTDIR" });
  assert.deepEqual((await readdir(root)).sort(), ["file.txt", "folder"]);
});

// @covers file-viewer: Saving keeps the file's mode
test("a sparse save keeps a group-writable file's mode past the umask", posix, async (t) => {
  const root = await folder(t);
  const target = path.join(root, "notes.txt");
  await writeFile(target, "one two three\n");
  await chmod(target, 0o664);
  const before = await stat(target);
  await saveSparseFile({
    edits: [{ start: 4, end: 7, dataBase64: Buffer.from("TWO").toString("base64") }],
    expectedIno: before.ino,
    expectedMtimeMs: before.mtimeMs,
    expectedSize: before.size,
    path: target,
    projectRoot: root,
  });
  assert.equal(await readFile(target, "utf8"), "one TWO three\n");
  assert.equal((await modeOf(target)).toString(8), "664");
  assert.deepEqual(await readdir(root), ["notes.txt"]);

  // setuid, setgid and sticky bits are not carried by a sparse save either.
  await chmod(target, 0o7755);
  const again = await stat(target);
  await saveSparseFile({
    edits: [{ start: 0, end: 3, dataBase64: Buffer.from("ONE").toString("base64") }],
    expectedIno: again.ino,
    expectedMtimeMs: again.mtimeMs,
    expectedSize: again.size,
    path: target,
    projectRoot: root,
  });
  assert.equal((await modeOf(target)).toString(8), "755");
});

// @covers file-viewer: A save never widens who can read the file
test("a replacement in another group gives that group no more than the old file gave others", () => {
  assert.equal(keptPermissionBits(0o100755, 20, 20).toString(8), "755");
  assert.equal(keptPermissionBits(0o4755, 20, 20).toString(8), "755");
  // alice:finance 0640 saved by bob:staff: staff could not read it before.
  assert.equal(keptPermissionBits(0o640, 20, 50).toString(8), "600");
  assert.equal(keptPermissionBits(0o664, 20, 50).toString(8), "644");
  assert.equal(keptPermissionBits(0o775, 20, 50).toString(8), "755");
  assert.equal(keptPermissionBits(0o604, 20, 50).toString(8), "604");
});

test("a filesystem that refuses the mode keeps its own; other chmod errors fail", async () => {
  const refusing = (code) => ({ chmod: async () => { throw Object.assign(new Error(code), { code }); } });
  for (const code of ["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]) await applyPermissionBits(refusing(code), 0o600);
  await assert.rejects(applyPermissionBits(refusing("EIO"), 0o600), { code: "EIO" });
});
