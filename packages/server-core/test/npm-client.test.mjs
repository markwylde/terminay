import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { link, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import test from "node:test";
import { installerLibraryOptions, NpmRegistryClient, NpmRegistryUnavailableError } from "../dist/extensions/index.js";

const integrity = `sha512-${Buffer.alloc(64, 3).toString("base64")}`;
const resolution = { packageName: "safe-extension", version: "1.0.0", integrity, tarballUrl: "https://registry.npmjs.org/safe-extension/-/safe-extension-1.0.0.tgz" };
const safeLock = JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/safe-extension": { version: "1.0.0", integrity, resolved: resolution.tarballUrl } } });
const worker = new URL("../dist/extensions/installerWorker.js", import.meta.url).pathname;

async function withRoot(run) {
  const root = await mkdtemp(join(tmpdir(), "terminay-npm-client-"));
  try { return await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("npm materialization validates the generated lock before any package is installed", () => withRoot(async (root) => {
  const calls = [];
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", runner: async (request) => {
    calls.push(request.op);
    await writeFile(join(request.root, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: { "": {}, "node_modules/safe-extension": { version: "1.0.0", integrity, resolved: resolution.tarballUrl }, "node_modules/hostile": { version: "1.0.0", integrity, resolved: "git+https://evil.test/repo.git" } } }));
    return { ok: true };
  } });
  await assert.rejects(client.materialize(resolution, join(root, "stage")), /public npmjs/u);
  assert.deepEqual(calls, ["lock"]);
}));

// @covers extension-platform: Install from npm
test("a safe closure locks the exact version, then installs that lock unchanged", () => withRoot(async (root) => {
  const requests = []; const environments = [];
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", runner: async (request, options) => {
    requests.push(request); environments.push(options.env);
    if (request.op === "lock") await writeFile(join(request.root, "package-lock.json"), safeLock);
    return { ok: true };
  } });
  await client.materialize(resolution, join(root, "stage"));
  assert.deepEqual(requests.map(({ op }) => op), ["lock", "install"]);
  assert.equal(requests[0].spec, "safe-extension@1.0.0"); assert.equal(requests[0].uploaded, false);
  assert.ok(environments.every((env) => env.ELECTRON_RUN_AS_NODE === "1" && env.TERMINAY_INSTALLER_WORKER === "1"));
}));

test("an install that rewrites the validated lock is rejected", () => withRoot(async (root) => {
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", runner: async (request) => {
    await writeFile(join(request.root, "package-lock.json"), request.op === "lock" ? safeLock : `${safeLock}\n`);
    return { ok: true };
  } });
  await assert.rejects(client.materialize(resolution, join(root, "stage")), /changed the validated lockfile/u);
}));

test("registry network failures expose a typed actionable preview state", () => withRoot(async (root) => {
  const client = new NpmRegistryClient({ workRoot: root, installerVersion: "test", runner: async () => ({ ok: false, code: "ENOTFOUND" }) });
  await assert.rejects(client.resolve("safe-extension", "latest"), (error) => error instanceof NpmRegistryUnavailableError && error.code === "registry_unavailable" && error.retryable === true && /retry/u.test(error.action));
}));

test("the libraries receive one fixed public-registry, scriptless option set", () => {
  const options = installerLibraryOptions("/cache", false);
  assert.deepEqual(Object.keys(options).sort(), ["allowDirectory", "allowFile", "allowGit", "allowRemote", "audit", "binLinks", "cache", "fund", "ignoreScripts", "omit", "registry", "userAgent", "workspacesEnabled"]);
  assert.equal(options.registry, "https://registry.npmjs.org/"); assert.equal(options.ignoreScripts, true); assert.equal(options.binLinks, false); assert.deepEqual(options.omit, ["dev"]);
  assert.equal(options.allowGit, "none"); assert.equal(options.allowRemote, "none"); assert.equal(options.allowDirectory, "none"); assert.equal(options.allowFile, "none");
  assert.equal(installerLibraryOptions("/cache", true).allowFile, "root");
  assert.ok(Object.isFrozen(options));
});

// @covers extension-platform: Self-contained sterile npm installer
test("the worker sees none of the server's npm configuration, proxies, or credentials", () => withRoot(async (root) => {
  const echo = join(root, "echo.mjs");
  await writeFile(echo, "process.stdout.write(JSON.stringify({ ok: true, manifest: { name: 'safe-extension', version: '1.0.0', dist: { integrity: 'sha512-x' }, terminay: { env: process.env } } }));\n");
  await writeFile(join(root, ".npmrc"), "registry=http://127.0.0.1:9/\n//127.0.0.1:9/:_authToken=secret\n");
  const saved = { ...process.env };
  Object.assign(process.env, { npm_config_registry: "http://127.0.0.1:9/", npm_config_userconfig: join(root, ".npmrc"), HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9", NODE_OPTIONS: "--require=/nonexistent", NPM_TOKEN: "secret" });
  try {
    const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: echo });
    const { manifestMetadata } = await client.resolve("safe-extension", "1.0.0");
    const env = Object.fromEntries(Object.entries(manifestMetadata.env).filter(([key]) => !key.startsWith("__CF") && key !== "PWD" && key !== "SHLVL" && key !== "_"));
    assert.deepEqual(Object.keys(env).sort(), ["ELECTRON_RUN_AS_NODE", "HOME", "NODE_ENV", "TERMINAY_INSTALLER_WORKER", "TMPDIR"]);
    assert.ok(env.HOME.startsWith(join(root, "work")));
  } finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
}));

test("a hung worker is killed at the deadline", () => withRoot(async (root) => {
  const hang = join(root, "hang.mjs"); await writeFile(hang, "setInterval(() => {}, 1000);\n");
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: hang, workerDeadlineMs: 300 });
  const started = Date.now();
  await assert.rejects(client.resolve("safe-extension", "latest"), /extension installer failed \(ETIMEDOUT_WORKER\)/u);
  assert.ok(Date.now() - started < 5_000);
}));

async function uploadedFixture(root, dependencies, extra = {}) {
  const source = join(root, "source"); await mkdir(source, { recursive: true });
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "uploaded-fixture", version: "1.0.0", dependencies, ...extra.packageJson }));
  for (const [name, text] of Object.entries(extra.files ?? {})) await writeFile(join(source, name), text);
  const archivePath = join(root, "uploaded-fixture-1.0.0.tgz");
  const load = createRequire(import.meta.url);
  await load("pacote").tarball.file(source, archivePath, { Arborist: load("@npmcli/arborist"), ignoreScripts: true, cache: join(root, "pack-cache") });
  const digest = createHash("sha512").update(await readFile(archivePath)).digest("base64");
  return { packageName: "uploaded-fixture", version: "1.0.0", integrity: `sha512-${digest}`, source: "uploaded", archivePath };
}

for (const [kind, dependency, code] of [["git", "git+https://example.invalid/repo.git", "EALLOWGIT"], ["remote tarball", "https://example.invalid/x.tgz", "EALLOWREMOTE"], ["file", "file:../elsewhere.tgz", "EALLOWFILE"]]) {
  // @covers extension-platform: Dependency resolution for uploaded packages
  test(`the real worker refuses a ${kind} dependency below an uploaded archive without fetching it`, () => withRoot(async (root) => {
    const upload = await uploadedFixture(root, { nested: dependency });
    const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: worker });
    await assert.rejects(client.materialize(upload, join(root, "stage")), new RegExp(`\\(${code}\\)`, "u"));
  }));
}

test("the real worker installs a dependency-free uploaded archive with scripts and bin links disabled", () => withRoot(async (root) => {
  const upload = await uploadedFixture(root, {}, { packageJson: { bin: { fixture: "cli.js" }, scripts: { install: "node -e \"require('fs').writeFileSync('ran','')\"" } }, files: { "cli.js": "#!/usr/bin/env node\n" } });
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: worker });
  await client.materialize(upload, join(root, "stage"));
  const installed = join(root, "stage", "node_modules", "uploaded-fixture");
  assert.equal(JSON.parse(await readFile(join(installed, "package.json"), "utf8")).version, "1.0.0");
  await assert.rejects(readFile(join(installed, "ran")), { code: "ENOENT" });
  await assert.rejects(readFile(join(root, "stage", "node_modules", ".bin", "fixture")), { code: "ENOENT" });
}));

// A ustar archive written byte by byte, so it can hold entries no packer emits.
function tarArchive(entries, trailer = Buffer.alloc(0)) {
  const blocks = [];
  for (const { path, type = "0", body = "", linkpath = "", mode = 0o644 } of entries) {
    const header = Buffer.alloc(512);
    const field = (offset, length, value) => header.write(value, offset, length, "utf8");
    const octal = (offset, length, value) => field(offset, length, `${value.toString(8).padStart(length - 1, "0")}\0`);
    const content = Buffer.from(body);
    // The ustar name and link fields hold 100 bytes; a longer path would be cut.
    for (const value of [path, linkpath]) assert.ok(Buffer.byteLength(value) <= 100, `tar field too long: ${value}`);
    field(0, 100, path); octal(100, 8, mode); octal(108, 8, 0); octal(116, 8, 0);
    octal(124, 12, type === "0" ? content.length : 0); octal(136, 12, 0);
    field(148, 8, "        "); field(156, 1, type); field(157, 100, linkpath);
    field(257, 6, "ustar\0"); field(263, 2, "00");
    let sum = 0; for (const byte of header) sum += byte;
    field(148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
    blocks.push(header);
    if (type === "0" && content.length > 0) blocks.push(content, Buffer.alloc((512 - (content.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024), trailer);
  return gzipSync(Buffer.concat(blocks));
}

async function archiveUpload(root, archive) {
  const archivePath = join(root, "uploaded-fixture-1.0.0.tgz");
  await writeFile(archivePath, archive);
  const digest = createHash("sha512").update(archive).digest("base64");
  return { packageName: "uploaded-fixture", version: "1.0.0", integrity: `sha512-${digest}`, source: "uploaded", archivePath };
}

async function treeOf(directory) {
  const found = [];
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    found.push(join(entry.parentPath, entry.name));
  }
  return found.sort();
}

const manifest = JSON.stringify({ name: "uploaded-fixture", version: "1.0.0" });

// @covers extension-platform: Archive inspection fails closed
// @covers extension-platform: Installer extraction stays inside the package directory
test("the real worker extracts no hostile archive entry outside the package directory", () => withRoot(async (root) => {
  const secret = join(root, "secret.txt"); await writeFile(secret, "secret");
  const upload = await archiveUpload(root, tarArchive([
    { path: "package/package.json", body: manifest },
    { path: "package/../../escaped-traversal.txt", body: "traversal" },
    { path: "package/../sibling/owned.txt", body: "sibling" },
    { path: `${root}/abs.txt`, body: "absolute" },
    { path: `/package/escaped-absolute-2.txt`, body: "absolute" },
    { path: "package/outward", type: "2", linkpath: root },
    { path: "package/outward/escaped-through-link.txt", body: "through" },
    { path: "package/hard", type: "1", linkpath: secret },
    { path: "package/hard-inside", type: "1", linkpath: "package/package.json" },
    { path: "package/kept.txt", body: "kept" },
  ]));
  const before = await treeOf(root);
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: worker });
  await client.materialize(upload, join(root, "stage"));
  const installed = join(root, "stage", "node_modules", "uploaded-fixture");
  assert.equal(await readFile(join(installed, "kept.txt"), "utf8"), "kept");

  const created = (await treeOf(root)).filter((path) => !before.includes(path));
  const within = (directory) => (path) => path === directory || path.startsWith(`${directory}${sep}`);
  const outside = created.filter((path) => !within(join(root, "stage"))(path) && !within(join(root, "work"))(path));
  assert.deepEqual(outside, [], "nothing is created outside the stage and work directories");
  const strays = created.filter((path) => within(join(root, "stage", "node_modules"))(path) && !within(installed)(path) && path !== join(root, "stage", "node_modules") && !path.endsWith(".package-lock.json"));
  assert.deepEqual(strays, [], "nothing is created in a sibling package");
  for (const path of created) {
    assert.ok(/escaped|owned|abs\.txt/u.test(path) === false || within(installed)(path), `${path} escaped`);
    const details = await lstat(path);
    assert.equal(details.isSymbolicLink(), false, `${path} is a link`);
    if (details.isFile()) assert.equal(details.nlink, 1, `${path} is hard-linked`);
  }
  assert.equal(await readFile(secret, "utf8"), "secret");
  assert.equal((await stat(secret)).nlink, 1);
}));

const runWorker = promisify(execFile);
async function realWorker(request, { cwd, env }) {
  try {
    const { stdout } = await runWorker(process.execPath, [worker, JSON.stringify(request)], { cwd, env, maxBuffer: 2 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

// @covers extension-platform: Installer verifies each tarball's integrity
test("the real worker's install fails when the tarball's bytes do not match the locked integrity", () => withRoot(async (root) => {
  // Bytes after the end-of-archive marker, more than one read's worth: tar
  // stops before them, so the integrity check runs only if the rest of the
  // stream is still read.
  const trailer = randomBytes(1024 * 1024);
  const original = tarArchive([{ path: "package/package.json", body: manifest }, { path: "package/index.js", body: "module.exports = 1;\n" }], trailer);
  const tampered = tarArchive([{ path: "package/package.json", body: manifest }, { path: "package/index.js", body: "module.exports = 2;\n" }], trailer);
  const upload = await archiveUpload(root, original);
  const ops = [];
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", runner: async (request, options) => {
    ops.push(request.op);
    // The lock is validated against the original; the install then reads other
    // bytes. The lock step cached the original by its integrity, so clear the
    // cache to make the install read the archive itself.
    if (request.op === "install") {
      await writeFile(upload.archivePath, tampered);
      await rm(request.cache, { recursive: true, force: true });
    }
    return realWorker(request, options);
  } });
  await assert.rejects(client.materialize(upload, join(root, "stage")), /\(EINTEGRITY\)/u);
  assert.deepEqual(ops, ["lock", "install"]);
  await assert.rejects(readFile(join(root, "stage", "node_modules", "uploaded-fixture", "index.js"), "utf8"), { code: "ENOENT" });
}));

test("a tarball stream that fails before its first chunk rejects the extraction", () => withRoot(async (root) => {
  const load = createRequire(import.meta.url);
  const pacote = load("pacote");
  // Opening the file fails after the stream is handed to tar, before any chunk.
  const missing = join(root, "missing.tgz");
  const integrity = `sha512-${createHash("sha512").update("x").digest("base64")}`;
  await assert.rejects(pacote.extract(`file:${missing}`, join(root, "out"), { cache: join(root, "cache"), integrity }), { code: "ENOENT" });
}));

test("the real worker extracts a well-formed archive with its bin executable and .gitignore renamed", () => withRoot(async (root) => {
  const upload = await archiveUpload(root, tarArchive([
    { path: "package/package.json", body: JSON.stringify({ name: "uploaded-fixture", version: "1.0.0", bin: { fixture: "cli.js" } }) },
    { path: "package/cli.js", body: "#!/usr/bin/env node\n", mode: 0o644 },
    { path: "package/.gitignore", body: "ignored\n" },
    { path: "package/lib/index.js", body: "module.exports = 1;\n" },
  ]));
  const client = new NpmRegistryClient({ workRoot: join(root, "work"), installerVersion: "test", workerEntrypoint: worker });
  await client.materialize(upload, join(root, "stage"));
  const installed = join(root, "stage", "node_modules", "uploaded-fixture");
  assert.equal(await readFile(join(installed, "lib", "index.js"), "utf8"), "module.exports = 1;\n");
  assert.equal(await readFile(join(installed, ".npmignore"), "utf8"), "ignored\n");
  await assert.rejects(readFile(join(installed, ".gitignore")), { code: "ENOENT" });
  if (process.platform !== "win32") assert.ok(((await stat(join(installed, "cli.js"))).mode & 0o100) !== 0, "bin is owner-executable");
}));

test("a packed directory marks its declared bin executable", () => withRoot(async (root) => {
  const upload = await uploadedFixture(root, {}, { packageJson: { bin: { fixture: "cli.js" } }, files: { "cli.js": "#!/usr/bin/env node\n" } });
  const load = createRequire(import.meta.url);
  const entries = new Map();
  await load("tar").list({ file: upload.archivePath, onReadEntry: (entry) => { entries.set(entry.path, entry.mode); } });
  assert.equal(entries.get("package/cli.js") & 0o111, 0o111);
  assert.equal(entries.get("package/package.json") & 0o111, 0);
}));

test("a packed directory strips patchedDependencies from its manifest, even when package.json is hard-linked", () => withRoot(async (root) => {
  const load = createRequire(import.meta.url);
  const source = join(root, "source"); await mkdir(source, { recursive: true });
  const manifestText = JSON.stringify({ name: "stripped", version: "1.0.0", patchedDependencies: { "x@1.0.0": "patches/x.patch" } }, null, 2);
  await writeFile(join(source, "package.json"), `${manifestText}\n`);
  // Sorts before package.json, so the packer sees package.json as its link.
  await link(join(source, "package.json"), join(source, "a-copy.json"));
  await writeFile(join(source, "package.json5"), "{}\n");
  const archivePath = join(root, "stripped.tgz");
  await load("pacote").tarball.file(source, archivePath, { Arborist: load("@npmcli/arborist"), ignoreScripts: true, cache: join(root, "cache") });
  const types = new Map();
  await load("tar").list({ file: archivePath, onReadEntry: (entry) => { types.set(entry.path, entry.type); } });
  assert.equal(types.get("package/package.json"), "File");
  const out = join(root, "out"); await mkdir(out);
  await load("tar").extract({ file: archivePath, cwd: out });
  assert.deepEqual(JSON.parse(await readFile(join(out, "package", "package.json"), "utf8")), { name: "stripped", version: "1.0.0" });
}));
