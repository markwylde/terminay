import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { TerminalPresentationCheckpointAuthority } from "../dist/index.js";

const require = createRequire(import.meta.url);
const { Terminal } = require("@xterm/headless");

const encoder = new TextEncoder();
const identity = Object.freeze({ serverId: "server-a", projectId: "project-a", sessionId: "session-a" });
const COLS = 120;
const ROWS = 40;

/**
 * One line of truecolor half-block output, the shape chafa and timg emit:
 * every cell sets its own 24-bit foreground and background colour.
 */
function halfBlockLine(line) {
  // A plain label first, so tests can tell which rows a checkpoint kept.
  let text = `L${String(line).padStart(4, "0")}`;
  for (let col = 5; col < COLS; col += 1) {
    const r = (line * 7 + col * 3) % 256;
    const g = (line * 5 + col * 11) % 256;
    const b = (line * 13 + col * 17) % 256;
    text += `\x1b[38;2;${r};${g};${b};48;2;${b};${r};${g}m▀`;
  }
  return `${text}\x1b[0m\r\n`;
}

/**
 * Feed text as the terminal service does: in chunks no larger than the output
 * chunk limit, without letting one chunk's checkpoint failure stop the PTY.
 */
async function feed(value, position, text) {
  const bytes = encoder.encode(text);
  const chunk = value.limits.maxOutputChunkBytes;
  for (let start = 0; start < bytes.byteLength; start += chunk) {
    const part = bytes.subarray(start, Math.min(bytes.byteLength, start + chunk));
    try {
      await value.ingestOutput(identity, position, part);
    } catch {
      // The service ignores ingest failures; the session's state is what counts.
    }
    position += part.byteLength;
  }
  return position;
}

function screenText(terminal) {
  const buffer = terminal.buffer.active;
  const lines = [];
  for (let row = 0; row < terminal.rows; row += 1) {
    lines.push((buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? "").trimEnd());
  }
  return lines;
}

async function hydrate(state, dimensions) {
  const terminal = new Terminal({ cols: dimensions.cols, rows: dimensions.rows, scrollback: 1_000, allowProposedApi: true });
  await new Promise((resolve) => terminal.write(new TextDecoder().decode(state), resolve));
  return terminal;
}

async function prepareAndRead(value, clientId) {
  const prepared = await value.prepare(identity, { clientId });
  const scope = { ...identity, clientId, attachmentId: `attachment-${clientId}`, checkpointId: prepared.checkpointId };
  value.bind(prepared.checkpointId, scope);
  const checkpoint = value.read(scope);
  value.releaseAttachment(scope);
  return checkpoint;
}

// @covers terminal-stream-congestion-and-recovery: Checkpoint size is bounded without losing the terminal
test("an oversized serialized state never makes a terminal's presentation permanently unavailable (#1041)", async () => {
  const value = new TerminalPresentationCheckpointAuthority({
    generateCheckpointId: (() => { let id = 0; return () => `checkpoint-${++id}`; })(),
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });

  // About 600 lines of truecolor half-blocks at 120 columns: well inside the
  // line-bounded scrollback, but its serialized state crosses the 2 MiB limit.
  let text = "";
  for (let line = 0; line < 600; line += 1) text += halfBlockLine(line);
  let position = await feed(value, 0, text);
  position = await feed(value, position, "after-image$ ");

  // The authority keeps a usable presentation instead of poisoning the session.
  assert.equal(value.session(identity).unavailable, false);
  const read = await value.readPresentation(identity, { maxBytes: 64 * 1024, maxRows: 5 });
  assert.equal(read.rows.at(-1).trimEnd(), "after-image$");

  // A fresh attach gets a checkpoint that fits the limit and still shows the
  // current screen; only the oldest scrollback is given up.
  const checkpoint = await prepareAndRead(value, "client-a");
  assert.ok(checkpoint.state.byteLength <= value.limits.maxSnapshotBytes);
  const hydrated = await hydrate(checkpoint.state, checkpoint.checkpointDimensions);
  for (const event of checkpoint.tail) {
    if (event.type === "output") await new Promise((resolve) => hydrated.write(event.bytes, resolve));
  }
  assert.equal(screenText(hydrated).at(-1), "after-image$");
  hydrated.dispose();

  // Clearing the screen and scrollback leaves a small state, and attaches work.
  position = await feed(value, position, "\x1b[3J\x1b[2J\x1b[Hcleared$ ");
  const cleared = await prepareAndRead(value, "client-b");
  const clearedTerminal = await hydrate(cleared.state, cleared.checkpointDimensions);
  for (const event of cleared.tail) {
    if (event.type === "output") await new Promise((resolve) => clearedTerminal.write(event.bytes, resolve));
  }
  assert.equal(screenText(clearedTerminal)[0], "cleared$");
  clearedTerminal.dispose();
  assert.equal(value.session(identity).unavailable, false);
  value.close();
});

test("a fresh attach that serializes an oversized state itself still gets a bounded checkpoint", async () => {
  // A long checkpoint interval means no queued snapshot runs: prepare() is the
  // first to serialize the oversized state.
  const value = new TerminalPresentationCheckpointAuthority({
    checkpointIntervalBytes: 1_000_000_000,
    checkpointIntervalMs: 1_000_000_000,
    maxTailBytes: 64 * 1024 * 1024,
    maxQueuedBytes: 64 * 1024 * 1024,
    maxPinnedBytesPerSession: 64 * 1024 * 1024,
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });
  let text = "";
  for (let line = 0; line < 600; line += 1) text += halfBlockLine(line);
  await feed(value, 0, `${text}prompt$ `);
  const checkpoint = await prepareAndRead(value, "client-a");
  assert.ok(checkpoint.state.byteLength <= value.limits.maxSnapshotBytes);
  assert.equal(checkpoint.tail.length, 0);
  const hydrated = await hydrate(checkpoint.state, checkpoint.checkpointDimensions);
  assert.equal(screenText(hydrated).at(-1), "prompt$");
  // Scrollback was kept, newest first, as far as it fits: the oldest rows are
  // gone and the row just above the screen is the newest scrolled-off row.
  const buffer = hydrated.buffer.active;
  assert.ok(buffer.baseY > 0);
  const label = (row) => buffer.getLine(row).translateToString(true).slice(0, 5);
  assert.notEqual(label(0), "L0000");
  assert.equal(label(buffer.baseY - 1), `L${String(600 - ROWS).padStart(4, "0")}`);
  hydrated.dispose();
  value.close();
});

test("a screen too large to serialize keeps the previous checkpoint until a later state fits", async () => {
  const value = new TerminalPresentationCheckpointAuthority({
    checkpointIntervalBytes: 1,
    maxSnapshotBytes: 64 * 1024,
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });
  let position = await feed(value, 0, "before$ ");
  const before = value.session(identity).checkpointPosition;
  assert.equal(before, position);

  // One screen of truecolor half-blocks alone exceeds the 64 KiB limit.
  let text = "";
  for (let line = 0; line < ROWS - 1; line += 1) text += halfBlockLine(line);
  position = await feed(value, position, text);
  const during = value.session(identity);
  assert.equal(during.unavailable, false);
  assert.equal(during.checkpointPosition, before);
  const stale = await prepareAndRead(value, "client-a");
  assert.equal(stale.position, before);
  assert.ok(stale.state.byteLength <= value.limits.maxSnapshotBytes);
  const read = await value.readPresentation(identity, { maxBytes: 64 * 1024, maxRows: ROWS });
  assert.equal(read.rows.length > 0, true);

  // Clearing makes the state fit again: the next checkpoint is current.
  position = await feed(value, position, "\x1b[3J\x1b[2J\x1b[Hcleared$ ");
  const after = value.session(identity);
  assert.equal(after.unavailable, false);
  assert.equal(after.checkpointPosition, position);
  const current = await prepareAndRead(value, "client-b");
  assert.equal(current.position, position);
  const hydrated = await hydrate(current.state, current.checkpointDimensions);
  assert.equal(screenText(hydrated)[0], "cleared$");
  hydrated.dispose();
  value.close();
});

function clock() {
  let now = 1_000;
  return { now: () => now, advance: (ms) => { now += ms; } };
}

/** Count emulator serializations through the authority's own serializer. */
function countSerializations(value) {
  const session = [...value.sessions.values()][0];
  const serialize = session.serializer.serialize.bind(session.serializer);
  const counter = { calls: 0 };
  session.serializer.serialize = (options) => { counter.calls += 1; return serialize(options); };
  return counter;
}

function oneScreenOfHalfBlocks() {
  let text = "";
  for (let line = 0; line < ROWS - 1; line += 1) text += halfBlockLine(line);
  return text;
}

test("after a screen too large to serialize, output does not re-serialize until another checkpoint interval", async () => {
  const time = clock();
  const value = new TerminalPresentationCheckpointAuthority({
    now: time.now,
    checkpointIntervalBytes: 64 * 1024,
    checkpointIntervalMs: 5_000,
    maxSnapshotBytes: 64 * 1024,
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });
  const counter = countSerializations(value);
  let position = await feed(value, 0, oneScreenOfHalfBlocks());
  const afterMiss = counter.calls;
  assert.ok(afterMiss > 0 && afterMiss <= 4, `one bounded attempt, saw ${afterMiss}`);
  assert.notEqual(value.session(identity).checkpointPosition, position);

  // Many small echoes: each would otherwise re-run the failed serialization.
  for (let index = 0; index < 200; index += 1) position = await feed(value, position, "x");
  assert.equal(counter.calls, afterMiss);

  // Enough time passes: the next output event tries once more, boundedly.
  time.advance(5_000);
  position = await feed(value, position, "y");
  assert.ok(counter.calls > afterMiss && counter.calls - afterMiss <= 4);
  const afterRetry = counter.calls;
  position = await feed(value, position, "z");
  assert.equal(counter.calls, afterRetry);

  // Another checkpoint interval of output (that leaves the screen as it is)
  // allows one more attempt without any time passing.
  const beforeBytes = counter.calls;
  position = await feed(value, position, "\x1b[1;1H".repeat(Math.ceil((64 * 1024) / 6)));
  assert.equal(counter.calls, beforeBytes + 1);
  const afterBytes = counter.calls;

  // Fresh attaches and a resize drag within the interval do not repeat it.
  position = await feed(value, position, "w");
  await prepareAndRead(value, "client-a");
  position = await feed(value, position, "v");
  await prepareAndRead(value, "client-b");
  for (let index = 0; index < 30; index += 1) {
    await value.ingestResize(identity, { cols: COLS - (index % 2), rows: ROWS });
  }
  assert.equal(counter.calls, afterBytes);

  // A retry after the interval probes the screen alone first: one serialization.
  time.advance(5_000);
  await value.ingestResize(identity, { cols: COLS, rows: ROWS });
  assert.equal(counter.calls, afterBytes + 1);
  value.close();
});

test("tail overflow behind a too-large screen is temporary and reads keep working", async () => {
  const time = clock();
  const value = new TerminalPresentationCheckpointAuthority({
    now: time.now,
    maxSnapshotBytes: 64 * 1024,
    maxTailBytes: 16 * 1024,
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });
  let position = await feed(value, 0, "\x1b[?2004h");
  position = await feed(value, position, oneScreenOfHalfBlocks());
  // Output that leaves the dense screen as it is, but overflows the tail.
  position = await feed(value, position, "\x1b[1;1H".repeat(4_000));
  await assert.rejects(
    () => value.prepare(identity, { clientId: "client-a" }),
    (cause) => cause.code === "checkpoint_unavailable",
  );
  assert.equal(value.session(identity).unavailable, true);
  assert.equal(await value.bracketedPasteMode(identity), true);
  const read = await value.readPresentation(identity, { maxBytes: 64 * 1024, maxRows: ROWS });
  assert.equal(read.rows[0], `L0000${"\u2580".repeat(COLS - 5)}`);

  position = await feed(value, position, "\x1b[3J\x1b[2J\x1b[Hcleared$ ");
  // The retry waits out one checkpoint interval after the miss, then recovers.
  time.advance(5_000);
  const checkpoint = await prepareAndRead(value, "client-b");
  assert.equal(checkpoint.position, position);
  assert.equal(value.session(identity).unavailable, false);
  value.close();
});

// @covers terminal-stream-congestion-and-recovery: Checkpoint size is bounded without losing the terminal
test("a trimmed checkpoint keeps the alternate screen, mouse modes, and newest normal scrollback", async () => {
  const value = new TerminalPresentationCheckpointAuthority({
    generateCheckpointId: (() => { let id = 0; return () => `checkpoint-${++id}`; })(),
  });
  value.createSession(identity, { cols: COLS, rows: ROWS });
  let text = "";
  for (let line = 0; line < 600; line += 1) text += halfBlockLine(line);
  let position = await feed(value, 0, text);
  position = await feed(value, position, "\x1b[?1049h\x1b[?1003h\x1b[?1006h\x1b[?2004h\x1b[Htui-screen");
  assert.equal(await value.bracketedPasteMode(identity), true);

  const checkpoint = await prepareAndRead(value, "client-a");
  assert.equal(checkpoint.position, position);
  assert.ok(checkpoint.state.byteLength <= value.limits.maxSnapshotBytes);
  const state = new TextDecoder().decode(checkpoint.state);
  for (const mode of ["\x1b[?1049h", "\x1b[?1003h", "\x1b[?1006h", "\x1b[?2004h"]) {
    assert.ok(state.includes(mode), `checkpoint carries ${JSON.stringify(mode)}`);
  }
  const hydrated = await hydrate(checkpoint.state, checkpoint.checkpointDimensions);
  assert.equal(hydrated.buffer.active.type, "alternate");
  assert.equal(screenText(hydrated)[0], "tui-screen");
  assert.ok(hydrated.buffer.normal.baseY > 0, "normal scrollback survives while the TUI runs");
  hydrated.dispose();
  value.close();
});

test("a host recovery larger than the snapshot limit still invalidates that session", async () => {
  const source = new TerminalPresentationCheckpointAuthority();
  source.createSession(identity, { cols: COLS, rows: ROWS });
  await feed(source, 0, oneScreenOfHalfBlocks());
  const checkpoint = await prepareAndRead(source, "client-a");
  assert.ok(checkpoint.state.byteLength > 64 * 1024);
  source.close();

  const target = new TerminalPresentationCheckpointAuthority({ maxSnapshotBytes: 64 * 1024 });
  target.restoreSession(identity, checkpoint);
  await assert.rejects(
    () => target.readPresentation(identity, { maxBytes: 1024 }),
    (cause) => cause.code === "checkpoint_unavailable",
  );
  assert.equal(target.session(identity).unavailable, true);
  target.close();
});
