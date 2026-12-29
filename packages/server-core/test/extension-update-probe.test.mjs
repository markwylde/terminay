import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  createDefaultExtensionManagement,
  createExtensionOperationHandlers,
  NpmRegistryClient,
} from "../dist/extensions/index.js";

const PACKAGE = "terminay-update-fixture";
const EXTENSION = "com.terminay.update-fixture";
const SOURCE = `${EXTENSION}/cli`;
const integrity = (version) => `sha512-${Buffer.alloc(64, Number(version[0])).toString("base64")}`;

const manifest = {
  manifestVersion: 1,
  id: EXTENSION,
  displayName: "Update fixture",
  api: "^3.0.0",
  engines: { terminay: ">=1", node: ">=22" },
  entrypoint: "dist/extension.js",
  permissions: ["agent-observation"],
  contributes: {
    agentSessionSources: [{ id: SOURCE, displayName: "Fixture", harnesses: [{ id: "fixture", displayName: "Fixture" }] }],
  },
};

const working = (version) => `
  export function activate(context) {
    context.agents.registerSessionSource("${SOURCE}", { start() {} });
    return { methods: { version: () => "${version}" } };
  }
`;
const broken = `export function activate() { throw new Error("broken on activate"); }`;
/** Never finishes activating. */
const hanging = `export function activate() { return new Promise(() => setInterval(() => {}, 1000)); }`;
/** Activates, then dies. */
const crashing = `
  export function activate(context) {
    context.agents.registerSessionSource("${SOURCE}", { start() {} });
    setTimeout(() => { throw new Error("crash after activate"); }, 20);
    return { methods: {} };
  }
`;

/** Stands in for public npmjs: resolves and materializes the given releases. */
function fakeRegistry(t, releases) {
  t.mock.method(NpmRegistryClient.prototype, "resolve", async (packageName, version) => ({
    packageName,
    version,
    integrity: integrity(version),
    manifestMetadata: manifest,
  }));
  t.mock.method(NpmRegistryClient.prototype, "materialize", async ({ version }, root) => {
    const files = {
      "package-lock.json": JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": {},
          [`node_modules/${PACKAGE}`]: {
            version,
            resolved: `https://registry.npmjs.org/${PACKAGE}/-/${PACKAGE}-${version}.tgz`,
            integrity: integrity(version),
          },
        },
      }),
      [`node_modules/${PACKAGE}/package.json`]: JSON.stringify({
        name: PACKAGE,
        version,
        type: "module",
        exports: { ".": "./dist/extension.js" },
        terminay: manifest,
      }),
      [`node_modules/${PACKAGE}/dist/extension.js`]: releases[version],
    };
    for (const [path, body] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), body);
    }
  });
}

/** A server with v1.0.0 installed and running, ready to be updated. */
async function running(t, releases) {
  fakeRegistry(t, releases);
  const dataRoot = await mkdtemp(join(tmpdir(), "terminay-update-probe-"));
  const transitions = [];
  const restarts = [];
  const management = createDefaultExtensionManagement({
    schedule: (restart) => restarts.push(restart),
    cancelSchedule: () => {},
    dataRoot,
    authorityLabel: "Test server",
    onHostDiagnostic: ({ transition }) => transitions.push(transition),
  });
  t.after(async () => {
    management.stopSupervision();
    await management.hosts.shutdown().catch(() => undefined);
    await rm(dataRoot, { recursive: true, force: true });
  });
  const { installer, hosts } = management;
  await management.initialize();
  await installer.confirm((await installer.preview(`${PACKAGE}@1.0.0`)).previewDigest);
  await management.activate(EXTENSION).catch((error) => {
    if (releases["1.0.0"] !== crashing) throw error;
  });
  const changes = [];
  const handlers = createExtensionOperationHandlers({ ...management, onChanged: (event) => changes.push(event) });

  const command = async (operation, rest) => {
    const { revision } = await installer.snapshot();
    const payload = { extensionId: EXTENSION, expectedRevision: revision, idempotencyKey: `${operation}:${revision}`, ...rest };
    return handlers.commands[operation]({
      envelope: { type: "command", commandId: "command", correlationId: "correlation", operation, payload },
      body: new Uint8Array(),
      context: { clientId: "client", permissions: ["extensions:manage"], signal: new AbortController().signal },
    });
  };

  return {
    management,
    restarts,
    transitions,
    async update(version) {
      const { previewDigest } = await installer.preview(`${PACKAGE}@${version}`);
      return command("extensions.update", { previewDigest, confirmation: true });
    },
    changes,
    disable: () => command("extensions.disable", {}),
    remove: () => command("extensions.remove", {}),
    rollback: () => command("extensions.rollback", {}),
    list: () => handlers.queries["extensions.list"]({
      context: { permissions: ["extensions:read"] },
    }),
    async observed() {
      const record = (await installer.snapshot()).extensions[EXTENSION];
      const host = hosts.statuses().find((status) => status.extensionId === EXTENSION);
      return {
        activeVersion: record.slots[record.activeSlotId].version,
        state: record.state,
        host: host?.state,
        runningVersion: host?.state === "running" ? await hosts.invoke(EXTENSION, { method: "version" }) : undefined,
        sources: hosts.sessionSourceContributions().map(({ contribution }) => contribution.id),
      };
    },
  };
}

// @covers extension-platform: Transactional installation pipeline
// @covers extension-platform: Installation failure, cleanup, and receipts
// @covers extension-platform: Materialization and activation failure leaves the prior state
test("an update that fails to activate leaves the old version active and running", { timeout: 60_000 }, async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": broken });
  const before = server.transitions.length;

  const failure = await server.update("2.0.0").then(() => undefined, (error) => error);

  assert.deepEqual(
    { rejected: failure?.code, ...(await server.observed()) },
    { rejected: "unavailable", activeVersion: "1.0.0", state: "installed", host: "running", runningVersion: "1.0.0", sources: [SOURCE] },
  );
  assert.equal(failure.message, "broken on activate");
  assert.ok(!server.transitions.slice(before).includes("stopped"), "the running version was never stopped");
  assert.equal(server.restarts.length, 0, "a failed probe schedules no restart");
  assert.ok(!server.transitions.slice(before).includes("restart-scheduled"), "nor records one");
});

// @covers extension-platform: Transactional installation pipeline
test("an update is started in a fresh host before the pointer moves to it", { timeout: 60_000 }, async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": working("2.0.0") });
  const before = server.transitions.length;

  await server.update("2.0.0");

  assert.deepEqual(await server.observed(), { activeVersion: "2.0.0", state: "installed", host: "running", runningVersion: "2.0.0", sources: [SOURCE] });
  assert.equal(server.transitions.slice(before).filter((transition) => transition === "spawned").length, 2, "the probe and the new version");
});

// @covers extension-platform: Disable, uninstall, and retention
test("uninstalling a disabled extension succeeds and publishes the updated list", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0") });
  const { installer, hosts } = server.management;

  await assert.rejects(server.remove(), /extension removal is blocked by enabled/u);
  assert.equal(hosts.statuses()[0].state, "running");
  assert.deepEqual(server.changes, []);

  const disabled = await server.disable();
  const stop = t.mock.method(hosts, "stop");

  const removed = await server.remove();

  assert.equal(removed.revision, disabled.revision + 1);
  assert.deepEqual(removed.result.extensions, []);
  assert.deepEqual((await installer.snapshot()).extensions, {});
  assert.deepEqual(stop.mock.calls.map(({ arguments: args }) => args), [[EXTENSION]]);
  assert.deepEqual(server.changes, [{ revision: disabled.revision }, { revision: removed.revision }]);
});

// @covers extension-platform: Disable, uninstall, and retention
test("uninstall stops a lingering host after committing the registry removal", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0") });
  const { installer, hosts } = server.management;
  const disabled = await installer.disable(EXTENSION);
  assert.equal(hosts.statuses()[0].state, "running");
  const realStop = hosts.stop.bind(hosts);
  const stop = t.mock.method(hosts, "stop", async (id) => {
    assert.equal((await installer.snapshot()).extensions[id], undefined);
    assert.deepEqual(server.changes, []);
    await realStop(id);
  });

  const removed = await server.remove();

  assert.equal(stop.mock.callCount(), 1);
  assert.equal(hosts.statuses()[0].state, "stopped");
  assert.deepEqual(hosts.sessionSourceContributions(), []);
  assert.equal(removed.revision, disabled.revision + 1);
  assert.deepEqual(removed.result.extensions, []);
  assert.deepEqual(server.changes, [{ revision: removed.revision }]);
});

// @covers extension-platform: Disable, uninstall, and retention
test("a host stop error leaves uninstall committed", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0") });
  const { installer, hosts } = server.management;
  const disabled = await installer.disable(EXTENSION);
  t.mock.method(hosts, "stop", async () => { throw new Error("host stop failed"); });

  await assert.rejects(server.remove(), /host stop failed/u);

  const committed = await installer.snapshot();
  assert.equal(committed.revision, disabled.revision + 1);
  assert.deepEqual(committed.extensions, {});
  assert.deepEqual((await server.list()).extensions, []);
  assert.deepEqual(server.changes, []);
});

async function assertDisabledSlotChange(server, mutate, version) {
  const { installer, hosts } = server.management;
  const failed = await installer.setFailureState(EXTENSION, "failed", "prior activation error");

  const { result, revision } = await mutate();

  const [extension] = result.extensions;
  assert.equal(extension.activeVersion, version);
  assert.equal(extension.enabled, false);
  assert.equal(extension.runtimeState, "stopped");
  assert.equal(extension.failureMessage, undefined);
  assert.equal(revision, failed.revision + 1);
  assert.deepEqual(server.changes.at(-1), { revision });
  assert.deepEqual(await server.list(), result);
  assert.deepEqual(hosts.sessionSourceContributions(), []);
}

// @covers extension-platform: Side-by-side updates
test("updating a disabled extension selects the new slot and leaves it stopped", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": working("2.0.0") });
  await server.disable();

  await assertDisabledSlotChange(server, () => server.update("2.0.0"), "2.0.0");
});

// @covers extension-platform: Rollback slots
test("rolling back a disabled extension selects the retained slot and leaves it stopped", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": working("2.0.0") });
  await server.update("2.0.0");
  await server.disable();

  await assertDisabledSlotChange(server, server.rollback, "1.0.0");
});

// @covers extension-platform: Transactional installation pipeline
test("a failing update probe leaves a disabled extension on its current slot", async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": broken });
  const disabled = await server.disable();

  await assert.rejects(server.update("2.0.0"), { code: "unavailable", message: "broken on activate" });

  assert.deepEqual(await server.list(), disabled.result);
  assert.deepEqual(server.changes, [{ revision: disabled.revision }]);
});

/** Restarts the crashing running version by hand until it is quarantined. */
async function quarantine(server) {
  const { hosts } = server.management;
  while (hosts.statuses()[0].state !== "quarantined") {
    if (hosts.statuses()[0].state !== "failed") {
      await sleep(10);
      continue;
    }
    await hosts.stop(EXTENSION);
    // A child that dies before it is published fails the activation itself.
    await server.management.activate(EXTENSION).catch(() => {});
  }
}

const healthy = { activeVersion: "2.0.0", state: "installed", host: "running", runningVersion: "2.0.0", sources: [SOURCE] };

// @covers extension-platform: Transactional installation pipeline
test("updating a quarantined extension to a working version runs it", { timeout: 60_000 }, async (t) => {
  const server = await running(t, { "1.0.0": crashing, "2.0.0": working("2.0.0") });
  await quarantine(server);

  await server.update("2.0.0");

  assert.deepEqual(await server.observed(), healthy);
});

// @covers extension-platform: Transactional installation pipeline
test("rolling back a quarantined extension runs the retained version", { timeout: 60_000 }, async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": crashing });
  await server.update("2.0.0");
  await quarantine(server);

  await server.rollback();

  assert.deepEqual(await server.observed(), { ...healthy, activeVersion: "1.0.0", runningVersion: "1.0.0" });
});

test("shutdown stops a probe in flight", { timeout: 60_000 }, async (t) => {
  const server = await running(t, { "1.0.0": working("1.0.0"), "2.0.0": hanging });
  const spawned = server.transitions.filter((transition) => transition === "spawned").length;
  const update = server.update("2.0.0").then(() => "resolved", () => "rejected");
  while (server.transitions.filter((transition) => transition === "spawned").length === spawned)
    await new Promise((resolve) => setImmediate(resolve));

  await server.management.hosts.shutdown();

  assert.equal(await update, "rejected");
});
