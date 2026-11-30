import assert from "node:assert/strict";
import test from "node:test";
import { ExtensionsClient } from "../dist/index.js";

function clientFor(response) {
  return new ExtensionsClient({
    async query() {
      return response;
    },
    async command() {
      return response;
    },
  });
}

test("the extension list keeps a session source's harnesses for Settings", async () => {
  const catalogue = await clientFor({
    revision: 3,
    extensions: [
      {
        extensionId: "com.terminay.builtin-agents",
        packageName: "terminay-builtin-agents",
        displayName: "Built-in Agents",
        official: true,
        enabled: true,
        runtimeState: "running",
        activeVersion: "0.1.0",
        agentSessionSources: [
          {
            id: "com.terminay.builtin-agents/agents",
            displayName: "Coding agents",
            harnesses: [
              { id: "claude-code", displayName: "Claude Code" },
              { id: "grok", displayName: "Grok" },
            ],
          },
        ],
      },
      {
        extensionId: "com.terminay.language.typescript",
        packageName: "terminay-language-typescript",
        displayName: "TypeScript",
        official: true,
        enabled: true,
        runtimeState: "running",
      },
    ],
  }).list();
  const [agents, typescript] = catalogue.extensions;
  assert.deepEqual(agents.agentSessionSources, [
    {
      id: "com.terminay.builtin-agents/agents",
      displayName: "Coding agents",
      harnesses: [
        { id: "claude-code", displayName: "Claude Code" },
        { id: "grok", displayName: "Grok" },
      ],
    },
  ]);
  assert.equal("agentSessionSources" in typescript, false);
});

test("a malformed session source is rejected rather than shown", async () => {
  await assert.rejects(
    clientFor({
      revision: 1,
      extensions: [
        {
          extensionId: "com.example.agents",
          packageName: "example-agents",
          enabled: true,
          agentSessionSources: [{ id: "", displayName: "Broken", harnesses: [] }],
        },
      ],
    }).list(),
    /invalid text/u,
  );
});

test("a session source's state reaches Settings, and an unknown state is left out", async () => {
  const read = async (extra) => {
    const catalogue = await clientFor({
      revision: 1,
      extensions: [{
        extensionId: "e", packageName: "p", official: true, enabled: true, runtimeState: "running",
        agentSessionSources: [{ id: "e/agents", displayName: "Agents", harnesses: [], ...extra }],
      }],
    }).list();
    return catalogue.extensions[0].agentSessionSources[0];
  };
  const live = await read({ status: "live", pending: ["antigravity"], failed: ["grok"] });
  assert.deepEqual([live.status, live.pending, live.failed], ["live", ["antigravity"], ["grok"]]);
  assert.equal((await read({ status: "reconnecting" })).status, "reconnecting");
  for (const extra of [{}, { status: "later-state", pending: ["x"] }]) {
    const source = await read(extra);
    assert.equal("status" in source, false);
    assert.equal("pending" in source, false);
  }
});
