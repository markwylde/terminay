import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, lstat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { FileViewerClient, TerminayClient, TerminayClientFacade } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import {
  CanonicalProjectPathResolver,
  FileCatalog,
  FileContentStreamService,
  ServerFileAdapter,
  ServerFileCatalogAdapter,
  ServerFileContentAdapter,
  createServerCoreComposition,
} from "../dist/index.js";

function createFilesystemStorage() {
  return {
    async realpath(path) { return realpath(path); },
    async stat(path) {
      const value = await stat(path);
      return {
        isDirectory: value.isDirectory(),
        isFile: value.isFile(),
        isSymbolicLink: false,
        size: value.size,
        mtimeMs: value.mtimeMs,
        mode: value.mode,
        identity: `${value.dev}:${value.ino}`,
      };
    },
    async lstat(path) {
      const value = await lstat(path);
      return { isDirectory: value.isDirectory(), isFile: value.isFile(), isSymbolicLink: value.isSymbolicLink() };
    },
    async readDirectory(path) {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
        isSymbolicLink: entry.isSymbolicLink(),
      }));
    },
    async readRange(path, offset, length) {
      const bytes = await readFile(path);
      return new Uint8Array(bytes.subarray(offset, offset + length));
    },
    async readFile(path) { return new Uint8Array(await readFile(path)); },
    async atomicWrite(path, bytes) {
      const temporaryPath = `${path}.terminay-e2e-${process.pid}`;
      await writeFile(temporaryPath, bytes);
      await rename(temporaryPath, path);
    },
  };
}

function mergeOperationRecords(...records) {
  return records.reduce((merged, record) => ({
    queries: { ...merged.queries, ...record.queries },
    commands: { ...merged.commands, ...record.commands },
  }), { queries: {}, commands: {} });
}

// @covers file-explorer-and-folder-tabs: Bounded directory catalog, search, and size traversal
// @covers file-explorer-and-folder-tabs: Bounded recursive Markdown task aggregation
test("backslashes in on-disk names do not break file catalog operations", { skip: process.platform === "win32" }, async (t) => {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-backslash-names-"));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const units = join(projectRoot, "units");
  const unsupportedFolder = String.raw`notes\draft`;
  const unsupportedFile = String.raw`dev-disk-by\x2duuid.swap`;
  const unsupportedMarkdown = String.raw`a\tasks.md`;
  const unsupportedLink = String.raw`link\to-visible.md`;
  const taskMarkdown = "- [ ] visible task\n";
  await mkdir(join(units, unsupportedFolder), { recursive: true });
  await writeFile(join(projectRoot, "readme.md"), "# Project\n");
  await writeFile(join(units, unsupportedFile), "swap");
  await writeFile(join(units, unsupportedMarkdown), "- [ ] skipped file task\n");
  await writeFile(join(units, unsupportedFolder, "readme.md"), "- [ ] skipped task\n");
  await writeFile(join(units, "visible.md"), taskMarkdown);
  await writeFile(join(units, "z.txt"), "z");
  await symlink("visible.md", join(units, unsupportedLink));
  const storage = createFilesystemStorage();
  const catalog = new FileCatalog(new CanonicalProjectPathResolver(projectRoot, storage), storage);

  await t.test("folder listing paginates addressable siblings", async () => {
    const first = await catalog.list("units", { limit: 1 });
    assert.deepEqual(first.entries.map((entry) => entry.relativePath), ["units/visible.md"]);
    assert.equal(first.total, 2);
    assert.equal(first.nextOffset, 1);
    assert.equal(first.truncated, true);

    const second = await catalog.list("units", { limit: 1, offset: first.nextOffset });
    assert.deepEqual(second.entries.map((entry) => entry.relativePath), ["units/z.txt"]);
    assert.equal(second.total, 2);
    assert.equal(second.truncated, false);
  });
  await t.test("project search still finds the root readme", async () => {
    const page = await catalog.search(".", "readme");
    assert.deepEqual(page.results.map((entry) => entry.relativePath), ["readme.md"]);
    assert.equal(page.truncated, false);

    const siblings = await catalog.search("units", "visible");
    assert.deepEqual(siblings.results.map((entry) => entry.relativePath), ["units/visible.md"]);
  });
  await t.test("folder size counts the addressable file bytes", async () => {
    const size = await catalog.size("units");
    assert.equal(size.bytes, Buffer.byteLength(taskMarkdown) + 1);
    assert.equal(size.truncated, false);
  });
  await t.test("task aggregation reads the addressable Markdown file", async () => {
    const result = await catalog.aggregateMarkdownTasks("units");
    assert.deepEqual(result.files.map((file) => file.relativePath), ["units/visible.md"]);
    assert.deepEqual(result.tasks.map((task) => task.label), ["visible task"]);
    assert.equal(result.truncated, false);
  });
  await t.test("traversal budgets count skipped entries", async () => {
    const options = { maxEntries: 4 };
    const [search, size, tasks] = await Promise.all([
      catalog.search("units", "visible", options),
      catalog.size("units", options),
      catalog.aggregateMarkdownTasks("units", options),
    ]);
    assert.equal(search.truncated, true);
    assert.equal(size.truncated, true);
    assert.equal(tasks.truncated, true);
  });
  await t.test("a direct request for an omitted path is rejected", async () => {
    const path = `units/${unsupportedFolder}`;
    const invalid = { code: "invalid_path" };
    await assert.rejects(catalog.list(path), invalid);
    await assert.rejects(catalog.search(path, "readme"), invalid);
    await assert.rejects(catalog.size(path), invalid);
    await assert.rejects(catalog.aggregateMarkdownTasks(path), invalid);
  });
});

// @covers file-viewer: Server-owned file authority
// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test("file explorer, folder tasks, and FileViewerClient use one TerminayClient server path", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-file-viewer-e2e-"));
  const docsRoot = join(projectRoot, "docs");
  const nestedDocsRoot = join(docsRoot, "nested");
  await mkdir(docsRoot);
  await mkdir(nestedDocsRoot);
  await writeFile(join(docsRoot, "README.md"), "# Remote files\n- [ ] verify shared viewer\n");
  await writeFile(join(nestedDocsRoot, "tasks.md"), "# Nested tasks\n- [ ] verify recursive aggregation\n");
  await writeFile(join(docsRoot, "guide.txt"), "line one\nline two\n");
  await writeFile(join(projectRoot, "blob.bin"), Uint8Array.from([0, 1, 2, 3, 254, 255]));
  const largeBytes = Uint8Array.from({ length: 2 * 1024 * 1024 }, (_, index) => index % 251);
  await writeFile(join(projectRoot, "large.bin"), largeBytes);

  const storage = createFilesystemStorage();
  const resolver = new CanonicalProjectPathResolver(projectRoot, storage);
  const catalog = new FileCatalog(resolver, storage, { maxPreviewInspectionBytes: 256 });
  const content = new FileContentStreamService(resolver, storage, { maxPreviewBytes: 256, largeFileBytes: 8 });
  const project = { projectId: "project-a", resolver, storage };
  const catalogAdapter = new ServerFileCatalogAdapter({ serverId: "file-e2e-server", projects: { "project-a": { projectId: "project-a", catalog } } });
  const contentAdapter = new ServerFileContentAdapter({ serverId: "file-e2e-server", projects: { "project-a": { projectId: "project-a", content } } });
  const fileAdapter = new ServerFileAdapter({
    serverId: "file-e2e-server",
    projects: { "project-a": project },
    generateSessionId: () => "file-session-e2e",
    maxRangeBytes: 256,
  });
  const adapterOperations = mergeOperationRecords(catalogAdapter.operations(), contentAdapter.operations(), fileAdapter.operations());
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "file-e2e-server",
    serverVersion: "test",
    capabilities: ["files"],
    ptyFactory: { spawn() { throw new Error("PTY is not part of this file test"); } },
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write", claims: { projectId: "project-a" } }),
    operations: adapterOperations,
  });
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "file-e2e-client", capabilities: ["files"] });
  const facade = new TerminayClientFacade(client);
  const viewer = new FileViewerClient(facade);

  try {
    await pair.open();
    const hello = await client.connect();
    assert.equal(hello.serverId, "file-e2e-server");

    const listing = await viewer.listFolder(".", "project-a");
    assert.deepEqual(listing.entries.map((entry) => entry.relativePath), ["docs", "blob.bin", "large.bin"]);
    // Later pages are larger than a frame header and arrive over real frames.
    await mkdir(join(projectRoot, "many"));
    await Promise.all(Array.from({ length: 1_500 }, (_, index) => writeFile(join(projectRoot, "many", `item-${String(index).padStart(4, "0")}.txt`), "")));
    const many = await viewer.listFolder("many", "project-a");
    assert.equal(many.entries.length, 1_500);
    assert.equal(many.truncated, false);
    assert.equal(many.total, 1_500);
    const folderTasks = await viewer.getFolderMarkdownTasks("docs", "project-a");
    assert.equal(folderTasks.stats.total, 2);
    assert.deepEqual(folderTasks.files.map((file) => file.relativePath), ["docs/README.md", "docs/nested/tasks.md"]);

    const capabilities = await viewer.getCapabilities("docs/README.md", "project-a");
    assert.equal(capabilities.previewKind, "markdown");
    assert.equal(capabilities.preferredMode, "preview");
    const contentCapabilities = await viewer.getContentCapabilities("docs/README.md", "project-a");
    const stream = await viewer.openContentStream("docs/README.md", "project-a", { mode: "preview", chunkBytes: 7, maxBytes: 256 });
    const chunks = [];
    for await (const chunk of stream.chunks) chunks.push(chunk);
    assert.equal(stream.state.complete, true);
    assert.equal(new TextDecoder().decode(Uint8Array.from(chunks.flatMap((chunk) => [...chunk.bytes]))), "# Remote files\n- [ ] verify shared viewer\n");
    assert.equal(chunks.every((chunk) => chunk.decodedImagePixelLimit === contentCapabilities.maxDecodedImagePixels), true);

    const hex = await viewer.readContentHex("blob.bin", 0, 6, 3, "project-a");
    assert.deepEqual(hex.rows.map((row) => row.hex), ["00 01 02", "03 fe ff"]);
    assert.equal(hex.kind, "binary");
    const largeRange = await viewer.readContentRange("large.bin", 0, largeBytes.byteLength, "project-a");
    assert.equal(largeRange.bytes.byteLength, largeBytes.byteLength);
    assert.deepEqual(largeRange.bytes.subarray(largeRange.bytes.byteLength - 16), largeBytes.subarray(largeBytes.byteLength - 16));

    const session = await viewer.openFile("docs/guide.txt", "project-a");
    const beforeEdit = await viewer.readSessionText(session.sessionId, 0, 256);
    assert.equal(beforeEdit.text, "line one\nline two\n");
    const edited = await viewer.editSession(session.sessionId, "updated through shared client\n", 0);
    assert.equal(edited.ok, true);
    const saved = await viewer.saveSession(session.sessionId, 1, 1);
    assert.equal(saved.ok, true);
    assert.equal(await readFile(join(docsRoot, "guide.txt"), "utf8"), "updated through shared client\n");
  } finally {
    await client.close().catch(() => undefined);
    await serverTask.catch(() => undefined);
    await composition.shutdown();
    await rm(projectRoot, { recursive: true, force: true });
  }
});

async function startFileServer(projectRoot) {
  const storage = createFilesystemStorage();
  const resolver = new CanonicalProjectPathResolver(projectRoot, storage);
  const fileAdapter = new ServerFileAdapter({
    serverId: "file-e2e-server",
    projects: { "project-a": { projectId: "project-a", resolver, storage } },
  });
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: "file-e2e-server",
    serverVersion: "test",
    capabilities: ["files"],
    ptyFactory: { spawn() { throw new Error("PTY is not part of this file test"); } },
    authenticate: ({ hello }) => ({ clientId: hello.clientId, authScope: "write", claims: { projectId: "project-a" } }),
    operations: fileAdapter.operations(),
  });
  const pair = createInMemoryTransportPair();
  const connection = composition.core.accept(pair.server);
  const serverTask = connection.start();
  const client = new TerminayClient({ transport: pair.client, clientId: "file-e2e-client", capabilities: ["files"] });
  await pair.open();
  await client.connect();
  return {
    client,
    viewer: new FileViewerClient(new TerminayClientFacade(client)),
    async close() {
      await client.close().catch(() => undefined);
      await serverTask.catch(() => undefined);
      await composition.shutdown();
    },
  };
}

// Issue #1024: a draft larger than the 64 KB frame-header limit must save.
// @covers file-viewer: A draft edit carries its text in the command body
test("a draft larger than the frame header limit is edited and saved to disk", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-large-draft-"));
  await writeFile(join(projectRoot, "big.ts"), "export {};\n");
  const server = await startFileServer(projectRoot);
  try {
    const line = "export const label = \"ünïcödé ✓ 🚀\"; // padding to grow the file\n";
    const draft = line.repeat(Math.ceil((70 * 1024) / Buffer.byteLength(line)));
    assert.ok(Buffer.byteLength(draft) > 64 * 1024);
    const session = await server.viewer.openFile("big.ts", "project-a");
    const edited = await server.viewer.editSession(session.sessionId, draft, session.metadata.draftRevision);
    assert.equal(edited.ok, true);
    const saved = await server.viewer.saveSession(session.sessionId, edited.value.diskRevision, edited.value.draftRevision);
    assert.equal(saved.ok, true);
    assert.deepEqual(await readFile(join(projectRoot, "big.ts")), Buffer.from(draft, "utf8"));

    // A stale large edit conflicts rather than overwriting the newer draft.
    const stale = await server.viewer.editSession(session.sessionId, `${draft}// stale\n`, session.metadata.draftRevision);
    assert.equal(stale.ok, false);
    const kept = await server.viewer.readSessionText(session.sessionId, 0, 1024 * 1024);
    assert.equal(kept.text, draft);
  } finally {
    await server.close();
    await rm(projectRoot, { recursive: true, force: true });
  }
});

// @covers file-viewer: A draft edit names its text once
// @covers server-runtime-and-protocol: File-sized text in a command travels in the frame body
test("an edit with draft text in both payload and body is rejected as invalid", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-ambiguous-draft-"));
  await writeFile(join(projectRoot, "a.txt"), "original\n");
  const server = await startFileServer(projectRoot);
  try {
    const session = await server.viewer.openFile("a.txt", "project-a");
    await assert.rejects(
      server.client.commandWithBody("files.edit", { sessionId: session.sessionId, text: "from payload" }, new TextEncoder().encode("from body")),
      (error) => error.code === "validation",
    );
    await assert.rejects(
      server.client.commandWithBody("files.edit", { sessionId: session.sessionId, text: "" }, new TextEncoder().encode("from body")),
      (error) => error.code === "validation",
    );
    assert.equal((await server.viewer.readSessionText(session.sessionId, 0, 64)).text, "original\n");
  } finally {
    await server.close();
    await rm(projectRoot, { recursive: true, force: true });
  }
});

// @covers file-viewer: A draft edit carries its text in the command body
test("clearing a file sends an empty draft and saves zero bytes", async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), "terminay-clear-draft-"));
  await writeFile(join(projectRoot, "a.txt"), "something\n");
  const server = await startFileServer(projectRoot);
  try {
    const session = await server.viewer.openFile("a.txt", "project-a");
    const edited = await server.viewer.editSession(session.sessionId, "", session.metadata.draftRevision);
    assert.equal(edited.ok, true);
    const saved = await server.viewer.saveSession(session.sessionId, edited.value.diskRevision, edited.value.draftRevision);
    assert.equal(saved.ok, true);
    assert.equal((await readFile(join(projectRoot, "a.txt"))).byteLength, 0);
  } finally {
    await server.close();
    await rm(projectRoot, { recursive: true, force: true });
  }
});
