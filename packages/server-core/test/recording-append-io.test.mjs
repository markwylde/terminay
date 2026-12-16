import assert from "node:assert/strict";
import fs from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { RecordingService } from "../dist/index.js";

const CHUNKS = 200;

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

async function recordingFiles(root) {
  const files = await filesUnder(root);
  return {
    cast: files.find((file) => file.endsWith(".cast")),
    sidecar: files.find((file) => file.endsWith(".json")),
  };
}

async function readSidecar(root) {
  return JSON.parse(await readFile((await recordingFiles(root)).sidecar, "utf8"));
}

/** Count the synchronous file calls made while `run` executes. Every module
 * that imports node:fs sees the counting wrappers, because
 * syncBuiltinESMExports updates the named ESM exports too. `fail` may throw
 * from a wrapped call to inject a fault. */
function countFsCalls(run, fail = () => undefined) {
  const names = ["fsyncSync", "openSync", "renameSync", "writeSync", "realpathSync", "closeSync"];
  const counts = Object.fromEntries(names.map((name) => [name, 0]));
  counts.castOpens = 0;
  const originals = Object.fromEntries(names.map((name) => [name, fs[name]]));
  for (const name of names) {
    fs[name] = (...args) => {
      counts[name] += 1;
      if (name === "openSync" && String(args[0]).endsWith(".cast")) counts.castOpens += 1;
      fail(name, args);
      return originals[name](...args);
    };
  }
  syncBuiltinESMExports();
  try {
    run();
  } finally {
    for (const name of names) fs[name] = originals[name];
    syncBuiltinESMExports();
  }
  return counts;
}

function newService(home) {
  const root = join(home, "recordings");
  return { root, service: new RecordingService({ homeDirectory: home, recordingRoot: root }) };
}

// @covers recording: A recorded event is written without a disk flush
test("a burst of recorded output chunks does not fsync, reopen the cast, or rewrite the sidecar per chunk", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    service.start("session-io", { title: "Noisy build" });

    const counts = countFsCalls(() => {
      for (let index = 0; index < CHUNKS; index += 1)
        service.appendOutput("session-io", `line ${index}\r\n`);
    });
    console.log(`fs calls during ${CHUNKS} output chunks: ${JSON.stringify(counts)}`);

    // The first event after a quiet period runs the ramp at once: one cast
    // flush and one durable sidecar replace (file and directory flush). Every
    // later chunk inside the interval collapses into one run at its end.
    assert.ok(counts.fsyncSync <= 3, `expected flushes bounded by the ramp, saw ${counts.fsyncSync} fsyncs for ${CHUNKS} chunks`);
    assert.ok(counts.renameSync <= 1, `expected at most one sidecar replace, saw ${counts.renameSync} for ${CHUNKS} chunks`);
    assert.equal(counts.castOpens, 0, `expected the cast to stay open, saw ${counts.castOpens} opens for ${CHUNKS} chunks`);
    assert.ok(counts.realpathSync <= 4, `expected no path resolution per chunk, saw ${counts.realpathSync}`);
    assert.equal(service.getState("session-io").eventCount, CHUNKS);

    const stopCounts = countFsCalls(() => service.stop("session-io"));
    assert.ok(stopCounts.fsyncSync >= 1, "stopping flushes the cast to stable storage");
    const { cast } = await recordingFiles(root);
    const text = await readFile(cast, "utf8");
    const events = text.trim().split("\n").slice(1).map((line) => JSON.parse(line));
    assert.deepEqual(
      events.map((event) => event[2]),
      Array.from({ length: CHUNKS }, (_, index) => `line ${index}\r\n`),
    );
    const metadata = await readSidecar(root);
    assert.equal(metadata.recordingState, "completed");
    assert.equal(metadata.eventCount, CHUNKS);
    assert.equal(metadata.castSize, Buffer.byteLength(text));
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: A recorded event is written without a disk flush
test("input, resize and marker events do not flush or rewrite the sidecar per event either", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { service } = newService(home);
  try {
    service.start("session-mixed", { title: "Mixed", captureInput: true });
    service.appendOutput("session-mixed", "ready\r\n");
    const counts = countFsCalls(() => {
      for (let index = 0; index < 50; index += 1) {
        service.appendInput("session-mixed", "a");
        service.appendResize("session-mixed", 100 + index, 24);
        service.appendMarker("session-mixed", `m${index}`);
      }
    });
    assert.equal(counts.renameSync, 0, `saw ${counts.renameSync} sidecar replaces for 150 events`);
    assert.equal(counts.fsyncSync, 0, `saw ${counts.fsyncSync} fsyncs for 150 events`);
    assert.equal(service.getState("session-mixed").eventCount, 151);
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: A recorded event is written without a disk flush
test("an active recording's sidecar catches up behind the ramp, reads show live counts, and nothing is written after stop", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    const started = service.start("session-live", { title: "Live" });
    for (let index = 0; index < CHUNKS; index += 1)
      service.appendOutput("session-live", `line ${index}\r\n`);

    const [listed] = service.listRecordings();
    assert.equal(listed.eventCount, CHUNKS);
    assert.equal(listed.recordingState, "recording");
    assert.equal(service.getRecording(started.recordingId).eventCount, CHUNKS);

    assert.ok((await readSidecar(root)).eventCount < CHUNKS, "the sidecar is not rewritten per chunk");
    // The first ramp interval is one second; the collapsed write lands at its end.
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    const caughtUp = await readSidecar(root);
    assert.equal(caughtUp.eventCount, CHUNKS);
    assert.equal(caughtUp.recordingState, "recording");

    service.appendOutput("session-live", "last\r\n");
    service.appendOutput("session-live", "very last\r\n");
    service.stop("session-live");
    const { sidecar } = await recordingFiles(root);
    const stoppedAt = (await stat(sidecar)).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 2_300));
    assert.equal((await stat(sidecar)).mtimeMs, stoppedAt, "the ramp does not outlive the recording");
    const final = await readSidecar(root);
    assert.equal(final.recordingState, "completed");
    assert.equal(final.eventCount, CHUNKS + 2);
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Recording failure does not affect the PTY
test("a failed cast write closes the writer and marks the recording failed", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    service.start("session-fail", { title: "Disk full" });
    service.appendOutput("session-fail", "before\r\n");
    let failed = false;
    const counts = countFsCalls(
      () => service.appendOutput("session-fail", "after\r\n"),
      (name) => {
        // Only the cast write fails; the failed state still reaches the sidecar.
        if (name === "writeSync" && !failed) {
          failed = true;
          throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
        }
      },
    );
    assert.ok(counts.closeSync >= 1, "the failed writer's descriptor is closed");
    const state = service.getState("session-fail");
    assert.equal(state.status, "failed");
    assert.equal(state.errorMessage, "The recording could not be written.");
    assert.equal((await readSidecar(root)).recordingState, "failed");
    const later = countFsCalls(() => service.appendOutput("session-fail", "ignored\r\n"));
    assert.equal(later.writeSync, 0, "a failed recording writes nothing more");
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});
