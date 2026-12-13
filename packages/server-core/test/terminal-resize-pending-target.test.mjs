import assert from "node:assert/strict";
import test from "node:test";
import { TerminalInputSourceAdapter, TerminalService } from "../dist/index.js";

/**
 * A PTY double whose resize calls are recorded in request order and, when
 * asynchronous, settled by the test. `auto: true` resolves every resize
 * immediately; `auto: false` returns a promise the test resolves or rejects,
 * so two resizes can overlap. The adapter applies and settles resizes in
 * request order, as the PtyProcess contract requires.
 */
function asyncResizePty({ auto = false } = {}) {
  const processes = [];
  return {
    processes,
    /** Resolve every resize still held, so a failing assertion cannot leave a
     * pending promise that keeps shutdown (and the test) alive. */
    releaseAll() {
      for (const process of processes)
        for (const settle of process.pending) settle.resolve();
    },
    spawn(options) {
      const process = {
        pid: 9_000 + processes.length,
        options,
        resizes: [],
        writes: [],
        pending: [],
        auto,
        write(bytes) {
          this.writes.push(new Uint8Array(bytes));
        },
        resize(dimensions) {
          this.resizes.push({ ...dimensions });
          if (this.auto) return Promise.resolve();
          let settle;
          const promise = new Promise((resolve, reject) => {
            settle = { resolve, reject };
          });
          this.pending.push(settle);
          return promise;
        },
        resolve(index) {
          this.pending[index].resolve();
        },
        reject(index, error) {
          this.pending[index].reject(error);
        },
        kill() {},
        onData() {
          return () => undefined;
        },
        onExit() {
          return () => undefined;
        },
      };
      processes.push(process);
      return process;
    },
  };
}

function identityOf(snapshot) {
  return {
    serverId: snapshot.serverId,
    projectId: snapshot.projectId,
    sessionId: snapshot.sessionId,
  };
}

async function fixture(pty) {
  const service = new TerminalService({
    serverId: "server-resize",
    ptyFactory: pty,
    generateSessionId: () => "session-1",
  });
  const created = await service.createSession({
    projectId: "project-a",
    cwd: "/project-a",
    cols: 80,
    rows: 24,
  });
  return { service, identity: identityOf(created.snapshot()) };
}

// @covers terminal-workspace: Same-size resize suppression compares against the latest requested size
test("a resize back to the original size is not dropped while a larger resize is in flight", async () => {
  const pty = asyncResizePty();
  const { service, identity } = await fixture(pty);
  try {
    const [process] = pty.processes;

    // The first resize is still in flight when the client changes its mind.
    const widen = service.resize(identity, { cols: 100, rows: 30 });
    assert.deepEqual(process.resizes, [{ cols: 100, rows: 30 }]);

    const back = service.resize(identity, { cols: 80, rows: 24 });
    assert.deepEqual(process.resizes, [
      { cols: 100, rows: 30 },
      { cols: 80, rows: 24 },
    ]);

    // The adapter applies them in request order.
    process.resolve(0);
    await widen;
    process.resolve(1);
    await back;

    assert.deepEqual(service.getSession(identity).dimensions, {
      cols: 80,
      rows: 24,
    });
  } finally {
    pty.releaseAll();
    await service.shutdown();
  }
});

// @covers terminal-workspace: The canonical dimensions follow the size the PTY applied
test("a resize that succeeds but is overtaken by a failing one leaves the applied size canonical", async () => {
  const pty = asyncResizePty();
  const { service, identity } = await fixture(pty);
  try {
    const [process] = pty.processes;

    const applied = service.resize(identity, { cols: 100, rows: 30 });
    const failing = service.resize(identity, { cols: 120, rows: 40 });

    process.resolve(0);
    await applied;
    process.reject(1, new Error("resize failed"));
    await assert.rejects(failing, /resize failed/);

    // The PTY applied 100x30 and kept it; the canonical size agrees rather than
    // reporting the size from before the overtaken resize, and a repeat of that
    // applied size is now suppressed rather than stranding the PTY.
    assert.deepEqual(service.getSession(identity).dimensions, {
      cols: 100,
      rows: 30,
    });
    await service.resize(identity, { cols: 100, rows: 30 });
    assert.deepEqual(process.resizes, [
      { cols: 100, rows: 30 },
      { cols: 120, rows: 40 },
    ]);
  } finally {
    pty.releaseAll();
    await service.shutdown();
  }
});

// @covers terminal-workspace: The canonical dimensions follow the size the PTY applied
test("a rejected resize leaves the same size deliverable again", async () => {
  const pty = asyncResizePty();
  const { service, identity } = await fixture(pty);
  try {
    const [process] = pty.processes;

    const failed = service.resize(identity, { cols: 100, rows: 30 });
    process.reject(0, new Error("resize failed"));
    await assert.rejects(failed, /resize failed/);

    const retry = service.resize(identity, { cols: 100, rows: 30 });
    assert.deepEqual(process.resizes, [
      { cols: 100, rows: 30 },
      { cols: 100, rows: 30 },
    ]);
    process.resolve(1);
    await retry;
  } finally {
    pty.releaseAll();
    await service.shutdown();
  }
});

// @covers terminal-activity-signals: Focus and same-size resizes are not activity
// @covers terminal-workspace: Same-size resize suppression compares against the latest requested size
test("a resize equal to the requested size is suppressed, applied or in flight", async () => {
  const applied = asyncResizePty({ auto: true });
  const first = await fixture(applied);
  try {
    const [process] = applied.processes;
    await first.service.resize(first.identity, { cols: 80, rows: 24 });
    assert.deepEqual(process.resizes, []);
    await first.service.resize(first.identity, { cols: 100, rows: 30 });
    await first.service.resize(first.identity, { cols: 100, rows: 30 });
    assert.deepEqual(process.resizes, [{ cols: 100, rows: 30 }]);
  } finally {
    applied.releaseAll();
    await first.service.shutdown();
  }

  const inFlight = asyncResizePty();
  const second = await fixture(inFlight);
  try {
    const [process] = inFlight.processes;
    const delivered = second.service.resize(second.identity, {
      cols: 100,
      rows: 30,
    });
    // Not awaited: a repeat of the in-flight size must resolve without a second
    // PTY call, so on unchanged code this promise is still pending here.
    const repeat = second.service.resize(second.identity, {
      cols: 100,
      rows: 30,
    });
    assert.deepEqual(process.resizes, [{ cols: 100, rows: 30 }]);
    process.resolve(0);
    await delivered;
    await repeat;
  } finally {
    inFlight.releaseAll();
    await second.service.shutdown();
  }
});

test("resize ownership ends at the latest request when resizes overlap", async () => {
  const pty = asyncResizePty();
  const { service, identity } = await fixture(pty);
  const adapter = new TerminalInputSourceAdapter(service, { now: () => 1_000 });
  try {
    const [process] = pty.processes;
    const claim = (cols, rows) => ({
      identity,
      clientId: "client-a",
      source: "remote",
      viewport: "wide",
      mode: "claim",
      cols,
      rows,
    });

    const widen = adapter.resize(claim(100, 30));
    const back = adapter.resize(claim(80, 24));
    assert.deepEqual(process.resizes, [
      { cols: 100, rows: 30 },
      { cols: 80, rows: 24 },
    ]);

    process.resolve(0);
    await widen;
    process.resolve(1);
    await back;

    const ownership = adapter.getResizeOwnership(identity);
    assert.equal(ownership.cols, 80);
    assert.equal(ownership.rows, 24);
  } finally {
    pty.releaseAll();
    await service.shutdown();
  }
});
