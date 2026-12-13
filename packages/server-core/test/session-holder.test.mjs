import test from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  encodeHolderFrame,
  HolderFrameDecoder,
  listSessionTailIds,
  pruneSessionTails,
  readSessionTail,
  SessionHolder,
  SessionHolderClient,
  SessionHolderRefusedError,
  sessionHolderDirectory,
  sessionHolderRecordPath,
  sessionTailPath,
  sessionTailsDirectory,
  writeSessionTail,
} from "../dist/index.js";

const GENERATION = "0123456789abcdef";
const text = (bytes) => new TextDecoder().decode(bytes);
const bytesOf = (value) => new TextEncoder().encode(value);

/** A node-pty double whose children emit only what a test tells them to. */
function fakePty() {
  const children = [];
  return {
    children,
    spawn(file, args, options) {
      const data = new Set();
      const exit = new Set();
      const child = {
        pid: 9000 + children.length,
        file,
        args,
        options,
        process: "zsh",
        writes: [],
        resizes: [],
        kills: [],
        pauses: 0,
        resumes: 0,
        exited: false,
        /** When set, a signal ends the child the way a real shell would. */
        diesOnSignal: true,
        onData(listener) { data.add(listener); return { dispose: () => data.delete(listener) }; },
        onExit(listener) { exit.add(listener); return { dispose: () => exit.delete(listener) }; },
        write(value) { this.writes.push(value); },
        resize(cols, rows) { this.resizes.push([cols, rows]); },
        kill(signal) {
          this.kills.push(signal);
          if (this.diesOnSignal || signal === "SIGKILL") this.emitExit({ exitCode: 0, signal: 1 });
        },
        pause() { this.pauses += 1; },
        resume() { this.resumes += 1; },
        emitData(value) { for (const listener of [...data]) listener(value); },
        emitExit(event = { exitCode: 0 }) {
          if (this.exited) return;
          this.exited = true;
          for (const listener of [...exit]) listener(event);
        },
      };
      children.push(child);
      return child;
    },
  };
}

/** Timers a test fires by hand, so no test waits on a wall clock. */
function manualTimers() {
  const pending = new Map();
  let next = 1;
  return {
    pending,
    setTimeout(callback, delayMs) { const id = next++; pending.set(id, { callback, delayMs }); return id; },
    clearTimeout(id) { pending.delete(id); },
    /** Fire every pending timer with exactly this delay. */
    fire(delayMs) {
      const due = [...pending].filter(([, timer]) => timer.delayMs === delayMs);
      for (const [id, timer] of due) { pending.delete(id); timer.callback(); }
      return due.length;
    },
    delays() { return [...pending.values()].map((timer) => timer.delayMs).sort((a, b) => a - b); },
  };
}

async function startHolder(t, overrides = {}) {
  const dataRoot = mkdtempSync(join(tmpdir(), "th-"));
  const pty = fakePty();
  const timers = manualTimers();
  const closedWith = [];
  const holder = await SessionHolder.start({
    dataRoot,
    generation: GENERATION,
    buildId: "build-a",
    nodePty: pty,
    limitMs: 300_000,
    killGraceMs: 2_000,
    firstAttachTimeoutMs: 60_000,
    timers,
    onClosed: (reason) => closedWith.push(reason),
    ...overrides,
  });
  t.after(async () => {
    await holder.close("signal");
    rmSync(dataRoot, { recursive: true, force: true });
  });
  return { dataRoot, pty, timers, holder, closedWith };
}

const recordOf = (holder) => ({ socketPath: holder.socketPath, credential: holder.credential });
const spawnRequest = (sessionId, extra = {}) => ({
  sessionId, projectId: "p1", shellPath: "/bin/zsh", args: ["-l"], cwd: "/tmp", env: { A: "1" }, cols: 80, rows: 24, ...extra,
});
/** Let queued socket writes and their handlers run. */
const settle = () => delay(50);

async function until(condition, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!condition() && Date.now() < deadline) await delay(10);
}

function collect(stream) {
  const chunks = [];
  const exits = [];
  stream.onData((position, bytes) => chunks.push({ position, text: text(bytes) }));
  stream.onExit((exit) => exits.push(exit));
  return { chunks, exits, text: () => chunks.map((chunk) => chunk.text).join("") };
}

test("the holder directory, socket, and credential file are owner-only", async (t) => {
  const { dataRoot, holder } = await startHolder(t);
  const mode = (path) => statSync(path).mode & 0o777;
  assert.equal(mode(sessionHolderDirectory(dataRoot)), 0o700);
  assert.equal(mode(holder.socketPath), 0o600);
  const recordPath = sessionHolderRecordPath(dataRoot, GENERATION);
  assert.equal(mode(recordPath), 0o600);
  const record = JSON.parse(readFileSync(recordPath, "utf8"));
  assert.equal(record.credential, holder.credential);
  assert.equal(record.generation, GENERATION);
  assert.deepEqual(record.versions, [1, 2, 3]);
});

// @covers server-runtime-and-protocol: Bounded authenticated holder presentation transfer
test("a peer without the credential is closed and learns nothing", async (t) => {
  const { holder, pty } = await startHolder(t);
  const first = await SessionHolderClient.connect(recordOf(holder));
  await first.spawn(spawnRequest("s1"));
  await first.close();
  await settle();

  await assert.rejects(
    SessionHolderClient.connect({ socketPath: holder.socketPath, credential: "wrong" }),
    (error) => error instanceof SessionHolderRefusedError && error.reason === "credential",
  );

  // Speaking the protocol without a hello first is no better.
  const received = [];
  await new Promise((resolve) => {
    const socket = connect(holder.socketPath);
    socket.on("data", (chunk) => received.push(chunk));
    socket.on("close", resolve);
    socket.on("connect", () => socket.write(encodeHolderFrame({ type: "list", id: 1 })));
  });
  assert.equal(Buffer.concat(received).byteLength, 0);
  assert.equal(holder.isAttached, false);
  assert.equal(pty.children[0].writes.length, 0);
});

test("a server with no common protocol version is told what the holder speaks", async (t) => {
  const { holder } = await startHolder(t);
  await assert.rejects(
    SessionHolderClient.connect(recordOf(holder), { versions: [99] }),
    (error) => error instanceof SessionHolderRefusedError && error.reason === "version" && error.versions[0] === 1,
  );
});

test("a second server is refused while one is attached and the first is unaffected", async (t) => {
  const { holder } = await startHolder(t);
  const first = await SessionHolderClient.connect(recordOf(holder));
  await assert.rejects(
    SessionHolderClient.connect(recordOf(holder)),
    (error) => error instanceof SessionHolderRefusedError && error.reason === "busy",
  );
  assert.deepEqual(await first.list(), []);
  await first.close();
});

test("spawn, write, resize, signal, and exit reach the PTY and come back", async (t) => {
  const { holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  const { record, stream } = await client.spawn(spawnRequest("s1"));
  const child = pty.children[0];
  assert.equal(record.pid, child.pid);
  assert.deepEqual([child.file, child.args, child.options.cwd, child.options.env], ["/bin/zsh", ["-l"], "/tmp", { A: "1" }]);
  const seen = collect(stream);

  child.emitData("hello ");
  child.emitData("world");
  client.write("s1", bytesOf("ls\n"));
  client.write("s1", Uint8Array.of(27, 91, 77, 32, 128, 255));
  client.write("s1", bytesOf("é 🐱\r"));
  client.resize("s1", 120, 40);
  client.signal("s1", "SIGINT");
  // Wait for the round trip itself, not for a fixed time: the exit is the last
  // thing to come back, and a loaded machine can take longer than any guess.
  for (let attempt = 0; attempt < 200 && seen.exits.length === 0; attempt += 1) await delay(10);

  assert.equal(seen.text(), "hello world");
  assert.deepEqual(seen.chunks.map((chunk) => chunk.position), [0, 6]);
  assert.deepEqual(child.writes, [Buffer.from("ls\n"), Buffer.from([27, 91, 77, 32, 128, 255]), Buffer.from("é 🐱\r")]);
  assert.deepEqual(child.resizes, [[120, 40]]);
  assert.deepEqual(child.kills, ["SIGINT"]);
  assert.equal(seen.exits.length, 1);

  const [listed] = await client.list();
  assert.deepEqual([listed.cols, listed.rows, listed.outputPosition, listed.exit.exitCode], [120, 40, 11, 0]);
  assert.equal(await client.foreground("s1").catch((error) => error.message), "session has ended");
  await client.close();
});

test("the ring is bounded and the position advances past dropped bytes", async (t) => {
  const { holder, pty } = await startHolder(t, { maxBufferBytes: 10 });
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  await client.close();
  await settle();

  const child = pty.children[0];
  child.emitData("aaaa");
  child.emitData("bbbb");
  child.emitData("cccc");
  child.emitData("dddd");

  const next = await SessionHolderClient.connect(recordOf(holder));
  const [listed] = await next.list();
  assert.equal(listed.outputPosition, 16);
  assert.equal(listed.bufferedFrom, 8);

  const { from, stream } = await next.attach("s1", 0);
  const seen = collect(stream);
  await settle();
  assert.equal(from, 8);
  assert.equal(seen.text(), "ccccdddd");
  assert.deepEqual(seen.chunks.map((chunk) => chunk.position), [8, 12]);

  // Live output continues from the same position space.
  child.emitData("e");
  await settle();
  assert.deepEqual(seen.chunks.at(-1), { position: 16, text: "e" });
  await next.close();
});

test("attaching from a position inside the ring delivers only the later bytes", async (t) => {
  const { holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  pty.children[0].emitData("0123456789");
  await settle();
  await client.close();
  await settle();

  const next = await SessionHolderClient.connect(recordOf(holder));
  const { from, stream } = await next.attach("s1", 4);
  const seen = collect(stream);
  await settle();
  assert.equal(from, 4);
  assert.equal(seen.text(), "456789");
  await assert.rejects(next.attach("s1", 99), /ahead of output/);
  await next.close();
});

test("an unattached holder keeps reading and never leaves a PTY paused", async (t) => {
  const { holder, pty } = await startHolder(t, { maxBufferBytes: 64 });
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  client.pause("s1");
  await settle();
  const child = pty.children[0];
  assert.equal(child.pauses, 1);

  await client.close();
  await settle();
  // The server asked for backpressure and then went away: the shell must not
  // stay blocked on a full PTY for as long as nothing is attached.
  assert.equal(child.resumes, 1);

  for (let index = 0; index < 100; index += 1) child.emitData("0123456789");
  const next = await SessionHolderClient.connect(recordOf(holder));
  const [listed] = await next.list();
  assert.equal(listed.outputPosition, 1000);
  assert.ok(listed.outputPosition - listed.bufferedFrom <= 64);
  assert.equal(child.pauses, 1);
  await next.close();
});

test("the unattached limit is one timer: it ends sessions on expiry and is cancelled by an attach", async (t) => {
  const { dataRoot, holder, pty, timers, closedWith } = await startHolder(t);
  // Before any server attaches, only the first-attach timer is armed.
  assert.deepEqual(timers.delays(), [60_000]);

  const client = await SessionHolderClient.connect(recordOf(holder));
  assert.deepEqual(timers.delays(), []);
  await client.spawn(spawnRequest("s1"));
  pty.children[0].emitData("last words");
  client.setLimit(5_000);
  await settle();
  await client.close();
  await settle();
  assert.deepEqual(timers.delays(), [5_000]);

  // A server coming back in time cancels it.
  const back = await SessionHolderClient.connect(recordOf(holder));
  assert.deepEqual(timers.delays(), []);
  await back.close();
  await settle();
  assert.deepEqual(timers.delays(), [5_000]);

  assert.equal(timers.fire(5_000), 1);
  await holder.closed();
  assert.deepEqual(closedWith, ["limit"]);
  assert.deepEqual(pty.children[0].kills, ["SIGHUP"]);
  const tail = readSessionTail(dataRoot, "s1");
  assert.equal(text(tail.bytes), "last words");
  assert.equal(tail.exit, undefined);
  assert.equal(existsSync(holder.socketPath), false);
  assert.equal(existsSync(sessionHolderRecordPath(dataRoot, GENERATION)), false);
});

test("a limit of none arms no timer", async (t) => {
  const { holder, timers } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  client.setLimit(null);
  await settle();
  await client.close();
  await settle();
  assert.deepEqual(timers.delays(), []);
  assert.equal(holder.sessionCount, 1);
});

test("a process that ignores SIGHUP is killed after the grace period", async (t) => {
  const { holder, pty, timers } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  pty.children[0].diesOnSignal = false;
  client.setLimit(1_000);
  await settle();
  await client.close();
  await settle();
  timers.fire(1_000);
  await settle();
  assert.deepEqual(pty.children[0].kills, ["SIGHUP"]);
  timers.fire(2_000);
  await holder.closed();
  assert.deepEqual(pty.children[0].kills, ["SIGHUP", "SIGKILL"]);
});

test("a holder with no sessions exits when its server leaves", async (t) => {
  const { holder, closedWith } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.close();
  await holder.closed();
  assert.deepEqual(closedWith, ["empty"]);
});

test("a holder nobody attaches to gives up", async (t) => {
  const { holder, timers, closedWith } = await startHolder(t);
  timers.fire(60_000);
  await holder.closed();
  assert.deepEqual(closedWith, ["first-attach-timeout"]);
});

test("a draining holder refuses to spawn and exits after its last session", async (t) => {
  const { holder, pty, closedWith } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  client.drain();
  await assert.rejects(client.spawn(spawnRequest("s2")), /draining/);
  assert.equal(pty.children.length, 1);
  assert.equal(holder.isDraining, true);

  pty.children[0].emitExit({ exitCode: 3 });
  await holder.closed();
  assert.deepEqual(closedWith, ["empty"]);
});

test("a later server learns a holder is draining from its welcome", async (t) => {
  const { holder } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  client.drain();
  await settle();
  await client.close();
  await settle();
  const next = await SessionHolderClient.connect(recordOf(holder));
  assert.equal(next.draining, true);
  await next.close();
});

test("end stops one session and end-all leaves nothing behind", async (t) => {
  const { dataRoot, holder, pty, closedWith } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  await client.spawn(spawnRequest("s2"));
  await client.spawn(spawnRequest("s3"));

  await client.end("s1");
  await settle();
  assert.deepEqual(pty.children[0].kills, ["SIGHUP"]);
  assert.deepEqual((await client.list()).map((session) => session.sessionId), ["s2", "s3"]);

  pty.children[1].emitData("should not be saved");
  await client.endAll();
  await holder.closed();
  assert.deepEqual(closedWith, ["end-all"]);
  assert.deepEqual(pty.children.map((child) => child.exited), [true, true, true]);
  assert.equal(existsSync(holder.socketPath), false);
  assert.deepEqual(existsSync(sessionTailsDirectory(dataRoot)) ? readdirSync(sessionTailsDirectory(dataRoot)) : [], []);
});

test("a tail is written when a session exits unattached, and never while attached", async (t) => {
  const { dataRoot, holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("attached"));
  await client.spawn(spawnRequest("alone"));
  pty.children[0].emitData("watched output");
  pty.children[1].emitData("unwatched ");
  // Exiting while the server is attached writes nothing: the server has it.
  pty.children[0].emitExit({ exitCode: 0 });
  await settle();
  assert.equal(existsSync(sessionTailsDirectory(dataRoot)), false);

  client.setLimit(null);
  await settle();
  await client.close();
  await settle();
  pty.children[1].emitData("output");
  pty.children[1].emitExit({ exitCode: 7 });
  await holder.closed();

  const alone = readSessionTail(dataRoot, "alone");
  assert.equal(text(alone.bytes), "unwatched output");
  assert.equal(alone.exit.exitCode, 7);
  assert.deepEqual([alone.bufferedFrom, alone.outputPosition], [0, 16]);
  assert.equal(statSync(sessionTailPath(dataRoot, "alone")).mode & 0o777, 0o600);
  assert.equal(statSync(sessionTailsDirectory(dataRoot)).mode & 0o777, 0o700);

  // The holder's orderly exit also saved the session that ended while watched,
  // so its panel still has output after the next restart.
  const attached = readSessionTail(dataRoot, "attached");
  assert.equal(text(attached.bytes), "watched output");
  assert.equal(attached.exit.exitCode, 0);
});

test("SIGTERM-style close saves a tail for every held session", async (t) => {
  const { dataRoot, holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  await client.spawn(spawnRequest("s2"));
  pty.children[0].emitData("one");
  pty.children[1].emitData("two");
  await settle();
  await holder.close("signal");
  assert.equal(text(readSessionTail(dataRoot, "s1").bytes), "one");
  assert.equal(text(readSessionTail(dataRoot, "s2").bytes), "two");
});

test("ending a session deletes its saved tail", async (t) => {
  const { dataRoot, holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("keep"));
  await client.spawn(spawnRequest("gone"));
  client.setLimit(null);
  await settle();
  await client.close();
  await settle();
  pty.children[1].emitData("bye");
  pty.children[1].emitExit({ exitCode: 0 });
  await settle();
  assert.ok(readSessionTail(dataRoot, "gone"));

  const next = await SessionHolderClient.connect(recordOf(holder));
  await next.end("gone");
  assert.equal(readSessionTail(dataRoot, "gone"), undefined);
  await next.close();
});

test("a malformed frame from the attached server closes only that connection", async (t) => {
  const { holder, pty } = await startHolder(t);
  const frames = new HolderFrameDecoder();
  const messages = [];
  await new Promise((resolve) => {
    const socket = connect(holder.socketPath);
    socket.on("data", (chunk) => {
      for (const frame of frames.push(chunk)) {
        messages.push(frame.message);
        if (frame.message.type === "result") socket.write(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
      }
    });
    socket.on("close", resolve);
    socket.on("connect", () => {
      socket.write(encodeHolderFrame({ type: "hello", credential: holder.credential, versions: [1] }));
      socket.write(encodeHolderFrame({ type: "spawn", id: 1, ...spawnRequest("s1") }));
    });
  });
  assert.deepEqual(messages.map((message) => message.type), ["welcome", "result"]);
  assert.equal(pty.children[0].exited, false);
  assert.equal(holder.sessionCount, 1);
});

test("the holder uses no interval", () => {
  const source = readFileSync(new URL("../src/sessionHolder/holder.ts", import.meta.url), "utf8");
  assert.equal(/setInterval/.test(source), false);
});

test("a corrupt saved tail is set aside, kept with its panel, and never read again (ADR-0088)", () => {
  const dataRoot = mkdtempSync(join(tmpdir(), "terminay-tail-corrupt-"));
  try {
    writeSessionTail(dataRoot, { sessionId: "good", bufferedFrom: 0, outputPosition: 3, savedAt: 1, bytes: bytesOf("abc") });
    const good = readFileSync(sessionTailPath(dataRoot, "good"));
    assert.equal(readdirSync(sessionTailsDirectory(dataRoot)).some((name) => name.endsWith(".tmp")), false);
    const shapes = { zero: Buffer.alloc(good.length), half: good.subarray(0, good.length >> 1), junk: Buffer.from("{not a tail") };
    for (const [sessionId, bytes] of Object.entries(shapes)) {
      writeFileSync(sessionTailPath(dataRoot, sessionId), bytes);
      assert.equal(readSessionTail(dataRoot, sessionId), undefined, sessionId);
      assert.equal(existsSync(sessionTailPath(dataRoot, sessionId)), false, sessionId);
      assert.equal(readSessionTail(dataRoot, sessionId), undefined, sessionId);
    }
    assert.equal(text(readSessionTail(dataRoot, "good").bytes), "abc");
    assert.deepEqual([...listSessionTailIds(dataRoot)].sort(), ["good"]);
    const corrupt = () => readdirSync(sessionTailsDirectory(dataRoot)).filter((name) => name.includes(".corrupt-")).sort();
    assert.equal(corrupt().length, 3);
    // A pruned panel takes its preserved tail with it; a kept one keeps it.
    pruneSessionTails(dataRoot, new Set(["good", "zero"]));
    assert.equal(corrupt().length, 1);
    assert.ok(corrupt()[0].startsWith("zero.corrupt-"));
  } finally {
    rmSync(dataRoot, { recursive: true, force: true });
  }
});

for (const version of [1, 2, 3]) {
 test(`holder protocol ${version} keeps raw offsets and only v3 recovers evicted modes`, async t => {
  const { holder, pty } = await startHolder(t, { maxBufferBytes: 128 });
  const connection = { ...recordOf(holder), versions: [1, 2, 3] };
  const first = await SessionHolderClient.connect(connection, { versions: [version] });
  await first.spawn(spawnRequest('presentation'));
  pty.children[0].emitData('\x1b[?1049h\x1b[?1003h\x1b[?1006h\x1b[?2004h\x1b[?1004h');
  await first.close(); await settle();
  // The holder must follow output with no server present. No mode enables
  // survive in its raw ring, and query replies must not reach the PTY.
  for (let i = 0; i < 4; i++) pty.children[0].emitData('history\r\n'.repeat(20));
  pty.children[0].emitData('\x1b[H\x1b[2Jwhile-detached\x1b[?1003$p');
  const second = await SessionHolderClient.connect(connection, { versions: [version] });
  t.after(() => second.close());
  const recovered = await second.attach('presentation', 0);
  assert.ok(recovered.from > 0);
  assert.equal(recovered.record.pid, 9000);
  const raw = collect(recovered.stream);
  assert.equal(raw.text().includes('\x1b[?1003h'), false);
  assert.deepEqual(pty.children[0].writes, []);
  assert.equal(recovered.presentationError, undefined);
  assert.equal(recovered.presentationRecovery !== undefined, version === 3);
  if (version === 3) {
   const { TerminalPresentationCheckpointAuthority } = await import('../dist/terminalService/presentationCheckpoint.js');
   const authority = new TerminalPresentationCheckpointAuthority();
   const scope = { serverId: 'server', projectId: 'project', sessionId: 'presentation', clientId: 'client', attachmentId: 'view' };
   try {
    authority.restoreSession(scope, recovered.presentationRecovery);
    const view = await authority.readPresentation(scope, { format: 'ansi', maxBytes: 65536 });
    assert.ok(view.ansi.includes('\x1b[?1003h'));
    assert.ok(view.ansi.includes('\x1b[?1049h'));
    assert.match(view.ansi, /while-detached/u);
    assert.equal(view.outputPosition, recovered.record.outputPosition);
   } finally { authority.close(); }
  }
 });
}

// @covers terminal-workspace: Held terminal presentation survives recovery
test('detached mode and buffer changes survive output beyond the raw ring', async t => {
 const { holder, pty } = await startHolder(t, { maxBufferBytes: 128 });
 const record = { ...recordOf(holder), versions: [3] };
 const first = await SessionHolderClient.connect(record);
 await first.spawn(spawnRequest('changes'));
 pty.children[0].emitData('\x1b[?1049h\x1b[?1003h\x1b[?1006h');
 await first.close(); await settle();
 pty.children[0].emitData('\x1b[?1003l\x1b[?1006l\x1b[?1049l');
 for (let i = 0; i < 64; i++) {
  pty.children[0].emitData('detached-output\r\n'.repeat(2048));
  // The fake does not implement OS backpressure; wait for the actual
  // parser completion before emitting the next chunk.
  await holder.sessions.get('changes').presentationQueue;
 }
 pty.children[0].emitData('\x1b[H\x1b[2Jlatest-normal-screen');
 const second = await SessionHolderClient.connect(record); t.after(() => second.close());
 const recovered = await second.attach('changes', 0);
 assert.equal(recovered.presentationError, undefined);
 assert.ok(recovered.record.outputPosition > 1024 * 1024);
 assert.ok(recovered.presentationRecovery);
 const state = text(recovered.presentationRecovery.state);
 assert.equal(state.includes('\x1b[?1049h'), false);
 assert.equal(state.includes('\x1b[?1003h'), false);
 assert.match(state, /latest-normal-screen/u);
 assert.deepEqual(pty.children[0].writes, []);
});

test('large truecolor output while detached still yields a bounded presentation recovery (#1041)', async t => {
 const { holder, pty } = await startHolder(t, { maxBufferBytes: 128 });
 const record = { ...recordOf(holder), versions: [3] };
 const first = await SessionHolderClient.connect(record);
 await first.spawn(spawnRequest('image', { cols: 120, rows: 40 }));
 await first.close(); await settle();
 // 600 lines of 120-column truecolor half-blocks: line-bounded scrollback,
 // but well over the 2 MiB serialized checkpoint limit.
 for (let line = 0; line < 600; line += 10) {
  let text = '';
  for (let row = line; row < line + 10; row++) {
   for (let col = 0; col < 120; col++)
    text += `\x1b[38;2;${(row * 7 + col * 3) % 256};${(row * 5 + col * 11) % 256};${(row * 13 + col * 17) % 256};48;2;${col % 256};${row % 256};9m\u2580`;
   text += '\x1b[0m\r\n';
  }
  pty.children[0].emitData(text);
  await holder.sessions.get('image').presentationQueue;
 }
 pty.children[0].emitData('image-done$ ');
 const second = await SessionHolderClient.connect(record); t.after(() => second.close());
 const recovered = await second.attach('image', 0);
 assert.equal(recovered.presentationError, undefined);
 assert.ok(recovered.presentationRecovery);
 assert.ok(recovered.presentationRecovery.state.byteLength <= 2 * 1024 * 1024);
 const { TerminalPresentationCheckpointAuthority } = await import('../dist/terminalService/presentationCheckpoint.js');
 const authority = new TerminalPresentationCheckpointAuthority();
 const scope = { serverId: 'server', projectId: 'p1', sessionId: 'image' };
 try {
  authority.restoreSession(scope, recovered.presentationRecovery);
  const view = await authority.readPresentation(scope, { maxBytes: 65536, maxRows: 1 });
  assert.equal(view.rows[0].trimEnd(), 'image-done$');
 } finally { authority.close(); }
 assert.deepEqual(pty.children[0].writes, []);
});

// @covers server-runtime-and-protocol: Holder presentation is bounded and observational
test('parser exhaustion refuses presentation without ending the process or its live byte stream', async t => {
 const { holder, pty } = await startHolder(t, { maxBufferBytes: 128 });
 const record = { ...recordOf(holder), versions: [3] };
 const client = await SessionHolderClient.connect(record); t.after(() => client.close());
 const spawned = await client.spawn(spawnRequest('exhausted'));
 const raw = collect(spawned.stream);
 pty.children[0].emitData('x'.repeat(2 * 1024 * 1024));
 await until(() => raw.text().length >= 2 * 1024 * 1024);
 assert.equal(raw.text().length, 2 * 1024 * 1024);
 spawned.stream.release();
 const recovered = await client.attach('exhausted', 0);
 assert.match(recovered.presentationError, /backlog|unavailable/u);
 assert.equal(recovered.presentationRecovery, undefined);
 assert.deepEqual(pty.children[0].kills, []);
 assert.deepEqual(pty.children[0].writes, []);
 assert.ok(pty.children[0].resumes > 0);
});

test('a disconnected snapshot cannot send into a later connection and recovery catches up output once', async t => {
 const { holder, pty } = await startHolder(t);
 const record = { ...recordOf(holder), versions: [3] };
 const first = await SessionHolderClient.connect(record);
 await first.spawn(spawnRequest('race'));
 pty.children[0].emitData('before');
 await first.close(); await settle();
 const pin = holder.presentations.pin.bind(holder.presentations);
 let release, entered;
 const gate = new Promise(resolve => { release = resolve; });
 const started = new Promise(resolve => { entered = resolve; });
 holder.presentations.pin = async scope => { entered(); await gate; return pin(scope); };
 const old = await SessionHolderClient.connect(record);
 const interrupted = old.attach('race', 0).then(() => assert.fail('old attach completed'), () => {});
 await started;
 await old.close(); await settle();
 const current = await SessionHolderClient.connect(record); t.after(() => current.close());
 const attaching = current.attach('race', 0);
 pty.children[0].emitData('-during');
 release(); await interrupted;
 const recovered = await attaching;
 assert.equal(recovered.presentationError, undefined);
 assert.equal(recovered.presentationRecovery.headPosition, 'before-during'.length);
 const raw = collect(recovered.stream);
 assert.equal(raw.text(), 'before-during');
 pty.children[0].emitData('-live'); await settle();
 assert.equal(raw.text(), 'before-during-live');
 assert.deepEqual(pty.children[0].kills, []);
});

test("a holder that outlived its server starts a new terminal with the display environment the launch resolved", async (t) => {
  // The holder snapshots nothing: the environment is the spawn request's, so
  // a terminal opened after a server restart gets the desktop's display.
  const { holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("before"));
  const env = { A: "1", DISPLAY: ":765", XAUTHORITY: "/data/desktop/Xauthority" };
  await client.spawn(spawnRequest("after", { env }));
  assert.deepEqual(pty.children[0].options.env, { A: "1" });
  assert.deepEqual(pty.children[1].options.env, env);
});

test("with delegated session groups, the shell starts through the wrapper and its group is released on exit", async (t) => {
  const calls = [];
  const sessionCgroups = {
    spawnCommand(sessionId, file, args) {
      calls.push(["spawn", sessionId]);
      return { file: "/bin/sh", args: ["-c", "wrapper", "terminay-session", `/cg/sessions/${sessionId}`, file, ...args] };
    },
    release(sessionId) { calls.push(["release", sessionId]); },
    sweep(live) { calls.push(["sweep", [...live]]); },
  };
  const { holder, pty } = await startHolder(t, { sessionCgroups });
  assert.deepEqual(calls, [["sweep", []]], "groups left by gone holders are swept at start");
  const client = await SessionHolderClient.connect(recordOf(holder));
  const { record, stream } = await client.spawn(spawnRequest("s1"));
  const child = pty.children[0];
  assert.equal(record.pid, child.pid);
  assert.deepEqual([child.file, child.args], ["/bin/sh", ["-c", "wrapper", "terminay-session", "/cg/sessions/s1", "/bin/zsh", "-l"]]);
  // The session still reports the shell it was asked for.
  const [listed] = await client.list();
  assert.equal(listed.shellPath, "/bin/zsh");
  const seen = collect(stream);
  child.emitExit({ exitCode: 0 });
  await until(() => seen.exits.length === 1);
  assert.deepEqual(calls.slice(1), [["spawn", "s1"], ["release", "s1"]]);
  await client.close();
});

test("a session's group is released however it ends, and the wrapper is never reported as foreground", async (t) => {
  const released = [];
  const sessionCgroups = {
    spawnCommand(sessionId, file, args) {
      return { file: "/bin/sh", args: ["-c", "wrapper", "terminay-session", `/cg/sessions/${sessionId}`, file, ...args] };
    },
    release(sessionId) { released.push(sessionId); },
    sweep() {},
  };
  const { holder, pty } = await startHolder(t, { sessionCgroups });
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("ended"));
  await client.spawn(spawnRequest("all-1"));
  await client.spawn(spawnRequest("all-2"));
  // node-pty falls back to the file it spawned when the TTY names nothing.
  // No such process, so its foreground group is unknown and the shell assumed.
  pty.children[0].pid = 2 ** 30;
  pty.children[0].process = "/bin/sh";
  assert.equal(await client.foreground("ended"), "/bin/zsh");
  pty.children[0].process = "vim";
  assert.equal(await client.foreground("ended"), "vim");

  await client.end("ended");
  await until(() => released.includes("ended"));
  await client.endAll();
  await until(() => released.length === 3);
  assert.deepEqual([...released].sort(), ["all-1", "all-2", "ended"]);
  await client.close();
});

test("without session groups, the shell is spawned directly", async (t) => {
  const { holder, pty } = await startHolder(t);
  const client = await SessionHolderClient.connect(recordOf(holder));
  await client.spawn(spawnRequest("s1"));
  assert.deepEqual([pty.children[0].file, pty.children[0].args], ["/bin/zsh", ["-l"]]);
  await client.close();
});
