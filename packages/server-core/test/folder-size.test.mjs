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

test("a target through a symlink out of the root is refused before it is read", async (t) => {
  const { resolver } = await fixture(t);
  for (const resource of ["link-out", "link-out/deep"]) {
    await assert.rejects(size(resolver, resource), { code: "path_escape" }, resource);
    await assert.rejects(resolveObservationTarget(resolver, resource), { code: "path_escape" }, resource);
  }
});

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

test("a walk that would list more directories than the cap fails", async (t) => {
  const { resolver } = await fixture(t);
  await assert.rejects(size(resolver, "", { maxDirectories: 1 }), /directory limit/);
  assert.deepEqual(await size(resolver, "", { maxDirectories: 2 }), { bytes: 8, files: 2, directories: 2 });
});

test("progress is reported once per directory listed", async (t) => {
  const { resolver } = await fixture(t);
  const progress = [];
  await size(resolver, "", { progress: (value) => progress.push(value) });
  assert.equal(progress.length, 2);
});

test("an aborted walk stops", async (t) => {
  const { resolver } = await fixture(t);
  const controller = new AbortController();
  controller.abort(new Error("cancelled"));
  await assert.rejects(size(resolver, "", { signal: controller.signal }), /cancelled/);
});
