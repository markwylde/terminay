import assert from "node:assert/strict";
import test from "node:test";
import { validManifestFixture } from "@terminay/extension-api";
import { createExtensionOperationHandlers, extensionLaunchDescriptor } from "../dist/extensions/index.js";
import { declaredDependencies } from "../dist/extensions/npmClient.js";
import { createServerCoreComposition } from "../dist/index.js";

const context = (permissions, expectedRevision) => ({ connectionId: "conn", clientId: "client", authScope: "write", permissions, claims: {}, signal: new AbortController().signal, expectedRevision });
const query = (operation, payload, permissions = ["extensions:read"]) => ({ envelope: { type: "query", queryId: "query", operation, payload }, body: new Uint8Array(), context: context(permissions) });
const command = (operation, payload, revision = 0, permissions = ["extensions:manage"]) => ({ envelope: { type: "command", commandId: "command", correlationId: "correlation", operation, payload: { idempotencyKey: `${operation}-key`, ...payload }, expectedRevision: revision }, body: new Uint8Array(), context: context(permissions, revision) });

function installer() {
  let snapshot = { schemaVersion: 1, revision: 0, extensions: {} };
  const preview = { previewDigest: "digest", packageName: "fixture-extension", version: "1.2.3", integrity: "sha512-test", expiresAt: Date.now() + 1000, official: false, trustedCodeWarning: "trusted code", declaredPermissions: ["network"], declaredProviderIds: ["dev.example.fixture/main"], manifestMetadata: { id: "dev.example.fixture" }, maintainers: [], provenance: "unavailable" };
  return {
    snapshot: async () => snapshot,
    preview: async () => preview,
    previewArchive: async (filename, bytes) => ({ ...preview, source: "uploaded", uploadedFilename: filename, integrity: `sha512-${Buffer.from(bytes).toString("base64")}` }),
    confirm: async () => snapshot = { ...snapshot, revision: snapshot.revision + 1 },
    enable: async () => snapshot, disable: async () => snapshot, remove: async () => snapshot, rollback: async () => snapshot,
  };
}

test("fixed extension operations expose bounded catalogue and preview DTOs", async () => {
  const handlers = createExtensionOperationHandlers({ installer: installer(), authorityLabel: "Remote Terminay" });
  const list = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(list.authorityLabel, "Remote Terminay"); assert.equal(list.catalogue.length, 4); assert.equal(list.catalogue[0].official, true);
  const preview = await handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "fixture-extension" }, ["extensions:manage"]));
  assert.equal(preview.exactVersion, "1.2.3"); assert.equal(preview.extensionId, "dev.example.fixture"); assert.deepEqual(preview.permissions, ["network"]); assert.equal(preview.trustedCodeWarning, "trusted code");
});

// @covers server-runtime-and-protocol: Bounded extension protocol operations
test("extensions cannot register public operations; only the fixed extensions.* set is exposed", async () => {
  const handlers = createExtensionOperationHandlers({ installer: installer(), authorityLabel: "This server" });
  const names = [...Object.keys(handlers.queries), ...Object.keys(handlers.commands)];
  assert.ok(names.length > 0);
  for (const name of names) assert.match(name, /^extensions\.[a-z-]+$/u, name);
  for (const contribution of ["operations", "commands", "queries", "protocolOperations"]) {
    const manifest = { ...validManifestFixture, contributes: { ...validManifestFixture.contributes, [contribution]: [{ operation: "projects.delete", handler: "./x.js" }] } };
    await assert.rejects(
      extensionLaunchDescriptor({ manifest, packageRoot: "/nonexistent/extension", configDirectory: "/nonexistent/c", dataDirectory: "/nonexistent/d", cacheDirectory: "/nonexistent/k" }),
      (error) => JSON.stringify(error.issues ?? error.message).includes(`contributes.${contribution}`),
      contribution,
    );
  }
  // The fixed set is unchanged by an installed extension that declared contributions.
  const after = createExtensionOperationHandlers({ installer: installer(), authorityLabel: "This server" });
  assert.deepEqual([...Object.keys(after.queries), ...Object.keys(after.commands)], names);
});

// @covers extension-platform: Uploaded package labelling
test("package-file preview is binary, permission-bound, and visibly unverified", async () => {
  const handlers = createExtensionOperationHandlers({ installer: installer(), authorityLabel: "Remote Terminay" });
  await assert.rejects(handlers.commands["extensions.preview-package-file"](command("extensions.preview-package-file", { filename: "fixture.tgz" }, 0, [])), (error) => error.code === "forbidden");
  const request = command("extensions.preview-package-file", { filename: "fixture.tgz" }); request.body = Uint8Array.of(1, 2, 3);
  const result = await handlers.commands["extensions.preview-package-file"](request);
  assert.equal(result.result.source, "uploaded"); assert.equal(result.result.filename, "fixture.tgz"); assert.equal(result.result.official, false);
});

// @covers extension-platform: Transport-bound server permissions
test("extension operations enforce transport permissions and optimistic revisions", async () => {
  const events = []; const audits = []; const fixture = installer();
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server", onChanged: (event) => events.push(event), audit: (event) => audits.push(event) });
  await assert.rejects(handlers.queries["extensions.list"](query("extensions.list", {}, [])), (error) => error.code === "forbidden");
  await assert.rejects(handlers.commands["extensions.install"](command("extensions.install", { previewDigest: "digest", confirmation: true, expectedRevision: 2 }, 2)), (error) => error.code === "conflict");
  const result = await handlers.commands["extensions.install"](command("extensions.install", { previewDigest: "digest", confirmation: true, expectedRevision: 0 }, 0));
  assert.equal(result.revision, 1); assert.equal(result.result.authorityLabel, "This server");
  const replay = await handlers.commands["extensions.install"](command("extensions.install", { previewDigest: "digest", confirmation: true, expectedRevision: 0 }, 0));
  assert.deepEqual(replay, result); assert.deepEqual(events, [{ revision: 1 }]); assert.equal(audits.length, 1); assert.equal(audits[0].clientId, "client");
});

// @covers extension-platform: Merged catalogue and installed records
test("Settings receives one merged built-in override entry and reflects disablement and reversion", async () => {
  const extensionId = "com.terminay.builtin-agents";
  const manifest = { displayName: "Codex", id: extensionId };
  const bundled = { slotId: "built-in-v1", version: "1.0.0", receipt: { source: "built-in", manifest } };
  const override = { slotId: "npm-v2", version: "2.0.0", receipt: { source: "npmjs", manifest } };
  let snapshot = { schemaVersion: 1, revision: 3, extensions: { [extensionId]: { extensionId, packageName: "terminay-builtin-agents", enabled: true, state: "installed", activeSlotId: override.slotId, pendingSlotId: bundled.slotId, slots: { [bundled.slotId]: bundled, [override.slotId]: override } } } };
  const fixture = {
    snapshot: async () => snapshot,
    disable: async () => (snapshot = { ...snapshot, revision: 4, extensions: { [extensionId]: { ...snapshot.extensions[extensionId], enabled: false, state: "disabled" } } }),
    remove: async () => (snapshot = { ...snapshot, revision: 5, extensions: { [extensionId]: { ...snapshot.extensions[extensionId], activeSlotId: bundled.slotId, pendingSlotId: undefined } } }),
  };
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server" });
  const listed = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(listed.extensions.length, 1); assert.equal(listed.catalogue.some((item) => item.extensionId === extensionId), false);
  const entry = listed.extensions[0];
  assert.deepEqual({ builtIn: entry.builtIn, bundledVersion: entry.bundledVersion, override: entry.override, origin: entry.origin, activeVersion: entry.activeVersion, pendingVersion: entry.pendingVersion, enabled: entry.enabled, compatible: entry.compatible, runtimeState: entry.runtimeState }, { builtIn: true, bundledVersion: "1.0.0", override: true, origin: "npmjs", activeVersion: "2.0.0", pendingVersion: "1.0.0", enabled: true, compatible: true, runtimeState: "activation-required" });
  const fetched = await handlers.queries["extensions.get"](query("extensions.get", { extensionId }));
  assert.equal(fetched.extensionId, extensionId);
  await handlers.commands["extensions.disable"](command("extensions.disable", { extensionId, expectedRevision: 3 }, 3));
  let after = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(after.extensions[0].enabled, false); assert.equal(after.extensions[0].runtimeState, "stopped");
  await handlers.commands["extensions.remove"](command("extensions.remove", { extensionId, expectedRevision: 4 }, 4));
  after = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(after.extensions[0].activeVersion, "1.0.0"); assert.equal(after.extensions[0].origin, "built-in"); assert.equal(after.extensions[0].override, false);
});

// @covers extension-platform: Activation is required for successful installation
test("enabled records without a running host are pending, and a failed hot activation is explicit", async () => {
  const extensionId = "dev.example.reconciled";
  const manifest = { displayName: "Reconciled", id: extensionId };
  const slot = { slotId: "slot-v1", version: "1.0.0", receipt: { source: "built-in", manifest } };
  let snapshot = { schemaVersion: 1, revision: 2, extensions: { [extensionId]: { extensionId, packageName: "terminay-reconciled", enabled: true, state: "installed", activeSlotId: slot.slotId, slots: { [slot.slotId]: slot } } } };
  const fixture = {
    snapshot: async () => snapshot,
    enable: async () => snapshot,
    setFailureState: async (id, state, failureClass) => (snapshot = { ...snapshot, revision: snapshot.revision + 1, extensions: { ...snapshot.extensions, [id]: { ...snapshot.extensions[id], state, failureClass } } }),
  };
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server", hosts: { statuses: () => [] }, activate: async () => { throw new Error("activation refused"); } });
  const pending = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(pending.extensions[0].runtimeState, "activation-required");
  const result = await handlers.commands["extensions.enable"](command("extensions.enable", { extensionId, expectedRevision: 2 }, 2));
  assert.equal(result.result.extensions[0].runtimeState, "failed");
  assert.equal(result.result.extensions[0].failureMessage, "activation refused");
});

test("the restart action reaches the quarantine-clearing path and reports the resulting state", async () => {
  const extensionId = "dev.example.fixture";
  let snapshot = { schemaVersion: 1, revision: 2, extensions: { [extensionId]: { extensionId, packageName: "fixture-extension", state: "installed", enabled: true, slots: {} } } };
  const fixture = {
    snapshot: async () => snapshot,
    setFailureState: async (id, state, failureClass) => (snapshot = { ...snapshot, revision: snapshot.revision + 1, extensions: { ...snapshot.extensions, [id]: { ...snapshot.extensions[id], state, failureClass } } }),
  };
  // A quarantined host is not startable until quarantine is cleared, so the
  // restart action must go through the composition's restart rather than a
  // bare stop-then-activate.
  const calls = [];
  let quarantined = true;
  const handlers = createExtensionOperationHandlers({
    installer: fixture,
    authorityLabel: "This server",
    hosts: { statuses: () => [{ extensionId, state: quarantined ? "quarantined" : "running", consecutiveCrashes: quarantined ? 5 : 0 }] },
    restart: async (id) => { calls.push(id); quarantined = false; },
    activate: async () => { throw new Error("a quarantined host cannot be activated directly"); },
  });

  const pending = await handlers.queries["extensions.list"](query("extensions.list", {}));
  assert.equal(pending.extensions[0].runtimeState, "quarantined", "quarantine is reported rather than hidden");

  const result = await handlers.commands["extensions.restart"](command("extensions.restart", { extensionId, expectedRevision: 2 }, 2));
  assert.deepEqual(calls, [extensionId]);
  assert.equal(result.result.extensions[0].runtimeState, "running");
});

test("a mutation retried from another window of the same device is the same mutation", async () => {
  const fixture = installer();
  let confirms = 0;
  const confirm = fixture.confirm;
  fixture.confirm = async (...args) => { confirms += 1; return confirm(...args); };
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server" });
  const from = (clientId, deviceId) => {
    const request = command("extensions.install", { previewDigest: "digest", confirmation: true, expectedRevision: 0 }, 0);
    request.context = { ...request.context, clientId, ...(deviceId === undefined ? {} : { deviceId }) };
    return request;
  };
  // The window that asked reloads and retries under a new client identity.
  const first = await handlers.commands["extensions.install"](from("window:before-reload", "device-a"));
  const retried = await handlers.commands["extensions.install"](from("window:after-reload", "device-a"));
  assert.equal(confirms, 1);
  assert.deepEqual(retried, first);
  // The same key from another device is that device's own request.
  await assert.rejects(
    handlers.commands["extensions.install"](from("window:other", "device-b")),
    (error) => error.code === "conflict",
  );
  assert.equal(confirms, 1);
});

// @covers extension-platform: Session source state in Extensions
test("an enabled extension's session sources carry what the server is doing with them", async () => {
  const extensionId = "com.terminay.builtin-agents";
  const id = `${extensionId}/agents`;
  const manifest = { displayName: "Agents", id: extensionId, contributes: { agentSessionSources: [{ id, displayName: "Agents", harnesses: [{ id: "claude-code", displayName: "Claude Code" }, { id: "antigravity", displayName: "Antigravity" }] }] } };
  const slot = { slotId: "s", version: "1.0.0", receipt: { source: "built-in", manifest } };
  let enabled = true;
  let status = { state: "reconnecting", pending: [], failed: [] };
  const handlers = createExtensionOperationHandlers({
    installer: { snapshot: async () => ({ schemaVersion: 1, revision: 1, extensions: { [extensionId]: { extensionId, packageName: "p", enabled, state: "installed", activeSlotId: "s", slots: { s: slot } } } }) },
    authorityLabel: "This server",
    hosts: { statuses: () => [{ extensionId, state: "running" }] },
    sourceStatus: (sourceId) => (sourceId === id ? status : undefined),
  });
  const read = async () => (await handlers.queries["extensions.list"](query("extensions.list", {}))).extensions[0].agentSessionSources[0];
  assert.equal((await read()).status, "reconnecting");
  status = { state: "live", pending: ["antigravity"], failed: [] };
  assert.deepEqual([(await read()).status, (await read()).pending, (await read()).failed], ["live", ["antigravity"], []]);
  assert.deepEqual((await handlers.queries["extensions.get"](query("extensions.get", { extensionId }))).agentSessionSources[0].pending, ["antigravity"]);
  enabled = false;
  assert.equal((await read()).status, undefined);
  enabled = true; status = undefined;
  assert.equal((await read()).status, undefined);
});

// @covers extension-platform: Session source state in Extensions
test("a source changing state tells every client its extensions list changed", () => {
  let changed;
  let status = { state: "starting", pending: [], failed: [] };
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "server-a",
    serverVersion: "1.0.0",
    capabilities: [],
    ptyFactory: { spawn() { throw new Error("not used"); } },
    extensions: { installer: installer(), authorityLabel: "This server" },
    agentSessions: {
      supervisor: {
        sourceStatus: () => status,
        observeStatus(listener) { changed = listener; return () => undefined; },
        harnessSwitches: () => ({}),
        observeHarnessSwitches: () => () => undefined,
        dispose: async () => undefined,
      },
      bridge: { dispose() {} },
      scope: { dispose() {} },
    },
  });
  const events = [];
  composition.eventJournal.subscribe((event) => events.push([event.event, event.payload]));
  changed();
  assert.deepEqual(events, [["extensions.changed", {}]]);
});

// @covers extension-platform: An install review states what the package asks for
test("a preview with no audit result reports the audit as absent", async () => {
  const handlers = createExtensionOperationHandlers({ installer: installer(), authorityLabel: "This server" });
  const preview = await handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "fixture-extension" }, ["extensions:manage"]));
  assert.equal(preview.audit, null);
});

// @covers extension-platform: An install review states what the package asks for
test("a preview carries the declared dependencies", async () => {
  const fixture = installer();
  const base = await fixture.preview();
  fixture.preview = async () => ({ ...base, dependencies: ["left-pad@^1.3.0"] });
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server" });
  const preview = await handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "fixture-extension" }, ["extensions:manage"]));
  assert.deepEqual(preview.dependencies, ["left-pad@^1.3.0"]);
});

// @covers extension-platform: An install review states what the package asks for
test("preview dependencies are cleaned, bounded, and say what is left out", async () => {
  const fixture = installer();
  const base = await fixture.preview();
  const many = Array.from({ length: 600 }, (_, index) => `dep-${index}@1.0.0`);
  many[0] = `evil\u202e\n@${"9".repeat(400)}`;
  fixture.preview = async () => ({ ...base, dependencies: many, manifestMetadata: { id: "dev.example.fixture", extensionDependencies: [{ extensionId: "dev.example.base", apiRange: "^1", optional: true }] } });
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server" });
  const preview = await handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "fixture-extension" }, ["extensions:manage"]));
  assert.equal(preview.dependencies.length, 512);
  assert.equal(preview.dependencies[0], "dev.example.base@^1 (optional extension)");
  assert.equal(preview.dependencies[1].length, 256);
  assert.ok(preview.dependencies[1].startsWith("evil @999"));
  assert.equal(preview.dependencies[511], "and 90 more");
  assert.equal(preview.reviewFacts, true);
});

// @covers extension-platform: An install review states what the package asks for
test("a long dependency list still fits the frame header and counts the rest", async () => {
  const fixture = installer();
  const base = await fixture.preview();
  fixture.preview = async () => ({ ...base, dependencies: Array.from({ length: 512 }, (_, index) => `dep-${index}@${"1".repeat(200)}`) });
  const handlers = createExtensionOperationHandlers({ installer: fixture, authorityLabel: "This server" });
  const { dependencies } = await handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "fixture-extension" }, ["extensions:manage"]));
  assert.ok(Buffer.byteLength(JSON.stringify(dependencies)) <= 33 * 1024);
  assert.equal(dependencies.at(-1), `and ${512 - (dependencies.length - 1)} more`);
});

// @covers extension-platform: An install review states what the package asks for
test("declared dependencies cover runtime, optional, and peer declarations only", () => {
  assert.deepEqual(
    declaredDependencies({ dependencies: { a: "1", b: "2" }, optionalDependencies: { b: "3" }, peerDependencies: { a: "4", c: "5", e: "7" }, devDependencies: { d: "6" }, peerDependenciesMeta: { c: { optional: true } } }),
    ["a@1", "b@3 (optional)", "c@5 (optional peer)", "e@7 (peer)"],
  );
});
