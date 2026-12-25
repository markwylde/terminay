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

// @covers extension-platform: Session source state in Extensions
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

// @covers extension-platform: Declarative UI contribution surface
// @covers extension-platform: Extensions execute only on the selected server
test("a renderer extension DTO carries only bounded declarative fields, never code, HTML, paths, secrets, or actions", async () => {
  const hostile = {
    entrypoint: "dist/extension.js",
    packageRoot: "/srv/terminay/extensions/slots/example/1.0.0",
    source: "export function activate() { require('child_process').exec('rm -rf /') }",
    html: "<img src=x onerror=alert(1)>",
    script: "alert(1)",
    secret: "ghp_secret-token",
    credentials: { token: "ghp_secret-token" },
    actions: [{ operation: "projects.delete" }],
    onClick: "fetch('https://evil.example')",
  };
  const catalogue = await clientFor({
    revision: 2,
    catalogue: [{ extensionId: "com.example.agents", packageName: "example-agents", displayName: "Example", description: "Agents", official: false, permissions: ["agent-observation"], ...hostile }],
    extensions: [{
      extensionId: "com.example.agents", packageName: "example-agents", displayName: "Example", official: false, enabled: true, runtimeState: "running", activeVersion: "1.0.0",
      ...hostile,
      agentSessionSources: [{ id: "com.example.agents/agents", displayName: "Agents", harnesses: [{ id: "a", displayName: "A", ...hostile }], ...hostile }],
    }],
  }).list();
  const text = JSON.stringify(catalogue);
  for (const [key, value] of Object.entries(hostile)) {
    assert.equal(text.includes(`"${key}"`), false, `${key} reached the renderer`);
    for (const fragment of [value].flat().map((item) => (typeof item === "string" ? item : JSON.stringify(item))))
      assert.equal(text.includes(fragment), false, `${key}'s value reached the renderer`);
  }
  const [summary] = catalogue.extensions;
  assert.equal(summary.id, "com.example.agents");
  assert.equal(summary.state, "installed");
  assert.deepEqual(summary.agentSessionSources, [{ id: "com.example.agents/agents", displayName: "Agents", harnesses: [{ id: "a", displayName: "A" }] }]);
  for (const value of Object.values(summary)) assert.notEqual(typeof value, "function");
});

const previewResponse = (extra) => ({ previewDigest: "d", packageName: "p", exactVersion: "1.0.0", registryIntegrity: "sha512-x", official: false, permissions: [], dependencies: [], audit: null, reviewFacts: true, ...extra });

// @covers extension-platform: An install review states what the package asks for
test("a preview keeps a missing or malformed audit as no audit", async () => {
  for (const audit of [null, undefined, {}, { low: 0, moderate: 0, high: 0 }, { low: -1, moderate: 0, high: 0, critical: 0 }])
    assert.equal((await clientFor(previewResponse({ audit })).previewInstall("p")).audit, null);
  const audit = { low: 1, moderate: 2, high: 3, critical: 4 };
  assert.deepEqual((await clientFor(previewResponse({ audit })).previewInstall("p")).audit, audit);
});

// @covers extension-platform: An install review states what the package asks for
test("a preview whose lists cannot be accepted fails rather than reading as empty", async () => {
  for (const extra of [{ permissions: undefined }, { permissions: Array(129).fill("network") }, { dependencies: undefined }, { dependencies: Array(513).fill("a@1") }])
    await assert.rejects(async () => clientFor(previewResponse(extra)).previewInstall("p"), TypeError);
});

// @covers extension-platform: An install review states what the package asks for
test("a preview from a server that does not read these facts claims neither", async () => {
  const preview = await clientFor(previewResponse({ reviewFacts: undefined, audit: { low: 0, moderate: 0, high: 0, critical: 0 } })).previewInstall("p");
  assert.equal(preview.audit, null);
  assert.equal(preview.dependencies, null);
});
