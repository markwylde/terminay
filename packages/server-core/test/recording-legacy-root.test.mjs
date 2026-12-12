import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { RecordingService } from "../dist/index.js";

test("legacy recording roots are referenced metadata-only and survive an unavailable volume", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-legacy-root-"));
  const currentRoot = join(home, "current");
  const legacyRoot = join(home, "legacy-volume");
  const recordingId = "legacy-recording-01";
  const legacyDate = join(legacyRoot, "2025-02-03");
  const castPath = join(legacyDate, `${recordingId}.cast`);
  const metadataPath = join(legacyDate, `${recordingId}.json`);
  try {
    await mkdir(legacyDate, { recursive: true });
    await writeFile(castPath, `${JSON.stringify({ version: 3, term: { cols: 80, rows: 24 }, timestamp: 1_738_588_800, title: "Imported legacy" })}\n[0,"o","legacy output\\n"]\n`);
    await writeFile(metadataPath, JSON.stringify({
      version: 2,
      recordingId,
      sessionId: "legacy-session",
      recordingState: "completed",
      startedAt: "2025-02-03T00:00:00.000Z",
      endedAt: "2025-02-03T00:01:00.000Z",
      relativeCastPath: "2025-02-03/legacy-recording-01.cast",
      title: "Imported legacy",
    }));
    const service = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    const imported = service.importLegacyRoot(legacyRoot);
    assert.equal(imported.available, true);
    assert.equal(imported.recordingCount, 1);
    assert.match(imported.rootId, /^root-[0-9a-f]{8}$/);
    assert.equal(JSON.stringify(imported).includes(home), false);
    const [item] = service.listRecordings({ search: "Imported legacy" });
    assert.equal(item.recordingId, recordingId);
    assert.equal(item.recordingState, "completed");
    assert.equal((await stat(castPath)).isFile(), true);
    assert.equal((await stat(metadataPath)).isFile(), true);

    const unavailablePath = join(home, "legacy-unmounted");
    await rename(legacyRoot, unavailablePath);
    const restarted = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    const unavailable = restarted.importRecordingRoot(legacyRoot);
    assert.equal(unavailable.available, false);
    assert.equal(unavailable.recordingCount, 0);
    assert.equal(JSON.stringify(unavailable).includes(home), false);
    await rename(unavailablePath, legacyRoot);
    const remounted = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    const availableAgain = remounted.importRecordingRoot(legacyRoot);
    assert.equal(availableAgain.rootId, imported.rootId);
    assert.equal(availableAgain.available, true);
    assert.equal(remounted.listRecordings().some((entry) => entry.recordingId === recordingId), true);
    const index = JSON.parse(await readFile(join(home, ".terminay", "recording-roots.json"), "utf8"));
    assert.equal(index.roots.some((root) => root.endsWith("/legacy-volume")), true);
  } finally { await rm(home, { recursive: true, force: true }); }
});

// @covers recording: Recording roots touch only recording files
test("an imported root lists only recordings, never an unrelated JSON file (#1036)", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-foreign-json-"));
  const currentRoot = join(home, "current");
  const legacyRoot = join(home, "project-checkout");
  const recordingId = "legacy-recording-02";
  const legacyDate = join(legacyRoot, "2025-02-04");
  const packageJson = join(legacyRoot, "package.json");
  const packageText = `${JSON.stringify({ name: "not-a-recording", recordingState: "recording" }, null, 2)}\n`;
  const castlessId = "castless-recording-03";
  try {
    await mkdir(legacyDate, { recursive: true });
    await writeFile(packageJson, packageText);
    await writeFile(join(legacyDate, `${recordingId}.cast`), `${JSON.stringify({ version: 3, term: { cols: 80, rows: 24 }, timestamp: 1_738_675_200 })}\n`);
    await writeFile(join(legacyDate, `${recordingId}.json`), JSON.stringify({
      version: 2,
      recordingId,
      recordingState: "completed",
      startedAt: "2025-02-04T00:00:00.000Z",
      relativeCastPath: `2025-02-04/${recordingId}.cast`,
      title: "Real recording",
    }));
    await writeFile(join(legacyDate, `${castlessId}.json`), JSON.stringify({
      version: 2,
      recordingId: castlessId,
      recordingState: "completed",
      startedAt: "2025-02-04T00:00:00.000Z",
      relativeCastPath: `2025-02-04/${castlessId}.cast`,
      title: "Cast went missing",
    }));
    const service = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    service.importLegacyRoot(legacyRoot);
    const ids = service.listRecordings().map((entry) => entry.recordingId).sort();
    assert.deepEqual(ids, [castlessId, recordingId].sort());
    assert.equal(await readFile(packageJson, "utf8"), packageText);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("a root lists cast-less complete sidecars as unavailable and skips every other cast-less JSON (#1036)", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-castless-"));
  const currentRoot = join(home, "current");
  const legacyRoot = join(home, "legacy");
  const day = join(legacyRoot, "2025-02-05");
  const recorded = (recordingId, extra = {}) => ({
    version: 3,
    recordingId,
    recordingState: "recording",
    startedAt: "2025-02-05T00:00:00.000Z",
    relativeCastPath: `2025-02-05/${recordingId}.cast`,
    ...extra,
  });
  const rejected = {
    "empty.json": recorded("rejected-empty", { relativeCastPath: "" }),
    "absolute.json": recorded("rejected-absolute", { relativeCastPath: "/etc/x.cast" }),
    "escaping.json": recorded("rejected-escaping", { relativeCastPath: "../outside.cast" }),
    "trailing.json": recorded("rejected-trailing", { relativeCastPath: "2025-02-05/x.cast/" }),
    "not-cast.json": recorded("rejected-not-cast", { relativeCastPath: "notes.txt" }),
    "bad-id.json": recorded("../bad"),
    "old-version.json": recorded("rejected-version", { version: 1 }),
  };
  try {
    await mkdir(day, { recursive: true });
    await writeFile(join(day, "castless-v3.json"), JSON.stringify(recorded("castless-v3")));
    await writeFile(join(day, "castless-v2.json"), JSON.stringify(recorded("castless-v2", { version: 2, recordingState: "completed" })));
    // A complete sidecar beside a directory and a symlink named like its cast.
    await mkdir(join(day, "beside-dir.cast"));
    await writeFile(join(day, "beside-dir.json"), JSON.stringify(recorded("beside-dir", { recordingState: "completed" })));
    await writeFile(join(home, "elsewhere.cast"), "");
    await symlink(join(home, "elsewhere.cast"), join(day, "beside-link.cast"));
    await writeFile(join(day, "beside-link.json"), JSON.stringify(recorded("beside-link", { recordingState: "completed" })));
    for (const [name, value] of Object.entries(rejected)) await writeFile(join(day, name), JSON.stringify(value));
    const before = new Map();
    for (const name of [...Object.keys(rejected), "castless-v3.json"]) before.set(name, await readFile(join(day, name), "utf8"));

    const service = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    service.importLegacyRoot(legacyRoot);
    const listed = new Map(service.listRecordings().map((entry) => [entry.recordingId, entry]));
    assert.deepEqual([...listed.keys()].sort(), ["beside-dir", "beside-link", "castless-v2", "castless-v3"]);
    // beside-link is left out: availability follows the link, while replay
    // authorization rejects it; that predates #1036.
    for (const id of ["beside-dir", "castless-v2", "castless-v3"]) assert.equal(listed.get(id).castAvailable, false, id);
    assert.equal(listed.get("castless-v3").recordingState, "interrupted");
    for (const [name, text] of before) assert.equal(await readFile(join(day, name), "utf8"), text, name);
  } finally { await rm(home, { recursive: true, force: true }); }
});

test("a foreign JSON in the server's own recording root survives startup recovery (#1036)", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-own-root-"));
  const currentRoot = join(home, "current");
  const packageJson = join(currentRoot, "package.json");
  const text = `${JSON.stringify({ name: "x", recordingState: "recording" })}\n`;
  try {
    await mkdir(currentRoot, { recursive: true });
    await writeFile(packageJson, text);
    const service = new RecordingService({ homeDirectory: home, recordingRoot: currentRoot, serverId: "server-a" });
    assert.deepEqual(service.listRecordings(), []);
    assert.equal(await readFile(packageJson, "utf8"), text);
  } finally { await rm(home, { recursive: true, force: true }); }
});
