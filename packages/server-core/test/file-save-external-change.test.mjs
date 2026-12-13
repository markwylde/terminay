import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, realpath, rename, rm, stat, lstat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CanonicalProjectPathResolver, FILE_OPERATIONS, FileSession, ServerFileAdapter } from "../dist/index.js";
import { storageFailure } from "../dist/storageFailure.js";

const encode = (text) => new TextEncoder().encode(text);
const auth = (scope = "read") => ({ scope, projectId: "project-a", serverId: "server-a" });

const toPathStat = (value) => ({
  isDirectory: value.isDirectory(),
  isFile: value.isFile(),
  isSymbolicLink: value.isSymbolicLink(),
  size: value.size,
  mtimeMs: value.mtimeMs,
  mode: value.mode,
});

/** Real-disk storage shaped like the standalone and desktop hosts' storage:
 * their stat, and their temporary-file-then-rename atomicWrite. */
const diskStorage = {
  realpath: (target) => realpath(target),
  stat: async (target) => toPathStat(await stat(target)),
  lstat: async (target) => toPathStat(await lstat(target)),
  readRange: async (target, offset, length) => (await readFile(target)).subarray(offset, offset + length),
  readFile: async (target) => new Uint8Array(await readFile(target)),
  atomicWrite: async (target, bytes) => {
    const temporary = `${target}.terminay-${randomBytes(12).toString("hex")}`;
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  },
};

async function project(initial) {
  const projectRoot = await realpath(await mkdtemp(path.join(tmpdir(), "terminay-save-external-")));
  const filePath = path.join(projectRoot, "notes.txt");
  await writeFile(filePath, initial);
  const adapter = new ServerFileAdapter({
    serverId: "server-a",
    projects: {
      "project-a": { projectId: "project-a", resolver: new CanonicalProjectPathResolver(projectRoot, diskStorage), storage: diskStorage },
    },
  });
  return { adapter, filePath, projectRoot };
}

/** Another writer (an agent, `git checkout`) replaces the file the way most
 * tools do: a new file renamed over the path. No watch event reaches the
 * session before the save. */
async function rewriteExternally(filePath, text) {
  const temporary = `${filePath}.external`;
  await writeFile(temporary, text);
  await rename(temporary, filePath);
}

// @covers file-viewer: Save checks the disk it replaces
test("a save refuses to overwrite a file rewritten on disk since the session read it", async () => {
  const { adapter, filePath, projectRoot } = await project("original\n");
  try {
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    const edited = await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("my local edit\n"), expectedDraftRevision: 0 });
    assert.equal(edited.ok, true);

    await rewriteExternally(filePath, "the agent's rewrite\n");

    const saved = await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId });
    assert.equal(await readFile(filePath, "utf8"), "the agent's rewrite\n", "the save overwrote the external change");
    assert.equal(saved.ok, false, "the save reported success over an external change");
    assert.equal(saved.error.code, "save_precondition");

    const metadata = await adapter.metadata({ authorization: auth(), sessionId: opened.sessionId });
    assert.equal(metadata.conflict, true, "the session does not show the conflict");
    assert.equal(metadata.dirty, true, "the local draft was dropped");
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

// @covers file-viewer: Save checks the disk it replaces
test("a save refuses an external rewrite that keeps the file's size", async () => {
  const { adapter, filePath, projectRoot } = await project("aaaa\n");
  try {
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("mine\n"), expectedDraftRevision: 0 })).ok, true);

    await writeFile(filePath, "bbbb\n");
    const later = new Date(Date.now() + 5_000);
    await utimes(filePath, later, later);

    const saved = await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId });
    assert.equal(await readFile(filePath, "utf8"), "bbbb\n", "the save overwrote the external change");
    assert.equal(saved.ok, false);
    assert.equal(saved.error.code, "save_precondition");
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

// @covers file-viewer: File sessions record their disk state
test("saving twice in a row succeeds: a session's own save is not an external change", async () => {
  const { adapter, filePath, projectRoot } = await project("one\n");
  try {
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("two\n"), expectedDraftRevision: 0 })).ok, true);
    assert.equal((await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId })).ok, true);
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("three, longer\n"), expectedDraftRevision: 1 })).ok, true);
    const second = await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId });
    assert.equal(second.ok, true, second.ok ? "" : second.error.message);
    assert.equal(await readFile(filePath, "utf8"), "three, longer\n");
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

const diskState = async (filePath) => {
  const value = await stat(filePath);
  return { size: value.size, mtimeMs: value.mtimeMs };
};

test("a first save after a rewrite the client did not see is refused by the base it declares", async () => {
  const { adapter, filePath, projectRoot } = await project("what the client read\n");
  try {
    const base = await diskState(filePath);
    await rewriteExternally(filePath, "the agent's rewrite, longer\n");
    // The Text panel opens its server session only when it saves.
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("client draft\n"), expectedDraftRevision: 0 })).ok, true);
    const saved = await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId, expectedDiskState: base });
    assert.equal(saved.ok, false);
    assert.equal(saved.error.code, "save_precondition");
    assert.equal(await readFile(filePath, "utf8"), "the agent's rewrite, longer\n");
    assert.equal((await adapter.metadata({ authorization: auth(), sessionId: opened.sessionId })).conflict, true);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("files.save carries the declared base through the protocol and writes when it matches", async () => {
  const { adapter, filePath, projectRoot } = await project("base\n");
  try {
    const operations = adapter.operations();
    const context = { connectionId: "connection-a", clientId: "client-a", authScope: "write", claims: { projectId: "project-a" }, signal: new AbortController().signal };
    const opened = await operations.queries[FILE_OPERATIONS.open]({ envelope: { type: "query", queryId: "q-open", operation: FILE_OPERATIONS.open, payload: { projectId: "project-a", path: "notes.txt" } }, body: new Uint8Array(), context });
    const command = (operation, payload, body = new Uint8Array()) => operations.commands[operation]({ envelope: { type: "command", commandId: `c-${operation}`, correlationId: `r-${operation}`, operation, payload }, body, context });
    assert.equal((await command(FILE_OPERATIONS.edit, { sessionId: opened.sessionId, expectedDraftRevision: 0 }, encode("next\n"))).ok, true);
    const stale = await command(FILE_OPERATIONS.save, { sessionId: opened.sessionId, expectedDiskState: { size: 99, mtimeMs: 1 } });
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, "save_precondition");
    assert.equal(await readFile(filePath, "utf8"), "base\n");
    // Keep local edits on the client: it now declares the disk it sees.
    const saved = await command(FILE_OPERATIONS.save, { sessionId: opened.sessionId, expectedDiskState: await diskState(filePath) });
    assert.equal(saved.ok, true);
    assert.equal(await readFile(filePath, "utf8"), "next\n");
    await assert.rejects(command(FILE_OPERATIONS.save, { sessionId: opened.sessionId, expectedDiskState: { size: -1, mtimeMs: 0 } }), /expectedDiskState is invalid/);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

// @covers file-viewer: Conflict resolution actions
test("keep local edits lets the next save write, and a second rewrite refuses it again", async () => {
  const { adapter, filePath, projectRoot } = await project("one\n");
  try {
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    const sessionId = opened.sessionId;
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId, bytes: encode("mine\n"), expectedDraftRevision: 0 })).ok, true);
    await rewriteExternally(filePath, "theirs, first\n");
    assert.equal((await adapter.save({ authorization: auth("write"), sessionId })).ok, false);
    assert.equal((await adapter.keepLocal({ authorization: auth("write"), sessionId })).ok, true);
    await rewriteExternally(filePath, "theirs, second time\n");
    const again = await adapter.save({ authorization: auth("write"), sessionId });
    assert.equal(again.ok, false);
    assert.equal(again.error.code, "save_precondition");
    assert.equal(await readFile(filePath, "utf8"), "theirs, second time\n");
    assert.equal((await adapter.keepLocal({ authorization: auth("write"), sessionId })).ok, true);
    const saved = await adapter.save({ authorization: auth("write"), sessionId });
    assert.equal(saved.ok, true, saved.ok ? "" : saved.error.message);
    assert.equal(await readFile(filePath, "utf8"), "mine\n");
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

/** In-memory storage whose stat and write the test controls. */
function controlledStorage(initial) {
  let bytes = encode(initial);
  let mtimeMs = 1000;
  let inode = 1;
  let statError;
  let writeGate;
  let statGate;
  let writeError;
  return {
    get bytes() { return bytes; },
    set statError(value) { statError = value; },
    set writeGate(value) { writeGate = value; },
    set writeError(value) { writeError = value; },
    /** The next stat reads the disk now but resolves only when `gate` does. */
    set statGate(value) { statGate = value; },
    external(text) { bytes = encode(text); mtimeMs += 1; inode += 1; },
    /** Replace the file with another of the same size and mtime. */
    replaceSameStamp(text) { bytes = encode(text); inode += 1; },
    storage: {
      async stat() {
        if (statError) throw statError;
        const value = { size: bytes.byteLength, mtimeMs, identity: `1:${inode}` };
        const gate = statGate;
        statGate = undefined;
        if (gate) await gate;
        return value;
      },
      async readFile() { return bytes.slice(); },
      async atomicWrite(_path, next) {
        if (writeGate) await writeGate;
        if (writeError) throw writeError;
        bytes = next.slice(); mtimeMs += 1; inode += 1;
      },
    },
  };
}

const gate = () => {
  let release;
  const promise = new Promise((resolve) => { release = resolve; });
  return { promise, release };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a save whose disk check fails writes nothing, keeps the draft and invents no conflict", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  disk.statError = Object.assign(new Error("EACCES: permission denied, stat '/project/file.txt'"), { code: "EACCES", errno: -13, syscall: "stat" });
  const failed = await session.save();
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, "save_precondition");
  assert.equal(failed.error.cause.code, "EACCES");
  // files.save names it as a storage permission failure (ADR-0150).
  assert.equal(storageFailure(failed.error)?.details.reason, "storage_permission");
  // The client tells this refusal apart from a change on disk.
  assert.equal(failed.error.details.reason, "disk_unchecked");
  assert.equal(new TextDecoder().decode(disk.bytes), "one");
  assert.equal(session.dirty, true);
  assert.equal(session.conflict, false);
  disk.statError = undefined;
  assert.equal((await session.save()).ok, true);
  assert.equal(new TextDecoder().decode(disk.bytes), "two");
});

// @covers file-viewer: Edits made while a save is in flight are kept
test("a draft applied while a save is writing stays dirty after it", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  let release;
  disk.writeGate = new Promise((resolve) => { release = resolve; });
  const saving = session.save();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(session.applyDraft(encode("three"), 1).ok, true);
  release();
  const saved = await saving;
  assert.equal(saved.ok, true);
  assert.equal(new TextDecoder().decode(disk.bytes), "two");
  assert.equal(session.dirty, true);
  assert.equal(session.draftRevision, 2);
  disk.writeGate = undefined;
  assert.equal((await session.save()).ok, true);
  assert.equal(new TextDecoder().decode(disk.bytes), "three");
});

test("refreshFromDisk applies a real change and ignores the session's own save", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  const before = session.diskRevision;
  await session.refreshFromDisk();
  assert.equal(session.diskRevision, before, "an unchanged file is not a change");
  disk.external("clean rewrite");
  await session.refreshFromDisk();
  assert.equal(session.diskRevision, before + 1);
  assert.equal(session.conflict, false);
  assert.equal(session.applyDraft(encode("mine"), 0).ok, true);
  assert.equal((await session.save()).ok, true);
  const afterSave = session.diskRevision;
  await session.refreshFromDisk();
  assert.equal(session.diskRevision, afterSave, "own save echoed as a change");
  assert.equal(session.applyDraft(encode("mine again"), 1).ok, true);
  disk.external("dirty rewrite");
  await session.refreshFromDisk();
  assert.equal(session.conflict, true);
  assert.equal(session.dirty, true);
  disk.statError = new Error("ENOENT");
  await session.refreshFromDisk();
  const gone = session.diskRevision;
  await session.refreshFromDisk();
  assert.equal(session.diskRevision, gone, "one deletion is one change");
});

test("a watch event during a save is rechecked after it, so the save's own write is not a change", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  let release;
  disk.writeGate = new Promise((resolve) => { release = resolve; });
  const saving = session.save();
  await new Promise((resolve) => setImmediate(resolve));
  await session.refreshFromDisk();
  release();
  assert.equal((await saving).ok, true);
  const revision = session.diskRevision;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(session.diskRevision, revision);
  assert.equal(session.conflict, false);
});

// @covers file-viewer: Server watches drive open file sessions
test("server watch events reach only sessions of the same server, project, folder and path", async () => {
  const { adapter, filePath, projectRoot } = await project("one\n");
  try {
    let listener;
    let unsubscribed = false;
    const source = { observe(next) { listener = next; return () => { unsubscribed = true; }; } };
    const unsubscribe = adapter.observeWatchEvents(source);
    const opened = await adapter.open({ authorization: auth(), path: "notes.txt" });
    const sessionId = opened.sessionId;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    const meta = () => adapter.metadata({ authorization: auth(), sessionId });

    // The session's own save, then its watch echo.
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId, bytes: encode("two\n"), expectedDraftRevision: 0 })).ok, true);
    assert.equal((await adapter.save({ authorization: auth("write"), sessionId })).ok, true);
    const saved = (await meta()).diskRevision;
    listener({ serverId: "server-a", projectId: "project-a", resource: "notes.txt", kind: "changed" });
    await settle();
    assert.equal((await meta()).diskRevision, saved, "own save echoed as an external change");

    await rewriteExternally(filePath, "external rewrite\n");
    // Events for another server, another folder, or another path change nothing.
    listener({ serverId: "server-b", projectId: "project-a", resource: "notes.txt", kind: "changed" });
    listener({ serverId: "server-a", projectId: "project-a", folderId: "worktree-1", resource: "notes.txt", kind: "changed" });
    listener({ serverId: "server-a", projectId: "project-a", resource: "other.txt", kind: "changed" });
    await settle();
    assert.equal((await meta()).diskRevision, saved);

    // Clean session: the disk revision advances without a conflict.
    listener({ serverId: "server-a", projectId: "project-a", resource: "", relatedResource: "notes.txt", kind: "renamed" });
    await settle();
    const clean = await meta();
    assert.equal(clean.diskRevision, saved + 1);
    assert.equal(clean.conflict, false);

    // Dirty session: a conflict.
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId, bytes: encode("mine\n"), expectedDraftRevision: 1 })).ok, true);
    await rewriteExternally(filePath, "another rewrite\n");
    listener({ serverId: "server-a", projectId: "project-a", resource: "notes.txt", kind: "changed" });
    await settle();
    const dirty = await meta();
    assert.equal(dirty.conflict, true);
    assert.equal(dirty.dirty, true);

    unsubscribe();
    assert.equal(unsubscribed, true);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("a refresh whose stat a save overtook records nothing over the save", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  const stale = gate();
  disk.statGate = stale.promise;
  const refreshing = session.refreshFromDisk();
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  assert.equal((await session.save()).ok, true);
  const saved = session.diskRevision;
  stale.release();
  await refreshing;
  assert.equal(session.diskRevision, saved, "the older stat was applied as an external change");
  assert.equal(session.applyDraft(encode("three"), 1).ok, true);
  assert.equal((await session.save()).ok, true, "the next save was refused over a stale record");
});

test("a newer refresh wins over an older one that resolves after it", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  const older = gate();
  disk.statGate = older.promise;
  const first = session.refreshFromDisk();
  disk.external("rewrite");
  await session.refreshFromDisk();
  const after = session.diskRevision;
  older.release();
  await first;
  assert.equal(session.diskRevision, after);
  assert.equal(session.applyDraft(encode("mine"), 0).ok, true);
  assert.equal((await session.save()).ok, true);
});

test("overlapping saves run one after the other and neither is a false conflict", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  const write = gate();
  disk.writeGate = write.promise;
  const first = session.save();
  await tick();
  assert.equal(session.applyDraft(encode("three"), 1).ok, true);
  const second = session.save();
  await tick();
  void session.refreshFromDisk();
  write.release();
  assert.equal((await first).ok, true);
  disk.writeGate = undefined;
  const result = await second;
  assert.equal(result.ok, true, result.ok ? "" : result.error.message);
  assert.equal(new TextDecoder().decode(disk.bytes), "three");
  await tick();
  assert.equal(session.conflict, false);
  assert.equal(session.dirty, false);
});

test("a save refuses when the session closes or its pinned draft moves during the disk check", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("two"), 0).ok, true);
  let check = gate();
  disk.statGate = check.promise;
  const pinned = session.save({ expectedDraftRevision: 1 });
  await tick();
  assert.equal(session.applyDraft(encode("three"), 1).ok, true);
  check.release();
  const moved = await pinned;
  assert.equal(moved.ok, false);
  assert.equal(moved.error.code, "save_precondition");
  assert.equal(new TextDecoder().decode(disk.bytes), "one");

  assert.equal((await session.reload({ confirm: true })).ok, true);
  assert.equal(session.applyDraft(encode("four"), session.draftRevision).ok, true);
  check = gate();
  disk.statGate = check.promise;
  const closing = session.save({ expectedDiskState: { size: 3, mtimeMs: 1000 } });
  await tick();
  assert.equal((await session.reload({ confirm: true })).ok, true);
  assert.equal(session.close().ok, true);
  check.release();
  const closed = await closing;
  assert.equal(closed.ok, false);
  assert.equal(closed.error.code, "session_closed");
  assert.equal(new TextDecoder().decode(disk.bytes), "one");
});

test("a session that lost its disk state refuses a save that declares no base", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  disk.statError = new Error("ENOENT");
  await session.refreshFromDisk();
  disk.statError = undefined;
  disk.external("recreated by another program");
  assert.equal(session.applyDraft(encode("mine"), 0).ok, true);
  const refused = await session.save();
  assert.equal(refused.ok, false);
  assert.equal(refused.error.details.reason, "changed_on_disk");
  assert.equal(new TextDecoder().decode(disk.bytes), "recreated by another program");
  assert.equal(session.keepLocal().ok, true);
  assert.equal((await session.save()).ok, true);
  assert.equal(new TextDecoder().decode(disk.bytes), "mine");
});

// @covers file-viewer: Save checks the disk it replaces
test("a declared base cannot save over a replacement with the same size and mtime", async () => {
  const disk = controlledStorage("one");
  const session = await FileSession.open("/project/file.txt", disk.storage);
  assert.equal(session.applyDraft(encode("mine"), 0).ok, true);
  disk.replaceSameStamp("two");
  const refused = await session.save({ expectedDiskState: { size: 3, mtimeMs: 1000 } });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.details.reason, "changed_on_disk");
  assert.equal(new TextDecoder().decode(disk.bytes), "two");
  assert.equal(session.conflict, true);
});

test("a watch event reaches a session through any path it was opened under", async () => {
  const { adapter, filePath, projectRoot } = await project("one\n");
  try {
    const { symlink } = await import("node:fs/promises");
    await symlink(filePath, path.join(projectRoot, "alias.txt"));
    let listener;
    adapter.observeWatchEvents({ observe(next) { listener = next; return () => {}; } });
    const first = await adapter.open({ authorization: auth(), path: "alias.txt" });
    const second = await adapter.open({ authorization: auth(), path: "notes.txt" });
    assert.equal(second.sessionId, first.sessionId);
    const sessionId = second.sessionId;
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId, bytes: encode("mine\n"), expectedDraftRevision: 0 })).ok, true);
    await rewriteExternally(filePath, "external\n");
    listener({ serverId: "server-a", projectId: "project-a", resource: "notes.txt", kind: "changed" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal((await adapter.metadata({ authorization: auth(), sessionId })).conflict, true);
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});
