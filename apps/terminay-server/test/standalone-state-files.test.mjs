import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ServerInviteAuthority } from "@terminay/server-core/remote";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { isStateReadError, isStateUnreadableError } from "@terminay/server-core";
import {
  createRemoteDevicePersistence,
  createServerInvitePersistence,
  createStandaloneMacroRepository,
  createStandaloneSettingsRepository,
} from "../dist/index.js";
import { removeRootAfter, startStandaloneServer } from "./fixtures/standalone-server.mjs";
import { withoutServerDesktop } from "./fixtures/without-server-desktop.mjs";

// #1043: after power loss a standalone server's settings, macros or paired
// devices file can come back empty or zero-filled. Each one is written
// durably, a canonical one keeps its last good copy, and a corrupt one never
// stops the server with a stack trace.

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const ZEROS = Buffer.alloc(512);

async function dataRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "terminay-standalone-state-"));
  removeRootAfter(t, root);
  return root;
}

/** A server's arguments that keep it off this host's ports and agents. */
const serverArgs = (root) => [
  "--data-root", root,
  "--project-root", root,
  "--endpoint", "disabled",
  "--agent-integration", "disabled",
];

const entries = async (root) => (await readdir(root)).sort();
const corruptCopies = async (root, name) =>
  (await readdir(root)).filter((entry) => entry.startsWith(`${name}.corrupt-`));
const temporaries = async (root) => (await readdir(root)).filter((entry) => entry.endsWith(".tmp"));

const publicKeyPem = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .publicKey.export({ type: "spki", format: "pem" })
  .toString();
const device = (deviceId, revokedAt = null) => ({
  deviceId,
  deviceName: deviceId,
  publicKeyPem,
  createdAt: 1,
  lastSeenAt: 1,
  revokedAt,
});
const macro = (id, title) => ({ id, title, description: "", category: "", fields: [], steps: [] });

const unreadable = (store) => (error) => {
  const cause = isStateUnreadableError(error) ? error : error?.cause;
  assert.ok(isStateUnreadableError(cause), String(error));
  assert.equal(cause.store, store);
  return true;
};

/** Two settings saves, so `.previous` holds the first. */
async function savedSettingsTwice(root) {
  const settings = createStandaloneSettingsRepository(root);
  await settings.load();
  await settings.update({ activityIndicators: { greenDelaySeconds: 5 } });
  const first = await readFile(join(root, "settings.v1.json"), "utf8");
  await settings.update({ activityIndicators: { greenDelaySeconds: 6 } });
  return first;
}

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a settings commit keeps the last good copy as .previous", async (t) => {
  const root = await dataRoot(t);
  const first = await savedSettingsTwice(root);
  assert.equal(await readFile(join(root, "settings.v1.json.previous"), "utf8"), first);
  assert.deepEqual(await temporaries(root), []);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("an empty settings file falls back to .previous and is set aside", async (t) => {
  const root = await dataRoot(t);
  const good = await savedSettingsTwice(root);
  await writeFile(join(root, "settings.v1.json"), "");

  const settings = createStandaloneSettingsRepository(root);
  await settings.load();
  assert.equal(settings.settings.activityIndicators.greenDelaySeconds, 5);
  assert.equal(await readFile(join(root, "settings.v1.json"), "utf8"), good);
  assert.equal((await corruptCopies(root, "settings.v1.json")).length, 1);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a zero-filled settings file with no good copy is unreadable server-settings state, left in place", async (t) => {
  const root = await dataRoot(t);
  await writeFile(join(root, "settings.v1.json"), ZEROS);
  await assert.rejects(createStandaloneSettingsRepository(root).load(), unreadable("server-settings"));
  assert.deepEqual(await readFile(join(root, "settings.v1.json")), ZEROS);
});

// @covers account-sync: Invites belong to a chain
test("saved invites survive a restart, and a corrupt file invites nobody", async (t) => {
  const root = await dataRoot(t);
  const files = createServerInvitePersistence(root);
  const authority = new ServerInviteAuthority({ initial: files.load(), persist: files.save });
  authority.allow("A".repeat(43));
  const invite = authority.start({ proof: "A".repeat(43) });
  const restarted = new ServerInviteAuthority({ initial: createServerInvitePersistence(root).load() });
  assert.equal(restarted.lookup(invite.inviteId).state, "live");
  assert.equal((await readFile(join(root, "remote-invites.v1.json"), "utf8")).includes(invite.privateKey), false);
  authority.endAll();
  assert.equal(new ServerInviteAuthority({ initial: files.load() }).hasLiveChain, false);
  for (const content of [ZEROS, "{}", "[]"]) {
    await writeFile(join(root, "remote-invites.v1.json"), content);
    assert.equal(new ServerInviteAuthority({ initial: files.load() }).lookup(invite.inviteId), undefined);
  }
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("well-formed settings that are not an object, with a corrupt .previous, leave both files untouched", async (t) => {
  const root = await dataRoot(t);
  await writeFile(join(root, "settings.v1.json"), "[]");
  await writeFile(join(root, "settings.v1.json.previous"), ZEROS);
  await assert.rejects(createStandaloneSettingsRepository(root).load(), unreadable("server-settings"));
  assert.equal(await readFile(join(root, "settings.v1.json"), "utf8"), "[]");
  assert.deepEqual(await readFile(join(root, "settings.v1.json.previous")), ZEROS);
  assert.deepEqual(await corruptCopies(root, "settings.v1.json"), []);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a macro commit keeps .previous, and a corrupt macros file falls back to it", async (t) => {
  const root = await dataRoot(t);
  const first = createStandaloneMacroRepository(root);
  await first.load();
  await first.upsert(macro("one", "One"));
  await first.upsert(macro("two", "Two"));
  assert.ok((await readdir(root)).includes("macros.v1.json.previous"));
  assert.deepEqual(await temporaries(root), []);
  await writeFile(join(root, "macros.v1.json"), ZEROS);

  const macros = await createStandaloneMacroRepository(root).load();
  assert.deepEqual(macros.macros.map((entry) => entry.title), ["One"]);
  assert.equal((await corruptCopies(root, "macros.v1.json")).length, 1);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a macros file that is neither an object nor a list, with no good copy, is unreadable macros state", async (t) => {
  const root = await dataRoot(t);
  for (const content of ["{", "123"]) {
    await writeFile(join(root, "macros.v1.json"), content);
    await assert.rejects(createStandaloneMacroRepository(root).load(), unreadable("macros"));
    assert.equal(await readFile(join(root, "macros.v1.json"), "utf8"), content);
  }
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a paired-device save keeps no older list, and an empty list file reads as no devices", async (t) => {
  const root = await dataRoot(t);
  const devices = createRemoteDevicePersistence(root);
  devices.save([device("a")]);
  devices.save([device("a", 2)]);
  assert.deepEqual(await entries(root), ["remote-devices.v1.json"]);
  assert.deepEqual(createRemoteDevicePersistence(root).load(), [device("a", 2)]);
  await writeFile(join(root, "remote-devices.v1.json"), ZEROS);

  assert.deepEqual(createRemoteDevicePersistence(root).load(), []);
  assert.equal((await readdir(root)).includes("remote-devices.v1.json"), false);
  assert.equal((await corruptCopies(root, "remote-devices.v1.json")).length, 1);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a paired-device list the registry would refuse is set aside and reads as no devices", async (t) => {
  const root = await dataRoot(t);
  for (const content of ["{}", "[{}]", JSON.stringify([device("a"), device("a")])]) {
    await writeFile(join(root, "remote-devices.v1.json"), content);
    assert.deepEqual(createRemoteDevicePersistence(root).load(), [], content);
    assert.equal((await readdir(root)).includes("remote-devices.v1.json"), false, content);
  }
  assert.equal((await corruptCopies(root, "remote-devices.v1.json")).length, 3);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a paired-device list that cannot be read fails the load and is left in place", async (t) => {
  const root = await dataRoot(t);
  // A directory in the file's place: the read fails with EISDIR, which says
  // nothing about the bytes.
  await mkdir(join(root, "remote-devices.v1.json"));
  assert.throws(() => createRemoteDevicePersistence(root).load(), (error) => isStateReadError(error));
  assert.deepEqual(await entries(root), ["remote-devices.v1.json"]);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("well-formed settings that are not an object fall back to a good .previous", async (t) => {
  const root = await dataRoot(t);
  const good = await savedSettingsTwice(root);
  await writeFile(join(root, "settings.v1.json"), "[]");
  const settings = createStandaloneSettingsRepository(root);
  await settings.load();
  assert.equal(settings.settings.activityIndicators.greenDelaySeconds, 5);
  assert.equal(await readFile(join(root, "settings.v1.json"), "utf8"), good);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("macros the repository would refuse fall back to a good .previous", async (t) => {
  const root = await dataRoot(t);
  const first = createStandaloneMacroRepository(root);
  await first.load();
  await first.upsert(macro("one", "One"));
  await first.upsert(macro("two", "Two"));
  await writeFile(
    join(root, "macros.v1.json"),
    JSON.stringify({ schemaVersion: 1, revision: 9, macros: [macro("x", "X"), macro("x", "Y")], categories: [] }),
  );
  const macros = await createStandaloneMacroRepository(root).load();
  assert.deepEqual(macros.macros.map((entry) => entry.title), ["One"]);
  assert.equal((await corruptCopies(root, "macros.v1.json")).length, 1);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a corrupt paired-device list never rolls back to an older copy beside it", async (t) => {
  const root = await dataRoot(t);
  const older = JSON.stringify([device("revoked-later")]);
  await writeFile(join(root, "remote-devices.v1.json.previous"), older);
  await writeFile(join(root, "remote-devices.v1.json"), ZEROS);
  assert.deepEqual(createRemoteDevicePersistence(root).load(), []);
  assert.equal(await readFile(join(root, "remote-devices.v1.json.previous"), "utf8"), older);
  assert.equal((await readdir(root)).includes("remote-devices.v1.json"), false);
});

const enrolment = () => ({
  routingId: randomBytes(16).toString("base64url"),
  key: randomBytes(32).toString("base64url"),
  token: randomBytes(32).toString("base64url"),
  silent: false,
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("any command that finds the paired-device list corrupt says so and stops push to those devices", async (t) => {
  const root = await dataRoot(t);
  await writeFile(join(root, "remote-devices.v1.json"), ZEROS);
  await writeFile(
    join(root, "push-enrolments.v1.json"),
    JSON.stringify({ version: 1, enrolments: { a: enrolment() } }),
  );
  const result = runServer(root, ["--status"]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /saved remote-devices state was unreadable and was reset.*Every device must pair again/);
  assert.equal(result.stderr.includes(root), false);
  const push = JSON.parse(await readFile(join(root, "push-enrolments.v1.json"), "utf8"));
  assert.deepEqual(push.enrolments, {});
});

/** A server run that is expected to stop by itself. Its home is the data
 * root, so nothing of this host's own Terminay is read. */
function runServer(root, command = []) {
  return spawnSync(process.execPath, [cli, ...command, ...serverArgs(root)], {
    encoding: "utf8",
    timeout: 60_000,
    env: { PATH: process.env.PATH, HOME: root, TERMINAY_SERVER_VERSION: "test", TERMINAY_SESSION_HOLDER: "0" },
  });
}

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("an empty settings file with no good copy stops the server naming the store, with no stack trace", async (t) => {
  const root = await dataRoot(t);
  await writeFile(join(root, "settings.v1.json"), "");
  const result = runServer(root);
  assert.equal(result.status, 1, result.stderr);
  assert.match(
    result.stderr,
    /^Terminay server did not start: its saved server-settings state is unreadable and has no good earlier copy\./,
  );
  assert.doesNotMatch(result.stderr, /\n {4}at /);
  assert.equal(result.stderr.includes(root), false);
  assert.equal(await readFile(join(root, "settings.v1.json"), "utf8"), "");
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a corrupt macros file with no good copy stops startup naming macros", async (t) => {
  const root = await dataRoot(t);
  await writeFile(join(root, "macros.v1.json"), ZEROS);
  const result = runServer(root);
  assert.equal(result.status, 1, result.stderr);
  assert.match(
    result.stderr,
    /^Terminay server did not start: its saved macros state is unreadable and has no good earlier copy\./,
  );
  assert.doesNotMatch(result.stderr, /\n {4}at /);
  assert.equal(result.stderr.includes(root), false);
  assert.deepEqual(await readFile(join(root, "macros.v1.json")), ZEROS);
});

// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss
test("a server whose settings, macros and paired-devices files came back empty starts from .previous", async (t) => {
  const root = await dataRoot(t);
  const good = await savedSettingsTwice(root);
  const macros = createStandaloneMacroRepository(root);
  await macros.load();
  await macros.upsert(macro("one", "One"));
  await macros.upsert(macro("two", "Two"));
  await writeFile(join(root, "settings.v1.json"), ZEROS);
  await writeFile(join(root, "macros.v1.json"), "");
  await writeFile(join(root, "remote-devices.v1.json"), ZEROS);
  await withoutServerDesktop(root);

  const server = await startStandaloneServer(t, { root, args: serverArgs(root), passphrase: null });
  assert.equal(server.ready.ready, true);
  assert.equal(await readFile(join(root, "settings.v1.json"), "utf8"), good);
  for (const name of ["settings.v1.json", "macros.v1.json", "remote-devices.v1.json"])
    assert.equal((await corruptCopies(root, name)).length, 1, name);
  assert.equal(await readFile(join(root, "macros.v1.json"), "utf8"), await readFile(join(root, "macros.v1.json.previous"), "utf8"));
  assert.equal((await readdir(root)).includes("remote-devices.v1.json.previous"), false);
  const stderr = server.stderr();
  assert.match(stderr, /saved server-settings state was unreadable and was restored from its last good copy/);
  assert.match(stderr, /saved macros state was unreadable and was restored from its last good copy/);
  assert.match(stderr, /saved remote-devices state was unreadable and was reset.*Every device must pair again/);
  assert.equal(stderr.includes(root), false);
  assert.doesNotMatch(stderr, /\n {4}at /);
});

// @covers account-sync: Revoking a device ends sync for the server
test("resetting identity from the command line ends sync even when no device is paired", async (t) => {
  const root = await dataRoot(t);
  const files = createServerInvitePersistence(root);
  const before = new ServerInviteAuthority({ initial: files.load(), persist: files.save });
  before.allow("A".repeat(43));
  before.start({ proof: "A".repeat(43) });
  const reset = runServer(root, ["reset-identity"]);
  assert.equal(reset.status, 0, reset.stderr);
  const after = new ServerInviteAuthority({ initial: createServerInvitePersistence(root).load() });
  assert.equal(after.hasLiveChain, false);
  assert.equal(after.endedByRevocation, true);
  assert.equal(after.accessChoice, "undecided");
});
