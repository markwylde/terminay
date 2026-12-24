import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FOLDER_LISTING_LIMIT, FileViewerClient } from "@terminay/client-core";
import {
  CanonicalProjectPathResolver,
  FileCatalog,
  ServerFileCatalogAdapter,
  createOperationDispatcher,
} from "../dist/index.js";

const storage = {
  realpath: (path) => realpath(path),
  async stat(path) {
    const value = await stat(path);
    return { isDirectory: value.isDirectory(), isFile: value.isFile(), isSymbolicLink: false, size: value.size, mtimeMs: value.mtimeMs, mode: value.mode };
  },
  async lstat(path) {
    const value = await lstat(path);
    return { isDirectory: value.isDirectory(), isFile: value.isFile(), isSymbolicLink: value.isSymbolicLink() };
  },
  async readDirectory(path) {
    return (await readdir(path, { withFileTypes: true })).map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory(), isFile: entry.isFile(), isSymbolicLink: entry.isSymbolicLink() }));
  },
};

const fileName = (index) => `item-${String(index).padStart(5, "0")}.txt`;

/** The real client over the real catalog adapter and a real folder. */
async function clientOverFolder(t, count, { fail, afterRequest } = {}) {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-folder-paging-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  await mkdir(join(projectRoot, "many"));
  for (let index = 0; index < count; index += 500)
    await Promise.all(Array.from({ length: Math.min(500, count - index) }, (_, offset) => writeFile(join(projectRoot, "many", fileName(index + offset)), "")));
  const catalog = new FileCatalog(new CanonicalProjectPathResolver(projectRoot, storage), storage);
  const adapter = new ServerFileCatalogAdapter({ serverId: "server-a", projects: { "project-a": { projectId: "project-a", catalog } } });
  const dispatcher = createOperationDispatcher(adapter.operations());
  const context = { authScope: "read", clientId: "client-a", connectionId: "connection-a", signal: new AbortController().signal, claims: { projectId: "project-a" } };
  const requests = [];
  const client = new FileViewerClient({
    async query(operation, payload) {
      requests.push(payload);
      if (fail?.(payload)) throw new Error("connection lost");
      const response = await dispatcher.query({ body: new Uint8Array(), context, envelope: { type: "query", queryId: `q${requests.length}`, operation, payload } });
      assert.equal(response.envelope.ok, true, JSON.stringify(response.envelope));
      await afterRequest?.(join(projectRoot, "many"), requests.length);
      return response.envelope.result;
    },
    async command() { throw new Error("no commands expected"); },
  });
  return { client, requests };
}

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("listing a folder of 302 items returns every one", async (t) => {
  const { client } = await clientOverFolder(t, 302);
  const listing = await client.listFolder("many", "project-a");
  assert.equal(listing.entries.length, 302);
  assert.equal(listing.entries.at(-1).name, fileName(301));
  assert.equal(listing.truncated, false);
  assert.equal(listing.nextOffset, undefined);
});

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("a folder of exactly the limit is whole", async (t) => {
  const { client, requests } = await clientOverFolder(t, FOLDER_LISTING_LIMIT);
  const listing = await client.listFolder("many", "project-a");
  assert.equal(listing.entries.length, 5_000);
  assert.equal(listing.truncated, false);
  assert.deepEqual(requests.map((request) => request.options), [undefined, { offset: 0, limit: 5_000 }]);
});

// @covers file-explorer-and-folder-tabs: A listing cut short at the limit says so
test("a folder past the limit is cut there and reports its total", async (t) => {
  const { client } = await clientOverFolder(t, FOLDER_LISTING_LIMIT + 2);
  const listing = await client.listFolder("many", "project-a");
  assert.equal(listing.entries.length, 5_000);
  assert.equal(listing.truncated, true);
  assert.equal(listing.nextOffset, 5_000);
  assert.equal(listing.total, 5_002);
});

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("a failed later page fails the listing", async (t) => {
  const { client } = await clientOverFolder(t, 302, { fail: (payload) => payload.options !== undefined });
  await assert.rejects(client.listFolder("many", "project-a"), /connection lost/);
});

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("a caller that only probes the path reads one page", async (t) => {
  const { client, requests } = await clientOverFolder(t, 302);
  const listing = await client.listFolder("many", "project-a", { singlePage: true });
  assert.equal(listing.root, "many");
  assert.equal(listing.entries.length, 256);
  assert.equal(requests.length, 1);
});

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("a file deleted while the folder is being read does not hide another", async (t) => {
  const { client } = await clientOverFolder(t, 302, {
    afterRequest: async (folder, request) => { if (request === 1) await rm(join(folder, fileName(0))); },
  });
  const listing = await client.listFolder("many", "project-a");
  assert.deepEqual(listing.entries.map((entry) => entry.name), Array.from({ length: 301 }, (_, index) => fileName(index + 1)));
});
