import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import fs, { mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  launchDetachedSessionHolder,
  launchSessionHolder,
  readHolderRecords,
  sessionHolderRecordPath,
} from "../dist/index.js";

/**
 * A host whose inotify limits are spent refuses every fs.watch with EMFILE or
 * ENOSPC. A holder launch must still settle on the holder's own readiness
 * descriptor, or on the record file once it appears, so terminals still start.
 * This file replaces fs.watch for its whole process, so it runs on its own.
 */

const ENTRY = fileURLToPath(new URL("./fixtures/session-holder-entry.mjs", import.meta.url));
const realWatch = fs.watch;

function refuseWatch(t, code) {
  fs.watch = (path) => {
    const why = code === "EMFILE" ? "too many open files" : "System limit for number of file watchers reached";
    throw Object.assign(new Error(`${code}: ${why}, watch '${path}'`), {
      code,
      syscall: "watch",
      path,
    });
  };
  syncBuiltinESMExports();
  t.after(() => {
    fs.watch = realWatch;
    syncBuiltinESMExports();
  });
}

/** A watch that starts, then fails, as one does when its instance is reclaimed. */
function failingWatch(t, code) {
  const watchers = [];
  fs.watch = () => {
    const watcher = new EventEmitter();
    watcher.closed = 0;
    watcher.close = () => { watcher.closed += 1; };
    watchers.push(watcher);
    return watcher;
  };
  syncBuiltinESMExports();
  t.after(() => {
    fs.watch = realWatch;
    syncBuiltinESMExports();
  });
  return {
    watchers,
    fail: () => {
      for (const watcher of watchers)
        watcher.emit("error", Object.assign(new Error(`${code}: watch failed`), { code }));
    },
  };
}

function dataRootFor(t) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "thw-")));
  t.after(() => {
    for (const record of readHolderRecords(dataRoot)) {
      try { process.kill(record.pid, "SIGKILL"); } catch { /* already gone */ }
    }
    rmSync(dataRoot, { recursive: true, force: true });
  });
  return dataRoot;
}

/** Whether a promise has settled, once every event already queued has run. */
async function settledYet(promise) {
  let settled = false;
  promise.then(() => { settled = true; }, () => { settled = true; });
  await new Promise((resolve) => setImmediate(resolve));
  return settled;
}

function fakeHolderProcess() {
  const child = new EventEmitter();
  child.killed = 0;
  child.kill = () => { child.killed += 1; };
  return child;
}

/** Above any pid_max, so no process has it and clean-up signals none. */
const NO_SUCH_PID = 2_147_483_646;

function writeRecord(dataRoot, generation) {
  const pid = NO_SUCH_PID;
  const target = sessionHolderRecordPath(dataRoot, generation);
  writeFileSync(`${target}.tmp`, JSON.stringify({
    generation, pid, buildId: "build-a", versions: [1], credential: "c", socketPath: "", startedAt: 7,
  }));
  renameSync(`${target}.tmp`, target);
}

for (const code of ["EMFILE", "ENOSPC"]) {
  // @covers server-runtime-and-protocol: A session holder launch does not depend on watching the holder directory
  test(`a real holder starts when fs.watch throws ${code}, on its readiness descriptor alone`, async (t) => {
    const dataRoot = dataRootFor(t);
    refuseWatch(t, code);
    const generation = code === "EMFILE" ? "1111111111111111" : "2222222222222222";
    let real;
    const launch = ({ env }) => {
      real = launchDetachedSessionHolder(process.execPath, [ENTRY], { ...process.env, ...env });
      return real;
    };
    t.after(async () => {
      if (real === undefined || real.exitCode !== null) return;
      const exited = new Promise((resolve) => real.once("exit", resolve));
      try { real.kill("SIGKILL"); } catch { /* already gone */ }
      real.ref();
      await exited;
    });
    const record = await launchSessionHolder({ dataRoot, buildId: "build-a", launch }, generation, null);
    assert.equal(record.generation, generation);
    assert.equal(record.pid, real.pid);
  });
}

test("a holder with no readiness descriptor is found by polling its record when fs.watch throws", async (t) => {
  const dataRoot = dataRootFor(t);
  refuseWatch(t, "EMFILE");
  const generation = "3333333333333333";
  const child = fakeHolderProcess();
  const launching = launchSessionHolder({ dataRoot, buildId: "build-a", launch: () => child }, generation, null);
  // Written after the launch has begun, so only a later look can find it.
  await new Promise((resolve) => setImmediate(resolve));
  writeRecord(dataRoot, generation);
  const record = await launching;
  assert.equal(record.generation, generation);
  assert.equal(child.listenerCount("exit"), 0, "the launch still listens to a holder it settled on");
});

test("a watch that fails after it started does not fail the launch", async (t) => {
  const dataRoot = dataRootFor(t);
  const watch = failingWatch(t, "ENOSPC");
  const generation = "4444444444444444";
  const child = fakeHolderProcess();
  const launching = launchSessionHolder({ dataRoot, buildId: "build-a", launch: () => child }, generation, null);
  await new Promise((resolve) => setImmediate(resolve));
  watch.fail();
  assert.ok(watch.watchers.length > 0 && watch.watchers.every((w) => w.closed >= 1), "the failed watch was left open");
  writeRecord(dataRoot, generation);
  const record = await launching;
  assert.equal(record.generation, generation);
});

test("a holder whose descriptor closes before its record can be read is still found once the watch has failed", async (t) => {
  const dataRoot = dataRootFor(t);
  const watch = failingWatch(t, "EMFILE");
  const generation = "7777777777777777";
  const child = fakeHolderProcess();
  child.stdio = [null, null, null, new PassThrough()];
  const launching = launchSessionHolder({ dataRoot, buildId: "build-a", launch: () => child }, generation, null);
  await new Promise((resolve) => setImmediate(resolve));
  watch.fail();
  // The descriptor's close is one look, and it finds nothing: as when the
  // read fails on a host out of descriptors.
  child.stdio[3].end();
  await new Promise((resolve) => child.stdio[3].once("close", resolve));
  assert.equal(await settledYet(launching), false, "the launch settled with no record");
  writeRecord(dataRoot, generation);
  const record = await launching;
  assert.equal(record.generation, generation);
});

// @covers server-runtime-and-protocol: A session holder launch does not depend on watching the holder directory
test("a holder that exits is still reported when fs.watch throws", async (t) => {
  const dataRoot = dataRootFor(t);
  refuseWatch(t, "EMFILE");
  const child = fakeHolderProcess();
  const launching = launchSessionHolder({ dataRoot, buildId: "build-a", launch: () => child }, "5555555555555555", null);
  await new Promise((resolve) => setImmediate(resolve));
  child.emit("exit", 3, null);
  await assert.rejects(launching, { message: "session holder exited before it was ready (exit code 3)" });
});

// @covers server-runtime-and-protocol: A session holder launch does not depend on watching the holder directory
test("a launch abandoned while fs.watch throws fails with the caller's reason and ends its holder", async (t) => {
  const dataRoot = dataRootFor(t);
  refuseWatch(t, "ENOSPC");
  const child = fakeHolderProcess();
  const abort = new AbortController();
  const launching = launchSessionHolder({ dataRoot, buildId: "build-a", launch: () => child }, "6666666666666666", null, abort.signal);
  await new Promise((resolve) => setImmediate(resolve));
  abort.abort(new Error("caller left"));
  await assert.rejects(launching, { message: "caller left" });
  assert.equal(child.killed, 1);
});
