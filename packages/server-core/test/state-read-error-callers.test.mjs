import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  createFilePushEnrolmentPersistence,
  ExtensionProviderVault,
  ForgeService,
  fileForgeSettings,
  FileVaultEnvelopeStorage,
  fileWorktreePromptPreferences,
  isStateReadError,
  NodeRecordingStorage,
  PushEnrolmentStore,
  readHolderRecords,
  ServerVaultService,
  sessionHolderRecordPath,
  StateReadError,
  WorktreeInsightService,
} from "../dist/index.js";

// Callers of the state loaders never turn a failed read into an empty store
// and then write it (#746, ADR-0173). Each case makes reads of one file fail
// with EACCES, as a permission change or a full descriptor table would, then
// checks the file is exactly as it was. The fault is injected, so the cases
// also run as root.

const fsCjs = createRequire(import.meta.url)("node:fs");
const root = () => mkdtempSync(join(tmpdir(), "terminay-read-error-callers-"));
const corruptCopies = (directory) => readdirSync(directory).filter((entry) => entry.includes(".corrupt-"));

/** Run `use` while every read of `file` fails with EACCES. */
async function whileUnreadable(file, use) {
  const original = fsCjs.readFileSync;
  fsCjs.readFileSync = function (path, ...rest) {
    if (String(path) === file) {
      const error = new Error(`EACCES: permission denied, open '${file}'`);
      Object.assign(error, { code: "EACCES", errno: -13, syscall: "open", path: file });
      throw error;
    }
    return original.call(this, path, ...rest);
  };
  syncBuiltinESMExports();
  try {
    return await use();
  } finally {
    fsCjs.readFileSync = original;
    syncBuiltinESMExports();
  }
}

function seed(file, content) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return content;
}

// @covers server-runtime-and-protocol: A failed read is not corrupt state
test("push enrolments that cannot be read fail the store instead of opening empty", async () => {
  const directory = root();
  const file = join(directory, "push-enrolments.v1.json");
  const content = seed(file, `${JSON.stringify({ version: 1, enrolments: {} })}\n`);
  await whileUnreadable(file, () => {
    assert.throws(() => new PushEnrolmentStore(createFilePushEnrolmentPersistence(file)), isStateReadError);
  });
  assert.equal(readFileSync(file, "utf8"), content);
  assert.deepEqual(corruptCopies(directory), []);
});

function vaultService() {
  const values = new Map();
  return new ServerVaultService({
    backend: "custom",
    status: () => "unlocked",
    unlock: async () => {},
    lock() {},
    list: () => [...values.keys()].map((id) => ({ id, configured: true })),
    async put({ id, value }) {
      values.set(id, new Uint8Array(value));
      return { id, configured: true };
    },
    async replace({ id, value }) {
      values.set(id, new Uint8Array(value));
      return { id, configured: true };
    },
    async test() {},
    async remove(id) {
      return values.delete(id);
    },
    async rotate() {},
    async withSecret(id, use) {
      return use(new Uint8Array(values.get(id)));
    },
  });
}

test("a provider vault scope that cannot be read is not overwritten and loads on the next call", async () => {
  const backing = vaultService();
  const owner = { extensionId: "example.target", providerId: "example.target/main", dataDirectory: root() };
  const signal = new AbortController().signal;
  const stored = await new ExtensionProviderVault(backing).put(owner, { bindingKey: "primary", purpose: "authentication", value: new Uint8Array([5]), idempotencyKey: "put-1" }, signal);
  const directory = join(owner.dataDirectory, "provider-vault");
  const [name] = readdirSync(directory);
  const file = join(directory, name);
  const content = readFileSync(file, "utf8");
  const reopened = new ExtensionProviderVault(backing);
  await whileUnreadable(file, async () => {
    await assert.rejects(
      reopened.put(owner, { bindingKey: "second", purpose: "authentication", value: new Uint8Array([6]), idempotencyKey: "put-2" }, signal),
      isStateReadError,
    );
  });
  assert.equal(readFileSync(file, "utf8"), content, "the scope file is unchanged");
  assert.deepEqual(corruptCopies(directory), []);
  assert.equal(
    await reopened.withSecret(owner, { binding: stored.binding, purpose: "authentication" }, signal, (bytes) => bytes.join(",")),
    "5",
    "the next call reads the scope again",
  );
});

test("a recording-roots index that cannot be read is never rewritten in that run", async () => {
  const home = root();
  const file = join(home, ".terminay", "recording-roots.json");
  const content = seed(file, JSON.stringify({ version: 1, roots: [join(home, "older-recordings")] }));
  await whileUnreadable(file, () => {
    const storage = new NodeRecordingStorage({ recordingRoot: join(home, "recordings"), homeDirectory: home });
    storage.registerRoot(join(home, "more-recordings"));
  });
  assert.equal(readFileSync(file, "utf8"), content, "the older root is not dropped");
  assert.deepEqual(corruptCopies(dirname(file)), []);
});

test("forge settings and worktree prompt preferences that cannot be read fail instead of giving defaults", async () => {
  const directory = root();
  const forge = join(directory, "forge-settings.json");
  const forgeContent = seed(forge, JSON.stringify({ extensions: { "example.forge": { enabled: true } } }));
  const prompts = join(directory, "worktree-prompts.json");
  const promptsContent = seed(prompts, JSON.stringify({ suppressedExtensions: ["example.agent"] }));
  await whileUnreadable(forge, () => assert.rejects(fileForgeSettings(forge).load(), isStateReadError));
  await whileUnreadable(prompts, () => assert.rejects(fileWorktreePromptPreferences(prompts).load(), isStateReadError));
  assert.equal(readFileSync(forge, "utf8"), forgeContent);
  assert.equal(readFileSync(prompts, "utf8"), promptsContent);
  assert.deepEqual(corruptCopies(directory), []);
});

test("a session-holder record that cannot be read fails the scan instead of reading as gone", async () => {
  const dataRoot = root();
  const generation = "abcdef12";
  const file = sessionHolderRecordPath(dataRoot, generation);
  const content = seed(file, JSON.stringify({ generation, pid: process.pid, buildId: "b", credential: "c", startedAt: 1, versions: [1] }));
  await whileUnreadable(file, () => {
    assert.throws(() => readHolderRecords(dataRoot), isStateReadError);
  });
  assert.equal(existsSync(file), true);
  assert.equal(readFileSync(file, "utf8"), content);
  assert.equal(readHolderRecords(dataRoot).length, 1, "the next scan finds the holder");
});

test("the headless vault keeps a read error as the cause of its storage error", async () => {
  const directory = root();
  const file = join(directory, "vault.json");
  seed(file, "{}");
  await whileUnreadable(file, async () => {
    await assert.rejects(new FileVaultEnvelopeStorage(file).read(), (error) => {
      assert.equal(error.message, "vault storage read failed");
      assert.equal(isStateReadError(error.cause), true);
      assert.equal(error.cause.readCode, "EACCES");
      return true;
    });
  });
  assert.deepEqual(corruptCopies(directory), []);
});

test("the forge service does not save over settings it could not read, and reads them again next time", async () => {
  const stored = { "example.forge": { repositories: "owners", owners: ["acme"] } };
  let failing = true;
  const saves = [];
  const service = new ForgeService({
    hosts: {
      forgeSourceContributions: () => [],
      onContributionsChanged: () => () => {},
      onForgeSourceEvent: () => () => {},
    },
    projects: { repositoryContexts: () => [], onContextsChanged: () => () => {} },
    settings: {
      async load() {
        if (failing) throw new StateReadError("/data/forge-settings.json", Object.assign(new Error("EMFILE"), { code: "EMFILE" }));
        return stored;
      },
      async save(value) {
        saves.push(value);
      },
    },
  });
  await assert.rejects(service.settingsFor("example.forge"), isStateReadError);
  failing = false;
  assert.equal((await service.settingsFor("example.forge")).repositories, "owners", "the next call reads the file again");
  assert.deepEqual(saves, []);
});

test("worktree insights do not save over prompt preferences they could not read", async () => {
  let failing = true;
  const saves = [];
  const insights = new WorktreeInsightService({
    vault: { has: () => false },
    readGitConfig: async () => "",
    preferences: {
      async load() {
        if (failing) throw new StateReadError("/data/prompts.json", Object.assign(new Error("EIO"), { code: "EIO" }));
        return ["example.kept"];
      },
      async save(ids) {
        saves.push([...ids]);
      },
    },
  });
  await assert.rejects(insights.setPromptsSuppressed("example.new", true), isStateReadError);
  assert.deepEqual(saves, [], "nothing is written over the unread list");
  failing = false;
  await insights.setPromptsSuppressed("example.new", true);
  assert.deepEqual(saves, [["example.kept", "example.new"]], "the next call keeps what was saved");
});
