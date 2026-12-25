import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { createDefaultExtensionManagement, NpmRegistryClient } from "../dist/extensions/index.js";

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
function fakeRegistry(t, code) {
  t.mock.method(NpmRegistryClient.prototype, "resolve", async (packageName, version) => ({
    packageName,
    version,
    integrity,
    manifestMetadata: manifest,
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
        terminay: manifest,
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
