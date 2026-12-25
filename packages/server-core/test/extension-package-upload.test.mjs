import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDefaultExtensionManagement, ExtensionInstaller, inspectNpmPackArchive, NpmRegistryClient } from "../dist/extensions/index.js";

const pacote = createRequire(import.meta.url)("pacote");
const manifest = { manifestVersion: 1, id: "dev.example.uploaded", displayName: "Uploaded fixture", api: "^3.0.0", engines: { terminay: ">=1", node: ">=22" }, entrypoint: "dist/extension.js", permissions: ["agent-observation"], contributes: { agentSessionSources: [{ id: "dev.example.uploaded/cli", displayName: "Uploaded", harnesses: [{ id: "fixture", displayName: "Fixture" }] }] } };

async function packedFixture() {
  const root = await mkdtemp(join(tmpdir(), "terminay-uploaded-extension-")); const source = join(root, "source"); const packs = join(root, "packs");
  await mkdir(join(source, "dist"), { recursive: true }); await mkdir(packs);
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "terminay-unpublished-fixture", version: "1.2.3", type: "module", exports: { ".": "./dist/extension.js" }, terminay: manifest }));
  await writeFile(join(source, "dist", "extension.js"), "export function activate(context) { context.agents.registerSessionSource('dev.example.uploaded/cli', { start() {} }); }\n");
  await pacote.tarball.file(source, join(packs, "terminay-unpublished-fixture-1.2.3.tgz"), { Arborist: createRequire(import.meta.url)("@npmcli/arborist"), ignoreScripts: true, cache: join(root, "cache") });
  return { root, bytes: await readFile(join(packs, "terminay-unpublished-fixture-1.2.3.tgz")), cleanup: () => rm(root, { recursive: true, force: true }) };
}

// @covers extension-platform: Install from an uploaded package file
test("an npm pack archive previews as uploaded/unverified and installs through the ordinary immutable slot", async () => {
  const fixture = await packedFixture(); const dataRoot = join(fixture.root, "data"); const management = createDefaultExtensionManagement({ dataRoot, authorityLabel: "Test server" }); const installer = management.installer;
  try {
    await installer.initialize(); const inspected = await inspectNpmPackArchive(fixture.bytes); assert.equal(inspected.packageJson.name, "terminay-unpublished-fixture");
    const preview = await installer.previewArchive("terminay-unpublished-fixture-1.2.3.tgz", fixture.bytes);
    assert.equal(preview.source, "uploaded"); assert.equal(preview.official, false); assert.equal(preview.provenance, "unverified"); assert.match(preview.integrity, /^sha512-/u);
    const state = await installer.confirm(preview.previewDigest); const installed = state.extensions[manifest.id]; assert.equal(installed.packageName, "terminay-unpublished-fixture"); assert.equal(installed.slots[installed.activeSlotId].receipt.integrity, preview.integrity);
    await management.activate(manifest.id); assert.deepEqual(management.hosts.sessionSourceContributions().map(({ contribution }) => contribution.id), ["dev.example.uploaded/cli"]);
    await management.hosts.shutdown(); await management.activateEnabled(); assert.deepEqual(management.hosts.sessionSourceContributions().map(({ contribution }) => contribution.id), ["dev.example.uploaded/cli"]);
  } finally { await management.hosts.shutdown(); await fixture.cleanup(); }
});

// @covers extension-platform: Archive inspection fails closed
test("uploaded package inspection rejects invalid names and malformed or oversized bytes before preview", async () => {
  const fixture = await packedFixture(); const dataRoot = join(fixture.root, "data"); const npm = new NpmRegistryClient({ workRoot: join(dataRoot, "npm") }); const installer = new ExtensionInstaller({ dataRoot, registryClient: npm, materializer: npm });
  try {
    await installer.initialize(); await assert.rejects(installer.previewArchive("fixture.zip", fixture.bytes), /\.tgz/u);
    await assert.rejects(inspectNpmPackArchive(Buffer.from("not gzip")), /gzip/u);
    await assert.rejects(inspectNpmPackArchive(Buffer.alloc(12 * 1024 * 1024 + 1)), /12 MiB/u);
  } finally { await fixture.cleanup(); }
});

// @covers extension-platform: An install review states what the package asks for
test("an uploaded archive and a registry package both carry their declared dependencies", async () => {
  const root = await mkdtemp(join(tmpdir(), "terminay-review-dependencies-")); const source = join(root, "source");
  const packageJson = { name: "terminay-review-fixture", version: "1.0.0", dependencies: { "left-pad": "^1.3.0" }, terminay: manifest };
  try {
    await mkdir(source); await writeFile(join(source, "package.json"), JSON.stringify(packageJson));
    const file = join(root, "fixture.tgz");
    await pacote.tarball.file(source, file, { Arborist: createRequire(import.meta.url)("@npmcli/arborist"), ignoreScripts: true, cache: join(root, "cache") });
    const uploader = new ExtensionInstaller({ dataRoot: join(root, "data"), registryClient: new NpmRegistryClient({ workRoot: join(root, "npm") }), materializer: {} });
    await uploader.initialize();
    assert.deepEqual((await uploader.previewArchive("fixture.tgz", await readFile(file))).dependencies, ["left-pad@^1.3.0"]);
    const registry = new NpmRegistryClient({ workRoot: join(root, "registry"), installerVersion: "test", runner: async () => ({ ok: true, manifest: { ...packageJson, dist: { integrity: "sha512-x" } } }) });
    assert.deepEqual((await registry.resolve("terminay-review-fixture", "1.0.0")).dependencies, ["left-pad@^1.3.0"]);
  } finally { await rm(root, { recursive: true, force: true }); }
});
