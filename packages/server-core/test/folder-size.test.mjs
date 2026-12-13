import test from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CanonicalProjectPathResolver,
  MAX_FOLDER_SIZE_DIRECTORIES,
  calculateFolderSize,
  resolveObservationTarget,
  resolveWatchTarget,
} from "../dist/index.js";

const toStat = (value) => ({
  isDirectory: value.isDirectory(),
  isFile: value.isFile(),
  isSymbolicLink: value.isSymbolicLink(),
  size: value.size,
});
const storage = {
  realpath: (path) => realpath(path),
  stat: async (path) => toStat(await stat(path)),
  lstat: async (path) => toStat(await lstat(path)),
  readDirectory: async (path) =>
    (await readdir(path, { withFileTypes: true })).map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
      isSymbolicLink: entry.isSymbolicLink(),
    })),
};

/** project/{a.txt (3 bytes), dir/b.txt (5 bytes), link-out -> outside, link-in -> dir}; outside/{secret.txt, deep/more.txt} */
async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), "terminay-folder-size-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, "project");
  const outside = join(base, "outside");
  await mkdir(join(root, "dir"), { recursive: true });
  await mkdir(join(outside, "deep"), { recursive: true });
  await writeFile(join(root, "a.txt"), "abc");
  await writeFile(join(root, "dir", "b.txt"), "12345");
  await writeFile(join(outside, "secret.txt"), "outside");
  await writeFile(join(outside, "deep", "more.txt"), "outside too");
  await symlink(outside, join(root, "link-out"), "dir");
  await symlink(join(root, "dir"), join(root, "link-in"), "dir");
  return { root, resolver: new CanonicalProjectPathResolver(root, storage) };
}

const size = (resolver, resource, options = {}) =>
  calculateFolderSize({
    resolver,
    storage,
    resource,
    signal: options.signal ?? new AbortController().signal,
    progress: options.progress ?? (() => undefined),
    ...(options.maxDirectories === undefined ? {} : { maxDirectories: options.maxDirectories }),
  });

test("the shared cap is the 50,000-directory bound the standalone server shipped", () => {
  assert.equal(MAX_FOLDER_SIZE_DIRECTORIES, 50_000);
});

// @covers file-explorer-and-folder-tabs: Observation targets stay inside the observed root
test("a target through a symlink out of the root is refused before it is read", async (t) => {
  const { resolver } = await fixture(t);
  for (const resource of ["link-out", "link-out/deep"]) {
    await assert.rejects(size(resolver, resource), { code: "path_escape" }, resource);
    await assert.rejects(resolveObservationTarget(resolver, resource), { code: "path_escape" }, resource);
  }
});

// @covers file-explorer-and-folder-tabs: Folder-size jobs are bounded on every host
test("the project root is sized without following or counting symlinks beneath it", async (t) => {
  const { resolver } = await fixture(t);
  assert.deepEqual(await size(resolver, ""), { bytes: 8, files: 2, directories: 2 });
});

test("a symlink to a directory inside the project sizes the directory it resolves to", async (t) => {
  const { resolver } = await fixture(t);
  assert.deepEqual(await size(resolver, "link-in"), { bytes: 5, files: 1, directories: 1 });
});

test("a file target is sized as that one file", async (t) => {
  const { resolver } = await fixture(t);
  const progress = [];
  assert.deepEqual(await size(resolver, "a.txt", { progress: (value) => progress.push(value) }), { bytes: 3, files: 1, directories: 0 });
  assert.deepEqual(progress, [{ bytes: 3, files: 1, directories: 0 }]);
});

// @covers file-explorer-and-folder-tabs: Folder-size jobs are bounded on every host
test("a walk that would list more directories than the cap fails", async (t) => {
  const { resolver } = await fixture(t);
  await assert.rejects(size(resolver, "", { maxDirectories: 1 }), /directory limit/);
  assert.deepEqual(await size(resolver, "", { maxDirectories: 2 }), { bytes: 8, files: 2, directories: 2 });
});

test("a cap that is not a positive safe integer is refused", async (t) => {
  const { resolver } = await fixture(t);
  for (const maxDirectories of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5])
    await assert.rejects(size(resolver, "", { maxDirectories }), RangeError, String(maxDirectories));
});

test("progress is reported once per directory listed", async (t) => {
  const { resolver } = await fixture(t);
  const progress = [];
  await size(resolver, "", { progress: (value) => progress.push(value) });
  assert.equal(progress.length, 2);
});

test("an aborted walk stops, before or during the walk", async (t) => {
  const { resolver } = await fixture(t);
  const before = new AbortController();
  before.abort(new Error("cancelled"));
  await assert.rejects(size(resolver, "link-out", { signal: before.signal }), /cancelled/, "abort wins over resolution");
  const during = new AbortController();
  await assert.rejects(
    size(resolver, "", { signal: during.signal, progress: () => during.abort(new Error("cancelled mid-walk")) }),
    /cancelled mid-walk/,
  );
});

test("a backslash is an ordinary filename character on POSIX", { skip: process.platform === "win32" }, async (t) => {
  const { root, resolver } = await fixture(t);
  await writeFile(join(root, "notes\\draft.txt"), "xy");
  await mkdir(join(root, "dir\\sub"));
  await writeFile(join(root, "dir\\sub", "c.txt"), "z");
  assert.deepEqual(await size(resolver, ""), { bytes: 11, files: 4, directories: 3 });
});

test("a queued directory swapped for a symlink out of the root is not listed", async (t) => {
  const { root, resolver } = await fixture(t);
  const outside = await realpath(join(root, "link-out"));
  const dir = join(await realpath(root), "dir");
  let swapped = false;
  const swapping = {
    ...storage,
    readDirectory: async (path) => {
      const entries = await storage.readDirectory(path);
      if (!swapped && path === await realpath(root)) {
        swapped = true;
        await rm(dir, { recursive: true });
        await symlink(outside, dir, "dir");
      }
      return entries;
    },
  };
  const result = await calculateFolderSize({
    resolver,
    storage: swapping,
    resource: "",
    signal: new AbortController().signal,
    progress: () => undefined,
  });
  assert.equal(swapped, true);
  assert.deepEqual(result, { bytes: 3, files: 1, directories: 1 }, "nothing under the swapped-in target is counted");
});

test("a queued directory removed before it is listed is skipped, not a failure", async (t) => {
  const { root, resolver } = await fixture(t);
  const canonical = await realpath(root);
  const removing = {
    ...storage,
    readDirectory: async (path) => {
      const entries = await storage.readDirectory(path);
      if (path === canonical) await rm(join(canonical, "dir"), { recursive: true });
      return entries;
    },
  };
  assert.deepEqual(
    await calculateFolderSize({ resolver, storage: removing, resource: "", signal: new AbortController().signal, progress: () => undefined }),
    { bytes: 3, files: 1, directories: 1 },
  );
});

const watchTarget = (resolver, resource, overrides = {}) =>
  resolveWatchTarget({ resolver, storage: { ...storage, ...overrides }, resource, signal: new AbortController().signal });

test("a watch target is a contained directory, or a contained file's directory and name", async (t) => {
  const { root, resolver } = await fixture(t);
  const canonical = await realpath(root);
  assert.deepEqual(await watchTarget(resolver, ""), { directory: canonical });
  assert.deepEqual(await watchTarget(resolver, "link-in"), { directory: join(canonical, "dir") });
  assert.deepEqual(await watchTarget(resolver, "dir/b.txt"), { directory: join(canonical, "dir"), fileName: "b.txt" });
  for (const resource of ["link-out", "link-out/deep"])
    await assert.rejects(watchTarget(resolver, resource), { code: "path_escape" }, resource);
});

// @covers file-explorer-and-folder-tabs: Observation targets stay inside the observed root
test("a watch target swapped for a symlink while the watch starts is refused", async (t) => {
  const { resolver } = await fixture(t);
  const asLink = async (path) => ({ ...(await storage.lstat(path)), isSymbolicLink: true, isDirectory: false });
  await assert.rejects(watchTarget(resolver, "dir", { lstat: asLink }), { code: "path_escape" });
  // A root replaced by a file must not fall back to watching its parent.
  const asFile = async (path) => ({ ...(await storage.lstat(path)), isDirectory: false, isFile: true });
  await assert.rejects(watchTarget(resolver, "", { lstat: asFile }), { code: "path_escape" });
  // A watched directory that no longer canonicalizes to itself is refused.
  await assert.rejects(watchTarget(resolver, "dir", { realpath: async (path) => `${await realpath(path)}-moved` }), { code: "path_escape" });
});
