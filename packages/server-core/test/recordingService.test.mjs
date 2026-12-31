import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  MAX_RECORDING_CHUNK_BYTES,
  RecordingService,
  RecordingServiceError,
  ServerRecordingAdapter,
} from "../dist/index.js";

async function filesUnder(root) {
  const files = [];
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (entry.isDirectory()) await walk(file);
      else files.push(file);
    }
  }
  await walk(root);
  return files;
}

function pathFree(value) {
  const encoded = JSON.stringify(value);
  assert.doesNotMatch(encoded, /castPath|metadataPath/);
  assert.doesNotMatch(encoded, /\/var\/|\/tmp\/|\/Users\//);
}

// @covers recording: Recording folder access
test("server recording start preserves a shared recording folder's permissions", { skip: process.platform === "win32" }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-permissions-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "shared");
  await mkdir(root);
  await chmod(root, 0o775);
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: root,
    now: () => new Date("2026-12-22T12:00:00Z"),
  });
  assert.deepEqual(service.listRecordings(), []);
  assert.equal(((await stat(root)).mode & 0o777).toString(8), "775");

  const started = service.start("shared-folder");
  service.finalize("shared-folder");
  assert.equal(service.listRecordings()[0].recordingId, started.recordingId);
  assert.equal(((await stat(root)).mode & 0o777).toString(8), "775");
  assert.equal((await stat(join(root, "2026-12-22"))).mode & 0o777, 0o700);
});

// @covers recording: Recording folder access
test("server preserves shared directories through a recording root alias", { skip: process.platform === "win32" }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-alias-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "shared");
  const date = "2026-12-22";
  const dateDirectory = join(root, "2026-12-21");
  const alias = join(home, "alias");
  const indexDirectory = join(home, "index");
  await mkdir(dateDirectory, { recursive: true });
  await mkdir(indexDirectory);
  await chmod(root, 0o775);
  await chmod(dateDirectory, 0o775);
  await chmod(indexDirectory, 0o775);
  await symlink(root, alias);
  await symlink(dateDirectory, join(root, date));
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: alias,
    libraryIndexPath: join(indexDirectory, "recording-roots.json"),
    now: () => new Date(`${date}T12:00:00Z`),
  });
  assert.equal(service.importRecordingRoot(alias).available, true);

  const started = service.start("shared-date");
  assert.equal(started.status, "recording");
  service.finalize("shared-date");

  assert.equal(service.listRecordings()[0].recordingId, started.recordingId);
  const sidecar = JSON.parse(await readFile(join(dateDirectory, `${started.recordingId}.json`), "utf8"));
  assert.equal(sidecar.relativeCastPath, join("2026-12-21", `${started.recordingId}.cast`));
  assert.equal((await stat(root)).mode & 0o777, 0o775);
  assert.equal((await stat(dateDirectory)).mode & 0o777, 0o775);
  assert.equal((await stat(indexDirectory)).mode & 0o777, 0o775);
});

// @covers recording: Recording folder access
test("server creates private recording directories and files inside a shared parent", { skip: process.platform === "win32" }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-private-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const shared = join(home, "shared");
  const parent = join(shared, "team");
  const root = join(parent, "recordings");
  const date = "2026-12-22";
  await mkdir(shared);
  await chmod(shared, 0o775);
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: root,
    now: () => new Date(`${date}T12:00:00Z`),
  });
  assert.deepEqual(service.listRecordings(), []);
  await assert.rejects(stat(parent), { code: "ENOENT" });

  const started = service.start("private");
  assert.equal(started.status, "recording");
  service.finalize("private");
  const day = join(root, date);
  assert.equal((await stat(shared)).mode & 0o777, 0o775);
  for (const directory of [parent, root, day]) {
    assert.equal((await stat(directory)).mode & 0o777, 0o700, directory);
  }
  for (const extension of ["cast", "json"]) {
    assert.equal((await stat(join(day, `${started.recordingId}.${extension}`))).mode & 0o777, 0o600);
  }
});

// @covers recording: Recording folder access
test("server refuses a date directory that resolves outside its recording root", { skip: process.platform === "win32" }, async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-date-link-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "recordings");
  const outside = join(home, "outside");
  const date = "2026-12-22";
  await mkdir(root);
  await mkdir(outside);
  await chmod(outside, 0o775);
  await symlink(outside, join(root, date));
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: root,
    now: () => new Date(`${date}T12:00:00Z`),
  });

  assert.equal(service.start("outside-root").status, "failed");
  assert.deepEqual(await readdir(outside), []);
  assert.equal((await stat(outside)).mode & 0o777, 0o775);
});

// @covers recording: Recording failure does not affect the PTY
test("an explicit start retries recording after the recording folder recovers", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-retry-"));
  const root = join(home, "recordings");
  const date = "2026-12-22";
  const day = join(root, date);
  await mkdir(root);
  await writeFile(day, "blocks creation of the dated directory");
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: root,
    now: () => new Date(`${date}T12:00:00Z`),
    defaultRecordNewTerminals: true,
  });
  t.after(async () => {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  });

  const states = [];
  t.after(service.subscribe((state) => states.push(state)));
  const failed = service.start("session-a");
  assert.equal(failed.status, "failed");
  assert.ok(failed.recordingId);
  assert.ok(failed.errorMessage);
  const latestFailure = service.start("session-a", { recordingId: failed.recordingId });
  assert.equal(latestFailure.status, "failed");
  assert.deepEqual(service.stop("session-a"), latestFailure);
  assert.deepEqual(states, [failed, latestFailure]);

  await rename(day, join(home, "blocker"));
  await mkdir(day);
  service.appendOutput("session-a", "before retry\n");
  assert.deepEqual(service.startIfEnabled("session-a"), latestFailure);
  let exited = true;
  service.setTerminalExitCheck((sessionId) => sessionId === "session-a" && exited);
  assert.deepEqual(service.start("session-a"), latestFailure);
  exited = false;
  const adapter = new ServerRecordingAdapter(service, {
    serverId: "server-a",
    resolveSessionProject: () => "project-a",
  });
  assert.throws(() => adapter.start({
    authorization: { serverId: "server-a", projectId: "project-b", scope: "write" },
    sessionId: "session-a",
  }), { code: "forbidden" });
  assert.deepEqual(service.getWorkspaceState("session-a"), latestFailure);
  assert.deepEqual(await readdir(day), []);

  const control = service.start("session-b");
  assert.equal(control.status, "recording");
  const retried = service.start("session-a");
  assert.equal(retried.status, "recording");
  assert.notEqual(latestFailure.recordingId, failed.recordingId);
  assert.notEqual(retried.recordingId, failed.recordingId);
  assert.notEqual(retried.recordingId, latestFailure.recordingId);
  assert.equal(service.start("session-a").recordingId, retried.recordingId);
  service.appendOutput("session-a", "after retry\n");
  service.stop("session-a");
  assert.equal(service.getState("session-b").recordingId, control.recordingId);
  assert.equal(service.getState("session-b").status, "recording");
  service.stop("session-b");

  assert.equal(service.getWorkspaceState("session-a").status, "idle");
  assert.equal(service.getWorkspaceState("session-a").recordingId, retried.recordingId);
  const cast = await readFile(join(day, `${retried.recordingId}.cast`), "utf8");
  assert.doesNotMatch(cast, /before retry/);
  assert.match(cast, /after retry/);
});

// @covers recording: Input recording consent
test("capture is server-owned, output is written once, and input is opt-in", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-"));
  const root = join(home, "recordings");
  try {
    let clock = Date.parse("2026-07-27T12:00:00Z");
    const service = new RecordingService({ homeDirectory: home, recordingRoot: root, now: () => new Date(clock) });
    const started = service.start("session-1", { title: "Shell", cwd: join(home, "project"), shell: "/bin/zsh" });
    service.appendOutput("session-1", "hello\r\n");
    service.appendInput("session-1", "secret-not-recorded");
    service.setInputCapture("session-1", true);
    service.appendInput("session-1", "captured");
    clock += 50;
    service.finalize("session-1", 0);
    const [item] = service.listRecordings();
    assert.equal(item.recordingId, started.recordingId);
    assert.equal(item.capturedInput, true);
    assert.equal(item.recordingState, "completed");
    pathFree(item);
    const castPath = (await filesUnder(root)).find((file) => file.endsWith(".cast"));
    const cast = await readFile(castPath, "utf8");
    assert.equal(cast.split("\n").filter((line) => line.includes("hello")).length, 1);
    assert.equal(cast.includes("secret-not-recorded"), false);
    assert.equal(cast.includes("captured"), true);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Recording metadata contents
// @covers recording: Replaceable recording observers
// @covers recording: Server-owned capture independent of clients
test("capture survives observer disconnects and view metadata changes without leaking private values", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-observers-"));
  const root = join(home, "recordings");
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: root, serverId: "server-a" });
    const firstObserver = [];
    const secondObserver = [];
    const removeFirst = service.subscribe((state) => firstObserver.push(state));
    const removeSecond = service.subscribe((state) => secondObserver.push(state));
    const started = service.start("no-client-capture", {
      projectId: "project-a",
      projectName: "Project A",
      projectRoot: join(home, "private-project"),
      title: "Initial view",
      environment: { TERM: "xterm-256color", SECRET_VALUE: "do-not-store" },
    });
    service.appendOutput("no-client-capture", "before disconnect\n");
    removeFirst();
    service.updateSessionMetadata("no-client-capture", { title: "Moved view", projectRoot: join(home, "moved-private-project") });
    service.appendOutput("no-client-capture", "after disconnect\n");
    assert.equal(service.activeCount, 1);
    removeSecond();
    service.appendOutput("no-client-capture", "without observers\n");
    service.finalize("no-client-capture");

    const [item] = service.listRecordings();
    assert.equal(item.recordingId, started.recordingId);
    assert.equal(item.title, "Moved view");
    assert.equal(item.eventCount, 3);
    assert.equal(firstObserver.length >= 2, true);
    assert.equal(secondObserver.length >= 3, true);
    assert.equal(JSON.stringify(item).includes(home), false);
    const castPath = (await filesUnder(root)).find((file) => file.endsWith(".cast"));
    const cast = await readFile(castPath, "utf8");
    assert.equal(cast.includes("before disconnect"), true);
    assert.equal(cast.includes("after disconnect"), true);
    assert.equal(cast.includes("without observers"), true);
    assert.equal(cast.includes("SECRET_VALUE"), false);
    assert.equal(cast.includes("do-not-store"), false);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("shutdown interruption is visible to the next server instance and does not duplicate events", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-restart-"));
  const root = join(home, "recordings");
  try {
    const first = new RecordingService({ homeDirectory: home, recordingRoot: root });
    const started = first.start("restart-session");
    first.appendOutput("restart-session", "one event\n");
    first.shutdown();
    assert.equal(first.activeCount, 0);
    const restarted = new RecordingService({ homeDirectory: home, recordingRoot: root });
    const [item] = restarted.listRecordings();
    assert.equal(item.recordingId, started.recordingId);
    assert.equal(item.recordingState, "interrupted");
    const replay = restarted.readRecordingChunk({ recordingId: started.recordingId, start: 0 });
    assert.equal(replay.content.split("\n").filter((line) => line.includes('"o"')).length, 1);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Recording file format
test("large replay is bounded to complete NDJSON records and cancellation is honored", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-chunk-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings") });
    service.start("large");
    service.appendOutput("large", "x".repeat(1_000_000));
    service.finalize("large");
    const [item] = service.listRecordings();
    let cursor = 0;
    let content = "";
    for (;;) {
      const chunk = service.readRecordingChunk({ recordingId: item.recordingId, start: cursor, maxBytes: 256 * 1024 });
      content += chunk.content;
      cursor = chunk.nextOffset;
      if (chunk.eof) break;
    }
    assert.ok(content.includes('"version":3'));
    assert.ok(content.includes('"o"'));
    const controller = new AbortController();
    controller.abort();
    assert.throws(() => service.readRecordingChunk({ recordingId: item.recordingId, signal: controller.signal }), (error) => error instanceof RecordingServiceError && error.code === "aborted");
    assert.throws(() => service.readRecordingChunk({ recordingId: item.recordingId, maxBytes: MAX_RECORDING_CHUNK_BYTES + 1 }), /between 1/);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Finalization and interruption
test("restart recovery marks an unfinalized cast interrupted and deletion remains id-authorized", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-recovery-"));
  const root = join(home, "recordings");
  try {
    const first = new RecordingService({ homeDirectory: home, recordingRoot: root });
    const active = first.start("survives-client-disconnect");
    first.appendOutput("survives-client-disconnect", "still alive");
    const restarted = new RecordingService({ homeDirectory: home, recordingRoot: root });
    const [recovered] = restarted.listRecordings();
    assert.equal(recovered.recordingId, active.recordingId);
    assert.equal(recovered.recordingState, "interrupted");
    assert.throws(() => restarted.readRecordingChunk({ recordingId: "../escape" }), (error) => error instanceof RecordingServiceError && error.code === "invalid_id");
    assert.throws(() => first.deleteRecordingById(active.recordingId), /active recording|Stop/);
    first.finalize("survives-client-disconnect");
    restarted.deleteRecordingById(active.recordingId);
    assert.equal(restarted.listRecordings().length, 0);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Timeline resilience to bad data
test("orphan casts remain discoverable with reduced interrupted metadata", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-orphan-"));
  const root = join(home, "recordings", "2026-07-27");
  try {
    const recordingId = "00000000-0000-4000-8000-000000000001";
    await (await import("node:fs/promises")).mkdir(root, { recursive: true });
    await writeFile(join(root, `${recordingId}.cast`), `${JSON.stringify({ version: 3, term: { cols: 100, rows: 30 }, timestamp: 1_753_632_000, title: "Old" })}\n`);
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings") });
    const [item] = service.listRecordings();
    assert.equal(item.recordingState, "interrupted");
    assert.equal(item.castAvailable, true);
    assert.equal(item.cols, 100);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Timeline listing and actions
test("recording timeline supports bounded search, filters, and grouping without absolute paths", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-server-recording-timeline-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings") });
    service.start("timeline-a", { title: "Build", projectId: "project-a" });
    service.finalize("timeline-a", 0);
    service.start("timeline-b", { title: "Deploy", projectId: "project-b" });
    service.finalize("timeline-b", 0);
    const filtered = service.list({ search: "build", projectId: "project-a", limit: 1 });
    assert.equal(filtered.total, 1);
    assert.equal(filtered.items[0].title, "Build");
    assert.equal(JSON.stringify(filtered.items[0]).includes(home), false);
    const grouped = service.groupRecordings("project", { limit: 10 });
    assert.deepEqual(grouped.map((group) => group.key).sort(), ["project-a", "project-b"]);
  } finally { await rm(home, { recursive: true, force: true }); }
});

async function inputEventsWith(serviceOptions, inputSettings, steps) {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-input-settings-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a", ...serviceOptions });
    if (inputSettings !== undefined) service.setInputSettings(inputSettings);
    const started = service.start("session-a", { projectId: "project-a" });
    for (const [code, data] of steps) {
      if (code === "o") service.appendOutput("session-a", data);
      else service.appendInput("session-a", data);
    }
    service.stop("session-a");
    const chunk = service.readRecordingChunk({ recordingId: started.recordingId, maxBytes: 64 * 1024 });
    return chunk.content.split("\n").filter(Boolean).slice(1).map((line) => JSON.parse(line)).filter((event) => event[1] === "i").map((event) => event[2]);
  } finally { await rm(home, { recursive: true, force: true }); }
}

// @covers recording: Input recording consent
test("server input settings decide capture where the constructor gave no value", async () => {
  let capture = true;
  const settings = { captureInput: () => capture, sensitiveInputPolicy: () => "drop" };
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-input-toggle-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    service.setInputSettings(settings);
    const started = service.start("session-a", { projectId: "project-a" });
    service.appendInput("session-a", "one\r");
    capture = false;
    service.appendInput("session-a", "two\r");
    capture = true;
    service.appendInput("session-a", "three\r");
    service.stop("session-a");
    const content = service.readRecordingChunk({ recordingId: started.recordingId, maxBytes: 64 * 1024 }).content;
    const inputs = content.split("\n").filter(Boolean).slice(1).map((line) => JSON.parse(line)).filter((event) => event[1] === "i").map((event) => event[2]);
    assert.deepEqual(inputs, ["one\r", "three\r"]);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Input recording consent
test("explicit constructor input options take precedence over server input settings", async () => {
  const on = { captureInput: () => true, sensitiveInputPolicy: () => "mask" };
  const off = { captureInput: () => false, sensitiveInputPolicy: () => "drop" };
  assert.deepEqual(await inputEventsWith({ captureInput: false }, on, [["i", "typed\r"]]), []);
  assert.deepEqual(await inputEventsWith({ captureInput: true }, off, [["i", "typed\r"]]), ["typed\r"]);
  assert.deepEqual(await inputEventsWith({}, off, [["i", "typed\r"]]), []);
  // Sensitive input after a password prompt: the constructor's drop beats the setting's mask.
  assert.deepEqual(await inputEventsWith({ sensitiveInputPolicy: "drop" }, on, [["o", "Password: "], ["i", "hunter2\r"]]), ["\r"]);
  assert.deepEqual(await inputEventsWith({}, on, [["o", "Password: "], ["i", "hunter2\r"]]), ["*******\r"]);
});

// @covers recording: Input recording consent
test("a sensitive input policy other than mask records as drop", async () => {
  const unknown = { captureInput: () => true, sensitiveInputPolicy: () => "show-everything" };
  assert.deepEqual(await inputEventsWith({}, unknown, [["o", "Password: "], ["i", "hunter2\r"]]), ["\r"]);
  assert.deepEqual(await inputEventsWith({ captureInput: true, sensitiveInputPolicy: () => "show-everything" }, undefined, [["o", "Password: "], ["i", "hunter2\r"]]), ["\r"]);
});

// @covers recording: Input recording consent
test("a recording that declines input capture stays without input whatever the server setting", async () => {
  const on = { captureInput: () => true, sensitiveInputPolicy: () => "mask" };
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-input-declined-"));
  try {
    const service = new RecordingService({ homeDirectory: home, recordingRoot: join(home, "recordings"), serverId: "server-a" });
    service.setInputSettings(on);
    const declined = service.start("session-a", { projectId: "project-a", captureInput: false });
    service.appendInput("session-a", "token\r");
    service.setInputCapture("session-a", true);
    service.appendInput("session-a", "after\r");
    service.setInputCapture("session-a", false);
    service.appendInput("session-a", "again\r");
    service.stop("session-a");
    const content = service.readRecordingChunk({ recordingId: declined.recordingId, maxBytes: 64 * 1024 }).content;
    const inputs = content.split("\n").filter(Boolean).slice(1).map((line) => JSON.parse(line)).filter((event) => event[1] === "i").map((event) => event[2]);
    assert.deepEqual(inputs, ["after\r"]);
  } finally { await rm(home, { recursive: true, force: true }); }
  // A recording that asks to drop sensitive input keeps drop under a mask setting.
  const home2 = await mkdtemp(join(tmpdir(), "terminay-recording-input-drop-"));
  try {
    const service = new RecordingService({ homeDirectory: home2, recordingRoot: join(home2, "recordings"), serverId: "server-a" });
    service.setInputSettings(on);
    const started = service.start("session-a", { projectId: "project-a", sensitiveInputPolicy: "drop" });
    service.appendOutput("session-a", "Password: ");
    service.appendInput("session-a", "hunter2\r");
    service.stop("session-a");
    const content = service.readRecordingChunk({ recordingId: started.recordingId, maxBytes: 64 * 1024 }).content;
    assert.deepEqual(content.split("\n").filter(Boolean).slice(1).map((line) => JSON.parse(line)).filter((event) => event[1] === "i").map((event) => event[2]), ["\r"]);
  } finally { await rm(home2, { recursive: true, force: true }); }
});

// @covers recording: Input recording consent
test("masked sensitive input hides every character, not only ASCII", async () => {
  const mask = { captureInput: () => true, sensitiveInputPolicy: () => "mask" };
  assert.deepEqual(await inputEventsWith({}, mask, [["o", "Password: "], ["i", "pässwörd密\r"]]), ["*********\r"]);
});

// @covers recording: Writer integrity
test("event line bounds account for escapes, UTF-8, timestamps and the newline", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-line-bound-"));
  const maxChunkBytes = 512;
  const maxEventBytes = 200;
  let now = Date.parse("2026-12-22T12:00:00Z");
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: join(home, "recordings"),
    maxChunkBytes,
    maxEventBytes,
    now: () => new Date(now),
  });
  t.after(async () => {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  });
  const sessionId = "line-bound";
  const { recordingId } = service.start(sessionId, { captureInput: true });
  const escaped = `"\\\n\t${String.fromCharCode(0).repeat(60)}`;
  const lineSize = Buffer.byteLength(`${JSON.stringify([1.234, "o", escaped])}\n`);
  const exactFit = escaped + "a".repeat(maxChunkBytes - lineSize);
  const unicodeBoundary = `${exactFit.slice(0, -2)}🙂é\ud800`;
  now += 1234;
  service.appendOutput(sessionId, exactFit);
  now += 1234;
  service.appendOutput(sessionId, `${exactFit}a`);
  now += 1234;
  const unsubscribe = service.subscribe(() => {
    unsubscribe();
    now += 500;
    service.appendResize(sessionId, 90, 25);
  });
  service.appendOutput(sessionId, unicodeBoundary);
  now += 1234;
  service.appendInput(sessionId, unicodeBoundary);
  now += 1234;
  service.appendMarker(sessionId, unicodeBoundary);
  now += 1234;
  service.appendOutput(sessionId, "b".repeat(maxEventBytes + 1));
  service.stop(sessionId);

  const lines = [];
  let start = 0;
  let chunk;
  do {
    chunk = service.readRecordingChunk({ recordingId, maxBytes: maxChunkBytes, start });
    assert.ok(chunk.nextOffset > start);
    assert.ok(chunk.content.endsWith("\n"));
    lines.push(...chunk.content.slice(0, -1).split("\n"));
    start = chunk.nextOffset;
  } while (!chunk.eof);
  assert.equal(chunk.incompleteTail, false);
  assert.equal(Buffer.byteLength(`${lines[1]}\n`), maxChunkBytes);

  const events = lines.slice(1).map((line) => JSON.parse(line));
  assert.deepEqual(events, [
    [1.234, "o", exactFit],
    [1.234, "o", exactFit],
    [0, "o", "a"],
    [1.234, "o", exactFit.slice(0, -2)],
    [0, "o", "🙂é\ud800"],
    [0.5, "r", "90x25"],
    ...["i", "m"].flatMap((code) => [
      [1.234, code, exactFit.slice(0, -2)],
      [0, code, "🙂é\ud800"],
    ]),
    [1.234, "o", "b".repeat(maxEventBytes)],
    [0, "o", "b"],
  ]);
  const [metadata] = service.listRecordings();
  assert.equal(metadata.recordingState, "completed");
  assert.equal(metadata.eventCount, events.length);
  assert.equal(metadata.bytesWritten, start);
  assert.equal(metadata.castSize, start);
});

// @covers recording: Recording failure does not affect the PTY
test("an event that cannot fit the replay limit fails before any piece is written", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-unrepresentable-"));
  const service = new RecordingService({
    homeDirectory: home,
    recordingRoot: join(home, "recordings"),
    maxChunkBytes: 16,
    now: () => new Date("2026-12-22T12:00:00Z"),
  });
  t.after(async () => {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  });
  const started = service.start("unrepresentable");
  service.appendOutput("unrepresentable", "prefixaaaaaaaaaaaaaaaaaa\0");
  const failed = service.getState("unrepresentable");
  assert.equal(failed.status, "failed");
  assert.equal(failed.eventCount, 0);
  assert.equal(failed.bytesWritten, started.bytesWritten);
});
