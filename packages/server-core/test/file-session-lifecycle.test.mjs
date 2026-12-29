import test from "node:test";
import assert from "node:assert/strict";
import { CanonicalProjectPathResolver, FileSession, ServerFileAdapter } from "../dist/index.js";

/** An in-memory project holding `count` distinct files. */
function projectWithFiles(count, projectId = "project-a", root = `/project/${projectId}`) {
  const files = new Map();
  for (let index = 0; index < count; index += 1) files.set(`${root}/file-${index}.txt`, new TextEncoder().encode(`file ${index}`));
  const missing = (path) => Object.assign(new Error(`ENOENT ${path}`), { code: "ENOENT" });
  const storage = {
    realpath(path) { if (path === root || files.has(path)) return path; throw missing(path); },
    stat(path) {
      if (path === root) return { isDirectory: true, size: 0 };
      const bytes = files.get(path);
      if (bytes === undefined) throw missing(path);
      return { isFile: true, size: bytes.byteLength, mode: 0o644, identity: path };
    },
    readRange(path, offset, length) { const bytes = files.get(path); if (bytes === undefined) throw missing(path); return bytes.slice(offset, offset + length); },
    readFile(path) { const bytes = files.get(path); if (bytes === undefined) throw missing(path); return bytes.slice(); },
    atomicWrite(path, bytes) { files.set(path, bytes.slice()); },
  };
  return { root, files, context: { projectId, resolver: new CanonicalProjectPathResolver(root, storage), storage } };
}

const auth = (scope, projectId = "project-a") => ({ serverId: "server-a", projectId, scope });

/** Save one file the way the desktop's server file gateway does: open, edit, save. */
async function saveLikeTheGateway(adapter, path, text) {
  const opened = await adapter.open({ authorization: auth("read"), path });
  const edited = await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: new TextEncoder().encode(text) });
  assert.equal(edited.ok, true, `edit of ${path} was refused`);
  const saved = await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId });
  assert.equal(saved.ok, true, `save of ${path} was refused`);
  return opened;
}

// @covers file-viewer: Idle file sessions do not limit saves
test("a long-lived server saves more distinct files than its session limit (issue #1031)", async () => {
  const count = 1025;
  const project = projectWithFiles(count);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context } });
  for (let index = 0; index < count; index += 1) {
    await saveLikeTheGateway(adapter, `file-${index}.txt`, `saved ${index}`);
  }
  assert.equal(new TextDecoder().decode(project.files.get(`/project/project-a/file-${count - 1}.txt`)), `saved ${count - 1}`);
});

const sessionMissing = (error) => error?.code === "path_missing";
const text = (bytes) => new TextDecoder().decode(bytes);
const encode = (value) => new TextEncoder().encode(value);

/** Wrap one storage method so its call for `suffix` waits until released. */
function holdOn(storage, method, suffix) {
  const original = storage[method];
  let release;
  const reached = new Promise((resolveReached) => {
    storage[method] = (path, ...args) => {
      if (!path.endsWith(suffix) || release !== undefined) return original(path, ...args);
      return new Promise((resolve) => {
        release = () => resolve(original(path, ...args));
        resolveReached();
      });
    };
  });
  return { reached, release: () => release() };
}

// @covers file-viewer: Authoritative draft revisions
test("save cleanup cannot discard an edit made during its disk check", async () => {
  const project = projectWithFiles(1);
  const path = `${project.root}/file-0.txt`;
  const session = new FileSession(path, project.context.storage);
  const first = session.applyDraft(encode("original draft"));
  assert.equal(first.ok, true);
  const stat = holdOn(project.context.storage, "stat", "file-0.txt");
  const cleanup = session.reload({ confirm: true, expectedDraftRevision: first.value.draftRevision });
  await stat.reached;
  assert.equal(session.applyDraft(encode("newer draft")).ok, true);
  stat.release();

  const result = await cleanup;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "revision_conflict");
  assert.equal(text((await session.readRange(0, 11)).bytes), "newer draft");
});

// @covers file-viewer: Idle file sessions do not limit saves
test("a full table evicts the least recently used clean session and keeps every draft", async () => {
  const project = projectWithFiles(5);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context }, maxSessions: 3 });
  const dirty = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: dirty.sessionId, bytes: encode("unsaved") })).ok, true);
  const olderClean = await adapter.open({ authorization: auth("read"), path: "file-1.txt" });
  const idleClean = await adapter.open({ authorization: auth("read"), path: "file-2.txt" });
  // Reading file-1 makes file-2 the least recently used clean session.
  await adapter.readRange({ authorization: auth("read"), sessionId: olderClean.sessionId, offset: 0, length: 4 });

  await adapter.open({ authorization: auth("read"), path: "file-3.txt" });
  assert.equal(adapter.size, 3);
  await assert.rejects(adapter.metadata({ authorization: auth("read"), sessionId: idleClean.sessionId }), sessionMissing);
  assert.equal((await adapter.metadata({ authorization: auth("read"), sessionId: olderClean.sessionId })).dirty, false);
  assert.equal((await adapter.metadata({ authorization: auth("read"), sessionId: dirty.sessionId })).dirty, true);
  // Opening the evicted file again gives a working session.
  const again = await saveLikeTheGateway(adapter, "file-2.txt", "after eviction");
  assert.notEqual(again.sessionId, idleClean.sessionId);
  assert.equal(text(project.files.get("/project/project-a/file-2.txt")), "after eviction");
});

// @covers file-viewer: Idle file sessions do not limit saves
test("an open is refused only when every session holds an unsaved draft", async () => {
  const project = projectWithFiles(3);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context }, maxSessions: 2 });
  const drafts = [];
  for (const path of ["file-0.txt", "file-1.txt"]) {
    const opened = await adapter.open({ authorization: auth("read"), path });
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode(`draft ${path}`) })).ok, true);
    drafts.push(opened);
  }
  await assert.rejects(adapter.open({ authorization: auth("read"), path: "file-2.txt" }), (error) => error.message === "file session limit reached");
  for (const opened of drafts) assert.equal((await adapter.metadata({ authorization: auth("read"), sessionId: opened.sessionId })).dirty, true);
});

// @covers file-viewer: Idle file sessions do not limit saves
test("two concurrent opens of one file share a session that eviction of neither detaches", async () => {
  const project = projectWithFiles(3);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context }, maxSessions: 2 });
  const [first, second] = await Promise.all([
    adapter.open({ authorization: auth("read"), path: "file-0.txt" }),
    adapter.open({ authorization: auth("read"), path: "file-0.txt" }),
  ]);
  assert.equal(first.sessionId, second.sessionId);
  assert.equal(adapter.size, 1);
  // Fill the table so file-0 is evicted, then open it again: one fresh session.
  await adapter.open({ authorization: auth("read"), path: "file-1.txt" });
  await adapter.open({ authorization: auth("read"), path: "file-2.txt" });
  await assert.rejects(adapter.metadata({ authorization: auth("read"), sessionId: first.sessionId }), sessionMissing);
  const reopened = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  assert.equal((await adapter.open({ authorization: auth("read"), path: "file-0.txt" })).sessionId, reopened.sessionId);
  assert.equal(adapter.size, 2);
});

// @covers file-viewer: Idle file sessions do not limit saves
test("a reused session evicted while its open checks the path is never put back", async () => {
  const project = projectWithFiles(3);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context }, maxSessions: 2 });
  const first = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  await adapter.open({ authorization: auth("read"), path: "file-1.txt" });
  // Hold the canonical check of the reuse of file-0, and evict file-0 meanwhile.
  const held = holdOn(project.context.storage, "realpath", "file-0.txt");
  const reusing = adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  await held.reached;
  await adapter.open({ authorization: auth("read"), path: "file-2.txt" });
  held.release();
  const reused = await reusing;
  assert.notEqual(reused.sessionId, first.sessionId, "a fresh session, not the evicted one");
  assert.equal(adapter.size, 2);
  await assert.rejects(adapter.metadata({ authorization: auth("read"), sessionId: first.sessionId }), sessionMissing);
});

// @covers file-viewer: Idle file sessions do not limit saves
test("an edit in flight when its session is evicted is answered as an unknown session", async () => {
  const project = projectWithFiles(3);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context }, maxSessions: 2 });
  const target = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  await adapter.open({ authorization: auth("read"), path: "file-1.txt" });
  await adapter.metadata({ authorization: auth("read"), sessionId: (await adapter.open({ authorization: auth("read"), path: "file-1.txt" })).sessionId });
  const held = holdOn(project.context.storage, "realpath", "file-0.txt");
  const editing = adapter.edit({ authorization: auth("write"), sessionId: target.sessionId, bytes: encode("late") });
  await held.reached;
  // The edit touched file-0 last, so file-1 is the idle one: use file-1 and
  // open file-2 to make file-0 the least recently used.
  await adapter.metadata({ authorization: auth("read"), sessionId: (await adapter.open({ authorization: auth("read"), path: "file-1.txt" })).sessionId });
  await adapter.open({ authorization: auth("read"), path: "file-2.txt" });
  held.release();
  await assert.rejects(editing, sessionMissing);
});

// @covers file-viewer: A saved file session keeps no file content
test("a draft patch after a save reads the file from disk", async () => {
  const project = projectWithFiles(1);
  const storage = project.context.storage;
  let wholeReads = 0;
  const readFile = storage.readFile;
  storage.readFile = (path) => { wholeReads += 1; return readFile(path); };
  const session = new FileSession("/project/project-a/file-0.txt", storage, { initialMetadata: storage.stat("/project/project-a/file-0.txt") });
  assert.equal(session.applyDraft(encode("saved text")).ok, true);
  assert.equal((await session.save()).ok, true);
  assert.equal(wholeReads, 0);
  const patched = await session.applyDraftPatch(encode("S"), { offset: 0 });
  assert.equal(patched.ok, true);
  assert.equal(wholeReads, 1, "the patch read the saved file from disk, not from memory");
  assert.equal(text((await session.readRange(0, 64)).bytes), "Saved text");
});

// @covers file-viewer: Releasing a project ends its file sessions
test("releasing a project ends its sessions, folder sessions and drafts included, and leaves other projects alone", async () => {
  const a = projectWithFiles(2, "project-a");
  const worktree = projectWithFiles(1, "project-a", "/worktrees/project-a");
  const b = projectWithFiles(1, "project-b");
  const adapter = new ServerFileAdapter({
    serverId: "server-a",
    projects: { "project-a": a.context, "project-b": b.context },
    folderScope: async () => worktree.context,
  });
  const clean = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  const dirty = await adapter.open({ authorization: auth("read"), path: "file-1.txt" });
  assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: dirty.sessionId, bytes: encode("unsaved") })).ok, true);
  const folder = await adapter.open({ authorization: auth("read"), folderId: "folder-1", path: "file-0.txt" });
  const other = await adapter.open({ authorization: auth("read", "project-b"), path: "file-0.txt" });
  assert.equal(adapter.size, 4);

  adapter.releaseProject("project-a");
  assert.equal(adapter.size, 1);
  for (const opened of [clean, folder]) await assert.rejects(adapter.metadata({ authorization: auth("read"), sessionId: opened.sessionId }), sessionMissing);
  await assert.rejects(async () => adapter.save({ authorization: auth("write"), sessionId: dirty.sessionId }), sessionMissing);
  assert.equal(text(a.files.get("/project/project-a/file-1.txt")), "file 1", "the discarded draft was never written");
  assert.equal((await adapter.metadata({ authorization: auth("read", "project-b"), sessionId: other.sessionId })).dirty, false);
});

// @covers file-viewer: Releasing a project ends its file sessions
test("a save checking the disk when its project is released writes nothing", async () => {
  const project = projectWithFiles(1);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context } });
  const opened = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("late") })).ok, true);
  const held = holdOn(project.context.storage, "stat", "file-0.txt");
  const saving = adapter.save({ authorization: auth("write"), sessionId: opened.sessionId });
  await held.reached;
  adapter.releaseProject("project-a");
  held.release();
  await assert.rejects(saving, sessionMissing);
  assert.equal(text(project.files.get("/project/project-a/file-0.txt")), "file 0");
});

// @covers file-viewer: Releasing a project ends its file sessions
test("an open resolving when its project is released creates no session", async () => {
  const project = projectWithFiles(1);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context } });
  const held = holdOn(project.context.storage, "stat", "file-0.txt");
  const opening = adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  await held.reached;
  adapter.releaseProject("project-a");
  held.release();
  await assert.rejects(opening, sessionMissing);
  assert.equal(adapter.size, 0);
});

// @covers file-viewer: Releasing a project ends its file sessions
test("a session disposed while its reload is pending stays closed", async () => {
  const project = projectWithFiles(1);
  const session = new FileSession("/project/project-a/file-0.txt", project.context.storage);
  const held = holdOn(project.context.storage, "stat", "file-0.txt");
  const reload = session.reload({ confirm: true });
  await held.reached;
  session.dispose();
  held.release();
  assert.equal((await reload).ok, false);
  assert.throws(() => session.metadata(), (error) => error.code === "session_closed");
});

// @covers file-viewer: Releasing a project ends its file sessions
test("a write already with storage when its session is disposed completes and the session stays closed", async () => {
  for (const restat of ["resolves", "rejects"]) {
    const project = projectWithFiles(1);
    const storage = project.context.storage;
    const session = new FileSession("/project/project-a/file-0.txt", storage);
    assert.equal(session.applyDraft(encode("written")).ok, true);
    const stat = storage.stat;
    let releaseStat;
    let stats = 0;
    // The first stat is the check before the write; hold the restat after it.
    const reached = new Promise((resolve) => {
      storage.stat = (path) => (++stats === 1 ? stat(path) : new Promise((done, fail) => {
        releaseStat = () => (restat === "resolves" ? done(stat(path)) : fail(new Error("EIO")));
        resolve();
      }));
    });
    const save = session.save();
    await reached;
    session.dispose();
    releaseStat();
    assert.equal((await save).ok, true, `the landed write is reported as saved (restat ${restat})`);
    assert.equal(text(project.files.get("/project/project-a/file-0.txt")), "written");
    assert.throws(() => session.metadata(), (error) => error.code === "session_closed");
  }
});

// @covers file-viewer: Releasing a project ends its file sessions
test("a read pending when its project is released returns nothing", async () => {
  const project = projectWithFiles(1);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context } });
  const opened = await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  const held = holdOn(project.context.storage, "readRange", "file-0.txt");
  const reading = adapter.readRange({ authorization: auth("read"), sessionId: opened.sessionId, offset: 0, length: 4 });
  await held.reached;
  adapter.releaseProject("project-a");
  held.release();
  await assert.rejects(reading, (error) => error.code === "session_closed");
});

// @covers file-viewer: Releasing a project ends its file sessions
test("reopening an open file while its project is released creates no session", async () => {
  const project = projectWithFiles(1);
  const adapter = new ServerFileAdapter({ serverId: "server-a", projects: { "project-a": project.context } });
  await adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  const held = holdOn(project.context.storage, "realpath", "file-0.txt");
  const reopening = adapter.open({ authorization: auth("read"), path: "file-0.txt" });
  await held.reached;
  adapter.releaseProject("project-a");
  held.release();
  await assert.rejects(reopening, sessionMissing);
  assert.equal(adapter.size, 0);
});
