import test from "node:test";
import assert from "node:assert/strict";
import {
  createTerminalSignalParser,
  parseTerminalSignals,
} from "../dist/activity/index.js";

// @covers terminal-activity-signals: OSC parsing and terminators
test("incremental parser handles split OSC, BEL, and ST terminators", () => {
  const parser = createTerminalSignalParser();
  assert.deepEqual(parser.push("before\x1b]9;4;3"), []);
  assert.deepEqual(parser.push(";42\x1b"), []);
  assert.deepEqual(parser.push("\\after"), [{ kind: "progress", state: 3, progress: 42 }]);
  assert.deepEqual(parser.push("\x1b]133;C\x07\x1b]133;D;0\x1b\\"), [
    { kind: "command", phase: "executing" },
    { kind: "command", phase: "finished", exitCode: 0 },
  ]);
  assert.deepEqual(parser.push("\x07"), [{ kind: "bell" }]);
});

// @covers terminal-activity-signals: OSC 9;4 progress signal
test("OSC 9 progress is not confused with notifications and malformed payloads are ignored", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]9;hello\x07"), [{ kind: "notification", body: "hello" }]);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;0\x07"), [{ kind: "progress", state: 0 }]);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;not-a-state\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;3;101\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;9\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;x\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;4;1;150\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]633;P;foo=bar\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]777;notify;title;body;tail\x07"), [{
    kind: "notification",
    title: "title",
    body: "body;tail",
  }]);
});

test("OSC 777 body is the whole remainder after the title (#769)", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]777;notify;title;; 3 warnings\x07"), [{
    kind: "notification",
    title: "title",
    body: "; 3 warnings",
  }]);
  assert.deepEqual(parseTerminalSignals("\x1b]777;notify;title;3 warnings;\x07"), [{
    kind: "notification",
    title: "title",
    body: "3 warnings;",
  }]);
  assert.deepEqual(parseTerminalSignals("\x1b]777;notify;title\x07"), [{
    kind: "notification",
    title: "title",
  }]);
  assert.deepEqual(parseTerminalSignals("\x1b]777;notify;title;\x07"), [{
    kind: "notification",
    title: "title",
  }]);
});

// @covers terminal-activity-signals: ConEmu OSC 9 subcommands
test("ConEmu OSC 9 subcommands 1-12 other than progress are not notifications (#739)", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]9;9;C:\\Users\\me\\project\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;9;\"/home/me/project\"\x1b\\"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;1;500\x07"), []);
  assert.deepEqual(parseTerminalSignals("\x1b]9;12\x07"), []);
});

// @covers terminal-activity-signals: ConEmu OSC 9 subcommands
test("OSC 9 messages that are not exactly a ConEmu subcommand stay notifications", () => {
  assert.deepEqual(parseTerminalSignals("\x1b]9;10 files changed\x07"), [{ kind: "notification", body: "10 files changed" }]);
  assert.deepEqual(parseTerminalSignals("\x1b]9;42\x07"), [{ kind: "notification", body: "42" }]);
  assert.deepEqual(parseTerminalSignals("\x1b]9;\x07"), [{ kind: "notification", body: "" }]);
});

// @covers terminal-activity-signals: Error and recovery behaviour
test("oversized OSC payload is discarded through its terminator and parser recovers", () => {
  const parser = createTerminalSignalParser({ maxPayloadBytes: 8 });
  assert.deepEqual(parser.push("\x1b]9;4;333333333333\x07"), []);
  assert.deepEqual(parser.push("\x1b]9;4;1\x07"), [{ kind: "progress", state: 1 }]);
});
