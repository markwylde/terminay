import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CanonicalProjectPathResolver,
  FileServiceError,
  ServerFileAdapter,
} from "../dist/index.js";

const encode = (text) => new TextEncoder().encode(text);
const auth = (scope = "read") => ({ scope, projectId: "project-a", serverId: "server-a" });

/**
 * Real-disk storage whose atomicWrite is the hosts' own: a temporary file
 * beside the path it is given, renamed onto that path.
 */
const diskStorage = {
  realpath: (target) => realpath(target),
  lstat: async (target) => {
    const value = await lstat(target);
    return { isDirectory: value.isDirectory(), isFile: value.isFile(), isSymbolicLink: value.isSymbolicLink(), size: value.size, mtimeMs: value.mtimeMs };
  },
  stat: async (target) => {
    const value = await stat(target);
    return { isDirectory: value.isDirectory(), isFile: value.isFile(), size: value.size, mtimeMs: value.mtimeMs, identity: `${value.ino}:${value.size}:${value.mtimeMs}` };
  },
  readRange: async (target, offset, length) => (await readFile(target)).subarray(offset, offset + length),
  readFile: (target) => readFile(target),
  atomicWrite: async (target, bytes) => {
    const temporary = `${target}.terminay-${randomBytes(12).toString("hex")}`;
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined);
    }
  },
};

// A stow-style project: home/.zshrc is a relative link into dotfiles/zsh/.zshrc.
async function stowProject() {
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), "terminay-symlink-session-"));
  await mkdir(path.join(projectRoot, "home"));
  await mkdir(path.join(projectRoot, "dotfiles", "zsh"), { recursive: true });
  const targetPath = path.join(projectRoot, "dotfiles", "zsh", ".zshrc");
  const linkPath = path.join(projectRoot, "home", ".zshrc");
  await writeFile(targetPath, "export OLD=1\n");
  await symlink(path.join("..", "dotfiles", "zsh", ".zshrc"), linkPath);
  const adapter = new ServerFileAdapter({
    serverId: "server-a",
    projects: {
      "project-a": { projectId: "project-a", resolver: new CanonicalProjectPathResolver(projectRoot, diskStorage), storage: diskStorage },
    },
  });
  return { adapter, linkPath, projectRoot, targetPath };
}

// @covers file-viewer: Saving through a symbolic link keeps the link
test("saving a file opened through a symlink writes the target and keeps the link", async () => {
  const { adapter, linkPath, projectRoot, targetPath } = await stowProject();
  try {
    const opened = await adapter.open({ authorization: auth(), path: "home/.zshrc" });
    assert.equal((await adapter.edit({ authorization: auth("write"), sessionId: opened.sessionId, bytes: encode("export NEW=1\n"), expectedDraftRevision: 0 })).ok, true);
    assert.equal((await adapter.save({ authorization: auth("write"), sessionId: opened.sessionId })).ok, true);

    assert.equal((await lstat(linkPath)).isSymbolicLink(), true, "the symlink was replaced by a regular file");
    assert.equal(await readlink(linkPath), path.join("..", "dotfiles", "zsh", ".zshrc"));
    assert.equal(await readFile(targetPath, "utf8"), "export NEW=1\n");
    assert.deepEqual(await readdir(path.join(projectRoot, "home")), [".zshrc"]);
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
  }
});

// @covers file-viewer: Saving through a symbolic link keeps the link
test("a dangling symlink and a symlink out of the project are refused and left in place", async () => {
  const { adapter, projectRoot } = await stowProject();
  const outside = await mkdtemp(path.join(os.tmpdir(), "terminay-symlink-outside-"));
  await writeFile(path.join(outside, "secret.txt"), "secret\n");
  await symlink("missing-target", path.join(projectRoot, "home", "dangling"));
  await symlink(path.join(outside, "secret.txt"), path.join(projectRoot, "home", "escape"));
  try {
    for (const name of ["dangling", "escape"]) {
      await assert.rejects(
        adapter.open({ authorization: auth(), path: `home/${name}` }),
        (error) => error instanceof FileServiceError,
      );
      assert.equal((await lstat(path.join(projectRoot, "home", name))).isSymbolicLink(), true);
    }
    assert.equal(await readFile(path.join(outside, "secret.txt"), "utf8"), "secret\n");
  } finally {
    await rm(projectRoot, { force: true, recursive: true });
    await rm(outside, { force: true, recursive: true });
  }
});
