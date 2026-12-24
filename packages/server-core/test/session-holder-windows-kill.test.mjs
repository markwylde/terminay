import test from "node:test";
import assert from "node:assert/strict";
import { spawn as spawnProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { SessionHolder, SessionHolderClient } from "../dist/index.js";

const require = createRequire(import.meta.url);
const { WindowsTerminal } = require("node-pty/lib/windowsTerminal");

const KILL_GRACE_MS = 100;
const SHELL = `setInterval(() => {}, 1000); process.on("message", () => process.stdout.write("$ "));`;

/**
 * node-pty's own Windows `kill` and `_deferNoArgs` over a real child process.
 * The console's close is the child's end, and, as on Windows, calls made
 * before the first output are queued and run from the output callback.
 */
function windowsPty(t) {
  const terminals = [];
  return {
    terminals,
    spawn() {
      const shell = spawnProcess(process.execPath, ["-e", SHELL], { stdio: ["ignore", "pipe", "ignore", "ipc"] });
      t.after(() => shell.kill("SIGKILL"));
      const dataListeners = new Set();
      const terminal = Object.create(WindowsTerminal.prototype, {
        pid: { value: shell.pid },
        onData: { value: (listener) => { dataListeners.add(listener); return { dispose: () => dataListeners.delete(listener) }; } },
        onExit: {
          value: (listener) => {
            const forward = () => listener({ exitCode: 0 });
            shell.once("exit", forward);
            return { dispose: () => shell.off("exit", forward) };
          },
        },
      });
      Object.assign(terminal, { _isReady: false, _deferreds: [], closes: 0, calls: [], shell });
      terminal._close = () => {};
      terminal._agent = { resize: () => { terminal.calls.push("resize"); }, inSocket: { write: () => { terminal.calls.push("write"); } }, kill: () => { terminal.closes += 1; setTimeout(() => shell.kill("SIGKILL"), KILL_GRACE_MS * 2); } };
      shell.stdout.once("data", () => {
        terminal._isReady = true;
        for (const deferred of terminal._deferreds) deferred.run();
        terminal._deferreds = [];
      });
      shell.stdout.on("data", (bytes) => { for (const listener of [...dataListeners]) listener(String(bytes)); });
      /** The shell prints its first output. */
      terminal.print = async () => { shell.send("print"); await once(shell.stdout, "data"); };
      terminals.push(terminal);
      return terminal;
    },
  };
}

async function start(t) {
  const dataRoot = mkdtempSync(join(tmpdir(), "th-"));
  const pty = windowsPty(t);
  const holder = await SessionHolder.start({
    dataRoot,
    generation: "0123456789abcdef",
    buildId: "build-a",
    nodePty: pty,
    platform: "win32",
    limitMs: null,
    killGraceMs: KILL_GRACE_MS,
  });
  t.after(async () => {
    await holder.close("signal");
    rmSync(dataRoot, { recursive: true, force: true });
  });
  const client = await SessionHolderClient.connect({ socketPath: holder.socketPath, credential: holder.credential });
  t.after(() => client.close?.());
  const open = async (sessionId) => {
    await client.spawn({ sessionId, projectId: "p1", shellPath: "cmd.exe", args: [], cwd: tmpdir(), env: {}, cols: 80, rows: 24 });
    return pty.terminals.at(-1);
  };
  return { holder, client, open };
}

const ended = (terminal) => terminal.shell.exitCode !== null || terminal.shell.signalCode !== null;
async function until(condition) {
  const deadline = Date.now() + 3_000;
  while (!condition() && Date.now() < deadline) await delay(10);
  return condition();
}

// @covers server-runtime-and-protocol: A held terminal's process is ended on Windows
test("Windows: ending a held session ends its process, closing the console once", async (t) => {
  const { client, open } = await start(t);
  const other = await open("other");
  await other.print();
  const terminal = await open("s1");
  await terminal.print();
  await client.end("s1");
  assert.ok(await until(() => ended(terminal)), "the shell is still running after end()");
  await delay(KILL_GRACE_MS * 3);
  assert.equal(terminal.closes, 1);
  assert.ok(!ended(other));
});

// @covers server-runtime-and-protocol: A held terminal's process is ended on Windows
test("Windows: ending a held session before its first output does not throw", async (t) => {
  const { client, open } = await start(t);
  const other = await open("other");
  const terminal = await open("s1");
  await client.end("s1");
  // Past the grace period, so a second signal would be queued too.
  await delay(KILL_GRACE_MS * 3);
  await terminal.print();
  assert.ok(await until(() => ended(terminal)), "the shell is still running after its first output");
  assert.equal(terminal.closes, 1);
  assert.ok(!ended(other));
  assert.deepEqual((await client.list()).map((record) => record.sessionId), ["other"]);
});

// @covers server-runtime-and-protocol: A held terminal's process is ended on Windows
test("Windows: a signal sent to a held session closes its console", async (t) => {
  const { client, open } = await start(t);
  const terminal = await open("s1");
  await terminal.print();
  client.signal("s1", "SIGINT");
  client.signal("s1", "SIGTERM");
  assert.ok(await until(() => terminal.closes === 1), "signal() did not close the console");
  // The process has not exited yet, so this ends a live session.
  await client.end("s1");
  assert.ok(await until(() => ended(terminal)), "the shell is still running after signal()");
  await delay(KILL_GRACE_MS * 2);
  assert.equal(terminal.closes, 1);
});

// @covers server-runtime-and-protocol: A held terminal's process is ended on Windows
test("Windows: closing the holder ends every live process", async (t) => {
  const { holder, open } = await start(t);
  const terminals = [await open("s1"), await open("s2")];
  for (const terminal of terminals) await terminal.print();
  await holder.close("end-all");
  for (const terminal of terminals) {
    assert.ok(await until(() => ended(terminal)), "a shell outlived the holder");
    assert.equal(terminal.closes, 1);
  }
});

// @covers server-runtime-and-protocol: A held terminal's process is ended on Windows
test("Windows: a closed console takes no more input or resizes", async (t) => {
  const { client, open } = await start(t);
  const terminal = await open("s1");
  client.signal("s1", "SIGTERM");
  client.resize("s1", 100, 30);
  client.write("s1", new TextEncoder().encode("x"));
  await client.list();
  await terminal.print();
  assert.ok(await until(() => ended(terminal)));
  assert.deepEqual(terminal.calls, []);
});
