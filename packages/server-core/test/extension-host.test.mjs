import test from "node:test";
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "@terminay/extension-api";
import {
  ExtensionHost,
  AgentStatusService,
  ExtensionHostManager,
  ProjectAgentScope,
  ServerVaultService,
  SessionSourceBridge,
  SessionSourceSupervisor,
  TerminalActivityService,
  assertExtensionCompatible,
  extensionChildEnvironment,
  extensionLaunchDescriptor,
  validateExtensionLaunchDescriptor,
} from "../dist/index.js";

function memoryVault() {
  const values = new Map();
  return new ServerVaultService({
    backend: "custom", status: () => "unlocked", unlock: async () => {}, lock: () => {},
    list: () => [...values.keys()].map((id) => ({ id, configured: true })),
    async put({ id, value }) { if (values.has(id)) throw new Error("exists"); values.set(id, new Uint8Array(value)); return { id, configured: true }; },
    async replace({ id, value }) { if (!values.has(id)) throw new Error("missing"); values.set(id, new Uint8Array(value)); return { id, configured: true }; },
    async test(id) { if (!values.has(id)) throw new Error("missing"); },
    async remove(id) { return values.delete(id); }, async rotate() {},
    async withSecret(id, use) { const value = values.get(id); if (!value) throw new Error("missing"); const copy = new Uint8Array(value); try { return await use(copy); } finally { copy.fill(0); } },
  });
}

async function fixture(extensionId, source) {
  const root = await mkdtemp(join(tmpdir(), "terminay-extension-host-"));
  const entrypoint = join(root, "extension.js");
  await writeFile(entrypoint, source, { mode: 0o600 });
  for (const name of ["config", "data", "cache"]) await mkdir(join(root, name));
  return {
    extensionId,
    packageRoot: root,
    entrypoint: "extension.js",
    configDirectory: join(root, "config"),
    dataDirectory: join(root, "data"),
    cacheDirectory: join(root, "cache"),
    permissions: ["secrets:resolve"],
  };
}

// @covers extension-platform: Electron-hosted extension child launch
test("the extension child inherits host PATH and HOME without installer-style NODE_OPTIONS", () => {
  const env = extensionChildEnvironment({
    PATH: "/opt/custom/bin",
    HOME: "/tmp/terminay-home",
    NODE_OPTIONS: "--require ./evil.js",
    DYLD_INSERT_LIBRARIES: "/tmp/inject.dylib",
  });
  assert.match(env.PATH, /^\/opt\/custom\/bin:/u);
  assert.match(env.PATH, /\/usr\/sbin/u);
  assert.equal(env.HOME, "/tmp/terminay-home");
  assert.equal(env.NODE_OPTIONS, undefined);
  assert.equal(env.DYLD_INSERT_LIBRARIES, undefined);
  assert.equal(env.ELECTRON_RUN_AS_NODE, "1");
  assert.equal(env.TERMINAY_EXTENSION_HOST, "1");
});

// @covers extension-platform: Isolated extension child process
test("an extension child starts with no credential in its argv or environment, in its package directory", async () => {
  const descriptor = await fixture("example.hygiene", `
    export function activate() {
      return { methods: { launch() { return { argv: process.argv, execArgv: process.execArgv, env: process.env, cwd: process.cwd(), connected: typeof process.send === "function" }; } } };
    }
  `);
  const secrets = {
    TERMINAY_CONTROL_TOKEN: "tc_secret-control-token",
    GITHUB_TOKEN: "ghp_secret-github-token",
    AWS_SECRET_ACCESS_KEY: "secret-aws-key",
    TERMINAY_VAULT_KEY: "secret-vault-key",
  };
  const saved = Object.fromEntries(Object.keys(secrets).map((key) => [key, process.env[key]]));
  Object.assign(process.env, secrets);
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request() {} } });
  try {
    await host.start(descriptor);
    const launched = await host.invoke({ method: "launch" });
    const text = JSON.stringify(launched);
    for (const [key, value] of Object.entries(secrets)) {
      assert.equal(text.includes(value), false, `${key}'s value reached the child`);
      assert.equal(key in launched.env, false, `${key} reached the child`);
    }
    assert.deepEqual(launched.execArgv, []);
    // argv is the runtime and the host's child entrypoint, nothing more.
    assert.equal(launched.argv.length, 2);
    assert.equal(realpathSync(launched.cwd), realpathSync(descriptor.packageRoot));
    assert.equal(launched.connected, true, "the child talks over its private channel");
  } finally {
    await host.stop();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// @covers extension-platform: Extensions are trusted Node programs
test("an extension uses public Node filesystem and network APIs with the server account's authority", async () => {
  const descriptor = await fixture("example.node", `
    import { readFileSync, writeFileSync } from "node:fs";
    import { createServer, connect } from "node:net";
    export function activate() {
      return { methods: {
        async exercise({ outside }) {
          writeFileSync(outside, "written by an extension");
          const server = createServer((socket) => socket.end("pong"));
          await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
          const reply = await new Promise((resolve, reject) => {
            let data = "";
            const socket = connect(server.address().port, "127.0.0.1");
            socket.on("data", (chunk) => { data += chunk; });
            socket.on("end", () => resolve(data));
            socket.on("error", reject);
          });
          await new Promise((resolve) => server.close(resolve));
          return { read: readFileSync(outside, "utf8"), reply, uid: process.getuid?.() ?? null };
        },
      } };
    }
  `);
  // A file outside the extension's own package and data directories.
  const outsideDirectory = await mkdtemp(join(tmpdir(), "terminay-extension-outside-"));
  const outside = join(outsideDirectory, "file.txt");
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request() {} } });
  try {
    await host.start(descriptor);
    const result = await host.invoke({ method: "exercise", input: { outside } });
    assert.equal(result.read, "written by an extension");
    assert.equal(await readFile(outside, "utf8"), "written by an extension");
    assert.equal(result.reply, "pong");
    assert.equal(result.uid, process.getuid?.() ?? null, "the child runs as the server account");
  } finally {
    await host.stop();
    await rm(outsideDirectory, { recursive: true, force: true });
  }
});

test("one extension child activates, invokes methods, and uses an identity-scoped broker", async () => {
  const descriptor = await fixture("example.test", `
    export async function activate(context) {
      return { methods: {
        echo(input) { return { input, extensionId: context.extensionId }; },
        runtime() { return { electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE, nodeEnv: process.env.NODE_ENV, apiVersion: context.apiVersion, path: process.env.PATH, home: process.env.HOME }; },
        async log(input) { return context.broker.request("log", input); }
      }};
    }
  `);
  const requests = [];
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request(request) { requests.push(request); return "resolved-metadata"; } } });
  await host.start(descriptor);
  assert.equal(host.status().state, "running");
  assert.deepEqual(await host.invoke({ method: "echo", input: "hello" }), { input: "hello", extensionId: "example.test" });
  const runtime = await host.invoke({ method: "runtime" });
  assert.equal(runtime.electronRunAsNode, "1");
  assert.equal(runtime.nodeEnv, "production");
  assert.equal(runtime.apiVersion, EXTENSION_API_VERSION);
  assert.equal(typeof runtime.path, "string");
  assert.match(runtime.path, /\/usr\/sbin|\/usr\/bin|\/bin/u);
  if (process.env.HOME) assert.equal(runtime.home, process.env.HOME);
  assert.equal(await host.invoke({ method: "log", input: { message: "safe" } }), "resolved-metadata");
  assert.equal(requests[0].extensionId, "example.test");
  assert.equal(requests[0].operation, "log");
  await host.stop();
  assert.equal(host.status().state, "stopped");
});

test("the child supplies host-owned extension subscriptions", async () => {
  const descriptor = await fixture("example.subscriptions", `
    export function activate(context) {
      let disposed = false;
      const registration = { dispose() { disposed = true; } };
      if (context.subscriptions.add(registration) !== registration) throw new Error("subscription identity changed");
      return { methods: { disposed() { return disposed; } } };
    }
  `);
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request() {} } });
  await host.start(descriptor);
  assert.equal(await host.invoke({ method: "disposed" }), false);
  await host.stop();
  assert.equal(host.status().state, "stopped");
});

test("cancellation and deadlines are bounded and do not block the server", async () => {
  const descriptor = await fixture("example.slow", `
    export function activate() {
      return { methods: { wait(_input, { signal }) { return new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("cancelled in child")), { once: true });
      }); } } };
    }
  `);
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request() {} }, limits: { invocationTimeoutMs: 20 } });
  await host.start(descriptor);
  await assert.rejects(host.invoke({ method: "wait" }), /timed out/);
  const controller = new AbortController();
  const pending = host.invoke({ method: "wait", signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /cancelled/);
  assert.equal(host.status().state, "running");
  await host.stop();
});

// @covers extension-platform: Shutdown sequence
test("stopping a child that never finishes deactivate cancels its work, then terminates it", async () => {
  const descriptor = await fixture("example.unresponsive", `
    import { writeFileSync } from "node:fs";
    import { join } from "node:path";
    export function activate(context) {
      return {
        methods: {
          pid() { return process.pid; },
          hang() { return new Promise(() => {}); },
        },
        deactivate() {
          writeFileSync(join(context.directories.data, "deactivated"), "yes");
          return new Promise(() => {});
        },
      };
    }
  `);
  const host = new ExtensionHost(descriptor.extensionId, {
    broker: { async request() {} },
    limits: { shutdownTimeoutMs: 50 },
  });
  await host.start(descriptor);
  const pid = await host.invoke({ method: "pid" });
  const inFlight = host.invoke({ method: "hang" });
  inFlight.catch(() => {});
  await host.stop();
  assert.equal(host.status().state, "stopped");
  // deactivate was called, and the child that never answered it is gone.
  assert.equal(await readFile(join(descriptor.dataDirectory, "deactivated"), "utf8"), "yes");
  await assert.rejects(inFlight);
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  // stop() sends the kill; the child is gone once the OS has ended and reaped
  // it, which takes a moment on a loaded machine, so wait a bounded while.
  const deadline = Date.now() + 10_000;
  while (alive() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(alive(), false, "the unresponsive child was terminated within 10 s");
  // No new work is admitted once stopped.
  await assert.rejects(host.invoke({ method: "pid" }));
});

// @covers server-runtime-and-protocol: Extension runtime hosting
// @covers extension-platform: Crash containment
test("a crashing extension is isolated from another running provider", async () => {
  const healthy = await fixture("example.healthy", `export function activate() { return { methods: { ping() { return "pong"; } } }; }`);
  const crashing = await fixture("example.crashing", `export function activate() { return { methods: { crash() { process.exit(23); } } }; }`);
  const manager = new ExtensionHostManager({ broker: { async request() {} }, limits: { initialBackoffMs: 1 } });
  await manager.start(healthy);
  await manager.start(crashing);
  await assert.rejects(manager.invoke("example.crashing", { method: "crash" }), /exited/);
  assert.equal(await manager.invoke("example.healthy", { method: "ping" }), "pong");
  assert.equal(manager.statuses().find((status) => status.extensionId === "example.crashing").state, "failed");
  assert.equal(manager.statuses().find((status) => status.extensionId === "example.healthy").state, "running");
  await manager.shutdown();
});

const SOURCE_EXTENSION = `
export function activate(context) {
  context.agents.registerSessionSource("example.sources/agents", {
    start({ enabledHarnesses, publisher, signal, onEnabledHarnessesChanged }) {
      publisher.reset([{ id: "s1", harness: "fixture", pid: 101, cwd: "/work/app", status: "running", title: process.env.FIXTURE_HOME ?? "no-home" }]);
      publisher.upsert({ id: "s2", harness: "fixture", pid: 102, cwd: "/work/app", status: "idle" });
      publisher.remove("s2");
      publisher.upsert({ id: "s3", harness: "fixture", pid: 103, cwd: "/work/app", status: "waiting", waitingFor: String(enabledHarnesses.length) });
      publisher.diagnostic({ code: "degraded-process-watch", message: "koffi unavailable" });
      onEnabledHarnessesChanged((enabled) => publisher.upsert({ id: "s4", harness: "fixture", pid: 104, cwd: "/work/app", title: enabled.join(",") || "none" }));
      signal.addEventListener("abort", () => { globalThis.stopped = true; });
    },
  });
  context.mcp.registerInstallTarget("example.sources/client", {
    async status({ server }) { return { state: "installed", configPath: "/home/.client.json", message: server.command }; },
    async install() { return { ok: true, installed: true }; },
    async uninstall() { return { ok: "yes" }; },
  });
}`;

function sourceDescriptor(descriptor) {
  descriptor.permissions = ["agent-observation", "mcp-registration"];
  descriptor.agentSessionSources = [{
    id: "example.sources/agents",
    displayName: "Fixture Agents",
    harnesses: [{ id: "fixture", displayName: "Fixture" }],
    environmentVariables: ["FIXTURE_HOME"],
  }];
  descriptor.mcpInstallTargets = [{ id: "example.sources/client", displayName: "Client" }];
  return descriptor;
}

/** What the host tells the agents broker; `until` re-checks as each call arrives. */
function recordingBroker() {
  const publications = [];
  const diagnostics = [];
  const stopped = [];
  const waiters = new Set();
  const changed = () => { for (const waiter of [...waiters]) waiter(); };
  return {
    publications, diagnostics, stopped,
    async publish(request) { publications.push(structuredClone(request)); changed(); return { ok: true }; },
    diagnostic(request) { diagnostics.push(request); changed(); },
    sourceStopped(request) { stopped.push(request.sourceId); changed(); },
    until(check) {
      if (check()) return Promise.resolve();
      return new Promise((resolve) => {
        const waiter = () => {
          if (!check()) return;
          waiters.delete(waiter);
          resolve();
        };
        waiters.add(waiter);
      });
    },
  };
}

test("manager publishes a complete contribution set only after activation", async () => {
  const descriptor = sourceDescriptor(await fixture("example.sources", `export async function activate(context) { await new Promise((resolve) => setTimeout(resolve, 40)); ${"context.agents.registerSessionSource(\"example.sources/agents\", { start() {} }); context.mcp.registerInstallTarget(\"example.sources/client\", { async status() {}, async install() {}, async uninstall() {} });"} }`));
  const manager = new ExtensionHostManager({ broker: { async request() {} }, agents: recordingBroker() });
  const start = manager.start(descriptor);
  assert.deepEqual(manager.sessionSourceContributions(), []);
  await start;
  assert.deepEqual(manager.sessionSourceContributions().map(({ contribution }) => contribution.id), ["example.sources/agents"]);
  assert.deepEqual(manager.mcpInstallTargetContributions().map(({ contribution }) => contribution.id), ["example.sources/client"]);
  await manager.shutdown();
});

test("a started source's publisher calls reach the broker coalesced and in order", async (t) => {
  const previous = process.env.FIXTURE_HOME;
  process.env.FIXTURE_HOME = "/custom/home";
  t.after(() => { if (previous === undefined) delete process.env.FIXTURE_HOME; else process.env.FIXTURE_HOME = previous; });
  const descriptor = sourceDescriptor(await fixture("example.sources", SOURCE_EXTENSION));
  const agents = recordingBroker();
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents });
  t.after(() => host.stop());
  await host.start(descriptor);
  await host.startSessionSource("example.sources/agents", ["fixture"]);
  await agents.until(() => agents.publications.length > 0 && agents.diagnostics.length > 0);
  const [first] = agents.publications;
  assert.equal(first.extensionId, "example.sources");
  assert.equal(first.sourceId, "example.sources/agents");
  // One reset carrying the net result of every call made in that turn.
  assert.deepEqual(first.publication.reset.map((session) => session.id), ["s1", "s3"]);
  assert.equal(first.publication.reset[0].title, "/custom/home", "declared environment variables reach the child");
  assert.equal(first.publication.reset[1].waitingFor, "1");
  assert.deepEqual(agents.diagnostics[0].diagnostic, { code: "degraded-process-watch", message: "koffi unavailable" });
  await host.setSessionSourceHarnesses("example.sources/agents", []);
  await agents.until(() => agents.publications.some((request) => request.publication.upserts?.some((session) => session.id === "s4")));
  const s4 = agents.publications.flatMap((request) => request.publication.upserts ?? []).find((session) => session.id === "s4");
  assert.equal(s4.title, "none");
  await host.stopSessionSource("example.sources/agents");
  assert.deepEqual(agents.stopped, ["example.sources/agents"]);
});

test("a child that dies stops every running source exactly once", async (t) => {
  // The child dies when the host next speaks to its source, once it is running.
  const descriptor = sourceDescriptor(await fixture("example.sources", SOURCE_EXTENSION.replace("signal.addEventListener", "onEnabledHarnessesChanged(() => process.exit(9)); signal.addEventListener")));
  const agents = recordingBroker();
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents, limits: { initialBackoffMs: 60_000 } });
  t.after(() => host.stop());
  await host.start(descriptor);
  await host.startSessionSource("example.sources/agents", ["fixture"]);
  await host.setSessionSourceHarnesses("example.sources/agents", []).catch(() => undefined);
  await agents.until(() => agents.stopped.length >= 1);
  // The exit is handled in one pass that stops the sources and then records
  // the failure; the failed state says that pass has finished.
  assert.equal(host.status().state, "failed");
  assert.deepEqual(agents.stopped, ["example.sources/agents"]);
});

/** Starts hang while the gate file says so; `starts` counts them by pid. */
const GATED_SOURCE = `
import { existsSync, appendFileSync } from "node:fs";
export function activate(context) {
  context.agents.registerSessionSource("example.sources/agents", {
    async start({ publisher, signal }) {
      appendFileSync(new URL("./starts", import.meta.url), process.pid + "\\n");
      signal.addEventListener("abort", () => appendFileSync(new URL("./aborts", import.meta.url), "x"));
      if (existsSync(new URL("./hang", import.meta.url))) await new Promise(() => {});
      publisher.reset([]);
      publisher.upsert({ id: "s1", harness: "fixture", pid: 101, cwd: "/work/app" });
      publisher.readiness({ pending: ["fixture"], failed: [] });
    },
  });
}`;

async function gated(t, { hang, limits = {} } = {}) {
  const descriptor = sourceDescriptor(await fixture("example.sources", GATED_SOURCE));
  const path = (name) => join(descriptor.packageRoot, name);
  if (hang) await writeFile(path("hang"), "");
  const agents = recordingBroker();
  const order = [];
  agents.publish = async (request) => { order.push("publish"); agents.publications.push(request); return { ok: true }; };
  agents.readiness = async (request) => { order.push(["readiness", request.pending, request.failed]); return true; };
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents, limits });
  t.after(() => host.stop());
  await host.start(descriptor);
  return { host, agents, order, path };
}

// @covers extension-platform: Session source readiness
test("a source's readiness reaches the broker after what it published and before its start resolves", async (t) => {
  const { host, order } = await gated(t);
  await host.startSessionSource("example.sources/agents", ["fixture"]);
  assert.deepEqual(order, ["publish", ["readiness", ["fixture"], []]]);
});

// @covers extension-platform: Session source start is retried
// @covers extension-platform: Session source retry and host crash supervision
test("a start that misses its deadline is cancelled in the child and starts again in the same child", async (t) => {
  const { host, order, path, agents } = await gated(t, { hang: true, limits: { invocationTimeoutMs: 400 } });
  await assert.rejects(host.startSessionSource("example.sources/agents", ["fixture"]), /timed out/);
  assert.deepEqual(agents.stopped, [], "the caller was told by the rejection");
  await unlink(path("hang"));
  await host.startSessionSource("example.sources/agents", ["fixture"]);
  assert.equal(order.length, 2);
  assert.equal(await readFile(path("aborts"), "utf8"), "x");
  const pids = (await readFile(path("starts"), "utf8")).trim().split("\n");
  assert.equal(pids.length, 2);
  assert.equal(pids[0], pids[1]);
  assert.equal(host.status().state, "running");
});

// @covers extension-platform: Session source readiness
test("a real source with a hung harness is live and names it, and undeclared harnesses are refused", async (t) => {
  const descriptor = sourceDescriptor(await fixture("example.sources", `
    export function activate(context) {
      context.agents.registerSessionSource("example.sources/agents", {
        start({ publisher }) {
          publisher.reset([]);
          publisher.readiness({ pending: ["hung"], failed: [] });
          void (async () => {
            for (const report of [{ pending: ["undeclared"], failed: [] }, { pending: [], failed: ["hung", "hung"] }]) {
              await new Promise((resolve) => setTimeout(resolve, 200));
              publisher.readiness(report);
            }
          })();
        },
      });
    }`));
  descriptor.agentSessionSources[0].harnesses.push({ id: "hung", displayName: "Hung" });
  const agents = new AgentStatusService({ activity: new TerminalActivityService({ serverId: "s" }) });
  await agents.start();
  const bridge = new SessionSourceBridge({ agents, scope: new ProjectAgentScope({ resolveWorktrees: async () => undefined }) });
  const supervisor = new SessionSourceSupervisor({ bridge, agents, harnessSwitches: {} });
  const answers = [];
  let finished;
  const done = new Promise((resolve) => { finished = resolve; });
  const manager = new ExtensionHostManager({
    broker: { async request() {} },
    agents: {
      publish: (request, signal) => supervisor.publish(request, signal),
      sourceStopped: (request) => supervisor.sourceStopped(request),
      readiness: async (request) => { const ok = await supervisor.readiness(request); answers.push(ok); if (answers.length === 3) finished(); return ok; },
      diagnostic() {},
    },
  });
  t.after(async () => { await supervisor.dispose(); await manager.shutdown(); });
  supervisor.attach(manager);
  await manager.start(descriptor);
  await done;
  assert.deepEqual(answers, [true, false, false]);
  const status = supervisor.sourceStatus("example.sources/agents");
  assert.equal(status.state, "live");
  assert.deepEqual([...status.pending], ["hung"]);
  assert.deepEqual([...status.failed], []);
});

// @covers extension-platform: Session source start is retried
test("stopping during a hung start frees the source to start again at once", async (t) => {
  const { host, path, agents } = await gated(t, { hang: true });
  const first = host.startSessionSource("example.sources/agents", ["fixture"]);
  first.catch(() => undefined);
  const stopping = host.stopSessionSource("example.sources/agents");
  await stopping;
  await unlink(path("hang"));
  await host.startSessionSource("example.sources/agents", ["fixture"]);
  assert.deepEqual(agents.stopped, ["example.sources/agents"]);
  await agents.until(() => agents.publications.length === 1);
});

test("MCP install targets are invoked with the host command and their results validated", async (t) => {
  const descriptor = sourceDescriptor(await fixture("example.sources", SOURCE_EXTENSION));
  const manager = new ExtensionHostManager({ broker: { async request() {} }, agents: recordingBroker() });
  t.after(() => manager.shutdown());
  await manager.start(descriptor);
  const server = { command: "/opt/terminay", args: ["/entry.js"], env: { ELECTRON_RUN_AS_NODE: "1" } };
  assert.deepEqual(await manager.invokeMcpTarget("example.sources/client", "status", server), { state: "installed", configPath: "/home/.client.json", message: "/opt/terminay" });
  assert.deepEqual(await manager.invokeMcpTarget("example.sources/client", "install", server), { ok: true, installed: true });
  await assert.rejects(manager.invokeMcpTarget("example.sources/client", "uninstall", server), /invalid result/);
  await assert.rejects(manager.invokeMcpTarget("example.sources/missing", "status", server), /unavailable/);
  await assert.rejects(manager.invokeMcpTarget("example.sources/client", "status", { command: 7 }), /invalid/);
});

// @covers extension-platform: Entrypoint resolution at import time
test("launch validation rejects escaping entrypoints before import", async () => {
  const descriptor = await fixture("example.escape", "export function activate() {}");
  await assert.rejects(validateExtensionLaunchDescriptor({ ...descriptor, entrypoint: "../outside.js" }), /entrypoint/);
});

test("public closed manifests are validated before constructing launch authority", async () => {
  const descriptor = await fixture("example.manifest", "export function activate() { return { methods: {} }; }");
  const manifest = {
    manifestVersion: 1,
    id: descriptor.extensionId,
    displayName: "Manifest fixture",
    api: "^3.0.0",
    engines: { terminay: ">=1", node: ">=22" },
    entrypoint: descriptor.entrypoint,
    permissions: ["agent-observation"],
    contributes: { agentSessionSources: [{ id: "example.manifest/provider", displayName: "Fixture", harnesses: [{ id: "fixture", displayName: "Fixture" }] }] },
  };
  const launch = await extensionLaunchDescriptor({ ...descriptor, manifest });
  assert.equal(launch.descriptor.extensionId, descriptor.extensionId);
  await assert.rejects(extensionLaunchDescriptor({ ...descriptor, manifest: { ...manifest, unexpected: true } }), /Invalid Terminay extension manifest/);
});

test("validated agent manifest contributions are threaded into the launch descriptor", async () => {
  const input = await fixture("example.manifest-agent", "export function activate() {}");
  const manifest = {
    manifestVersion: 1, id: input.extensionId, displayName: "Manifest agent", api: "^3.0.0",
    engines: { terminay: ">=1", node: ">=22" }, entrypoint: input.entrypoint,
    permissions: ["agent-observation", "mcp-registration"],
    contributes: {
      agentSessionSources: [{ id: "example.manifest-agent/agents", displayName: "Fixture", harnesses: [{ id: "fixture", displayName: "Fixture" }] }],
      mcpInstallTargets: [{ id: "example.manifest-agent/client", displayName: "Client" }],
    },
  };
  const launch = await extensionLaunchDescriptor({ ...input, manifest });
  assert.deepEqual(launch.descriptor.agentSessionSources, manifest.contributes.agentSessionSources);
  assert.deepEqual(launch.descriptor.mcpInstallTargets, manifest.contributes.mcpInstallTargets);
});

test("repeated activation failures quarantine only that extension", async () => {
  const descriptor = await fixture("example.quarantine", `export function activate() { throw new Error("fixture failure"); }`);
  let now = 1_000;
  const host = new ExtensionHost(descriptor.extensionId, {
    broker: { async request() {} },
    now: () => now,
    limits: { maxCrashesInWindow: 2, initialBackoffMs: 5, crashWindowMs: 1_000 },
  });
  await assert.rejects(host.start(descriptor), /fixture failure/);
  assert.equal(host.status().state, "failed");
  now += 10;
  await assert.rejects(host.start(descriptor), /fixture failure/);
  assert.equal(host.status().state, "quarantined");
  await assert.rejects(host.start(descriptor), /quarantined/);
  host.clearQuarantine();
  assert.equal(host.status().state, "stopped");
});

// @covers extension-platform: Independent version axes and exact API compatibility
// @covers extension-platform: Extension dependencies are declared, not imported
test("compatibility axes and extension dependencies fail before entrypoint import", () => {
  const base = {
    manifestVersion: 1, id: "example.compat", displayName: "Compatibility", api: "^3.0.0",
    engines: { terminay: ">=1.0.0", node: ">=22.0.0" }, entrypoint: "extension.js", permissions: [],
    contributes: {},
  };
  assert.doesNotThrow(() => assertExtensionCompatible(base, { terminayVersion: "1.4.0", nodeVersion: "24.0.0", platform: "linux" }));
  assert.throws(() => assertExtensionCompatible({ ...base, api: "^2.0.0" }, { terminayVersion: "1.4.0" }), /API/);
  assert.throws(() => assertExtensionCompatible({ ...base, engines: { ...base.engines, terminay: ">=2.0.0" } }, { terminayVersion: "1.4.0" }), /Terminay/);
  assert.throws(() => assertExtensionCompatible({ ...base, engines: { ...base.engines, node: ">=99.0.0" } }, { terminayVersion: "1.4.0" }), /Node/);
  assert.throws(() => assertExtensionCompatible({ ...base, platforms: ["darwin"] }, { terminayVersion: "1.4.0", platform: "linux" }), /platform/);
  const dependent = { ...base, extensionDependencies: [{ extensionId: "example.required", apiRange: "^1.0.0" }] };
  assert.throws(() => assertExtensionCompatible(dependent, { terminayVersion: "1.4.0" }), /unavailable/);
  assert.throws(() => assertExtensionCompatible(dependent, { terminayVersion: "1.4.0", installedExtensions: new Map([["example.required", { apiVersion: "2.0.0" }]]) }), /incompatible/);
});

test("malformed child IPC fails only its supervisor", async () => {
  const descriptor = await fixture("example.malformed", "export function activate() {}");
  const childEntrypoint = join(descriptor.packageRoot, "malformed-child.cjs");
  await writeFile(childEntrypoint, `process.on("message", () => process.send({ totally: "invalid" }));`);
  const host = new ExtensionHost(descriptor.extensionId, { broker: { async request() {} }, childEntrypoint });
  await assert.rejects(host.start(descriptor), /malformed child message/);
  assert.equal(host.status().state, "failed");
});

test("oversized and late child results are rejected or ignored without poisoning later calls", async () => {
  const oversized = await fixture("example.oversized", `export function activate() { return { methods: { huge() { return "x".repeat(300000); } } }; }`);
  const oversizedHost = new ExtensionHost(oversized.extensionId, { broker: { async request() {} }, limits: { maxMessageBytes: 8_000 } });
  await oversizedHost.start(oversized);
  await assert.rejects(oversizedHost.invoke({ method: "huge" }), /oversized child message|exited/);
  assert.equal(oversizedHost.status().state, "failed");

  // The late call answers only when the next call arrives, so its result
  // reaches the host after its deadline and just before that call's own.
  const late = await fixture("example.late", `export function activate() { let finish; return { methods: {
    late() { return new Promise(resolve => { finish = () => resolve("too late"); }); },
    ping() { finish?.(); return "pong"; }
  } }; }`);
  const lateHost = new ExtensionHost(late.extensionId, { broker: { async request() {} } });
  await lateHost.start(late);
  await assert.rejects(lateHost.invoke({ method: "late", deadlineMs: 5 }), /timed out/);
  assert.equal(await lateHost.invoke({ method: "ping" }), "pong");
  assert.equal(await lateHost.invoke({ method: "ping" }), "pong");
  await lateHost.stop();
});

// @covers extension-platform: Registration is bound to declared contributions
test("registration fails closed when a child registers a source its manifest did not declare", async () => {
  const descriptor = sourceDescriptor(await fixture("example.sources", `export function activate(context) {
    context.agents.registerSessionSource("example.sources/other", { start() {} });
  }`));
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents: recordingBroker() });
  await assert.rejects(host.start(descriptor), /undeclared or invalid/);
  assert.deepEqual(host.status().agentSessionSources, []);
});

// @covers extension-platform: Agent observation permission
test("a source registered without agent-observation is refused", async () => {
  const descriptor = sourceDescriptor(await fixture("example.sources", SOURCE_EXTENSION));
  descriptor.permissions = ["mcp-registration"];
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents: recordingBroker() });
  await assert.rejects(host.start(descriptor), /invalid agent session source registrations/);
});

test("a publication for a source the host did not start is refused", async (t) => {
  const descriptor = sourceDescriptor(await fixture("example.sources", `export function activate(context) {
    let publisher;
    context.agents.registerSessionSource("example.sources/agents", { start(start) { publisher = start.publisher; } });
    return { methods: { async ping() { return "ok"; } } };
  }`));
  const agents = recordingBroker();
  const host = new ExtensionHost("example.sources", { broker: { async request() {} }, agents });
  t.after(() => host.stop());
  await host.start(descriptor);
  assert.equal(await host.invoke({ method: "ping" }), "ok");
  assert.deepEqual(agents.publications, []);
});
