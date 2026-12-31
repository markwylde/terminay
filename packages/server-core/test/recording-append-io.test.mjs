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
  counts.castFds = [];
  counts.fsyncedFds = [];
  counts.closedFds = [];
  const originals = Object.fromEntries(names.map((name) => [name, fs[name]]));
  for (const name of names) {
    fs[name] = (...args) => {
      counts[name] += 1;
      if (name === "fsyncSync") counts.fsyncedFds.push(args[0]);
      if (name === "closeSync") counts.closedFds.push(args[0]);
      fail(name, args);
      const result = originals[name](...args);
      if (name === "openSync" && String(args[0]).endsWith(".cast")) {
        counts.castOpens += 1;
        counts.castFds.push(result);
      }
      return result;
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

function newService(home, options = {}) {
  const root = join(home, "recordings");
  return { root, service: new RecordingService({ homeDirectory: home, recordingRoot: root, ...options }) };
}

// @covers recording: A recorded event is written without a disk flush
test("a burst of recorded output chunks does not fsync, reopen the cast, or rewrite the sidecar per chunk", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home, { maxChunkBytes: 512 });
  const escaped = String.fromCharCode(0).repeat(90);
  const output = Array.from({ length: CHUNKS }, (_, index) =>
    `line ${index}${index % 2 === 0 ? "" : escaped}\r\n`,
  );
  try {
    const opened = countFsCalls(() => service.start("session-io", { title: "Noisy build" }));
    const [castFd] = opened.castFds;
    assert.equal(typeof castFd, "number", "start opens the cast once");

    const counts = countFsCalls(() => {
      for (const chunk of output) service.appendOutput("session-io", chunk);
    });
    console.log(`fs calls during ${CHUNKS} output chunks: ${JSON.stringify(counts)}`);

    // The first event after a quiet period runs the ramp at once: one cast
    // flush and one durable sidecar replace (file and directory flush). Every
    // later chunk inside the interval collapses into one run at its end.
    assert.ok(counts.fsyncSync <= 3, `expected flushes bounded by the ramp, saw ${counts.fsyncSync} fsyncs for ${CHUNKS} chunks`);
    assert.ok(counts.renameSync <= 1, `expected at most one sidecar replace, saw ${counts.renameSync} for ${CHUNKS} chunks`);
    assert.equal(counts.castOpens, 0, `expected the cast to stay open, saw ${counts.castOpens} opens for ${CHUNKS} chunks`);
    assert.ok(counts.realpathSync <= 4, `expected no path resolution per chunk, saw ${counts.realpathSync}`);
    const liveCount = service.getState("session-io").eventCount;
    assert.equal(liveCount, CHUNKS + CHUNKS / 2);

    const stopCounts = countFsCalls(() => service.stop("session-io"));
    assert.ok(stopCounts.fsyncedFds.includes(castFd), "stopping flushes the cast to stable storage");
    assert.ok(stopCounts.closedFds.includes(castFd), "stopping closes the cast");
    const { cast } = await recordingFiles(root);
    const text = await readFile(cast, "utf8");
    const events = text.trim().split("\n").slice(1).map((line) => JSON.parse(line));
    let next = 0;
    for (const [index, chunk] of output.entries()) {
      const recordCount = index % 2 === 0 ? 1 : 2;
      const records = events.slice(next, next + recordCount);
      assert.equal(records.length, recordCount);
      assert.equal(records.map((event) => event[2]).join(""), chunk);
      if (recordCount === 2) assert.equal(records[1][0], 0);
      next += recordCount;
    }
    assert.equal(next, events.length);
    const metadata = await readSidecar(root);
    assert.equal(metadata.recordingState, "completed");
    assert.equal(metadata.eventCount, events.length);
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
    // The first captured input is written at once; later ones ride the ramp.
    service.appendInput("session-mixed", "a");
    const counts = countFsCalls(() => {
      for (let index = 0; index < 50; index += 1) {
        service.appendInput("session-mixed", "a");
        service.appendResize("session-mixed", 100 + index, 24);
        service.appendMarker("session-mixed", `m${index}`);
      }
    });
    assert.equal(counts.renameSync, 0, `saw ${counts.renameSync} sidecar replaces for 150 events`);
    assert.equal(counts.fsyncSync, 0, `saw ${counts.fsyncSync} fsyncs for 150 events`);
    assert.equal(service.getState("session-mixed").eventCount, 152);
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

// @covers recording: A recorded event is written without a disk flush
// @covers recording: Recording failure does not affect the PTY
test("a failed continuation write closes the writer and counts only complete events", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home, { maxChunkBytes: 512 });
  try {
    const [castFd] = countFsCalls(() => service.start("session-fail", { title: "Disk full" })).castFds;
    service.appendOutput("session-fail", "before\r\n");
    let castWrites = 0;
    const counts = countFsCalls(
      () => service.appendOutput("session-fail", String.fromCharCode(0).repeat(90)),
      (name, args) => {
        if (name === "writeSync" && args[0] === castFd && ++castWrites === 2) {
          throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
        }
      },
    );
    assert.ok(counts.closedFds.includes(castFd), "the failed writer's descriptor is closed");
    const state = service.getState("session-fail");
    assert.equal(state.status, "failed");
    assert.equal(state.errorMessage, "The recording could not be written.");
    const metadata = await readSidecar(root);
    const { cast } = await recordingFiles(root);
    const content = await readFile(cast, "utf8");
    assert.equal(content.trimEnd().split("\n").length, 3, "header, prior output and first piece");
    assert.equal(state.eventCount, 2);
    assert.equal(state.bytesWritten, Buffer.byteLength(content));
    assert.equal(metadata.recordingState, "failed");
    assert.equal(metadata.eventCount, state.eventCount);
    assert.equal(metadata.bytesWritten, state.bytesWritten);
    const later = countFsCalls(() => service.appendOutput("session-fail", "ignored\r\n"));
    assert.equal(later.writeSync, 0, "a failed recording writes nothing more");

    const { cast, sidecar } = await recordingFiles(root);
    const failedCast = await readFile(cast, "utf8");
    const failedSidecar = await readFile(sidecar, "utf8");
    const retried = service.start("session-fail");
    assert.equal(retried.status, "recording");
    assert.notEqual(retried.recordingId, state.recordingId);
    service.appendOutput("session-fail", "first event after retry\r\n");
    service.stop("session-fail");
    assert.equal(await readFile(cast, "utf8"), failedCast);
    assert.equal(await readFile(sidecar, "utf8"), failedSidecar);
    assert.equal(service.getRecording(retried.recordingId).recordingState, "completed");
    const retryCast = service.readRecordingChunk({ recordingId: retried.recordingId }).content;
    assert.match(retryCast, /first event after retry/);
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Recording failure does not affect the PTY
test("a cast that fails to flush, or was removed, ends the recording failed rather than completed", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    const [castFd] = countFsCalls(() => service.start("session-flush", { title: "Flush fails" })).castFds;
    service.appendOutput("session-flush", "data\r\n");
    let injected = false;
    const state = (() => {
      let result;
      countFsCalls(
        () => {
          result = service.stop("session-flush");
        },
        (name, args) => {
          // Once: the descriptor number is reused after the cast closes.
          if (name === "fsyncSync" && args[0] === castFd && !injected) {
            injected = true;
            throw Object.assign(new Error("I/O error"), { code: "EIO" });
          }
        },
      );
      return result;
    })();
    assert.equal(state.status, "failed");
    assert.equal((await readSidecar(root)).recordingState, "failed");

    service.start("session-gone", { title: "Removed" });
    service.appendOutput("session-gone", "data\r\n");
    const casts = (await filesUnder(root)).filter((file) => file.endsWith(".cast"));
    const goneCast = casts.find((file) => !file.endsWith(`${state.recordingId}.cast`));
    await rm(goneCast);
    service.appendOutput("session-gone", "more\r\n");
    assert.equal(service.stop("session-gone").status, "failed");
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: A recorded event is written without a disk flush
test("the first captured input is written to the sidecar at once, even while the ramp is holding writes", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    service.start("session-input", { title: "Input", captureInput: true });
    service.appendOutput("session-input", "prompt> ");
    service.appendOutput("session-input", "more output");
    assert.equal((await readSidecar(root)).capturedInput, false);
    service.appendInput("session-input", "l");
    const metadata = await readSidecar(root);
    assert.equal(metadata.capturedInput, true);
    assert.equal(metadata.inputPolicy, "record-with-sensitive-filter");
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});

// @covers recording: Storage safety and recovery
test("restart recovery takes the event count, size and input flag from the cast, not the trailing sidecar", async () => {
  const home = await mkdtemp(join(tmpdir(), "terminay-recording-append-io-"));
  const { root, service } = newService(home);
  try {
    const started = service.start("session-crash", { title: "Crash", captureInput: true });
    service.appendOutput("session-crash", "first\r\n");
    for (let index = 0; index < CHUNKS; index += 1) service.appendOutput("session-crash", `line ${index}\r\n`);
    service.appendResize("session-crash", 132, 40);
    service.appendInput("session-crash", "y");
    service.appendOutput("session-crash", "after input\r\n");
    const trailing = await readSidecar(root);
    assert.ok(trailing.eventCount < CHUNKS + 4, "the sidecar trails the cast before the crash");

    // A second service on the same root is the server after a crash: the
    // first never finalized.
    const restarted = new RecordingService({ homeDirectory: home, recordingRoot: root });
    try {
      const recovered = restarted.getRecording(started.recordingId);
      assert.equal(recovered.recordingState, "interrupted");
      assert.equal(recovered.eventCount, CHUNKS + 4);
      const metadata = await readSidecar(root);
      assert.equal(metadata.eventCount, CHUNKS + 4);
      assert.equal(metadata.capturedInput, true);
      assert.equal(metadata.finalCols, 132);
      assert.equal(metadata.finalRows, 40);
      assert.equal(metadata.castSize, (await stat((await recordingFiles(root)).cast)).size);
    } finally {
      restarted.shutdown();
    }
  } finally {
    service.shutdown();
    await rm(home, { recursive: true, force: true });
  }
});
