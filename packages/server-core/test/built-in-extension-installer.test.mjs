import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createDefaultExtensionManagement, createExtensionOperationHandlers, ExtensionInstaller, NpmRegistryClient, withdrawnAgentExtensionSwitches } from "../dist/extensions/index.js";

const PACKAGE = "terminay-built-in-fixture";
const EXTENSION = "com.terminay.built-in-fixture";
const INTEGRITY = `sha512-${Buffer.alloc(64, 3).toString("base64")}`;

function manifest() {
  return { manifestVersion: 1, id: EXTENSION, displayName: "Built in fixture", api: "^3.0.0", engines: { terminay: ">=1", node: ">=22" }, entrypoint: "dist/extension.js", permissions: ["agent-observation"], contributes: { agentSessionSources: [{ id: `${EXTENSION}/cli`, displayName: "Fixture", harnesses: [{ id: "fixture", displayName: "Fixture" }] }] } };
}

function tree(version, metadata = manifest()) {
  const packageJson = JSON.stringify({ name: PACKAGE, version, type: "module", exports: { ".": "./dist/extension.js" }, terminay: metadata });
  const source = `export function activate(context) { context.agents.registerSessionSource("${EXTENSION}/cli", { start() {} }); }\n`;
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { "": {}, [`node_modules/${PACKAGE}`]: { version, resolved: `file:${PACKAGE}-${version}.tgz`, integrity: INTEGRITY } } });
  const files = [["package-lock.json", lock], [`node_modules/${PACKAGE}/package.json`, packageJson], [`node_modules/${PACKAGE}/dist/extension.js`, source]];
  const inventory = files.map(([path, body]) => ({ path, size: Buffer.byteLength(body), hash: createHash("sha256").update(body).digest("hex") })).sort((a, b) => a.path.localeCompare(b.path));
  return { files, lock, inventoryHash: createHash("sha256").update(JSON.stringify(inventory)).digest("hex"), lockHash: createHash("sha256").update(lock).digest("hex") };
}

class BuiltIns {
  constructor(version = "1.0.0", metadata = manifest()) { this.version = version; this.metadata = metadata; this.value = tree(version, metadata); this.available = true; }
  release(version) { this.version = version; this.value = tree(version, this.metadata); }
  async list() { return this.available ? [{ extensionId: EXTENSION, packageName: PACKAGE, version: this.version, integrity: INTEGRITY, source: "built-in", manifestMetadata: this.metadata, inventoryHash: this.value.inventoryHash, lockHash: this.value.lockHash, provenance: "verified" }] : []; }
  async materialize(_artifact, root) { for (const [path, body] of this.value.files) { const target = join(root, path); await mkdir(dirname(target), { recursive: true }); await writeFile(target, body); } }
}

class Npm {
  installerVersion = "arborist@10.0.4 pacote@22.0.1";
  async resolve(packageName, selector) { assert.equal(packageName, PACKAGE); const version = selector === "latest" ? "2.0.0" : selector; return { packageName, version, integrity: INTEGRITY, tarballUrl: `https://registry.npmjs.org/${PACKAGE}/-/${PACKAGE}-${version}.tgz`, manifestMetadata: manifest() }; }
  async materialize(resolution, root) {
    const value = tree(resolution.version);
    for (const [path, body] of value.files) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, path === "package-lock.json" ? body.replace(`file:${PACKAGE}-${resolution.version}.tgz`, resolution.tarballUrl) : body);
    }
  }
}

async function fixture(metadata = manifest()) {
  const dataRoot = await mkdtemp(join(tmpdir(), "terminay-built-in-installer-"));
  const npm = new Npm(); const builtIns = new BuiltIns("1.0.0", metadata);
  return { dataRoot, builtIns, installer: new ExtensionInstaller({ dataRoot, registryClient: npm, materializer: npm, builtIns }), cleanup: () => rm(dataRoot, { recursive: true, force: true }) };
}

// @covers built-in-extensions: Built-in status is a distribution property
// @covers built-in-extensions: Bundled slot as a rollback floor
// @covers built-in-extensions: Default enablement and persistent user choice
// @covers built-in-extensions: First-run materialization
// @covers extension-platform: Official catalogue and release-bundled artifacts
test("offline built-ins materialize once, enable by default, and preserve disablement", async () => {
  const value = await fixture();
  try {
    let state = await value.installer.initialize();
    assert.equal(state.extensions[EXTENSION].enabled, true);
    assert.equal(state.extensions[EXTENSION].slots[state.extensions[EXTENSION].activeSlotId].receipt.source, "built-in");
    const revision = state.revision;
    state = await value.installer.reconcileBuiltIns();
    assert.equal(state.revision, revision, "an unchanged release inventory is idempotent");
    await value.installer.disable(EXTENSION);
    const restarted = new ExtensionInstaller({ dataRoot: value.dataRoot, registryClient: new Npm(), materializer: new Npm(), builtIns: value.builtIns });
    state = await restarted.initialize();
    assert.equal(state.extensions[EXTENSION].enabled, false);
    await assert.rejects(restarted.remove(EXTENSION), /rollback floor/u);
  } finally { await value.cleanup(); }
});

// @covers built-in-extensions: Live reconciliation
// @covers extension-platform: Built-in reconciliation includes activation
test("post-start reconciliation hot-activates a newly materialized enabled built-in before it is reported installed", async () => {
  const value = await fixture();
  try {
    value.builtIns.available = false;
    const management = createDefaultExtensionManagement({ dataRoot: value.dataRoot, authorityLabel: "Test server", builtIns: value.builtIns });
    await management.initialize();
    assert.deepEqual(management.hosts.sessionSourceContributions(), []);

    value.builtIns.available = true;
    // The installer is also used by release/runtime recovery paths, so its
    // public reconciliation method must retain the selected-server hook.
    const state = await management.installer.reconcileBuiltIns();
    assert.equal(state.extensions[EXTENSION].state, "installed");
    assert.equal(state.extensions[EXTENSION].enabled, true);
    assert.deepEqual(management.hosts.sessionSourceContributions().map(({ contribution }) => contribution.id), [`${EXTENSION}/cli`]);
    await management.hosts.shutdown();
  } finally { await value.cleanup(); }
});

test("a newer bundled inventory replaces the previous built-in slot so development restages take effect", async () => {
  const value = await fixture();
  try {
    let state = await value.installer.initialize();
    const first = state.extensions[EXTENSION].activeSlotId;
    assert.equal(state.extensions[EXTENSION].slots[first].version, "1.0.0");
    value.builtIns.release("1.0.1");
    state = await value.installer.reconcileBuiltIns();
    const next = state.extensions[EXTENSION].activeSlotId;
    assert.notEqual(next, first);
    assert.equal(state.extensions[EXTENSION].slots[next].version, "1.0.1");
    assert.equal(state.extensions[EXTENSION].slots[next].receipt.source, "built-in");
  } finally { await value.cleanup(); }
});

test("an already-materialized pending built-in becomes active after its use drains", async () => {
  let activeUses = 0;
  const value = await fixture();
  // Recreate the development-restart path: a changed bundled artifact was
  // copied while the old host was still in use, then a later startup sees the
  // same artifact already on disk after that use has ended.
  const installer = new ExtensionInstaller({
    dataRoot: value.dataRoot,
    registryClient: new Npm(),
    materializer: new Npm(),
    builtIns: value.builtIns,
    references: async () => ({ activeUses }),
  });
  try {
    let state = await installer.initialize();
    const first = state.extensions[EXTENSION].activeSlotId;
    value.builtIns.release("1.0.1");
    activeUses = 1;
    state = await installer.reconcileBuiltIns();
    const pending = state.extensions[EXTENSION].pendingSlotId;
    assert.ok(pending);
    assert.equal(state.extensions[EXTENSION].activeSlotId, first);

    activeUses = 0;
    state = await installer.reconcileBuiltIns();
    assert.equal(state.extensions[EXTENSION].activeSlotId, pending);
    assert.equal(state.extensions[EXTENSION].pendingSlotId, undefined);
    assert.equal(state.extensions[EXTENSION].state, "installed");
  } finally { await value.cleanup(); }
});

test("a built-in this release no longer ships is forgotten rather than left failing", async () => {
  const value = await fixture();
  try {
    let state = await value.installer.reconcileBuiltIns();
    assert.ok(state.extensions[EXTENSION], "the built-in installs while the release ships it");

    // The release stops shipping it. Its only slot came from that artifact, so
    // there is no floor left to roll back to and nothing for the user to keep.
    value.builtIns.available = false;
    state = await value.installer.reconcileBuiltIns();
    assert.equal(state.extensions[EXTENSION], undefined, "a withdrawn built-in leaves no record behind");

    // A restart agrees, so the row cannot come back from disk.
    const restarted = new ExtensionInstaller({ dataRoot: value.dataRoot, registryClient: new Npm(), materializer: new Npm(), builtIns: value.builtIns });
    const after = await restarted.initialize();
    assert.equal(after.extensions[EXTENSION], undefined);
  } finally { await value.cleanup(); }
});

// @covers extension-platform: A retained extension identity belongs to the package that held it
test("a withdrawn built-in leaves its identity claimed by its package", async () => {
  const value = await fixture();
  try {
    await value.installer.initialize();
    value.builtIns.available = false;
    const state = await value.installer.reconcileBuiltIns();
    assert.deepEqual(state.retained, { [EXTENSION]: { packageName: PACKAGE, sources: ["built-in"] } });
    // Its name on public npm is not the built-in.
    const preview = await value.installer.preview(`${PACKAGE}@2.0.0`);
    await assert.rejects(value.installer.confirm(preview.previewDigest), /retained data that only/u);
    // The release may ship it again.
    value.builtIns.available = true;
    assert.ok((await value.installer.reconcileBuiltIns()).extensions[EXTENSION].activeSlotId);
  } finally { await value.cleanup(); }
});

// @covers extension-platform: A retained extension identity belongs to the package that held it
test("a removed override stays in the claim, and a failed built-in's empty record does not hide it", async () => {
  const value = await fixture();
  try {
    await value.installer.initialize();
    const preview = await value.installer.preview(`${PACKAGE}@2.0.0`);
    await value.installer.confirm(preview.previewDigest);
    const state = await value.installer.remove(EXTENSION);
    assert.deepEqual(state.retained, { [EXTENSION]: { packageName: PACKAGE, sources: ["built-in", "npmjs"] } });

    // The release drops it, then ships it again in a form that fails to install.
    value.builtIns.available = false;
    await value.installer.reconcileBuiltIns();
    const registry = join(value.dataRoot, "extensions", "registry.v1.json");
    const stored = JSON.parse(await readFile(registry, "utf8"));
    stored.extensions[EXTENSION] = { extensionId: EXTENSION, packageName: PACKAGE, state: "failed", enabled: true, slots: {} };
    stored.retained[EXTENSION] = { packageName: "terminay-earlier-holder", sources: ["npmjs"] };
    await writeFile(registry, JSON.stringify(stored));
    const again = await value.installer.preview(`${PACKAGE}@2.0.0`);
    await assert.rejects(value.installer.confirm(again.previewDigest), /retained data that only terminay-earlier-holder/u);
  } finally { await value.cleanup(); }
});

test("a withdrawn built-in reports whether the user had disabled it before it is forgotten", async () => {
  const dataRoot = await mkdtemp(join(tmpdir(), "terminay-built-in-withdrawn-"));
  const npm = new Npm(); const builtIns = new BuiltIns("1.0.0");
  const withdrawn = [];
  const installer = new ExtensionInstaller({ dataRoot, registryClient: npm, materializer: npm, builtIns, onBuiltInWithdrawn: (record) => { withdrawn.push(record); } });
  try {
    await installer.reconcileBuiltIns();
    await installer.disable(EXTENSION);
    builtIns.available = false;
    const state = await installer.reconcileBuiltIns();
    assert.deepEqual(withdrawn, [{ extensionId: EXTENSION, enabled: false }]);
    assert.equal(state.extensions[EXTENSION], undefined);
  } finally { await rm(dataRoot, { recursive: true, force: true }); }
});

test("a disabled per-agent built-in becomes a switched-off harness of the bundled source", () => {
  assert.deepEqual(withdrawnAgentExtensionSwitches({ extensionId: "com.terminay.agent.grok", enabled: false }), { "com.terminay.builtin-agents/agents/grok": false });
  assert.deepEqual(withdrawnAgentExtensionSwitches({ extensionId: "com.terminay.agent.omp", enabled: false }), { "com.terminay.builtin-agents/agents/oh-my-pi": false });
  assert.equal(withdrawnAgentExtensionSwitches({ extensionId: "com.terminay.agent.grok", enabled: true }), undefined);
  assert.equal(withdrawnAgentExtensionSwitches({ extensionId: "com.terminay.agent.opencode", enabled: false }), undefined);
  assert.equal(withdrawnAgentExtensionSwitches({ extensionId: "com.example.other", enabled: false }), undefined);
});

test("a withdrawn built-in the user overrode from npm stays installed", async () => {
  const value = await fixture();
  try {
    await value.installer.initialize();
    // The user installed their own version over the bundled floor.
    const preview = await value.installer.preview(`${PACKAGE}@2.0.0`);
    await value.installer.confirm(preview.previewDigest);
    value.builtIns.available = false;
    const state = await value.installer.reconcileBuiltIns();
    const record = state.extensions[EXTENSION];
    assert.ok(record, "an extension the user installed themselves is not retired with the artifact");
    assert.ok(Object.values(record.slots).some((slot) => slot.receipt.source !== "built-in"));
  } finally { await value.cleanup(); }
});

// @covers built-in-extensions: Built-in extension acceptance outcomes
// @covers built-in-extensions: Bundled slot as a rollback floor
test("an external npm version overrides a bundled floor and remove restores the floor without changing enablement", async () => {
  const value = await fixture();
  try {
    await value.installer.initialize();
    const preview = await value.installer.preview(`${PACKAGE}@2.0.0`);
    let state = await value.installer.confirm(preview.previewDigest);
    assert.equal(state.extensions[EXTENSION].slots[state.extensions[EXTENSION].activeSlotId].version, "2.0.0");
    state = await value.installer.remove(EXTENSION);
    assert.equal(state.extensions[EXTENSION].slots[state.extensions[EXTENSION].activeSlotId].version, "1.0.0");
    assert.equal(state.extensions[EXTENSION].enabled, true);
  } finally { await value.cleanup(); }
});

for (const runtimeState of ["stopped", "running", "failed"]) {
  const enabled = runtimeState !== "stopped";
  const activationFailure = runtimeState === "failed" ? "bundled host refused to start" : undefined;
  const title = activationFailure
    ? "removing an enabled override reports a genuine bundled activation failure"
    : `removing an override restores the bundled slot when the extension is ${enabled ? "enabled" : "disabled"}`;
  // @covers built-in-extensions: Bundled slot as a rollback floor
  test(title, async (t) => {
    const value = await fixture();
    const npm = new Npm();
    t.mock.method(NpmRegistryClient.prototype, "resolve", npm.resolve.bind(npm));
    t.mock.method(NpmRegistryClient.prototype, "materialize", npm.materialize.bind(npm));
    const management = createDefaultExtensionManagement({
      dataRoot: value.dataRoot,
      authorityLabel: "Test server",
      builtIns: value.builtIns,
    });
    t.after(async () => {
      management.stopSupervision();
      await management.hosts.shutdown();
      await value.cleanup();
    });
    const { installer, hosts } = management;
    await management.initialize();
    const preview = await installer.preview(`${PACKAGE}@2.0.0`);
    await installer.confirm(preview.previewDigest);
    await management.activate(EXTENSION);
    const changes = [];
    const handlers = createExtensionOperationHandlers({ ...management, onChanged: (event) => changes.push(event) });
    const run = async (operation) => {
      const { revision } = await installer.snapshot();
      const payload = { extensionId: EXTENSION, expectedRevision: revision, idempotencyKey: operation };
      return handlers.commands[operation]({
        envelope: { type: "command", commandId: "command", correlationId: "correlation", operation, payload },
        body: new Uint8Array(),
        context: { clientId: "client", permissions: ["extensions:manage"], signal: new AbortController().signal },
      });
    };
    if (!enabled) {
      await run("extensions.disable");
      await installer.setFailureState(EXTENSION, "failed", "prior activation error");
    }
    const before = await installer.snapshot();
    const stop = t.mock.method(hosts, "stop");
    const start = t.mock.method(hosts, "start");
    if (activationFailure) {
      start.mock.mockImplementation(async () => { throw new Error(activationFailure); });
    }

    const { result, revision } = await run("extensions.remove");

    const [extension] = result.extensions;
    assert.equal(extension.activeVersion, "1.0.0");
    assert.equal(extension.origin, "built-in");
    assert.equal(extension.override, false);
    assert.equal(extension.enabled, enabled);
    assert.equal(extension.runtimeState, runtimeState);
    assert.equal(extension.failureMessage, activationFailure?.replaceAll(" ", "_"));
    assert.equal(revision, before.revision + (activationFailure ? 2 : 1));
    assert.deepEqual(changes.at(-1), { revision });
    const listed = await handlers.queries["extensions.list"]({ context: { permissions: ["extensions:read"] } });
    assert.deepEqual(listed, result);
    assert.deepEqual(hosts.sessionSourceContributions().map(({ contribution }) => contribution.id), runtimeState === "running" ? [`${EXTENSION}/cli`] : []);
    assert.deepEqual(stop.mock.calls.map(({ arguments: args }) => args), enabled ? [[EXTENSION]] : []);
    assert.equal(start.mock.callCount(), Number(enabled));
    if (enabled) {
      const { packageRoot } = await installer.launchDescriptor(EXTENSION);
      assert.equal(start.mock.calls[0].arguments[0].packageRoot, packageRoot);
    }
  });
}

// @covers built-in-extensions: Default enablement and persistent user choice
test("a disabled override survives a newer bundled reconciliation and removal selects that newer floor", async () => {
  const value = await fixture();
  try {
    await value.installer.initialize();
    await value.installer.disable(EXTENSION);
    const preview = await value.installer.preview(`${PACKAGE}@2.0.0`);
    await value.installer.confirm(preview.previewDigest);
    value.builtIns.release("1.1.0");
    const restarted = new ExtensionInstaller({ dataRoot: value.dataRoot, registryClient: new Npm(), materializer: new Npm(), builtIns: value.builtIns });
    let state = await restarted.initialize();
    let record = state.extensions[EXTENSION];
    assert.equal(record.enabled, false);
    assert.equal(record.slots[record.activeSlotId].version, "2.0.0");
    assert.ok(Object.values(record.slots).some((slot) => slot.version === "1.1.0" && slot.receipt.source === "built-in"));
    state = await restarted.remove(EXTENSION);
    record = state.extensions[EXTENSION];
    assert.equal(record.enabled, false);
    assert.equal(record.slots[record.activeSlotId].version, "1.1.0");
    assert.equal(Object.keys(record.slots).length, 2);
  } finally { await value.cleanup(); }
});

// @covers built-in-extensions: Failed built-in isolation and presentation
test("a malformed built-in is recorded as an isolated failure and never calls npm", async () => {
  const value = await fixture();
  try {
    const materialize = value.builtIns.materialize.bind(value.builtIns);
    value.builtIns.materialize = async (artifact, root) => { await materialize(artifact, root); await writeFile(join(root, "node_modules", PACKAGE, "dist", "extension.js"), "tampered\n"); };
    const state = await value.installer.initialize();
    assert.equal(state.extensions[EXTENSION].state, "failed");
    assert.equal(state.extensions[EXTENSION].enabled, true);
    assert.equal(Object.keys(state.extensions[EXTENSION].slots).length, 0);
  } finally { await value.cleanup(); }
});

// @covers built-in-extensions: Development staging and admission of built-in extensions
test("a release built-in repairs a legacy failed identity conflict and preserves disablement", async () => {
  const value = await fixture();
  try {
    await mkdir(join(value.dataRoot, "extensions"), { recursive: true });
    await writeFile(join(value.dataRoot, "extensions", "registry.v1.json"), `${JSON.stringify({
      schemaVersion: 1,
      revision: 7,
      extensions: {
        [EXTENSION]: {
          extensionId: EXTENSION,
          packageName: "legacy-manual-agent-package",
          state: "failed",
          enabled: false,
          slots: {},
          failureClass: "legacy manual installation failed",
        },
      },
    }, null, 2)}\n`);

    const state = await value.installer.initialize();
    const record = state.extensions[EXTENSION];
    assert.equal(record.packageName, PACKAGE);
    assert.equal(record.state, "disabled");
    assert.equal(record.enabled, false);
    assert.equal(record.failureClass, undefined);
    assert.equal(record.slots[record.activeSlotId].receipt.source, "built-in");
  } finally { await value.cleanup(); }
});

// @covers built-in-extensions: Built-ins use the ordinary extension runtime
test("non-conformant and version-incompatible bundled metadata fail in isolation", async () => {
  const incompatible = { ...manifest(), api: "^999.0.0", engines: { terminay: ">=999", node: ">=999" } };
  const value = await fixture(incompatible);
  try {
    const state = await value.installer.initialize();
    assert.equal(state.extensions[EXTENSION].state, "failed");
    assert.equal(state.extensions[EXTENSION].enabled, true);
    assert.equal(Object.keys(state.extensions[EXTENSION].slots).length, 0);
  } finally { await value.cleanup(); }
});

test("a built-in for other platforms is recorded as unavailable here, not failed", async () => {
  const elsewhere = process.platform === "win32" ? ["darwin", "linux"] : ["win32"];
  const value = await fixture({ ...manifest(), platforms: elsewhere });
  try {
    const state = await value.installer.initialize();
    assert.equal(state.extensions[EXTENSION].state, "incompatible");
    assert.equal(state.extensions[EXTENSION].failureClass, `extension_does_not_support_platform_${process.platform}`);
    assert.equal(Object.keys(state.extensions[EXTENSION].slots).length, 0);
    assert.deepEqual(await value.installer.enabledExtensionIds(), []);
  } finally { await value.cleanup(); }
});
