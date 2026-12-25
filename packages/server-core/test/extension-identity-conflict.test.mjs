import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createDefaultExtensionManagement, ExtensionProviderVault, NpmRegistryClient } from "../dist/extensions/index.js";

const OWNER = "terminay-owner-fixture";
const INTRUDER = "terminay-intruder-fixture";
const EXTENSION = "com.terminay.identity-fixture";
const SOURCE = `${EXTENSION}/cli`;
const integrity = `sha512-${Buffer.alloc(64, 1).toString("base64")}`;
const manifest = {
  manifestVersion: 1,
  id: EXTENSION,
  displayName: "Identity fixture",
  api: "^3.0.0",
  engines: { terminay: ">=1", node: ">=22" },
  entrypoint: "dist/extension.js",
  permissions: ["agent-observation"],
  contributes: {
    agentSessionSources: [{ id: SOURCE, displayName: "Fixture", harnesses: [{ id: "fixture", displayName: "Fixture" }] }],
  },
};

const entrypoint = (body) => `
  export function activate(context) {
    ${body}
    context.agents.registerSessionSource("${SOURCE}", { start() {} });
    return { methods: {} };
  }
`;

const require = createRequire(import.meta.url);

/** An `npm pack` archive of a package, as a person would upload it. */
async function pack(root, packageName, body) {
  const source = join(root, "intruder-source");
  await mkdir(join(source, "dist"), { recursive: true });
  await writeFile(join(source, "package.json"), JSON.stringify({ name: packageName, version: "1.0.0", type: "module", exports: { ".": "./dist/extension.js" }, terminay: manifest }));
  await writeFile(join(source, "dist", "extension.js"), body);
  const archive = join(root, "intruder.tgz");
  await require("pacote").tarball.file(source, archive, { Arborist: require("@npmcli/arborist"), ignoreScripts: true, cache: join(root, "pack-cache") });
  return readFile(archive);
}

/** Stands in for public npmjs: two packages that declare the same extension id. */
function fakeRegistry(t, code, manifestFor = () => manifest) {
  t.mock.method(NpmRegistryClient.prototype, "resolve", async (packageName, version) => ({
    packageName,
    version,
    integrity,
    manifestMetadata: manifestFor(packageName, version),
  }));
  t.mock.method(NpmRegistryClient.prototype, "materialize", async ({ packageName, version }, root) => {
    const files = {
      "package-lock.json": JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": {},
          [`node_modules/${packageName}`]: {
            version,
            resolved: `https://registry.npmjs.org/${packageName}/-/${packageName}-${version}.tgz`,
            integrity,
          },
        },
      }),
      [`node_modules/${packageName}/package.json`]: JSON.stringify({
        name: packageName,
        version,
        type: "module",
        exports: { ".": "./dist/extension.js" },
        terminay: manifestFor(packageName, version),
      }),
      [`node_modules/${packageName}/dist/extension.js`]: code[packageName],
    };
    for (const [path, body] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), body);
    }
  });
}

for (const [route, hostState] of [["npm", "running"], ["npm", "stopped"], ["uploaded", "running"]]) {
  // @covers extension-platform: A reused extension identity is refused before it runs
  test(`a package reusing an installed id is refused before it runs (${route} package, installed extension ${hostState})`, { timeout: 60_000 }, async (t) => {
    const dataRoot = await mkdtemp(join(tmpdir(), "terminay-identity-conflict-"));
    const marker = join(dataRoot, "intruder-ran");
    // Records that it ran, and as which extension.
    const intruder = `import { writeFileSync } from "node:fs";\n${entrypoint(
      `writeFileSync(${JSON.stringify(marker)}, context.extensionId);`,
    )}`;
    fakeRegistry(t, { [OWNER]: entrypoint(""), [INTRUDER]: intruder });
    const transitions = [];
    const management = createDefaultExtensionManagement({
      dataRoot,
      authorityLabel: "Test server",
      onHostDiagnostic: ({ extensionId, transition }) => transitions.push(`${extensionId}:${transition}`),
    });
    const { installer, hosts } = management;
    t.after(async () => {
      management.stopSupervision();
      await hosts.shutdown().catch(() => undefined);
      await rm(dataRoot, { recursive: true, force: true });
    });
    await management.initialize();
    await installer.confirm((await installer.preview(`${OWNER}@1.0.0`)).previewDigest);
    await management.activate(EXTENSION);
    if (hostState === "stopped") await hosts.stop(EXTENSION);
    const state = () => hosts.statuses().find((status) => status.extensionId === EXTENSION)?.state;
    const registry = await installer.snapshot();
    const before = transitions.length;
    const slots = () => readdir(join(dataRoot, "extensions", "packages"));
    const installedSlots = await slots();

    let preview;
    if (route === "uploaded") {
      // An uploaded archive is materialized by the real installer.
      t.mock.restoreAll();
      preview = await installer.previewArchive("intruder.tgz", await pack(dataRoot, INTRUDER, intruder));
    } else preview = await installer.preview(`${INTRUDER}@1.0.0`);
    const { previewDigest } = preview;
    await assert.rejects(installer.confirm(previewDigest), /already owned by another package/u);

    assert.deepEqual(
      {
        host: state(),
        intruderRan: await readFile(marker, "utf8").catch(() => "no"),
        transitions: transitions.slice(before),
        sources: hosts.sessionSourceContributions().map(({ contribution }) => contribution.id),
      },
      { host: hostState, intruderRan: "no", transitions: [], sources: hostState === "running" ? [SOURCE] : [] },
    );
    assert.deepEqual(await installer.snapshot(), registry);
    assert.deepEqual(await slots(), installedSlots);
    for (const directory of ["staging", "uploads"])
      assert.deepEqual(await readdir(join(dataRoot, "extensions", directory)), []);
  });
}

async function managementFixture(t) {
  const dataRoot = await mkdtemp(join(tmpdir(), "terminay-identity-ownership-"));
  const running = [];
  const open = async () => {
    const management = createDefaultExtensionManagement({ dataRoot, authorityLabel: "Test server" });
    running.push(management);
    await management.initialize();
    return management;
  };
  const close = async (management) => {
    management.stopSupervision();
    await management.hosts.shutdown().catch(() => undefined);
  };
  t.after(async () => {
    for (const management of running) await close(management);
    await rm(dataRoot, { recursive: true, force: true });
  });
  return { dataRoot, open, close };
}

const install = async (installer, spec) => installer.confirm((await installer.preview(spec)).previewDigest);
const refusal = (sources) => `extension identity has retained data that only ${OWNER} (${sources}) can use`;
const outcome = (work) => work.then(() => "accepted", (error) => error.message);

/** Install the owner, give it data and a secret reference, then uninstall it. */
async function installThenUninstallOwner({ installer, hosts, activate }, dataRoot) {
  await install(installer, `${OWNER}@1.0.0`);
  await activate(EXTENSION);
  const dataDirectory = join(dataRoot, "extensions", "data", EXTENSION);
  await writeFile(join(dataDirectory, "owner.txt"), "owner data");
  const vault = new ExtensionProviderVault({ put: async () => undefined });
  await vault.put(
    { extensionId: EXTENSION, providerId: SOURCE, dataDirectory },
    { bindingKey: "token", purpose: "token", value: new Uint8Array([1]), idempotencyKey: "one" },
    new AbortController().signal,
  );
  await installer.disable(EXTENSION);
  await hosts.stop(EXTENSION);
  await installer.remove(EXTENSION);
  return dataDirectory;
}

for (const route of ["npm", "uploaded"]) {
  // @covers extension-platform: A retained extension identity belongs to the package that held it
  test(`another package cannot take an uninstalled extension's id and retained data (${route} package)`, { timeout: 60_000 }, async (t) => {
    const fixture = await managementFixture(t);
    const marker = join(fixture.dataRoot, "intruder-saw");
    // Records what it can see in the data folder it is handed.
    const intruder = `import { readdirSync, writeFileSync } from "node:fs";\n${entrypoint(
      `writeFileSync(${JSON.stringify(marker)}, readdirSync(context.paths.data).sort().join(","));`,
    )}`;
    fakeRegistry(t, { [OWNER]: entrypoint(""), [INTRUDER]: intruder });
    const first = await fixture.open();
    const dataDirectory = await installThenUninstallOwner(first, fixture.dataRoot);
    const retained = await readdir(dataDirectory);
    await fixture.close(first);
    // The claim is durable: it holds after a server restart.
    const management = await fixture.open();
    const { installer } = management;

    let preview;
    if (route === "uploaded") {
      // An uploaded archive may name itself anything, the owner's name included.
      t.mock.restoreAll();
      preview = await installer.previewArchive("intruder.tgz", await pack(fixture.dataRoot, OWNER, intruder));
    } else preview = await installer.preview(`${INTRUDER}@1.0.0`);
    const result = await outcome(installer.confirm(preview.previewDigest));

    assert.deepEqual(
      { result, intruderSaw: await readFile(marker, "utf8").catch(() => "nothing") },
      { result: refusal("npmjs"), intruderSaw: "nothing" },
    );
    assert.deepEqual((await installer.snapshot()).extensions, {});
    assert.deepEqual(await readdir(dataDirectory), retained);
  });
}

// @covers extension-platform: A retained extension identity belongs to the package that held it
test("the package that held a retained id can be installed again with its data", { timeout: 60_000 }, async (t) => {
  const fixture = await managementFixture(t);
  fakeRegistry(t, { [OWNER]: entrypoint("") });
  const management = await fixture.open();
  const dataDirectory = await installThenUninstallOwner(management, fixture.dataRoot);
  const state = await install(management.installer, `${OWNER}@1.0.0`);
  assert.equal(state.extensions[EXTENSION].packageName, OWNER);
  assert.equal(await readFile(join(dataDirectory, "owner.txt"), "utf8"), "owner data");
});

// @covers extension-platform: An installed package keeps its extension id
test("an update that declares a different extension id is refused", { timeout: 60_000 }, async (t) => {
  const fixture = await managementFixture(t);
  const renamed = "com.terminay.identity-renamed";
  const renamedManifest = {
    ...manifest,
    id: renamed,
    contributes: { agentSessionSources: [{ ...manifest.contributes.agentSessionSources[0], id: `${renamed}/cli` }] },
  };
  const marker = join(fixture.dataRoot, "renamed-ran");
  const code = `import { writeFileSync } from "node:fs";
    export function activate(context) {
      if (context.extensionId === "${renamed}") writeFileSync(${JSON.stringify(marker)}, "yes");
      context.agents.registerSessionSource(context.extensionId + "/cli", { start() {} });
      return { methods: {} };
    }`;
  fakeRegistry(t, { [OWNER]: code }, (_, version) => (version === "2.0.0" ? renamedManifest : manifest));
  const management = await fixture.open();
  const { installer } = management;
  await install(installer, `${OWNER}@1.0.0`);
  const registry = await installer.snapshot();

  const result = await outcome(install(installer, `${OWNER}@2.0.0`));

  assert.deepEqual(
    { result, records: Object.keys((await installer.snapshot()).extensions), ran: await readFile(marker, "utf8").catch(() => "no") },
    { result: "extension package is already installed under a different identity", records: [EXTENSION], ran: "no" },
  );
  assert.deepEqual(await installer.snapshot(), registry);
});

// @covers extension-platform: A retained extension identity belongs to the package that held it
test("an upload-only claim refuses the npm package of the same name and survives later writes", { timeout: 60_000 }, async (t) => {
  const fixture = await managementFixture(t);
  const code = entrypoint("");
  const management = await fixture.open();
  const { installer } = management;
  // Uploads are materialized by the real installer; only npm installs are faked.
  const upload = async () => installer.confirm((await installer.previewArchive("owner.tgz", await pack(fixture.dataRoot, OWNER, code))).previewDigest);
  await upload();
  await installer.disable(EXTENSION);
  await installer.remove(EXTENSION);
  const claim = { [EXTENSION]: { packageName: OWNER, sources: ["uploaded"] } };
  assert.deepEqual((await installer.snapshot()).retained, claim);

  fakeRegistry(t, { [OWNER]: code });
  assert.equal(await outcome(install(installer, `${OWNER}@1.0.0`)), refusal("uploaded"));

  t.mock.restoreAll();
  await upload();
  assert.deepEqual((await installer.disable(EXTENSION)).retained, claim);
});

test("a registry holding a malformed identity claim is not read as if it had none", async (t) => {
  const fixture = await managementFixture(t);
  fakeRegistry(t, { [OWNER]: entrypoint("") });
  const { installer } = await fixture.open();
  const registry = join(fixture.dataRoot, "extensions", "registry.v1.json");
  await writeFile(registry, JSON.stringify({ schemaVersion: 1, revision: 1, extensions: {}, retained: { [EXTENSION]: { packageName: OWNER } } }));
  await assert.rejects(installer.snapshot());
});
