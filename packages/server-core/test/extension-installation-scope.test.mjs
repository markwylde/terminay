import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createExtensionOperationHandlers, ExtensionInstaller } from "../dist/extensions/index.js";

/**
 * Extensions belong to a server: each server's manager installs into its own
 * data root, and managing one server's extensions never touches another's.
 */

const INTEGRITY = `sha512-${Buffer.alloc(64, 7).toString("base64")}`;
const manifest = {
  manifestVersion: 1, id: "dev.example.scoped", displayName: "Scoped", api: "^3.0.0",
  engines: { terminay: ">=1", node: ">=22" }, entrypoint: "dist/extension.js", permissions: ["agent-observation"],
  contributes: { agentSessionSources: [{ id: "dev.example.scoped/agents", displayName: "Scoped", harnesses: [{ id: "scoped", displayName: "Scoped" }] }] },
};
const packageJson = (version) => ({ name: "scoped-extension", version, type: "module", exports: { ".": "./dist/extension.js" }, terminay: manifest });

class FixtureNpm {
  installerVersion = "arborist@10.0.4 pacote@22.0.1";
  async resolve(packageName, selector) {
    const version = selector === "latest" ? "1.0.0" : selector;
    return { packageName, version, integrity: INTEGRITY, tarballUrl: `https://registry.npmjs.org/${packageName}/-/${packageName}-${version}.tgz`, provenance: "unavailable", manifestMetadata: manifest };
  }
  async materialize(value, root) {
    const directory = join(root, "node_modules", "scoped-extension");
    await mkdir(join(directory, "dist"), { recursive: true });
    await writeFile(join(directory, "package.json"), JSON.stringify(packageJson(value.version)));
    await writeFile(join(directory, "dist", "extension.js"), "export default { activate() {} };\n");
    await writeFile(join(root, "package-lock.json"), JSON.stringify({
      name: "terminay-extension-stage", lockfileVersion: 3,
      packages: { "": {}, "node_modules/scoped-extension": { version: value.version, resolved: value.tarballUrl, integrity: value.integrity } },
    }));
  }
}

async function server(label) {
  const dataRoot = await mkdtemp(join(tmpdir(), `terminay-extension-scope-${label}-`));
  const npm = new FixtureNpm();
  const installer = new ExtensionInstaller({ dataRoot, registryClient: npm, materializer: npm });
  await installer.initialize();
  const handlers = createExtensionOperationHandlers({ installer, authorityLabel: label });
  return { label, dataRoot, installer, handlers };
}

const context = (permissions, expectedRevision) => ({ connectionId: "conn", clientId: "client", authScope: "write", permissions, claims: {}, signal: new AbortController().signal, ...(expectedRevision === undefined ? {} : { expectedRevision }) });
const query = (operation, payload) => ({ envelope: { type: "query", queryId: "q", operation, payload }, body: new Uint8Array(), context: context(["extensions:read", "extensions:manage"]) });
const command = (operation, payload, revision) => ({
  envelope: { type: "command", commandId: "c", correlationId: "c", operation, payload: { idempotencyKey: `${operation}-key`, deadlineAt: Date.now() + 60_000, ...payload }, expectedRevision: revision },
  body: new Uint8Array(),
  context: context(["extensions:manage"], revision),
});

async function filesUnder(directory) {
  return (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

// @covers extension-platform: Server-wide installation scope
test("managing one server's extensions installs into that server's data root and leaves another's alone", async () => {
  const local = await server("Local");
  const remote = await server("build-box");
  try {
    const before = await filesUnder(local.dataRoot);

    // The manager is pointed at the remote server: preview and install go there.
    const preview = await remote.handlers.queries["extensions.preview-install"](query("extensions.preview-install", { spec: "scoped-extension" }));
    const listedBefore = await remote.handlers.queries["extensions.list"](query("extensions.list", {}));
    const installed = await remote.handlers.commands["extensions.install"](
      command("extensions.install", { previewDigest: preview.previewDigest, expectedRevision: listedBefore.revision, confirmation: true }, listedBefore.revision),
    );
    assert.equal(installed.result.authorityLabel, "build-box");
    assert.ok(installed.result.extensions.some((entry) => entry.extensionId === "dev.example.scoped"));

    // It lives under the remote server's data root.
    const descriptor = await remote.installer.launchDescriptor("dev.example.scoped");
    assert.ok(descriptor.packageRoot.startsWith(join(remote.dataRoot, "extensions")), descriptor.packageRoot);
    assert.ok((await filesUnder(remote.dataRoot)).some((file) => file.endsWith(join("scoped-extension", "dist", "extension.js"))));

    // The local server's manager and data root are unchanged.
    const localList = await local.handlers.queries["extensions.list"](query("extensions.list", {}));
    assert.equal(localList.authorityLabel, "Local");
    assert.equal(localList.extensions.some((entry) => entry.extensionId === "dev.example.scoped"), false);
    assert.deepEqual(await filesUnder(local.dataRoot), before);
    await assert.rejects(local.installer.launchDescriptor("dev.example.scoped"));
  } finally {
    await rm(local.dataRoot, { recursive: true, force: true });
    await rm(remote.dataRoot, { recursive: true, force: true });
  }
});
