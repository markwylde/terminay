import test from "node:test";
import assert from "node:assert/strict";

import { createServerCoreComposition } from "../dist/index.js";

function holderRecorder() {
  const calls = [];
  return {
    calls,
    holder: {
      hadPriorState: () => false,
      setLimit() {},
      async start() { return []; },
      async adopt() { throw new Error("nothing is held"); },
      spawn() { throw new Error("nothing is spawned"); },
      async end() {},
      async endAll() { calls.push("endAll"); },
      async detach() { calls.push("detach"); },
      processes: new Map(),
    },
  };
}

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test("ending every terminal still ends the held sessions when the terminal service fails to end (#741)", async () => {
  const { calls, holder } = holderRecorder();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "end-all-test",
    serverVersion: "1.0.0",
    capabilities: [],
    sessionHolder: holder,
  });
  await composition.start();
  // Ending fails in the terminal service, as one session that will not die does.
  const shutdownTerminal = composition.terminal.shutdown.bind(composition.terminal);
  composition.terminal.shutdown = async (options = {}) => {
    if (options.detach === true) return shutdownTerminal(options);
    calls.push("terminal.shutdown");
    throw new Error("one session would not end");
  };
  try {
    await assert.rejects(composition.endAllTerminalSessions(), /one session would not end/);
    // The person chose to end terminals: the holder ends its shells even
    // though the terminal service failed first.
    assert.deepEqual(calls, ["terminal.shutdown", "endAll"]);
  } finally {
    await composition.shutdown();
  }
});

// @covers settings-shortcuts-and-desktop-integration: Quitting and ending terminals completes every step when one fails
test("every failure in ending terminals is raised together once all steps have run", async () => {
  const { calls, holder } = holderRecorder();
  holder.endAll = async () => {
    calls.push("endAll");
    throw new Error("the holder would not end");
  };
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "end-all-test",
    serverVersion: "1.0.0",
    capabilities: [],
    sessionHolder: holder,
  });
  await composition.start();
  const shutdownTerminal = composition.terminal.shutdown.bind(composition.terminal);
  composition.terminal.shutdown = async (options = {}) => {
    if (options.detach === true) return shutdownTerminal(options);
    calls.push("terminal.shutdown");
    throw new Error("one session would not end");
  };
  try {
    await assert.rejects(composition.endAllTerminalSessions(), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors.map((cause) => cause.message), ["one session would not end", "the holder would not end"]);
      return true;
    });
    assert.deepEqual(calls, ["terminal.shutdown", "endAll"]);
  } finally {
    await composition.shutdown();
  }
});
