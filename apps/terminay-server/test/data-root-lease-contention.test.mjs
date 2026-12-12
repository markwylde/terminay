import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { DataRootInUseError, FileDataRootLease } from "../dist/dataRootLease.js";

// #1106: `BEGIN EXCLUSIVE` climbs through SQLite's shared, reserved and pending
// locks. A server that gives up on the first busy answer can be refused by
// another starting server's transient lock, while that one is refused in turn,
// so racing servers can all be refused a free data root.

const LOCK_FILE = ".terminay-server.lock.sqlite";
const OWNER_FILE = ".terminay-server.lock";
const leaseModule = new URL("../dist/dataRootLease.js", import.meta.url).href;
const STEP_MS = 20_000;

/** A wait that fails with `what` instead of hanging. */
async function within(promise, what, ms = STEP_MS) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} did not happen within ${ms} ms`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), "terminay-lease-race-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

const children = new Set();
test.after(() => {
  for (const child of children) child.kill("SIGKILL");
});

/** A Node child running `script`, whose output is read line by line. */
function child(script, args) {
  const spawned = spawn(process.execPath, ["--input-type=module", "-e", script, ...args], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  children.add(spawned);
  const exited = new Promise((resolve) => spawned.once("exit", resolve));
  exited.then(() => children.delete(spawned));
  const lines = [];
  const waiters = [];
  let buffered = "";
  spawned.stdout.setEncoding("utf8");
  spawned.stdout.on("data", (chunk) => {
    buffered += chunk;
    for (let newline = buffered.indexOf("\n"); newline >= 0; newline = buffered.indexOf("\n")) {
      lines.push(buffered.slice(0, newline));
      buffered = buffered.slice(newline + 1);
    }
    while (waiters.length > 0 && lines.length > 0) waiters.shift().resolve(lines.shift());
  });
  spawned.once("exit", (code, signal) => {
    for (const waiter of waiters.splice(0)) waiter.reject(new Error(`child exited (${code ?? signal}) before answering`));
  });
  return {
    process: spawned,
    line: (what) =>
      within(
        lines.length > 0 ? Promise.resolve(lines.shift()) : new Promise((resolve, reject) => waiters.push({ resolve, reject })),
        what,
      ),
    async stop() {
      if (spawned.exitCode === null && spawned.signalCode === null) spawned.kill("SIGKILL");
      await within(exited, "a child exiting once killed");
    },
  };
}

// Reports `ready`, waits for a line so that every starter tries at once, tries
// once, reports the outcome and holds whatever it got until it is killed.
const STARTER = `import { DataRootInUseError, FileDataRootLease } from ${JSON.stringify(leaseModule)};
process.stdin.once("data", async () => {
  try {
    globalThis.lease = new FileDataRootLease();
    await globalThis.lease.acquire(process.argv[1]);
    process.stdout.write("acquired\\n");
  } catch (error) {
    process.stdout.write(error instanceof DataRootInUseError ? "refused\\n" : "error " + error.message + "\\n");
  }
});
process.stdout.write("ready\\n");
setInterval(() => undefined, 1 << 30);
`;

async function raceStarters(root, count) {
  const starters = Array.from({ length: count }, () => child(STARTER, [root]));
  try {
    for (const starter of starters) assert.equal(await starter.line("a starter getting ready"), "ready");
    for (const starter of starters) starter.process.stdin.write("go\n");
    const outcomes = await Promise.all(starters.map((starter) => starter.line("a starter's outcome")));
    assert.deepEqual(
      outcomes.filter((outcome) => outcome !== "acquired" && outcome !== "refused"),
      [],
      "every starter that does not acquire is refused, never an error",
    );
    return outcomes.filter((outcome) => outcome === "acquired").length;
  } finally {
    await Promise.all(starters.map((starter) => starter.stop()));
  }
}

async function deadPid() {
  const gone = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await within(new Promise((resolve) => gone.once("exit", resolve)), "a short-lived process exiting");
  return gone.pid;
}

test("starters racing over a leftover lock: exactly one acquires the data root", async (t) => {
  const directory = await scratch(t);
  for (let round = 0; round < 10; round += 1) {
    const root = join(directory, `race-${round}`);
    // What a killed server leaves: the lock file, and a record naming it.
    const lease = new FileDataRootLease();
    await lease.acquire(root);
    await lease.release(root);
    await writeFile(join(root, OWNER_FILE), `${JSON.stringify({ pid: await deadPid(), startedAt: "2020-01-01T00:00:00.000Z" })}\n`);
    const acquired = await raceStarters(root, 12);
    assert.equal(acquired, 1, `round ${round}: ${acquired} of 12 starters acquired one data root`);
  }
});

test("another starter's transient lock does not refuse a start", async (t) => {
  const root = await scratch(t);
  const lease = new FileDataRootLease();
  await lease.acquire(root);
  await lease.release(root);
  // The reader holds SQLite's shared lock, as a starter on its way to the
  // exclusive one does, and lets it go 300 ms after it is told to.
  const reader = child(
    `import { DatabaseSync } from "node:sqlite";
const database = new DatabaseSync(process.argv[1]);
database.exec("BEGIN");
database.prepare("SELECT count(*) FROM sqlite_master").get();
process.stdin.once("data", () => setTimeout(() => database.exec("ROLLBACK"), 300));
process.stdout.write("shared\\n");
setInterval(() => undefined, 1 << 30);
`,
    [join(root, LOCK_FILE)],
  );
  t.after(() => reader.stop());
  assert.equal(await reader.line("the reader taking the shared lock"), "shared");
  await assert.rejects(
    new FileDataRootLease({ contentionWaitMs: 0 }).acquire(root),
    DataRootInUseError,
    "without a wait, a transient shared lock refuses the start",
  );
  reader.process.stdin.write("release\n");
  const started = performance.now();
  await lease.acquire(root);
  const waited = performance.now() - started;
  await lease.release(root);
  assert.ok(waited >= 200, `the start waited the transient lock out (${Math.round(waited)} ms)`);
});

test("a data root a running server holds is still refused, once the wait expires", async (t) => {
  const root = await scratch(t);
  const holder = child(
    `import { FileDataRootLease } from ${JSON.stringify(leaseModule)};
await new FileDataRootLease().acquire(process.argv[1]);
process.stdout.write("held\\n");
setInterval(() => undefined, 1 << 30);
`,
    [root],
  );
  t.after(() => holder.stop());
  assert.equal(await holder.line("the holder taking the data root"), "held");
  const started = performance.now();
  await assert.rejects(new FileDataRootLease({ contentionWaitMs: 100 }).acquire(root), (error) => {
    assert.ok(error instanceof DataRootInUseError);
    assert.equal(error.owner.pid, holder.process.pid, "the refusal names the holder");
    return true;
  });
  const waited = performance.now() - started;
  assert.ok(waited >= 90, `the start waited before refusing (${Math.round(waited)} ms)`);
  assert.ok(waited < 5_000, `and then refused (${Math.round(waited)} ms)`);
});

test("any contention wait is usable: whole, capped and non-negative", async (t) => {
  const root = await scratch(t);
  for (const contentionWaitMs of [Number.NaN, Number.POSITIVE_INFINITY, -5, -0.5, 0.5, 2 ** 40]) {
    const lease = new FileDataRootLease({ contentionWaitMs });
    await lease.acquire(root);
    await lease.release(root);
  }
});
